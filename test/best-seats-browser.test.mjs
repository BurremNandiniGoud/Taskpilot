// Run against the built extension. Network requests are blocked except for the fixture.
import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { chromium } from "playwright";

const seatUrl = "https://in.bookmyshow.com/movies/sare/seat-layout/ET1/ANST/3854/20261215";
const html = `<div>Asian Nithin Sitara: Sangareddy | Tue, 15 December, 2026 | 06:00 PM</div>
  <div>2 Tickets</div>
  <div style="width:960px;height:540px" class="konvajs-content">
    <canvas width="960" height="540"></canvas>
  </div>`;

function drawMap(mode) {
  const canvas = document.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = "13px sans-serif";
  const cells = [];
  const draw = cell => {
    const {x,y,number,state} = cell;
    ctx.beginPath();
    ctx.roundRect(x-11, y-11, 22, 22, 3);
    ctx.fillStyle = state === "sold" ? "#e6e6e6" : state === "selected" ? "#21b548" : "#ffffff";
    ctx.fill();
    ctx.strokeStyle = state === "sold" ? "#e6e6e6" : "#21bf4c";
    ctx.lineWidth=1.5;
    ctx.stroke();
    ctx.fillStyle = state === "available" ? "#555555" : "#ffffff";
    ctx.fillText(String(number).padStart(2,"0"), x-7,y+4);
  };
  for (const [index,row] of ["AA","A","B","C","D","E","F","G","H","I","J","K","L","M","N"].entries()) {
    const y = index ? 90 + index*30 : 46;
    ctx.fillStyle="#333333";
    if(index<=1) ctx.fillText(index ? "₹150 GOLD":"₹225 SOFA",450,y-22);
    ctx.fillText(row,8,y+4);
    for(let number=1;number<=30;number++) {
      const x = 480 + (number-15.5)*28 + (number<8?-26:number>23?26:0);
      const sold = "CDE".includes(row) || (row==="B" && number===16);
      const cell = {row, number, x, y, state:sold?"sold":"available"};
      cells.push(cell);
      draw(cell);
    }
  }
  window.chosen = [];
  window.presses = [];
  if (mode==="legacy" || mode==="delayed") {
    // A canvas stage can construct its own click from a mouse press/release
    // on the parent. A pointer-only synthetic sequence will do nothing here.
    let down;
    canvas.parentElement.addEventListener("mousedown", event=>{
      if (event.buttons===1 && event.button===0) down=event.offsetX;
    });
    canvas.parentElement.addEventListener("mouseup",event=>{
      if (down!==event.offsetX || event.buttons!==0) return;
      down=undefined;
      const hit=cells.find(c=>Math.abs(c.x-event.offsetX)<10 && Math.abs(c.y-event.offsetY)<10);
      if (!hit) return;
      window.presses.push(hit.row+hit.number);
      const group=mode==="legacy"?cells.filter(c=>c.row==="G" && c.number>=10 && c.number<=13):[hit];
      setTimeout(()=>{
        for (const seat of group) {
          window.chosen.push(seat.row+seat.number);
          seat.state="selected";
          draw(seat);
        }
      },850);
    });
    return;
  }
  canvas.onclick = event => {
    const hit = cells.find(c => Math.abs(c.x-event.offsetX)<10 && Math.abs(c.y-event.offsetY)<10);
    window.chosen.push(hit?.row+String(hit?.number));
    if (!hit || hit.state!=="available") return;
    if (mode==="late") {
      window.confirmLate=()=>{
        for (const seat of cells.filter(cell=>cell.row==="H" && [15,16].includes(cell.number))) {
          seat.state="selected";
          draw(seat);
        }
      };
      return;
    }
    hit.state="selected";
    draw(hit);
    if (mode==="sold") {
      const next = cells.find(c=>c.row==="H" && c.number===16);
      next.state="sold";
      draw(next);
    }
  };
}

