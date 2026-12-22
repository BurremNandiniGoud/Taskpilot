export const youtubeOrigin = "https://www.youtube.com";
export const youtubeHost = (host: string) => ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(host);
export const youtubeSearch = (query: string) => youtubeOrigin + "/results?search_query=" + encodeURIComponent(query);
export const youtubeAccess = { origins: [youtubeOrigin + "/*"] };

export type YouTubeRequest = {
  query: string;
  play: boolean;
  explicit: boolean;
  selection?: "first" | "closest";
};

export function youtubeRequest(instruction: string, host: string): YouTubeRequest | undefined {
  return parseYouTube(instruction, youtubeHost(host));
}

export function parseYouTube(instruction: string, contextual: boolean): YouTubeRequest | undefined {
  let text = instruction.trim().replace(/\s+/g, " ").replace(/[.?!]+$/, "")
    .replace(/^(?:(?:could|can|would) you )?(?:please )?/i, "").replace(/,? please$/i, "")
    .replace(/ in (?:a )?new tab$/i, "");
  let explicit = false;
  const site = () => { explicit = true; return ""; };
  text = text.replace(/^(?:open you ?tube,? (?:and then |and |then )?|on you ?tube,? )/i, site)
    .replace(/ on you ?tube$/i, site)
    .replace(/^search (?:on )?you ?tube for /i, () => { explicit = true; return "search for "; });
  const search = /^search for /i.test(text);
  if (!search && !/^play /i.test(text)) return;
  const playSuffix = /,? (?:and |then |and then )play (?:it|the (?:song|video|first result|first video))$/i;
  const play = !search || playSuffix.test(text);
  const follow = search && text.match(/,? (?:and |then )open (?:the )?(first|closest)(?: matching)? (?:result|video)$/i);
  if (follow) text = text.slice(0, follow.index);
  const query = text.replace(/^(?:search for|play) /i, "").replace(playSuffix, "")
    .replace(/ on you ?tube$/i, site).replace(/["“”]/g, "").trim();
  if ((!explicit && !contextual) || !query || query.length > 180) return;
  if (follow) return { query, play, explicit, selection: follow[1].toLowerCase() === "first" ? "first" : "closest" };
  return { query, play, explicit };
}

export type VideoLink = { label: string; url: string };

// Only navigate to an individual video. YouTube often appends a radio queue
// to a song's URL, so rebuild the address from the video ID alone.
function videoId(link: VideoLink) {
  if (!URL.canParse(link.url, youtubeOrigin) || /^mix\s*[-–—]/i.test(link.label)) return;
  const url = new URL(link.url, youtubeOrigin);
  const id = url.searchParams.get("v");
  const list = url.searchParams.get("list");
  if (url.origin !== youtubeOrigin || url.username || url.password || url.pathname !== "/watch" ||
      (list !== null && !list.startsWith("RD")) || !id || !/^[\w-]{11}$/.test(id)) return;
  return id;
}

const compact = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export function selectVideo(links: VideoLink[], query: string, selection?: YouTubeRequest["selection"]) {
  const song = /\bsongs?\b/i.test(query);
  const title = query.replace(/\b(?:songs?|videos?)\b/gi, " ");
  const terms = title.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!terms?.length) return;
  let best: { id: string; label: string; score: number } | undefined;
  for (const link of links) {
    const id = videoId(link);
    if (!id) continue;
    if (song && (/\b(?:trailer|reaction|full (?:length |hd )?movie)\b/i.test(link.label) ||
        !/\b(?:song|songs|music|lyrical|audio|lyrics|official video)\b/i.test(link.label))) continue;
    // Speech recognition may join words that YouTube separates or vice versa.
    const label = compact(link.label);
    const exact = label.includes(compact(title));
    if (selection === "first") return { id, label: link.label, score: 0 };
    const hits = terms.filter(term => label.includes(term.replace(/^(tutorial|lesson|example)s$/, "$1"))).length;
    if (!exact && hits < Math.ceil(terms.length * 0.75)) continue;
    const score = hits + Number(exact) * terms.length;
    if (!best || score > best.score) best = { id, label: link.label, score };
  }
  return best;
}
