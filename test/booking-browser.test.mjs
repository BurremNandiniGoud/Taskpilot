// Run after npm run build with node --import tsx --test test/booking-browser.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { startTask, answerRequirement, cancelTask, onBookingTabUpdated } from "../browser-extension/src/background/task-manager.ts";

test("cancelled extraction cannot overwrite a new locally prepared task", async t => {
  const originalChrome = globalThis.chrome;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.chrome = originalChrome; globalThis.fetch = originalFetch; });
  const storage = { "taskpilot.settings": { provider: "gemini", apiKeys: { gemini: "test" } } };
  globalThis.chrome = { storage: { local: {
    get: async key => ({ [key]: structuredClone(storage[key]) }),
    set: async data => Object.assign(storage, structuredClone(data)),
  } } };
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  globalThis.fetch = async (_url, init) => { started.resolve(init.signal); return pending.promise; };
  const first = startTask("Book two tickets for the first movie", true);
  const signal = await started.promise;
  await cancelTask();
  assert.equal(signal.aborted, true);
  delete storage["taskpilot.settings"];
  const next = await startTask("Book two Gold tickets for Idupu Kayitham in Hyderabad tomorrow evening in Telugu 2D", true);
  assert.equal(next.pendingField, "seatPosition");
  assert.equal(next.screenshotConsent.granted, false);
  pending.resolve(new Response("high demand", { status: 503 }));
  await first;
  assert.equal(storage["taskpilot.currentTask"].id, next.id);
  const ready = await answerRequirement("center");
  assert.equal(ready.status, "WAITING_FOR_APPROVAL");
  assert.equal(ready.request.movie, "Idupu Kayitham");
  assert.equal(ready.request.seatPosition, "Center");
});

test("side panel restores an old 503 prompt and reaches approval through a persistent outage", async t => {
  const dir = resolve("dist");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true,
    args: ["--disable-extensions-except="+dir, "--load-extension="+dir],
  });
  t.after(() => context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  const prompt = "Book 2 Gold tickets for Idupu Kayitham in Hyderabad tomorrow evening in Telugu 2D with center seats";
  await worker.evaluate(async instruction => {
    globalThis.attempts = 0;
    globalThis.fetch = async url => {
      if (!String(url).includes("generativelanguage.googleapis.com")) throw new Error("unexpected provider");
      globalThis.attempts++;
      return Response.json({error:{message:"This model is currently experiencing high demand."}}, { status:503 });
    };
    await chrome.storage.local.set({
      "taskpilot.settings": { provider:"gemini", apiKeys:{gemini:"fixture"} },
      "taskpilot.currentTask": {
        id:"previous", instruction, createdAt:new Date().toISOString(), status:"FAILED",
        currentStep:"Gemini API error (503)", activity:[], decisions:[], request:{movie:null},
        screenshotConsent:{granted:true,recipient:"gemini",grantedAt:new Date().toISOString()},
      },
    });
  }, prompt);
  const panel = await context.newPage();
  panel.setDefaultTimeout(10000);
  await panel.goto(new URL("sidepanel.html",worker.url()).href);
  await panel.getByRole("button",{name:"Movie booking"}).click();
  await panel.waitForFunction(prompt => document.querySelector("#instruction")?.value === prompt, prompt);
  assert.equal(await panel.getByRole("checkbox").isChecked(), false);
  await panel.getByRole("button",{name:"Prepare request"}).click();
  await panel.getByRole("button",{name:"Approve and start browser"}).waitFor();
  const task = await worker.evaluate(async () => (await chrome.storage.local.get("taskpilot.currentTask"))["taskpilot.currentTask"]);
  assert.equal(await worker.evaluate(() => globalThis.attempts), 3);
  assert.equal(task.status, "WAITING_FOR_APPROVAL");
  assert.equal(task.request.movie, "Idupu Kayitham");
  assert.equal(task.request.city, "Hyderabad");
  assert.equal(task.request.seatPosition, "Center");
  assert.equal(task.request.seatCategory, "Gold");
  assert.equal(task.screenshotConsent.granted, false);
  assert.equal(task.activity.filter(item => item.message.includes("Retrying")).length, 2);
  assert.ok(task.activity.some(item => item.message.includes("locally")));
  assert.equal(context.pages().some(page => page.url().includes("bookmyshow.com")), false);
});

