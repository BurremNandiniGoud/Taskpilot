const BLOCKED = /(captcha|i.?m not a robot|robot verification|attention required|why have i been blocked|what can i do to resolve this|cloudflare|virtual queue|you.?re in a queue|too many requests|rate limit|temporarily unavailable|access denied|bot detected|automated traffic|blocked by robot)/i;
const SECRET = /password|passcode|\botp\b|one.?time|cvv|cvc|card|upi|\bpin\b|cc-/i;
const PAYMENT = /\b(pay|payment|pay ?now|make ?payment|paytm|upi|net ?banking|place order|confirm (and )?(buy|pay|purchase|booking)|complete booking|purchase|buy now|check ?out)\b/i;
const allowedHost = host => host === "bookmyshow.com" || host.endsWith(".bookmyshow.com");
let latestElements = [];

function isVisible(element) {
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.visibility !== "hidden" && style.display !== "none" &&
    Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
}

function redact(text) {
  return text
    .replace(/\S+@\S+\.\w+/g, "[email]")
    .replace(/(\+91[\s-]?)?\b\d{10,19}\b/g, "[number]");
}

function safeLabel(element) {
  return element.getAttribute("aria-label") ||
    element.labels?.[0]?.innerText ||
    element.innerText ||
    element.getAttribute("placeholder") ||
    element.getAttribute("title") ||
    "";
}

function isSensitiveField(element) {
  const details = [
    element.type,
    element.name,
    element.id,
    element.autocomplete,
    element.placeholder,
    element.getAttribute("aria-label"),
    element.labels?.[0]?.innerText,
  ].filter(Boolean).join(" ");
  return element.matches("input,textarea") && SECRET.test(details);
}

function observe() {
  if (!allowedHost(location.hostname) || location.protocol !== "https:") {
    return { error: "The current page is not an approved BookMyShow page." };
  }
  const title = document.title || "";
  const visibleText = redact((document.body?.innerText || "").slice(0, 4000));
  const blocked = BLOCKED.test(`${title}\n${visibleText}`);
  const sensitiveFields = [...document.querySelectorAll("input,textarea")]
    .filter(isVisible)
    .filter(isSensitiveField).length;
  latestElements = [];
  if (!blocked && !sensitiveFields && !/pay|checkout|billing/i.test(location.pathname)) {
    const controls = [...document.querySelectorAll("a,button,input,select,[role=button]")]
      .filter(isVisible)
      .filter(element => !isSensitiveField(element))
      .slice(0, 150);
    latestElements = controls.map((element, id) => {
      element.dataset.taskpilotId = String(id);
      const href = element instanceof HTMLAnchorElement ? element.href : undefined;
        const context = [
          safeLabel(element),
          element.type,
          element.name,
          element.id,
          element.autocomplete,
          element.getAttribute("placeholder"),
        ].filter(Boolean).join(" ");
      return {
        id,
        tag: element.tagName.toLowerCase(),
          name: redact(String(context).trim().slice(0, 160)),
        disabled: Boolean(element.disabled),
        options: element instanceof HTMLSelectElement
          ? [...element.options].map(option => redact(option.label))
          : undefined,
        href,
      };
    });
  }
  return {
    url: `${location.origin}${location.pathname}`,
    title: redact(title),
    text: visibleText,
    elements: latestElements,
    sensitiveFields,
    blocked,
  };
}

async function act(action) {
  const current = observe();
  if (current.error) return current;
  if (current.blocked) return { error: "Cloudflare or a website access restriction is active. Automation has stopped." };
  if (current.sensitiveFields || /pay|checkout|billing/i.test(location.pathname)) {
    return { error: "A login, secret, or payment page requires manual handling." };
  }
  if (!action || typeof action.kind !== "string") return { error: "Invalid browser action." };
  if (action.kind === "wait") {
    await new Promise(resolve => setTimeout(resolve, 1500));
    return { ok: true };
  }
  if (action.kind === "scroll") {
    if (!["up", "down", "left", "right"].includes(action.direction) ||
        !Number.isInteger(action.amount) || action.amount < 1 || action.amount > 5) {
      return { error: "Invalid scroll request." };
    }
    const horizontal = action.direction === "left" ? -1 : action.direction === "right" ? 1 : 0;
    const vertical = action.direction === "up" ? -1 : action.direction === "down" ? 1 : 0;
    window.scrollBy(horizontal * action.amount * 120, vertical * action.amount * 120);
    return { ok: true };
  }
  if (action.kind === "navigate") {
    let destination;
    try { destination = new URL(action.url); } catch { return { error: "Invalid navigation URL." }; }
    if (destination.protocol !== "https:" || !allowedHost(destination.hostname)) {
      return { error: "Navigation to an unapproved host was blocked." };
    }
    location.assign(destination.href);
    return { ok: true };
  }
  if (!Number.isInteger(action.id) || action.id < 0) return { error: "Invalid control ID." };
  const element = latestElements[action.id];
  if (!element || element.id !== action.id) return { error: "That control is stale. Inspect the page again." };
  if ((typeof action.expectedName === "string" && element.name !== action.expectedName) ||
      (typeof action.expectedTag === "string" && element.tag !== action.expectedTag) ||
      (typeof action.expectedHref === "string" && (element.href || "") !== action.expectedHref)) {
    return { error: "The page changed after inspection. Inspect it again before acting." };
  }
  const node = document.querySelector(`[data-taskpilot-id="${action.id}"]`);
  if (!node || !isVisible(node) || node.disabled || isSensitiveField(node)) return { error: "The selected control is unavailable or sensitive." };
  const label = `${safeLabel(node)} ${element.href || ""}`;
  if (SECRET.test(label)) return { error: "Sensitive controls require manual handling." };
  if (action.kind === "click") {
    if (PAYMENT.test(label)) return { error: "Payment and purchase controls are blocked." };
    if (element.href) {
      const href = new URL(element.href);
      if (href.protocol !== "https:" || !allowedHost(href.hostname)) return { error: "Navigation to an unapproved host was blocked." };
    }
    node.click();
    return { ok: true };
  }
  if (action.kind === "fill") {
    if (!(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) || typeof action.value !== "string" || action.value.length > 200) {
      return { error: "Invalid or unsupported text field." };
    }
    node.focus();
    node.value = action.value;
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true };
  }
  if (action.kind === "select") {
    if (!(node instanceof HTMLSelectElement) || typeof action.value !== "string" || action.value.length > 200) {
      return { error: "Invalid or unsupported selection." };
    }
    const option = [...node.options].find(item => item.label === action.value);
    if (!option) return { error: "That option is not available." };
    node.value = option.value;
    node.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true };
  }
  return { error: "Unsupported browser action." };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "OBSERVE") {
    sendResponse(observe());
    return false;
  }
  if (message?.type === "ACT") {
    act(message.action).then(sendResponse).catch(error => sendResponse({ error: error.message }));
    return true;
  }
  return false;
});
