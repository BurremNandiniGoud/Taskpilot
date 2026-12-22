import { testProviderConnection } from "../ai/api-client";
import { openCourse, stopCourse } from "./classroom";
import { runBrowserCommand, stopBrowserCommand } from "./browser-command";
import { isCourseName } from "../../../web/launch.ts";
import { BookingDefaultsSchema } from "../shared/schemas";
import { openLivePanel, opensBookingPanel } from "../shared/live-panel";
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
  automaticSeatProposal,
  captureSeatMapDiagnostics,
  currentSeatPreview,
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
    case "GET_SEAT_MAP_PREVIEW":
      return { ok: true, seatMapScreenshot: await currentSeatPreview() };
    case "SELECT_BEST_SEATS": {
      const {task, screenshot} = await analyzeCurrentSeatMap(message.shareWithGemini, message.taskId);
      const proposal = automaticSeatProposal(task);
      if (proposal) {
        return {ok:true, task:await approveSeatMapPlan(proposal.observationId, proposal.imageFingerprint)};
      }
      return {ok:true, task, seatMapScreenshot:screenshot};
    }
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
      return { ok: true, task: await (await getCurrentTaskAdapter()).approveTask(message.autoSelectForTask) };
    case "CONTINUE_TASK":
      return { ok: true, task: await (await getCurrentTaskAdapter()).continueTask(message.autoSelectForTask) };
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
  const popup = sender.url?.endsWith("/popup.html");
  if ((popup || sender.url?.endsWith("/sidepanel.html")) && message && typeof message === "object" &&
      "type" in message && "windowId" in message && typeof message.windowId === "number" &&
      Number.isInteger(message.windowId) && message.windowId >= 0) {
    if (message.type === "RUN_BROWSER" && "instruction" in message) {
      const resumeTabId = !popup && "resumeTabId" in message && typeof message.resumeTabId === "number"
        ? message.resumeTabId : undefined;
      void runBrowserCommand(message.instruction, message.windowId, popup ? "popup" : "panel", resumeTabId)
        .then(sendResponse).catch(() => sendResponse({ok:false, error:"Browser task failed."}));
      return true;
    }
    if (message.type === "STOP_BROWSER") {
      stopBrowserCommand(message.windowId);
      sendResponse({ok:true});
      return false;
    }
    if (message.type === "STOP_COURSE") {
      stopCourse(message.windowId);
      sendResponse({ok:true});
      return false;
    }
    if (message.type === "OPEN_COURSE" && "course" in message && typeof message.course === "string" &&
        (message.course === "*" || isCourseName(message.course))) {
      if (popup) void openLivePanel("assistant", message.windowId).catch(() => {});
      void openCourse(message.course,message.windowId).then(sendResponse).catch(()=>sendResponse({error:"Course lookup failed."}));
      return true;
    }
  }
  const parsed = parseExtensionMessage(message);
  if (!parsed) {
    sendResponse({ ok: false, error: "The extension command is malformed or unsupported." });
    return false;
  }
  if (sender.url?.endsWith("/popup.html") && opensBookingPanel(parsed.type)) {
    void openLivePanel("booking", sender.tab?.windowId).catch(() => {
      // The popup's Live panel button remains available if automatic opening fails.
    });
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
  const windowId = sender.tab?.windowId;
  if (message?.type === "RUN_BROWSER" && windowId !== undefined && sender.tab?.active &&
      sender.frameId === 0 && Object.keys(message).length === 2 && "instruction" in message) {
    void runBrowserCommand(message.instruction, windowId, "dashboard")
      .then(sendResponse).catch(() => sendResponse({ok:false, error:"Browser task failed."}));
    return true;
  }
  if ((message?.type === "OPEN_ASSISTANT" || message?.type === "OPEN_BOOKING_PANEL") &&
      windowId !== undefined && Object.keys(message).length === 1) {
    void openLivePanel(message.type === "OPEN_BOOKING_PANEL" ? "booking" : "assistant", windowId)
      .then(() => sendResponse({ok:true})).catch(() => sendResponse({ok:false}));
    return true;
  }
  if (message?.type === "OPEN_COURSE" && windowId !== undefined && Object.keys(message).length === 2 &&
      isCourseName(message.course)) {
    void openLivePanel("assistant", windowId).catch(()=>{});
    void openCourse(message.course,windowId).then(sendResponse).catch(() =>
      sendResponse({error:"Classroom could not be inspected. Check extension access and retry."}));
    return true;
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
