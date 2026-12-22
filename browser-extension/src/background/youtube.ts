import { selectVideo, youtubeAccess, youtubeHost, youtubeOrigin, youtubeSearch, type YouTubeRequest, type VideoLink } from "../shared/youtube";

// Both functions are serialized by chrome.scripting. Only read the results of
// this search and the player on the requested watch page.
function readVideos(query: string) {
  const page = new URL(location.href);
  if (page.origin !== "https://www.youtube.com" || page.pathname !== "/results" ||
      page.searchParams.get("search_query") !== query) return [];
  const links: VideoLink[] = [];
  const anchors = document.querySelectorAll<HTMLAnchorElement>(
    'a#video-title[href], a#video-title-link[href], h3 a[href], a.yt-lockup-view-model__title[href]',
  );
  for (const a of anchors) {
    if (!a.getClientRects().length || getComputedStyle(a).visibility === "hidden" ||
        a.closest("ytd-ad-slot-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer, [hidden], [aria-hidden=true]")) continue;
    const label = (a.innerText.trim() || a.title).slice(0, 200);
    if (label) links.push({ label, url: a.href });
    if (links.length >= 60) break;
  }
  return links;
}

function inspectPlayer(id: string, tryPlay: boolean) {
  const page = new URL(location.href);
  if (page.origin !== "https://www.youtube.com" || page.pathname !== "/watch" ||
      page.searchParams.get("v") !== id) return;
  const player = document.querySelector("#movie_player");
  const video = player?.querySelector<HTMLVideoElement>("video.html5-main-video");
  if (player?.matches(".ad-showing, .ad-interrupting")) return { ad: true };
  if (video?.error || document.querySelector(".ytp-error-content-wrap")?.getClientRects().length) return { error: true };
  if (!video || video.ended || video.seeking) return;
  if (video.paused && tryPlay && video.readyState >= 2) {
    void video.play().catch(() => { /* The browser may require a click on the player. */ });
    return { requested: true };
  }
  return { time: !video.paused && video.readyState >= 2 ? video.currentTime : undefined };
}

const wait = () => new Promise(resolve => setTimeout(resolve, 400));

export async function runYouTube(
  request: YouTubeRequest, windowId: number, signal: AbortSignal,
  report: (text: string) => void, resumeTabId?: number,
) {
  const { query, play, explicit, selection } = request;
  // Keep the permission request in the originating click. Search alone needs no access.
  const inspect = play || !!selection;
  const granted = inspect && await (resumeTabId === undefined
    ? chrome.permissions.request(youtubeAccess).catch(() => chrome.permissions.contains(youtubeAccess))
    : chrome.permissions.contains(youtubeAccess));
  const [current] = await chrome.tabs.query({ windowId, active: true });
  signal.throwIfAborted();
  const onYouTube = current?.url && youtubeHost(new URL(current.url).hostname);
  if (!explicit && !onYouTube) return "Select the YouTube tab and try again.";
  const url = youtubeSearch(query);
  let tab: chrome.tabs.Tab | undefined;
  if (resumeTabId !== undefined) {
    // Granting permission must never replace a tab the user has since changed.
    if (current?.id !== resumeTabId || current.pendingUrl || current.url !== url)
      return "The search tab changed. Run your instruction again to start a new search.";
    tab = current;
  } else {
    tab = !explicit && onYouTube && current.id !== undefined
      ? await chrome.tabs.update(current.id, { url })
      : await chrome.tabs.create({ windowId, url, active: true });
  }
  if (!inspect) return "Opened a YouTube search for “" + query + "”.";
  if (tab?.id === undefined) return "Could not find the YouTube tab.";
  const tabId = tab.id;
  if (!granted) return {
    message: "Opened the results. Allow YouTube access to open a matching video automatically, or choose one in the tab.",
    permissionTabId: tabId,
  };

  async function checkTab() {
    await wait();
    signal.throwIfAborted();
    const live = await chrome.tabs.get(tabId);
    signal.throwIfAborted();
    if (!live.active || live.windowId !== windowId) throw new Error("Tab changed");
    return live;
  }

  report("Searching YouTube for “" + query + "”…");
  let previous: ReturnType<typeof selectVideo>;
  let selected: ReturnType<typeof selectVideo>;
  for (let i = 0; i < 35; i++) {
    const live = await checkTab();
    if (live.pendingUrl || !live.url || live.url === "about:blank") continue;
    const page = new URL(live.url);
    if (page.origin !== youtubeOrigin || page.pathname !== "/results" || page.searchParams.get("search_query") !== query)
      return "The YouTube page changed. Check the tab and try again.";
    const [scan] = await chrome.scripting.executeScript({ target: { tabId }, func: readVideos, args: [query] });
    const match = selectVideo(scan?.result ?? [], query, selection);
    if (match && match.id === previous?.id && match.label === previous.label) {
      selected = match;
      break;
    }
    previous = match;
  }
  if (!selected) return "No matching video was confirmed. Choose a video in the YouTube results.";
  const beforePlay = await chrome.tabs.get(tabId);
  if (beforePlay.pendingUrl || !beforePlay.active || beforePlay.windowId !== windowId ||
      !beforePlay.url || new URL(beforePlay.url).origin !== youtubeOrigin ||
      new URL(beforePlay.url).pathname !== "/results" || new URL(beforePlay.url).searchParams.get("search_query") !== query)
    return "The search changed before playback. Please retry.";
  signal.throwIfAborted();
  report("Opening “" + selected.label + "”…");
  await chrome.tabs.update(tabId, { url: youtubeOrigin + "/watch?v=" + selected.id });
  let start: number | undefined;
  let tried = false;
  for (let i = 0; i < 100; i++) {
    const live = await checkTab();
    if (live.pendingUrl || !live.url) continue;
    const page = new URL(live.url);
    if (page.origin !== youtubeOrigin || page.pathname !== "/watch" || page.searchParams.get("v") !== selected.id)
      return "The video changed before playback could be confirmed.";
    if (!play) {
      if (live.status === "complete") return "Opened “" + selected.label + "” on YouTube.";
      continue;
    }
    const [check] = await chrome.scripting.executeScript({
      target: { tabId }, func: inspectPlayer, args: [selected.id, !tried && i >= 3],
    });
    const state = check?.result;
    if (state?.error) return "YouTube couldn’t play this video. Check the player for details.";
    if (state?.requested) tried = true;
    if (state?.time === undefined) {
      start = undefined;
      continue;
    }
    start ??= state.time;
    if (state.time - start >= 1) return "Playing “" + selected.label + "” on YouTube.";
  }
  return play ? "Playback wasn’t confirmed. Press Play in the YouTube tab." : "Check the video in the YouTube tab.";
}
