const CITY_ALIASES: Record<string, string> = {
  mahabubnagar: "mahbubnagar",
  mahbubnagar: "mahbubnagar",
  mahaboobnagar: "mahbubnagar",
  hyd: "hyderabad",
};

export function bookMyShowCityKey(value: string) {
  const key = value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
  return CITY_ALIASES[key] || key;
}

export function bookMyShowHomeCityKey(value: string) {
  try {
    const match = new URL(value).pathname.match(/\/explore\/home\/([^/]+)/i);
    return match ? bookMyShowCityKey(decodeURIComponent(match[1])) : undefined;
  } catch {
    return undefined;
  }
}

export function bookMyShowRouteCityKey(value: string) {
  try {
    const path = new URL(value).pathname;
    const match = path.match(/^\/movies\/([^/]+)\/seat-layout(?:\/|$)/i);
    return match ? bookMyShowCityKey(match[1]) : undefined;
  } catch {
    return undefined;
  }
}

export function bookMyShowTitleCityKey(title: string) {
  const match = title.match(/\bin\s+(.+?)\s*-\s*BookMyShow\s*$/i);
  return match ? bookMyShowCityKey(match[1]) : undefined;
}

export function bookMyShowCityMatches(
  url: string,
  title: string,
  requestedCity: string,
  previouslyVerified = false,
) {
  const observedCity = bookMyShowRouteCityKey(url) ||
    bookMyShowHomeCityKey(url) ||
    bookMyShowTitleCityKey(title);
  return observedCity ? observedCity === bookMyShowCityKey(requestedCity) : previouslyVerified;
}
