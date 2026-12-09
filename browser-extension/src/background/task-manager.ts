import { parseBookingInstruction } from "../ai/api-client";
import {
  bookMyShowCityMatches,
  bookMyShowCityKey,
  bookMyShowHomeCityKey,
  bookMyShowTitleCityKey,
} from "../shared/cities";
import { findExactMovieLinks } from "../shared/movie-matching";
import {
  bookMyShowRouteDate,
  isBookMyShowFoodAndBeveragesRoute,
  isBookMyShowSeatLayoutRoute,
} from "../shared/bookmyshow-route";
import {
  getBookingZoom,
  focusBookingTab,
  inspectBookingTab,
  isApprovedBookMyShowUrl,
  openBookingTab,
  performBookingAction,
  setBookingZoom,
} from "./browser-manager";
import { readSettings, readTask, writeSettings, writeTask } from "../storage/storage";
import {
  normalizeExplicitPreferences,
  parseShowtimePreference,
} from "../shared/booking-preferences";
import { findShowtimeOptions } from "../shared/showtime-selection";
import {
  findBestAdjacentSeatBlock,
  findSeatCategoryOption,
  parseSeatLabel,
  selectedSeatLabels,
} from "../shared/seat-selection";
import type {
  ActivityEntry,
  BookingRequest,
  BrowserAction,
  DecisionOption,
  PageSnapshot,
  RequirementField,
  TaskState,
  TaskStatus,
} from "../shared/types";

const advancingTabs = new Set<number>();
const criticalFields: RequirementField[] = [
  "movie", "city", "date", "ticketCount", "timeRange", "seatCategory",
];
function questionFor(field: RequirementField, defaults: Awaited<ReturnType<typeof readSettings>>["defaults"]) {
  if (field === "movie") return "Which movie should I look for?";
  if (field === "city") return "Which city should I search in?";
  if (field === "date") return "What date should I book? You can say today, tomorrow, or enter YYYY-MM-DD.";
  if (field === "ticketCount") return "How many tickets do you need?";
  if (field === "timeRange") {
    return "What showtime range should I use (for example 6–9 PM or evening)? I’ll choose the earliest available show within it.";
  }
  return `Which seat category do you want? Your saved default is ${defaults.defaultSeatCategory}; enter that or another category. I’ll choose adjacent available seats.`;
}

function blankRequest(): BookingRequest {
  return {
    movie: null,
    city: null,
    location: null,
    cinema: null,
    date: null,
    timeRange: null,
    ticketCount: null,
    seatCategory: null,
    maxTotal: null,
  };
}

function addActivity(task: TaskState, message: string) {
  const entry: ActivityEntry = { at: new Date().toISOString(), message };
  task.activity.push(entry);
  if (task.activity.length > 150) task.activity.shift();
}

async function save(task: TaskState, status?: TaskStatus, message?: string) {
  if (status) task.status = status;
  if (message) {
    task.currentStep = message;
    addActivity(task, message);
  }
  await writeTask(task);
}

function missingField(request: BookingRequest) {
  return criticalFields.find(field => !request[field]);
}

function formatSummary(request: BookingRequest) {
  const time = request.timeRange ? `${request.timeRange.start}–${request.timeRange.end}` : "Flexible";
  return [
    `Movie: ${request.movie || "Needs details"}`,
    `City: ${request.city || "Needs details"}`,
    `Area: ${request.location || "Flexible"}`,
    `Cinema: ${request.cinema || "Best match"}`,
    `Date: ${request.date || "Needs details"}`,
    `Time: ${time}`,
    `Tickets: ${request.ticketCount ?? "Needs details"}`,
    `Seat category: ${request.seatCategory || "Needs details"}`,
    `Maximum total: ${request.maxTotal === null ? "Not specified" : `₹${request.maxTotal}`}`,
  ].join("\n");
}

function defaultRequest(request: BookingRequest, instruction: string, settings: Awaited<ReturnType<typeof readSettings>>) {
  return normalizeExplicitPreferences(request, instruction, settings.defaults.timeOfDayRanges);
}

