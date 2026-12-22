export function opensBookingPanel(command: string) {
  return ["START_TASK", "APPROVE_TASK", "CONTINUE_TASK", "FOCUS_TAB"].includes(command);
}

export const panelRequestKey = (windowId: number) => "taskpilot.panel." + windowId;

export async function openLivePanel(view: "booking" | "assistant", windowId?: number) {
  // Open during the click gesture. A toolbar popup has no sender.tab.
  await chrome.sidePanel.open({ windowId: windowId ?? chrome.windows.WINDOW_ID_CURRENT });
  const id = windowId ?? (await chrome.windows.getCurrent()).id;
  if (id !== undefined) {
    // A newly opened panel may still be loading its React app.
    await chrome.storage.session.set({ [panelRequestKey(id)]: view });
  }
}
