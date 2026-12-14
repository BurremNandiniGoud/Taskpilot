import { localDate } from "../shared/bookmyshow-route.js";
import { BookingRequestSchema } from "../shared/schemas";
import { redactApiKeyFragments } from "../shared/redaction";
import type { ApiProvider, BookingRequest, ExtensionSettings } from "../shared/types";

const openAiRequestSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    movie: { type: ["string", "null"] },
    city: { type: ["string", "null"] },
    location: { type: ["string", "null"] },
    cinema: { type: ["string", "null"] },
    language: { type: ["string", "null"] },
    date: { type: ["string", "null"] },
    timeRange: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          properties: { start: { type: "string" }, end: { type: "string" } },
          required: ["start", "end"],
        },
        { type: "null" },
      ],
    },
    ticketCount: { type: ["integer", "null"] },
    seatCategory: { type: ["string", "null"] },
    maxTotal: { type: ["number", "null"] },
  },
  required: ["movie", "city", "location", "cinema", "language", "date", "timeRange", "ticketCount", "seatCategory", "maxTotal"],
};

const geminiResponseSchema = {
  type: "OBJECT",
  properties: {
    movie: { type: "STRING" },
    city: { type: "STRING" },
    location: { type: "STRING" },
    cinema: { type: "STRING" },
    language: { type: "STRING" },
    date: { type: "STRING" },
    timeStart: { type: "STRING" },
    timeEnd: { type: "STRING" },
    ticketCount: { type: "INTEGER" },
    seatCategory: { type: "STRING" },
    maxTotal: { type: "NUMBER" },
  },
  required: [
    "movie", "city", "location", "cinema", "language", "date", "timeStart", "timeEnd",
    "ticketCount", "seatCategory", "maxTotal",
  ],
};

function providerName(provider: ApiProvider) {
  return provider === "gemini" ? "Gemini" : "OpenAI";
}

function safeErrorDetail(body: string, apiKey: string) {
  let detail = "The API request failed.";
  try {
    const data = JSON.parse(body);
    if (typeof data.error?.message === "string") detail = data.error.message;
  } catch {
    return detail;
  }
  if (apiKey) detail = detail.split(apiKey).join("[API key redacted]");
  return redactApiKeyFragments(detail).slice(0, 240);
}

function providerError(provider: ApiProvider, status: number, body: string, apiKey: string) {
  if (status === 401 || status === 403) {
    return new Error(`${providerName(provider)} rejected this API key. Check that the selected provider matches the key in Settings.`);
  }
  return new Error(`${providerName(provider)} API error (${status}): ${safeErrorDetail(body, apiKey)}`);
}

