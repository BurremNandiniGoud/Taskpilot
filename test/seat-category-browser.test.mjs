// Run against dist. All booking pages and Gemini responses are local fixtures.
import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { chromium } from "playwright";

const url = "https://in.bookmyshow.com/movies/hyd/seat-layout/ET1/VTRB/11369/20261218";
const html = `<!doctype html><style>
  body {margin:0} header {height:100px} [onclick] {cursor:pointer}
  .konvajs-content {width:900px;height:1000px} canvas {display:block}
  section {position:fixed;top:100px;background:white}
</style>
<header>
  <div>Idupu Kayitham - Telugu</div>
  <div>Vijetha 70MM 4k Atmos: Borabanda | Fri, 18 December, 2026 | 09:30 PM</div>
  <div onclick="window.edits++;document.querySelector('section').hidden=false">2 Tickets</div>
</header>
<div class="konvajs-content"><canvas width="900" height="1000"></canvas></div>
<section hidden>
  <h2>How many seats?</h2>
  <button aria-pressed="true">1</button>
  <button aria-pressed="false" onclick="window.quantities++;this.previousElementSibling.ariaPressed='false';this.ariaPressed='true'">2</button>
  <button>3</button>
  <div>BOX</div><div>₹150</div><div>SOLD OUT</div>
  <div>BALCONY</div><div>₹150</div><div id="balcony">AVAILABLE</div>
  <div>DRESS CIRCLE</div><div>₹80</div><div>AVAILABLE</div>
  <label><input type="checkbox" onclick="window.extra=true">Book the Bestseller Seats</label>
  <button onclick="window.continues++;this.parentElement.remove()">Select Seats</button>
</section>
<script>
  window.edits=window.quantities=window.continues=0;
  window.chosen=[];
  const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
  ctx.font="14px sans-serif";
  function draw(x,y,n,selected=false) {
    ctx.fillStyle=selected?"#21b548":"#fff";
    ctx.fillRect(x-12,y-12,24,24);
    ctx.lineWidth=2;
    ctx.strokeStyle="#21bf4c";
    ctx.strokeRect(x-12,y-12,24,24);
    ctx.fillStyle=selected?"white":"#333";
    ctx.fillText(String(n),x-4,y+4);
  }
  for (const y of [260,800]) {
    ctx.fillText(y===260?"₹150 BALCONY":"₹80 DRESS CIRCLE",380,y-100);
    ctx.fillText(y===260?"G":"K",30,y+4);
    for(let n=1;n<=6;n++) draw(345+n*30,y,n);
  }
  canvas.onclick=event=>{
    const n=Math.round((event.offsetX-345)/30);
    const y=event.offsetY;
    window.chosen.push((Math.abs(y-800)<10?"K":Math.abs(y-260)<10?"G":"?")+n);
    draw(345+n*30,Math.round(y),n,true);
  };
</script>`;

