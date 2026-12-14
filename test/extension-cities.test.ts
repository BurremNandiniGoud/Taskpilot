import test from "node:test";
import assert from "node:assert/strict";
import {
  requestedCity,
  bookMyShowCityMatches,
  bookMyShowCityKey,
  bookMyShowHomeCityKey,
  bookMyShowRouteCityKey,
  bookMyShowTitleCityKey,
} from "../browser-extension/src/shared/cities.js";

test("extracts destination cities and rejects the previous city on ticket pages", () => {
  assert.equal(requestedCity("Book in Sangareddy tomorrow.", "Hyderabad"), "Sangareddy");
  assert.equal(requestedCity("Switch from Sangareddy to Hyderabad today", "Sangareddy"), "Hyderabad");
  assert.equal(requestedCity("Find shows in Telugu", null), null);
  for (const [slug, wanted, other] of [["sangareddy", "Sangareddi", "Hyderabad"], ["hyd", "Hyderabad", "Sangareddy"]]) {
    const url = "https://in.bookmyshow.com/movies/" + slug + "/movie/buytickets/ET1/20261215";
    assert.equal(bookMyShowCityMatches(url, "", wanted), true);
    assert.equal(bookMyShowCityMatches(url, "", other, true), false);
  }
});

test("matches the common Mahabubnagar spellings used by requests and BookMyShow", () => {
  assert.equal(bookMyShowCityKey("Mahabubnagar"), "mahbubnagar");
  assert.equal(bookMyShowCityKey("Mahbubnagar"), "mahbubnagar");
  assert.equal(bookMyShowCityKey("Mahaboobnagar"), "mahbubnagar");
});

test("normalizes separators without conflating different cities", () => {
  assert.equal(bookMyShowCityKey("New Delhi"), bookMyShowCityKey("new-delhi"));
  assert.notEqual(bookMyShowCityKey("Mahabubnagar"), bookMyShowCityKey("Hyderabad"));
  assert.equal(bookMyShowCityKey("hyd"), bookMyShowCityKey("Hyderabad"));
});

test("extracts the current city from BookMyShow home routes", () => {
  assert.equal(
    bookMyShowHomeCityKey("https://in.bookmyshow.com/explore/home/hyderabad"),
    "hyderabad",
  );
  assert.equal(
    bookMyShowHomeCityKey("https://in.bookmyshow.com/explore/home/mahbubnagar"),
    bookMyShowCityKey("Mahabubnagar"),
  );
  assert.equal(bookMyShowHomeCityKey("https://in.bookmyshow.com/movies/hyderabad/alias-rukmini"), undefined);
});

test("extracts the city from BookMyShow category page titles", () => {
  assert.equal(
    bookMyShowTitleCityKey("Upcoming Telugu Movies 2026 | Hindi Movies Releasing This Week in Hyderabad - BookMyShow"),
    "hyderabad",
  );
  assert.equal(
    bookMyShowTitleCityKey("Upcoming Movies in Mahbubnagar - BookMyShow"),
    bookMyShowCityKey("Mahabubnagar"),
  );
});

test("keeps the verified city across routes that omit it", () => {
  const seatLayout = "https://in.bookmyshow.com/movies/hyd/seat-layout/ET00521603/AMBH/123873/20261210";
  const foodPage = "https://in.bookmyshow.com/food-and-beverages/ET00521603/AMBH/123873/20261210";

  assert.equal(bookMyShowRouteCityKey(seatLayout), "hyderabad");
  assert.equal(bookMyShowCityMatches(seatLayout, "", "Hyderabad"), true);
  assert.equal(bookMyShowCityMatches(foodPage, "", "Hyderabad"), false);
  assert.equal(bookMyShowCityMatches(foodPage, "", "Hyderabad", true), true);
  assert.equal(
    bookMyShowCityMatches(
      "https://in.bookmyshow.com/movies/mahbubnagar/seat-layout/ET00521603/AMBH/123873/20261210",
      "",
      "Hyderabad",
      true,
    ),
    false,
  );
});

test("matches a recognized route city without prior verification", () => {
  const seatLayout = "https://in.bookmyshow.com/movies/hyd/seat-layout/ET00521603/AMBH/123873/20261210";

  assert.equal(bookMyShowCityMatches(seatLayout, "", "Hyderabad"), true);
});

test("does not mistake BookMyShow's saved Kochi homepage city for Sadashivpet", () => {
  assert.equal(
    bookMyShowCityMatches("https://in.bookmyshow.com/explore/home/kochi", "", "Sadashivpet"),
    false,
  );
});

test("a recognized route city overrides conflicting prior verification", () => {
  const seatLayout = "https://in.bookmyshow.com/movies/hyd/seat-layout/ET00521603/AMBH/123873/20261210";

  assert.equal(bookMyShowCityMatches(seatLayout, "", "Mahabubnagar", true), false);
});

test("an unrecognized route slug falls back to title and prior verification", () => {
  const seatLayout = "https://in.bookmyshow.com/movies/unlisted/seat-layout/ET00521603/AMBH/123873/20261210";

  assert.equal(
    bookMyShowCityMatches(seatLayout, "Upcoming Movies in Hyderabad - BookMyShow", "Hyderabad"),
    true,
  );
  assert.equal(bookMyShowCityMatches(seatLayout, "", "Hyderabad", true), true);
  assert.equal(bookMyShowCityMatches(seatLayout, "", "Hyderabad"), false);
});
