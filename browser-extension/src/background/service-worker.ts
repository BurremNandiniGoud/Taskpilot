import { testProviderConnection } from "../ai/api-client";
import { BookingDefaultsSchema } from "../shared/schemas";
import {
  parseExtensionMessage,
  parseExternalExtensionMessage,
  type ExtensionMessage,
  type ExtensionResponse,
} from "../shared/messages";
import { publicSettings, readSettings, readTask, writeSettings } from "../storage/storage";
import { getCurrentTaskAdapter, getTaskAdapter } from "./task-adapters";
import { isTrustedExtensionPage, isTrustedWebAppSender } from "./message-security";
import { inspectActiveTab } from "./browser-manager";
import {
  analyzeCurrentSeatMap,
  approveSeatMapPlan,
  captureSeatMapDiagnostics,
} from "./task-manager";

async function dispatch(message: ExtensionMessage): Promise<ExtensionResponse> {
  switch (message.type) {
    case "GET_STATE": {
      const [settings, task] = await Promise.all([readSettings(), readTask()]);
      return { ok: true, state: { settings: publicSettings(settings), task } };
    }
    case "SAVE_SETTINGS": {
      const previous = await readSettings();
      const defaults = BookingDefaultsSchema.safeParse(message.defaults);
      if (!defaults.success) throw new Error("One or more booking defaults are invalid.");
      const model = message.model.trim();
      if (!model || model.length > 100) throw new Error("Enter a valid model name.");
      const apiKeys = { ...previous.apiKeys };
      if (message.apiKey.trim()) apiKeys[message.provider] = message.apiKey.trim();
      await writeSettings({ ...previous, provider: message.provider, apiKeys, model, defaults: defaults.data });
      const settings = await readSettings();
      return { ok: true, state: { settings: publicSettings(settings), task: await readTask() } };
    }
    case "TEST_PROVIDER": {
      await testProviderConnection(await readSettings());
      return { ok: true };
    }
    case "START_TASK":
      return {
        ok: true,
        task: await getTaskAdapter(message.adapterId || "bookmyshow")
          .startTask(message.instruction, message.screenshotConsent === true),
      };
    case "OBSERVE_ACTIVE_TAB":
      return { ok: true, observation: await inspectActiveTab() };
    case "CAPTURE_SEAT_MAP_DIAGNOSTICS":
      return { ok: true, seatMapScreenshot: await captureSeatMapDiagnostics() };
    case "ANALYZE_SEAT_MAP": {
      const result = await analyzeCurrentSeatMap(message.shareWithGemini);
      return { ok: true, task: result.task, seatMapScreenshot: result.screenshot };
    }
    case "APPROVE_SEAT_MAP_PLAN":
      return {
        ok: true,
        task: await approveSeatMapPlan(message.observationId, message.imageFingerprint),
      };
    case "ANSWER_REQUIREMENT":
      return { ok: true, task: await (await getCurrentTaskAdapter()).answerRequirement(message.answer) };
    case "APPROVE_TASK":
      return { ok: true, task: await (await getCurrentTaskAdapter()).approveTask() };
    case "CONTINUE_TASK":
      return { ok: true, task: await (await getCurrentTaskAdapter()).continueTask() };
    case "CHOOSE_OPTION":
      return { ok: true, task: await (await getCurrentTaskAdapter()).chooseDecisionOption(message.optionId) };
    case "CANCEL_TASK":
      return { ok: true, task: await (await getCurrentTaskAdapter()).cancelTask() };
    case "FOCUS_TAB":
      await (await getCurrentTaskAdapter()).focusTaskTab();
      return { ok: true };
    case "OPEN_OPTIONS":
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    default: {
      const unreachable: never = message;
      throw new Error(`Unsupported extension command: ${String(unreachable)}`);
    }
  }
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!isTrustedExtensionPage(sender, chrome.runtime.id)) {
    sendResponse({ ok: false, error: "This command is only available to TaskPilot extension pages." });
    return false;
  }
  const parsed = parseExtensionMessage(message);
  if (!parsed) {
    sendResponse({ ok: false, error: "The extension command is malformed or unsupported." });
    return false;
  }
  void dispatch(parsed).then(sendResponse).catch(error => {
    const response: ExtensionResponse = {
      ok: false,
      error: error instanceof Error ? error.message : "The extension command failed.",
    };
    sendResponse(response);
  });
  return true;
});

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  if (!isTrustedWebAppSender(sender, chrome.runtime.id)) {
    sendResponse({ ok: false, error: "External commands are only accepted from the TaskPilot local web app." });
    return false;
  }
  const parsed = parseExternalExtensionMessage(message);
  if (!parsed) {
    sendResponse({ ok: false, error: "The external command is malformed or unsupported." });
    return false;
  }
  void dispatch(parsed).then(sendResponse).catch(error => {
    const response: ExtensionResponse = {
      ok: false,
      error: error instanceof Error ? error.message : "The extension command failed.",
    };
    sendResponse(response);
  });
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") {
    void readTask().then(task => {
      if (task) return getTaskAdapter(task.adapterId).onTabUpdated?.(tabId, changeInfo.status!);
    });
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  void readTask().then(task => {
    if (task) return getTaskAdapter(task.adapterId).onTabRemoved?.(tabId);
  });
});

chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
});

chrome.runtime.onStartup.addListener(() => {
  void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
});
