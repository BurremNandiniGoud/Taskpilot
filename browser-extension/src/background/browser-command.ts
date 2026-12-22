import { browserStatusKey, tabCommand, type BrowserStatus } from "../shared/browser-command";
import { openLivePanel } from "../shared/live-panel";
import { runYouTube } from "./youtube";
import { launchTarget } from "../../../web/launch.ts";
import { publicAddress } from "../../../web/open-command.ts";

const running = new Map<number, AbortController>();

export function stopBrowserCommand(windowId: number) {
  running.get(windowId)?.abort();
}

// The popup disappears as soon as a tab opens. Keep the operation in the
// worker and share only its status with the views in the originating window.
export async function runBrowserCommand(
  instruction: unknown, windowId: number, source: "dashboard" | "popup" | "panel",
  resumeTabId?: number,
) {
  if (typeof instruction !== "string" || !instruction.trim() || instruction.length > 500)
    return {ok: false, error: "Enter a browser instruction of up to 500 characters."};
  const internal = source !== "dashboard";
  // Contextual requests are checked against the live tab again in runYouTube.
  const command = tabCommand(instruction, internal);
  const url = command?.url ?? (internal ? launchTarget(instruction)?.url ??
    publicAddress(instruction.replace(/^(?:open|visit|go to)\s+/i, "")) : undefined);
  if (!url) return {ok: false, error: "Unsupported browser instruction."};
  if (running.has(windowId)) return {ok: false, error: "A browser task is already running in this window."};
  const controller = new AbortController();
  running.set(windowId, controller);
  const key = browserStatusKey(windowId);
  const report = (message: string, busy = true, permissionTabId?: number) => chrome.storage.session.set({
    [key]: { instruction, message, busy, permissionTabId } satisfies BrowserStatus,
  });
  try {
    // Both calls that need a user gesture must start before the first await.
    const panel = source === "panel" ? true : openLivePanel("assistant", windowId).then(() => true, () => false);
    void report(command?.youtube?.play || command?.youtube?.selection
      ? "Allow YouTube access if prompted to open the matching video." : "Opening the tab…");
    const result = command?.youtube
      ? await runYouTube(command.youtube, windowId, controller.signal, report, resumeTabId)
      : await chrome.tabs.create({ windowId, url, active: true }).then(() => "Opened " + new URL(url).hostname + " in a new tab.");
    if (controller.signal.aborted) await report("YouTube lookup stopped.", false);
    else if (typeof result === "string") await report(result, false);
    else await report(result.message, false, result.permissionTabId);
    // Do not expose page titles or content to the external dashboard.
    return { ok: true, panel: await panel };
  } catch {
    const error = controller.signal.aborted ? "YouTube lookup stopped." :
      "Could not complete the browser task. Keep the tab active and check extension permissions.";
    await report(error, false);
    return {ok: false, error};
  } finally {
    running.delete(windowId);
  }
}
