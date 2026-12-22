import type { PageControl } from "./types.js";
import { preferredBlock } from "./seat-position.js";
import { validSeatCategory } from "./booking-preferences.js";

export interface SeatOption {
  x?:number;
  y?:number;
  control: PageControl;
  row: string;
  number: number;
  label: string;
}

export type SeatCategoryState = "selected" | "unselected" | "unavailable" | "ambiguous";
export type SeatCategoryAvailability = "available" | "unavailable" | "unknown";
export type ObservedSelectionState = "selected" | "unselected" | "unknown";

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function controlText(control: PageControl) {
  const name = control.name.trim();
  const text = (control.text || "").trim();
  const normalizedName = normalized(name);
  const normalizedText = normalized(text);
  if (!name) return text;
  if (!text || normalizedName === normalizedText || normalizedName.includes(normalizedText) ||
      normalizedText.includes(normalizedName)) return normalizedName.length >= normalizedText.length ? name : text;
  return `${name} ${text}`;
}

function isInteractive(control: PageControl) {
  if (control.interactive !== undefined) return control.interactive;
  return control.tag === "button" ||
    ["button", "option", "radio", "slider", "spinbutton"].includes(control.role || "");
}

function categoryLabel(value: string) {
  const metadata = new Set([
    "available", "unavailable", "sold", "booked", "selected", "unselected",
    "active", "inactive", "reserved", "blocked", "price", "rs", "inr",
  ]);
  return normalized(value.replace(/\b(rs\.?|inr)(?=\d)/gi, "$1 ")).replace(/\b(?:filling fast|almost full|sold out|not available|vacant|occupied)\b/g, " ").split(" ")
    .filter(word => word && !/^\d+(?:\.\d+)?$/.test(word) && !metadata.has(word))
    .join(" ");
}

function matchesCategory(value: string, category: string) {
  return categoryLabel(value) === normalized(category);
}

