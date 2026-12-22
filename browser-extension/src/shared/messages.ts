import { z } from "zod";
import type { ApiProvider, BookingDefaults, PublicExtensionSettings, TaskState } from "./types.js";
import type { BrowserObservation, SeatMapScreenshot } from "./agent-contracts.js";

const ExtensionMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("GET_STATE") }).strict(),
  z.object({
    type: z.literal("SAVE_SETTINGS"),
    provider: z.enum(["gemini", "openai"]),
    apiKey: z.string().max(512),
    model: z.string().max(100),
    defaults: z.unknown(),
  }).strict(),
  z.object({ type: z.literal("TEST_PROVIDER") }).strict(),
  z.object({
    type: z.literal("START_TASK"),
    instruction: z.string().min(1).max(2000),
    adapterId: z.string().min(1).max(64).optional(),
    screenshotConsent: z.boolean().optional(),
  }).strict(),
  z.object({ type: z.literal("OBSERVE_ACTIVE_TAB") }).strict(),
  z.object({ type: z.literal("CAPTURE_SEAT_MAP_DIAGNOSTICS") }).strict(),
  z.object({ type: z.literal("GET_SEAT_MAP_PREVIEW") }).strict(),
  z.object({ type: z.literal("SELECT_BEST_SEATS"), taskId: z.string().min(1).max(100),
    shareWithGemini: z.literal(true) }).strict(),
  z.object({ type: z.literal("ANALYZE_SEAT_MAP"), shareWithGemini: z.boolean() }).strict(),
  z.object({
    type: z.literal("APPROVE_SEAT_MAP_PLAN"),
    observationId: z.string().min(1).max(100),
    imageFingerprint: z.string().min(1).max(100),
  }).strict(),
  z.object({ type: z.literal("ANSWER_REQUIREMENT"), answer: z.string().min(1).max(500) }).strict(),
  z.object({ type: z.literal("APPROVE_TASK"), autoSelectForTask: z.string().min(1).max(100).optional() }).strict(),
  z.object({ type: z.literal("CONTINUE_TASK"), autoSelectForTask: z.string().min(1).max(100).optional() }).strict(),
  z.object({ type: z.literal("CHOOSE_OPTION"), optionId: z.string().min(1).max(2048) }).strict(),
  z.object({ type: z.literal("CANCEL_TASK") }).strict(),
  z.object({ type: z.literal("FOCUS_TAB") }).strict(),
  z.object({ type: z.literal("OPEN_OPTIONS") }).strict(),
]);

export const ExternalExtensionMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("GET_STATE") }).strict(),
  z.object({
    type: z.literal("START_TASK"),
    instruction: z.string().min(1).max(2000),
    adapterId: z.string().min(1).max(64).optional(),
    screenshotConsent: z.boolean().optional(),
  }).strict(),
  z.object({ type: z.literal("ANSWER_REQUIREMENT"), answer: z.string().min(1).max(500) }).strict(),
  z.object({ type: z.literal("APPROVE_TASK") }).strict(),
  z.object({ type: z.literal("CONTINUE_TASK") }).strict(),
  z.object({ type: z.literal("CHOOSE_OPTION"), optionId: z.string().min(1).max(2048) }).strict(),
  z.object({ type: z.literal("CANCEL_TASK") }).strict(),
  z.object({ type: z.literal("FOCUS_TAB") }).strict(),
  z.object({ type: z.literal("OPEN_OPTIONS") }).strict(),
]);

export type ExtensionMessage = z.infer<typeof ExtensionMessageSchema>;
export type ExternalExtensionMessage = z.infer<typeof ExternalExtensionMessageSchema>;

export function parseExtensionMessage(value: unknown): ExtensionMessage | undefined {
  const parsed = ExtensionMessageSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function parseExternalExtensionMessage(value: unknown): ExternalExtensionMessage | undefined {
  const parsed = ExternalExtensionMessageSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export interface ExtensionState {
  task?: TaskState;
  settings: PublicExtensionSettings;
}

export type ExtensionResponse =
  | {
      ok: true;
      state?: ExtensionState;
      task?: TaskState;
      observation?: BrowserObservation;
      seatMapScreenshot?: SeatMapScreenshot;
    }
  | { ok: false; error: string };
