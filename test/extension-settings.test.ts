import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MODELS } from "../browser-extension/src/shared/defaults.js";
import { redactApiKeyFragments } from "../browser-extension/src/shared/redaction.js";
import {
  normalizeStoredSettings,
  normalizeStoredTask,
  publicSettings,
} from "../browser-extension/src/storage/storage.js";

test("migrates the previously entered Gemini key and replaces the mismatched OpenAI model", () => {
  const settings = normalizeStoredSettings({
    apiKey: "AQ.exampleGeminiKey",
    model: "gpt-4.1-mini",
  });
  assert.equal(settings.provider, "gemini");
  assert.equal(settings.apiKeys.gemini, "AQ.exampleGeminiKey");
  assert.equal(settings.model, DEFAULT_MODELS.gemini);
  assert.equal(settings.apiKeys.openai, "");
});

test("keeps provider keys separate and never returns keys to extension pages", () => {
  const settings = normalizeStoredSettings({
    provider: "gemini",
    apiKeys: { gemini: "AQ.exampleGeminiKey", openai: "sk-exampleOpenAIKey" },
    model: DEFAULT_MODELS.gemini,
  });
  const visible = publicSettings(settings);
  assert.deepEqual(visible.apiKeysConfigured, { gemini: true, openai: true });
  assert.equal("apiKeys" in visible, false);
  assert.equal("apiKey" in visible, false);
});

test("redacts exposed provider-key fragments in older task activity", () => {
  const message = "Incorrect key AQ.Ab8RN**************BRnw was rejected.";
  assert.equal(redactApiKeyFragments(message), "Incorrect key [API key redacted] was rejected.");
});

test("migrates legacy tasks with screenshot consent disabled by default", () => {
  const task = normalizeStoredTask({
    id: "legacy-task",
    instruction: "Book two tickets",
    status: "RUNNING",
    currentStep: "Inspecting the page.",
    createdAt: "2026-03-01T10:00:00.000Z",
    activity: [],
    decisions: [],
  });
  assert.equal(task?.adapterId, "bookmyshow");
  assert.deepEqual(task?.screenshotConsent, {
    granted: false,
    recipient: null,
    grantedAt: null,
  });
});
