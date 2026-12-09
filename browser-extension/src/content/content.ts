import type { BrowserAction, PageControl, PageSnapshot } from "../shared/types";

const SECRET = /password|passcode|\botp\b|one.?time|cvv|cvc|card|upi|\bpin\b|cc-/i;
const PAYMENT = /\b(pay|payment|pay ?now|checkout|place order|confirm (and )?(buy|pay|purchase|booking)|complete booking|purchase|buy now)\b/i;
const BLOCKED = /(captcha|i.?m not a robot|robot verification|cloudflare|virtual queue|you.?re in a queue|too many requests|rate limit|access denied|bot detected|automated traffic|blocked by robot)/i;
const allowedHost = (host: string) => host === "bookmyshow.com" || host.endsWith(".bookmyshow.com");
let latestControls: HTMLElement[] = [];

function isVisible(element: HTMLElement) {
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.visibility !== "hidden" && style.display !== "none" &&
    Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
}

function safeText(value: string) {
  return value
    .replace(/\S+@\S+\.\w+/g, "[email]")
    .replace(/(\+91[\s-]?)?\b\d{10,19}\b/g, "[number]");
}

function labelOf(element: HTMLElement) {
  const input = element as HTMLInputElement;
  const labels = "labels" in input ? [...(input.labels || [])].map(label => label.innerText).join(" ") : "";
  return safeText(
    element.getAttribute("aria-label") ||
    element.getAttribute("title") ||
    labels ||
    element.innerText ||
    element.getAttribute("placeholder") ||
    "",
  ).trim().slice(0, 160);
}

function isSensitive(element: HTMLElement) {
  const input = element as HTMLInputElement;
  return element.matches("input,textarea") && SECRET.test([
    input.type,
    input.name,
    input.id,
    input.autocomplete,
    input.placeholder,
    element.getAttribute("aria-label"),
    "labels" in input ? [...(input.labels || [])].map(label => label.innerText).join(" ") : "",
  ].filter(Boolean).join(" "));
}

function observe(): PageSnapshot {
  const url = location.href;
  const title = safeText(document.title || "");
  const bodyText = document.body?.innerText || "";
  const text = safeText(bodyText.slice(0, 6000));
  const blocked = BLOCKED.test(`${title}\n${text}`);
  const seatMapVisible = location.pathname.includes("/buytickets/") ||
    location.pathname.includes("/seat-layout/") ||
    /select (your )?seats|seat map|choose (your )?seats/i.test(bodyText);
  const sensitiveFields = [...document.querySelectorAll<HTMLElement>("input,textarea")]
    .filter(isVisible)
    .filter(isSensitive).length;
  latestControls = [];

  if (allowedHost(location.hostname) && location.protocol === "https:" &&
      !blocked && !sensitiveFields && !/pay|checkout|billing/i.test(location.pathname)) {
    latestControls = [...document.querySelectorAll<HTMLElement>(
      "a,button,input,select,textarea,[role=button],[role=option],li",
    )]
      .filter(isVisible)
      .filter(element => !isSensitive(element))
      .filter(element => !element.matches("li") || getComputedStyle(element).cursor === "pointer")
      .slice(0, seatMapVisible ? 1200 : 200);
  }

  const controls: PageControl[] = latestControls.map((element, id) => {
    const name = labelOf(element);
    const stateText = `${name} ${element.getAttribute("class") || ""}`;
    return {
      id,
      tag: element.tagName.toLowerCase(),
      name,
      role: element.getAttribute("role") || undefined,
      disabled: Boolean((element as HTMLButtonElement).disabled) ||
        element.getAttribute("aria-disabled") === "true" ||
        /\b(booked|sold|occupied|unavailable|reserved|blocked)\b/i.test(stateText),
      selected: ["aria-selected", "aria-pressed", "aria-checked"]
        .some(attribute => element.getAttribute(attribute) === "true") ||
        /selected|checked/i.test(stateText),
      href: element instanceof HTMLAnchorElement ? element.href : undefined,
      inputType: element instanceof HTMLInputElement ? element.type : undefined,
    };
  });
  return {
    url,
    title,
    text,
    controls,
    blocked,
    sensitiveFields,
  };
}

function allowedDestination(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && allowedHost(url.hostname);
  } catch {
    return false;
  }
}

function performAction(action: BrowserAction) {
  const page = observe();
  if (!allowedDestination(page.url)) throw new Error("The current page is not an approved BookMyShow page.");
  if (page.blocked) throw new Error("A CAPTCHA, queue, or website access restriction is active. Automation stopped.");
  if (page.sensitiveFields || /pay|checkout|billing/i.test(new URL(page.url).pathname)) {
    throw new Error("A login, sensitive, or payment page requires manual handling.");
  }
  if (action.kind === "wait") return;
  if (action.kind === "scroll") {
    window.scrollBy({
      top: Math.max(300, Math.round(window.innerHeight * 0.7)) * (action.direction === "down" ? 1 : -1),
      behavior: "instant",
    });
    return;
  }
  if (action.kind === "navigate") {
    if (!allowedDestination(action.url)) throw new Error("Navigation to an unapproved host was blocked.");
    location.assign(action.url);
    return;
  }

  const control = page.controls.find(item => item.id === action.id);
  const element = latestControls[action.id];
  if (!control || !element || control.name !== action.expectedName || control.disabled || !isVisible(element)) {
    throw new Error("The page changed after inspection. Inspect again before acting.");
  }
  if (SECRET.test(control.name) || (control.href && !allowedDestination(control.href))) {
    throw new Error("The selected control is sensitive or leads away from BookMyShow.");
  }
  if (action.kind === "click") {
    if (PAYMENT.test(`${control.name} ${control.href || ""}`)) {
      throw new Error("Payment and final purchase controls are blocked.");
    }
    element.click();
    return;
  }
  if (!element.matches("input:not([type=password]),textarea") || isSensitive(element)) {
    throw new Error("Only a visible, non-sensitive text field can be filled.");
  }
  const input = element as HTMLInputElement | HTMLTextAreaElement;
  input.focus();
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!valueSetter) throw new Error("This text field cannot be safely updated.");
  valueSetter.call(input, action.value.slice(0, 200));
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "TASKPILOT_OBSERVE") {
    sendResponse(observe());
    return false;
  }
  if (message?.type === "TASKPILOT_ACTION") {
    try {
      performAction(message.action as BrowserAction);
      sendResponse({ ok: true });
    } catch (error) {
      sendResponse({ error: error instanceof Error ? error.message : "The action was blocked." });
    }
    return false;
  }
  return false;
});
