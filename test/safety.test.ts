import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedUrl, isPayment, isSecret, isAccessBlocked, redact } from "../server/safety.ts";
import { validateBrowserAction } from "../server/action-policy.ts";
import { GEMINI_MAX_ATTEMPTS, isRetryableGeminiStatus, retryAfterMs, retryDelayMs } from "../server/retry.ts";
import { BookingDefaultsSchema, bookingDefaults } from "../server/booking-defaults.ts";
import { selectShow, type ShowCandidate } from "../server/decision-engine.ts";
import { parseDecisionReply } from "../server/ai.ts";
import { BrowserTabManager } from "../server/browser.ts";
import {
  applyRequirementAnswer,
  classifyRequirements,
  createTaskContext,
  extractRequirements,
} from "../server/task-context.ts";
test("blocks payment controls", () => {
  for (const t of ["Pay Now", "Proceed to pay", "Place Order", "Confirm Payment"]) assert.ok(isPayment(t), t);
  assert.ok(!isPayment("Show 7:00 PM"));
});
test("blocks secret fields", () => {
  for (const t of ["Password", "Enter OTP", "CVV", "UPI PIN"]) assert.ok(isSecret(t), t);
  assert.ok(!isSecret("Search movie"));
});
test("limits hosts", () => {
  assert.ok(isAllowedUrl("https://www.example.com/a", ["example.com"]));
  assert.ok(!isAllowedUrl("https://example.com.evil.test", ["example.com"]));
});
test("blocks access restrictions", () => {
  for (const t of ["CAPTCHA verification", "Virtual queue", "Too many requests", "Bot detected", "Access denied", "Attention Required | Cloudflare", "Why have I been blocked?", "Cloudflare Ray ID"]) {
    assert.ok(isAccessBlocked(t), t);
  }
  assert.ok(!isAccessBlocked("Show 7:00 PM"));
});
test("blocks payment and purchase controls", () => {
  for (const t of ["Pay", "Pay Now", "Make Payment", "Proceed to pay", "Place Order", "Confirm Purchase", "Confirm Booking", "Complete Booking", "Buy Now"]) {
    assert.ok(isPayment(t), t);
  }
});
test("masks personal and sensitive text", () => {
  assert.equal(redact("Email me at jane@example.com"), "Email me at [email]");
  assert.equal(redact("Call +91 9876543210"), "Call [number]");
});
test("backend rejects payment, secret, and external-host actions", () => {
  const page = {
    url: "https://in.bookmyshow.com/",
    title: "BookMyShow",
    text: "Choose your show",
    elements: [
      { id: 0, name: "Pay Now" },
      { id: 1, name: "OTP one-time code" },
      { id: 2, name: "Movie search" },
      { id: 3, name: "Help", href: "https://example.org/help" },
    ],
  };
  assert.throws(() => validateBrowserAction({ kind: "click", id: 0 }, page, ["bookmyshow.com"]), /Payment/);
  assert.throws(() => validateBrowserAction({ kind: "fill", id: 1, value: "123456" }, page, ["bookmyshow.com"]), /sensitive/);
  assert.throws(() => validateBrowserAction({ kind: "click", id: 3 }, page, ["bookmyshow.com"]), /unapproved host/);
  assert.throws(() => validateBrowserAction({ kind: "navigate", url: "https://bookmyshow.com.attacker.test/" }, page, ["bookmyshow.com"]), /unapproved host/);
  assert.doesNotThrow(() => validateBrowserAction({ kind: "click", id: 2 }, page, ["bookmyshow.com"]));
  assert.doesNotThrow(() => validateBrowserAction({ kind: "scroll", direction: "down", amount: 2 }, page, ["bookmyshow.com"]));
});
test("retries transient Gemini overloads but not key or quota failures", () => {
  assert.equal(GEMINI_MAX_ATTEMPTS, 6);
  assert.ok(isRetryableGeminiStatus(503, "UNAVAILABLE"));
  assert.ok(isRetryableGeminiStatus(429, "Rate limit exceeded"));
  assert.ok(!isRetryableGeminiStatus(429, "Quota exceeded"));
  assert.ok(!isRetryableGeminiStatus(401, "Invalid API key"));
  assert.equal(retryDelayMs(0, 0, () => 0.5), 2000);
  assert.equal(retryDelayMs(10, 0, () => 0.5), 30000);
  assert.equal(retryAfterMs("3"), 3000);
});
test("parses valid decisions from fenced or explanatory model output", () => {
  assert.deepEqual(parseDecisionReply('```json\n{"type":"STOP","reason":"No safe show was visible."}\n```'), {
    type: "STOP",
    reason: "No safe show was visible.",
  });
  assert.deepEqual(parseDecisionReply('Decision: {"type":"ASK_USER","question":"Which show?","options":["A","B"]}'), {
    type: "ASK_USER",
    question: "Which show?",
    options: ["A", "B"],
  });
});
test("reports a useful validation problem for invalid model decisions", () => {
  assert.throws(() => parseDecisionReply('{"type":"ACTION","action":{"kind":"click"},"reason":"Choose"}'), /Decision validation failed: action.id/);
});
test("fills optional booking preferences from centralized defaults", () => {
  const context = createTaskContext("task-1", "Book Dune in Hyderabad tomorrow for 2", {
    movie: "Dune",
    city: "Hyderabad",
    date: "2026-12-09",
    tickets: 2,
    budgetRequired: false,
    preferences: [],
  });
  assert.equal(context.seatCategory, bookingDefaults.defaultSeatCategory);
  assert.deepEqual(context.timeRange, bookingDefaults.preferredTimeRange);
  assert.equal(context.seatPreference, bookingDefaults.seatSelection);
  assert.equal(classifyRequirements(context).critical.length, 0);
  assert.ok(context.decisions.some(decision => decision.step === "seat_category" && decision.automatic));
});
test("validates persisted booking settings without permitting payment automation", () => {
  assert.deepEqual(BookingDefaultsSchema.parse(bookingDefaults), bookingDefaults);
  assert.equal(BookingDefaultsSchema.safeParse({
    ...bookingDefaults,
    stopBeforePayment: false,
  }).success, false);
  assert.equal(BookingDefaultsSchema.safeParse({
    ...bookingDefaults,
    preferredTimeRange: { start: "22:00", end: "17:00" },
  }).success, false);
});
test("extracts a natural-language request and asks only for its missing city", () => {
  const prompt = "Book 2 Gold tickets for Sky Harbour at 7 PM today, under ₹800.";
  const context = createTaskContext("task-natural", prompt, extractRequirements(prompt));
  assert.equal(context.movie, "Sky Harbour");
  assert.equal(context.tickets, 2);
  assert.equal(context.seatCategory, "Gold");
  assert.equal(context.maxBudget, 800);
  assert.equal(context.budgetRequired, true);
  assert.equal(context.date, new Intl.DateTimeFormat("en-CA", {
    timeZone: bookingDefaults.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date()));
  assert.deepEqual(classifyRequirements(context).critical, ["city"]);
});
test("extracts labelled booking fields without treating later labels as a cinema", () => {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: bookingDefaults.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const tomorrow = new Date(`${today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const expectedDate = tomorrow.toISOString().slice(0, 10);
  const labelledDate = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(tomorrow);
  const requirements = extractRequirements(
    `Movie Alias rukmini City Mahbubnagar Cinema Flexible Date ${labelledDate} Time 10am Tickets 1 Seat category c Maximum total ₹500`,
  );
  assert.equal(requirements.movie, "Alias rukmini");
  assert.equal(requirements.city, "Mahbubnagar");
  assert.equal(requirements.cinema, undefined);
  assert.equal(requirements.date, expectedDate);
  assert.equal(requirements.time, "10am");
  assert.equal(requirements.tickets, 1);
  assert.equal(requirements.seatCategory, undefined);
  assert.equal(requirements.maxBudget, 500);
  assert.equal(requirements.budgetRequired, true);
  const context = createTaskContext("task-labelled", "labelled booking", requirements);
  assert.deepEqual(classifyRequirements(context).critical, []);
});
test("classifies only essential booking details as critical", () => {
  const context = createTaskContext("task-2", "Book Dune", {
    movie: "Dune",
    budgetRequired: false,
    preferences: [],
  });
  assert.deepEqual(classifyRequirements(context).critical, ["city", "date", "tickets"]);
  context.budgetRequired = true;
  assert.deepEqual(classifyRequirements(context).critical, ["city", "date", "tickets", "maxBudget"]);
});
test("does not require a budget unless the user asks for one", () => {
  const prompt = "Book two tickets for Dune in Hyderabad tomorrow.";
  const context = createTaskContext("task-no-budget", prompt, extractRequirements(prompt));
  assert.equal(context.tickets, 2);
  assert.equal(context.maxBudget, undefined);
  assert.deepEqual(classifyRequirements(context).critical, []);
});
test("answers update only the field that was asked", () => {
  const context = createTaskContext("task-3", "Book Dune in Hyderabad tomorrow for 2", {
    movie: "Dune",
    city: "Hyderabad",
    date: "2026-12-09",
    tickets: 2,
    budgetRequired: false,
    preferences: [],
  });
  const result = applyRequirementAnswer(context, "tickets", "3");
  assert.deepEqual(result, { ok: true });
  assert.equal(context.tickets, 3);
  assert.equal(context.movie, "Dune");
  assert.equal(context.city, "Hyderabad");
  assert.equal(context.date, "2026-12-09");
});
test("rejects invalid critical answers instead of marking them complete", () => {
  const context = createTaskContext("task-4", "Book Dune", {
    movie: "Dune",
    budgetRequired: false,
    preferences: [],
  });
  assert.deepEqual(applyRequirementAnswer(context, "tickets", "zero"), {
    ok: false,
    message: "Please enter a positive whole-number ticket count.",
  });
  assert.equal(context.tickets, undefined);
});
test("ranks matching available shows and ignores unavailable candidates", () => {
  const candidates: ShowCandidate[] = [
    { id: 0, cinema: "Far Cinema", showtime: "20:30", price: 500, distanceKm: 8, available: true },
    { id: 1, cinema: "Near Cinema", showtime: "19:00", price: 350, distanceKm: 2, available: true },
    { id: 2, cinema: "Closest", showtime: "19:00", price: 200, distanceKm: 1, available: false },
  ];
  const result = selectShow({
    candidates,
    timeRange: { start: "18:00", end: "21:00" },
    requestedLocation: "Gachibowli",
    ticketCount: 2,
  });
  assert.equal(result.selected?.id, 1);
  assert.equal(result.requiresUserInput, false);
  assert.equal(result.alternatives.some(candidate => candidate.id === 2), false);
});
test("filters shows whose total exceeds budget and never selects them", () => {
  const candidates: ShowCandidate[] = [
    { id: 0, cinema: "Cinema A", showtime: "19:00", price: 500, available: true },
    { id: 1, cinema: "Cinema B", showtime: "19:00", price: 300, available: true },
  ];
  const result = selectShow({
    candidates,
    timeRange: { start: "18:00", end: "21:00" },
    ticketCount: 2,
    maxBudget: 700,
  });
  assert.equal(result.selected?.id, 1);
  assert.equal(result.alternatives.some(candidate => candidate.id === 0), false);
});
test("returns a user decision when top show options are tied", () => {
  const result = selectShow({
    candidates: [
      { id: 0, cinema: "Cinema", showtime: "19:00", price: 350, available: true },
      { id: 1, cinema: "Cinema", showtime: "19:00", price: 350, available: true },
    ],
    timeRange: { start: "18:00", end: "21:00" },
    ticketCount: 2,
  });
  assert.equal(result.selected, undefined);
  assert.equal(result.requiresUserInput, true);
  assert.equal(result.alternatives.length, 2);
});
test("never substitutes a show outside an explicitly requested time range", () => {
  const result = selectShow({
    candidates: [
      { id: 0, cinema: "Cinema", showtime: "20:00", price: 250, available: true },
    ],
    timeRange: { start: "18:30", end: "19:00" },
    explicitTime: true,
    ticketCount: 2,
  });
  assert.equal(result.selected, undefined);
  assert.equal(result.requiresUserInput, true);
});
test("asks before substituting a show outside the requested time range", () => {
  const result = selectShow({
    candidates: [
      { id: 0, cinema: "Cinema", showtime: "19:30", price: 250, available: true },
    ],
    timeRange: { start: "18:00", end: "19:00" },
    explicitTime: true,
    ticketCount: 2,
    allowAlternativeShowtime: true,
  });
  assert.equal(result.selected, undefined);
  assert.equal(result.requiresUserInput, true);
  assert.equal(result.alternatives[0].id, 0);
});
test("respects configured cinema substitutions and earliest-show preference", () => {
  const candidates: ShowCandidate[] = [
    { id: 0, cinema: "Other Cinema", showtime: "18:00", price: 500, available: true },
    { id: 1, cinema: "Requested Cinema", showtime: "20:00", price: 300, available: true },
  ];
  const selection = selectShow({
    candidates,
    requestedCinema: "Requested Cinema",
    timeRange: { start: "17:00", end: "22:00" },
    ticketCount: 2,
    allowAlternativeCinema: false,
    showSelection: "earliest",
  });
  assert.equal(selection.selected?.id, 1);
  const approval = selectShow({
    candidates: [candidates[0]],
    requestedCinema: "Requested Cinema",
    timeRange: { start: "17:00", end: "22:00" },
    ticketCount: 2,
    allowAlternativeCinema: true,
    requireApprovalForAlternatives: true,
  });
  assert.equal(approval.selected, undefined);
  assert.equal(approval.requiresUserInput, true);
});
test("keeps the original booking tab and closes only its created decision tab", async () => {
  const tabs: Array<{
    closed: boolean;
    close(): Promise<void>;
    isClosed(): boolean;
    bringToFront(): Promise<void>;
  }> = [];
  const createTab = () => {
    const tab = {
      closed: false,
      async close() { this.closed = true; },
      isClosed() { return this.closed; },
      async bringToFront() {},
    };
    tabs.push(tab);
    return tab;
  };
  const bookingTab = createTab();
  const manager = new BrowserTabManager({
    pages: () => tabs.filter(tab => !tab.closed),
    newPage: async () => createTab(),
  });
  assert.equal(await manager.getBookingPage(), bookingTab);
  const decisionTab = await manager.openDecisionTab();
  await manager.switchToTab(decisionTab);
  assert.equal(manager.getActivePage(), decisionTab);
  await manager.returnToBookingTab();
  assert.equal(manager.getActivePage(), bookingTab);
  await manager.closeTemporaryTabs();
  assert.equal(bookingTab.closed, false);
  assert.equal(decisionTab.closed, true);
});
