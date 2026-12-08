import type { BrowserAction, PageSnapshot } from "../shared/types";

export const BOOKMYSHOW_HOME = "https://in.bookmyshow.com/";
const APPROVED_HOSTS = ["bookmyshow.com"];

export function isApprovedBookMyShowUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      APPROVED_HOSTS.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

export async function openBookingTab() {
  const tab = await chrome.tabs.create({ url: BOOKMYSHOW_HOME, active: true });
  if (tab.id === undefined) throw new Error("Chrome did not return an ID for the BookMyShow tab.");
  await chrome.sidePanel.setOptions({ tabId: tab.id, path: "sidepanel.html", enabled: true });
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
  const response = await chrome.tabs.sendMessage(tabId, { type: "TASKPILOT_OBSERVE" });
  if (!response || typeof response.url !== "string" || !Array.isArray(response.controls)) {
    throw new Error("The BookMyShow connector returned an invalid page snapshot. Reload the tab and continue.");
  }
  return response as PageSnapshot;
}

export async function performBookingAction(tabId: number, action: BrowserAction) {
  await focusBookingTab(tabId);
  const response = await chrome.tabs.sendMessage(tabId, { type: "TASKPILOT_ACTION", action });
  if (response?.error) throw new Error(String(response.error));
  if (!response?.ok) throw new Error("The BookMyShow page did not confirm the browser action.");
}
