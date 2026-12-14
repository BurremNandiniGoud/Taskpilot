import { DEFAULT_MODELS, DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, TASK_STORAGE_KEY } from "../shared/defaults";
import { AgentTaskCoreSchema, ScreenshotConsentSchema } from "../shared/agent-contracts";
import { redactApiKeyFragments } from "../shared/redaction";
import { BookingDefaultsSchema } from "../shared/schemas";
import type { ApiProvider, ExtensionSettings, PublicExtensionSettings, TaskState } from "../shared/types";

function isProvider(value: unknown): value is ApiProvider {
  return value === "gemini" || value === "openai";
}

function isGeminiModel(value: string) {
  return value.startsWith("gemini-") || value.startsWith("models/gemini-");
}

export function normalizeStoredSettings(value?: Record<string, unknown>): ExtensionSettings {
  if (!value) return structuredClone(DEFAULT_SETTINGS);
  const legacyApiKey = typeof value.apiKey === "string" ? value.apiKey : "";
  const savedKeys = value.apiKeys && typeof value.apiKeys === "object"
    ? value.apiKeys as Record<string, unknown>
    : {};
  const apiKeys: Record<ApiProvider, string> = {
    gemini: typeof savedKeys.gemini === "string" ? savedKeys.gemini : "",
    openai: typeof savedKeys.openai === "string" ? savedKeys.openai : "",
  };
  const legacyProvider: ApiProvider =
    (typeof value.model === "string" && isGeminiModel(value.model)) ||
    (Boolean(legacyApiKey) && !legacyApiKey.startsWith("sk-"))
      ? "gemini"
      : "openai";
  if (legacyApiKey && !apiKeys[legacyProvider]) apiKeys[legacyProvider] = legacyApiKey;

  const provider = isProvider(value.provider)
    ? value.provider
    : legacyApiKey
      ? legacyProvider
      : DEFAULT_SETTINGS.provider;
  const storedModel = typeof value.model === "string" ? value.model : "";
  const modelMatchesProvider = provider === "gemini"
    ? isGeminiModel(storedModel)
    : Boolean(storedModel) && !isGeminiModel(storedModel);
  const defaults = BookingDefaultsSchema.safeParse(value.defaults ?? DEFAULT_SETTINGS.defaults);
  if (!defaults.success) throw new Error("Saved booking defaults are invalid. Review them in Settings.");

  const usage = value.usage && typeof value.usage === "object"
    ? value.usage as Record<string, unknown>
    : {};
  return {
    provider,
    apiKeys,
    model: modelMatchesProvider ? storedModel : DEFAULT_MODELS[provider],
    defaults: defaults.data,
    usage: {
      requests: Number(usage.requests) || 0,
      inputTokens: Number(usage.inputTokens) || 0,
      outputTokens: Number(usage.outputTokens) || 0,
    },
  };
}

export async function readSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  return normalizeStoredSettings(stored[SETTINGS_STORAGE_KEY] as Record<string, unknown> | undefined);
}

export async function writeSettings(settings: ExtensionSettings) {
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
}

export function publicSettings(settings: ExtensionSettings): PublicExtensionSettings {
  return {
    provider: settings.provider,
    apiKeysConfigured: {
      gemini: settings.apiKeys.gemini.length > 0,
      openai: settings.apiKeys.openai.length > 0,
    },
    model: settings.model,
    defaults: settings.defaults,
    usage: settings.usage,
  };
}

export async function readTask(): Promise<TaskState | undefined> {
  const stored = await chrome.storage.local.get(TASK_STORAGE_KEY);
  const task = normalizeStoredTask(stored[TASK_STORAGE_KEY]);
  if (!task) return undefined;
  const sanitized: TaskState = {
    ...task,
    instruction: redactApiKeyFragments(task.instruction),
    currentStep: redactApiKeyFragments(task.currentStep),
    error: task.error ? redactApiKeyFragments(task.error) : undefined,
    pendingQuestion: task.pendingQuestion ? redactApiKeyFragments(task.pendingQuestion) : undefined,
    activity: task.activity.map(entry => ({
      ...entry,
      message: redactApiKeyFragments(entry.message),
    })),
  };
  if (JSON.stringify(task) !== JSON.stringify(sanitized)) await writeTask(sanitized);
  return sanitized;
}

export function normalizeStoredTask(value: unknown): TaskState | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Saved task state is invalid. Cancel it and start a new task.");
  }
  const raw = value as Record<string, unknown>;
  const consent = ScreenshotConsentSchema.safeParse(raw.screenshotConsent);
  const normalized = {
    ...raw,
    adapterId: typeof raw.adapterId === "string" && raw.adapterId ? raw.adapterId : "bookmyshow",
    screenshotConsent: consent.success
      ? consent.data
      : { granted: false, recipient: null, grantedAt: null },
  };
  const parsed = AgentTaskCoreSchema.safeParse(normalized);
  if (!parsed.success) {
    throw new Error("Saved task state is invalid. Cancel it and start a new task.");
  }
  return normalized as TaskState;
}

export async function writeTask(task: TaskState) {
  await chrome.storage.local.set({ [TASK_STORAGE_KEY]: task });
}
