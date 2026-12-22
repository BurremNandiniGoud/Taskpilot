import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { parsePlan, planRequest } from "../server/agent/planner.ts";
import { browse, permitted } from "../server/agent/browser.ts";

test("explicit browser commands work offline and still validate requested actions", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async () => { throw new Error("unexpected API call"); };
  const run = (text: string) => planRequest(text, new AbortController().signal);
  assert.deepEqual(await run("Search YouTube for Python tutorials and open the closest result"),
    {action:"follow",site:"youtube",query:"Python tutorials",selection:"closest"});
  assert.deepEqual(await run("Search Wikipedia for Saturn"), {action:"search",site:"wikipedia",query:"Saturn"});
  assert.deepEqual(await run('Open YouTube and play "Butta Bomma telugu" song'),
    {action:"play",site:"youtube",query:"Butta Bomma telugu song",selection:"closest"});
  await assert.rejects(run("Search Google for Python and open the first result"), /supported public search/);
  await assert.rejects(planRequest("Open MDN", AbortSignal.abort()), {name:"AbortError"});
});

test("rejects unrequested destinations, invented queries and unrecognized tools", () => {
  const task = "Search YouTube for Python";
  assert.throws(()=>parsePlan({action:"open",site:"google"},task));
  assert.throws(()=>parsePlan({action:"search",site:"youtube",query:"unrelated"},task));
  assert.throws(()=>parsePlan({action:"send",site:"youtube"},task));
  assert.equal(permitted("https://example.org","https://www.google.com"),false);
  assert.equal(permitted("https://www.google.com/checkout","https://www.google.com"),false);
});

test("isolated public search on local fixtures", async t => {
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  for (const site of ["youtube","google"] as const) {
    await t.test(site,async () => {
      const page = await browser.newPage();
      await page.route("**/*", route => route.fulfill({contentType:"text/html",
        body: new URL(route.request().url()).search ?
          '<title>Results</title><h3><a href="/python">Python basics</a></h3>' :
          '<title>Home</title><form action="/results"><input type="search" name="q">' +
          (site === "youtube" ? '<button>Search</button>' : '') + '</form>'}));
      const plan = parsePlan({action:"search",site,query:"Python lessons"},"Search "+site+" for Python lessons");
      const result = await browse(page,plan,new AbortController().signal,()=>{});
      assert.deepEqual(result.results,["Python basics"]);
      assert.equal(new URL(result.url).searchParams.get("q"),"Python lessons");
      await page.close();
    });
  }
  for (const [html, error] of [
    ['<input type=password>', /access check/],
    ['<input name=q oninput="this.value=0">', /field or page changed/],
    ['<form method=post><input name=q></form>', /public search control/]
  ] as const) {
    const page = await browser.newPage();
    await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:html}));
    await assert.rejects(browse(page,{action:"search",site:"google",query:"Python"},
      new AbortController().signal,()=>{}),error);
    await page.close();
  }
  const page = await browser.newPage();
  await page.route("https://developer.mozilla.org/",route=>route.fulfill({
    contentType:"text/html",body:"<title>MDN</title><main></main><script>setTimeout(()=>document.querySelector('main').textContent='Documentation',500)</script>"
  }));
  const opened = await browse(page,{action:"open",site:"mdn"},new AbortController().signal,()=>{});
  assert.equal(opened.title,"MDN");
  await assert.rejects(page.goto("https://example.org/"), /ERR_FAILED/);
  assert.equal(opened.url,"https://developer.mozilla.org/");
  const blank = await browser.newPage();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(browse(blank,{action:"open",site:"mdn"},controller.signal,()=>{}),/abort/i);
  assert.equal(blank.url(),"about:blank");
});
