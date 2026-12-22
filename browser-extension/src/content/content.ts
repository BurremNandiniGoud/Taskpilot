import type { BrowserAction, PageControl, PageSnapshot } from "../shared/types";
import {
  BrowserActionSchema,
  SeatMapPointerActionSchema,
} from "../shared/agent-contracts";
import {
  prioritizeSeatSetupControls,
  parseSeatLabel,
  selectionStateFromSignals,
} from "../shared/seat-selection";
import { canvasGeometryFingerprint, isViewportPointInsideRegion } from "../shared/seat-map-geometry";
import { calendarDate, bookMyShowRouteDate, isBookMyShowSeatLayoutRoute } from "../shared/bookmyshow-route";
import { safeObservationHref } from "../shared/page-url";
import { dispatchCanvasPointerClick } from "./canvas-pointer";
import {
  captureSanitizedDom,
  redactFixtureText,
  sanitizeSnapshotForDump,
} from "./snapshot-dump";
import { observeCanvasGeometry, visibleSeatMapImage } from "./canvas-observation";

import { movieFormats } from "../shared/booking-preferences";
import { controlMinutes, listingState } from "../shared/showtime-selection";

const documentId = crypto.randomUUID();
const citySelector = '[data-testid*="location" i],[data-testid*="city-selector" i],#common-header-region,[aria-label*="current city" i]';
const nativeControl = "button,a,[role=button],[role=option],[role=tab],[role=radio]";

