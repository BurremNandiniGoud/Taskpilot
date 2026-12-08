import { chromium, type BrowserContext, type Page } from "playwright";
import { isAllowedUrl, isPayment, isPaymentUrl, isSecret, isAccessBlocked, redact } from "./safety.ts";
import { validateBrowserAction } from "./action-policy.ts";

export class Handoff extends Error {}
const hosts = (process.env.ALLOWED_HOSTS ?? "127.0.0.1").split(",").map(s => s.trim());
let context: BrowserContext | undefined;
let tabManager: BrowserTabManager<Page> | undefined;
let externalBridge: {
  activate(): Promise<void>;
  observe(): Promise<ObservedPage>;
  act(action: Action & { expectedName?: string; expectedTag?: string; expectedHref?: string }): Promise<void>;
} | undefined;
let lastObserved: ObservedPage | undefined;

type ObservedPage = {
  url: string;
  title: string;
  text: string;
  elements: Array<{ id: number; tag: string; name: string; disabled: boolean; options?: string[]; href?: string }>;
  sensitiveFields?: number;
};

export interface ManagedBrowserTab {
  close(): Promise<void>;
  isClosed(): boolean;
  bringToFront(): Promise<void>;
}

export interface ManagedBrowserContext<T extends ManagedBrowserTab> {
  pages(): T[];
  newPage(): Promise<T>;
}

export class BrowserTabManager<T extends ManagedBrowserTab> {
  private bookingPage?: T;
  private activePage?: T;
  private readonly temporaryPages = new Set<T>();

  constructor(private readonly managedContext: ManagedBrowserContext<T>) {}

  async getBookingPage() {
    if (!this.bookingPage || this.bookingPage.isClosed()) {
      this.bookingPage = this.managedContext.pages().find(candidate => !candidate.isClosed())
        || await this.managedContext.newPage();
    }
    this.activePage = this.bookingPage;
    return this.bookingPage;
  }

  async openDecisionTab() {
    const decisionPage = await this.managedContext.newPage();
    this.temporaryPages.add(decisionPage);
    this.activePage = decisionPage;
    return decisionPage;
  }

  async switchToTab(target: T) {
    if (!this.managedContext.pages().includes(target) || target.isClosed()) {
      throw new Error("The requested browser tab is no longer available.");
    }
    this.activePage = target;
    await target.bringToFront();
  }

  async returnToBookingTab() {
    const bookingPage = await this.getBookingPage();
    this.activePage = bookingPage;
    await bookingPage.bringToFront();
  }

  getActivePage() {
    return this.activePage;
  }

  listTabs() {
    return this.managedContext.pages();
  }

  async closeTemporaryTabs() {
    for (const temporaryPage of this.temporaryPages) {
      if (!temporaryPage.isClosed()) await temporaryPage.close();
    }
    this.temporaryPages.clear();
    if (this.bookingPage && !this.bookingPage.isClosed()) this.activePage = this.bookingPage;
  }
}

export function setExternalBridge(bridge?: typeof externalBridge) {
  externalBridge = bridge;
  lastObserved = undefined;
}

