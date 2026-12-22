// Build dist/ and start the local web app before running this integration test.
import { chromium } from "playwright";
import { resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

// Student home layout and course naming from the reported Edge session.
const studentHome = `<nav>
  <a href="/c/CN101">CS306L_CN_Fall2026<br>CS Core 3rd Year</a>
  <a href="https://example.org/c/OTHER">CN</a>
  <a href="/c/WRONG" hidden>CN</a>
  <a href="/c/OTHER/a/ASSIGNMENT/details">CN</a>
  <a href="/c/ML101">ML_CS519L_CS303L_Tue_Thu</a>
  <a href="/c/ML102">Machine Learning</a>
  <a href="/c/OTHER">Class Notes</a>
  <a href="/c/OS101">OS 2026</a>
  <a href="/c/ISL101">ISL 2026</a>
</nav><main>
  <h2><a href="/c/CN101">CS306L_CN_Fall2026</a></h2>
  <h2><span role="link" data-href="/c/DSE101">CS516L_DSE</span></h2>
  <h2><a href="/c/COM101">2026 Compilers</a></h2>
  <h2><a href="/c/SST101">SST Laboratory Jan-May 2026</a></h2>
  <h2><a href="/c/HS101" aria-labelledby="hs"></a><span id="hs">HS206L - Organizational Behavior</span></h2>
</main>`;

test("student home /h/st opens the requested course with the installed connector", async t=>{
  const dir = resolve("dist");
  const context = await chromium.launchPersistentContext("",{
    channel:"chromium", headless:true,
    args:["--disable-extensions-except="+dir,"--load-extension="+dir]
  });
  t.after(()=>context.close());
  await context.route("https://classroom.google.com/**",route=>{
    const path = new URL(route.request().url()).pathname;
    if (path === "/") return route.fulfill({contentType:"text/html",
      body:"<script>history.replaceState(null,'','/h/st')</script>"+studentHome});
    return route.fulfill({contentType:"text/html",body:path.endsWith("/h/st") ? studentHome : "<h1>Course stream</h1>"});
  });
  const home = await context.newPage();
  await home.goto("https://classroom.google.com/h/st");
  const web = await context.newPage();
  await web.goto("http://127.0.0.1:5173");
  await web.getByRole("button",{name:"Browser agent"}).click();
  await web.getByText(/Classroom extension connected/).waitFor({timeout:5000});
  await web.locator("#browser-goal").fill("Open google classroom and view my cn classroom");
  await web.getByText("Find and open class",{exact:true}).click();
  const status = web.locator('[role=status]:visible');
  await status.getByText(/^(Class opened|Stopped|Your turn)$/).waitFor({timeout:9500});
  assert.match(await status.innerText(),/Class opened/);
  assert.equal(home.url(),"https://classroom.google.com/c/CN101");

  const worker = context.serviceWorkers()[0];
  const panel = await context.newPage();
  await panel.goto(new URL("sidepanel.html",worker.url()).href);
  for (const [command,id] of [
    ["Open computer networks class","CN101"],
    ["Open CS516L_DSE in Google Classroom","DSE101"],
    ["Open Compilers class","COM101"],
    ["Open ML class","ML101"],
    ["Open Machine Learning class","ML102"],
    ["Open my OS 2026 course","OS101"],
    ["Open class ISL","ISL101"],
    ["Open the SST Laboratory class","SST101"],
    ["Open Organizational Behavior in Classroom","HS101"]
  ]) {
    await t.test(command,async()=>{
      await home.goto("https://classroom.google.com/u/2/h/st?hl=en");
      await home.bringToFront();
      await panel.locator("#agent-goal").fill(command);
      await panel.getByRole("button",{name:"Run",exact:true}).click();
      await home.waitForURL("https://classroom.google.com/u/2/c/"+id,{timeout:6500});
      await panel.getByText("Opened the matching class in Classroom.").waitFor({timeout:4000});
      assert.equal(await home.locator("dialog").count(),0);
    });
  }
});

test("assistant follows a non-default account and matches the accessible course title", async t=>{
  const dir = resolve("dist");
  const context = await chromium.launchPersistentContext("",{
    channel:"chromium", headless:true,
    args:["--disable-extensions-except="+dir,"--load-extension="+dir]
  });
  t.after(()=>context.close());
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  await context.route("https://classroom.google.com/**",route=>route.fulfill({
    contentType:"text/html",body:'<a href="/c/ABC" aria-label="Computer Networks">Semester 4</a>'
  }));
  const classroom = await context.newPage();
  await classroom.goto("https://classroom.google.com/u/2/h");
  const panel = await context.newPage();
  await panel.goto(new URL("sidepanel.html",worker.url()).href);
  await panel.getByRole("button",{name:"Open CN class"}).click();
  await panel.getByText("Opened the matching class in Classroom.").waitFor({timeout:12000});
  assert.equal(classroom.url(),"https://classroom.google.com/u/2/c/ABC");
  await panel.reload();
  await panel.getByText("Opened the matching class in Classroom.").waitFor({timeout:5000});
  await panel.getByRole("button",{name:"Show my classes"}).click();
  await panel.getByText("Choose your class in the Classroom tab.").waitFor({timeout:12000});
  const chooser = context.pages().find(p=>p.url()==="https://classroom.google.com/u/2/h");
  assert.ok(chooser);
  await chooser.locator("dialog a").click();
  await panel.getByText("Opened your selected class.").waitFor({timeout:5000});
  await panel.getByRole("button",{name:"Movie booking"}).click();
  await panel.getByText("Visible, user-approved booking assistance").waitFor();
});

test("Classroom shortcuts open without the extension and offer a link if blocked",async t=>{
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage();
  await page.context().route("https://classroom.google.com/**",r=>r.fulfill({body:"Classroom"}));
  await page.goto("http://127.0.0.1:5173");
  await page.getByRole("button",{name:"Browser agent"}).click();
  for (const name of ["Google Classroom","Find CN class"]) {
    const [tab] = await Promise.all([page.waitForEvent("popup"),page.getByRole("button",{name,exact:true}).click()]);
    await tab.waitForURL("https://classroom.google.com/");
    await tab.close();
  }
  await page.evaluate(()=>{window.open=()=>null});
  await page.locator("#browser-goal").fill("Open google classroom");
  await page.getByText("Open in new tab",{exact:true}).click();
  await page.getByText("Open Classroom below",{exact:true}).waitFor();
  assert.equal(await page.locator('[role=status]:visible a').getAttribute("href"),"https://classroom.google.com/");
});

test("Classroom opens a single CN match and prompts for duplicate classes", async t=>{
  const dir = resolve("dist");
  const context = await chromium.launchPersistentContext("",{
    channel:"chromium", headless:true,
    args:["--disable-extensions-except="+dir,"--load-extension="+dir]
  });
  t.after(()=>context.close());
  let extra = "";
  await context.route("https://classroom.google.com/**",route=>route.fulfill({
    contentType:"text/html",
    body:'<a href="/c/OTHER">Mathematics</a><a href="/u/0/c/COURSE1">Computer Networks - A</a>'+extra
  }));
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:5173");
  await page.getByRole("button",{name:"Browser agent"}).click();
  await page.locator("#browser-goal").fill("Open google classroom and view my cn classroom");
  const run = page.getByText("Find and open class",{exact:true});
  await run.click();
  await page.getByText("Class opened",{exact:true}).waitFor();
  const worker = context.serviceWorkers()[0];
  assert.ok(await worker.evaluate(async()=>(await chrome.runtime.getContexts({contextTypes:["SIDE_PANEL"]})).length > 0));
  assert.ok(context.pages().some(p=>p.url()==="https://classroom.google.com/u/0/c/COURSE1"));
  // Both candidates should match at the same priority (inferred initials).
  extra = '<a href="/c/COURSE2">Computer Networks - B</a>';
  await run.click();
  await page.getByText("Choose your class in the Classroom tab.",{exact:true}).waitFor();
  const home = context.pages().find(p=>/^https:\/\/classroom\.google\.com\/(?:u\/0\/h)?$/.test(p.url()));
  assert.ok(home);
  assert.equal(await home.locator("dialog a").count(),2);
  await home.locator("dialog a").last().click();
  await home.waitForURL(/\/c\/COURSE2$/);
});
