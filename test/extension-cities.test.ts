import test from "node:test";
import assert from "node:assert/strict";
import {
  bookMyShowCityMatches,
  bookMyShowCityKey,
  bookMyShowHomeCityKey,
  bookMyShowRouteCityKey,
  bookMyShowTitleCityKey,
} from "../browser-extension/src/shared/cities.js";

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
      "https://in.bookmyshow.com/movies/mum/seat-layout/ET00521603/AMBH/123873/20261210",
      "",
      "Hyderabad",
      true,
    ),
    false,
  );
});
