import { parseYouTube, youtubeOrigin, youtubeSearch, type YouTubeRequest } from "./youtube.js";

const sites = new Map([
  ["youtube", youtubeOrigin + "/"],
  ["google", "https://www.google.com/"],
  ["wikipedia", "https://en.wikipedia.org/"],
  ["mdn", "https://developer.mozilla.org/"],
]);
const searches = new Map([
  ["google", "https://www.google.com/search?q="],
  ["wikipedia", "https://en.wikipedia.org/wiki/Special:Search?search="],
  ["mdn", "https://developer.mozilla.org/en-US/search?q="],
]);

export type TabCommand = { url: string; youtube?: YouTubeRequest };

// The dashboard and worker parse the same text independently. The dashboard
// cannot provide a URL, tab ID or script for the extension to execute.
export function tabCommand(instruction: string, contextualYouTube = false): TabCommand | undefined {
  const text = instruction.trim().replace(/\s+/g, " ");
  if (!text || text.length > 500) return;
  const youtube = parseYouTube(text, contextualYouTube);
  if (youtube) return { url: youtubeSearch(youtube.query), youtube };
  const command = text.replace(/^(?:(?:can|could|would) you )?(?:please )?/i, "");
  const name = command.replace(/^(?:open|launch|visit|go to|navigate to|take me to|show me) (?:the )?/i, "")
    .replace(/(?: homepage)?(?: please| in (?:a )?new tab)?[.!?]*$/i, "")
    .replace(/^english wikipedia$/i, "wikipedia").replace(/^google search$/i, "google").toLowerCase();
  const home = sites.get(name);
  if (home) return { url: home };

  const search = command.match(/^(?:search (google|wikipedia|mdn)|open (google|wikipedia|mdn) and search) for (.+)$/i);
  // Leave multi-step article selection to the managed browser.
  if (!search || /\b(?:and|then) (?:open|click|follow|select)\b/i.test(search[3])) return;
  const prefix = searches.get((search[1] || search[2]).toLowerCase());
  if (prefix) return { url: prefix + encodeURIComponent(search[3]) };
}

export const browserStatusKey = (windowId: number) => "taskpilot.browser." + windowId;
export type BrowserStatus = {
  instruction: string;
  message: string;
  busy: boolean;
  permissionTabId?: number;
};
