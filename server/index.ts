import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import * as browser from "./browser.ts";
import { decide } from "./ai.ts";
import { isAllowedUrl, redact } from "./safety.ts";
import { selectShow, type ShowCandidate } from "./decision-engine.ts";
import { BookingDefaultsSchema, bookingDefaults } from "./booking-defaults.ts";
import {
  applyRequirementAnswer,
  classifyRequirements,
  createTaskContext,
  createTaskContextFromLegacy,
  extractRequirements,
  questionForRequirement,
  requirementsFromContext,
  type RequirementField,
  type Requirements,
  type TaskContext,
} from "./task-context.ts";
type Task = {
  id: string;
  prompt: string;
  status: string;
  context: TaskContext;
  answers: string[];
  history: string[];
  question?: string;
  options?: string[];
  resumeAfterAnswer?: boolean;
  approved?: boolean;
  browserMode?: "playwright" | "chrome-extension";
  retryable?: boolean;
  pendingShowCandidates?: ShowCandidate[];
  pendingDecisionReason?: string;
  resumeAvailable?: boolean;
  steps: number;
};

mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/taskpilot.db");
db.exec("CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, data TEXT); CREATE TABLE IF NOT EXISTS events(task TEXT, at TEXT, message TEXT); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, data TEXT)");
const savedDefaults = db.prepare("SELECT data FROM settings WHERE key='booking-defaults'").get() as { data: string } | undefined;
if (savedDefaults) Object.assign(bookingDefaults, BookingDefaultsSchema.parse(JSON.parse(savedDefaults.data)));

const app = express();
app.use("/demo", express.static("demo"));
const server = createServer(app);
const origin = "http://127.0.0.1:5173";
const io = new Server(server, { cors: { origin }, allowRequest: (req, cb) => cb(null, req.headers.origin === origin) });
const browserMode: "playwright" | "chrome-extension" =
  process.env.BROWSER_MODE === "playwright" ? "playwright" : "chrome-extension";

