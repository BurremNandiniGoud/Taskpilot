import { z } from "zod";
import { requestModelJson } from "../../browser-extension/src/ai/model-request.ts";

export const sites = {
  youtube: "https://www.youtube.com",
  google: "https://www.google.com",
  wikipedia: "https://en.wikipedia.org",
  mdn: "https://developer.mozilla.org",
};

export const planSchema = z.discriminatedUnion("action", [
  z.object({action:z.literal("play"), site:z.literal("youtube"),
    query:z.string().trim().min(1).max(180), selection:z.literal("closest").default("closest")}).strict(),
  z.object({ action: z.literal("open"), site: z.enum(["youtube","google","wikipedia","mdn"]) }).strict(),
  z.object({ action: z.literal("search"), site: z.enum(["youtube","google","wikipedia","mdn"]),
    query: z.string().trim().min(1).max(180) }).strict(),
  z.object({ action: z.literal("follow"), site: z.enum(["youtube","wikipedia","mdn"]),
    query: z.string().trim().min(1).max(180), selection: z.enum(["first","closest"]) }).strict(),
  z.object({ action: z.literal("unsupported") }).strict(),
]);

export type Plan = Exclude<z.infer<typeof planSchema>, {action?:"unsupported"}>;

export function parsePlan(value: unknown, instruction: string): Plan {
  const result = planSchema.safeParse(value);
  if (!result.success || result.data.action === "unsupported")
    throw new Error("Try Open Google Classroom, Open example.com, or a supported public search.");
  const plan = result.data;
  const text = instruction.toLowerCase();
  if (plan.action === "open" && !/^(?:(?:can|could|would) you )?(?:please )?(?:open|launch|visit|go to|navigate to|take me to|show me) (?:the )?(?:youtube|google(?: search)?|(?:english )?wikipedia|mdn)(?: homepage)?(?: please)?[.!?]*$/i.test(text.trim()))
    throw new Error("I could not identify this homepage. Try Open followed by the exact domain.");
  const play = /^(?:please\s+)?(?:open\s+youtube\s+(?:and\s+)?|on\s+youtube\s+)?play\s+(.+)$/i.exec(text.trim());
  if (plan.action === "play") {
    const quoted = play?.[1].match(/["“]([^"”]+)["”]/);
    if (!play || !play[1].includes(plan.query.toLowerCase()) ||
        (quoted && quoted[1].trim() !== plan.query.toLowerCase()))
      throw new Error('Try Open YouTube and play "song title".');
  } else if (play) throw new Error("Could not plan YouTube playback. Please specify a video title.");
  if (!text.includes(plan.site) || (plan.action !== "open" && !text.includes(plan.query.toLowerCase())))
    throw new Error("Specify the site name and exact search phrase in your request.");
  const follow = /\bopen\s+(?:the\s+)?(first|closest(?: matching)?)\s+(?:result|video|article)\b/i.exec(text);
  if (follow && plan.action !== "follow")
    throw new Error("Could not plan the requested result. Try YouTube, Wikipedia or MDN.");
  if (plan.action === "follow" && (!follow || plan.selection !== (follow[1] === "first" ? "first" : "closest")))
    throw new Error("Specify “open the first result” or “open the closest result”.");
  if (plan.action === "play" && /\bsong\b/.test(text) && !/\bsong\b/i.test(plan.query))
    return {...plan,query:plan.query+" song"};
  return plan;
}

// The common commands already specify the tool, destination and exact query.
// Route them through the same validation as a model-generated plan.
function explicitPlan(instruction: string) {
  const text = instruction.trim().replace(/^please\s+/i, "");
  const open = text.match(/^(?:open|launch|visit|go to) (youtube|google|wikipedia|mdn)[.!?]*$/i);
  if (open) return parsePlan({ action: "open", site: open[1].toLowerCase() }, instruction);
  const play = text.match(/^(?:open youtube and |on youtube )play ["“]([^"”\n]+)["”](?: song)?[.!?]*$/i);
  if (play) return parsePlan({ action: "play", site: "youtube", query: play[1] }, instruction);
  const search = text.match(/^search (youtube|google|wikipedia|mdn) for (.+?)(?: and open (?:the )?(first|closest)(?: matching)? (?:result|video|article)[.!?]*)?$/i);
  if (!search) return;
  const [, site, query, selection] = search;
  if (/\b(?:then|and (?:open|click|play|send|buy|log|sign)|password|otp|passcode)\b|https?:\/\//i.test(query)) return;
  return parsePlan(selection
    ? { action: "follow", site: site.toLowerCase(), query, selection: selection.toLowerCase() }
    : { action: "search", site: site.toLowerCase(), query }, instruction);
}

export async function planRequest(instruction: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const local = explicitPlan(instruction);
  if (local) return local;
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Set GEMINI_API_KEY in the local .env and restart the server.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const data = await requestModelJson("https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) + ":generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: {parts:[{text: [
        'Extract one public browsing request. Return JSON only. Site must be youtube, google, wikipedia or mdn.',
        'For just opening a homepage return {"action":"open","site":"youtube"}.',
        'For search AND explicitly opening the first or closest result/video/article on youtube, wikipedia or mdn use {"action":"follow","site":"youtube","query":"exact search phrase only","selection":"first"} or selection "closest". Exclude the opening instruction from the query.',
        'For searching (including open then search), return {"action":"search","site":"youtube","query":"exact phrase copied from request"}.',
        'For explicit YouTube playback, including open YouTube and play a song, return {"action":"play","site":"youtube","query":"exact title"}. Copy all text inside quotes without the quotes if provided.',
        'For ambiguous, sensitive, private or other tasks including purchases or sending, return {"action":"unsupported"}.'
      ].join(" ")}]},
      contents: [{role:"user",parts:[{text:instruction}]}],
      generationConfig: {temperature:0, responseMimeType:"application/json"}
    })
  }, "Gemini", status => new Error("Gemini request failed (HTTP " + status + "). Check local model and key settings."),
  10000, { signal }) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  let parsed: unknown;
  try { parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.at(-1)?.text || ""); }
  catch { throw new Error("Gemini returned no usable plan. No browser was opened."); }
  return parsePlan(parsed, instruction);
}
