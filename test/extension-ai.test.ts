import test from "node:test";
import assert from "node:assert/strict";
import { parseBookingInstruction, testProviderConnection } from "../browser-extension/src/ai/api-client.js";
import { DEFAULT_BOOKING_DEFAULTS, DEFAULT_MODELS } from "../browser-extension/src/shared/defaults.js";
import type { ExtensionSettings } from "../browser-extension/src/shared/types.js";
import { ModelUnavailable } from "../browser-extension/src/ai/model-request.js";
import { prepareBookingRequest } from "../browser-extension/src/shared/booking-instruction.js";
import { localDate } from "../browser-extension/src/shared/bookmyshow-route.js";

function geminiSettings(): ExtensionSettings {
  return {
    provider: "gemini",
    apiKeys: { gemini: "AQ.testGeminiKey", openai: "" },
    model: DEFAULT_MODELS.gemini,
    defaults: DEFAULT_BOOKING_DEFAULTS,
    usage: { requests: 0, inputTokens: 0, outputTokens: 0 },
  };
}

test("a temporary 503 and a connection failure retry just the same extraction", async () => {
  const attempts: string[] = [];
  const waits: number[] = [];
  const retries: number[] = [];
  const result = await parseBookingInstruction("Book two tickets for Idupu Kayitham", geminiSettings(), {
    fetcher: async (url, options) => {
      attempts.push(String(url) + options?.body);
      if (attempts.length === 1) return new Response("busy", { status: 503, headers: { "Retry-After": "1" } });
      if (attempts.length === 2) throw new TypeError("Failed to fetch");
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ movie: "Idupu Kayitham", ticketCount: 2 }) }] } }],
        usageMetadata: { promptTokenCount: 17, candidatesTokenCount: 19 },
      });
    },
    wait: async ms => { waits.push(ms); },
    onRetry: async next => { retries.push(next); },
  });
  assert.equal(result.request.movie, "Idupu Kayitham");
  assert.equal(result.inputTokens, 17);
  assert.equal(result.outputTokens, 19);
  assert.equal(attempts.length, 3);
  assert.equal(new Set(attempts).size, 1);
  assert.deepEqual(waits, [1000, 800]);
  assert.deepEqual(retries, [2, 3]);
});

test("model failures respect cooldowns, credentials, retry limits and cancellation", async () => {
  for (const [status, body, retryAfter, count] of [
    [503, "high demand", "", 3], [502, "gateway", "", 3], [504, "", "", 3],
    [429, "rate limit", "120", 1], [429, "daily limit", "", 1], [401, "invalid key", "", 1],
    [200, "invalid json", "", 1],
  ] as const) {
    let calls = 0;
    await assert.rejects(parseBookingInstruction("Book two tickets", geminiSettings(), {
      fetcher: async () => {
        calls++;
        return new Response(body, { status, headers: { "Retry-After": retryAfter } });
      },
      wait: async () => {},
    }), error => status === 401 ? error instanceof Error && /rejected this API key/.test(error.message)
      : error instanceof ModelUnavailable);
    assert.equal(calls, count);
  }
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(parseBookingInstruction("Book two tickets", geminiSettings(), {
    signal: controller.signal,
    fetcher: async () => { calls++; return new Response("busy", { status: 503 }); },
    onRetry: async () => controller.abort(),
  }), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("local preparation preserves the requested film, date, venue, category, budget and seats", () => {
  const details = prepareBookingRequest(
    "Book two Gold tickets for iduppu Kaithal in Hyderabad at AMB Cinemas: Gachibowli tomorrow at 7:40 PM in Telugu 2D with center seats under ₹1,000.",
    DEFAULT_BOOKING_DEFAULTS,
  );
  assert.deepEqual(details, {
    movie: "Idupu Kayitham", city: "Hyderabad", date: localDate("tomorrow", DEFAULT_BOOKING_DEFAULTS.timezone),
    seatCategory: "Gold", language: "Telugu", format: "2D", ticketCount: 2,
    timeRange: { start: "19:40", end: "19:40" }, seatPosition: "Center", maxTotal: 1000,
    cinema: "AMB Cinemas: Gachibowli", location: null,
  });
  const labelled = prepareBookingRequest(
    "Movie: Gold, City: Mysuru, Language: Hindi, Format: 2D, Date: 2099-01-01, Tickets: 2, Seat position: Row G, Time: 6-9 PM, Seat category: Silver",
    DEFAULT_BOOKING_DEFAULTS,
  );
  assert.equal(labelled.movie, "Gold");
  assert.equal(labelled.city, "Mysuru");
  assert.equal(labelled.seatCategory, "Silver");
  assert.equal(labelled.seatPosition, "Row G");
  assert.equal(labelled.ticketCount, 2);
});

test("local preparation asks for missing and conflicting preferences", () => {
  const details = prepareBookingRequest(
    "Find tickets for a movie in Hyderabad tomorrow or today, Telugu or Hindi 2D, Gold or Silver.",
    DEFAULT_BOOKING_DEFAULTS,
  );
  assert.equal(details.movie, null);
  assert.equal(details.city, "Hyderabad");
  assert.equal(details.date, null);
  assert.equal(details.ticketCount, null);
  assert.equal(details.language, null);
  assert.equal(details.seatCategory, null);
  assert.equal(details.seatPosition, null);
  assert.equal(details.timeRange, null);
});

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
