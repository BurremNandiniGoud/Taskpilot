import type { BookingRequest, PageControl, PageSnapshot, TimeRange } from "./types.js";
import { sameMovie } from "./movie-matching.js";
import { bookMyShowRouteDate, calendarDate, isBookMyShowSeatLayoutRoute } from "./bookmyshow-route.js";

export function listingState(page: PageSnapshot, control: PageControl) {
  return JSON.stringify([page.documentId, page.url, page.loading, control.text, control.formatLanguage, control.href, control.venue,
    page.controls.filter(c => c.cityLabel || c.selected && c.bookingDate).map(c => [c.name, c.bookingDate])]);
}

export interface ShowtimeOption {
  control: PageControl;
  minutes: number;
}

function venueKey(value?: string | null) {
  return (value || "").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
}

export function matchesRequestedVenue(
  venue: string | undefined, request: Pick<BookingRequest, "city" | "cinema" | "location">,
) {
  const cinema = venueKey(request.cinema);
  const city = venueKey(request.city);
  const area = venueKey(request.location);
  const name = venueKey(venue);
  if (area && area !== city && !(" " + name + " ").includes(" " + area + " ")) return false;
  if (!cinema) return true;
  const branches = [cinema];
  if (area) branches.push(cinema + " " + area);
  return branches.some(branch => name === branch || name === branch + " " + city);
}

export function matchesSeatVenue(text: string, request: BookingRequest) {
  const summary = text.split(/how many (?:seats|tickets)/i)[0].slice(0, 1200);
  const venue = summary.split(/[|·•]/)[0].trim().split(/\r?\n/).at(-1);
  return matchesRequestedVenue(venue, request);
}

function clockMinutes(value: string) {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match || +match[1] > 23 || +match[2] > 59) return undefined;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function controlMinutes(name: string) {
  const matches = [...name.matchAll(/\b(\d{1,2})(?:\s*[:.]\s*([0-5]\d)|(?=\s*[ap]\.?\s*m))\s*([ap]\.?\s*m\.?)?(?!\w)/gi)];
  if (matches.length !== 1) return undefined;
  const match = matches[0];
  let hour = Number(match[1]);
  const minute = Number(match[2] || "0");
  const meridiem = (match[3] || "").toLowerCase().replace(/[^ap]/g, "");
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    hour = hour % 12 + (meridiem === "p" ? 12 : 0);
  } else if (hour > 23) {
    return undefined;
  }
  return hour * 60 + minute;
}

function headerTimes(text: string) {
  return text.replace(/[\u200b-\u200f\ufeff]/g, "").replace(/[\u00a0\u202f]/g, " ")
    .matchAll(/\b(\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?[,\s]+[a-z]{3,9}(?:[,\s]+\d{4})?)\s*[|·•]\s*(\d{1,2}(?:\s*[:.]\s*[0-5]\d|(?=\s*[ap]\.?m))\s*(?:[ap]\.?\s*m\.?)?)(?!\w)/gi);
}

// An already open seat dialog may have been reached manually. Only recover
// its show from the dated summary, never from the alternative show buttons.
export function matchingSeatHeader(page: PageSnapshot, request: BookingRequest) {
  const { movie, date, language, timeRange } = request;
  if (!movie || !date || !language || !timeRange || !isBookMyShowSeatLayoutRoute(page.url)) return;
  const header = page.text.split(/how many (?:seats|tickets)/i)[0].slice(0, 1200)
    .replace(/\s+[-–—]\s+/g, " - ");
  const title = header.split("\n").some(line => {
    const parts = line.trim().match(/^(.+) - (.+)$/);
    return parts && sameMovie(parts[1], movie) && parts[2].toLowerCase() === language.toLowerCase();
  });
  if (!title || !matchesSeatVenue(header, request)) return;
  const time = headerTimes(header).next().value?.[2]?.trim();
  if (!time) return;
  const minutes = controlMinutes(time);
  const start = clockMinutes(timeRange.start);
  const end = clockMinutes(timeRange.end);
  if (minutes === undefined || start === undefined || end === undefined ||
      minutes < start || minutes > end || !confirmedBookingShow(page, date, { minutes })) return;
  return time;
}

// The seat page repeats the chosen time among the other available show buttons.
// Read date/time pairs in the booking header independently of those alternatives.
export function confirmedBookingShow(
  page: Pick<PageSnapshot, "url" | "text" | "controls">,
  date: string,
  pending: { minutes: number; href?: string },
) {
  const routeDate = bookMyShowRouteDate(page.url);
  if (routeDate && routeDate !== date) return false;
  const selectedTimes = page.controls.filter(c => c.selected || c.selectionState === "selected")
    .map(c => controlMinutes(c.text || c.name))
    .filter(time => time !== undefined);
  if (selectedTimes.some(time => time !== pending.minutes)) return false;

  const pairs = headerTimes(page.text);
  let found = false;
  for (const [, day, time] of pairs) {
    if (calendarDate(day, date) !== date || controlMinutes(time) !== pending.minutes) return false;
    found = true;
  }
  if (found) return routeDate === date || isBookMyShowSeatLayoutRoute(page.url);
  if (routeDate !== date) return false;
  if (selectedTimes.length) return true;
  const times = page.text.split(/\n/).map(controlMinutes).filter(time => time !== undefined);
  if (times.length) return times.every(time => time === pending.minutes);
  return !!pending.href && isBookMyShowSeatLayoutRoute(page.url) &&
    new URL(pending.href).pathname === new URL(page.url).pathname;
}

export function findShowtimeOptions(controls: PageControl[], range: TimeRange): ShowtimeOption[] {
  const start = clockMinutes(range.start);
  const end = clockMinutes(range.end);
  if (start === undefined || end === undefined || start > end) return [];
  return controls
    .filter(control =>
      !control.disabled && control.availability !== "unavailable" &&
      (control.interactive || control.tag === "button" || control.tag === "a" ||
        control.role === "button" || control.role === "option"),
    )
    .flatMap(control => {
      const minutes = controlMinutes(control.text || "") ?? controlMinutes(control.name);
      return minutes !== undefined && minutes >= start && minutes <= end
        ? [{ control, minutes }]
        : [];
    })
    .sort((left, right) => left.minutes - right.minutes);
}