for (const changed of [false, true]) {
  test(changed ? "rechecks a sold-out alternative and sends a new screenshot after scrolling" :
    "reopens the ticket popup, sets two, offers the theatre's tiers and pauses on a clipped map", async t => {
    const dir = resolve("dist");
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium", headless: true, viewport: {width: 1000, height: 660},
      args: ["--disable-extensions-except="+dir, "--load-extension="+dir],
    });
    t.after(() => context.close());
    context.setDefaultTimeout(20000);
    await context.route(/^https?:/, route => route.request().url() === url ?
      route.fulfill({contentType:"text/html; charset=utf-8",body:html}) : route.abort());
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const panel = await context.newPage();
    await panel.goto(new URL("sidepanel.html", worker.url()).href);
    const booking = await context.newPage();
    await booking.goto(url);
    if (changed) await booking.evaluate(() => {
      document.querySelector("section").hidden=false;
      // Some versions show the highlighted chip only via generated CSS.
      for (const chip of document.querySelectorAll("button")) chip.removeAttribute("aria-pressed");
      document.querySelectorAll("button")[1].onclick = () => window.quantities++;
    });
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({url:"https://in.bookmyshow.com/*"});
      globalThis.views=[];
      globalThis.fetch=async (endpoint, init) => {
        if (!String(endpoint).startsWith("https://generativelanguage.googleapis.com/")) throw Error("Unexpected provider");
        const [prompt, image] = JSON.parse(init.body).contents[0].parts;
        const data = image.inlineData.data;
        const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes],{type:"image/png"}));
        const lower = bitmap.height === 660;
        globalThis.views.push({width:bitmap.width, height:bitmap.height, prompt:prompt.text});
        bitmap.close();
        const row = lower ? "K" : "G";
        const seats = [3,4].map(number=>({
          row, number, label:row+number, category:lower?"Dress Circle":"Balcony", state:"available",
          x:(345+number*30)/900, y:lower?460/660:260/560, confidence:0.99, evidence:"Outlined green seat",
        }));
        const result = {seats,rows:[{label:row,seatLabels:seats.map(s=>s.label)}],legend:[],uncertaintyNotes:[]};
        return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]});
      };
      await chrome.storage.local.set({
        "taskpilot.settings":{provider:"gemini",apiKeys:{gemini:"test"}},
        "taskpilot.currentTask":{
          id:"late",bookingTabId:tab.id,createdAt:new Date().toISOString(),activity:[],decisions:[],
          instruction:"Book 2 Gold tickets for Idupu Kayitham in Hyderabad at 9pm-12pm, Telugu 2D center seats",
          status:"WAITING_FOR_USER",currentStep:"Check seat category",cityVerified:true,languageVerified:true,
          screenshotConsent:{granted:true,recipient:"gemini",grantedAt:new Date().toISOString()},
          request:{movie:"Idupu Kayitham",city:"Hyderabad",language:"Telugu",format:"2D",date:"2026-12-18",
            ticketCount:2,timeRange:{start:"21:00",end:"23:59"},seatCategory:"Gold",seatPosition:"Center",maxTotal:300},
        },
      });
    });
    const button = name => panel.getByRole("button", {name});
    const current = () => worker.evaluate(async () => (await chrome.storage.local.get("taskpilot.currentTask"))["taskpilot.currentTask"]);
    const submit = async name => {
      await button(name).click();
      await button("Submit answer").click();
    };
    await button("Movie booking").click();
    await button("Continue and auto-select seats").click();
    await button(/Balcony.*₹150/).waitFor();
    assert.deepEqual(await panel.locator(".seat-choices button").allTextContents(), ["Balcony · ₹150","Dress Circle · ₹80"]);
    assert.equal(await booking.evaluate(()=>window.quantities),1);
    assert.equal(await booking.evaluate(()=>window.edits),changed?0:1);
    assert.equal(await booking.evaluate(()=>window.continues),0);
    assert.equal(await worker.evaluate(()=>globalThis.views.length),0);
    const rejected = await panel.evaluate(()=>chrome.runtime.sendMessage({type:"ANSWER_REQUIREMENT",answer:"Box"}));
    assert.equal(rejected.ok,false);
    if (changed) await booking.locator("#balcony").evaluate(el=>el.innerText="SOLD OUT");
    await submit(/Balcony.*₹150/);
    if (changed) {
      await panel.getByText(/Balcony isn’t listed/).first().waitFor();
      assert.deepEqual(await panel.locator(".seat-choices button").allTextContents(),["Dress Circle · ₹80"]);
      await submit(/Dress Circle.*₹80/);
    }
    await button("Send new screenshot to Gemini").waitFor();
    assert.equal(await panel.getByText(/Scroll down in BookMyShow/).first().isVisible(),true);
    const task = await current();
    assert.equal(task.selectedShowtime,"09:30 PM");
    assert.equal(task.status, changed?"WAITING_FOR_SEAT_ANALYSIS":"WAITING_FOR_SEAT_APPROVAL",task.currentStep);
    assert.equal(task.seatPrice.amount,changed?80:150);
    assert.equal(await booking.evaluate(()=>window.continues),1);
    assert.equal(await booking.evaluate(()=>window.quantities),1);
    assert.deepEqual(await booking.evaluate(()=>window.chosen),[]);
    if (changed) {
      await booking.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
      await button("Send new screenshot to Gemini").click();
    }
    await panel.locator(".seat-map-preview img").waitFor();
    const views = await worker.evaluate(()=>globalThis.views);
    assert.deepEqual(views.map(v=>[v.width,v.height]),changed?[[900,560],[900,660]]:[[900,560]]);
    for (const view of views) {
      assert.doesNotMatch(view.prompt,/Gold/i);
      assert.match(view.prompt,changed?/"seatCategory":"Dress Circle"/:/"seatCategory":"Balcony"/);
    }
    await button(/Approve these seats/).click();
    await panel.getByText(/Verified 2 .* seats/).first().waitFor();
    const final = await current();
    assert.equal(final.status,"PRICE_HANDOFF",final.currentStep);
    assert.deepEqual(await booking.evaluate(()=>window.chosen),changed?["K3","K4"]:["G3","G4"]);
    assert.equal(await booking.evaluate(()=>!!window.extra),false);
  });
}