let task: Task | undefined;
let run = 0;
let browserBridgeOwner: string | undefined;
let resumeInProgress = false;
const last = db.prepare("SELECT data FROM tasks ORDER BY rowid DESC LIMIT 1").get() as any;
if (last) {
  task = JSON.parse(last.data);
  if (!task!.context) task!.context = createTaskContextFromLegacy(task!);
}
const events = () => task ? db.prepare("SELECT at, message FROM events WHERE task=?").all(task.id) : [];
const publish = () => io.emit("state", { task, events: events(), browserMode, bookingDefaults });
function update(status: string, message: string) {
  task!.status = status;
  task!.context.currentState = status;
  db.prepare("INSERT OR REPLACE INTO tasks VALUES(?,?)").run(task!.id, JSON.stringify(task));
  db.prepare("INSERT INTO events VALUES(?,?,?)").run(task!.id, new Date().toISOString(), redact(message));
  publish();
}
if (task?.status === "BOOKING_SUMMARY") {
  update("WAITING_FOR_APPROVAL", task.question || "Review the booking summary before TaskPilot starts.");
}
function ask(status: "WAITING_FOR_REQUIREMENTS" | "WAITING_FOR_USER" | "WAITING_FOR_APPROVAL" | "BOOKING_SUMMARY" | "LOGIN_HANDOFF", question: string, options: string[] = [], resumeAfterAnswer = false, field?: RequirementField) {
  Object.assign(task!, { question, options, resumeAfterAnswer });
  task!.context.pendingQuestion = { field, text: question };
  task!.context.metrics.userInterruptions++;
  update(status, question);
}
function recordStepTime(step: string, startedAt: number) {
  const times = task!.context.metrics.stepTimesMs[step] || (task!.context.metrics.stepTimesMs[step] = []);
  times.push(Date.now() - startedAt);
  if (times.length > 200) times.shift();
  db.prepare("INSERT OR REPLACE INTO tasks VALUES(?,?)").run(task!.id, JSON.stringify(task));
  publish();
}
function summary(r: Requirements) {
  const range = r.timeRange ? `${r.timeRange.start}-${r.timeRange.end}` : "Flexible";
  const budget = r.maxBudget ? `₹${r.maxBudget}` : "Not specified";
  return `Movie: ${r.movie}\nCity: ${r.city}\nLocation: ${r.location || "Not specified"}\nCinema: ${r.cinema || "Flexible"}\nDate: ${r.date}\nTime: ${r.time || range}\nTickets: ${r.tickets}\nSeat category: ${r.seatCategory}\nMaximum total: ${budget}`;
}
function hasVisiblePrice(text: string, price: number) {
  const amounts = new Set([String(price), price.toLocaleString("en-IN")]);
  return [...amounts].some(amount => new RegExp(`(?:₹|rs\\.?\\s*)\\s*${amount}(?!\\d)`, "i").test(text));
}
function askForMissingRequirement() {
  const field = classifyRequirements(task!.context).critical[0];
  if (!field) return false;
  if (!task!.context.askedRequirementFields.includes(field)) task!.context.askedRequirementFields.push(field);
  ask("WAITING_FOR_REQUIREMENTS", questionForRequirement(field), [], false, field);
  return true;
}
async function selectShowCandidate(
  candidate: ShowCandidate,
  page: Awaited<ReturnType<typeof browser.observe>>,
  reason: string,
  automatic: boolean,
) {
  const element = page.elements.find(item => item.id === candidate.id);
  const visibleText = page.text.toLowerCase();
  if (!element || element.disabled || !element.name || element.name !== candidate.controlName ||
      !visibleText.includes(candidate.cinema.toLowerCase()) ||
      !visibleText.includes(candidate.showtime.toLowerCase()) ||
      !hasVisiblePrice(page.text, candidate.price)) {
    update("FAILED", "The selected show control changed after inspection. No browser action was taken; inspect the page and resume.");
    return false;
  }
  task!.context.decisions.push({
    step: "show_selection",
    selectedOption: `${candidate.cinema}, ${candidate.showtime}, ₹${candidate.price} per ticket`,
    reason,
    automatic,
    timestamp: new Date().toISOString(),
  });
  task!.context.completedSteps.push("show_selected");
  task!.steps++;
  task!.context.metrics.browserActions++;
  update("RUNNING", `${automatic ? "Automatically selected" : "Selection saved"} ${candidate.cinema} at ${candidate.showtime}.`);
  await browser.act({ kind: "click", id: candidate.id });
  task!.history.push(`clicked show option ${candidate.cinema} ${candidate.showtime}: ${reason}`);
  update("RUNNING", `Show option clicked; inspecting the resulting page at ${candidate.cinema}, ${candidate.showtime}.`);
  return true;
}
const active = () => task && ["REQUIREMENTS_COLLECTION", "WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER", "BOOKING_SUMMARY", "WAITING_FOR_APPROVAL", "OPENING_BOOKMYSHOW", "MOVIE_DISCOVERY", "CINEMA_DISCOVERY", "SHOW_SELECTION", "LOGIN_HANDOFF", "SEAT_SELECTION", "SEAT_VERIFICATION", "PRICE_VERIFICATION", "FINAL_SUMMARY", "PAYMENT_HANDOFF", "WAITING_FOR_HANDOFF", "BLOCKED", "RUNNING"].includes(task.status);

const lastTaskEvent = task
  ? db.prepare("SELECT message FROM events WHERE task=? ORDER BY rowid DESC LIMIT 1").get(task.id) as { message: string } | undefined
  : undefined;
const failedDecisionEvent = task
  ? db.prepare("SELECT 1 AS found FROM events WHERE task=? AND message LIKE ? LIMIT 1").get(task.id, "The model did not return a valid decision%")
  : undefined;
if (task?.status === "FAILED" && task.steps === 0 &&
    failedDecisionEvent) {
  const correctedContext = createTaskContext(task.id, task.prompt, extractRequirements(task.prompt));
  if (!classifyRequirements(correctedContext).critical.length) {
    task.context = correctedContext;
    task.approved = false;
    task.retryable = false;
    task.resumeAvailable = false;
    ask(
      "WAITING_FOR_APPROVAL",
      `The previous attempt stopped before any browser action because Gemini returned an invalid decision. Review these parsed details before retrying:\n\n${summary(requirementsFromContext(task.context))}`,
      ["yes"],
    );
  }
}
if (task && ["OPENING_BOOKMYSHOW", "MOVIE_DISCOVERY", "CINEMA_DISCOVERY", "SHOW_SELECTION", "SEAT_SELECTION", "SEAT_VERIFICATION", "PRICE_VERIFICATION", "FINAL_SUMMARY", "RUNNING"].includes(task.status)) {
  task.resumeAvailable = true;
  update("FAILED", "Task interrupted by server restart. Reconnect the original tab, then resume.");
} else if (task?.status === "FAILED" && task.approved && !task.resumeAvailable &&
    /server restarted\. browser actions were not replayed/i.test(lastTaskEvent?.message || "")) {
  task.resumeAvailable = true;
  update("FAILED", "Task interrupted by server restart. Reconnect the original tab, then resume.");
}

