import type { Page } from "playwright";
import { isAccessBlocked, isPaymentUrl, redact } from "../safety.ts";
import { sites, type Plan } from "./planner.ts";
import { chooseResult, contentUrl, normalize, readResults } from "./results.ts";
import { verifyPlayback } from "./playback.ts";

export function permitted(url: string, origin: string) {
  const target = new URL(url);
  return target.origin === origin && !target.username && !target.password &&
    !isPaymentUrl(url) && !/\b(login|signin|account|logout|delete|subscribe)\b/i.test(target.pathname);
}

async function observe(page: Page, origin: string) {
  if (!permitted(page.url(), origin)) throw new Error("Navigation left the approved public site.");
  const text = await page.locator("body").innerText({timeout:3000});
  if (isAccessBlocked(text.slice(0,1500)) ||
      await page.locator('input[type=password]:visible, input[autocomplete=one-time-code]:visible').count())
    throw new Error("Login or access check encountered. Automation stopped.");
  return {url:page.url(), title:redact(await page.title()).slice(0,160), text:text.trim()};
}

async function openResult(page: Page, site: keyof typeof sites, url: string, label: string,
  signal: AbortSignal, progress: (message:string)=>void) {
  progress("Opening " + label);
  signal.throwIfAborted();
  const response = await page.goto(url,{waitUntil:"domcontentloaded",timeout:20000});
  if (!response?.ok()) throw new Error("The selected result did not load.");
  progress("Verifying the result address and page heading");
  for (let i=0; i<20; i++) {
    signal.throwIfAborted();
    const view = await observe(page,sites[site]);
    if (contentUrl(view.url,site) !== url) throw new Error("The result redirected to a different page.");
    const headings = await page.locator("h1:visible").allInnerTexts();
    if (page.url() === view.url && view.text && view.title &&
        headings.some(h=>normalize(h) && (normalize(h) === normalize(label) ||
          normalize(label).startsWith(normalize(h)+" ") || normalize(h).startsWith(normalize(label)+" ")) ))
      return {title:view.title,url,results:[label]};
    await page.waitForTimeout(400);
  }
  throw new Error("The selected page could not be verified.");
}

export async function browse(page: Page, plan: Plan, signal: AbortSignal, progress: (message:string)=>void) {
  const origin = sites[plan.site];
  page.setDefaultTimeout(6000);
  // Filter intercepted navigations and check the final URL again after redirects.
  await page.context().route("**/*", route => {
    const request = route.request();
    if (request.isNavigationRequest() &&
        (request.method() !== "GET" || !permitted(request.url(),origin))) return route.abort();
    return route.continue();
  });
  page.on("popup", popup => void popup.close().catch(() => {}));
  signal.throwIfAborted();
  progress("Opening " + origin);
  const response = await page.goto(origin, {waitUntil:"domcontentloaded", timeout:20000});
  if (!response?.ok()) throw new Error("The homepage did not load successfully.");
  if (plan.action === "open") {
    // Client-rendered sites can still have an empty body at DOMContentLoaded.
    for (let attempt = 0; attempt < 30; attempt++) {
      signal.throwIfAborted();
      const view = await observe(page, origin);
      const path = new URL(view.url).pathname;
      const homepage = path === "/" || (plan.site === "mdn" && /^\/[a-z]{2}(-[a-z]{2})?\/?$/i.test(path));
      if (homepage && view.title.trim() && view.text && page.url() === view.url)
        return {title:view.title, url:view.url, results:[]};
      await page.waitForTimeout(400);
    }
    throw new Error("Could not verify the homepage.");
  }
  const home = await observe(page, origin);

  progress("Looking for a public search field");
  const field = page.locator([
    'input[type=search]', 'input[name=search_query]', 'input[name=q]',
    'textarea[name=q]', 'input[name=search]', 'input[role=searchbox]'
  ].map(selector => selector + ":visible").join(",")).first();
  await field.waitFor();
  signal.throwIfAborted();
  await observe(page, origin);
  const target = await field.elementHandle();
  if (!await target.evaluate((el: HTMLInputElement) =>
    ["text","search","textarea"].includes(el.type) && !el.disabled &&
    (!el.form || (el.form.method === "get" && new URL(el.form.action).origin === location.origin))))
    throw new Error("The search field is not a public search control.");
  signal.throwIfAborted();
  await target.fill(plan.query);
  if (await target.inputValue() !== plan.query || page.url() !== home.url)
    throw new Error("The search field or page changed before submission.");

  progress("Submitting the verified search phrase");
  const submit = page.getByRole("button",{name:/^(search|google search)$/i}).filter({visible:true});
  signal.throwIfAborted();
  if (plan.site !== "youtube" && await submit.count() === 1) {
    const button = await submit.elementHandle();
    if (!await button.evaluate((el, input) =>
      (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) &&
      (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) &&
      el.form === input.form && !el.hasAttribute("formaction") && !el.hasAttribute("formmethod"), target))
      throw new Error("Could not verify the search button.");
    signal.throwIfAborted();
    if (await target.inputValue() !== plan.query || page.url() !== home.url)
      throw new Error("The search control changed. Submission cancelled.");
    await button.click();
  } else {
    signal.throwIfAborted();
    await target.press("Enter");
  }

  progress("Checking the destination and visible results");
  let scrolls = 0;
  let changes = 0;
  for (let attempt=0; attempt<20; attempt++) {
    signal.throwIfAborted();
    await page.waitForTimeout(500);
    const view = await observe(page,origin);
    const destination = new URL(view.url);
    const query = normalize(plan.query);
    const matches = ["q","search","search_query"].some(key =>
      normalize(destination.searchParams.get(key) || "") === query);
    const heading = await page.locator("h1:visible").first().textContent({timeout:150}).catch(()=>null);
    if (plan.site === "wikipedia" && destination.pathname.startsWith("/wiki/") &&
        normalize(heading || "") === query && view.url !== home.url)
      return {title:view.title, url:view.url, results:[heading!]};
    if (!matches || view.url === home.url) continue;
    const rows = await readResults(page, plan.site);
    if (page.url() !== view.url) continue;
    if (plan.action === "search") {
      if (rows.length) return {title:view.title,url:view.url,results:rows.slice(0,5).map(r=>r.label)};
      continue;
    }
    const selected = chooseResult(rows,plan);
    if (!selected?.destination) {
      if (attempt >= 2 && scrolls < 2) {
        signal.throwIfAborted();
        progress("Looking further down the results");
        await page.mouse.wheel(0,700);
        scrolls++;
      }
      continue;
    }
    progress("Rechecking the " + plan.selection + " eligible result");
    await page.waitForTimeout(250);
    const fresh = chooseResult(await readResults(page,plan.site),plan);
    if (page.url() !== view.url || fresh?.destination !== selected.destination || fresh.label !== selected.label) {
      if (++changes > 2) throw new Error("Search results kept changing. Please retry.");
      progress("Results changed. Choosing again");
      continue;
    }
    await observe(page,origin);
    if (page.url() === view.url && permitted(selected.destination,origin)) {
      const result = await openResult(page,plan.site,selected.destination,selected.label,signal,progress);
      if (plan.action === "play") {
        progress("Checking that the selected video is playing");
        await verifyPlayback(page,result.url,signal);
        return {...result,title:"Playing · " + result.title};
      }
      return result;
    }
  }
  throw new Error("No matching search results could be verified. Check the browser window.");
}
