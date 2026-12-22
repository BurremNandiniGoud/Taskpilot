// Run after npm run build. All pages, credentials and provider responses are synthetic.
import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { chromium } from "playwright";

const fixture = `<h2>Idupu Kayitham - Telugu</h2>
<div>Asian Nithin Sitara: Sangareddy | Mon, 14 December, 2026 | 06:00 PM</div>
<div>2 Tickets</div>
<div><button>06:00 PM</button></div><div><button>09:00 PM</button></div>
<div class="konvajs-content" style="position:relative;width:800px;height:360px">
  <canvas width="800" height="360"></canvas>
</div>
<script>
  window.seatClicks = 0;
  window.continues = 0;
  const ctx=document.querySelector("canvas").getContext("2d");
  ctx.font="20px sans-serif";
  ctx.fillText("GOLD",360,80);
  for(let index=1;index<=6;index++) ctx.fillText("G0"+index,80*(index+1),180);
  ctx.canvas.onclick = event => {
    window.seatClicks++;
    const seat = Math.round(event.offsetX / 80)-1;
    ctx.canvas.dataset.chosen = (ctx.canvas.dataset.chosen || "") + seat;
    ctx.fillRect(event.offsetX,event.offsetY,20,20);
  };
</script>
<section>
  <h2>How many seats?</h2>
  <div style="display:flex;cursor:pointer"><span>1</span><span>2</span><span>3</span><span>4</span></div>
  <div>SOFA</div><div>₹225</div><div>ALMOST FULL</div>
  <div>GOLD</div><div>₹150</div><div>AVAILABLE</div>
  <div>SILVER</div><div>₹50</div><div>AVAILABLE</div>
  <button onclick="window.continues++;this.parentElement.remove()">Select Seats</button>
</section>`;