function selectedModel(settings: ExtensionSettings) {
  return settings.model.trim().replace(/^models\//, "");
}

export async function testProviderConnection(settings: ExtensionSettings) {
  const apiKey = settings.apiKeys[settings.provider].trim();
  if (!apiKey) throw new Error(`Add your ${providerName(settings.provider)} API key in Settings first.`);
  const model = encodeURIComponent(selectedModel(settings));
  const isGemini = settings.provider === "gemini";
  const url = isGemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${model}`
    : `https://api.openai.com/v1/models/${model}`;
  const response = await fetch(url, {
    headers: isGemini
      ? { "x-goog-api-key": apiKey }
      : { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw providerError(settings.provider, response.status, await response.text(), apiKey);
  if (isGemini) {
    const data = await response.json();
    if (Array.isArray(data.supportedGenerationMethods) &&
        !data.supportedGenerationMethods.includes("generateContent")) {
      throw new Error(`The selected Gemini model (${settings.model}) does not support content generation.`);
    }
  }
  return true;
}

function systemInstruction(settings: ExtensionSettings, gemini = false) {
  const missingValues = gemini
    ? 'For unknown strings, use ""; for unknown ticketCount and maxTotal, use 0.'
    : "Return null for unknown values.";
  return `Extract a BookMyShow booking request into the supplied JSON schema. Do not invent missing critical values: ${missingValues} If the user did not state a showtime range or seat category, leave those values unknown so TaskPilot can ask before opening BookMyShow. Use the requested destination city, including when switching from another city. Return dates as YYYY-MM-DD. Today is ${new Intl.DateTimeFormat("en-CA", { timeZone: settings.defaults.timezone }).format(new Date())}. Convert relative dates using timezone ${settings.defaults.timezone}. For morning, afternoon, evening, or night, use these configured ranges: ${JSON.stringify(settings.defaults.timeOfDayRanges)}. Preserve explicit user constraints exactly. Never add paid extras.`;
}

function normalizedText(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.trim().toLowerCase() === "null") return null;
  return value.trim();
}

function normalizeGeminiResponse(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const fields = value as Record<string, unknown>;
  const start = normalizedText(fields.timeStart);
  const end = normalizedText(fields.timeEnd);
  const ticketCount = typeof fields.ticketCount === "number" && fields.ticketCount > 0
    ? fields.ticketCount
    : null;
  const maxTotal = typeof fields.maxTotal === "number" && fields.maxTotal > 0
    ? fields.maxTotal
    : null;
  return {
    movie: normalizedText(fields.movie),
    city: normalizedText(fields.city),
    location: normalizedText(fields.location),
    cinema: normalizedText(fields.cinema),
    language: normalizedText(fields.language),
    date: normalizedText(fields.date),
    timeRange: start && end ? { start, end } : null,
    ticketCount,
    seatCategory: normalizedText(fields.seatCategory),
    maxTotal,
  };
}

function parseStructuredRequest(decoded: unknown, provider: ApiProvider): BookingRequest {
  const normalized = provider === "gemini" ? normalizeGeminiResponse(decoded) : decoded;
  const parsed = BookingRequestSchema.safeParse(normalized);
  if (!parsed.success) {
    const details = parsed.error.issues.slice(0, 4)
      .map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`${providerName(provider)} booking request validation failed: ${details}`);
  }
  return parsed.data;
}

export async function parseBookingInstruction(
  instruction: string,
  settings: ExtensionSettings,
): Promise<{ request: BookingRequest; inputTokens: number; outputTokens: number }> {
  const provider = settings.provider;
  const apiKey = settings.apiKeys[provider].trim();
  if (!apiKey) throw new Error(`Configure your ${providerName(provider)} API key in Settings before starting.`);
  const isGemini = provider === "gemini";
  const model = selectedModel(settings);
  const response = await fetch(
    isGemini
      ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      : "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      signal: AbortSignal.timeout(30000),
      headers: {
        "Content-Type": "application/json",
        ...(isGemini
          ? { "x-goog-api-key": apiKey }
          : { Authorization: `Bearer ${apiKey}` }),
      },
      body: JSON.stringify(isGemini
        ? {
            systemInstruction: { parts: [{ text: systemInstruction(settings, true) }] },
            contents: [{ role: "user", parts: [{ text: instruction.slice(0, 2000) }] }],
            generationConfig: {
              temperature: 0,
              responseMimeType: "application/json",
              responseSchema: geminiResponseSchema,
            },
          }
        : {
            model,
            temperature: 0,
            response_format: {
              type: "json_schema",
              json_schema: {
                name: "booking_request",
                strict: true,
                schema: openAiRequestSchema,
              },
            },
            messages: [
              { role: "system", content: systemInstruction(settings) },
              { role: "user", content: instruction.slice(0, 2000) },
            ],
          }),
    },
  );
  if (!response.ok) throw providerError(provider, response.status, await response.text(), apiKey);
  const data = await response.json();
  const content = isGemini
    ? data.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("")
    : data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error(`${providerName(provider)} returned no structured booking request.`);
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(content);
  } catch {
    throw new Error(`${providerName(provider)} returned invalid JSON. No browser action was taken.`);
  }
  const explicit = instruction.match(/\b(day\s+after\s+tomorrow|tomorrow|today|\d{4}-\d\d-\d\d)\b/i);
  if (explicit && decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
    decoded = { ...decoded, date: localDate(explicit[0], settings.defaults.timezone) || null };
  }
  return {
    request: parseStructuredRequest(decoded, provider),
    inputTokens: Number(isGemini ? data.usageMetadata?.promptTokenCount : data.usage?.prompt_tokens) || 0,
    outputTokens: Number(isGemini ? data.usageMetadata?.candidatesTokenCount : data.usage?.completion_tokens) || 0,
  };
}
