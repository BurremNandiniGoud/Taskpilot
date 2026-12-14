import test from "node:test";
import assert from "node:assert/strict";
import { parseBookingInstruction, testProviderConnection } from "../browser-extension/src/ai/api-client.js";
import { DEFAULT_BOOKING_DEFAULTS, DEFAULT_MODELS } from "../browser-extension/src/shared/defaults.js";
import type { ExtensionSettings } from "../browser-extension/src/shared/types.js";

function geminiSettings(): ExtensionSettings {
  return {
    provider: "gemini",
    apiKeys: { gemini: "AQ.testGeminiKey", openai: "" },
    model: DEFAULT_MODELS.gemini,
    defaults: DEFAULT_BOOKING_DEFAULTS,
    usage: { requests: 0, inputTokens: 0, outputTokens: 0 },
  };
}

test("sends structured requests to Gemini and normalizes its empty-value conventions", async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = "";
  let requestBody: { generationConfig?: { responseMimeType?: string } } = {};
  let requestKey = "";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestBody = JSON.parse(String(init?.body)) as typeof requestBody;
    requestKey = new Headers(init?.headers).get("x-goog-api-key") || "";
    return new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              movie: "Alias Rukmini",
              city: "Mahabubnagar",
              location: "",
              cinema: "",
              language: "",
              date: "2026-12-09",
              timeStart: "",
              timeEnd: "",
              ticketCount: 2,
              seatCategory: "Gold",
              maxTotal: 1500,
            }),
          }],
        },
      }],
      usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 18 },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const result = await parseBookingInstruction(
      "Find two tickets for Alias Rukmini in Mahabubnagar tomorrow.",
      geminiSettings(),
    );
    assert.match(requestUrl, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent/);
    assert.equal(new URL(requestUrl).search, "");
    assert.equal(requestKey, "AQ.testGeminiKey");
    assert.equal(requestBody.generationConfig?.responseMimeType, "application/json");
    assert.equal(result.request.movie, "Alias Rukmini");
    assert.equal(result.request.location, null);
    assert.equal(result.request.timeRange, null);
    assert.equal(result.request.ticketCount, 2);
    assert.equal(result.inputTokens, 12);
    assert.equal(result.outputTokens, 18);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("reports invalid Gemini credentials without echoing any API key fragment", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { message: "Invalid key AQ.testGeminiKey" },
  }), { status: 401, headers: { "Content-Type": "application/json" } });
  try {
    await assert.rejects(
      testProviderConnection(geminiSettings()),
      error => error instanceof Error &&
        error.message.includes("Gemini rejected this API key") &&
        !error.message.includes("AQ.testGeminiKey"),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
