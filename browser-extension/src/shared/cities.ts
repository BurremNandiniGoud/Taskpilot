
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
  // The home-page URL contains the city selected by the user.
  const homeCity = bookMyShowHomeCityKey(url);

  if (homeCity) {
    return homeCity === bookMyShowCityKey(requestedCity);
  }

  // The page title may also contain the selected city.
  const titleCity = bookMyShowTitleCityKey(title);

  if (titleCity) {
    return titleCity === bookMyShowCityKey(requestedCity);
  }

  // A seat-layout URL can use a short or internal city slug.
  // Do not compare that slug directly with the requested city name.
  const routeCity = bookMyShowRouteCityKey(url);

  if (routeCity) {
    return previouslyVerified;
  }

  // Keep the previous verification when the page URL
  // does not provide enough information to identify the city.
  return previouslyVerified;
}
