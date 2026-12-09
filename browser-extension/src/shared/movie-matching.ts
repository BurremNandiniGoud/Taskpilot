import type { PageControl, PageSnapshot } from "./types.js";

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function findExactMovieLinks(snapshot: PageSnapshot, movie: string): PageControl[] {
  const wanted = normalized(movie);
  return snapshot.controls.filter(control => {
    if (control.tag !== "a" || !control.href || control.disabled) return false;
    try {
      const url = new URL(control.href);
      const segments = url.pathname.split("/").filter(Boolean);
      return url.protocol === "https:" &&
        segments[0] === "movies" &&
        segments.length >= 2 &&
        (normalized(control.name) === wanted || normalized(segments[1]) === wanted);
    } catch {
      return false;
    }
  });
}
