import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { parsePlan } from "../server/agent/planner.ts";
import { contentUrl, chooseResult } from "../server/agent/results.ts";
import { browse } from "../server/agent/browser.ts";
import { verifyPlayback } from "../server/agent/playback.ts";

test("explicit song request excludes movies and plays only the individual video",async t=>{
  const request = {action:"play",site:"youtube",query:"Butta Bomma telugu"};
  assert.throws(()=>parsePlan(request,"Search YouTube for Butta Bomma telugu"));
  const plan = parsePlan(request,'Open youtube and play "Butta Bomma telugu" song');
  if (plan.action !== "play") return assert.fail("Expected playback");
  assert.equal(plan.query,"Butta Bomma telugu song");
  const b = await chromium.launch();
  t.after(()=>b.close());
  const page = await b.newPage();
  await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:
    '<h3><a href="/watch?v=abcdefghijk">Butta Bomma Full Movie</a></h3>'+
    '<h3><a href="/watch?v=12345678901&list=RD12345678901">#ButtaBomma Full Song</a></h3>'+
    '<div id="movie_player"><video class="html5-main-video"></video></div>'}));
  await page.goto("https://www.youtube.com/watch?v=12345678901");
  const {readResults} = await import("../server/agent/results.ts");
  assert.equal(chooseResult(await readResults(page,"youtube"),plan)?.destination,page.url());
  await page.evaluate(()=>{
    const start=performance.now();
    Object.defineProperties(document.querySelector("video"),{
      paused:{value:false}, readyState:{value:4}, currentTime:{get() { return (performance.now()-start)/1000; }}
    });
  });
  await verifyPlayback(page,page.url(),new AbortController().signal);
  await assert.rejects(verifyPlayback(page,"https://www.youtube.com/watch?v=abcdefghijk",new AbortController().signal),/switched/);
});

const follow = {action:"follow",site:"youtube",query:"Python tutorials",selection:"closest"} as const;

test("follow requires explicit intent and a supported site",()=>{
  assert.throws(()=>parsePlan(follow,"Search YouTube for Python tutorials"));
  assert.throws(()=>parsePlan({...follow,site:"google"},"Search Google for Python tutorials and open the closest result"));
  assert.throws(()=>parsePlan(follow,"Search YouTube for Python tutorials and open the first result"));
  assert.deepEqual(parsePlan(follow,"Search YouTube for Python tutorials and open the closest result"),follow);
});

test("public content destinations and title matching",()=>{
  assert.equal(contentUrl("https://example.org/watch?v=abcdefghijk","youtube"),undefined);
  assert.equal(contentUrl("/watch?v=abcdefghijk&list=playlist","youtube"),undefined);
  assert.equal(contentUrl("/wiki/Special%3ALogin","wikipedia"),undefined);
  assert.equal(contentUrl("/en-US/docs/Web/CSS?x=1","mdn"),"https://developer.mozilla.org/en-US/docs/Web/CSS");
  const rows = [{label:"Other",destination:"a"},{label:"Python tutorials",destination:"b"}];
  assert.equal(chooseResult(rows,follow)?.destination,"b");
  assert.equal(chooseResult(rows,{...follow,selection:"first"})?.destination,"a");
  assert.equal(chooseResult(rows.slice(0,1),follow),undefined);
});

test("replans after results change and verifies only the new destination",async t=>{
  const b = await chromium.launch();
  t.after(()=>b.close());
  const page = await b.newPage();
  const steps:string[]=[];
  const visited:string[]=[];
  await page.route("**/*",route=>{
    const url = new URL(route.request().url());
    visited.push(url.href);
    const body = url.pathname === "/" ?
      '<form action="/results"><input name="search_query"></form>' :
      url.pathname === "/results" ?
      '<h3><a href="/watch?v=old00000000">Python tutorials</a></h3>' :
      '<title>Python tutorials new</title><h1>Python tutorials new</h1>';
    return route.fulfill({contentType:"text/html",body});
  });
  const result = await browse(page,follow,new AbortController().signal,step=>{
    steps.push(step);
    if (step.startsWith("Rechecking")) void page.locator("a").evaluate(a=>{
      a.setAttribute("href","/watch?v=new00000000");
      a.textContent="Python tutorials new";
    });
  });
  assert.ok(steps.some(s=>s.includes("Choosing again")));
  assert.equal(result.url,"https://www.youtube.com/watch?v=new00000000");
  assert.ok(!visited.some(url=>url.includes("old00000000")));
});