function quantityCount(control: PageControl): number | undefined {
  const label = controlText(control);
  const match = label.match(/^\s*(\d{1,2})(?:\s*(?:tickets?|seats?|persons?|people))?\s*$/i) ||
    label.match(/\b(?:quantity|tickets?|seats?)\s*[:#-]?\s*(\d{1,2})\b/i) ||
    label.match(/\b(\d{1,2})\s*(?:tickets?|seats?|persons?|people)\b/i);
  if (!match) return undefined;
  const count = Number(match[1]);
  return count >= 1 && count <= 10 ? count : undefined;
}

function isQuantityChoice(control: PageControl) {
  return isInteractive(control) &&
    (control.role === "radio" || control.role === "option" ||
      control.role === "button" || control.tag === "button" ||
      control.inputType === "radio" || quantityCount(control) !== undefined);
}
export function selectionStateFromSignals(
  ariaSelected: string | null,
  ariaPressed: string | null,
  ariaChecked: string | null,
  className: string,
  ariaCurrent: string | null = null,
): ObservedSelectionState {
  for (const value of [ariaSelected, ariaPressed, ariaChecked, ariaCurrent]) {
    if (value === "true") return "selected";
    if (value === "false") return "unselected";
  }
  if (ariaCurrent && ariaCurrent !== "false") return "selected";
  const classes = className.split(/\s+/);
  if (classes.some(value => /(^|[-_])(unselected|unchecked|inactive|not[-_]selected|not[-_]checked)([-_]|$)/i.test(value))) {
    return "unselected";
  }
  if (classes.some(value => /(^|[-_])(selected|checked|active|current)([-_]|$)/i.test(value))) {
    return "selected";
  }
  return "unknown";
}

export function parseSeatLabel(name: string): { row: string; number: number; label: string } | undefined {
  const rowFirst = name.match(/\brow\s+([a-z]{1,3})\s*[,;:-]?\s*seat\s*(\d{1,3})\b/i);
  const seatFirst = name.match(/\bseat\s+([a-z]{1,3})\s*[- ]?\s*(\d{1,3})\b/i);
  const compact = name.trim().match(/^(?:selected\s+)?([a-z]{1,3})\s*[- ]?\s*(\d{1,3})(?:\s*\(?\s*(?:selected|available)\s*\)?)?$/i);
  const match = rowFirst || seatFirst || compact;
  if (!match) return undefined;
  const row = (match[1] || "").toUpperCase();
  const number = Number(match[2]);
  if (!/^[A-Z]{1,3}$/.test(row) || number < 1 || number > 999) return undefined;
  return { row, number, label: `${row}${number}` };
}

function isUnavailable(control: PageControl) {
  return control.availability === "unavailable" || control.disabled ||
    /\b(booked|sold|occupied|unavailable|reserved|blocked|not available)\b/i.test(controlText(control));
}

function matchingCategoryControls(controls: PageControl[], category: string) {
  return controls.filter(control =>
    !parseSeatLabel(controlText(control)) &&
    matchesCategory(controlText(control), category) &&
    (control.role === "row" || control.role === "option" || control.tag === "tr" || isInteractive(control)),
  );
}

export function getSeatCategoryAvailability(
  controls: PageControl[],
  category: string,
  pageText = "",
): SeatCategoryAvailability {
  const matches = matchingCategoryControls(controls, category);
  if (matches.some(isUnavailable)) return "unavailable";
  const statuses = pageTextCategoryRows(pageText).filter(row => matchesCategory(row, category)).map(availabilityStatus);
  if (statuses.includes("unavailable")) return "unavailable";
  if (matches.some(control =>
    control.availability === "available" ||
    availabilityStatus(controlText(control)) === "available",
  )) return "available";
  return statuses.includes("available") ? "available" : "unknown";
}

export function seatCategoryPrice(controls: PageControl[], category: string, pageText: string) {
  const rows = [
    ...pageTextCategoryRows(pageText).filter(row => matchesCategory(row, category)),
    ...matchingCategoryControls(controls, category).map(controlText),
  ];
  const prices = new Set<number>();
  for (const row of rows) {
    for (const match of row.matchAll(/(?:₹|rs\.?|inr)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/gi)) {
      prices.add(Number(match[1].replaceAll(",", "")));
    }
  }
  return prices.size === 1 ? [...prices][0] : undefined;
}

export function availableSeatCategories(controls: PageControl[], pageText: string) {
  const rows = [
    ...pageTextCategoryRows(pageText),
    ...controls.filter(control => {
      const text = controlText(control);
      const row = control.role === "row" || control.role === "option" || control.tag === "tr";
      const prices = text.match(/(?:₹|rs\.?|inr)\s*\d/gi)?.length ?? 0;
      return (row || isInteractive(control)) && !parseSeatLabel(text) &&
        (prices === 1 || (prices === 0 && row && control.availability === "available"));
    }).map(controlText),
  ];
  const names = new Set(rows.map(categoryLabel).filter(validSeatCategory));
  return [...names].flatMap(name => {
    if (getSeatCategoryAvailability(controls, name, pageText) !== "available") return [];
    return [{
      name: name.replace(/\b\w/g, letter => letter.toUpperCase()),
      price: seatCategoryPrice(controls, name, pageText),
    }];
  });
}

export function findSeatCategoryOption(controls: PageControl[], category: string) {
  return matchingCategoryControls(controls, category).find(control =>
    isInteractive(control) &&
    !isUnavailable(control),
  );
}

export function getSeatCategoryState(
  controls: PageControl[],
  category: string,
): SeatCategoryState {
  const matches = matchingCategoryControls(controls, category);
  const actionable = matches.filter(control => isInteractive(control) || control.role === "row" || control.tag === "tr");
  if (actionable.length) {
    if (actionable.some(isUnavailable)) return "unavailable";
    if (actionable.some(control => control.selected || control.selectionState === "selected")) return "selected";
    if (actionable.some(control =>
      control.selectionState === "unselected" ||
      control.availability === "available" ||
      availabilityStatus(controlText(control)) === "available",
    )) return "unselected";
    return "ambiguous";
  }
  return "ambiguous";
}

function hasSelectSeatsControl(controls: PageControl[]) {
  return findSeatSetupContinueControl(controls) !== undefined;
}

function isSelectSeatsLabel(value: string) {
  return /\b(?:select|choose)\s+(?:your\s+)?seats?\b/i.test(value) ||
    /\b(?:continue|proceed)\s+(?:to\s+)?(?:seat\s+selection|seat\s+map)\b/i.test(value);
}

export function findSeatSetupContinueControl(controls: PageControl[]) {
  return controls.find(control =>
    isInteractive(control) &&
    !control.disabled &&
    isSelectSeatsLabel(controlText(control)),
  );
}

function quantityOptions(controls: PageControl[]) {
  return [...new Set(controls.flatMap(control =>
    isQuantityChoice(control) && !control.disabled && quantityCount(control) !== undefined
      ? [quantityCount(control)!]
      : [],
  ))].sort((left, right) => left - right);
}

function availabilityStatus(value: string): SeatCategoryAvailability {
  const text = normalized(value);
  if (/\b(unavailable|not available|sold|booked|occupied|reserved|blocked)\b/.test(text)) return "unavailable";
  return /\b(available|vacant|almost full|filling fast)\b/.test(text) ? "available" : "unknown";
}

function pageTextCategoryRows(pageText: string): string[] {
  if (!pageText) return [];
  // Ignore the map and its legend behind the open dialog. Some layouts put
  // every tier on one line, others split the price and status across lines.
  const popup = pageText.split(/how many (?:seats|tickets)\s*\??/i).at(-1)!;
  const lines = popup.split(/(?:select|choose) (?:your )?seats/i)[0]
    .replace(/(₹|\brs\.?|\binr)\s+(?=\d)/gi, "$1 ")
    .replace(/(\d)(?=filling|almost|sold|not available|available|unavailable)/gi, "$1 ")
    .replace(/\b(filling|almost|sold|not)\s+(fast|full|out|available)\b/gi, "$1 $2")
    .replace(/\b(filling fast|almost full|sold out|not available|unavailable|available|vacant|booked|occupied|reserved|blocked)\b/gi, "$1\n")
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const isPriceLine = (line: string) =>
    /(?:₹|rs\.?|inr)\s*\d/i.test(line) ||
    /^\d+(?:\.\d+)?$/.test(line) || /^\d+$/.test(normalized(line));

  const rows: string[] = [];
  for (let start = 0; start < lines.length; start++) {
    if (!categoryLabel(lines[start])) continue;
    const price = isPriceLine(lines[start]) ? start : start + 1;
    if (!lines[price] || !isPriceLine(lines[price])) continue;
    if (price !== start && categoryLabel(lines[price])) continue;
    let row = lines.slice(start, price + 1).join(" ");
    if (availabilityStatus(row) === "unknown" && lines[price + 1] &&
        availabilityStatus(lines[price + 1]) !== "unknown" && !categoryLabel(lines[price + 1])) {
      row += " " + lines[price + 1];
    }
    rows.push(row);
  }
  return rows;
}

export function seatSetupControlPriority(control: PageControl) {
  const text = controlText(control);
  if (isSelectSeatsLabel(text)) return 100;
  if ((control.role === "row" || control.role === "option" || control.tag === "tr") &&
      availabilityStatus(text) !== "unknown" &&
      /(?:₹|rs\.?|inr)\s*\d/i.test(text)) return 90;
  if (control.role === "slider" || control.inputType === "range" ||
      control.role === "radio" || control.inputType === "radio" ||
      control.role === "spinbutton" || control.inputType === "number") return 80;
  if (quantityCount(control) !== undefined) return 70;
  return 0;
}

export function prioritizeSeatSetupControls<T>(
  items: T[],
  getControl: (item: T, index: number) => PageControl,
  limit: number,
) {
  const ranked = items.map((item, index) => ({
    item,
    index,
    priority: seatSetupControlPriority(getControl(item, index)),
  }));
  const priority = ranked
    .filter(candidate => candidate.priority > 0)
    .sort((left, right) => right.priority - left.priority || left.index - right.index);
  const prioritizedItems = new Set(priority.map(candidate => candidate.item));
  const remaining = ranked.filter(candidate => !prioritizedItems.has(candidate.item));
  return [
    ...priority.slice(0, limit),
    ...remaining.slice(0, Math.max(0, limit - priority.length)),
  ].map(candidate => candidate.item);
}

export interface SeatSetupDiagnostic {
  detected: boolean;
  selectSeatsDetected: boolean;
  quantityOptionsDetected: number[];
  sliderDetected: boolean;
  categoryAvailability: SeatCategoryAvailability;
  categorySelection: SeatCategoryState;
  controls: PageControl[];
}

export function diagnoseSeatSetup(
  controls: PageControl[],
  requestedCategory?: string,
  pageText = "",
): SeatSetupDiagnostic {
  const selectSeatsDetected = hasSelectSeatsControl(controls);
  const detectedQuantityOptions = quantityOptions(controls);
  const sliderDetected = controls.some(control =>
    control.role === "slider" || control.inputType === "range" ||
    control.role === "spinbutton" || control.inputType === "number",
  );
  const categories = controls.filter(control =>
    (control.role === "row" || control.role === "option" || control.tag === "tr") &&
    availabilityStatus(controlText(control)) !== "unknown" &&
    /(?:₹|rs\.?|inr)\s*\d/i.test(controlText(control)),
  );
  const quantitySelectorDetected = detectedQuantityOptions.length > 0 || sliderDetected ||
    /\bhow many (?:seats|tickets)\b/i.test(pageText);
  const categoryAvailability = requestedCategory
    ? getSeatCategoryAvailability(controls, requestedCategory, pageText)
    : categories.some(control =>
        control.availability === "available" ||
        availabilityStatus(controlText(control)) === "available",
      ) ? "available" : "unknown";
  const categorySelection = requestedCategory
    ? getSeatCategoryState(controls, requestedCategory)
    : "ambiguous";
  const diagnosticControls = controls
    .map((control, index) => ({ control, index, priority: seatSetupControlPriority(control) }))
    .filter(candidate => candidate.priority > 0)
    .sort((left, right) => right.priority - left.priority || left.index - right.index)
    .slice(0, 16)
    .map(candidate => candidate.control);

  return {
    detected: selectSeatsDetected && quantitySelectorDetected,
    selectSeatsDetected,
    quantityOptionsDetected: detectedQuantityOptions,
    sliderDetected,
    categoryAvailability,
    categorySelection,
    controls: diagnosticControls,
  };
}

export function isSeatSetupPicker(controls: PageControl[], category?: string, pageText = "") {
  return diagnoseSeatSetup(controls, category, pageText).detected;
}

export function findSeatCountControl(controls: PageControl[], count: number) {
  const eligible = controls.filter(control =>
    isQuantityChoice(control) &&
    !control.disabled &&
    (!/^\d{1,2}\s+tickets?$/i.test(controlText(control)) ||
      control.role === "radio" || control.role === "option" || control.inputType === "radio") &&
    quantityCount(control) === count,
  );
  return eligible.find(control => normalized(controlText(control)) === String(count)) ||
    eligible.find(control =>
      control.role === "radio" || control.role === "option" || control.inputType === "radio",
    ) ||
    eligible[0];
}

export function findSeatCountRangeControl(controls: PageControl[]) {
  return controls.find(control => !control.disabled && control.inputType === "range");
}

export function ticketSummaryCount(snapshot: { controls: PageControl[]; text?: string }) {
  const ticketSummary = snapshot.controls
    .map(control => controlText(control).match(/^\s*(10|[1-9])\s+tickets?\s*$/i))
    .find(Boolean) || snapshot.text?.match(/^\s*(10|[1-9])\s+tickets?\s*$/im);
  return ticketSummary ? Number(ticketSummary[1]) : undefined;
}

export function popupSeatCounts(controls: PageControl[]) {
  // The edit button behind a modal may still show the previous quantity.
  const values = new Set(controls.filter(control =>
    (control.inputType === "range" || control.role === "slider" ||
      control.inputType === "number" || control.role === "spinbutton") &&
    control.value !== undefined &&
    /^\d{1,2}$/.test(control.value),
  ).map(control => Number(control.value)));
  for (const control of controls) {
    if (!control.selected && control.selectionState !== "selected") continue;
    if (/^\d{1,2}\s+tickets?$/i.test(controlText(control)) && !["radio","option"].includes(control.role || "")) continue;
    const count = quantityCount(control);
    if (count !== undefined) values.add(count);
  }
  return values;
}

export function selectedSeatCount(snapshot: { controls: PageControl[]; text?: string }) {
  const values = popupSeatCounts(snapshot.controls);
  if (values.size > 1) return undefined;
  return values.size ? [...values][0] : ticketSummaryCount(snapshot);
}

export function requestedSeatCountSatisfied(labels: string[], count: number) {
  return new Set(labels).size === count;
}


export function selectedSeatLabels(controls: PageControl[]) {
  return [...new Set(controls.flatMap(control => {
    const seat = parseSeatLabel(control.name);
    return seat && (control.selected || /\bselected\b/i.test(control.name)) ? [seat.label] : [];
  }))];
}

export function findBestAdjacentSeatBlock(
  controls: PageControl[],
  ticketCount: number,
  requiredLabels: string[] = [],
  preference?: string | null,
): SeatOption[] | undefined {
  const layout = controls.flatMap(control => {
    const seat = parseSeatLabel(control.name);
    return seat ? [{control,...seat,x:control.seatX,y:control.seatY}] : [];
  });
  const seats = layout.filter(({control}) => {
    if (!isInteractive(control)) return false;
    const selected = selectedSeatLabels([control]).length > 0;
    return !isUnavailable(control) && (selected || control.availability === "available");
  });
  const required = new Set(requiredLabels);
  const rows = new Map<string, SeatOption[]>();
  for (const seat of seats) {
    const row = rows.get(seat.row) || [];
    row.push(seat);
    rows.set(seat.row, row);
  }
  if (required.size > ticketCount || [...required].some(label => !seats.some(seat => seat.label === label))) {
    return undefined;
  }

  const rowCodes = [...rows.keys()].map(row => [...row].reduce(
    (value, character) => value * 26 + character.charCodeAt(0) - 64,
    0,
  ));
  if (!rowCodes.length) return undefined;
  const rowCenter = (Math.min(...rowCodes) + Math.max(...rowCodes)) / 2;
  const candidates: Array<{ block: SeatOption[]; score: number }> = [];
  for (const [row, rowSeats] of rows) {
    const ordered = [...new Map(rowSeats.map(seat => [seat.number, seat])).values()]
      .sort((left, right) => left.number - right.number);
    const seatCenter = (ordered[0].number + ordered[ordered.length - 1].number) / 2;
    for (let index = 0; index <= ordered.length - ticketCount; index++) {
      const block = ordered.slice(index, index + ticketCount);
      if (block.some((seat, position) => position > 0 && seat.number !== block[position - 1].number + 1)) continue;
      if ([...required].some(label => !block.some(seat => seat.label === label))) continue;
      const selectedCount = selectedSeatLabels(block.map(seat => seat.control)).length;
      if (selectedCount !== required.size) continue;
      const blockCenter = (block[0].number + block[block.length - 1].number) / 2;
      const rowCode = [...row].reduce(
        (value, character) => value * 26 + character.charCodeAt(0) - 64,
        0,
      );
      const rowDistance = Math.abs(rowCode - rowCenter);
      candidates.push({
        block,
        score: rowDistance * 1000 + Math.abs(blockCenter - seatCenter),
      });
    }
  }
  const blocks = candidates.sort((left, right) => left.score - right.score).map(c=>c.block);
  return preferredBlock(blocks, layout, preference, layout.find(s=>s.control.screenEdge)?.control.screenEdge);
}
