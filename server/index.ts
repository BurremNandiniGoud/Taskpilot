import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import * as browser from "./browser.ts";
import { decide } from "./ai.ts";
import { isAllowedUrl, redact } from "./safety.ts";

type Requirements = {
  movie?: string;
  city?: string;
  cinema?: string;
  date?: string;
  time?: string;
  tickets?: number;
  seatCategory?: string;
  maxBudget?: number;
  preferences: string[];
};
type Task = {
  id: string;
  prompt: string;
  status: string;
  answers: string[];
  history: string[];
  requirements: Requirements;
  question?: string;
  options?: string[];
  resumeAfterAnswer?: boolean;
  approved?: boolean;
  browserMode?: "playwright" | "chrome-extension";
  retryable?: boolean;
  steps: number;
};

mkdirSync("data", { recursive: true });
const db = new DatabaseSync("data/taskpilot.db");
db.exec("CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, data TEXT); CREATE TABLE IF NOT EXISTS events(task TEXT, at TEXT, message TEXT)");

const app = express();
app.use("/demo", express.static("demo"));
const server = createServer(app);
const origin = "http://127.0.0.1:5173";
const io = new Server(server, { cors: { origin }, allowRequest: (req, cb) => cb(null, req.headers.origin === origin) });
const browserMode: "playwright" | "chrome-extension" =
  process.env.BROWSER_MODE === "playwright" ? "playwright" : "chrome-extension";

let task: Task | undefined;
let run = 0;
const last = db.prepare("SELECT data FROM tasks ORDER BY rowid DESC LIMIT 1").get() as any;
if (last) task = JSON.parse(last.data);

