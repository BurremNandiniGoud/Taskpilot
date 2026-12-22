import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeExplicitPreferences,
  parseShowtimePreference,
  explicitTicketCount,
  statedSeatCategory,
  validSeatCategory,
} from "../browser-extension/src/shared/booking-preferences.js";
import type { BookingRequest } from "../browser-extension/src/shared/types.js";
import { explicitSeatPosition, parseSeatPosition } from "../browser-extension/src/shared/seat-position.js";
import { prepareBookingRequest } from "../browser-extension/src/shared/booking-instruction.js";
import { DEFAULT_BOOKING_DEFAULTS } from "../browser-extension/src/shared/defaults.js";
import { findShowtimeOptions } from "../browser-extension/src/shared/showtime-selection.js";

test("takes seating directions, row names or a full group of adjacent seats", () => {
  assert.equal(parseSeatPosition("no preference",2),"Best available");
  assert.equal(parseSeatPosition("Centre",2),"Center");
  assert.equal(parseSeatPosition("Row g",2),"Row G");
  assert.equal(parseSeatPosition("aa06 and aa05",2),"AA5, AA6");
  for (const invalid of ["G5, G7","G5","G5, G5","G1, H2","front or back","G0, G1"]) {
    assert.equal(parseSeatPosition(invalid,2),undefined);
  }
  assert.equal(explicitSeatPosition("Book 2 seats in the centre",2),"Center");
  assert.equal(explicitSeatPosition("Book seats G5 and G6 in Gold",2),"G5, G6");
  assert.equal(explicitSeatPosition("Get seats in row G",2),"Row G");
  assert.equal(explicitSeatPosition("Book 2 tickets, front row or back row",2),null);
  assert.equal(explicitSeatPosition("Book 2 tickets, avoid the front row",2),null);
  assert.equal(explicitSeatPosition("Book 2 tickets for The Last Stand in Telugu 3D",2),null);
});

const ranges = {
  morning: { start: "06:00", end: "12:00" },
  afternoon: { start: "12:00", end: "17:00" },
  evening: { start: "17:00", end: "22:00" },
  night: { start: "20:00", end: "23:59" },
};

test("separates movie format, ticket count and seat price category", () => {
  for (const value of ["2D","2 D","3D","IMAX 2D","4DX","ScreenX","Center"]) {
    assert.equal(validSeatCategory(value),false);
  }
  assert.equal(validSeatCategory("Recliner"),true);
  assert.equal(statedSeatCategory("2 tickets for the 2D show","2D"),null);
  assert.equal(statedSeatCategory("4 gold tickets in Telugu 2D","2D"),"Gold");
  assert.equal(statedSeatCategory("Book two tickets in Silver or Gold","Gold"),null);
  assert.equal(explicitTicketCount("2D in Telugu, four gold seats"),4);
  assert.equal(explicitTicketCount("2D show at 6pm"),undefined);
  const request = normalizeExplicitPreferences({
    movie:"Example",city:"Sangareddy",language:"Telugu",seatCategory:"2D",ticketCount:2,
    location:null,cinema:null,date:"2026-12-15",timeRange:null,maxTotal:null,
  },"Book 4 gold tickets in Telugu 2D, center seats at 6pm",ranges);
  assert.equal(request.format,"2D");
  assert.equal(request.seatCategory,"Gold");
  assert.equal(request.ticketCount,4);
  assert.equal(request.seatPosition,"Center");
});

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

test("keeps the full late show window in a booking request and a follow-up answer", () => {
  const late = { start: "21:00", end: "23:59" };
  for (const text of ["9pm-12pm", "9pm -12pm", "9 PM – 12:00 PM", "9pm through midnight", "9pm to 12am", "21:00–00:00"]) {
    assert.deepEqual(parseShowtimePreference(text, ranges), late, text);
  }
  const prompt = "Book 2 tickets for Idupu kayitham in Hyderabad for 9pm-12pm shoe telugu 2D gold seat category and center seats";
  const request = prepareBookingRequest(prompt, DEFAULT_BOOKING_DEFAULTS);
  assert.deepEqual(request.timeRange, late);
  assert.equal(request.ticketCount, 2);
  assert.equal(request.seatCategory?.toLowerCase(), "gold");
  assert.equal(request.seatPosition, "Center");
  const times = ["12:00 AM", "12:00 PM", "8:59 PM", "11:59 PM", "9:45 PM", "9:00 PM"];
  const shows = findShowtimeOptions(times.map((name, id) => ({name, id, disabled: false, tag: "button"})), request.timeRange!);
  assert.deepEqual(shows.map(show => show.control.name), ["9:00 PM", "9:45 PM", "11:59 PM"]);
  assert.deepEqual(parseShowtimePreference("9am–12pm", ranges), { start: "09:00", end: "12:00" });
  assert.deepEqual(parseShowtimePreference("12pm", ranges), { start: "12:00", end: "12:00" });
  assert.deepEqual(parseShowtimePreference("9pm", ranges), { start: "21:00", end: "21:00" });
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
