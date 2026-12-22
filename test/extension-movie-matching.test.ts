import test from "node:test";
import assert from "node:assert/strict";
import { bookingMovieTitle, findExactMovieLinks, matchesMovieResult } from "../browser-extension/src/shared/movie-matching.js";
import type { PageSnapshot } from "../browser-extension/src/shared/types.js";

test("corrects the reported dictation and selects one city-specific movie, never its sequel", () => {
  const title = "Idupu Kayitham";
  assert.equal(bookingMovieTitle("iduppu Kaithal"), title);
  assert.equal(bookingMovieTitle("iduppu Katha"), title);
  assert.equal(bookingMovieTitle("Idupu Kayitham 2"), "Idupu Kayitham 2");
  const link = (id: number, path: string) => ({id, tag:"a", name:"8/10 • Votes • Drama", disabled:false,
    href:"https://in.bookmyshow.com/movies/" + path});
  const snapshot: PageSnapshot = {
    url: "https://in.bookmyshow.com/explore/home/hyderabad", title:"", text:"", blocked:false, sensitiveFields:0,
    controls: [link(1,"hyderabad/idupu-kayitham-2/ET2"), link(2,"hyderabad/idupu-kayitham/ET1"),
      link(3,"idupu-kayitham/ET1"), link(4,"sangareddy/idupu-kayitham/ET3"),
      link(5,"hyderabad/idupu-kayitham/buytickets/ET4/20261215")],
  };
  assert.deepEqual(findExactMovieLinks(snapshot, "iduppu Kaithal", "Hyderabad").map(c=>c.id), [2]);
  const row = {id:6, tag:"li", name:"Idupu Kayitham Movies", disabled:false, movieControl:"result" as const};
  assert.ok(matchesMovieResult(row,title));
  assert.equal(matchesMovieResult({...row, name:"Idupu Kayitham 2 Movies"},title),false);
});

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
