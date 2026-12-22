// Run after npm run build. No microphone, provider key, speech service or local server required.
import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import { build } from "vite";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const dictate = page => button(page, "Start voice input").click();
const hint = page => page.locator(".voice-hint:visible");

function mockRecognition(prefixed = false) {
  window.sessions = [];
  class Recognition {
    start() {
      window.sessions.push(this);
      if (!window.delayStart) this.onstart();
    }
    stop() { this.stopped = true; }
    abort() {
      this.aborted = true;
      this.onerror({ error: "aborted" });
      this.onend();
    }
    result(isFinal, ...phrases) {
      this.onresult({ results: phrases.map(transcript => ({ 0: { transcript }, isFinal })) });
    }
  }
  window.SpeechRecognition = prefixed ? undefined : Recognition;
  window.webkitSpeechRecognition = Recognition;
}

async function finish(page, ...phrases) {
  await page.evaluate(words => {
    const session = window.sessions.at(-1);
    session.result(true, ...words);
    session.onend();
  }, phrases);
  await button(page, "Start voice input").waitFor();
}

test("English voice input in the built extension", async t => {
  const dir = resolve(process.env.TASKPILOT_BUILD_OUT_DIR || "dist");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true,
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir, "--use-fake-device-for-media-stream"],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  await context.route(/^https?:/, route => route.abort());
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(new URL("sidepanel.html", worker.url()).href);
  await page.evaluate(mockRecognition);
  const goal = page.locator("#agent-goal");
  const run = button(page, "Run");

  await t.test("previews revisions and replaces only the selection after Stop", async () => {
    assert.equal(await page.locator(".voice-input select").count(), 0);
    await goal.fill("Open math class");
    await goal.evaluate(field => field.setSelectionRange(5, 9));
    await dictate(page);
    assert.equal(await page.evaluate(() => window.sessions[0].lang), "en-IN");
    assert.ok(await run.isDisabled());
    assert.ok(await goal.evaluate(field => field.readOnly));
    await page.evaluate(() => window.sessions[0].result(false, "science"));
    await hint(page).getByText(/science/).waitFor();
    assert.equal(await goal.inputValue(), "Open math class");
    await button(page, "Stop voice input").click();
    assert.ok(await page.evaluate(() => window.sessions[0].stopped));
    await finish(page, "computer", " networks.");
    await page.waitForFunction(() => document.activeElement.id === "agent-goal");
    assert.equal(await goal.inputValue(), "Open computer networks class");
    assert.equal(await goal.evaluate(field => field.selectionStart), 22);
    assert.ok(await run.isEnabled());
    assert.equal(await page.locator(".agent-panel ol").count(), 0);
  });

  await t.test("Escape, Discard, screen changes and late events cannot change a draft", async () => {
    await goal.fill("Draft");
    await dictate(page);
    await page.keyboard.press("Escape");
    await dictate(page);
    await page.evaluate(() => {
      const stale = window.sessions.at(-2);
      stale.result(true, "Stale text");
      stale.onend();
    });
    await button(page, "Discard").click();
    await dictate(page);
    await button(page, "Movie booking").click();
    await page.locator("#instruction").waitFor();
    assert.ok(await page.evaluate(() => window.sessions.slice(-3).every(session => session.aborted)));
    await button(page, "Browser agent").click();
    assert.equal(await goal.inputValue(), "Draft");
    assert.ok(await run.isEnabled());
  });

  await t.test("error recovery and English-only fallback", async () => {
    await goal.fill("Draft");
    for (const [error, message] of [["not-allowed", /Allow microphone/], ["network", /connection/], ["no-speech", /No words/]]) {
      await dictate(page);
      await page.evaluate(error => {
        const session = window.sessions.at(-1);
        session.result(false, "Unfinished");
        session.onerror({ error });
        session.onend();
      }, error);
      await button(page, "Start voice input").waitFor();
      assert.match(await hint(page).innerText(), message);
      assert.equal(await goal.inputValue(), "Draft");
      assert.ok(await run.isEnabled());
      assert.equal(await button(page, "Microphone settings").isVisible(), error === "not-allowed");
      if (error === "network") {
        await button(page, "Use partial text").click();
        assert.equal(await goal.inputValue(), "Draft Unfinished");
        await goal.fill("Draft");
      }
    }
    await goal.fill("");
    await dictate(page);
    await page.evaluate(() => {
      const old = window.sessions.at(-1);
      old.onerror({ error: "language-not-supported" });
      old.onend();
    });
    assert.equal(await page.evaluate(() => window.sessions.at(-1).lang), "en-US");
    await finish(page, "Open python dot org.");
    assert.equal(await goal.inputValue(), "Open python.org");
    await goal.fill("a".repeat(500));
    await dictate(page);
    await finish(page, "extra");
    assert.match(await hint(page).innerText(), /character limit/);
    assert.equal(await goal.inputValue(), "a".repeat(500));
  });

  await t.test("a stalled recognizer releases the field and ignores unfinished words", async () => {
    await page.clock.install();
    await goal.fill("Draft");
    await page.evaluate(() => { window.delayStart = true; });
    await dictate(page);
    await page.clock.fastForward(16000);
    await button(page, "Start voice input").waitFor();
    assert.ok(await page.evaluate(() => window.sessions.at(-1).aborted));
    await page.evaluate(() => { window.delayStart = false; });
    await dictate(page);
    await page.evaluate(() => window.sessions.at(-1).result(false, "Partial"));
    await button(page, "Stop voice input").click();
    await page.clock.fastForward(8000);
    await button(page, "Start voice input").waitFor();
    assert.match(await hint(page).innerText(), /timed out/);
    assert.equal(await goal.inputValue(), "Draft");
    assert.ok(await run.isEnabled());
  });

  await t.test("popup dictation, format selection and ticket count require review", async () => {
    await page.goto(new URL("popup.html", worker.url()).href);
    await page.evaluate(mockRecognition, true);
    await dictate(page);
    await finish(page, "Book two tickets in three D.");
    assert.equal(await page.locator("#instruction").inputValue(), "Book two tickets in 3D");
    await worker.evaluate(() => chrome.storage.local.set({
      "taskpilot.currentTask": {
        id: "voice", status: "WAITING_FOR_REQUIREMENTS", currentStep: "Format",
        pendingField: "format", pendingQuestion: "Which format?", createdAt: new Date().toISOString(),
        instruction: "Book a movie", decisions: [], activity: [],
        request: { movie: "Example", city: "Hyderabad", language: "English", date: "2030-01-01" },
      },
    }));
    const answer = page.locator("#requirement-answer");
    await answer.waitFor();
    await dictate(page);
    await finish(page, "unknown");
    assert.equal(await answer.inputValue(), "");
    await dictate(page);
    await finish(page, "IMAX three D");
    assert.equal(await answer.inputValue(), "IMAX 3D");
    await button(page, "Submit answer").click();
    await page.locator("input#requirement-answer").waitFor();
    await dictate(page);
    assert.ok(await button(page, "Submit answer").isDisabled());
    await finish(page, "two seats");
    assert.equal(await answer.inputValue(), "2");
    assert.ok(await button(page, "Submit answer").isEnabled());
  });

  await t.test("the microphone permission check releases the virtual microphone", async () => {
    await context.grantPermissions(["microphone"]);
    await page.goto(new URL("options.html", worker.url()).href);
    await page.evaluate(() => {
      const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async constraints => {
        const stream = await open(constraints);
        window.testTrack = stream.getAudioTracks()[0];
        return stream;
      };
    });
    await button(page, "Allow microphone access").click();
    await page.getByText(/Microphone access granted/).waitFor();
    assert.equal(await page.evaluate(() => window.testTrack.readyState), "ended");
  });
  assert.deepEqual(errors, []);
});