function localDate(value: string, timezone: string): string | undefined {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => dateParts.find(entry => entry.type === type)?.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const normalized = value.trim().toLowerCase();
  if (normalized === "today") return today;
  if (normalized === "tomorrow") {
    const result = new Date(`${today}T12:00:00Z`);
    result.setUTCDate(result.getUTCDate() + 1);
    return result.toISOString().slice(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    const result = new Date(`${normalized}T12:00:00Z`);
    if (Number.isNaN(result.getTime()) || result.toISOString().slice(0, 10) !== normalized || normalized < today) {
      return undefined;
    }
    return normalized;
  }
  return undefined;
}

export async function startTask(instruction: string) {
  const prompt = instruction.trim();
  if (!prompt || prompt.length > 2000) throw new Error("Enter a request between 1 and 2000 characters.");
  const existing = await readTask();
  if (existing && !["CANCELLED", "FAILED", "PAYMENT_HANDOFF", "BLOCKED"].includes(existing.status)) {
    throw new Error("A task is already active. Finish or cancel it before starting another.");
  }
  const settings = await readSettings();
  if (!settings.apiKeys[settings.provider]) {
    throw new Error(`Add your ${settings.provider === "gemini" ? "Gemini" : "OpenAI"} API key in Settings before starting automation.`);
  }

  const task: TaskState = {
    id: crypto.randomUUID(),
    instruction: prompt,
    status: "PARSING",
    currentStep: `Extracting the booking request with ${settings.provider === "gemini" ? "Gemini" : "OpenAI"}.`,
    request: blankRequest(),
    createdAt: new Date().toISOString(),
    activity: [],
    decisions: [],
  };
  addActivity(task, task.currentStep);
  await writeTask(task);
  try {
    const result = await parseBookingInstruction(prompt, settings);
    settings.usage.requests++;
    settings.usage.inputTokens += result.inputTokens;
    settings.usage.outputTokens += result.outputTokens;
    await writeSettings(settings);
    task.request = defaultRequest(result.request, prompt, settings);
    if (task.request.date && !localDate(task.request.date, settings.defaults.timezone)) {
      task.request.date = null;
    }
    const missing = missingField(task.request);
    if (missing) {
      task.pendingField = missing;
      task.pendingQuestion = questionFor(missing, settings.defaults);
      await save(task, "WAITING_FOR_REQUIREMENTS", `I need one detail before starting: ${task.pendingQuestion}`);
      return task;
    }
    await save(
      task,
      "WAITING_FOR_APPROVAL",
      `Review this request before I open BookMyShow:\n${formatSummary(task.request)}`,
    );
    return task;
  } catch (error) {
    task.error = error instanceof Error ? error.message : "The request could not be parsed.";
    await save(task, "FAILED", task.error);
    throw error;
  }
}

export async function answerRequirement(answer: string) {
  const task = await readTask();
  if (!task || task.status !== "WAITING_FOR_REQUIREMENTS" || !task.pendingField) {
    throw new Error("There is no missing requirement waiting for an answer.");
  }
  const value = answer.trim();
  if (!value) throw new Error("Enter an answer before continuing.");
  const field = task.pendingField;
  if (field === "movie" || field === "city") task.request[field] = value.slice(0, 120);
  else if (field === "date") {
    const date = localDate(value, (await readSettings()).defaults.timezone);
    if (!date) throw new Error("Enter today, tomorrow, or a valid date that is not in the past.");
    task.request.date = date;
  } else if (field === "ticketCount") {
    const count = Number(value.match(/\d+/)?.[0]);
    if (!Number.isSafeInteger(count) || count < 1 || count > 10) {
      throw new Error("Enter a whole number of tickets from 1 to 10.");
    }
    task.request.ticketCount = count;
  } else if (field === "timeRange") {
    const timeRange = parseShowtimePreference(value, (await readSettings()).defaults.timeOfDayRanges);
    if (!timeRange) {
      throw new Error("Enter a time such as 7 PM, a range such as 6–9 PM, a daypart such as evening, or 'earliest'.");
    }
    task.request.timeRange = timeRange;
  } else {
    if (value.length > 40) throw new Error("Enter a seat category of 40 characters or fewer.");
    task.request.seatCategory = value;
  }
  task.pendingField = undefined;
  task.pendingQuestion = undefined;
  const nextMissing = missingField(task.request);
  if (nextMissing) {
    task.pendingField = nextMissing;
    task.pendingQuestion = questionFor(nextMissing, (await readSettings()).defaults);
    await save(task, "WAITING_FOR_REQUIREMENTS", task.pendingQuestion);
    return task;
  }
  await save(
    task,
    "WAITING_FOR_APPROVAL",
    `Review this request before I open BookMyShow:\n${formatSummary(task.request)}`,
  );
  return task;
}

export async function approveTask() {
  const task = await readTask();
  if (!task || task.status !== "WAITING_FOR_APPROVAL" || missingField(task.request)) {
    throw new Error("Review all required details before approving this task.");
  }
  await save(task, "OPENING_BOOKMYSHOW", "Opening BookMyShow in a new Chrome tab.");
  try {
    task.bookingTabId = await openBookingTab();
    await save(task, "RUNNING", "BookMyShow opened. Inspecting the visible page.");
    await advanceTask(task.bookingTabId);
  } catch (error) {
    task.error = error instanceof Error ? error.message : "Could not open BookMyShow.";
    await save(task, "FAILED", task.error);
    throw error;
  }
  return task;
}

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function exactCityControl(snapshot: PageSnapshot, city: string) {
  const wanted = bookMyShowCityKey(city);
  return snapshot.controls.find(control =>
    control.tag === "li" && bookMyShowCityKey(control.name) === wanted && !control.disabled,
  );
}

async function actAndReinspect(task: TaskState, snapshot: PageSnapshot, action: BrowserAction, message: string) {
  if (task.bookingTabId === undefined) throw new Error("The BookMyShow tab is unavailable.");
  await save(task, "RUNNING", message);
  try {
    await performBookingAction(task.bookingTabId, action);
  } catch (error) {
    const tab = await chrome.tabs.get(task.bookingTabId);
    if (!tab.url || tab.url === snapshot.url) throw error;
  }
  const tabId = task.bookingTabId;
  setTimeout(() => void advanceTask(tabId), 900);
}

async function pauseForUser(task: TaskState, message: string, status: TaskStatus = "WAITING_FOR_USER") {
  task.pendingQuestion = message;
  await save(task, status, message);
}

async function restoreSeatMapZoom(task: TaskState) {
  if (task.bookingTabId === undefined || task.seatMapOriginalZoom === undefined) return;
  await setBookingZoom(task.bookingTabId, task.seatMapOriginalZoom);
  task.seatMapOriginalZoom = undefined;
}

async function adjustSeatMap(task: TaskState, tabId: number) {
  const stage = task.seatMapAdjustmentStage || 0;
  if (stage === 0) {
    task.seatMapAdjustmentStage = 1;
    await save(task, "RUNNING", "Scrolling down the seat map to inspect available seats.");
    await performBookingAction(tabId, { kind: "scroll", direction: "down" });
  } else if (stage === 1) {
    const zoom = await getBookingZoom(tabId);
    task.seatMapOriginalZoom = zoom;
    task.seatMapAdjustmentStage = 2;
    await save(task, "RUNNING", "Zooming in to inspect the seat map.");
    await setBookingZoom(tabId, Math.min(1.5, Math.max(zoom, 1.25)));
  } else if (stage === 2) {
    task.seatMapAdjustmentStage = 3;
    await save(task, "RUNNING", "Zooming out and scrolling back up to inspect the remaining seats.");
    await setBookingZoom(tabId, Math.max(0.75, Math.min(1, (task.seatMapOriginalZoom || 1) - 0.15)));
    await performBookingAction(tabId, { kind: "scroll", direction: "up" });
  } else {
    await restoreSeatMapZoom(task);
    return false;
  }
  setTimeout(() => void advanceTask(tabId), 900);
  return true;
}

function isSeatMap(snapshot: PageSnapshot) {
  return isBookMyShowSeatLayoutRoute(snapshot.url) ||
    /select (your )?seats|seat map|choose (your )?seats/i.test(snapshot.text) ||
    snapshot.controls.filter(control => parseSeatLabel(control.name)).length >= 4;
}

async function advanceTask(tabId: number) {
  if (advancingTabs.has(tabId)) return;
  advancingTabs.add(tabId);
  try {
    const task = await readTask();
    if (!task || task.bookingTabId !== tabId || !["RUNNING", "OPENING_BOOKMYSHOW"].includes(task.status)) return;
    if (!task.request.movie || !task.request.city || !task.request.date || !task.request.ticketCount ||
        !task.request.timeRange || !task.request.seatCategory) {
      throw new Error("The task is missing a required booking detail.");
    }
    const tab = await chrome.tabs.get(tabId);
    if (tab.status !== "complete") return;
    await new Promise(resolve => setTimeout(resolve, 350));
    const snapshot = await inspectBookingTab(tabId);
    if (!isApprovedBookMyShowUrl(snapshot.url)) {
      await pauseForUser(task, "The tab left BookMyShow. Return to the approved site before continuing.", "BLOCKED");
      return;
    }
    if (snapshot.blocked) {
      await pauseForUser(task, "BookMyShow displayed a CAPTCHA, queue, or access restriction. TaskPilot stopped without bypassing it.", "BLOCKED");
      return;
    }
    if (/pay|checkout|billing/i.test(new URL(snapshot.url).pathname)) {
      await pauseForUser(task, "Payment page reached. TaskPilot stopped before payment; review the booking and complete or cancel it yourself.", "PAYMENT_HANDOFF");
      return;
    }
    if (snapshot.sensitiveFields || (/\b(sign in|log in|login)\b/i.test(snapshot.text) && /\b(phone|email|otp)\b/i.test(snapshot.text))) {
      await pauseForUser(task, "Please complete login or OTP manually in the BookMyShow tab, then continue. TaskPilot does not read or enter credentials.", "LOGIN_HANDOFF");
      return;
    }

    const controls = snapshot.controls.filter(control => !control.disabled);
    const path = new URL(snapshot.url).pathname.toLowerCase();
    const pageCityKey = bookMyShowHomeCityKey(snapshot.url) || bookMyShowTitleCityKey(snapshot.title);
    const hasBookingProgress = Boolean(
      task.selectedShowtime ||
      task.manualShowtimePending ||
      task.seatCategorySelected ||
      task.seatTargetLabels?.length ||
      task.selectedSeatLabels?.length,
    );
    const citySelected = bookMyShowCityMatches(
      snapshot.url,
      snapshot.title,
      task.request.city,
      task.cityVerified || hasBookingProgress,
    );

    if (citySelected && !task.cityVerified) {
      task.cityVerified = true;
      await writeTask(task);
    }

    const pageDate = bookMyShowRouteDate(snapshot.url);
    if (pageDate && pageDate !== task.request.date) {
      await pauseForUser(
        task,
        `BookMyShow is showing ${pageDate}, but you requested ${task.request.date}. Select the requested date in BookMyShow, then click Continue.`,
      );
      return;
    }

    if (isBookMyShowFoodAndBeveragesRoute(snapshot.url)) {
      await pauseForUser(
        task,
        "BookMyShow reached the optional food-and-beverages step. Review your selected show and seats there; TaskPilot stops before checkout or payment.",
        "PRICE_HANDOFF",
      );
      return;
    }

    if (!citySelected) {
      const cityInput = controls.find(control =>
        control.tag === "input" && /search for your city/i.test(control.name),
      );
      if (cityInput) {
        const option = exactCityControl(snapshot, task.request.city);
        if (option) {
          await actAndReinspect(task, snapshot, {
            kind: "click",
            id: option.id,
            expectedName: option.name,
          }, `Selecting the exact city ${task.request.city}.`);
          return;
        }
        await actAndReinspect(task, snapshot, {
          kind: "fill",
          id: cityInput.id,
          expectedName: cityInput.name,
          value: task.request.city,
        }, `Searching for the requested city, ${task.request.city}.`);
        return;
      }
      const regionButton = controls.find(control =>
        control.tag === "button" && /select your region/i.test(control.name),
      );
      const currentCityButton = pageCityKey
        ? controls.find(control =>
            control.tag === "button" && bookMyShowCityKey(control.name) === pageCityKey,
          )
        : undefined;
      const selector = regionButton || currentCityButton;
      if (selector) {
        await actAndReinspect(task, snapshot, {
          kind: "click",
          id: selector.id,
          expectedName: selector.name,
        }, "Opening BookMyShow's city selector.");
        return;
      }
      await pauseForUser(task, `Select ${task.request.city} as the BookMyShow city, then click Continue.`);
      return;
    }

    if (isSeatMap(snapshot)) {
      task.manualShowtimePending = undefined;
      const requestedCategory = task.request.seatCategory!;
      const categoryControl = findSeatCategoryOption(snapshot.controls, requestedCategory);
      const categoryVisible = new RegExp(
       `(?:₹|rs\\.?\\s*)?\\s*\\d+\\s*${requestedCategory.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
       "i",
      ).test(snapshot.text);
      if (!task.seatCategorySelected) {
        if (categoryVisible) {
             task.seatCategorySelected = true;
             await writeTask(task);
      }
        if (categoryControl?.selected) {
          task.seatCategorySelected = true;
          await writeTask(task);
        } else if (categoryControl) {
          task.seatCategorySelected = true;
          await actAndReinspect(task, snapshot, {
            kind: "click",
            id: categoryControl.id,
            expectedName: categoryControl.name,
          }, `Selecting the ${requestedCategory} seat category.`);
          return;
        } else if (controls.some(control =>
          parseSeatLabel(control.name) && normalized(control.name).includes(normalized(requestedCategory)),
        )) {
          task.seatCategorySelected = true;
          await writeTask(task);
        } else {
          await pauseForUser(
            task,
            `Select the ${requestedCategory} seat category in BookMyShow, then click Continue.`,
          );
          return;
        }
      }

      const selected = [...new Set([
        ...(task.selectedSeatLabels || []),
        ...selectedSeatLabels(snapshot.controls),
      ])];
      task.selectedSeatLabels = selected;
      if (selected.length >= task.request.ticketCount!) {
        await restoreSeatMapZoom(task);
        task.priceBreakdown = {
          ticketPrice: null,
          convenienceFee: null,
          taxes: null,
          otherFees: null,
          total: null,
          seatLabels: selected.slice(0, task.request.ticketCount!),
        };
        await pauseForUser(
          task,
          `Selected ${task.request.ticketCount} ${requestedCategory} seat${task.request.ticketCount === 1 ? "" : "s"}: ${task.priceBreakdown.seatLabels.join(", ")}. Review the seats in BookMyShow; TaskPilot stops before checkout or payment.`,
          "PRICE_HANDOFF",
        );
        return;
      }

      let targetLabels = task.seatTargetLabels;
      if (!targetLabels?.length) {
        const block = findBestAdjacentSeatBlock(snapshot.controls, task.request.ticketCount!, selected);
        targetLabels = block?.map(seat => seat.label);
        if (targetLabels?.length) task.seatTargetLabels = targetLabels;
      }
      const nextLabel = targetLabels?.find(label => !selected.includes(label));
      const nextSeat = nextLabel
        ? controls.find(control => !control.disabled && parseSeatLabel(control.name)?.label === nextLabel)
        : undefined;
      if (nextSeat && nextLabel) {
        task.selectedSeatLabels = [...selected, nextLabel];
        task.decisions.push({
          label: `Seat ${nextLabel}`,
          reason: `Selected an available ${requestedCategory} seat within the chosen adjacent block.`,
          automatic: true,
          at: new Date().toISOString(),
        });
        await actAndReinspect(task, snapshot, {
          kind: "click",
          id: nextSeat.id,
          expectedName: nextSeat.name,
        }, `Selecting ${requestedCategory} seat ${nextLabel}.`);
        return;
      }

      if (await adjustSeatMap(task, tabId)) return;
      await restoreSeatMapZoom(task);
      await pauseForUser(
        task,
        `TaskPilot could not safely identify ${task.request.ticketCount} adjacent available ${requestedCategory} seats from the seat map. Choose them manually in BookMyShow, then click Continue.`,
      );
      return;
    }

    if (path.includes("/buytickets/")) {
      if (task.selectedShowtime || task.manualShowtimePending) {
        await pauseForUser(
          task,
          task.selectedShowtime
            ? `The ${task.selectedShowtime} show was selected, but the seat map has not appeared yet. Check BookMyShow and click Continue.`
            : "Choose the requested showtime manually in BookMyShow. Click Continue after the seat map appears.",
        );
        return;
      }
      const requestedRange = task.request.timeRange;
      if (!requestedRange) throw new Error("A showtime range is required before selecting a show.");
      const showtimes = findShowtimeOptions(controls, requestedRange).filter(({ control }) =>
        !control.href || isApprovedBookMyShowUrl(control.href),
      );
      const manuallySelected = showtimes.find(option => option.control.selected);
      if (manuallySelected) {
        task.selectedShowtime = manuallySelected.control.name;
        task.manualShowtimePending = true;
        await writeTask(task);
        await pauseForUser(
          task,
          `The ${task.selectedShowtime} show is selected. Wait for the seat map to load, then click Continue.`,
        );
        return;
      }
      const best = showtimes[0];
      if (!best) {
        task.manualShowtimePending = true;
        await pauseForUser(
          task,
          `No showtime within ${requestedRange.start}–${requestedRange.end} was readable. Choose an available show in that range manually, then click Continue.`,
        );
        return;
      }
      const tied = showtimes.filter(option => option.minutes === best.minutes);
      if (tied.length > 1) {
        task.manualShowtimePending = true;
        await pauseForUser(
          task,
          `More than one showtime is available at ${best.control.name}. Choose the cinema/show manually, then click Continue.`,
        );
        return;
      }
      task.selectedShowtime = best.control.name;
      task.decisions.push({
        label: `Showtime ${best.control.name}`,
        reason: `Earliest visible showtime within the requested ${requestedRange.start}–${requestedRange.end} range.`,
        automatic: true,
        at: new Date().toISOString(),
      });
      await actAndReinspect(task, snapshot, {
        kind: "click",
        id: best.control.id,
        expectedName: best.control.name,
      }, `Selecting the earliest available show within ${requestedRange.start}–${requestedRange.end}.`);
      return;
    }

    if (/\/movies\/[^/]+\/[^/]+/.test(path)) {
      const bookTickets = controls.find(control =>
        control.tag === "button" && normalized(control.name) === "book tickets",
      );
      if (bookTickets) {
        await actAndReinspect(task, snapshot, {
          kind: "click",
          id: bookTickets.id,
          expectedName: bookTickets.name,
        }, "Opening showtimes for the requested movie.");
        return;
      }
      if (/seat|select your seats/i.test(snapshot.text)) {
        await pauseForUser(
          task,
          "The seat map needs visual verification. Select the requested seats manually, then click Continue so TaskPilot can inspect the visible summary.",
        );
        return;
      }
    }

    const options = findExactMovieLinks(snapshot, task.request.movie).filter(control =>
      control.href !== undefined && isApprovedBookMyShowUrl(control.href),
    );
    if (options.length > 1) {
      task.decisionOptions = options.map((option, index) => ({
        id: option.href!,
        label: `Movie match ${index + 1}`,
        details: option.name,
      }));
      await save(task, "WAITING_FOR_DECISION", "More than one exact movie result is visible. Choose the correct listing.");
      return;
    }
    if (options.length === 1) {
      const option = options[0];
      await actAndReinspect(task, snapshot, {
        kind: "click",
        id: option.id,
        expectedName: option.name,
      }, `Opening the exact movie listing for ${task.request.movie}.`);
      return;
    }

    const searchButton = controls.find(control =>
      control.tag === "button" && /search for movies, events, plays, sports and activities/i.test(control.name),
    );
    if (searchButton) {
      await actAndReinspect(task, snapshot, {
        kind: "click",
        id: searchButton.id,
        expectedName: searchButton.name,
      }, `Opening search for ${task.request.movie}.`);
      return;
    }
    const movieSearch = controls.find(control =>
      control.tag === "input" && /search.*(movie|film)|movie.*search/i.test(control.name),
    );
    if (movieSearch) {
      await actAndReinspect(task, snapshot, {
        kind: "fill",
        id: movieSearch.id,
        expectedName: movieSearch.name,
        value: task.request.movie,
      }, `Searching for ${task.request.movie}.`);
      return;
    }

    await pauseForUser(
      task,
      `TaskPilot could not identify a safe next action for ${task.request.movie}. Use BookMyShow to find the exact movie, then click Continue.`,
    );
  } catch (error) {
    const task = await readTask();
    if (task) {
      task.error = error instanceof Error ? error.message : "The browser step failed.";
      await save(task, "FAILED", task.error);
    }
  } finally {
    advancingTabs.delete(tabId);
  }
}

export async function continueTask() {
  const task = await readTask();
  if (!task || !["WAITING_FOR_USER", "LOGIN_HANDOFF", "BLOCKED"].includes(task.status) || task.bookingTabId === undefined) {
    throw new Error("There is no connected browser step waiting to continue.");
  }
  task.pendingQuestion = undefined;
  task.error = undefined;
  await save(task, "RUNNING", "Re-inspecting the current BookMyShow page.");
  await focusBookingTab(task.bookingTabId);
  await advanceTask(task.bookingTabId);
  return task;
}

export async function chooseDecisionOption(optionId: string) {
  const task = await readTask();
  if (!task || task.status !== "WAITING_FOR_DECISION" || task.bookingTabId === undefined) {
    throw new Error("There is no decision waiting for a choice.");
  }
  const option = task.decisionOptions?.find(candidate => candidate.id === optionId);
  if (!option) throw new Error("Choose one of the currently displayed options.");
  const snapshot = await inspectBookingTab(task.bookingTabId);
  const control = snapshot.controls.find(candidate => candidate.href === option.id);
  if (!control) throw new Error("The page changed. Inspect the results again before choosing.");
  task.decisions.push({
    label: option.label,
    reason: "Selected by the user from the visible exact movie results.",
    automatic: false,
    at: new Date().toISOString(),
  });
  task.decisionOptions = undefined;
  await save(task, "RUNNING", `Opening your selected movie: ${option.details}.`);
  await actAndReinspect(task, snapshot, {
    kind: "click",
    id: control.id,
    expectedName: control.name,
  }, `Opening ${option.details}.`);
  return task;
}

export async function cancelTask() {
  const task = await readTask();
  if (!task || ["CANCELLED", "PAYMENT_HANDOFF"].includes(task.status)) {
    throw new Error("There is no cancellable task.");
  }
  await restoreSeatMapZoom(task);
  task.pendingQuestion = undefined;
  task.decisionOptions = undefined;
  await save(task, "CANCELLED", "Task cancelled. The BookMyShow tab was left open.");
  return task;
}

export async function focusTaskTab() {
  const task = await readTask();
  if (!task || task.bookingTabId === undefined) throw new Error("No BookMyShow tab is attached to the current task.");
  await focusBookingTab(task.bookingTabId);
}

export async function onBookingTabUpdated(tabId: number, status: string) {
  if (status !== "complete") return;
  const task = await readTask();
  if (!task || task.bookingTabId !== tabId || !["RUNNING", "OPENING_BOOKMYSHOW"].includes(task.status)) return;
  await advanceTask(tabId);
}

export async function onBookingTabRemoved(tabId: number) {
  const task = await readTask();
  if (!task || task.bookingTabId !== tabId || ["CANCELLED", "PAYMENT_HANDOFF"].includes(task.status)) return;
  task.bookingTabId = undefined;
  await save(task, "FAILED", "The BookMyShow tab was closed. Start a new task to continue.");
}

export function bookingSummary(request: BookingRequest) {
  return formatSummary(request);
}
