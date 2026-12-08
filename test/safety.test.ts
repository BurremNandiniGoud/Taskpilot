import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedUrl, isPayment, isSecret, isAccessBlocked, redact } from "../server/safety.ts";
import { validateBrowserAction } from "../server/action-policy.ts";
import { GEMINI_MAX_ATTEMPTS, isRetryableGeminiStatus, retryAfterMs, retryDelayMs } from "../server/retry.ts";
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
