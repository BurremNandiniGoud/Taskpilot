import type { PageControl, PageSnapshot } from "./types.js";
import { bookMyShowCityKey } from "./cities.js";

function normalized(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

// Only correct the reported whole-title transcriptions. Do not use fuzzy
// similarity to book another film or a sequel.
export function bookingMovieTitle(movie: string) {
  return /^(?:idupp?u kayitham|iduppu (?:kaithal|katha))$/.test(normalized(movie))
    ? "Idupu Kayitham" : movie.trim();
}

export function movieRoute(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !/(^|\.)bookmyshow\.com$/.test(url.hostname) ||
        url.username || url.password) return;
    const match = decodeURIComponent(url.pathname).match(/^\/movies\/(?:([^/]+)\/)?((?!buytickets\/|seat-layout\/)[^/]+)\/(buytickets\/)?(ET\d+)(?:\/|$)/i);
    if (!match) return;
    return { city: match[1], title: match[2], listing: !!match[3], event: match[4] };
  } catch {
    return;
  }
}

export function matchesMovieResult(control: PageControl, movie: string, language?: string | null) {
  if (control.movieControl !== "result" || control.disabled) return false;
  const label = normalized(control.text || control.name).replace(/^movies? | movies?$/g, "");
  return sameMovie(label, movie) || !!language && label === normalized(bookingMovieTitle(movie) + " " + language);
}

export function sameMovie(title: string, movie: string) {
  return !!normalized(movie) && normalized(title) === normalized(bookingMovieTitle(movie));
}

export function findExactMovieLinks(snapshot: PageSnapshot, movie: string, city?: string): PageControl[] {
  const results = new Map<string, PageControl>();
  for (const control of snapshot.controls) {
    if (control.tag !== "a" || !control.href || control.disabled) continue;
    const route = movieRoute(control.href);
    if (!route || route.listing || (city && route.city && bookMyShowCityKey(route.city) !== bookMyShowCityKey(city))) continue;
    if (sameMovie(route.title, movie) || sameMovie(control.name, movie)) {
      // The poster and title often point to the same event.
      if (!results.has(route.event)) results.set(route.event, control);
    }
  }
  return [...results.values()];
}
