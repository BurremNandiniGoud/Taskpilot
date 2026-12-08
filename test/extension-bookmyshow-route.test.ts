import test from "node:test";
import assert from "node:assert/strict";
import {
  bookMyShowRouteDate,
  isBookMyShowFoodAndBeveragesRoute,
  isBookMyShowSeatLayoutRoute,
} from "../browser-extension/src/shared/bookmyshow-route.js";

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