for (const [consent, legacy, prompt, name] of [
  [true,false,"Book two tickets","automatically propose preferred seats"],
  [false,false,"Book two tickets","wait for screenshot consent"],
  [false,true,"Book two gold tickets in 2D","recover Gold from the prompt when saved as 2D"],
  [false,true,"Book two tickets in 2D","correct a missing price category in the same tab"],
  [false,true,"Book four gold tickets in 2D","change the popup slider from two to four before continuing"],
]) {
  test("resume the 6 PM popup and " + name, async t => {
    const dir = resolve("dist");
    const context = await chromium.launchPersistentContext("", {
      channel:"chromium", headless:true,
      args:["--disable-extensions-except="+dir,"--load-extension="+dir],
    });
    t.after(()=>context.close());
    context.setDefaultTimeout(6000);
    const four = prompt.includes("four");
    const html = !four ? fixture : fixture.replace("<h2>How many seats?</h2>",
      `<h2>How many seats?</h2><input type="range" min="1" max="10" value="2"
        oninput="document.querySelector('#qty').textContent=this.value+' Tickets'">`)
      .replace("<div>2 Tickets</div>",'<div id="qty">2 Tickets</div>')
      .replace("<span>4</span>",`<span onclick="document.querySelector('input').value=4;
        document.querySelector('#qty').textContent='4 Tickets';window.fourClicks=(window.fourClicks||0)+1">4</span>`);
    await context.route(/^https?:/,route=>route.request().url().startsWith("https://in.bookmyshow.com/")
      ? route.fulfill({contentType:"text/html",body:html}) : route.abort());
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const panel = await context.newPage();
    await panel.goto(new URL("sidepanel.html",worker.url()).href);
    const booking = await context.newPage();
    await booking.goto("https://in.bookmyshow.com/movies/sare/seat-layout/ET1/ANST/3854/20261214");
    await booking.bringToFront();
    await worker.evaluate(async ([granted,legacy,prompt])=>{
      const [tab] = await chrome.tabs.query({url:"https://in.bookmyshow.com/*"});
      globalThis.modelCalls=0;
      globalThis.fetch=async (url,options)=>{
        if(!String(url).startsWith("https://generativelanguage.googleapis.com/") ||
           !options.body.includes("image/png")) throw new Error("Unexpected network request");
        globalThis.modelCalls++;
        const [{result:chosen}] = await chrome.scripting.executeScript({
          target:{tabId:tab.id},
          func:()=>document.querySelector("canvas").dataset.chosen || "",
        });
        const seats = Array.from({length:6},(_,i)=>({
          label:"G0"+(i+1), row:"G", number:i+1, category:"Gold", state:chosen.includes(String(i+1))?"selected":"available",
          x:(i+2)/10,y:0.5,confidence:0.99,evidence:"Green visible seat",
        }));
        const result = {seats,rows:[{label:"G",seatLabels:seats.map(s=>s.label)}],legend:[],uncertaintyNotes:[]};
        return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]});
      };
      await chrome.storage.local.set({
        "taskpilot.settings": {provider:"gemini",apiKeys:{gemini:"test"}},
        "taskpilot.currentTask": {
          id:"fixture",bookingTabId:tab.id,instruction:prompt,createdAt:new Date().toISOString(),
          status:"WAITING_FOR_USER",currentStep:"Check the booking summary",activity:[],decisions:[],
          pendingShow:{minutes:1080,name:"06:00 PM"},cityVerified:true,languageVerified:true,
          screenshotConsent:{granted,recipient:granted?"gemini":null,grantedAt:granted?new Date().toISOString():null},
          request:{movie:"Idupu Kayitham",city:"Sangareddy",language:"Telugu",format:"2D",date:"2026-12-14",
            ticketCount:2,timeRange:{start:"18:00",end:"21:00"},seatCategory:legacy?"2D":"Gold",seatPosition:"Right"},
        },
      });
    },[consent,legacy,prompt]);
    const response = await panel.evaluate(()=>chrome.runtime.sendMessage({type:"CONTINUE_TASK"}));
    assert.equal(response.ok,true,response.error);
    if (legacy && !prompt.includes("gold")) {
      assert.equal(response.task.pendingField,"seatCategory");
      assert.equal(await booking.evaluate(()=>window.continues),0);
      const wrong=await panel.evaluate(()=>chrome.runtime.sendMessage({type:"ANSWER_REQUIREMENT",answer:"2D"}));
      assert.equal(wrong.ok,false);
      await panel.getByRole("button",{name:"Movie booking"}).click();
      await panel.getByRole("button",{name:"Gold",exact:true}).click();
      await panel.getByRole("button",{name:"Submit answer"}).click();
    }
    // The tab's "complete" event may already be running the same inspection.
    let task;
    for(let i=0; i<150; i++) {
      task = await worker.evaluate(async ()=>(await chrome.storage.local.get("taskpilot.currentTask"))["taskpilot.currentTask"]);
      if (!["RUNNING","WAITING_FOR_REQUIREMENTS"].includes(task.status)) break;
      await panel.waitForTimeout(100);
    }
    assert.equal(task.selectedShowtime,"06:00 PM",task.currentStep);
    assert.equal(task.request.seatCategory,"Gold");
    assert.equal(task.request.ticketCount,four?4:2);
    if (four) {
      assert.equal(await booking.locator("#qty").textContent(),"4 Tickets");
      assert.equal(await booking.evaluate(()=>window.fourClicks),1);
    }
    assert.equal(context.pages().filter(page=>page.url().includes("bookmyshow.com")).length,1);
    assert.equal(await booking.evaluate(()=>window.continues),1);
    assert.equal(await booking.evaluate(()=>window.seatClicks),0);
    assert.equal(task.status,consent?"WAITING_FOR_SEAT_APPROVAL":"WAITING_FOR_SEAT_ANALYSIS",task.currentStep);
    assert.equal(await worker.evaluate(()=>globalThis.modelCalls),consent?1:0);
    if (consent) {
      assert.deepEqual(task.seatMapProposal.seats.map(s=>s.label),["G05","G06"]);
      await panel.getByRole("button",{name:"Movie booking"}).click();
      await panel.locator(".seat-map-preview img").waitFor({timeout:5000});
      assert.equal(await panel.getByRole("button",{name:/Approve these seats/}).isEnabled(),true);
      await panel.getByRole("button",{name:/Approve these seats/}).click();
      await panel.getByText(/Verified 2 Gold seats/).first().waitFor({timeout:8000});
      assert.equal(await booking.locator("canvas").getAttribute("data-chosen"),"56");
      assert.equal(await booking.evaluate(()=>window.seatClicks),2);
      const final = await worker.evaluate(async ()=>(await chrome.storage.local.get("taskpilot.currentTask"))["taskpilot.currentTask"]);
      assert.equal(final.status,"PRICE_HANDOFF");
      assert.deepEqual(final.priceBreakdown.seatLabels,["G05","G06"]);
    }
  });
}
