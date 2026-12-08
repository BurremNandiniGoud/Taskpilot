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
