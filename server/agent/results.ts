import type { Page } from "playwright";
import { redact } from "../safety.ts";
import { sites, type Plan } from "./planner.ts";

type Site = keyof typeof sites;
export const normalize = (s: string) => s.toLowerCase().replace(/_/g," ").replace(/\s+/g," ").trim();

export function contentUrl(raw: string, site: Site) {
  const url = new URL(raw, sites[site]);
  if (url.origin !== sites[site] || url.username || url.password) return;
  if (site === "youtube" && url.pathname === "/watch" && !url.searchParams.has("list")) {
    const id = url.searchParams.get("v");
    if (id && /^[\w-]{11}$/.test(id)) return url.origin + "/watch?v=" + id;
  }
  if (site === "wikipedia" && /^\/wiki\/[^/:]+$/i.test(url.pathname) && !/%(3a|2f|5c)/i.test(url.pathname))
    return url.origin + url.pathname;
  if (site === "mdn" && /^\/[a-z]{2}(?:-[a-z]{2})?\/docs\/.+/i.test(url.pathname))
    return url.origin + url.pathname;
}

export async function readResults(page: Page, site: Site) {
  const links = await page.locator([
    "a:has(h3)", "h3 a", "h2 a", "a#video-title", "a#video-title-link",
    ".mw-search-result-heading a", "main article a", ".search-results a"
  ].map(s=>s+"[href]:visible").join(",")).evaluateAll(nodes =>
    nodes.slice(0,60).map(node => {
      const a = node as HTMLAnchorElement;
      return {label:a.innerText.trim() || a.title, url:a.href};
    }));
  const seen = new Set<string>();
  return links.flatMap(({label,url}) => {
    if (!label || !/^https?:\/\//.test(url)) return [];
    const link = new URL(url);
    // Individual music videos can include an automatic radio queue.
    // Only open the named video, never a Mix or the queue.
    if (site === "youtube" && link.searchParams.get("list")?.startsWith("RD") &&
        !/^mix\s*-/i.test(label)) link.searchParams.delete("list");
    const destination = contentUrl(link.href,site);
    if (seen.has(destination || url)) return [];
    seen.add(destination || url);
    return [{label:redact(label).slice(0,180),destination}];
  });
}

type Candidate = Awaited<ReturnType<typeof readResults>>[number];
type Search = Extract<Plan,{selection?:string}>;
const words = (s:string) => new Set((normalize(s).match(/[\p{L}\p{N}]+/gu) || [])
  .map(word=>word.replace(/^(tutorial|lesson|example|video)s$/, "$1")));

export function chooseResult(rows:Candidate[], plan:Search) {
  const song = plan.action === "play" && /\bsong\b/i.test(plan.query);
  const allowed = rows.filter(row=>row.destination && (!song ||
    (/\b(song|songs|music|lyrical|audio|lyrics)\b/i.test(row.label) &&
    !/\b(trailer|reaction|full (length )?(hd )?movie)\b/i.test(row.label))));
  if (plan.selection === "first") return allowed[0];
  const terms = [...words(plan.query)];
  const scored = allowed.map(row=>{
    const tokens = words(row.label);
    // Music titles often combine words in a hashtag, e.g. #ButtaBomma.
    const hits = terms.filter((term,i)=>tokens.has(term) || (song &&
      ((i > 0 && tokens.has(terms[i-1]+term)) ||
       (i+1 < terms.length && tokens.has(term+terms[i+1]))))).length;
    return {row,hits,exact:normalize(row.label).includes(normalize(plan.query))};
  });
  return scored.filter(x=>x.exact || x.hits >= Math.max(1,Math.ceil(terms.length/2)))
    .sort((a,b)=>Number(b.exact)-Number(a.exact) || b.hits-a.hits)[0]?.row;
}