test("collects seat position before approval and honors explicit choices", async t => {
  const originalChrome = globalThis.chrome;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.chrome = originalChrome; globalThis.fetch = originalFetch; });
  const storage = { "taskpilot.settings": { provider: "gemini", apiKeys: { gemini: "test" } } };
  globalThis.chrome = { storage: { local: {
    get: async key => ({ [key]: structuredClone(storage[key]) }),
    set: async data => Object.assign(storage, structuredClone(data)),
  } } };
  const result = {
    movie: "iduppu Kaithal", city: "Hyderabad", language: "Telugu", date: "2099-01-01",
    ticketCount: 2, seatCategory: "Gold", timeStart: "18:00", timeEnd: "21:00",
    location: "", cinema: "", maxTotal: 0,
  };
  globalThis.fetch = async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }],
  });
  const prompt = "Book 2 Gold tickets for Idupu Kayitham in Hyderabad tomorrow from 6 to 9 PM";
  const first = await startTask(prompt);
  assert.equal(first.request.movie, "Idupu Kayitham");
  assert.equal(first.pendingField, "language");
  assert.equal((await answerRequirement("Telugu")).pendingField, "format");
  const position = await answerRequirement("2D");
  assert.equal(position.pendingField, "seatPosition");
  await assert.rejects(answerRequirement("G5, G7"), /adjacent seats/);
  const ready = await answerRequirement("G5, G6");
  assert.equal(ready.request.seatPosition, "G5, G6");
  assert.equal(ready.status, "WAITING_FOR_APPROVAL");
  assert.equal(ready.request.format, "2D");
  assert.equal(ready.request.language, "Telugu");
  delete storage["taskpilot.currentTask"];
  const explicit = await startTask(prompt + " in Telugu 3D with center seats");
  assert.equal(explicit.status, "WAITING_FOR_APPROVAL");
  assert.equal(explicit.request.format, "3D");
  assert.equal(explicit.request.seatPosition, "Center");
  delete storage["taskpilot.currentTask"];
  result.ticketCount = 0;
  assert.equal((await startTask(prompt.replace("2 Gold", "Gold") + " in Telugu 2D")).pendingField, "ticketCount");
  assert.equal((await answerRequirement("2")).pendingField, "seatPosition");
});

test("side panel collects a position after ticket count and reviews the entire late show window", async t => {
  const dir = resolve("dist");
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true,
    args: ["--disable-extensions-except="+dir, "--load-extension="+dir],
  });
  t.after(()=>context.close());
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
  await worker.evaluate(async () => {
    await chrome.storage.local.set({"taskpilot.currentTask": {
      id: "fixture", instruction: "Book tickets for a movie", createdAt: new Date().toISOString(),
      status: "WAITING_FOR_REQUIREMENTS", currentStep: "Ticket count", activity: [], decisions: [],
      pendingField: "ticketCount", pendingQuestion: "How many tickets do you need?",
      request: {
        movie: "Fixture", city: "Hyderabad", language: "Telugu", format: "2D", date: "2099-01-01",
        timeRange: null, seatCategory: "Gold", ticketCount: null,
        seatPosition: null, maxTotal: null,
      },
    }});
  });
  const panel = await context.newPage();
  panel.setDefaultTimeout(8000);
  await panel.goto(new URL("sidepanel.html",worker.url()).href);
  await panel.getByRole("button",{name:"Movie booking"}).click();
  await panel.getByLabel("How many tickets").fill("2");
  const submit = panel.getByRole("button",{name:"Submit answer"});
  await submit.click();
  await panel.getByRole("button",{name:"Center",exact:true}).click();
  assert.equal(await panel.getByLabel("Where would you like to sit").inputValue(),"Center");
  await submit.click();
  await panel.getByLabel("What showtime range").fill("9pm -12pm");
  await submit.click();
  await panel.getByRole("button",{name:"Approve and start browser"}).waitFor();
  assert.match(await panel.locator("pre.summary").innerText(),/seat position: Center/);
  assert.match(await panel.locator("pre.summary").innerText(),/time range: 21:00-23:59/);
  assert.equal(context.pages().some(page=>page.url().includes("bookmyshow.com")),false);
});

const base = "https://in.bookmyshow.com/movies/";

