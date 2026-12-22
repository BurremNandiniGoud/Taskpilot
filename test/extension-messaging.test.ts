import test from "node:test";
import assert from "node:assert/strict";
import {
  isSafeWebPageUrl,
  isApprovedBookMyShowUrl,
  sendContentScriptMessage,
} from "../browser-extension/src/background/content-script-bridge.js";
import { safeObservationHref } from "../browser-extension/src/shared/page-url.js";
import {
  isTrustedExtensionPage,
  isTrustedWebAppSender,
} from "../browser-extension/src/background/message-security.js";
import {
  AgentTaskCoreSchema,
  BrowserActionSchema,
} from "../browser-extension/src/shared/agent-contracts.js";
import { parseExternalExtensionMessage } from "../browser-extension/src/shared/messages.js";

test("the external relay cannot request private seat previews", () => {
  assert.equal(parseExternalExtensionMessage({type:"APPROVE_TASK",autoSelectForTask:"task"}),undefined);
  assert.equal(parseExternalExtensionMessage({type:"CONTINUE_TASK",autoSelectForTask:"task"}),undefined);
  assert.equal(parseExternalExtensionMessage({type:"GET_SEAT_MAP_PREVIEW"}),undefined);
  assert.equal(parseExternalExtensionMessage({type:"SELECT_BEST_SEATS",taskId:"task",shareWithGemini:true}),undefined);
});

test("normalizes BookMyShow control links to bounded, safe page URLs", () => {
  assert.equal(
    safeObservationHref("https://in.bookmyshow.com/movies/sangareddy?token=private#seats"),
    "https://in.bookmyshow.com/movies/sangareddy",
  );
  assert.equal(safeObservationHref("javascript:alert(1)"), undefined);
  assert.equal(safeObservationHref(`https://in.bookmyshow.com/${"x".repeat(2050)}`), undefined);
});

test("allows the TaskPilot options page when Chrome supplies its tab context", () => {
  assert.equal(isTrustedExtensionPage({
    id: "taskpilot-id",
    url: "chrome-extension://taskpilot-id/options.html",
    tab: { id: 17 },
  }, "taskpilot-id"), true);
});

test("rejects other extension pages, web pages, and mismatched sender IDs", () => {
  assert.equal(isTrustedExtensionPage({
    id: "other-extension",
    url: "chrome-extension://taskpilot-id/options.html",
  }, "taskpilot-id"), false);
  assert.equal(isTrustedExtensionPage({
    id: "taskpilot-id",
    url: "https://bookmyshow.com/",
  }, "taskpilot-id"), false);
  assert.equal(isTrustedExtensionPage({
    id: "taskpilot-id",
    url: "chrome-extension://taskpilot-id/background.html",
  }, "taskpilot-id"), false);
});

test("accepts external messages only from the exact local web-app origin", () => {
  assert.equal(isTrustedWebAppSender({
    url: "http://127.0.0.1:5173/",
    tab: { id: 4 },
  }, "taskpilot-id"), true);
  for (const url of [
    "https://127.0.0.1:5173/",
    "http://127.0.0.1:5174/",
    "http://127.0.0.1.evil:5173/",
    "http://localhost:5173/",
  ]) {
    assert.equal(isTrustedWebAppSender({ url }, "taskpilot-id"), false, url);
  }
  assert.equal(isTrustedWebAppSender({
    id: "another-extension",
    url: "http://127.0.0.1:5173/",
  }, "taskpilot-id"), false);
  assert.equal(isTrustedWebAppSender({}, "taskpilot-id"), false);
});

test("external messages allow task commands but exclude settings and unknown fields", () => {
  assert.deepEqual(
    parseExternalExtensionMessage({ type: "START_TASK", instruction: "Book two tickets" }),
    { type: "START_TASK", instruction: "Book two tickets" },
  );
  assert.deepEqual(
    parseExternalExtensionMessage({
      type: "START_TASK",
      instruction: "Book two tickets",
      screenshotConsent: true,
    }),
    { type: "START_TASK", instruction: "Book two tickets", screenshotConsent: true },
  );
  assert.equal(parseExternalExtensionMessage({
    type: "START_TASK",
    instruction: "Book two tickets",
    screenshotConsent: "yes",
  }), undefined);
  assert.equal(parseExternalExtensionMessage({ type: "OBSERVE_ACTIVE_TAB" }), undefined);
  assert.equal(parseExternalExtensionMessage({ type: "SAVE_SETTINGS", apiKey: "secret" }), undefined);
  assert.equal(parseExternalExtensionMessage({ type: "TEST_PROVIDER" }), undefined);
  assert.equal(parseExternalExtensionMessage({
    type: "CANCEL_TASK",
    skipSafetyChecks: true,
  }), undefined);
});

