import type { PageControl } from "./types.js";

export interface SeatOption {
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
  return normalized(value).split(" ")
    .filter(word => !/^\d+(?:\.\d+)?$/.test(word) && !metadata.has(word))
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
  if (classes.some(value => /(^|[-_])(selected|checked|active|current)([-_]|$)/i.test(value))) {
    return "selected";
  }
  if (classes.some(value => /(^|[-_])(unselected|unchecked|inactive|not-selected|not-checked)([-_]|$)/i.test(value))) {
    return "unselected";
  }
  return "unknown";
}

export function parseSeatLabel(name: string): { row: string; number: number; label: string } | undefined {
  const rowFirst = name.match(/\brow\s+([a-z]{1,3})\s*[,;:-]?\s*seat\s*(\d{1,2})\b/i);
  const seatFirst = name.match(/\bseat\s+([a-z]{1,3})\s*[- ]?\s*(\d{1,2})\b/i);
  const compact = name.trim().match(/^(?:selected\s+)?([a-z]{1,3})\s*[- ]?\s*(\d{1,2})(?:\s*\(?\s*(?:selected|available)\s*\)?)?$/i);
  const match = rowFirst || seatFirst || compact;
  if (!match) return undefined;
  const row = (match[1] || "").toUpperCase();
  const number = Number(match[2]);
  if (!/^[A-Z]{1,3}$/.test(row) || number < 1 || number > 99) return undefined;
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
  if (matches.some(control =>
    control.availability === "available" ||
    /\b(available|vacant)\b/i.test(controlText(control)),
  )) return "available";
  return pageTextCategoryAvailability(pageText, category);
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
      /\bavailable\b/i.test(controlText(control)),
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

const availableLabels = new Set(["available", "vacant"]);
const unavailableLabels = new Set(["unavailable", "sold", "booked", "occupied", "reserved", "blocked"]);

function pageTextCategoryAvailability(pageText: string, category: string): SeatCategoryAvailability {
  const wanted = normalized(category).split(" ").filter(Boolean);
  if (!wanted.length || !pageText) return "unknown";
  const lines = pageText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const isPriceLine = (line: string) =>
    /(?:₹|rs\.?|inr)\s*\d/i.test(line) ||
    /^\d+(?:\.\d+)?$/.test(normalized(line));
  const statusOnLine = (line: string): SeatCategoryAvailability => {
    const words = normalized(line).split(" ").filter(Boolean);
    if (words.some(word => unavailableLabels.has(word)) ||
        words.some((word, index) => word === "not" && words[index + 1] === "available")) {
      return "unavailable";
    }
    return words.some(word => availableLabels.has(word)) ? "available" : "unknown";
  };

  for (let start = 0; start < lines.length; start++) {
    const labelWords = normalized(lines[start]).split(" ").filter(Boolean);
    const matchesCategory = labelWords.some((_, index) =>
      wanted.every((word, offset) => labelWords[index + offset] === word),
    );
    if (!matchesCategory) continue;

    const priceIndex = lines.findIndex((line, index) =>
      index >= start && index <= start + 1 && isPriceLine(line),
    );
    if (priceIndex < 0) continue;

    const inlineStatus = statusOnLine(lines[priceIndex]);
    if (inlineStatus !== "unknown") return inlineStatus;

    for (let index = priceIndex + 1; index < Math.min(lines.length, priceIndex + 5); index++) {
      if (isPriceLine(lines[index])) break;
      const status = statusOnLine(lines[index]);
      if (status !== "unknown") return status;
      if (lines[index + 1] && isPriceLine(lines[index + 1])) break;
    }
  }
  return "unknown";
}

export function seatSetupControlPriority(control: PageControl) {
  const text = controlText(control);
  if (isSelectSeatsLabel(text)) return 100;
  if ((control.role === "row" || control.role === "option" || control.tag === "tr") &&
      /\b(available|unavailable|vacant|sold)\b/i.test(text) &&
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
    /\b(available|unavailable|vacant|sold)\b/i.test(controlText(control)) &&
    /(?:₹|rs\.?|inr)\s*\d/i.test(controlText(control)),
  );
  const quantitySelectorDetected = detectedQuantityOptions.length > 0 || sliderDetected;
  const categoryAvailability = requestedCategory
    ? getSeatCategoryAvailability(controls, requestedCategory, pageText)
    : categories.some(control =>
        control.availability === "available" ||
        /\b(available|vacant)\b/i.test(controlText(control)),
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

export function selectedSeatCount(snapshot: { controls: PageControl[] }) {
  const ticketSummary = snapshot.controls
    .map(control => controlText(control).match(/^\s*(\d{1,2})\s+tickets?\s*$/i))
    .find(Boolean);
  if (ticketSummary) return Number(ticketSummary[1]);

  const valueControl = snapshot.controls.find(control =>
    (control.inputType === "range" || control.role === "slider" ||
      control.inputType === "number" || control.role === "spinbutton") &&
    control.value !== undefined &&
    /^\d{1,2}$/.test(control.value),
  );
  if (valueControl?.value !== undefined) return Number(valueControl.value);

  const selectedNumber = snapshot.controls.find(control =>
    (control.selected || control.selectionState === "selected") &&
    quantityCount(control) !== undefined,
  );
  return selectedNumber ? quantityCount(selectedNumber) : undefined;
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
): SeatOption[] | undefined {
  const seats = controls.flatMap(control => {
    if (!isInteractive(control)) return [];
    const seat = parseSeatLabel(control.name);
    const selected = selectedSeatLabels([control]).length > 0;
    if (!seat || isUnavailable(control) ||
        (!selected && control.availability !== "available")) return [];
    return [{ control, ...seat }];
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
  return candidates.sort((left, right) => left.score - right.score)[0]?.block;
}
