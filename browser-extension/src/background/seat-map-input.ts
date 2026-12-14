import type { SeatMapPointerAction } from "../shared/agent-contracts.js";
import { focusBookingTab, sendContentScriptMessage } from "./browser-manager.js";

export async function dispatchBookMyShowSeatClick(
  tabId: number,
  action: SeatMapPointerAction,
) {
  await focusBookingTab(tabId);
  const response = await sendContentScriptMessage(tabId, {
    type: "TASKPILOT_SEAT_POINTER",
    action,
  });
  if (!response || typeof response !== "object") {
    throw new Error("The BookMyShow connector returned an invalid seat-pointer response.");
  }
  const result = response as { ok?: unknown; error?: unknown };
  if (typeof result.error === "string") throw new Error(result.error);
  if (result.ok !== true) throw new Error("The BookMyShow page did not confirm the seat-pointer dispatch.");
}
