import test from "node:test";
import assert from "node:assert/strict";
import { findExactMovieLinks } from "../browser-extension/src/shared/movie-matching.js";
import type { PageSnapshot } from "../browser-extension/src/shared/types.js";

test("matches the exact visible BookMyShow movie without requiring a city in its URL", () => {
  const snapshot: PageSnapshot = {
    url: "https://in.bookmyshow.com/explore/telugu-upcoming-movies-hyderabad",
    title: "Upcoming Telugu Movies in Hyderabad - BookMyShow",
    text: "",
    blocked: false,
    sensitiveFields: 0,
    controls: [
      {
        id: 1,
        tag: "a",
        name: "Alias Rukmini",
        disabled: false,
        href: "https://in.bookmyshow.com/movies/alias-rukmini/ET00521603",
      },
      {
        id: 2,
        tag: "a",
        name: "Alias Rukmini 2",
        disabled: false,
        href: "https://in.bookmyshow.com/movies/alias-rukmini-2/ET00521604",
      },
    ],
  };

  assert.deepEqual(
    findExactMovieLinks(snapshot, "Alias rukmini").map(option => option.id),
    [1],
  );
});
