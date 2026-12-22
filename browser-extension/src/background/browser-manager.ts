import type { BrowserAction, PageSnapshot } from "../shared/types";
import { BrowserObservationSchema, type ScreenshotConsent } from "../shared/agent-contracts";
import {
  isApprovedBookMyShowUrl,
  isSafeWebPageUrl,
  sendContentScriptMessage as sendContentScriptMessageWithRecovery,
  type ContentScriptMessage,
} from "./content-script-bridge";
import { captureSeatMapScreenshot } from "./seat-map-capture";
import type { SeatMapScreenshot } from "./seat-map-capture";
import { isBookMyShowSeatLayoutRoute } from "../shared/bookmyshow-route";
import { captureBrowserPageScreenshot, hasScreenshotConsentFor } from "./page-observation";
export { isApprovedBookMyShowUrl };

export const BOOKMYSHOW_HOME = "https://in.bookmyshow.com/";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isActionResponse(value: unknown): value is { ok?: boolean; error?: string } {
  return isRecord(value) &&
    (value.ok === undefined || typeof value.ok === "boolean") &&
    (value.error === undefined || typeof value.error === "string");
}

export function sendContentScriptMessage(
  tabId: number,
  message: ContentScriptMessage,
): Promise<unknown> {
  return sendContentScriptMessageWithRecovery(tabId, message, chrome, isApprovedBookMyShowUrl);
}

export async function openBookingTab() {
  const tab = await chrome.tabs.create({ url: BOOKMYSHOW_HOME, active: true });
  if (tab.id === undefined) throw new Error("Chrome did not return an ID for the BookMyShow tab.");
  // Inherit the window's live panel. A tab override creates a second instance.
  return tab.id;
}

export async function focusBookingTab(tabId: number) {
  const tab = await chrome.tabs.get(tabId);
  if (tab.windowId === undefined) throw new Error("The BookMyShow tab is no longer available.");
  await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.tabs.update(tabId, { active: true });
}

export async function getBookingZoom(tabId: number) {
  return chrome.tabs.getZoom(tabId);
}

export async function setBookingZoom(tabId: number, factor: number) {
  if (!Number.isFinite(factor) || factor < 0.5 || factor > 2) {
    throw new Error("The requested browser zoom is outside the safe range.");
  }
  await chrome.tabs.setZoom(tabId, factor);
}

export async function inspectBookingTab(tabId: number): Promise<PageSnapshot> {
  await focusBookingTab(tabId);
  const before = await chrome.tabs.get(tabId);
  if (!before.url || before.windowId === undefined ||
      !isApprovedBookMyShowUrl(before.url)) {
    throw new Error("The BookMyShow tab changed before its page could be inspected.");
  }
  const [activeBefore] = await chrome.tabs.query({ active: true, windowId: before.windowId });
  if (activeBefore?.id !== tabId) {
    throw new Error("The BookMyShow tab is no longer active. Inspect it again before continuing.");
  }
  const response = await sendContentScriptMessage(tabId, { type: "TASKPILOT_OBSERVE" });
  const [after, activeAfter] = await Promise.all([
    chrome.tabs.get(tabId),
    chrome.tabs.query({ active: true, windowId: before.windowId }).then(tabs => tabs[0]),
  ]);
  if (after.url !== before.url || activeAfter?.id !== tabId) {
    throw new Error("The active BookMyShow tab changed during inspection. Inspect it again before continuing.");
  }
  const parsed = BrowserObservationSchema.safeParse(response);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 5)
      .map(issue => `${issue.path.join(".") || "<root>"} (${issue.code}: ${issue.message.slice(0, 120)})`)
      .join(", ");
    throw new Error(`The BookMyShow connector returned an invalid page snapshot: ${issues}.`);
  }
  if (parsed.data.url !== before.url) {
    throw new Error("The BookMyShow connector observed a different URL than the active tab. Inspect it again.");
  }
  return parsed.data;
}

export async function inspectActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !tab.url || !isSafeWebPageUrl(tab.url)) {
    throw new Error("TaskPilot can inspect only an active HTTP or HTTPS page.");
  }
  const observedPageUrl = tab.url;
  const response = await sendContentScriptMessageWithRecovery(
    tab.id,
    { type: "TASKPILOT_OBSERVE_GENERIC" },
    chrome,
    isSafeWebPageUrl,
  );
  const parsed = BrowserObservationSchema.safeParse(response);
  if (!parsed.success) {
    throw new Error("The page returned an invalid observation. Reload the page and inspect it again.");
  }
  const [activeAfter] = tab.windowId === undefined
    ? []
    : await chrome.tabs.query({ active: true, windowId: tab.windowId });
  const currentTab = await chrome.tabs.get(tab.id);
  if (activeAfter?.id !== tab.id || currentTab.url !== observedPageUrl) {
    throw new Error("The active page changed during observation. Inspect it again before continuing.");
  }
  return parsed.data;
}

export async function captureBookingScreenshot(
  tabId: number,
  expectedUrl: string,
): Promise<SeatMapScreenshot> {
  await focusBookingTab(tabId);
  return captureSeatMapScreenshot(tabId, expectedUrl, {
    getTab: id => chrome.tabs.get(id),
    getActiveTab: async windowId => (await chrome.tabs.query({ active: true, windowId }))[0],
    captureVisibleTab: async windowId => {
      const result = await sendContentScriptMessage(tabId, { type: "TASKPILOT_SEAT_IMAGE", expectedUrl });
      if (!isRecord(result)) throw new Error("Refresh BookMyShow to load the current TaskPilot connector.");
      if (typeof result.error === "string") throw new Error(result.error);
      if (typeof result.dataUrl === "string" && result.dataUrl.startsWith("data:image/png;base64,")) {
        return result.dataUrl;
      }
      return chrome.tabs.captureVisibleTab(windowId, { format: "png" });
    },
    observeTab: async id => {
      const observation = await inspectBookingTab(id);
      if (observation.sensitiveFields ||
          (/\b(sign in|log in|login)\b/i.test(observation.text) && /\b(phone|email|otp)\b/i.test(observation.text))) {
        throw new Error("TaskPilot does not capture screenshots from login or sensitive pages.");
      }
      return observation;
    },
  });
}

export async function captureActivePageScreenshot(
  tabId: number,
  observation: PageSnapshot,
  screenshotConsent: ScreenshotConsent,
  provider: string,
) {
  return captureBrowserPageScreenshot(
    tabId,
    observation,
    screenshotConsent,
    provider,
    {
      getTab: id => chrome.tabs.get(id),
      getActiveTab: async windowId => (await chrome.tabs.query({ active: true, windowId }))[0],
      captureVisibleTab: windowId => chrome.tabs.captureVisibleTab(windowId, { format: "png" }),
    },
  );
}

export async function performBookingAction(tabId: number, action: BrowserAction) {
  await focusBookingTab(tabId);
  const response = await sendContentScriptMessage(tabId, { type: "TASKPILOT_ACTION", action });
  if (!isActionResponse(response)) {
    throw new Error("The BookMyShow connector returned an invalid action response.");
  }
  if (response.error) throw new Error(response.error);
  if (!response.ok) throw new Error("The BookMyShow page did not confirm the browser action.");
}
