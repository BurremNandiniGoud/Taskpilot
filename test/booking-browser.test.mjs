// Run after npm run build with node --import tsx --test test/booking-browser.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { startTask, answerRequirement, onBookingTabUpdated } from "../browser-extension/src/background/task-manager.ts";

test("collects language and format before approval and honors explicit choices", async t => {
  const originalChrome = globalThis.chrome;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.chrome = originalChrome; globalThis.fetch = originalFetch; });
  const storage = { "taskpilot.settings": { provider: "gemini", apiKeys: { gemini: "test" } } };
  globalThis.chrome = { storage: { local: {
    get: async key => ({ [key]: structuredClone(storage[key]) }),
    set: async data => Object.assign(storage, structuredClone(data)),
  } } };
  const result = {
    movie: "Idupu Kayitham", city: "Hyderabad", language: "Telugu", date: "2099-01-01",
    ticketCount: 2, seatCategory: "Gold", timeStart: "18:00", timeEnd: "21:00",
    location: "", cinema: "", maxTotal: 0,
  };
  globalThis.fetch = async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }],
  });
  const prompt = "Book 2 Gold tickets for Idupu Kayitham in Hyderabad tomorrow from 6 to 9 PM";
  const first = await startTask(prompt);
  assert.equal(first.pendingField, "language");
  assert.equal((await answerRequirement("Telugu")).pendingField, "format");
  const ready = await answerRequirement("2D");
  assert.equal(ready.status, "WAITING_FOR_APPROVAL");
  assert.equal(ready.request.format, "2D");
  assert.equal(ready.request.language, "Telugu");
  delete storage["taskpilot.currentTask"];
  const explicit = await startTask(prompt + " in Telugu 3D");
  assert.equal(explicit.status, "WAITING_FOR_APPROVAL");
  assert.equal(explicit.request.format, "3D");
});

const base = "https://in.bookmyshow.com/movies/";

function fixture(path, destination, wrongTime) {
  const city = path.split("/")[path.startsWith("/explore/home/") ? 3 : 2];
  const old = path.endsWith("20261214");
  const date = old ? "14" : "15";
  if (path.endsWith("/ET1")) {
    return `<button onclick="document.querySelector('section').hidden=false">Book Tickets</button>
      <section hidden>
        <h3>Select language and format</h3>
        <div>HINDI</div><div><button onclick="location.href='/wrong-language'">2D</button></div>
        <div>TELUGU</div>
        <div><span onclick="location.href='${base}${city}/idupu-kayitham/buytickets/ET1/20261214'">2D</span>
          <button>EPIQ</button><button>Select all</button></div>
      </section>`;
  }
  if (path.includes("seat-layout")) {
    return `<p>Tue, 15 December, 2026 | ${wrongTime ? "09" : "06"}:00 PM</p>`;
  }
  // Updating the calendar leaves yesterday's click targets in place until a full refresh.
  const shows = ["11:00 AM", "02:00 PM", "06:00 PM", "09:00 PM"].map(time =>
    `<div style="cursor:pointer" aria-label="Screen 2"
          onclick="location.href='/movies/${city}/seat-layout/ET1/ABC/${time.slice(0, 2)}/202612${date}'">
      <span>${time}</span></div>`).join("");
  return `<header><button id="common-header-region"
      onclick="document.querySelector('section').hidden=false">${city}</button></header>
    ${Array.from({ length: 220 }, () => "<button>Movie</button>").join("")}
    <section hidden role="dialog">
      <input aria-label="Search" placeholder="Search for your city"
        oninput="document.querySelector('ul').hidden=false">
      <div>Detect my location</div>
      <h2>Popular Cities</h2>
      <div onclick="location.href='${base}hyderabad/idupu-kayitham/ET1'">
        <svg width="40" height="40"></svg><p>Hyderabad</p>
      </div>
      <ul hidden><li onclick="location.href='${base}${destination}/idupu-kayitham/ET1'">${destination}</li></ul>
      <div>View All Cities</div>
      <div class="skeleton" style="width:30px;height:30px"></div>
    </section>
    <button aria-selected="${old}">Mon 14 Dec</button>
    <button aria-selected="${!old}" onclick="history.pushState({},'',location.href.replace(/14$/,'15'));
      this.previousElementSibling.ariaSelected='false';this.ariaSelected='true'">Tue 15 Dec</button>
    <main data-venue-name="Asian Nithin Sitara, ${destination}">${shows}</main>`;
}