test("generic browser actions reject coordinate-based and malformed actions", () => {
  assert.equal(BrowserActionSchema.safeParse({
    kind: "click",
    x: 120,
    y: 80,
  }).success, false);
  assert.equal(BrowserActionSchema.safeParse({
    kind: "click",
    id: 7,
    expectedName: "Search",
  }).success, true);
  assert.equal(BrowserActionSchema.safeParse({
    kind: "setRange",
    id: 8,
    expectedName: "Ticket quantity",
    value: 2,
  }).success, true);
  assert.equal(BrowserActionSchema.safeParse({
    kind: "setRange",
    id: 8,
    expectedName: "Ticket quantity",
    value: 11,
  }).success, false);
});

test("generic page observation URLs are restricted to ordinary HTTP(S) pages", () => {
  assert.equal(isSafeWebPageUrl("https://example.com/path"), true);
  assert.equal(isSafeWebPageUrl("http://localhost:5173/"), true);
  assert.equal(isSafeWebPageUrl("chrome://settings/"), false);
  assert.equal(isSafeWebPageUrl("https://user:pass@example.com/"), false);
});

test("generic task schema validates a site-independent task core", () => {
  const parsed = AgentTaskCoreSchema.safeParse({
    id: "task-1",
    instruction: "Complete a booking",
    adapterId: "bookmyshow",
    status: "RUNNING",
    currentStep: "Inspecting the current page.",
    createdAt: "2026-02-01T10:00:00.000Z",
    activity: [],
    decisions: [],
    request: { movie: "Example" },
  });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.screenshotConsent.granted, false);
  assert.equal(AgentTaskCoreSchema.safeParse({
    id: "task-1",
    instruction: "Complete a booking",
    status: "RUNNING",
    currentStep: "Inspecting the current page.",
    createdAt: "invalid date",
    activity: [],
    decisions: [],
  }).success, false);
});

test("injects the BookMyShow connector once when the tab has no message receiver", async () => {
  const calls: string[] = [];
  let sendCount = 0;
  const api = {
    tabs: {
      async sendMessage() {
        sendCount++;
        calls.push("send");
        if (sendCount === 1) throw new Error("Could not establish connection. Receiving end does not exist.");
        return { url: "https://in.bookmyshow.com/" };
      },
      async get() {
        calls.push("get");
        return { url: "https://in.bookmyshow.com/" };
      },
    },
    scripting: {
      async executeScript(details: { target: { tabId: number }; files: string[] }) {
        calls.push(`inject:${details.target.tabId}:${details.files.join(",")}`);
        return [];
      },
    },
  };

  const response = await sendContentScriptMessage(
    17,
    { type: "TASKPILOT_OBSERVE" },
    api,
    isApprovedBookMyShowUrl,
  );

  assert.deepEqual(response, { url: "https://in.bookmyshow.com/" });
  assert.deepEqual(calls, ["send", "get", "inject:17:content.js", "send"]);
});

test("does not inject the BookMyShow connector into an unapproved host", async () => {
  let injected = false;
  const api = {
    tabs: {
      async sendMessage() {
        throw new Error("Could not establish connection. Receiving end does not exist.");
      },
      async get() {
        return { url: "https://example.com/" };
      },
    },
    scripting: {
      async executeScript() {
        injected = true;
        return [];
      },
    },
  };

  await assert.rejects(
    sendContentScriptMessage(17, { type: "TASKPILOT_OBSERVE" }, api, isApprovedBookMyShowUrl),
    /Receiving end does not exist/,
  );
  assert.equal(injected, false);
});

test("injects the read-only generic observer into a user-authorized active web page", async () => {
  const calls: string[] = [];
  let sendCount = 0;
  const api = {
    tabs: {
      async sendMessage(_tabId: number, message: { type: string }) {
        calls.push(`send:${message.type}`);
        sendCount++;
        if (sendCount === 1) throw new Error("Could not establish connection. Receiving end does not exist.");
        return { url: "https://example.com/products" };
      },
      async get() {
        calls.push("get");
        return { url: "https://example.com/products?session=private" };
      },
    },
    scripting: {
      async executeScript(details: { target: { tabId: number }; files: string[] }) {
        calls.push(`inject:${details.target.tabId}:${details.files.join(",")}`);
        return [];
      },
    },
  };

  const response = await sendContentScriptMessage(
    17,
    { type: "TASKPILOT_OBSERVE_GENERIC" },
    api,
    isSafeWebPageUrl,
  );
  assert.deepEqual(response, { url: "https://example.com/products" });
  assert.deepEqual(calls, [
    "send:TASKPILOT_OBSERVE_GENERIC",
    "get",
    "inject:17:content.js",
    "send:TASKPILOT_OBSERVE_GENERIC",
  ]);
});
