import type { PageControl, PageSnapshot, TimeRange } from "./types.js";

export function listingState(page: PageSnapshot, control: PageControl) {
  return JSON.stringify([page.documentId, page.url, page.loading, control.text, control.formatLanguage, control.href, control.venue,
    page.controls.filter(c => c.cityLabel || c.selected && c.bookingDate).map(c => [c.name, c.bookingDate])]);
}

export interface ShowtimeOption {
  control: PageControl;
  minutes: number;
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
