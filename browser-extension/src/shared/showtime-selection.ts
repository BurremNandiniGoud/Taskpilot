import type { PageControl, TimeRange } from "./types.js";

export interface ShowtimeOption {
  control: PageControl;
  minutes: number;
}

function clockMinutes(value: string) {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) return undefined;
  return Number(match[1]) * 60 + Number(match[2]);
}

function controlMinutes(name: string) {
  const match = name.match(/\b(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?\b/i);
  if (!match) return undefined;
  let hour = Number(match[1]);
  const minute = Number(match[2] || "0");
  const meridiem = (match[3] || "").toLowerCase().replace(/[^ap]/g, "");
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    hour = hour % 12 + (meridiem === "p" ? 12 : 0);
  } else if (hour > 23 || (hour > 0 && hour <= 12)) {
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
      !control.disabled &&
      (control.tag === "button" || control.tag === "a" ||
        control.role === "button" || control.role === "option"),
    )
    .flatMap(control => {
      const minutes = controlMinutes(control.name);
      return minutes !== undefined && minutes >= start && minutes <= end
        ? [{ control, minutes }]
        : [];
    })
    .sort((left, right) => left.minutes - right.minutes);
}