for (const [origin, destination, wrongTime] of [
  ["hyderabad", "sangareddy", false],
  ["sangareddy", "hyderabad", false],
  ["sangareddy", "sangareddy", true],
]) {
  test(`${origin} to ${destination} with ${wrongTime ? "incorrect" : "matching"} show confirmation`, async t => {
    const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
    const original = globalThis.chrome;
    t.after(async () => {
      globalThis.chrome = original;
      await browser.close();
    });
    const page = await browser.newPage();
    await page.addInitScript(() => {
      window.chrome.runtime = { onMessage: { addListener(fn) { window.handler = fn; } } };
    });
    await page.route("**/*", route => route.fulfill({
      contentType: "text/html",
      body: fixture(new URL(route.request().url()).pathname, destination, wrongTime),
    }));
    await page.goto(origin === destination ? base + origin + "/idupu-kayitham/ET1" :
      "https://in.bookmyshow.com/explore/home/" + origin);
    let task = {
      id: "test", status: "RUNNING", bookingTabId: 1, createdAt: new Date().toISOString(),
      instruction: "test", currentStep: "test", activity: [], decisions: [],
      request: {
        language: "Telugu", format: "2D",
        movie: "Idupu Kayitham", city: destination, date: "2026-12-15", ticketCount: 2,
        timeRange: { start: "18:00", end: "21:00" }, seatCategory: "Gold", cinema: "Asian Nithin Sitara",
      },
    };
    const actions = [];
    globalThis.chrome = {
      storage: { local: {
        get: async key => ({ [key]: structuredClone(task) }),
        set: async data => { task = structuredClone(Object.values(data)[0]); },
      } },
      windows: { update: async () => {} },
      tabs: {
        get: async () => ({ id: 1, status: "complete", url: page.url(), windowId: 1 }),
        query: async () => [{ id: 1 }],
        update: async () => {},
        reload: async () => page.reload(),
        sendMessage: async (_, message) => {
          if (message.action) actions.push(message.action);
          if (!await page.evaluate(() => !!window.handler)) await page.addScriptTag({ path: "dist/content.js" });
          return page.evaluate(msg => new Promise(resolve => window.handler(msg, {}, resolve)), message);
        },
      },
    };
    await onBookingTabUpdated(1, "complete");
    for (let i = 0; i < 150 && task.status === "RUNNING"; i++) await page.waitForTimeout(200);
    if (origin !== destination) {
      assert.equal(actions[0].expectedName, origin);
      if (destination === "hyderabad") {
        assert.equal(actions[1].kind, "click");
        assert.equal(actions[1].expectedName, "Hyderabad");
      } else {
        assert.equal(actions[1].kind, "fill");
        assert.equal(actions[1].value, destination);
        assert.equal(actions[2].expectedName, destination);
      }
    }
    assert.equal(actions.filter(a => a.expectedName === "Book Tickets").length, 1);
    assert.equal(actions.filter(a => a.expectedName === "2D").length, 1);
    assert.equal(task.languageVerified, true);
    assert.equal(page.url(), base + destination + "/seat-layout/ET1/ABC/06/20261215");
    assert.equal(task.selectedShowtime, wrongTime ? undefined : "06:00 PM", task.error);
    if (wrongTime) {
      assert.equal(task.status, "WAITING_FOR_USER");
      assert.match(task.pendingQuestion, /Could not confirm/);
    }
  });
}
