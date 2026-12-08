import type { ApiProvider, BookingDefaults, PublicExtensionSettings, TaskState } from "./types";

export type ExtensionMessage =
  | { type: "GET_STATE" }
  | { type: "SAVE_SETTINGS"; provider: ApiProvider; apiKey: string; model: string; defaults: BookingDefaults }
  | { type: "TEST_PROVIDER" }
  | { type: "START_TASK"; instruction: string }
  | { type: "ANSWER_REQUIREMENT"; answer: string }
  | { type: "APPROVE_TASK" }
  | { type: "CONTINUE_TASK" }
  | { type: "CHOOSE_OPTION"; optionId: string }
  | { type: "CANCEL_TASK" }
  | { type: "FOCUS_TAB" };

export interface ExtensionState {
  task?: TaskState;
  settings: PublicExtensionSettings;
}

export type ExtensionResponse =
  | { ok: true; state?: ExtensionState; task?: TaskState }
  | { ok: false; error: string };
