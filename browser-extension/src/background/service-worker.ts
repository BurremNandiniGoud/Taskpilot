import { testProviderConnection } from "../ai/api-client";
import { BookingDefaultsSchema } from "../shared/schemas";
import type { ExtensionMessage, ExtensionResponse } from "../shared/messages";
import { publicSettings, readSettings, readTask, writeSettings } from "../storage/storage";
import { isTrustedExtensionPage } from "./message-security";
import {
  answerRequirement,
  approveTask,
  cancelTask,
  chooseDecisionOption,
  continueTask,
  focusTaskTab,
  onBookingTabRemoved,
  onBookingTabUpdated,
  startTask,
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
      return { ok: true, task: await startTask(message.instruction) };
    case "ANSWER_REQUIREMENT":
      return { ok: true, task: await answerRequirement(message.answer) };
    case "APPROVE_TASK":
      return { ok: true, task: await approveTask() };
    case "CONTINUE_TASK":
      return { ok: true, task: await continueTask() };
    case "CHOOSE_OPTION":
      return { ok: true, task: await chooseDecisionOption(message.optionId) };
    case "CANCEL_TASK":
      return { ok: true, task: await cancelTask() };
    case "FOCUS_TAB":
      await focusTaskTab();
      return { ok: true };
    default: {
      const unreachable: never = message;
      throw new Error(`Unsupported extension command: ${String(unreachable)}`);
    }
  }
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  if (!isTrustedExtensionPage(sender, chrome.runtime.id)) {
    sendResponse({ ok: false, error: "This command is only available to TaskPilot extension pages." });
    return false;
  }
  void dispatch(message).then(sendResponse).catch(error => {
    const response: ExtensionResponse = {
      ok: false,
      error: error instanceof Error ? error.message : "The extension command failed.",
    };
    sendResponse(response);
  });
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete") void onBookingTabUpdated(tabId, changeInfo.status);
});

chrome.tabs.onRemoved.addListener(tabId => {
  void onBookingTabRemoved(tabId);
});

chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
});

chrome.runtime.onStartup.addListener(() => {
  void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
});
