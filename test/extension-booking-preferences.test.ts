import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeExplicitPreferences,
  parseShowtimePreference,
} from "../browser-extension/src/shared/booking-preferences.js";
import type { BookingRequest } from "../browser-extension/src/shared/types.js";

const ranges = {
  morning: { start: "06:00", end: "12:00" },
  afternoon: { start: "12:00", end: "17:00" },
  evening: { start: "17:00", end: "22:00" },
  night: { start: "20:00", end: "23:59" },
};

test("parses explicit time ranges, exact times, dayparts, and earliest availability", () => {
  assert.deepEqual(parseShowtimePreference("6–9 PM", ranges), { start: "18:00", end: "21:00" });
  assert.deepEqual(parseShowtimePreference("on 2026-12-14 from 18:00\u201321:00", ranges),
    { start: "18:00", end: "21:00" });
  assert.deepEqual(parseShowtimePreference("7:30pm", ranges), { start: "19:30", end: "19:30" });
  assert.deepEqual(parseShowtimePreference("evening", ranges), ranges.evening);
  assert.deepEqual(parseShowtimePreference("earliest", ranges), { start: "00:00", end: "23:59" });
  assert.deepEqual(
    parseShowtimePreference("Book 2 tickets on 2026-10-12 at 7pm.", ranges),
    { start: "19:00", end: "19:00" },
  );
});

test("rejects ambiguous or reversed showtime ranges", () => {
  assert.equal(parseShowtimePreference("6 to 9", ranges), undefined);
  assert.equal(parseShowtimePreference("10 PM to 8 PM", ranges), undefined);
});

test("asks for preferences the model inferred but the user did not state", () => {
  const request: BookingRequest = {
    movie: "Alias Rukmini",
    city: "Mahbubnagar",
    location: null,
    cinema: null,
    language: null,
    date: "2026-12-10",
    timeRange: { start: "17:00", end: "22:00" },
    ticketCount: 2,
    seatCategory: "Gold",
    maxTotal: null,
  };
  const missing = normalizeExplicitPreferences(request, "Book two tickets tomorrow.", ranges);
  assert.equal(missing.timeRange, null);
  assert.equal(missing.seatCategory, null);

  const explicit = normalizeExplicitPreferences(
    request,
    "Book two Gold tickets tomorrow evening.",
    ranges,
  );
  assert.deepEqual(explicit.timeRange, ranges.evening);
  assert.equal(explicit.seatCategory, "Gold");
});
