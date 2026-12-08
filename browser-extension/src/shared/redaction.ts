const API_KEY_PATTERN = /\b(?:AIza[0-9A-Za-z_-]{8,}|AQ\.[0-9A-Za-z_*.-]{8,}|sk-[0-9A-Za-z_-]{8,})\b/g;

export function redactApiKeyFragments(value: string) {
  return value.replace(API_KEY_PATTERN, "[API key redacted]");
}