async function loop() {
  const mine = ++run;
  update("MOVIE_DISCOVERY", "Searching for the approved movie");
  try {
    while (task!.steps < 40) {
      const step = task!.context.currentState;
      const stepStartedAt = Date.now();
      try {
        await browser.returnToBookingTab();
        const page = await browser.observe();
        if (mine !== run) return;
        if (/login|sign in/i.test(page.text) && /email|phone/i.test(page.text)) {
          return ask("LOGIN_HANDOFF", "Please complete login/OTP manually in the browser. TaskPilot will not read or enter credentials or OTPs. When finished, click Continue.");
        }
        const d = await decide({
          task: task!.context.originalInstruction,
          approvedRequirements: requirementsFromContext(task!.context),
          today: new Date().toLocaleDateString("en-CA"),
          userAnswers: task!.answers.slice(-3),
          previousActions: task!.history.slice(-10),
          page,
        }, responseTimeMs => {
          task!.context.metrics.llmCalls++;
          task!.context.metrics.llmResponseTimeMs += responseTimeMs;
        });
        if (mine !== run) return;
        if (d.type === "ASK_USER") return ask("WAITING_FOR_USER", d.question, d.options, true);
        if (d.type === "SHOWS") {
          const candidates: ShowCandidate[] = [];
          for (const candidate of d.candidates) {
            if (typeof candidate.id !== "number" || typeof candidate.cinema !== "string" ||
                typeof candidate.showtime !== "string" || typeof candidate.price !== "number" ||
                typeof candidate.available !== "boolean") continue;
            const element = page.elements.find(item => item.id === candidate.id);
            const visibleText = page.text.toLowerCase();
            if (element && !element.disabled && element.name &&
                visibleText.includes(candidate.cinema.toLowerCase()) &&
                visibleText.includes(candidate.showtime.toLowerCase()) &&
                hasVisiblePrice(page.text, candidate.price)) {
              candidates.push({
                id: candidate.id,
                cinema: candidate.cinema,
                showtime: candidate.showtime,
                price: candidate.price,
                distanceKm: candidate.distanceKm,
                available: candidate.available,
                controlName: element.name,
              });
            }
          }
          const result = selectShow({
            candidates,
            timeRange: task!.context.timeRange,
            requestedCinema: task!.context.cinema,
            requestedLocation: task!.context.location,
            ticketCount: task!.context.tickets!,
            maxBudget: task!.context.maxBudget,
            explicitTime: task!.context.timeRangeExplicit,
            allowAlternativeCinema: bookingDefaults.allowAlternativeCinema,
            allowAlternativeShowtime: bookingDefaults.allowAlternativeShowtime,
            requireApprovalForAlternatives: bookingDefaults.requireApprovalForAlternatives,
            showSelection: bookingDefaults.showSelection,
            cinemaSelection: bookingDefaults.cinemaSelection,
          });
          if (result.requiresUserInput && result.alternatives.length) {
            task!.pendingShowCandidates = result.alternatives;
            task!.pendingDecisionReason = result.reason;
            return ask("WAITING_FOR_USER", `${result.reason} Choose a show to continue.`, result.alternatives.map(candidate => String(candidate.id)), true);
          }
          if (result.requiresUserInput) {
            return ask("WAITING_FOR_USER", `${result.reason} Select a show manually in BookMyShow, then continue.`, [], false);
          }
          if (!await selectShowCandidate(result.selected!, page, result.reason, true)) return;
          continue;
        }
        if (d.type === "HANDOFF") throw new browser.Handoff(d.reason);
        if (d.type === "STOP") return update("FAILED", d.reason);
        task!.steps++;
        try {
          const target = "id" in d.action ? page.elements[d.action.id]?.name : "";
          task!.context.metrics.browserActions++;
          update("RUNNING", `AI proposed ${d.action.kind} ${target || ""}: ${d.reason}`);
          await browser.act(d.action as browser.Action);
          task!.history.push(`executed ${d.action.kind} ${target || ""}: ${d.reason}`);
          task!.context.completedSteps.push(`browser_action:${d.action.kind}`);
          update("RUNNING", `Verified action completed: ${d.action.kind} ${target || ""}`);
        } catch (e: any) {
          if (e instanceof browser.Handoff) throw e;
          task!.history.push(`failed ${d.action.kind}`);
          if (task!.history.slice(-3).filter(h => h.startsWith("failed")).length === 3) {
            return ask("WAITING_FOR_USER", "Three actions failed. Fix the page in the browser, then click Continue.");
          }
        }
      } finally {
        recordStepTime(step, stepStartedAt);
      }
    }
    update("FAILED", "Step limit reached.");
  } catch (e: any) {
    if (mine !== run) return;
    if (e instanceof browser.Handoff) {
      if (/Cloudflare|CAPTCHA|queue|rate limit|access|bot/i.test(e.message)) update("BLOCKED", e.message);
      else if (/payment|purchase|checkout/i.test(e.message)) {
        update("WAITING_FOR_USER", "A payment-related page or control was detected. TaskPilot stopped without interacting. Review the browser manually; no booking details are verified.");
      } else if (/login|OTP|password/i.test(e.message)) {
        ask("LOGIN_HANDOFF", "Please complete login/OTP manually in the browser. TaskPilot will not read or enter credentials or OTPs. When finished, click Continue.");
      } else ask("WAITING_FOR_USER", `${e.message} TaskPilot has paused. Handle this step manually, then continue if the page is safe.`);
    } else {
      task!.retryable = /Gemini is temporarily unavailable after 6 attempts|Gemini request failed after 6 attempts|Gemini returned an invalid decision/i.test(e.message);
      update("FAILED", e.message);
    }
  }
}

