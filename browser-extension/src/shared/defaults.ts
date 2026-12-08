import type { ApiProvider, BookingDefaults, ExtensionSettings } from "./types";

export const DEFAULT_MODELS: Record<ApiProvider, string> = {
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-4.1-mini",
};

export const DEFAULT_BOOKING_DEFAULTS: BookingDefaults = {
  timezone: "Asia/Kolkata",
  preferredTimeRange: { start: "17:00", end: "22:00" },
  timeOfDayRanges: {
    morning: { start: "06:00", end: "12:00" },
    afternoon: { start: "12:00", end: "17:00" },
    evening: { start: "17:00", end: "22:00" },
    night: { start: "20:00", end: "23:59" },
  },
  defaultSeatCategory: "Gold",
  cinemaSelection: "nearest",
  showSelection: "best_match",
  seatPreference: "adjacent",
  allowAlternativeCinema: true,
  allowAlternativeShowtime: true,
  requireApprovalForMaterialChanges: true,
  stopBeforePayment: true,
};

export const DEFAULT_SETTINGS: ExtensionSettings = {
  provider: "gemini",
  apiKeys: { gemini: "", openai: "" },
  model: DEFAULT_MODELS.gemini,
  defaults: DEFAULT_BOOKING_DEFAULTS,
  usage: { requests: 0, inputTokens: 0, outputTokens: 0 },
};

export const TASK_STORAGE_KEY = "taskpilot.currentTask";
export const SETTINGS_STORAGE_KEY = "taskpilot.settings";