test("dashboard cancels on mode changes and keeps typing available without speech support", async t => {
  const bundle = await build({ root: resolve("web"), configFile: false, logLevel: "error", build: { write: false } });
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => {
    const { pathname, port } = new URL(route.request().url());
    const file = bundle.output.find(item => item.fileName === (pathname.slice(1) || "index.html"));
    if (port !== "5173" || !file) return route.abort();
    const contentType = pathname === "/" ? "text/html" : pathname.endsWith(".js") ? "text/javascript" : "text/css";
    return route.fulfill({ contentType, body: file.code ?? file.source });
  });
  await page.goto("http://127.0.0.1:5173/");
  await page.evaluate(mockRecognition);
  await dictate(page);
  await button(page, "Browser agent").click();
  assert.ok(await page.evaluate(() => window.sessions[0].aborted));
  await dictate(page);
  await finish(page, "Open C N class.");
  assert.equal(await page.locator("#browser-goal").inputValue(), "Open CN class");
  assert.ok(await button(page, "Find and open class").isEnabled());
  await button(page, "Movie booking").click();
  await page.evaluate(() => { window.SpeechRecognition = window.webkitSpeechRecognition = undefined; });
  await dictate(page);
  assert.match(await hint(page).innerText(), /unavailable/);
  assert.ok(await page.locator("#instruction").isEditable());
  assert.equal(await page.locator("#instruction").inputValue(), "");
});

