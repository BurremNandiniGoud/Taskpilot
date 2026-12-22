import type { BookingRequest, TimeRange } from "./types.js";
import { explicitSeatPosition } from "./seat-position.js";

type TimeOfDay = "morning" | "afternoon" | "evening" | "night";
type TimeOfDayRanges = Record<TimeOfDay, TimeRange>;

function parseClock(hourValue: string, minuteValue: string | undefined, meridiemValue: string | undefined, inheritedMeridiem?: string) {
  let hour = Number(hourValue);
  const minute = Number(minuteValue || "0");
  const meridiem = (meridiemValue || inheritedMeridiem || "").toLowerCase().replace(/[^ap]/g, "");
  if (!Number.isInteger(hour) || minute < 0 || minute > 59) return undefined;
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    hour = hour % 12 + (meridiem === "p" ? 12 : 0);
  } else if (hour > 23 || (hour > 0 && hour <= 12 && !minuteValue)) {
    return undefined;
  }
  return hour * 60 + minute;
}

function formatClock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function parseShowtimePreference(value: string, ranges: TimeOfDayRanges): TimeRange | undefined {
  const text = value.trim().replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ").replace(/[–—−]/g, "-")
    .replace(/\bmidnight\b/gi, "12 AM");
  if (!text) return undefined;

  const token = String.raw`(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?`;
  const rangeMatch = text.match(new RegExp(String.raw`\b(?:(between|from)\s+)?${token}\s*(?:-|to|through|and)\s*${token}\b`, "i"));
  if (rangeMatch) {
    const first = rangeMatch[2];
    const firstMinute = rangeMatch[3];
    const firstMeridiem = rangeMatch[4];
    const second = rangeMatch[5];
    const secondMinute = rangeMatch[6];
    const secondMeridiem = rangeMatch[7];
    const hasUnambiguousTime = Boolean(
      firstMinute || secondMinute || firstMeridiem || secondMeridiem || rangeMatch[1],
    );
    if (hasUnambiguousTime) {
      const start = parseClock(first, firstMinute, firstMeridiem, +first <= 12 ? secondMeridiem : undefined);
      let end = parseClock(second, secondMinute, secondMeridiem, +second > 0 && +second <= 12 ? firstMeridiem : undefined);
      // Showtimes belong to one booking date and both endpoints are inclusive.
      // Treat "9pm–12pm" like "9pm–12am" only at the end of a late show window.
      if (start !== undefined && start > 0 && (end === 0 ||
          (start >= 18 * 60 && end === 12 * 60 && Number(second) === 12))) {
        end = 23 * 60 + 59;
      }
      return start === undefined || end === undefined || start > end
        ? undefined
        : { start: formatClock(start), end: formatClock(end) };
    }
  }

  const explicitTimes = [...text.matchAll(/\b(\d{1,2}:[0-5]\d\s*(?:a\.?m\.?|p\.?m\.?)?|\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?))\b/gi)];
  if (explicitTimes.length === 1) {
    const clock = explicitTimes[0][0].match(/(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?/i);
    if (!clock) return undefined;
    const time = parseClock(clock[1], clock[2], clock[3]);
    return time === undefined ? undefined : { start: formatClock(time), end: formatClock(time) };
  }
  if (explicitTimes.length > 1) return undefined;

  const lower = text.toLowerCase();
  const dayPart = lower.match(/\b(morning|afternoon|evening|night)\b/)?.[1] as TimeOfDay | undefined;
  if (dayPart) return { ...ranges[dayPart] };
  if (/\b(anytime|any time|flexible|earliest|first available)\b/.test(lower)) {
    return { start: "00:00", end: "23:59" };
  }
  return undefined;
}

export const movieFormats = ["2D", "3D", "IMAX 2D", "IMAX 3D", "4DX 2D", "4DX 3D", "4DX", "EPIQ", "SCREENX"];
export const commonCategories = ["Gold", "Silver", "Sofa"];

export function validSeatCategory(value?: string | null): value is string {
  if (!value?.trim() || value.length > 40 || !/\p{L}/u.test(value)) return false;
  return !/\b(?:[23]\s*[- ]?d|4\s*dx|imax|epiq|screen\s*x|dolby\s*atmos|center|centre|middle|left|right|front|back|tickets?|best available)\b/i.test(value);
}

export function statedSeatCategory(instruction: string, extracted?: string | null) {
  const words = " " + instruction.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const named = commonCategories.filter(name => words.includes(" " + name.toLowerCase() + " "));
  if (named.length > 1 || /\b(?:not|avoid|except|no)\s+(?:the\s+)?(?:gold|silver|sofa)\b/i.test(instruction)) return null;
  if (validSeatCategory(extracted) && words.includes(" " + extracted.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ")) {
    return extracted;
  }
  if (named.length === 1 && !/\b(?:movie|film)\s+(?:called\s+)?(?:gold|silver|sofa)\b/i.test(instruction)) return named[0];
  return null;
}

// Never interpret the digit from "2D" or "3D" as a ticket count.
export function explicitTicketCount(instruction: string) {
  const names = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
  const counts = new Set<number>();
  for (const match of instruction.toLowerCase().matchAll(/\b(10|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:gold|silver|sofa|center|centre|adjacent|[23]d|adult)\s+){0,3}(?:seats?|tickets?)\b/g)) {
    counts.add(Number(match[1]) || names.indexOf(match[1]));
  }
  return counts.size === 1 ? [...counts][0] : undefined;
}

export function explicitFormat(text: string) {
  const formats = [...text.toUpperCase().matchAll(/\b(?:(?:IMAX|4DX)\s+)?[23]\s*D\b|\b(?:EPIQ|4DX|SCREENX)\b/g)]
    .map(match => match[0].replace(/\s+/g, " ").replace(/([23]) D/, "$1D"));
  return new Set(formats).size === 1 ? formats[0] : null;
}

export function normalizeExplicitPreferences(
  request: BookingRequest,
  instruction: string,
  ranges: TimeOfDayRanges,
): BookingRequest {
  const promptWords = ` ${instruction.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const ticketCount = explicitTicketCount(instruction) ?? request.ticketCount;
  return {
    ...request,
    ticketCount,
    seatPosition: explicitSeatPosition(instruction, ticketCount),
    language: request.language && promptWords.includes(" " + request.language.trim().toLowerCase() + " ")
      ? request.language : null,
    format: explicitFormat(instruction),
    timeRange: parseShowtimePreference(instruction, ranges) || null,
    seatCategory: statedSeatCategory(instruction, request.seatCategory),
  };
}