function formatPicker() {
  const title = [...document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,div,p,span,strong")]
    .find(el => el.childElementCount < 2 && /^select language and format$/i.test(el.textContent?.trim() || "") && isVisible(el));
  if (!title) return;
  const options = new Map<HTMLElement, string>();
  let root = title.closest<HTMLElement>('dialog,[role=dialog],[aria-modal=true]') || title.parentElement;
  while (root && root !== document.body && !root.matches('dialog,[role=dialog],[aria-modal=true]') &&
         ![...root.querySelectorAll<HTMLElement>("button,a,div,span,li,p,[role=button]")].some(el =>
           movieFormats.includes(el.textContent?.trim().toUpperCase() || "") && isVisible(el))) {
    root = root.parentElement;
  }
  if (!root || root === document.body) return options;

  // Read each language heading and its following chips in DOM order, including non-button chips.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let language = "";
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const label = node.textContent?.trim() || "";
    if (!el || !label || !isVisible(el)) continue;
    if (title.contains(node)) { started = true; continue; }
    if (!started) continue;
    if (movieFormats.includes(label.toUpperCase())) {
      const target = el.closest<HTMLElement>("button,a,[role=button],[role=option],li") || el;
      if (language && root.contains(target) && target.innerText.trim().toUpperCase() === label.toUpperCase() &&
          !target.closest("[disabled],[aria-disabled=true]")) options.set(target, language);
    } else {
      language = /^[\p{L}\p{M} .'-]{1,80}$/u.test(label) && !/^select all$/i.test(label) ? label : "";
    }
  }
  return options;
}

// The popular-city grid can remain visible while suggestions load. A tile
// already on screen when we typed is not a new search result.
const citiesBeforeSearch = new WeakMap<HTMLElement, string>();

function cityPicker() {
  const input = [...document.querySelectorAll<HTMLInputElement>("input")].find(el =>
    /search.*(?:city|location|region)/i.test([el.placeholder, el.getAttribute("aria-label"), el.title].join(" ")) &&
    isVisible(el) && !isSensitive(el));
  if (!input) return;

  // A portal can appear after hundreds of movie links. Discover its controls before capping the snapshot.
  let root = input.closest<HTMLElement>('[role=dialog],dialog,[aria-modal=true]') || input.parentElement;
  while (root && root !== document.body && !root.matches('[role=dialog],dialog,[aria-modal=true]') &&
         !/popular cities|view all cities/i.test(root.innerText) &&
         !root.querySelector('li,[role=option],[role=listbox]')) root = root.parentElement;
  const options = new Set<HTMLElement>();
  if (root && root !== document.body) {
    for (const el of root.querySelectorAll<HTMLElement>("li,button,a,[role=option],[role=button],p,span,div,img[alt]")) {
      if (el.contains(input) || el.childElementCount > 5 || !isVisible(el)) continue;
      const text = (el.innerText || el.getAttribute("alt") || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
      if (!/^[a-z][a-z .,'()-]{1,79}$/i.test(text) ||
          /^(detect my location|popular cities|view all cities)$/i.test(text)) continue;
      // A list item can just lay out the tile. Click inside it so that the
      // event reaches the nested handler as well as any delegated listener.
      const target = el.closest<HTMLElement>("button,a,[role=option],[role=button]") || el;
      if (root.contains(target) && !target.contains(input) && !target.closest('[aria-disabled=true],[disabled]')) {
        options.add(target);
      }
    }
  }
  // Prefer the label inside a generic wrapper so delegated clicks bubble to the tile.
  for (const option of options) {
    for (let parent = option.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (options.has(parent) && parent.innerText.trim() === option.innerText.trim()) options.delete(parent);
    }
  }
  if (input.value) {
    for (const option of options) {
      if (citiesBeforeSearch.get(option) === cityOptionName(option)) options.delete(option);
    }
  }
  return { input, options };
}

function cityOptionName(element: HTMLElement) {
  return safeText(element.innerText || element.getAttribute("alt") || labelOf(element)).trim().slice(0, 160);
}

function clickCityOption(element: HTMLElement) {
  // Autocomplete results may select on press, before the input loses focus.
  const rect = element.getBoundingClientRect();
  const point = { bubbles: true, cancelable: true, view: window, detail: 1,
    clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    if (!element.isConnected || !isVisible(element)) return;
    const init = { ...point, buttons: type.endsWith("down") ? 1 : 0 };
    element.dispatchEvent(type.startsWith("pointer")
      ? new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true })
      : new MouseEvent(type, init));
  }
}

// BookMyShow uses a styled text prompt on the home page. The real input and
// suggestions can appear in a portal after hundreds of unrelated controls.
function movieElements() {
  const controls = new Map<HTMLElement, NonNullable<PageControl["movieControl"]>>();
  const prompt = /^search(?: for)? (?:movies?|films?)\b/i;
  const field = [...document.querySelectorAll<HTMLInputElement>("input")].find(el =>
    isVisible(el) && !isSensitive(el) && !el.disabled &&
    [el.placeholder, el.getAttribute("aria-label"), el.title].some(label =>
      label && (prompt.test(label) || /^search$/i.test(label.trim()) &&
        (el.type === "search" || !!el.closest('[role=dialog],[role=search]') || location.pathname.includes("/search")))));
  if (field) controls.set(field, field.readOnly ? "open" : "input");
  for (const el of document.querySelectorAll<HTMLElement>("button,[role=button],span,div,p,[aria-label]")) {
    if (el.childElementCount > 3 || (el.textContent?.length || 0) > 120 || el.contains(field || null)) continue;
    const text = (el.getAttribute("aria-label") || el.textContent || "").trim();
    const kind = /^book tickets$/i.test(text) ? "tickets" :
      !field && prompt.test(text) ? "open" : undefined;
    if (!kind || !isVisible(el) || el.closest("[disabled],[aria-disabled=true]")) continue;
    const target = el.closest<HTMLElement>("button,a,[role=button]") || el;
    if (!interactiveOf(target) && !target.parentElement?.onclick && kind !== "open") continue;
    // Click a label inside the handler instead of a surrounding layout div.
    for (const [other, type] of controls) {
      if (kind === type && other.contains(target)) controls.delete(other);
    }
    controls.set(target, kind);
  }
  if (field && !field.readOnly && field.value.trim()) {
    const root = field.closest("dialog,[role=dialog],[aria-modal=true]") || document;
    for (const el of root.querySelectorAll<HTMLElement>('li,[role=option],[role=listbox] > *,[data-testid*="search-result" i],div,span')) {
      if (el.closest("a,[disabled],[aria-disabled=true]") || el.contains(field) ||
          !el.textContent?.trim() || el.textContent.length > 160 || !isVisible(el)) continue;
      const row = el.closest<HTMLElement>('li,[role=option],[role=listbox] > *,[data-testid*="search-result" i]') || el;
      if (!row.matches('li,[role=option],[role=listbox] > *') && !interactiveOf(row)) continue;
      if (row.querySelector("a") || row.contains(field) || !isVisible(row)) continue;
      const label = row.innerText.trim();
      if (label.length > 160 || /\b(events?|plays?|venues?|cinemas?|sports?|activities)\b/i.test(label)) continue;
      if (root !== document || row.matches('[role=option]') || row.closest('[role=listbox]') ||
          /\bmovies?\b/i.test(label) || location.pathname.includes("/search")) controls.set(row, "result");
    }
  }
  return controls;
}

function bookingElements(listing: boolean, anchor: string) {
  const elements = new Set<HTMLElement>();
  const query = citySelector + ",header span,header div,[role=tab],[data-date],[data-showtime],.showtime-pill" +
    (listing ? ",div,span,time,li" : "");
  for (const el of document.querySelectorAll<HTMLElement>(query)) {
    if (el.childElementCount > 6 || (el.textContent?.length || 0) > 100) continue;
    const label = el.innerText?.trim() || "";
    if (!el.matches(citySelector + ",[role=tab],[data-date],[data-showtime],.showtime-pill") &&
        !(el.closest("header") && /^[a-z ]{2,40}$/i.test(label)) &&
        !(listing && (calendarDate(label, anchor) || controlMinutes(label) !== undefined))) continue;
    if (!isVisible(el) || !interactiveOf(el)) continue;
    let target = el.closest<HTMLElement>(nativeControl) || el;
    while (!target.matches(nativeControl + ",[data-date],[data-showtime],.showtime-pill") &&
           target.parentElement && interactiveOf(target.parentElement) &&
           target.parentElement.innerText.trim() === target.innerText.trim()) target = target.parentElement;
    if (!isSensitive(target) && isVisible(target)) elements.add(target);
  }
  return elements;
}

const SECRET = /password|passcode|\botp\b|one.?time|cvv|cvc|card|upi|\bpin\b|cc-/i;
const PAYMENT = /\b(pay|payment|pay ?now|checkout|place order|confirm (and )?(buy|pay|purchase|booking)|complete booking|purchase|buy now)\b/i;
const BLOCKED = /(you have been blocked|captcha|i.?m not a robot|robot verification|cloudflare|virtual queue|you.?re in a queue|too many requests|rate limit|access denied|bot detected|automated traffic|blocked by robot)/i;
const allowedHost = (host: string) => host === "bookmyshow.com" || host.endsWith(".bookmyshow.com");
let latestControls: HTMLElement[] = [];
let latestCityPicker: ReturnType<typeof cityPicker>;
let observationSequence = 0;

function nextObservationId() {
  observationSequence++;
  return `${Date.now().toString(36)}-${observationSequence.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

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

function selectionStateOf(element: HTMLElement) {
  if (element instanceof HTMLInputElement && element.type === "radio") {
    return element.checked ? "selected" : "unselected";
  }
  return selectionStateFromSignals(
    element.getAttribute("aria-selected") ?? element.getAttribute("data-selected"),
    element.getAttribute("aria-pressed"),
    element.getAttribute("aria-checked"),
    [element.className, element.dataset.state].join(" "),
    element.getAttribute("aria-current"),
  );
}

function availabilityOf(element: HTMLElement, stateText: string, disabled: boolean) {
  if (disabled || /\b(booked|sold|occupied|unavailable|reserved|blocked|not available)\b/i.test(stateText)) {
    return "unavailable" as const;
  }
  if (/\b(available|vacant)\b/i.test(stateText)) return "available" as const;
  return "unknown" as const;
}

function interactiveOf(element: HTMLElement) {
  return element.matches("a,button,input,select,textarea,[role=button],[role=option],[role=radio],[role=tab],[role=slider],[role=spinbutton]") ||
    element.tabIndex >= 0 || typeof element.onclick === "function" ||
    getComputedStyle(element).cursor === "pointer";
}

// The quantity picker can be a portal made entirely of styled divs. Only
// collect number chips inside it, never seat numbers from the map behind it.
function ticketPicker() {
  const heading = [...document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,p,span,div,[role=heading]")]
    .find(el => el.childElementCount < 3 && /^how many (?:seats|tickets)\s*\??$/i.test(el.textContent?.trim() || "") && isVisible(el));
  let root = heading?.parentElement;
  while (root && root !== document.body) {
    if (/\b(?:select|choose) (?:your )?seats\b/i.test(root.innerText)) {
      const chips = [...root.querySelectorAll<HTMLElement>("div,span,li,p,label")]
        .filter(el => /^(?:[1-9]|10|(?:select|choose) (?:your )?seats)$/i.test(el.innerText?.trim()) &&
          isVisible(el) && interactiveOf(el) && !el.closest(nativeControl) &&
          !el.matches("[disabled],[aria-disabled=true]"));
      return { root, chips: chips.filter(el => !chips.some(other => other !== el && other.contains(el))) };
    }
    root = root.parentElement;
  }
}

function controlOf(element: HTMLElement, id: number): PageControl {
  const name = labelOf(element);
  const text = safeText((element.innerText || element.textContent || "").replace(/\s+/g, " "))
    .trim()
    .slice(0, 160);
  const stateText = [
    name,
    text,
    element.getAttribute("class"),
    element.getAttribute("data-availability"),
  ].filter(Boolean).join(" ");
  const selectionState = selectionStateOf(element);
  const input = element as HTMLInputElement;
  const inputType = input instanceof HTMLInputElement ? input.type : undefined;
  const disabled = Boolean((element as HTMLButtonElement).disabled) ||
    element.getAttribute("aria-disabled") === "true" ||
    /\b(booked|sold|occupied|unavailable|reserved|blocked|not available)\b/i.test(stateText);
  const numericValue = input instanceof HTMLInputElement &&
    (input.type === "range" || input.type === "number") &&
    /^\d{1,2}$/.test(input.value)
      ? input.value
      : element.getAttribute("aria-valuenow");

  return {
    id,
    tag: element.tagName.toLowerCase(),
    name,
    text,
    role: element.getAttribute("role") || undefined,
    disabled,
    selected: selectionState === "selected",
    selectionState,
    availability: availabilityOf(element, stateText, disabled),
    interactive: interactiveOf(element),
    value: numericValue && /^\d{1,2}$/.test(numericValue) ? numericValue : undefined,
    href: element instanceof HTMLAnchorElement ? safeObservationHref(element.href) : undefined,
    inputType,
  };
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
  const quantityPopup = /how many (?:seats|tickets)/i.test(bodyText) && isBookMyShowSeatLayoutRoute(url)
    ? ticketPicker() : undefined;
  const text = safeText(quantityPopup && bodyText.length > 6000
    ? bodyText.slice(0, 4000) + "\n" + quantityPopup.root.innerText.slice(0, 1999)
    : bodyText.slice(0, 6000));
  const blocked = BLOCKED.test(`${title}\n${text}`);
  const seatMapVisible = location.pathname.includes("/buytickets/") ||
    location.pathname.includes("/seat-layout/") ||
    /select (your )?seats|seat map|choose (your )?seats/i.test(bodyText);
  const sensitiveFields = [...document.querySelectorAll<HTMLElement>("input,textarea")]
    .filter(isVisible)
    .filter(isSensitive).length;
  latestControls = [];
  let picker: ReturnType<typeof cityPicker>;
  let formats: ReturnType<typeof formatPicker>;
  let movies: ReturnType<typeof movieElements> | undefined;
  const listing = location.pathname.includes("/buytickets/");
  const anchor = bookMyShowRouteDate(url) || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const headings = [...document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,[role=heading]")]
    .filter(isVisible)
    .map(element => safeText(element.innerText || element.getAttribute("aria-label") || "").trim())
    .filter(Boolean)
    .slice(0, 80);

  if (allowedHost(location.hostname) && location.protocol === "https:" &&
      !blocked && !sensitiveFields && !/pay|checkout|billing/i.test(location.pathname)) {
    const candidates = [...document.querySelectorAll<HTMLElement>(
      "a,button,input,select,textarea,[role=button],[role=option],[role=radio],[role=slider],[role=spinbutton],[role=row],tr,li,[aria-label],[title]",
    )]
      .filter(isVisible)
      .filter(element => !isSensitive(element))
      .filter(element =>
        !element.matches("li") ||
        getComputedStyle(element).cursor === "pointer" ||
        element.tabIndex >= 0,
      );
    if (!quantityPopup && isBookMyShowSeatLayoutRoute(url)) {
      // The edit quantity button can be a styled div containing a pencil icon.
      const edit = [...document.querySelectorAll<HTMLElement>("div,span")]
        .find(el => !el.closest(nativeControl) && /^(?:10|[1-9])\s+tickets?$/i.test(el.textContent?.trim() || "") &&
          isVisible(el) && interactiveOf(el));
      if (edit && !candidates.includes(edit)) candidates.push(edit);
    }
    if (!seatMapVisible || listing && !/how many seats|select (your )?seats/i.test(bodyText)) {
      picker = cityPicker();
      if (!picker && /select language and format/i.test(bodyText)) formats = formatPicker();
      if (!picker && !formats && !listing) movies = movieElements();
      const links = movies ? candidates.filter(el => el.matches('a[href*="/movies/"]')) : [];
      // While the picker is open, exclude controls on the obscured page.
      latestControls = (picker ? [picker.input, ...picker.options] :
        [...new Set([...(formats ? formats.keys() : bookingElements(listing, anchor)),
          ...(movies?.keys() || []), ...links, ...candidates])]).slice(0, listing ? 1200 : 200);
    } else latestControls = prioritizeSeatSetupControls(
      quantityPopup ? [...new Set([...quantityPopup.chips, ...candidates.filter(el =>
        quantityPopup.root.contains(el) || /^\d{1,2}\s+tickets?$/i.test(labelOf(el)))])] : candidates,
      (element, index) => controlOf(element, index),
      seatMapVisible ? 1200 : 200,
    );
  }

  latestCityPicker = picker;
  const controls: PageControl[] = latestControls.map((element, id) => {
    const cityOption = picker?.options.has(element);
    const name = element === picker?.input ? "Search for your city" :
      cityOption ? cityOptionName(element) :
      labelOf(element);
    const text = safeText((element.innerText || element.textContent || "").replace(/\s+/g, " "))
      .trim()
      .slice(0, 160);
    const stateText = [
      name,
      text,
      element.getAttribute("class"),
      element.getAttribute("data-availability"),
    ].filter(Boolean).join(" ");
    const selectionState = selectionStateOf(element);
    const input = element as HTMLInputElement;
    const rawValue = element instanceof HTMLInputElement &&
        (input.type === "range" || input.type === "number") && !isSensitive(element)
      ? input.value
      : element.getAttribute("aria-valuenow") || undefined;
    const disabled = Boolean((element as HTMLButtonElement).disabled) ||
      element.getAttribute("aria-disabled") === "true" ||
      /\b(booked|sold|occupied|unavailable|reserved|blocked)\b/i.test(stateText);
    const row = listing ? element.closest("[data-venue-name],.venue-info,.venue-row,[data-venue-id],li.list") : null;
    const venue = row?.getAttribute("data-venue-name") || row?.querySelector<HTMLElement>(".venue-name,.cinema-name,[data-testid=venue-name]")?.innerText;
    const rect = seatMapVisible && !listing && parseSeatLabel(name) ? element.getBoundingClientRect() : undefined;
    return {
      seatX: rect ? rect.left + rect.width/2 : undefined,
      seatY: rect ? rect.top + rect.height/2 : undefined,
      formatLanguage: formats?.get(element),
      movieControl: movies?.get(element),
      cityLabel: !picker && (element.matches(citySelector) || !!element.closest("#common-header-region")),
      bookingDate: listing ? calendarDate(element.dataset.date || text, anchor) || calendarDate(name, anchor) : undefined,
      venue: venue ? safeText(venue).trim().slice(0, 160) : undefined,
      id,
      tag: element.tagName.toLowerCase(),
      name,
      text,
      role: cityOption ? "option" : element.getAttribute("role") || undefined,
      disabled,
      selected: selectionState === "selected",
      selectionState,
      availability: availabilityOf(element, stateText, disabled),
      interactive: interactiveOf(element),
      value: rawValue && /^\d{1,2}$/.test(rawValue) ? rawValue : undefined,
      href: element instanceof HTMLAnchorElement ? safeObservationHref(element.href) : undefined,
      inputType: input instanceof HTMLInputElement ? input.type : undefined,
    };
  });
  const seats = controls.filter(c=>c.seatY !== undefined);
  if (seats.length) {
    const screens = [...document.querySelectorAll<HTMLElement>(
      '[class*="screen" i], [aria-label*="screen" i], [data-testid*="screen" i], [alt*="screen" i]'
    )].filter(el=>isVisible(el) && /^(?:all eyes (?:this way|here)|screen(?: this way)?)$/i.test(labelOf(el).trim()));
    if (screens.length === 1) {
      const rect = screens[0].getBoundingClientRect();
      const edge = seats.every(s=>s.seatY! > rect.bottom) ? "top" :
        seats.every(s=>s.seatY! < rect.top) ? "bottom" : undefined;
      for (const seat of seats) seat.screenEdge = edge;
    }
  }
  return {
    documentId,
    formatPicker: !!formats,
    loading: [...document.querySelectorAll<HTMLElement>('[aria-busy=true],[role=progressbar],.loader,.skeleton')].some(isVisible),
    url,
    title,
    text,
    headings,
    canvasGeometry: observeCanvasGeometry(),
    controls,
    blocked,
    sensitiveFields,
    observationId: nextObservationId(),
    observedAt: new Date().toISOString(),
  };
}

function observeGenericPage(): PageSnapshot {
  const pageUrl = new URL(location.href);
  pageUrl.search = "";
  pageUrl.hash = "";
  const url = pageUrl.href;
  const title = safeText(document.title || "");
  const bodyText = document.body?.innerText || "";
  const visibleSensitiveFields = [...document.querySelectorAll<HTMLElement>("input,textarea")]
    .filter(isVisible)
    .filter(isSensitive).length;
  const blocked = BLOCKED.test(`${title}\n${bodyText}`);
  const paymentPage = /\/(pay|payment|checkout|billing|purchase)(\/|$)/i.test(pageUrl.pathname) ||
    /\b(pay now|proceed to payment|payment details|place order|confirm purchase|complete purchase|checkout)\b/i.test(bodyText);
  const restricted = blocked ||
    visibleSensitiveFields > 0 ||
    paymentPage ||
    /\b(sign in|log in|login|enter otp|one[-\s]?time password)\b/i.test(bodyText);
  const headings = restricted ? [] : [...document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,[role=heading]")]
    .filter(isVisible)
    .map(element => safeText(element.innerText || element.getAttribute("aria-label") || "").trim())
    .filter(Boolean)
    .slice(0, 80);

  latestControls = restricted ? [] : [...document.querySelectorAll<HTMLElement>(
    "a,button,input,select,textarea,[role=button],[role=option],[role=radio],[role=slider],[role=spinbutton],[role=row],tr,li,[aria-label],[title]",
  )]
    .filter(isVisible)
    .filter(element => !isSensitive(element))
    .filter(element =>
      !element.matches("li") ||
      getComputedStyle(element).cursor === "pointer" ||
      element.tabIndex >= 0,
    )
    .slice(0, 200);

  const controls: PageControl[] = latestControls.map((element, id) => {
    const name = labelOf(element);
    const stateText = `${name} ${element.getAttribute("class") || ""}`;
    const selectionState = selectionStateOf(element);
    const input = element as HTMLInputElement;
    const disabled = Boolean((element as HTMLButtonElement).disabled) ||
      element.getAttribute("aria-disabled") === "true";
    let href: string | undefined;
    if (element instanceof HTMLAnchorElement) {
      href = safeObservationHref(element.href);
    }
    return {
      id,
      tag: element.tagName.toLowerCase(),
      name,
      role: element.getAttribute("role") || undefined,
      disabled,
      selected: selectionState === "selected",
      selectionState,
      availability: availabilityOf(element, stateText, disabled),
      interactive: element.matches("a,button,input,select,textarea,[role=button],[role=option]") ||
        element.tabIndex >= 0 ||
        getComputedStyle(element).cursor === "pointer",
      value: element instanceof HTMLInputElement && input.type === "range"
        ? input.value.slice(0, 40)
        : element.getAttribute("aria-valuenow") || undefined,
      href,
      inputType: input instanceof HTMLInputElement ? input.type : undefined,
    };
  });

  return {
    url,
    title,
    text: restricted ? "" : safeText(bodyText.slice(0, 12000)),
    headings,
    canvasGeometry: observeCanvasGeometry(),
    controls,
    blocked: restricted,
    sensitiveFields: visibleSensitiveFields,
    observationId: nextObservationId(),
    observedAt: new Date().toISOString(),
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
    if (action.listingState && action.listingState !== listingState(page, control)) {
      throw new Error("The cinema listings changed before the click. Check the booking details.");
    }
    if (PAYMENT.test(`${control.name} ${control.href || ""}`)) {
      throw new Error("Payment and final purchase controls are blocked.");
    }
    if (latestCityPicker?.options.has(element)) {
      clickCityOption(element);
    } else element.click();
    return;
  }
  if (action.kind === "setRange") {
    if (!(element instanceof HTMLInputElement) || element.type !== "range" || isSensitive(element)) {
      throw new Error("The requested quantity control is not a visible native range input.");
    }
    const min = element.min === "" ? 0 : Number(element.min);
    const max = element.max === "" ? 100 : Number(element.max);
    const step = element.step === "" || element.step === "any" ? 1 : Number(element.step);
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step) ||
        step <= 0 || action.value < min || action.value > max ||
        Math.abs((action.value - min) / step - Math.round((action.value - min) / step)) > 1e-8) {
      throw new Error("The requested ticket quantity is outside the slider's supported range.");
    }
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (!valueSetter) throw new Error("The quantity slider cannot be safely updated.");
    valueSetter.call(element, String(action.value));
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  if (!element.matches("input:not([type=password]),textarea") || isSensitive(element)) {
    throw new Error("Only a visible, non-sensitive text field can be filled.");
  }
  const input = element as HTMLInputElement | HTMLTextAreaElement;
  if (input === latestCityPicker?.input) {
    for (const option of latestCityPicker.options) {
      citiesBeforeSearch.set(option, cityOptionName(option));
    }
  }
  input.focus();
  const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!valueSetter) throw new Error("This text field cannot be safely updated.");
  valueSetter.call(input, action.value.slice(0, 200));
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function performSeatPointerAction(value: unknown) {
  const parsed = SeatMapPointerActionSchema.safeParse(value);
  if (!parsed.success) throw new Error("The seat-pointer action is malformed.");
  const action = parsed.data;
  const page = observe();
  if (!allowedDestination(page.url) || !isBookMyShowSeatLayoutRoute(page.url) ||
      page.url !== action.expectedUrl) {
    throw new Error("The seat-map page changed before the click. Re-analyze the current map.");
  }
  if (page.blocked || page.sensitiveFields > 0) {
    throw new Error("A restricted or sensitive page prevents seat-map interaction.");
  }
  const geometry = page.canvasGeometry;
  if (!geometry || canvasGeometryFingerprint(geometry) !== action.geometryFingerprint) {
    throw new Error("The seat-map geometry changed. Re-analyze the current map.");
  }
  const region = geometry.regions.find(candidate => candidate.index === action.regionIndex);
  if (!region || !isViewportPointInsideRegion(
    { x: action.x, y: action.y },
    region,
    geometry.viewport,
  )) {
    throw new Error("The seat coordinate is outside the visible canvas region.");
  }
  const element = document.elementFromPoint(action.x, action.y);
  if (!(element instanceof HTMLCanvasElement)) {
    throw new Error("The target coordinate does not hit a visible canvas layer.");
  }
  const containers = [...document.querySelectorAll<HTMLElement>(".konvajs-content")];
  if (containers[action.regionIndex] !== element.closest(".konvajs-content") ||
      getComputedStyle(element).pointerEvents === "none") {
    throw new Error("The target coordinate does not hit the analyzed canvas region.");
  }
  dispatchCanvasPointerClick(element, action.x, action.y);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (import.meta.env.MODE === "development" && message?.type === "TASKPILOT_DUMP_PAGE") {
    try {
      const page = observe();
      const bodyText = document.body?.innerText || "";
      const seatMapVisible = location.pathname.includes("/buytickets/") ||
        location.pathname.includes("/seat-layout/") ||
        /select (your )?seats|seat map|choose (your )?seats/i.test(bodyText);
      if (!seatMapVisible) throw new Error("The current page does not appear to show a seat map.");
      const region = captureSanitizedDom();
      if (region.html.length > 1_000_000) {
        throw new Error("The sanitized DOM is larger than 1 MB. No fixture was exported.");
      }
      sendResponse({
        ok: true,
        snapshot: sanitizeSnapshotForDump(page),
        region,
        capturedAt: new Date().toISOString(),
      });
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "The page snapshot could not be exported.",
      });
    }
    return false;
  }
  if (message?.type === "TASKPILOT_OBSERVE") {
    sendResponse(observe());
    return false;
  }
  if (message?.type === "TASKPILOT_SEAT_IMAGE") {
    try {
      const page = observe();
      if (!allowedDestination(page.url) || page.url !== message.expectedUrl ||
          !isBookMyShowSeatLayoutRoute(page.url) || page.blocked || page.sensitiveFields ||
          !page.canvasGeometry || /how many (?:seats|tickets)/i.test(page.text)) {
        throw new Error("The BookMyShow seat map is not ready for analysis.");
      }
      sendResponse({dataUrl: visibleSeatMapImage(page.canvasGeometry, isVisible)});
    } catch (error) {
      sendResponse({error: error instanceof Error ? error.message : "The seat map could not be read."});
    }
    return false;
  }
  if (message?.type === "TASKPILOT_OBSERVE_GENERIC") {
    if (!/^https?:$/.test(location.protocol)) {
      sendResponse({ error: "TaskPilot can inspect only HTTP or HTTPS pages." });
      return false;
    }
    sendResponse(observeGenericPage());
    return false;
  }
  if (message?.type === "TASKPILOT_ACTION") {
    try {
      const action = BrowserActionSchema.safeParse(message.action);
      if (!action.success) throw new Error("The browser action is malformed or unsupported.");
      performAction(action.data);
      sendResponse({ ok: true });
    } catch (error) {
      sendResponse({ error: error instanceof Error ? error.message : "The action was blocked." });
    }
    return false;
  }
  if (message?.type === "TASKPILOT_SEAT_POINTER") {
    try {
      performSeatPointerAction(message.action);
      sendResponse({ ok: true });
    } catch (error) {
      sendResponse({ error: error instanceof Error ? error.message : "The seat click was blocked." });
    }
    return false;
  }
  return false;
});
