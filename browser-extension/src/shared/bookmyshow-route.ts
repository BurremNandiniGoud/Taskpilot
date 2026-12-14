export function localDate(value: string, timezone: string, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const normalized = value.trim().toLowerCase().replace(/\s+/g, " ");
  const offset = ["today", "tomorrow", "day after tomorrow"].indexOf(normalized);
  if (offset >= 0) {
    const result = new Date(today + "T12:00:00Z");
    result.setUTCDate(result.getUTCDate() + offset);
    return result.toISOString().slice(0, 10);
  }
  const date = calendarDate(normalized, today);
  return date && date >= today ? date : undefined;
}

export function calendarDate(label: string, anchor: string) {
  const iso = label.trim().match(/^(\d{4})-?(\d\d)-?(\d\d)$/);
  const words = label.toLowerCase().replace(/[,.\s]+/g, " ").trim();
  const date = words.match(/^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]* )?(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})(?: (\d{4}))?$/);
  if (!iso && !date) return;
  const month = iso ? +iso[2] : "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(date![2].slice(0, 3)) + 1;
  const day = iso ? +iso[3] : +date![1];
  const year = iso?.[1] || date?.[3];
  const base = +anchor.slice(0, 4);
  for (const y of year ? [+year] : [base, base + 1, base - 1]) {
    const result = new Date(Date.UTC(y, month - 1, day));
    if (result.getUTCMonth() + 1 !== month || result.getUTCDate() !== day) continue;
    if (year || Math.abs(result.getTime() - Date.parse(anchor)) < 183 * 86400000)
      return result.toISOString().slice(0, 10);
  }
}

export function bookMyShowRouteDate(value: string) {
  try {
    const path = new URL(value).pathname;
    const match = path.match(/\/(?:buytickets|seat-layout|food-and-beverages)\/.*\/(\d{8})\/?$/i);
    if (!match) return undefined;
    const compact = match[1];
    const date = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
    const parsed = new Date(`${date}T12:00:00Z`);
    return parsed.toISOString().slice(0, 10) === date ? date : undefined;
  } catch {
    return undefined;
  }
}

export function isBookMyShowSeatLayoutRoute(value: string) {
  try {
    return /^\/movies\/[^/]+\/seat-layout(?:\/|$)/i.test(new URL(value).pathname);
  } catch {
    return false;
  }
}

export function isBookMyShowFoodAndBeveragesRoute(value: string) {
  try {
    return /^\/food-and-beverages(?:\/|$)/i.test(new URL(value).pathname);
  } catch {
    return false;
  }
}
