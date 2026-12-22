import { launchTarget, requestedCourse } from "./launch.ts";

export function publicAddress(value:string) {
  const raw = value.trim();
  if (/[\s\\\u0000-\u001f]/.test(raw)) return;
  const match = raw.match(/^(?:https:\/\/)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})(?:[/?#].*)?$/i);
  if (!match || !launchTarget("open "+match[1])) return;
  try {
    const url = new URL(/^https:\/\//i.test(raw) ? raw : "https://"+raw);
    if (url.hostname === match[1].toLowerCase()) return url.href;
  } catch { return; }
}

export function openCommand(text:string) {
  if (requestedCourse(text)) return;
  const command = text.trim().match(/^(?:(?:can|could|would) you )?(?:please )?(?:open|start|launch|visit|go to|navigate to|take me to|show me)\s+(.+?)(?: please| in (?:a )?new tab)?$/i);
  if (!command) return;
  const raw = command[1].replace(/^["“](.+)["”]$/,"$1").trim();
  const url = publicAddress(raw);
  if (url) return {kind:"url" as const,url};
  const target = raw.replace(/[.?!]+$/,"").replace(/\s+/g," ");
  if (/\b(?:and|then)\s+(?:open|search|find|view|check|play|go|read|send|write|show|select|click|download|summarize|create)\b/i.test(target)) return;
  if (/[\\/:@?#=]/.test(target) || /^\d+(?:\.\d+)+$/.test(target))
    return {kind:"invalid" as const};
  const desktop = /^(?:windows|desktop) app | (?:desktop|windows) app$/i.test(target);
  const name = target.replace(/^(?:windows|desktop) app | (?:desktop|windows) app$/i,"")
    .replace(/^my /i,"").trim();
  if (!desktop && launchTarget("open "+name)) return {kind:"directory" as const,name};
  if (!desktop && /^(?:youtube|google(?: search)?|(?:english )?wikipedia|mdn)(?: homepage)?$/i.test(name)) return;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .&()+_-]{0,79}$/u.test(name)) return {kind:"invalid" as const};
  return {kind:"lookup" as const,name,desktop};
}
