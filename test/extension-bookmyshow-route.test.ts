import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarDate,
  localDate,
  bookMyShowRouteDate,
  isBookMyShowFoodAndBeveragesRoute,
  isBookMyShowSeatLayoutRoute,
} from "../browser-extension/src/shared/bookmyshow-route.js";

test("resolves booking days in the configured timezone and validates calendar cells", () => {
  const now = new Date("2026-12-30T19:00:00Z");
  const parse = (input: string) => localDate(input, "Asia/Kolkata", now);
  assert.equal(parse("today"), "2026-12-31");
  assert.equal(parse("tomorrow"), "2027-01-01");
  assert.equal(parse("day after tomorrow"), "2027-01-02");
  assert.equal(parse("2027-01-05"), "2027-01-05");
  assert.equal(parse("2026-12-30"), undefined);
  assert.equal(parse("2027-02-29"), undefined);
  assert.equal(calendarDate("FRI\n01\nJAN", "2026-12-31"), "2027-01-01");
  assert.equal(calendarDate("15", "2026-12-14"), undefined);
});

test("extracts dates from movie ticket and seat-layout routes", () => {
  assert.equal(
    bookMyShowRouteDate("https://in.bookmyshow.com/movies/hyd/seat-layout/ET00521603/AMBH/123794/20261209"),
    "2026-12-09",
  );
  assert.equal(
    bookMyShowRouteDate("https://in.bookmyshow.com/buytickets/alias-rukmini/AMBH/123794/20261210"),
    "2026-12-10",
  );
  assert.equal(
    bookMyShowRouteDate("https://in.bookmyshow.com/food-and-beverages/ET00521603/AMBH/123873/20261210"),
    "2026-12-10",
  );
  assert.equal(bookMyShowRouteDate("https://in.bookmyshow.com/movies/alias-rukmini/ET00521603"), undefined);
  assert.equal(
    bookMyShowRouteDate("https://in.bookmyshow.com/movies/hyd/seat-layout/ET00521603/AMBH/123794/20261309"),
    undefined,
  );
});

test("identifies seat-layout and food-and-beverages routes", () => {
  const seatLayout = "https://in.bookmyshow.com/movies/hyd/seat-layout/ET00521603/AMBH/123873/20261210";
  const foodPage = "https://in.bookmyshow.com/food-and-beverages/ET00521603/AMBH/123873/20261210";

  assert.equal(isBookMyShowSeatLayoutRoute(seatLayout), true);
  assert.equal(isBookMyShowSeatLayoutRoute(foodPage), false);
  assert.equal(isBookMyShowFoodAndBeveragesRoute(foodPage), true);
});