const events = () => task ? db.prepare("SELECT at, message FROM events WHERE task=?").all(task.id) : [];
const publish = () => io.emit("state", { task, events: events(), browserMode });
function update(status: string, message: string) {
  task!.status = status;
  db.prepare("INSERT OR REPLACE INTO tasks VALUES(?,?)").run(task!.id, JSON.stringify(task));
  db.prepare("INSERT INTO events VALUES(?,?,?)").run(task!.id, new Date().toISOString(), redact(message));
  publish();
}
function ask(status: "WAITING_FOR_REQUIREMENTS" | "WAITING_FOR_USER" | "WAITING_FOR_APPROVAL" | "BOOKING_SUMMARY" | "LOGIN_HANDOFF", question: string, options: string[] = [], resumeAfterAnswer = false) {
  Object.assign(task!, { question, options, resumeAfterAnswer });
  update(status, question);
}
function money(s: string) {
  const n = s.replace(/[^0-9]/g, "");
  return n ? Number(n) : undefined;
}
function extract(prompt: string): Requirements {
  const ticketMatch = prompt.match(/(\d+)\s*(?:tickets?|seats?)/i);
  const budgetMatch = prompt.match(/(?:under|budget(?: of)?|below|max(?:imum)?(?: total)?(?: of)?)[^\d]*(₹?\s*\d[\d,]*)/i);
  const categoryMatch = prompt.match(/\b(Gold|Silver|Premium|Recliner|Balcony)\b/i);
  const cityMatch = prompt.match(/\b(Hyderabad|Secunderabad|Mumbai|Delhi|Bengaluru|Bangalore|Chennai|Pune|Kolkata)\b/i);
  const timeMatch = prompt.match(/\b(?:at\s*)?(\d{1,2}(?::\d{2})?\s*(?:AM|PM)|morning|afternoon|evening|night)\b/i);
  let date: string | undefined;
  const now = new Date();
  const local = new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TIMEZONE || "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  if (/tomorrow/i.test(prompt)) {
    const d = new Date(`${local}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    date = d.toISOString().slice(0, 10);
  } else if (/\btoday\b/i.test(prompt)) date = local;
  let movie: string | undefined;
  const movieMatch = prompt.match(/\b(?:tickets?|seats?)\s+(?:for|to see)\s+(.+?)(?:\s+(?:in|at)\b|[,.]|$)/i);
  if (movieMatch) movie = movieMatch[1].trim();
  let cinema: string | undefined;
  const cinemaMatch = prompt.match(/\b(?:cinema|theatre|theater)\s+(?:near\s+)?(.+?)(?:,|\.|tomorrow|today|evening|night|$)/i);
  if (cinemaMatch) cinema = cinemaMatch[1].trim();
  const preferences: string[] = [];
  if (/preferably|near/i.test(prompt)) preferences.push(prompt.includes("near") ? "Cinema near the stated location" : "Flexible where stated");
  return {
    movie,
    city: cityMatch?.[1],
    cinema,
    date,
    time: timeMatch?.[1],
    tickets: ticketMatch ? Number(ticketMatch[1]) : undefined,
    seatCategory: categoryMatch?.[1],
    maxBudget: budgetMatch ? money(budgetMatch[1]) : undefined,
    preferences,
  };
}
function missingRequirements(r: Requirements) {
  if (!r.movie) return "Which movie do you want to watch?";
  if (!r.city) return "Which city should I search in?";
  if (!r.date) return "What date should I book?";
  if (!r.time) return "What time range works?";
  if (!r.tickets) return "How many tickets?";
  if (!r.seatCategory) return "Which seat category?";
  if (!r.maxBudget) return "What is your maximum total budget, including fees?";
  return undefined;
}
function summary(r: Requirements) {
  return `Movie: ${r.movie}\nCity: ${r.city}\nCinema: ${r.cinema || "Flexible"}\nDate: ${r.date}\nTime: ${r.time || "Flexible"}\nTickets: ${r.tickets}\nSeat category: ${r.seatCategory}\nMaximum total: ₹${r.maxBudget}`;
}
const active = () => task && ["REQUIREMENTS_COLLECTION", "WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER", "BOOKING_SUMMARY", "WAITING_FOR_APPROVAL", "OPENING_BOOKMYSHOW", "MOVIE_DISCOVERY", "CINEMA_DISCOVERY", "SHOW_SELECTION", "LOGIN_HANDOFF", "SEAT_SELECTION", "SEAT_VERIFICATION", "PRICE_VERIFICATION", "FINAL_SUMMARY", "PAYMENT_HANDOFF", "WAITING_FOR_HANDOFF", "BLOCKED", "RUNNING"].includes(task.status);

if (active()) update("FAILED", "Server restarted. Browser actions were not replayed. Check the page, then start a new task.");

async function loop() {
  const mine = ++run;
  update("MOVIE_DISCOVERY", "Searching for the approved movie");
  try {
    while (task!.steps < 40) {
      const page = await browser.observe();
      if (mine !== run) return;
      if (/login|sign in/i.test(page.text) && /email|phone/i.test(page.text)) {
        return ask("LOGIN_HANDOFF", "Please complete login/OTP manually in the browser. TaskPilot will not read or enter credentials or OTPs. When finished, click Continue.");
      }
      const d = await decide({ task: task!.prompt, approvedRequirements: task!.requirements, today: new Date().toLocaleDateString("en-CA"), userAnswers: task!.answers, previousActions: task!.history.slice(-10), page });
      if (mine !== run) return;
      if (d.type === "ASK_USER") return ask("WAITING_FOR_USER", d.question, d.options, true);
      if (d.type === "HANDOFF") throw new browser.Handoff(d.reason);
      if (d.type === "STOP") return update("FAILED", d.reason);
      task!.steps++;
      try {
        const target = "id" in d.action ? page.elements[d.action.id]?.name : "";
        update("RUNNING", `AI proposed ${d.action.kind} ${target || ""}: ${d.reason}`);
        await browser.act(d.action as browser.Action);
        task!.history.push(`executed ${d.action.kind} ${target || ""}: ${d.reason}`);
        update("RUNNING", `Verified action completed: ${d.action.kind} ${target || ""}`);
      } catch (e: any) {
        if (e instanceof browser.Handoff) throw e;
        task!.history.push(`failed ${d.action.kind}`);
        if (task!.history.slice(-3).filter(h => h.startsWith("failed")).length === 3) {
          return ask("WAITING_FOR_USER", "Three actions failed. Fix the page in the browser, then click Continue.");
        }
      }
    }
    update("FAILED", "Step limit reached.");
  } catch (e: any) {
    if (mine !== run) return;
    if (e instanceof browser.Handoff) {
      if (/Cloudflare|CAPTCHA|queue|rate limit|access|bot/i.test(e.message)) update("BLOCKED", e.message);
      else if (/payment|purchase|checkout/i.test(e.message)) {
        update("WAITING_FOR_USER", "A payment-related page or control was detected. TaskPilot stopped without interacting. Review the browser manually; no booking details are verified.");
      } else if (/login|OTP|password/i.test(e.message)) {
        ask("LOGIN_HANDOFF", "Please complete login/OTP manually in the browser. TaskPilot will not read or enter credentials or OTPs. When finished, click Continue.");
      } else ask("WAITING_FOR_USER", `${e.message} TaskPilot has paused. Handle this step manually, then continue if the page is safe.`);
    } else {
      task!.retryable = /Gemini is temporarily unavailable after 6 attempts|Gemini request failed after 6 attempts/i.test(e.message);
      update("FAILED", e.message);
    }
  }
}

io.on("connection", socket => {
  socket.emit("state", { task, events: events(), browserMode });
  const pending = new Map<string, { resolve(value: any): void; reject(error: Error): void }>();
  let selectedTabId: number | undefined;
  const extensionRequest = (kind: "observe" | "act", action?: browser.Action & { expectedName?: string; expectedTag?: string; expectedHref?: string }) => new Promise<any>((resolve, reject) => {
    if (selectedTabId === undefined) return reject(new Error("No connected BookMyShow tab."));
    const requestId = randomUUID();
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error("The Chrome extension did not respond in time."));
    }, 20000);
    pending.set(requestId, {
      resolve: value => { clearTimeout(timer); pending.delete(requestId); resolve(value); },
      reject: error => { clearTimeout(timer); pending.delete(requestId); reject(error); },
    });
    socket.emit("extension-command", { requestId, kind, tabId: selectedTabId, action });
  });
  socket.on("extension-result", (result: any) => {
    if (!result || typeof result.requestId !== "string") return;
    const request = pending.get(result.requestId);
    if (!request) return;
    if (typeof result.error === "string") request.reject(new Error(result.error));
    else request.resolve(result.value);
  });
  socket.on("connect-browser-tab", async (tabId: unknown) => {
    if (typeof tabId !== "number" || !Number.isInteger(tabId) || tabId < 0) return;
    selectedTabId = tabId;
    task && (task.browserMode = "chrome-extension");
    browser.setExternalBridge({
      observe: () => extensionRequest("observe"),
      act: action => extensionRequest("act", action),
    });
    try {
      const page = await browser.observe();
      socket.emit("browser-connected", { url: page.url, title: page.title });
      if (task) update(task.status, `Connected to your BookMyShow tab: ${page.title}`);
    } catch (e: any) {
      socket.emit("browser-connected", { error: e.message });
      if (task && e instanceof browser.Handoff && /Cloudflare|access restriction/i.test(e.message)) update("BLOCKED", e.message);
    }
  });
  socket.on("resume-existing", async () => {
    if (!task || !browser.isOpen() || !task.approved || !["FAILED", "BLOCKED", "WAITING_FOR_USER", "WAITING_FOR_HANDOFF", "LOGIN_HANDOFF"].includes(task.status)) return;
    try {
      const page = await browser.observe();
      if (!isAllowedUrl(page.url, ["bookmyshow.com"])) throw new browser.Handoff("The selected tab is not on an approved BookMyShow host.");
      update("RUNNING", `Resuming the approved task on the current tab: ${page.title}`);
      await loop();
    } catch (e: any) {
      if (e instanceof browser.Handoff && /Cloudflare|access restriction/i.test(e.message)) update("BLOCKED", e.message);
      else update("FAILED", e.message);
    }
  });
  socket.on("retry-ai", async () => {
    if (!task || task.status !== "FAILED" || !task.retryable || !task.approved || !browser.isOpen()) return;
    task.retryable = false;
    update("RUNNING", "Retrying Gemini on the current page; no browser action is being replayed.");
    await loop();
  });
  socket.on("create", (prompt: unknown) => {
    if (active() || typeof prompt !== "string" || !prompt.trim() || prompt.length > 2000) return;
    task = { id: randomUUID(), prompt: prompt.trim(), status: "REQUIREMENTS_COLLECTION", answers: [], history: [], requirements: extract(prompt), approved: false, browserMode: browser.hasExternalBridge() ? "chrome-extension" : browserMode, steps: 0 };
    const missing = missingRequirements(task.requirements);
    if (missing) ask("WAITING_FOR_REQUIREMENTS", missing);
    else ask("BOOKING_SUMMARY", `Is this booking request correct? Should I start?\n\n${summary(task.requirements)}`, ["yes"]);
  });
  socket.on("answer", async (text: unknown) => {
    if (!task || !["WAITING_FOR_REQUIREMENTS", "WAITING_FOR_USER"].includes(task.status) || typeof text !== "string" || !text.trim()) return;
    task.answers.push(`Q: ${task.question} A: ${text.slice(0, 500)}`);
    if (task.status === "WAITING_FOR_USER") {
      const resume = task.resumeAfterAnswer === true;
      task.resumeAfterAnswer = false;
      if (resume && task.approved) {
        if (!browser.isOpen()) return update("FAILED", "Reconnect the same BookMyShow tab before continuing.");
        update("RUNNING", "Answer received. Re-inspecting the current page before the next action.");
        await loop();
      } else update("WAITING_FOR_USER", "Instruction noted. Continue when your manual step is complete.");
      return;
    }
    // Reparse answers conservatively only for the most recently missing field.
    const r = task.requirements;
    const missing = missingRequirements(r);
    if (missing) {
      if (!r.movie && /(?:movie|watch|called|named)/i.test(task.question || "") && /[a-z]/i.test(text)) r.movie = text.trim();
      else if (!r.city) r.city = text.trim();
      else if (!r.date) r.date = text.trim();
      else if (!r.time) r.time = text.trim();
      else if (!r.tickets) r.tickets = Number(text.match(/\d+/)?.[0]);
      else if (!r.seatCategory) r.seatCategory = text.trim();
      else if (!r.maxBudget) r.maxBudget = money(text);
    }
    const remaining = missingRequirements(r);
    if (remaining) ask("WAITING_FOR_REQUIREMENTS", remaining);
    else ask("WAITING_FOR_APPROVAL", `Is this booking request correct? Should I start?\n\n${summary(r)}`, ["yes"]);
  });
  socket.on("approve", async (text: unknown) => {
    if (!task || task.status !== "WAITING_FOR_APPROVAL" || text !== "yes") return;
    task.approved = true;
    if (browserMode === "chrome-extension" && !browser.hasExternalBridge()) {
      return ask("WAITING_FOR_USER", "Connect the BookMyShow tab with the TaskPilot Chrome extension, then click Continue. TaskPilot will not open a separate Chromium browser.");
    }
    if (!browser.hasExternalBridge()) {
      await browser.open(process.env.START_URL || "https://in.bookmyshow.com/");
      task.browserMode = "playwright";
    } else task.browserMode = "chrome-extension";
    update("OPENING_BOOKMYSHOW", "Approved BookMyShow workflow opened");
    await loop();
  });
  socket.on("continue", async () => {
    if (!task || !["WAITING_FOR_USER", "WAITING_FOR_HANDOFF", "BLOCKED", "LOGIN_HANDOFF"].includes(task.status)) return;
    if (!browser.isOpen()) return update("FAILED", "The original browser session is no longer available. Reconnect the BookMyShow tab or start a new task.");
    update("RUNNING", "Inspecting the current page and continuing the original session");
    await loop();
  });
  socket.on("complete", () => { if (task?.status === "PAYMENT_HANDOFF") update("COMPLETED", "User confirmed that they completed or declined payment themselves."); });
  socket.on("pause", () => { if (task?.status === "RUNNING") { run++; ask("WAITING_FOR_USER", "Paused. Add an instruction, or click Continue.", ["continue"]); } });
  socket.on("cancel", () => { if (active()) { run++; update("CANCELLED", "Cancelled by you"); } });
  socket.on("close-browser", async () => { run++; if (active()) update("CANCELLED", "Browser closed by you"); await browser.close(); });
  socket.on("disconnect", () => {
    for (const request of pending.values()) request.reject(new Error("TaskPilot UI disconnected."));
    pending.clear();
    selectedTabId = undefined;
    browser.setExternalBridge();
  });
});
server.listen(3001, "127.0.0.1", () => console.log("TaskPilot server on http://127.0.0.1:3001"));