io.on("connection", socket => {
  socket.emit("state", { task, events: events(), browserMode, bookingDefaults });
  const reportActionError = (message: string) => socket.emit("taskpilot-error", message);
  socket.on("save-settings", (input: unknown) => {
    const parsed = BookingDefaultsSchema.safeParse(input);
    if (!parsed.success) {
      socket.emit("settings-error", "Settings are invalid. Check the time ranges and selection values.");
      return;
    }
    Object.assign(bookingDefaults, parsed.data);
    db.prepare("INSERT OR REPLACE INTO settings VALUES('booking-defaults',?)").run(JSON.stringify(bookingDefaults));
    publish();
    socket.emit("settings-saved", bookingDefaults);
  });
  const pending = new Map<string, { resolve(value: any): void; reject(error: Error): void }>();
  let selectedTabId: number | undefined;
  const extensionRequest = (kind: "observe" | "act" | "activate", action?: browser.Action & { expectedName?: string; expectedTag?: string; expectedHref?: string }) => new Promise<any>((resolve, reject) => {
    if (selectedTabId === undefined) return reject(new Error("No connected BookMyShow tab."));
    const requestId = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error("The Chrome extension did not respond in time."));
    }, 20000);
    pending.set(requestId, {
      resolve: value => { clearTimeout(timer); pending.delete(requestId); resolve(value); },
      reject: error => { clearTimeout(timer); pending.delete(requestId); reject(error); },
    });
    socket.emit("extension-command", { requestId, kind, tabId: selectedTabId, action });
  });
  socket.on("extension-result", (result: any) => {
    if (!result || typeof result.requestId !== "string") return;
    const request = pending.get(result.requestId);
    if (!request) return;
    if (typeof result.error === "string") request.reject(new Error(result.error));
    else request.resolve(result.value);
  });
  socket.on("connect-browser-tab", async (tabId: unknown) => {
    if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) return;
    selectedTabId = tabId;
    browserBridgeOwner = socket.id;
    if (task) {
      task.browserMode = "chrome-extension";
      task.context.browserSessionId ||= randomUUID();
    }
    browser.setExternalBridge({
      activate: () => extensionRequest("activate"),
      observe: () => extensionRequest("observe"),
      act: action => extensionRequest("act", action),
    });
    try {
      await browser.returnToBookingTab();
      const page = await browser.observe();
      socket.emit("browser-connected", { url: page.url, title: page.title });
      if (task) update(task.status, `Connected to your BookMyShow tab: ${page.title}`);
    } catch (e: any) {
      socket.emit("browser-connected", { error: e.message });
      if (task && e instanceof browser.Handoff && /Cloudflare|access restriction/i.test(e.message)) update("BLOCKED", e.message);
    }
  });
  socket.on("resume-existing", async () => {
    if (resumeInProgress) {
      socket.emit("taskpilot-error", "TaskPilot is already resuming this task.");
      return;
    }
    if (!task || task.status !== "FAILED" || !task.resumeAvailable || !task.approved) {
      socket.emit("taskpilot-error", "There is no interrupted task waiting to resume.");
      return;
    }
    if (!browser.isOpen() && task.browserMode !== "playwright") {
      socket.emit("taskpilot-error", "Reconnect the original BookMyShow tab before resuming.");
      return;
    }
    resumeInProgress = true;
    try {
      const page = await browser.observe();
      if (!isAllowedUrl(page.url, ["bookmyshow.com"])) {
        task.resumeAvailable = false;
        throw new browser.Handoff("The selected tab is not on an approved BookMyShow host.");
      }
      task.resumeAvailable = false;
      update("RUNNING", `Resuming the approved task on the current tab: ${page.title}`);
      await loop();
    } catch (e: any) {
      if (e instanceof browser.Handoff) {
        task.resumeAvailable = false;
        if (/Cloudflare|CAPTCHA|queue|rate limit|access|bot/i.test(e.message)) {
          update("BLOCKED", e.message);
        } else if (/payment|purchase|checkout/i.test(e.message)) {
          ask("WAITING_FOR_USER", "A payment-related page or control was detected. TaskPilot stopped without interacting. Review the browser manually.");
        } else if (/login|OTP|password/i.test(e.message)) {
          ask("LOGIN_HANDOFF", "Please complete login/OTP manually in the browser. TaskPilot will not read or enter credentials or OTPs. When finished, continue.");
        } else {
          ask("WAITING_FOR_USER", `${e.message} TaskPilot has paused. Handle this step manually, then continue if the page is safe.`);
        }
      } else {
        update("FAILED", e.message);
        socket.emit("taskpilot-error", e.message);
      }
    } finally {
      resumeInProgress = false;
    }
  });
  socket.on("retry-ai", async () => {
    if (!task || task.status !== "FAILED" || !task.retryable || !task.approved || !browser.isOpen()) {
      reportActionError("Gemini retry is not available for the current task state.");
      return;
    }
    task.retryable = false;
    task.resumeAvailable = false;
    update("RUNNING", "Retrying Gemini on the current page; no browser action is being replayed.");
    await loop();
  });
  socket.on("create", (prompt: unknown) => {
    if (active()) {
      reportActionError("A task is already active. Finish or cancel it before starting another.");
      return;
    }
    if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2000) {
      reportActionError("Enter a booking request of 1 to 2000 characters.");
      return;
    }
    const id = randomUUID();
    const instruction = prompt.trim();
    task = { id, prompt: instruction, status: "REQUIREMENTS_COLLECTION", context: createTaskContext(id, instruction, extractRequirements(instruction)), answers: [], history: [], approved: false, browserMode: browser.hasExternalBridge() ? "chrome-extension" : browserMode, steps: 0 };
    if (askForMissingRequirement()) return;
    task.context.completedSteps.push("requirements_configured");
    ask("WAITING_FOR_APPROVAL", `Is this booking request correct? Should I start?\n\n${summary(requirementsFromContext(task.context))}`, ["yes"]);
  });
  socket.on("answer", async (text: unknown) => {
    if (!task || !["WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER"].includes(task.status)) {
      reportActionError("TaskPilot is not currently waiting for an answer.");
      return;
    }
    if (typeof text !== "string" || !text.trim()) {
      reportActionError("Enter an answer before continuing.");
      return;
    }
    task.answers.push(`Q: ${task.question} A: ${text.slice(0, 500)}`);
    if (task.status === "WAITING_FOR_USER") {
      if (task.pendingShowCandidates) {
        const candidate = task.pendingShowCandidates.find(item => String(item.id) === text.trim());
        if (!candidate) {
          reportActionError("Please choose one of the listed show options.");
          return;
        }
        if (!browser.isOpen()) {
          task.resumeAvailable = true;
          return update("FAILED", "Reconnect the original BookMyShow tab, then resume this task.");
        }
        const reason = task.pendingDecisionReason || "The user chose this show.";
        task.resumeAfterAnswer = false;
        update("RUNNING", "Applying your show choice to the inspected BookMyShow page.");
        try {
          const page = await browser.observe();
          if (!await selectShowCandidate(candidate, page, reason, false)) return;
          task.pendingShowCandidates = undefined;
          task.pendingDecisionReason = undefined;
          task.context.pendingQuestion = undefined;
          task.resumeAfterAnswer = false;
          await loop();
        } catch (error) {
          const message = error instanceof Error ? error.message : "Could not apply the selected show.";
          reportActionError(message);
          update("FAILED", message);
        }
        return;
      }
      task.context.pendingQuestion = undefined;
      const resume = task.resumeAfterAnswer === true;
      task.resumeAfterAnswer = false;
      if (resume && task.approved) {
        if (!browser.isOpen()) {
          task.resumeAvailable = true;
          return update("FAILED", "Reconnect the same BookMyShow tab, then resume this task.");
        }
        task.resumeAvailable = false;
        update("RUNNING", "Answer received. Re-inspecting the current page before the next action.");
        await loop();
      } else update("WAITING_FOR_USER", "Instruction noted. Continue when your manual step is complete.");
      return;
    }
    const field = task.context.pendingQuestion?.field;
    if (!field) return update(task.status, "The pending requirement question could not be matched to a field. Please start a new task.");
    const applied = applyRequirementAnswer(task.context, field, text);
    if (applied.ok === false) {
      return ask("WAITING_FOR_REQUIREMENTS", `${applied.message} ${questionForRequirement(field)}`, [], false, field);
    }
    task.context.pendingQuestion = undefined;
    if (askForMissingRequirement()) return;
    task.context.completedSteps.push("requirements_configured");
    ask("WAITING_FOR_APPROVAL", `Is this booking request correct? Should I start?\n\n${summary(requirementsFromContext(task.context))}`, ["yes"]);
  });
  socket.on("approve", async (text: unknown) => {
    if (!task || task.status !== "WAITING_FOR_APPROVAL" || text !== "yes") {
      reportActionError("The booking request is not waiting for approval.");
      return;
    }
    task.approved = true;
    if (browserMode === "chrome-extension" && !browser.hasExternalBridge()) {
      return ask("WAITING_FOR_USER", "Connect the BookMyShow tab with the TaskPilot Chrome extension, then click Continue. TaskPilot will not open a separate Chromium browser.");
    }
    task.resumeAvailable = false;
    update("OPENING_BOOKMYSHOW", "Opening the approved BookMyShow workflow");
    try {
      if (!browser.hasExternalBridge()) {
        await browser.open(process.env.START_URL || "https://in.bookmyshow.com/");
        task.browserMode = "playwright";
      } else task.browserMode = "chrome-extension";
      task.context.browserSessionId ||= randomUUID();
      await loop();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not open the booking page.";
      task.resumeAvailable = true;
      update("FAILED", message);
      reportActionError(message);
    }
  });
  socket.on("continue", async () => {
    if (!task || !["WAITING_FOR_USER", "WAITING_FOR_HANDOFF", "BLOCKED", "LOGIN_HANDOFF"].includes(task.status)) {
      reportActionError("There is no paused browser step waiting to continue.");
      return;
    }
    if (!browser.isOpen()) {
      task.resumeAvailable = true;
      return update("FAILED", "The original browser session is unavailable. Reconnect the BookMyShow tab, then resume this task.");
    }
    task.resumeAvailable = false;
    update("RUNNING", "Inspecting the current page and continuing the original session");
    await loop();
  });
  socket.on("complete", () => {
    if (task?.status === "PAYMENT_HANDOFF") update("COMPLETED", "User confirmed that they completed or declined payment themselves.");
    else reportActionError("There is no payment handoff waiting for confirmation.");
  });
  socket.on("pause", () => {
    if (task?.status === "RUNNING") { run++; ask("WAITING_FOR_USER", "Paused. Add an instruction, or click Continue.", ["continue"]); }
    else reportActionError("The task is not currently running.");
  });
  socket.on("cancel", () => {
    if (active() || task?.resumeAvailable) {
      run++;
      if (task) task.resumeAvailable = false;
      update("CANCELLED", "Cancelled by you");
    }
    else reportActionError("There is no active task to cancel.");
  });
  socket.on("close-browser", async () => {
    run++;
    if (active() || task?.resumeAvailable) {
      if (task) task.resumeAvailable = false;
      update("CANCELLED", "Browser closed by you");
    }
    try {
      await browser.close();
    } catch (error) {
      reportActionError(error instanceof Error ? error.message : "Could not close the browser.");
    }
  });
  socket.on("disconnect", () => {
    for (const request of pending.values()) request.reject(new Error("TaskPilot UI disconnected."));
    pending.clear();
    if (browserBridgeOwner === socket.id) {
      selectedTabId = undefined;
      browserBridgeOwner = undefined;
      browser.setExternalBridge();
    }
  });
});
server.listen(3001, "127.0.0.1", () => console.log("TaskPilot server on http://127.0.0.1:3001"));