for (const [name, stuck, conflict] of [
  ["popup approval opens live booking and selects the clickable Hyderabad tile inside a list item", false, false],
  ["a stuck Hyderabad tile falls back to the exact search result once", true, false],
  ["a Hyderabad tile cannot override a conflicting Sangareddy header", false, true],
]) {
  test(name, async t => {
    const dir = resolve("dist");
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium", headless: true,
      args: ["--disable-extensions-except="+dir, "--load-extension="+dir],
    });
    t.after(() => context.close());
    context.setDefaultTimeout(10000);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await context.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://in.bookmyshow.com") return route.abort();
      return route.fulfill({contentType: "text/html", body: url.pathname === "/" ? `
        <header><button id="common-header-region" onclick="document.querySelector('section').hidden=false">Sangareddy</button></header>
        <section hidden>
          <input placeholder="Search for your city" oninput="record(this.value);setTimeout(()=>document.querySelector('[role=listbox]').hidden=false, 1700)">
          <div>Detect my location</div><h3>Popular Cities</h3>
          <ul><li><div onclick="record('tile'); ${stuck ? "" : "selectCity()"}">
            <svg width="40" height="40"></svg><span>Hyderabad</span>
          </div></li></ul>
          <div>View All Cities</div>
          <ul role="listbox" hidden>
            <li role="option" onclick="record('wrong')">Hyderabad East</li>
            <li role="option" onmousedown="record('result');selectCity()"><strong>Hyder</strong>abad, Telangana</li>
          </ul>
        </section>
        <script>
          function record(step) { sessionStorage.steps = (sessionStorage.steps || '') + step + '|' }
          function selectCity() { location.href = '/explore/home/hyderabad' }
        </script>` : `<header><button id="common-header-region">${conflict ? "Sangareddy" : "Hyderabad"}</button></header>`});
    });
    await worker.evaluate(() => chrome.storage.local.set({"taskpilot.currentTask": {
      id: "city", status: "WAITING_FOR_APPROVAL", instruction: "Book a movie in Hyderabad",
      currentStep: "Review booking", activity: [], decisions: [], createdAt: new Date().toISOString(),
      request: {movie: "Fixture", city: "Hyderabad", language: "Telugu", format: "2D",
        date: "2099-01-01", ticketCount: 2, seatPosition: "Center", seatCategory: "Gold",
        timeRange: {start: "18:00", end: "21:00"}},
    }}));
    // Route the first navigation through an attached tab. Chromium can start
    // a chrome.tabs.create navigation before Playwright begins intercepting it.
    const booking = await context.newPage();
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      chrome.tabs.create = ({url, active}) => chrome.tabs.update(tab.id, {url, active});
    });
    const popup = await context.newPage();
    await popup.goto(new URL("popup.html",worker.url()).href);
    await popup.getByRole("button", {name:"Approve and start browser"}).click();
    await booking.waitForURL("https://in.bookmyshow.com/explore/home/hyderabad");
    assert.equal(await booking.evaluate(() => sessionStorage.steps), stuck ? "tile|Hyderabad|result|" : "tile|");
    const currentTask = () => worker.evaluate(async () => (await chrome.storage.local.get("taskpilot.currentTask"))["taskpilot.currentTask"]);
    if (conflict) {
      await popup.locator(".step").filter({hasText:"Could not verify Hyderabad"}).waitFor({timeout: 18000});
      const paused = await currentTask();
      assert.equal(paused.status, "WAITING_FOR_USER");
      assert.equal(paused.cityVerified, false);
      await booking.locator("#common-header-region").evaluate(el => el.textContent = "Hyderabad");
      await popup.getByRole("button", {name:"Continue after checking the browser"}).click();
    }
    for (let i = 0; i < 60 && !(await currentTask()).cityVerified; i++) await popup.waitForTimeout(100);
    assert.equal((await currentTask()).cityVerified, true);
    await popup.waitForFunction(() => chrome.extension.getViews().some(view =>
      view.location.pathname === "/sidepanel.html" &&
      view.document.querySelector('.panel-switch [aria-pressed=true]')?.textContent === "Movie booking" &&
      view.document.querySelector(".activity")?.textContent.includes("Selecting Hyderabad")));
    assert.equal(await worker.evaluate(async () => (await chrome.runtime.getContexts({contextTypes:["SIDE_PANEL"]})).length), 1);
  });
}

