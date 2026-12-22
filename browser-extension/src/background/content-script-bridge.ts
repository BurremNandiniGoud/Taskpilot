import type { BrowserAction } from "../shared/types.js";
import { isSafeWebPageUrl } from "../shared/page-url.js";
export { isSafeWebPageUrl } from "../shared/page-url.js";

export type ContentScriptMessage =
  | { type: "TASKPILOT_OBSERVE" }
  | { type: "TASKPILOT_SEAT_IMAGE"; expectedUrl: string }
  | { type: "TASKPILOT_OBSERVE_GENERIC" }
  | {
      type: "TASKPILOT_SEAT_POINTER";
      action: {
        expectedUrl: string;
        x: number;
        y: number;
        regionIndex: number;
        geometryFingerprint: string;
      };
    }
  | { type: "TASKPILOT_ACTION"; action: BrowserAction };

export interface ContentScriptMessagingApi {
  tabs: {
    sendMessage(tabId: number, message: ContentScriptMessage): Promise<unknown>;
    get(tabId: number): Promise<{ url?: string }>;
  };
  scripting: {
    executeScript(details: { target: { tabId: number }; files: string[] }): Promise<unknown>;
  };
}

export function isApprovedBookMyShowUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "bookmyshow.com" || url.hostname.endsWith(".bookmyshow.com"));
  } catch {
    return false;
  }
}

function isMissingContentReceiver(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /could not establish connection|receiving end does not exist/i.test(message);
}

export async function sendContentScriptMessage(
  tabId: number,
  message: ContentScriptMessage,
  api: ContentScriptMessagingApi,
  isApprovedUrl: (value: string) => boolean,
): Promise<unknown> {
  try {
    return await api.tabs.sendMessage(tabId, message);
  } catch (error) {
    if (!isMissingContentReceiver(error)) throw error;

    const tab = await api.tabs.get(tabId);
    if (!tab.url || !isApprovedUrl(tab.url)) throw error;

    await api.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
    try {
      return await api.tabs.sendMessage(tabId, message);
    } catch (retryError) {
      if (isMissingContentReceiver(retryError)) {
        throw new Error("TaskPilot injected its page connector but still could not connect. Reload the page and inspect it again.");
      }
      throw retryError;
    }
  }
}
