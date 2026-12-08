import type { BookingRequest, TimeRange } from "./types.js";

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
  } else if (hour > 23 || (hour > 0 && hour <= 12)) {
    return undefined;
  }
  return hour * 60 + minute;
}

function formatClock(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export function parseShowtimePreference(value: string, ranges: TimeOfDayRanges): TimeRange | undefined {
  const text = value.trim().replace(/[–—]/g, "-");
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
      const inheritedMeridiem = secondMeridiem || firstMeridiem;
      const start = parseClock(first, firstMinute, firstMeridiem, inheritedMeridiem);
      const end = parseClock(second, secondMinute, secondMeridiem, inheritedMeridiem);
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

export function normalizeExplicitPreferences(
  request: BookingRequest,
  instruction: string,
  ranges: TimeOfDayRanges,
): BookingRequest {
  const promptWords = ` ${instruction.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const categoryWords = request.seatCategory
    ? ` ${request.seatCategory.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `
    : "";
  return {
    ...request,
    timeRange: parseShowtimePreference(instruction, ranges) || null,
    seatCategory: categoryWords && promptWords.includes(categoryWords) ? request.seatCategory : null,
  };
}