async function page(): Promise<Page> {
  if (!context) {
    context = await chromium.launchPersistentContext("./.taskpilot-browser-profile", { headless: false, viewport: { width: 1280, height: 800 } });
    tabManager = new BrowserTabManager(context);
    context.on("close", () => {
      context = undefined;
      tabManager = undefined;
    });
  }
  if (!tabManager) tabManager = new BrowserTabManager(context);
  return await tabManager.getBookingPage();
}
export async function close() {
  if (externalBridge) {
    setExternalBridge();
    return;
  }
  await context?.close();
  context = undefined;
  tabManager = undefined;
}
export function isOpen() { return !!context || !!externalBridge; }
export function hasExternalBridge() { return !!externalBridge; }
export async function returnToBookingTab() {
  if (externalBridge) await externalBridge.activate();
  else if (tabManager) await tabManager.returnToBookingTab();
}
export async function open(url: string) {
  if (!isAllowedUrl(url, hosts)) throw new Error("URL is not on the allowed list: " + url);
  await (await page()).goto(url, { timeout: 30000 });
}
export async function observe() {
  if (externalBridge) {
    const observed = await externalBridge.observe();
    if (!isAllowedUrl(observed.url, hosts)) throw new Handoff("The browser left the allowed website.");
    if (isAccessBlocked(`${observed.title}\n${observed.text}`)) {
      throw new Handoff("Cloudflare or another website access restriction is active. Automated interaction has stopped; no bypass or retry will be attempted.");
    }
    if (observed.sensitiveFields) throw new Handoff("Login or OTP field detected.");
    if (isPaymentUrl(observed.url)) throw new Handoff("Payment page reached.");
    observed.text = redact(observed.text.slice(0, 4000));
    lastObserved = observed;
    return observed;
  }
  const p = await page();
  await p.waitForLoadState("domcontentloaded");
  if (!isAllowedUrl(p.url(), hosts)) throw new Handoff("The browser left the allowed website.");
  const bodyText = redact((await p.locator("body").innerText()).slice(0, 4000));
  const title = await p.title();
  if (isAccessBlocked(`${title}\n${bodyText}`)) throw new Handoff("Website access restriction detected. Automated interaction has stopped. " +
    "Please complete or resolve the CAPTCHA, queue, rate limit, or access block yourself.");
  const secretFields = await p.locator('input[type=password]:visible, input[autocomplete^="cc-"]:visible, input[autocomplete="one-time-code"]:visible').count();
  if (secretFields) throw new Handoff("Login or OTP field detected.");
  if (isPaymentUrl(p.url())) throw new Handoff("Payment page reached.");
  const elements = await p.locator("a:visible, button:visible, input:visible, select:visible, [role=button]:visible").evaluateAll(nodes =>
    nodes.slice(0, 150).map((n: any, id) => {
      n.setAttribute("data-tp", String(id));
      const name = n.getAttribute("aria-label") || n.labels?.[0]?.innerText || n.innerText || n.placeholder || n.title || "";
      const options = n.tagName === "SELECT" ? [...n.options].map((o: any) => o.label) : undefined;
      return {
        id,
        tag: n.tagName.toLowerCase(),
        name: String(name).trim().slice(0, 80),
        disabled: !!n.disabled,
        options,
        href: n.href || undefined,
      };
    }));
  const text = bodyText;
  const observed = { url: p.url().split("?")[0], title, text, elements };
  lastObserved = observed;
  return observed;
}
export type Action =
  | { kind: "navigate"; url: string } | { kind: "click"; id: number }
  | { kind: "fill" | "select"; id: number; value: string }
  | { kind: "scroll"; direction: "up" | "down" | "left" | "right"; amount: number }
  | { kind: "wait" };

export async function act(a: Action) {
  if (!lastObserved) throw new Handoff("Inspect the page before taking an action.");
  try {
    validateBrowserAction(a, lastObserved, hosts);
  } catch (error) {
    throw new Handoff(error instanceof Error ? error.message : "The action was blocked by backend policy.");
  }
  if (externalBridge) {
    await externalBridge.activate();
    if (a.kind === "navigate") return externalBridge.act(a);
    if (a.kind === "wait") return externalBridge.act(a);
    if (a.kind === "scroll") return externalBridge.act(a);
    const element = lastObserved.elements.find(item => item.id === a.id)!;
    return externalBridge.act({
      ...a,
      expectedName: element.name,
      expectedTag: element.tag,
      expectedHref: element.href || "",
    });
  }
  const p = await page();
  if (a.kind === "navigate") return open(a.url);
  if (a.kind === "wait") return p.waitForTimeout(2000);
  if (a.kind === "scroll") {
    const horizontal = a.direction === "left" ? -1 : a.direction === "right" ? 1 : 0;
    const vertical = a.direction === "up" ? -1 : a.direction === "down" ? 1 : 0;
    await p.mouse.wheel(horizontal * a.amount * 120, vertical * a.amount * 120);
    return p.waitForTimeout(500);
  }
  const el = p.locator(`[data-tp="${a.id}"]`);
  // Check the real element, not the model's description of it.
  const info = await el.evaluate((n: any) => [n.innerText, n.value, n.name, n.id, n.type, n.autocomplete, n.placeholder, n.title, n.getAttribute("aria-label"), n.labels?.[0]?.innerText, n.getAttribute("href")].join(" "), undefined, { timeout: 5000 });
  if (isSecret(info)) throw new Handoff("A sensitive field needs you.");
  if (a.kind === "click" && isPayment(info)) throw new Handoff("The next control is a payment or final confirmation step.");
  if (a.kind === "click") await el.click({ timeout: 10000 });
  else if (a.kind === "fill") await el.fill(a.value, { timeout: 10000 });
  else await el.selectOption({ label: a.value }, { timeout: 10000 });
  await p.waitForTimeout(800);
}
