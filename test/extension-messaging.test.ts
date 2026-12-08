import test from "node:test";
import assert from "node:assert/strict";
import { isTrustedExtensionPage } from "../browser-extension/src/background/message-security.js";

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
