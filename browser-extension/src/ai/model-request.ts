// Only retry inference. A browser action must never be replayed by this loop.
export class ModelUnavailable extends Error {}

export type ModelRequestOptions = {
  signal?: AbortSignal;
  onRetry?: (nextAttempt: number, status?: number) => Promise<void>;
  wait?: (ms: number) => Promise<void>;
  fetcher?: typeof fetch;
};

function retryDelay(attempt: number, header: string | null) {
  const backoff = 400 * 2 ** attempt;
  if (!header) return backoff;
  const seconds = Number(header);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(delay) ? Math.max(backoff, delay) : backoff;
}

function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export async function requestModelJson(
  url: string,
  init: RequestInit,
  name: string,
  httpError: (status: number, body: string) => Error,
  timeout: number,
  { signal, onRetry, wait, fetcher = fetch }: ModelRequestOptions = {},
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(timeout);
    let response: Response | undefined;
    let body = "";
    try {
      response = await fetcher(url, {
        ...init, signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      body = await response.text();
    } catch (error) {
      signal?.throwIfAborted();
      if (!(error instanceof TypeError || error instanceof DOMException &&
          ["TimeoutError", "AbortError"].includes(error.name))) throw error;
      response = undefined;
    }
    signal?.throwIfAborted();
    if (response?.ok) {
      try {
        return JSON.parse(body);
      } catch {
        throw new ModelUnavailable(name + " returned an unreadable response.");
      }
    }
    const status = response?.status;
    const quota = status === 429 && /billing|insufficient_quota|daily limit|per day|limit:\s*0/i.test(body);
    if (response && ![408, 429, 500, 502, 503, 504].includes(response.status)) {
      throw httpError(response.status, body);
    }
    const delay = retryDelay(attempt, response?.headers.get("Retry-After") || null);
    // A longer Retry-After should defer to local preparation, never retry early.
    if (quota || delay > 5000 || attempt >= 2) {
      throw new ModelUnavailable(quota ? name + " has reached its usage limit."
        : status ? name + " is unavailable (HTTP " + status + ")." : "Could not reach " + name + ".");
    }
    await onRetry?.(attempt + 2, status);
    signal?.throwIfAborted();
    await (wait ? wait(delay) : pause(delay, signal));
  }
}
