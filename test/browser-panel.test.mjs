// Run with node --test test/browser-panel.test.mjs after building the extension.
import assert from "node:assert/strict";
import test from "node:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "vite";

const instruction = "Open youtube and play python tutorials";
const web = "http://127.0.0.1:5173";
const yt = "https://www.youtube.com";
const results = yt + "/results?search_query=python%20tutorials";
const watch = yt + "/watch?v=22222222222";
const button = (page, name) => page.getByRole("button", {name, exact:true});

test("dashboard and popup use a new tab and the same window's live Browser agent panel", async t => {
  const dashboard = await build({root:resolve("web"), configFile:false, logLevel:"error", build:{write:false}});
  // Headless Chromium cannot show a permissions dialog. Grant only this fixture
  // copy YouTube access and intercept every page, including the local web app.
  const dir = mkdtempSync(join(tmpdir(),"taskpilot-panel-"));
  cpSync(resolve(process.env.TASKPILOT_BUILD_OUT_DIR || "dist"), dir, {recursive:true});
  const path = join(dir,"manifest.json");
  const manifest = JSON.parse(readFileSync(path,"utf8"));
  manifest.host_permissions.push(...manifest.optional_host_permissions);
  delete manifest.optional_host_permissions;
  writeFileSync(path,JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext("",{
    channel:"chromium", headless:true,
    args:["--disable-extensions-except="+dir,"--load-extension="+dir,"--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  t.after(async () => {
    await context.close();
    if (dir.startsWith(join(tmpdir(),"taskpilot-panel-"))) rmSync(dir,{recursive:true});
  });
  context.setDefaultTimeout(15000);
  const visited = [];
  await context.route(/^https?:/, route => {
    const url = new URL(route.request().url());
    if (url.origin === web) {
      const file = dashboard.output.find(item=>item.fileName === (url.pathname.slice(1) || "index.html"));
      if (!file) return route.abort();
      const contentType = url.pathname === "/" ? "text/html" : url.pathname.endsWith(".js") ? "text/javascript" : "text/css";
      return route.fulfill({contentType,body:file.code ?? file.source});
    }
    if (url.origin !== yt || !route.request().isNavigationRequest()) return route.abort();
    visited.push(url.href);
    const body = url.pathname === "/results"
      ? '<h3><a href="/watch?v=11111111111">Other topic</a></h3><h3><a href="/watch?v=22222222222">Python Tutorial for Beginners</a></h3>'
      : '<div id="movie_player"><video muted class="html5-main-video"></video></div>' +
        '<script>const c=document.createElement("canvas");setInterval(()=>c.getContext("2d").fillRect(0,0,1,1),50);' +
        'document.querySelector("video").srcObject=c.captureStream(20)</script>';
    return route.fulfill({contentType:"text/html",body});
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  // Chrome can start a new tab's navigation before Playwright attaches its
  // route interceptor. Create a real tab, then release navigation from the test.
  await worker.evaluate(() => {
    const create = chrome.tabs.create.bind(chrome.tabs);
    chrome.tabs.create = async options => {
      const tab = await create({...options, url:"about:blank"});
      await new Promise(resolve => { globalThis.attached = resolve; });
      return chrome.tabs.update(tab.id, {url:options.url});
    };
  });
  async function attach(tab) {
    await tab.waitForLoadState();
    await worker.evaluate(() => globalThis.attached());
  }
  const page = await context.newPage();
  await page.goto(web);
  await button(page,"Browser agent").click();
  await page.getByText(/Classroom extension connected/).waitFor();
  await page.locator("#browser-goal").fill(instruction);
  const state = () => worker.evaluate(async () => {
    const [active] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
    return {
      windowId:active.windowId,
      windows:(await chrome.windows.getAll()).length,
      tabs:(await chrome.tabs.query({windowId:active.windowId})).length,
      panels:(await chrome.runtime.getContexts({contextTypes:["SIDE_PANEL"]})).length,
    };
  });
  const before = await state();
  const first = context.waitForEvent("page");
  await button(page,"Open in new tab").click();
  const video = await first;
  await attach(video);
  await video.waitForURL(watch).catch(async error => {
    const progress = await worker.evaluate(() => chrome.storage.session.get(null));
    assert.fail([error.message, JSON.stringify(visited),JSON.stringify(progress),await video.locator("body").innerText()].join("\n"));
  });
  await page.getByText("Tab opened",{exact:true}).waitFor();
  assert.equal(page.url(),web+"/");
  assert.deepEqual(await state(),{...before,tabs:before.tabs+1,panels:1});
  assert.deepEqual(visited,[results,watch]);

  const popupUrl = new URL("popup.html",worker.url()).href;
  const popup = await context.newPage();
  await popup.goto(popupUrl);
  const panelShowsPlayback = observer => observer.waitForFunction(() => chrome.extension.getViews().some(view =>
    view.location.pathname === "/sidepanel.html" &&
    view.document.querySelector(".panel-switch [aria-pressed=true]")?.textContent === "Browser agent" &&
    view.document.querySelector(".browser-progress")?.textContent.includes("Playing “Python Tutorial for Beginners”")));
  await panelShowsPlayback(popup);
  // Headless Chrome reports -1 for a SIDE_PANEL context's windowId.
  // Query the actual panel window from its extension view instead.
  assert.equal(await popup.evaluate(async () => {
    const panel = chrome.extension.getViews().find(view=>view.location.pathname === "/sidepanel.html");
    return (await panel.chrome.windows.getCurrent()).id;
  }),before.windowId);
  await button(popup,"Movie booking").click();
  await popup.locator("#instruction").waitFor();
  await button(popup,"Live panel").click();
  await popup.waitForFunction(() => chrome.extension.getViews().some(view =>
    view.location.pathname === "/sidepanel.html" && view.document.querySelector("#instruction")));
  await button(popup,"Browser agent").click();
  await popup.locator("#agent-goal").fill(instruction);
  const second = context.waitForEvent("page");
  await button(popup,"Run").click();
  const next = await second;
  await popup.close();
  await attach(next);
  await next.waitForURL(watch);
  await next.waitForFunction(()=>document.querySelector("video")?.currentTime >= 1);
  const key = "taskpilot.browser." + before.windowId;
  for (let i=0; i<60 && await worker.evaluate(async key => (await chrome.storage.session.get(key))[key]?.busy, key); i++)
    await next.waitForTimeout(100);
  assert.equal(video.url(),watch);
  assert.deepEqual(visited,[results,watch,results,watch]);
  assert.deepEqual(await state(),{...before,tabs:before.tabs+2,panels:1});
  const observer = await context.newPage();
  await observer.goto(popupUrl);
  await panelShowsPlayback(observer);
});
