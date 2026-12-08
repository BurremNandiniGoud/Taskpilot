export const GEMINI_MAX_ATTEMPTS = 6;

export function isRetryableGeminiStatus(status: number, body = "") {
  if ([500, 502, 503, 504].includes(status)) return true;
  if (status !== 429) return false;
  if (/(billing|quota exceeded|daily limit|limit:\s*0)/i.test(body)) return false;
  return /(rate|too many|retry|per minute|resource exhausted)/i.test(body);
}

export function retryDelayMs(retryIndex: number, retryAfterMs = 0, random = Math.random) {
  const backoff = Math.min(30000, 2000 * 2 ** Math.max(0, retryIndex));
  const jittered = Math.round(backoff * (0.8 + random() * 0.4));
  return Math.min(30000, Math.max(jittered, retryAfterMs));
}

export function retryAfterMs(value: string | null, now = Date.now()) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(30000, seconds * 1000);
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? 0 : Math.min(30000, Math.max(0, timestamp - now));
}