for (const [mode, name] of [
  ["approved", "one approval searches the homepage for Idupu Kayitham and selects two verified Gold seats"],
  ["auto", "resumes the Idupu Kayitham 7:40 PM Gold popup and verifies the center pair without a second approval"],
  ["different", "refuses automatic selection on the wrong movie even at the same time"],
  ["available", "selects the centered Gold pair despite a malformed Sofa AA row"],
  ["sold", "stops if the second seat sells after the first click"],
  ["changed", "does not click if the show changed since the previous attempt"],
  ["legacy", "recovers old G10 with four tickets and recognizes an automatically selected group"],
  ["delayed", "waits for a delayed canvas mouse handler without toggling a seat twice"],
  ["late", "rechecks a late selection after timeout without sending another gesture"],
]) {
  test(name, async t => {
    const dir = resolve("dist");
    const context = await chromium.launchPersistentContext("", {
      channel:"chromium", headless:true, deviceScaleFactor:1.25,
      args:["--disable-extensions-except="+dir,"--load-extension="+dir],
    });
    t.after(()=>context.close());
    context.setDefaultTimeout(9000);
    const fromHome = mode === "approved";
    const resume = mode === "auto" || mode === "different";
    const url = resume || fromHome ? seatUrl.replace("/sare/", "/hyd/") : seatUrl;
    const popup = `<section role="dialog"><h2>How many seats?</h2>
      <input type="range" min="1" max="6" value="2">
      <div>PLATINUM</div><div>₹350</div><div>SOLD OUT</div>
      <div>GOLD</div><div>₹295</div><div>FILLING FAST</div>
      <div>LOUNGERS</div><div>₹295</div><div>SOLD OUT</div>
      <label><input type="checkbox" onclick="window.extra=true">Book the Bestseller Seats</label>
      <button onclick="this.parentElement.remove()">Select Seats</button></section>`;
    const body = resume || fromHome ? `<h2>Idupu Kayitham${mode === "different" ? " 2" : ""} - Telugu</h2>` +
      html.replace("Asian Nithin Sitara: Sangareddy", "AMB Cinemas: Gachibowli").replace("06:00","07:40") + popup : html;
    const home = "https://in.bookmyshow.com/";
    const movie = home + "movies/hyderabad/idupu-kayitham/";
    const pages = new Map([[url, body]]);
    if (fromHome) {
      pages.set(home, `<header><button id="common-header-region">Hyderabad</button></header>
        <span onclick="document.querySelector('input').hidden=false">Search for Movies, Events, Plays, Sports and Activities</span>
        <input hidden placeholder="Search for Movies" oninput="if(this.value==='Idupu Kayitham')document.querySelector('a').hidden=false">
        <a hidden href="${movie}ET1">Idupu Kayitham</a>`);
      pages.set(movie+"ET1", `<button onclick="location.href='${movie}buytickets/ET1/20261215'">Book Tickets</button>`);
      pages.set(movie+"buytickets/ET1/20261215", `<h1>Idupu Kayitham</h1><div>Telugu 2D</div>
        <div data-venue-name="AMB Cinemas: Gachibowli"><button onclick="location.href='${url}'">07:40 PM</button></div>`);
      pages.set(url, body + `<script>(${drawMap.toString()})('approved')</script>`);
    }
    await context.route(/^https?:/,route=>pages.has(route.request().url())
      ? route.fulfill({contentType:"text/html; charset=utf-8",body:pages.get(route.request().url())}) : route.abort());
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const panel = await context.newPage();
    await panel.goto(new URL("sidepanel.html",worker.url()).href);
    const booking = await context.newPage();
    if (!fromHome) {
      await booking.goto(url);
      await booking.evaluate(drawMap,mode);
    }
    if(mode==="legacy") await booking.evaluate(()=>{
      document.querySelector("body > div:nth-child(2)").innerText="4 Tickets";
    });
    if (mode === "changed") await booking.evaluate(()=>{
      const header=document.querySelector("body > div");
      header.textContent=header.textContent.replace("06:00 PM","09:00 PM");
    });
    await worker.evaluate(async ({mode,resume,fromHome}) => {
      const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
      if (fromHome) chrome.tabs.create = ({url,active}) => chrome.tabs.update(tab.id,{url,active});
      globalThis.calls=0;
      globalThis.fetch=async (url,options)=>{
        if(!String(url).startsWith("https://generativelanguage.googleapis.com/") ||
           !options.body.includes("Measured box centers")) throw new Error("Missing measured seat centers");
        globalThis.calls++;
        const rows = [
          {label:"AA",seatLabels:["01","A02"]},
          ...["B","H","K"].map(label=>({label,seatLabels:["15","16"]})),
        ];
        const seats = rows.flatMap(({label:row,seatLabels},i)=>seatLabels.map((label,j)=>({
          row,label,number:i?15+j:j+1,category:i?"Gold":"Sofa",state:"available",
          x:(466+j*28)/960,y:[46,150,330,420][i]/540,confidence:0.99,evidence:"Visible seat",
        })));
        if (mode==="legacy") {
          rows.splice(0,rows.length,{label:"G",seatLabels:["10","11","12","13"]});
          seats.splice(0,seats.length,...rows[0].seatLabels.map((label,i)=>({
            row:"G",label,number:Number(label),category:"Gold",state:"available",
            x:(480+(10+i-15.5)*28)/960,y:300/540,confidence:0.99,evidence:"Visible green seat",
          })));
        }
        return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({rows,seats,legend:[],uncertaintyNotes:[]})}]}}]});
      };
      await chrome.storage.local.set({
        "taskpilot.settings":{provider:"gemini",apiKeys:{gemini:"test"}},
        "taskpilot.currentTask":{
          id:"best-pair",bookingTabId:fromHome?undefined:tab.id,instruction:"Two gold tickets in the center",createdAt:new Date().toISOString(),
          status:fromHome?"WAITING_FOR_APPROVAL":mode==="legacy"||resume?"WAITING_FOR_USER":"WAITING_FOR_SEAT_ANALYSIS",currentStep:"Retry seat analysis",activity:[],decisions:[],
          ...(mode==="legacy"?{pendingSeatClick:"G10",selectedSeatLabels:[],instruction:"Book four gold tickets"}:{}),
          selectedShowtime:resume || fromHome ? undefined : "06:00 PM",cityVerified:!fromHome,languageVerified:!fromHome,
          screenshotConsent:{granted:true,recipient:"gemini",grantedAt:new Date().toISOString()},
          request:{movie:resume?"iduppu Kaithal":"Idupu Kayitham",city:resume||fromHome?"Hyderabad":"Sangareddy",language:"Telugu",format:"2D",date:"2026-12-15",
            ticketCount:mode==="legacy"?4:2,timeRange:{start:"18:00",end:"21:00"},seatCategory:"gold",seatPosition:"Center"},
        },
      });
    },{mode,resume,fromHome});
    await panel.getByRole("button",{name:"Movie booking"}).click();
    if(mode==="legacy") {
      await panel.getByRole("button",{name:"Recheck selected seats"}).click();
      await panel.getByText(/No selected seats were visible/).first().waitFor();
      assert.deepEqual(await booking.evaluate(()=>window.presses),[]);
    }
    if (resume || fromHome) {
      await panel.getByRole("button",{name: fromHome ? "Approve and auto-select seats" : "Continue and auto-select seats"}).click();
      await panel.getByText(mode === "different" ? /Check that the movie/ : /Verified 2 gold seats/i)
        .first().waitFor({timeout:30000}).catch(async () => assert.fail(await panel.locator(".step").innerText()));
      assert.equal(await booking.evaluate(()=>!!window.extra),false);
    } else await panel.getByRole("button",{name:"Select best available seats"}).click();
    let task;
    for (let i=0; i<120; i++) {
      task = await worker.evaluate(async ()=>(await chrome.storage.local.get("taskpilot.currentTask"))["taskpilot.currentTask"]);
      if (["WAITING_FOR_USER","PRICE_HANDOFF","FAILED"].includes(task.status)) break;
      await panel.waitForTimeout(100);
    }
    if (mode==="late") {
      assert.equal(task.status,"WAITING_FOR_USER",task.currentStep);
      assert.equal(task.pendingSeatClick,"H15");
      await booking.evaluate(()=>window.confirmLate());
      await panel.getByRole("button",{name:"Recheck selected seats"}).click();
      await panel.getByText(/Verified 2 gold seats/).first().waitFor();
      task=await worker.evaluate(async ()=>(await chrome.storage.local.get("taskpilot.currentTask"))["taskpilot.currentTask"]);
      assert.equal(task.status,"PRICE_HANDOFF");
      assert.deepEqual(task.priceBreakdown.seatLabels,["H15","H16"]);
      assert.deepEqual(await booking.evaluate(()=>window.chosen),["H15"]);
      return;
    }
    if (mode === "different") {
      assert.equal(task.status,"WAITING_FOR_USER");
      assert.equal(await worker.evaluate(()=>globalThis.calls),0);
      assert.deepEqual(await booking.evaluate(()=>window.chosen),[]);
      return;
    }
    if (mode === "auto" || fromHome) {
      assert.equal(task.request.movie,"Idupu Kayitham");
      assert.equal(task.selectedShowtime,"07:40 PM");
    }
    const completed = ["available","legacy","delayed","auto","approved"].includes(mode);
    assert.equal(task.status,completed?"PRICE_HANDOFF":"WAITING_FOR_USER",task.currentStep);
    const expected = mode === "legacy" ? ["G10","G11","G12","G13"] :
      mode === "changed" ? [] : mode === "sold" ? ["H15"] : ["H15","H16"];
    assert.deepEqual(await booking.evaluate(()=>window.chosen),expected);
    assert.equal(await worker.evaluate(()=>globalThis.calls),mode === "changed" ? 0 : 1);
    if (completed) assert.deepEqual(task.priceBreakdown.seatLabels,expected);
    if (mode==="legacy") assert.deepEqual(await booking.evaluate(()=>window.presses),["G10"]);
    if (mode==="delayed") assert.deepEqual(await booking.evaluate(()=>window.presses),expected);
    assert.equal(booking.url(),url);
  });
}