function fixture(path, destination, wrongTime, sold) {
  const city = path.split("/")[path.startsWith("/explore/home/") ? 3 : 2];
  const old = path.endsWith("20261214");
  const date = old ? "14" : "15";
  if (path === "/explore/home/" + destination) {
    const url = base + destination + "/idupu-kayitham/ET1";
    const prompt = "Search for Movies, Events, Plays, Sports and Activities";
    return `<header><button id="common-header-region">${city}</button>
        <div onclick="document.querySelector('section').hidden=false"><span>${prompt}</span></div></header>
      ${"<button>Movie</button>".repeat(225)}
      <section role="dialog" hidden><input aria-label="Search" placeholder="${prompt}"
        oninput="if(this.value==='Idupu Kayitham')setTimeout(()=>document.querySelector('ul').hidden=false,1700)">
        <ul role="listbox" hidden>
          <li role="option" onclick="location.href='/wrong'">Idupu Kayitham 2 Movies</li>
          ${destination === "hyderabad"
            ? `<li role="option" onclick="location.href='${url}'"><strong>Idupu</strong> Kayitham<span> Movies</span></li>`
            : `<li><a href="${url}">Idupu Kayitham Telugu 2D</a><a href="${url}">Poster</a></li>`}
        </ul>
      </section>`;
  }
  if (path.endsWith("/ET1")) {
    return `<div onclick="document.querySelector('section').hidden=false"><span>Book Tickets</span></div>
      <section hidden>
        <h3>Select language and format</h3>
        <div>HINDI</div><div><button onclick="location.href='/wrong-language'">2D</button></div>
        <div>TELUGU</div>
        <div><span onclick="location.href='${base}${city}/idupu-kayitham/buytickets/ET1/20261214'">2D</span>
          <button>EPIQ</button><button>Select all</button></div>
      </section>`;
  }
  if (path.includes("seat-layout")) {
    const initial = destination === "hyderabad" ? 4 : 2;
    return `<p>Idupu Kayitham - Telugu</p>
      <div>Asian Nithin Sitara: ${destination} | Tue, 15 December, 2026 | ${wrongTime ? "09" : "06"}:00 PM</div>
      <button id="tickets">${initial} Tickets</button>
      <div><button>06:00 PM</button></div><div><button>09:00 PM</button></div>
      <button aria-pressed="true">Gold</button>
      <main>${[1,2,3,4,5,6].map(n => `<button ${sold && n===5 ? 'class="sold" disabled' : 'class="available"'} aria-pressed="false"
        onclick="this.setAttribute('aria-pressed', 'true');this.className='selected'">Seat G${n}</button>`).join("")}</main>
      <section role="dialog">
        <h2>How many seats?</h2>
        <div>${Array.from({length:10},(_,i)=>`<div class="${i+1===initial ? "selected" : ""}"
           style="cursor:pointer;display:inline-block" onclick="document.querySelector('.selected').className='';this.className='selected'">${i+1}</div>`).join(" ")}</div>
        <div>PLATINUM</div><div>₹350</div><div>SOLD OUT</div>
        <div>GOLD</div><div>₹295</div><div>FILLING FAST</div>
        <div>LOUNGERS</div><div>₹295</div><div>SOLD OUT</div>
        <label><input type="checkbox"/>Book the Bestseller Seats</label>
        <div style="cursor:pointer" onclick="document.querySelector('#tickets').innerText=document.querySelector('.selected').innerText+' Tickets';this.parentElement.remove()">Select Seats</div>
      </section>
      <button onclick="location.href='/payment'">Pay</button>`;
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
      <div onclick="location.href='/explore/home/hyderabad'">
        <svg width="40" height="40"></svg><p>Hyderabad</p>
      </div>
      <ul hidden><li onclick="location.href='/explore/home/${destination}'">${destination}</li></ul>
      <div>View All Cities</div>
      <div class="skeleton" style="width:30px;height:30px"></div>
    </section>
    <button aria-selected="${old}">Mon 14 Dec</button>
    <button aria-selected="${!old}" onclick="history.pushState({},'',location.href.replace(/14$/,'15'));
      this.previousElementSibling.ariaSelected='false';this.ariaSelected='true'">Tue 15 Dec</button>
    <main data-venue-name="Asian Nithin Sitara, ${destination}">${shows}</main>`;
}

for (const [origin, destination, wrongTime, sold, overBudget] of [
  ["hyderabad", "sangareddy", false],
  ["sangareddy", "hyderabad", false],
  ["sangareddy", "sangareddy", true],
  ["sangareddy", "sangareddy", false, true],
  ["hyderabad", "hyderabad", false, false, true],
]) {
  test(overBudget ? "stops before opening the seat map if the requested Gold tickets exceed the budget" :
    sold ? "does not substitute other seats if G5 is sold" :
    `${origin} to ${destination} with ${wrongTime ? "incorrect" : "matching"} show confirmation`, async t => {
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
      contentType: "text/html; charset=utf-8",
      body: fixture(new URL(route.request().url()).pathname, destination, wrongTime, sold),
    }));
    await page.goto(origin === destination ? base + origin + "/idupu-kayitham/ET1" :
      "https://in.bookmyshow.com/explore/home/" + origin);
    let task = {
      id: "test", status: "RUNNING", bookingTabId: 1, createdAt: new Date().toISOString(),
      instruction: "test", currentStep: "test", activity: [], decisions: [],
      request: {
        language: "Telugu", format: "2D",
        movie: "iduppu Kaithal", city: destination, date: "2026-12-15", ticketCount: 2,
        seatPosition: destination === "hyderabad" ? "Right" : "G4, G5",
        timeRange: { start: "18:00", end: "21:00" }, seatCategory: "Gold", cinema: "Asian Nithin Sitara",
        maxTotal: overBudget ? 500 : 700,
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
    for (let i = 0; i < 200 && task.status === "RUNNING"; i++) await page.waitForTimeout(200);
    if (origin !== destination) {
      assert.equal(actions.filter(a=>a.kind === "fill" && a.value === "Idupu Kayitham").length, 1, task.currentStep);
      assert.equal(task.request.movie, "Idupu Kayitham");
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
    assert.equal(actions.filter(a => a.expectedName === "Book Tickets").length, 1, task.currentStep);
    assert.equal(actions.filter(a => a.expectedName === "2D").length, 1);
    assert.equal(task.languageVerified, true, task.error || task.currentStep);
    assert.equal(page.url(), base + destination + "/seat-layout/ET1/ABC/06/20261215");
    assert.equal(task.selectedShowtime, wrongTime ? undefined : "06:00 PM", task.error);
    if (overBudget) {
      assert.equal(task.status, "WAITING_FOR_USER", task.currentStep);
      assert.match(task.pendingQuestion, /₹590 before fees.*₹500/);
      assert.equal(actions.some(action => action.expectedName === "Select Seats"), false);
      return;
    }
    assert.equal(actions.filter(a=>a.expectedName === "Select Seats").length,wrongTime ? 0 : 1,
      task.currentStep + " " + (await page.locator("section").allInnerTexts()).join(" "));
    assert.equal(actions.filter(a=>a.expectedName === "2").length,destination === "hyderabad" ? 1 : 0);
    assert.equal(await page.locator("#tickets").innerText(),"2 Tickets");
    assert.equal(actions.some(a=>/Tickets$/.test(a.expectedName) && a.expectedName!=="Book Tickets"),false);
    if (wrongTime) {
      assert.equal(task.status, "WAITING_FOR_USER");
      assert.match(task.pendingQuestion, /Could not confirm/);
    } else if (sold) {
      assert.equal(task.status, "WAITING_FOR_USER");
      assert.match(task.pendingQuestion, /G4, G5/);
      assert.equal(actions.some(a=>a.expectedName?.startsWith("Seat ")),false);
    } else {
      const labels = destination === "hyderabad" ? ["G5","G6"] : ["G4","G5"];
      assert.equal(task.status, "PRICE_HANDOFF", task.pendingQuestion || task.error);
      assert.deepEqual(task.priceBreakdown.seatLabels, labels);
      assert.equal(task.priceBreakdown.ticketPrice, 295);
      assert.deepEqual(actions.filter(a=>a.expectedName?.startsWith("Seat ")).map(a=>a.expectedName),
        labels.map(label=>"Seat "+label));
      assert.equal(actions.some(a=>a.expectedName === "Pay"), false);
    }
  });
}
