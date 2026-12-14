
const CITY_ALIASES: Record<string, string> = {
  mahabubnagar: "mahbubnagar",
  mahbubnagar: "mahbubnagar",
  mahaboobnagar: "mahbubnagar",
  sangareddy: "sangareddy",
  sangareddi: "sangareddy",
  hyd: "hyderabad",
};

export function bookMyShowCityKey(value: string) {
  const key = value.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
  return CITY_ALIASES[key] || key;
}

export function requestedCity(prompt: string, extracted: string | null) {
  const match = prompt.match(/\b(?:from [a-z ]+? to|in)\s+([a-z]+(?: [a-z]+)??)(?=\s+(?:today|tomorrow|day after|on|at|for|between|from|with|around|after|before|\d)\b|[,!.?]|$)/i);
  if (!match) return extracted;
  const key = bookMyShowCityKey(match[1]);
  // Only override model output for explicit destinations or known city names.
  if (/^from /i.test(match[0]) || Object.values(CITY_ALIASES).includes(key)) return match[1];
  return extracted;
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
    const city = path.match(/^\/movies\/([^/]+)\/(?!buytickets\/|ET\d+(?:\/|$))[^/]+\/(?:buytickets|ET\d+)(?:\/|$)/i);
    if (city) return bookMyShowCityKey(city[1]);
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
  const routeCity = bookMyShowRouteCityKey(url);
  const requestedCityKey = bookMyShowCityKey(requestedCity);
  const recognizedRouteCities = Object.values(CITY_ALIASES);

  if (routeCity &&
      (routeCity === requestedCityKey || recognizedRouteCities.includes(routeCity) || !url.includes("/seat-layout/"))) {
    return routeCity === requestedCityKey;
  }

  const observedCity = bookMyShowHomeCityKey(url) || bookMyShowTitleCityKey(title);
  return observedCity ? observedCity === requestedCityKey : previouslyVerified;
}