test("dictated YouTube search plays the matching song only after Run", async t => {
  // Headless Chromium has no interactive permission prompt. Give a temporary
  // fixture copy the permission that a user grants for playback.
  const dir = mkdtempSync(resolve(tmpdir(), "taskpilot-youtube-"));
  cpSync(resolve(process.env.TASKPILOT_BUILD_OUT_DIR || "dist"), dir, { recursive: true });
  const file = resolve(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(manifest.optional_host_permissions, ["https://www.youtube.com/*"]);
  manifest.host_permissions.push(...manifest.optional_host_permissions);
  delete manifest.optional_host_permissions;
  writeFileSync(file, JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true,
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
  });
  t.after(async () => {
    await context.close();
    if (dir.startsWith(resolve(tmpdir(), "taskpilot-youtube-"))) rmSync(dir, { recursive: true });
  });
  context.setDefaultTimeout(20000);
  const visited = [];
  await context.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://www.youtube.com") return route.abort();
    if (route.request().isNavigationRequest()) visited.push(url.href);
    const body = url.pathname === "/results" ?
      '<ytd-ad-slot-renderer><h3><a href="/watch?v=00000000000">Buttabomma song</a></h3></ytd-ad-slot-renderer>' +
      '<h3><a href="/watch?v=11111111111">Unrelated full song</a></h3>' +
      '<h3><a href="/watch?v=22222222222&amp;list=RD22222222222">Butta Bomma Full Video Song</a></h3>' :
      url.pathname === "/watch" ?
      '<div id="movie_player"><video muted class="html5-main-video"></video></div>' +
      '<script>const canvas = document.createElement("canvas");' +
      'setInterval(()=>canvas.getContext("2d").fillRect(0,0,2,2),50);' +
      'document.querySelector("video").srcObject = canvas.captureStream(20);</script>' : "Home";
    return route.fulfill({ contentType: "text/html", body });
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const panel = await context.newPage();
  await panel.goto(new URL("sidepanel.html", worker.url()).href);
  await panel.evaluate(mockRecognition);
  const youtube = await context.newPage();
  await youtube.goto("https://www.youtube.com/");
  await youtube.bringToFront();
  await panel.getByText("www.youtube.com", {exact: true}).waitFor();
  await dictate(panel);
  await finish(panel, "search for buttabomma song and play it");
  assert.equal(visited.length, 1);
  await button(panel, "Run").click();
  await panel.getByText(/Playing “Butta Bomma Full Video Song”/).waitFor().catch(async error => {
    assert.fail(error.message + " " + await panel.locator("body").innerText() + " " + JSON.stringify(visited));
  });
  assert.deepEqual(visited, [
    "https://www.youtube.com/",
    "https://www.youtube.com/results?search_query=buttabomma%20song",
    "https://www.youtube.com/watch?v=22222222222",
  ]);
  assert.ok(await youtube.locator("video").evaluate(video => !video.paused && video.currentTime >= 1));
  await panel.locator("#agent-goal").fill("Search for other songs");
  await button(panel, "Run").click();
  await youtube.waitForURL("https://www.youtube.com/results?search_query=other%20songs");
  await panel.getByText(/Opened a YouTube search/).waitFor();
  assert.ok(await button(panel, "Run").isEnabled());

  // Keep the lookup pending while we cancel, even on a slow test machine.
  await panel.locator("#agent-goal").fill("Play another song");
  await button(panel, "Run").click();
  await youtube.waitForURL("https://www.youtube.com/results?search_query=another%20song");
  await panel.getByText(/Searching YouTube for/).waitFor();
  await button(panel, "Stop YouTube lookup").click();
  await panel.getByText("YouTube lookup stopped.").waitFor();
  assert.equal(new URL(youtube.url()).pathname, "/results");

  await worker.evaluate(() => { chrome.permissions.request = async () => false; });
  await panel.locator("#agent-goal").fill("Play Butta Bomma song");
  await button(panel, "Run").click();
  await panel.getByText(/Opened the results. Allow YouTube access/).waitFor();
  assert.equal(visited.filter(url => url.includes("/watch")).length, 1);
  assert.ok(await button(panel, "Run").isEnabled());
  // Grant access directly from the side panel. Continue in these results,
  // even though the original request from the worker was declined.
  const before = visited.length;
  await button(panel, "Allow YouTube and continue").click();
  await panel.getByText(/Playing “Butta Bomma Full Video Song”/).waitFor();
  assert.deepEqual(visited.slice(before), ["https://www.youtube.com/watch?v=22222222222"]);
});
