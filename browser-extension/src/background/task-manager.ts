import { parseBookingInstruction } from "../ai/api-client";
import { ModelUnavailable } from "../ai/model-request";
import { prepareBookingRequest } from "../shared/booking-instruction";
import {
  analyzeSeatMapWithGemini,
  chooseAdjacentSeats,
  readVisibleSeatBoxes,
} from "../ai/seat-map-vision";
import { matchingBox } from "../ai/seat-grid";
import {
  bookMyShowCityMatches,
  bookMyShowRouteCityKey,
  bookMyShowCityKey,
  bookMyShowHomeCityKey,
  bookMyShowTitleCityKey,
} from "../shared/cities";
import {
  canvasGeometryFingerprint,
  isScreenshotPointInsideRegion,
  screenshotPointToViewport,
} from "../shared/seat-map-geometry";
import { bookingMovieTitle, findExactMovieLinks, matchesMovieResult, movieRoute, sameMovie } from "../shared/movie-matching";
import {
  bookMyShowRouteDate,
  localDate,
  isBookMyShowFoodAndBeveragesRoute,
  isBookMyShowSeatLayoutRoute,
} from "../shared/bookmyshow-route";
import {
  getBookingZoom,
  captureBookingScreenshot,
  focusBookingTab,
  inspectBookingTab,
  isApprovedBookMyShowUrl,
  openBookingTab,
  performBookingAction,
  setBookingZoom,
} from "./browser-manager";
import { dispatchBookMyShowSeatClick } from "./seat-map-input";
import {
  clickSeatSetupContinueOnce,
  isSeatMapReadyAfterSetup,
  hasSeatButtons,
} from "./seat-setup-transition";
import { readSettings, readTask, writeSettings, writeTask } from "../storage/storage";
import {
  movieFormats,
  explicitTicketCount,
  statedSeatCategory,
  validSeatCategory,
  parseShowtimePreference,
} from "../shared/booking-preferences";
import { confirmedBookingShow, controlMinutes, findShowtimeOptions, listingState, matchesRequestedVenue, matchesSeatVenue, matchingSeatHeader } from "../shared/showtime-selection";
import {
  availableSeatCategories,
  findBestAdjacentSeatBlock,
  findSeatCountControl,
  findSeatCountRangeControl,
  findSeatCategoryOption,
  findSeatSetupContinueControl,
  diagnoseSeatSetup,
  getSeatCategoryAvailability,
  seatCategoryPrice,
  getSeatCategoryState,
  isSeatSetupPicker,
  parseSeatLabel,
  popupSeatCounts,
  requestedSeatCountSatisfied,
  selectedSeatCount,
  ticketSummaryCount,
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
import type { SeatMapProposal, SeatMapScreenshot } from "../shared/agent-contracts";

import { explicitSeatPosition, parseSeatPosition } from "../shared/seat-position";

const advancingTabs = new Set<number>();
const criticalFields: RequirementField[] = [
  "movie", "city", "language", "format", "date", "ticketCount", "seatPosition", "timeRange", "seatCategory",
];
function questionFor(field: RequirementField) {
  if (field === "movie") return "Which movie should I look for?";
  if (field === "city") return "Which city should I search in?";
  if (field === "language") return "Which language would you like to watch the movie in?";
  if (field === "format") return "Which screening format would you like, such as 2D or 3D?";
  if (field === "date") return "What date should I book? You can say today, tomorrow, or enter YYYY-MM-DD.";
  if (field === "ticketCount") return "How many tickets do you need?";
  if (field === "seatPosition") return "Where would you like to sit? Choose a position, a row (Row G), or one exact seat per ticket (G5, G6). Seats must be together.";
  if (field === "timeRange") {
    return "What showtime range should I use (for example 6–9 PM or evening)? I’ll choose the earliest available show within it.";
  }
  return "Which seat category should I use? Choose a ticket price category such as Gold, Silver or Sofa. The screening format is separate.";
}

function blankRequest(): BookingRequest {
  return {
    movie: null,
    city: null,
    location: null,
    cinema: null,
    language: null,
    format: null,
    date: null,
    timeRange: null,
    ticketCount: null,
    seatCategory: null,
    seatPosition: null,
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
    `Language: ${request.language || "Needs details"}`,
    `Format: ${request.format || "Needs details"}`,
    `Date: ${request.date || "Needs details"}`,
    `Time: ${time}`,
    `Tickets: ${request.ticketCount ?? "Needs details"}`,
    `Seat category: ${request.seatCategory || "Needs details"}`,
    `Seat position: ${request.seatPosition || "Needs details"} (adjacent)`,
    `Maximum total: ${request.maxTotal === null ? "Not specified" : `₹${request.maxTotal}`}`,
  ].join("\n");
}

let preparation: { id: string; controller: AbortController } | undefined;

export async function startTask(instruction: string, screenshotConsent = false) {
  const prompt = instruction.trim();
  if (!prompt || prompt.length > 2000) throw new Error("Enter a request between 1 and 2000 characters.");
  const existing = await readTask();
  const settings = await readSettings();
  if (preparation || existing && !["CANCELLED", "FAILED", "PAYMENT_HANDOFF", "BLOCKED"].includes(existing.status)) {
    throw new Error("A task is already active. Finish or cancel it before starting another.");
  }
  const provider = settings.provider === "gemini" ? "Gemini" : "OpenAI";
  const configured = !!settings.apiKeys[settings.provider].trim();
  const share = configured && screenshotConsent;
  const task: TaskState = {
    id: crypto.randomUUID(),
    instruction: prompt,
    adapterId: "bookmyshow",
    screenshotConsent: {
      granted: share,
      recipient: share ? settings.provider : null,
      grantedAt: share ? new Date().toISOString() : null,
    },
    status: "PARSING",
    currentStep: configured ? `Extracting the booking request with ${provider}.` : "Reading your request locally.",
    request: blankRequest(),
    createdAt: new Date().toISOString(),
    activity: [],
    decisions: [],
  };
  addActivity(task, task.currentStep);
  const controller = new AbortController();
  const { signal } = controller;
  preparation = { id: task.id, controller };
  async function stillPreparing() {
    const current = await readTask();
    return !signal.aborted && current?.id === task.id && current.status === "PARSING";
  }
  try {
    await writeTask(task);
    let extracted: BookingRequest | undefined;
    if (configured) {
      try {
        const result = await parseBookingInstruction(prompt, settings, {
          signal,
          onRetry: async (attempt, status) => {
            if (!await stillPreparing()) return controller.abort();
            const reason = status ? `HTTP ${status}` : "connection interrupted";
            await save(task, "PARSING", `${provider} is unavailable (${reason}). Retrying request ${attempt} of 3.`);
          },
        });
        if (!await stillPreparing()) return await readTask() || task;
        extracted = result.request;
        const latest = await readSettings();
        latest.usage.requests++;
        latest.usage.inputTokens += result.inputTokens;
        latest.usage.outputTokens += result.outputTokens;
        await writeSettings(latest);
      } catch (error) {
        if (!(error instanceof ModelUnavailable)) throw error;
        addActivity(task, `${error.message} Reading your instructions locally. Please check the details before approval.`);
      }
    }
    if (!await stillPreparing()) return await readTask() || task;
    task.request = prepareBookingRequest(prompt, settings.defaults, extracted);
    const missing = missingField(task.request);
    if (missing) {
      task.pendingField = missing;
      task.pendingQuestion = questionFor(missing);
      await save(task, "WAITING_FOR_REQUIREMENTS", task.pendingQuestion);
      return task;
    }
    await save(
      task,
      "WAITING_FOR_APPROVAL",
      `Review this request before I open BookMyShow:\n${formatSummary(task.request)}`,
    );
    return task;
  } catch (error) {
    if (!await stillPreparing()) return await readTask() || task;
    task.error = error instanceof Error ? error.message : "The request could not be parsed.";
    await save(task, "FAILED", task.error);
    throw error;
  } finally {
    if (preparation?.id === task.id) preparation = undefined;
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
  if (field === "movie") task.request.movie = bookingMovieTitle(value.slice(0, 120));
  else if (field === "city") task.request.city = value.slice(0, 120);
  else if (field === "language") {
    if (value.length > 80 || !/^[\p{L}\p{M} .'-]+$/u.test(value)) throw new Error("Enter one language, such as Telugu.");
    task.request.language = value;
  } else if (field === "format") {
    const format = value.toUpperCase();
    if (!movieFormats.includes(format)) throw new Error("Choose a screening format.");
    task.request.format = format;
  } else if (field === "date") {
    const date = localDate(value, (await readSettings()).defaults.timezone);
    if (!date) throw new Error("Enter today, tomorrow, or a valid date that is not in the past.");
    task.request.date = date;
  } else if (field === "ticketCount") {
    const count = explicitTicketCount(value) ?? Number(value);
    if (!Number.isSafeInteger(count) || count < 1 || count > 10) {
      throw new Error("Enter a whole number of tickets from 1 to 10.");
    }
    task.request.ticketCount = count;
    task.request.seatPosition = explicitSeatPosition(task.instruction,count);
  } else if (field === "seatPosition") {
    const position = parseSeatPosition(value,task.request.ticketCount || 0);
    if (!position) throw new Error("Choose best available, center, left, right, front, back, a row, or exactly "+task.request.ticketCount+" adjacent seats in one row.");
    task.request.seatPosition = position;
  } else if (field === "timeRange") {
    const timeRange = parseShowtimePreference(value, (await readSettings()).defaults.timeOfDayRanges);
    if (!timeRange) {
      throw new Error("Enter a time such as 7 PM, a range such as 6–9 PM, a daypart such as evening, or 'earliest'.");
    }
    task.request.timeRange = timeRange;
  } else {
    if (!validSeatCategory(value)) throw new Error("Enter a seat category such as Gold, Silver or Sofa. 2D and 3D are screening formats.");
    const selected = task.seatCategoryOptions?.find(option =>
      option.name.toLowerCase() === value.replace(/\s+/g, " ").toLowerCase());
    if (task.seatCategoryOptions && !selected) {
      throw new Error("Choose one of the available categories shown for this theatre.");
    }
    task.request.seatCategory = selected?.name ?? value;
    if (selected) {
      task.decisions.push({
        label: selected.name,
        reason: "You chose this category from the available options for this show.",
        automatic: false,
        at: new Date().toISOString(),
      });
      task.seatCategoryOptions = undefined;
    }
    resetSeatCategoryVerification(task);
  }
  task.pendingField = undefined;
  task.pendingQuestion = undefined;
  const nextMissing = missingField(task.request);
  if (nextMissing) {
    task.pendingField = nextMissing;
    task.pendingQuestion = questionFor(nextMissing);
    await save(task, "WAITING_FOR_REQUIREMENTS", task.pendingQuestion);
    return task;
  }
  if (task.bookingTabId !== undefined) {
    await save(task, "RUNNING", "Checking the corrected booking details in the same tab.");
    await focusBookingTab(task.bookingTabId);
    await advanceTask(task.bookingTabId);
    return await readTask() || task;
  }
  await save(
    task,
    "WAITING_FOR_APPROVAL",
    `Review this request before I open BookMyShow:\n${formatSummary(task.request)}`,
  );
  return task;
}

function resetSeatCategoryVerification(task: TaskState) {
  task.pendingSeatCategory = undefined;
  task.seatCategorySelected = undefined;
  task.seatCategorySelectionRequired = undefined;
  task.seatCategoryAvailabilityVerified = undefined;
  task.seatPrice = undefined;
  task.seatTargetLabels = undefined;
  task.seatMapProposal = undefined;
  task.seatMapViews = undefined;
  seatPreview = undefined;
}

async function askForAvailableCategory(task: TaskState, snapshot: PageSnapshot) {
  const options = availableSeatCategories(snapshot.controls, snapshot.text);
  const category = task.request.seatCategory;
  resetSeatCategoryVerification(task);
  if (!options.length) {
    return pauseForUser(task, "I couldn't confirm any available categories for this show. Check the ticket popup for availability, then continue.");
  }
  task.seatCategoryOptions = options;
  task.pendingField = "seatCategory";
  const count = task.request.ticketCount;
  await pauseForUser(task,
    `${count} ticket${count === 1 ? "" : "s"} confirmed. ${category} isn’t listed as available for this show. Which available category would you like?`,
    "WAITING_FOR_REQUIREMENTS");
}

async function repairSeatCategory(task: TaskState) {
  if (validSeatCategory(task.request.seatCategory)) return false;
  const category = statedSeatCategory(task.instruction);
  task.request.seatCategory = category;
  task.request.ticketCount = explicitTicketCount(task.instruction) ?? task.request.ticketCount;
  resetSeatCategoryVerification(task);
  if (category) {
    addActivity(task, "Recovered the " + category + " seat category from your booking request.");
    return false;
  }
  task.pendingField = "seatCategory";
  task.pendingQuestion = questionFor("seatCategory");
  await save(task, "WAITING_FOR_REQUIREMENTS", task.pendingQuestion);
  return true;
}

function setSeatAuthorization(task: TaskState, autoSelectForTask?: string) {
  if (autoSelectForTask && (autoSelectForTask !== task.id || task.pendingSeatClick ||
      !task.screenshotConsent.granted || task.screenshotConsent.recipient !== "gemini")) {
    throw new Error("Check the current booking and screenshot consent before authorizing seat selection.");
  }
  task.autoSelectSeats = !!autoSelectForTask;
  if (task.autoSelectSeats) addActivity(task, "You approved automatic selection of verified seats for this booking.");
}

export async function approveTask(autoSelectForTask?: string) {
  const task = await readTask();
  if (task?.status === "WAITING_FOR_APPROVAL" && await repairSeatCategory(task)) return task;
  if (task?.status === "WAITING_FOR_APPROVAL" && !task.request.seatPosition) {
    task.pendingField = "seatPosition";
    task.pendingQuestion = questionFor("seatPosition");
    await save(task,"WAITING_FOR_REQUIREMENTS",task.pendingQuestion);
    return task;
  }
  if (!task || task.status !== "WAITING_FOR_APPROVAL" || missingField(task.request)) {
    throw new Error("Review all required details before approving this task.");
  }
  setSeatAuthorization(task, autoSelectForTask);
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

export async function captureSeatMapDiagnostics() {
  const task = await readTask();
  if (!task || task.bookingTabId === undefined) {
    throw new Error("Open a BookMyShow seat map in the active task before capturing diagnostics.");
  }
  const tab = await chrome.tabs.get(task.bookingTabId);
  if (!tab.url) throw new Error("The BookMyShow seat-map tab has no URL.");
  return captureBookingScreenshot(task.bookingTabId, tab.url);
}

function chooseSeatMapRegion(
  screenshot: SeatMapScreenshot,
  seats: Array<{ x: number; y: number }>,
) {
  const matchingRegions = screenshot.canvasGeometry.regions.filter(region =>
    seats.every(seat => isScreenshotPointInsideRegion(
      { x: seat.x * screenshot.imageWidth, y: seat.y * screenshot.imageHeight },
      { width: screenshot.imageWidth, height: screenshot.imageHeight },
      screenshot.canvasGeometry,
      region.index,
    )),
  );
  if (matchingRegions.length !== 1) {
    throw new Error("The proposed seats do not map to exactly one visible canvas region.");
  }
  return matchingRegions[0].index;
}

// The full preview stays in worker memory and is only served to extension UI.
let seatPreview: SeatMapScreenshot | undefined;

export async function currentSeatPreview() {
  const task = await readTask();
  if (task?.status === "WAITING_FOR_SEAT_APPROVAL" && task.seatMapProposal && seatPreview &&
      task.seatMapProposal.observationId === seatPreview.observationId &&
      task.seatMapProposal.imageFingerprint === seatPreview.imageFingerprint) return seatPreview;
}

export function automaticSeatProposal(task: TaskState) {
  const proposal = task.seatMapProposal;
  if (task.status === "WAITING_FOR_SEAT_APPROVAL" && proposal?.verifyBoxes && !proposal.rowsCutOffBelow &&
      proposal.seats.length === task.request.ticketCount && proposal.seats.every(s => s.confidence >= 0.95)) {
    return proposal;
  }
}

async function searchSeatMap(task: TaskState) {
  if (!task.screenshotConsent.granted || task.screenshotConsent.recipient !== "gemini" ||
      (await readSettings()).provider !== "gemini") {
    await pauseForUser(task, "The seat map is ready. Allow Gemini to inspect it to find your preferred seats.",
      "WAITING_FOR_SEAT_ANALYSIS");
    return;
  }
  try {
    const { task: analyzed } = await analyzeTaskSeatMap(task, false);
    const proposal = automaticSeatProposal(analyzed);
    if (analyzed.autoSelectSeats && proposal) {
      // advanceTask already owns the booking tab for this operation.
      await selectSeatMapPlan(proposal.observationId, proposal.imageFingerprint);
    }
  } catch (error) {
    const latest = await readTask();
    if (latest?.id !== task.id || latest.status !== "RUNNING") return;
    await pauseForUser(task, error instanceof Error ? error.message : "Check the visible seat map and retry.",
      "WAITING_FOR_SEAT_ANALYSIS");
  }
}

export async function analyzeCurrentSeatMap(shareWithGemini: boolean, approvedTaskId?: string) {
  const task = await readTask();
  if (approvedTaskId && (task?.id !== approvedTaskId || task.status !== "WAITING_FOR_SEAT_ANALYSIS")) {
    throw new Error("The active booking has changed. Check the current request.");
  }
  if (!task || !["WAITING_FOR_SEAT_ANALYSIS", "WAITING_FOR_SEAT_APPROVAL"].includes(task.status) ||
      task.bookingTabId === undefined) {
    throw new Error("There is no BookMyShow seat map ready for visual analysis.");
  }
  return analyzeTaskSeatMap(task, shareWithGemini);
}

async function analyzeTaskSeatMap(task: TaskState, shareWithGemini: boolean) {
  if (task.bookingTabId === undefined) throw new Error("The booking tab is no longer available.");
  if (task.pendingSeatClick) {
    throw new Error(`Seat ${task.pendingSeatClick} may already have received a click. Check it manually; TaskPilot will not retry.`);
  }
  const settings = await readSettings();
  if (settings.provider !== "gemini") {
    throw new Error("Select Gemini as the configured provider before using visual seat analysis.");
  }
  if (shareWithGemini) {
    task.screenshotConsent = {
      granted: true,
      recipient: "gemini",
      grantedAt: new Date().toISOString(),
    };
  }
  if (!task.screenshotConsent.granted || task.screenshotConsent.recipient !== "gemini") {
    throw new Error("Enable task-specific screenshot sharing with Gemini before analysis.");
  }
  if (!task.request.ticketCount || !task.request.seatCategory) {
    throw new Error("The requested ticket count and seat category are required for seat analysis.");
  }

  const page = await inspectBookingTab(task.bookingTabId);
  const activeTask = await readTask();
  if (activeTask?.id !== task.id || activeTask.status !== task.status || activeTask.bookingTabId !== task.bookingTabId) {
    throw new Error("The booking changed before seat analysis.");
  }
  seatPreview = undefined;
  task.seatMapProposal = undefined;
  task.pendingQuestion = undefined;
  if (!bookingStillMatches(task, page) || page.blocked || page.sensitiveFields ||
      isSeatSetupPicker(page.controls, task.request.seatCategory, page.text)) {
    await pauseForUser(task, "Check the show and ticket count, then return to the seat map. No screenshot was sent.");
    return { task, screenshot: undefined };
  }
  await save(task, "RUNNING", `Sending the visible seat map to Gemini to find ${task.request.ticketCount} adjacent ${task.request.seatCategory} seats. Keep the map still.`);

  try {
    const screenshot = await captureBookingScreenshot(task.bookingTabId, page.url);
    const latest = await readTask();
    if (latest?.id !== task.id || latest.status !== "RUNNING") {
      throw new Error("Seat analysis was cancelled.");
    }
    const analysis = await analyzeSeatMapWithGemini({
      request: task.request,
      priorSelectedSeats: task.selectedSeatLabels || [],
    }, screenshot, task.screenshotConsent, settings);
    const current = await readTask();
    if (current?.id !== task.id || current.status !== "RUNNING") throw new Error("Seat analysis was cancelled.");
    settings.usage.requests += analysis.requestCount;
    settings.usage.inputTokens += analysis.inputTokens;
    settings.usage.outputTokens += analysis.outputTokens;
    await writeSettings(settings);
    task.seatMapViews = (task.seatMapViews || 0) + 1;
    addActivity(task, `Gemini analyzed seat-map screenshot ${task.seatMapViews} for ${task.request.seatCategory}.`);

    if (analysis.boxes.some(box => box.state === "selected")) {
      await pauseForUser(task, "The map already has selected seats. Review or clear them before choosing a new group.");
      return { task, screenshot };
    }
    const selected = analysis.result.seats
      .filter(seat => seat.state === "selected")
      .map(seat => seat.label);
    if (selected.length > task.request.ticketCount) {
      await pauseForUser(task, "The visible map already shows more selected seats than requested. Adjust it manually.");
      return { task, screenshot };
    }
    if (selected.length > 0) {
      task.selectedSeatLabels = selected;
      await pauseForUser(
        task,
        `The map already shows ${selected.length} selected seat${selected.length === 1 ? "" : "s"}. Adjust or clear them manually before asking TaskPilot to select seats.`,
      );
      return { task, screenshot };
    }
    task.selectedSeatLabels = selected;
    const candidates = chooseAdjacentSeats(analysis.result.seats, task.request, 0.9, analysis.result.screenEdge, analysis.boxes);
    if (!candidates || candidates.length !== task.request.ticketCount) {
      await pauseForUser(task,
        `I couldn't verify ${task.request.ticketCount} adjacent ${task.request.seatCategory} seats for “${task.request.seatPosition || "Best available"}” in this view. No seats were clicked.`,
        "WAITING_FOR_SEAT_ANALYSIS");
      return { task, screenshot };
    }
    const regionIndex = chooseSeatMapRegion(screenshot, candidates);
    const { regions, viewport } = screenshot.canvasGeometry;
    const rowsCutOffBelow = analysis.result.rowsCutOffBelow ||
      regions.some(region => region.rect.top + region.rect.height > viewport.height + 1);
    task.seatMapProposal = {
      rowsCutOffBelow,
      verifyBoxes: analysis.boxes.length > 0,
      url: screenshot.url,
      observationId: screenshot.observationId,
      geometryFingerprint: screenshot.geometryFingerprint,
      imageFingerprint: screenshot.imageFingerprint,
      imageWidth: screenshot.imageWidth,
      imageHeight: screenshot.imageHeight,
      regionIndex,
      seats: candidates,
    };
    seatPreview = screenshot;
    await save(
      task,
      "WAITING_FOR_SEAT_APPROVAL",
      `Best visible ${task.request.seatCategory} seats: ${candidates.map(seat => seat.label).join(", ")}.` +
        (rowsCutOffBelow ? " The map extends below this view. Automatic selection is paused." : ""),
    );
    return { task, screenshot };
  } catch (error) {
    const latest = await readTask();
    if (latest?.id !== task.id || latest.status === "CANCELLED") throw error;
    task.seatMapProposal = undefined;
    const reason = error instanceof Error ? error.message.split("; crop geometry:")[0] : "Retry the analysis or choose seats manually.";
    await save(
      task,
      "WAITING_FOR_SEAT_ANALYSIS",
      /activeTab|all_urls|captureVisibleTab/i.test(reason)
        ? "Click the TaskPilot toolbar icon on the BookMyShow tab to grant capture access. Then retry seat analysis."
        : "Could not inspect the seat map. " + reason,
    );
    return {task, screenshot: undefined};
  }
}

async function stopSeatAutomation(task: TaskState, message: string) {
  const latest = await readTask();
  if (!latest || latest.id !== task.id || latest.status === "CANCELLED") return latest || task;
  // Retain the approved coordinates until a pending gesture is reconciled.
  if (!task.pendingSeatClick) task.seatMapProposal = undefined;
  task.pendingQuestion = message;
  return save(task, "WAITING_FOR_USER", message);
}

function priceForPage(task: TaskState, page: PageSnapshot) {
  const price = task.seatPrice;
  if (price && price.url === page.url && price.documentId === page.documentId &&
      price.category === task.request.seatCategory) return price.amount;
}

function checkSeatPrice(task: TaskState, page: PageSnapshot, amount: number | undefined) {
  const { seatCategory, ticketCount, maxTotal } = task.request;
  if (!seatCategory || !ticketCount) return "Check the ticket count and seat category.";
  if (!amount) {
    if (maxTotal) return `I need to verify the ${seatCategory} price against your ₹${maxTotal} limit. Open the ticket count popup and continue.`;
    return;
  }
  const subtotal = Math.round(amount * ticketCount * 100) / 100;
  if (maxTotal && subtotal > maxTotal) {
    return `The tickets cost ₹${subtotal} before fees, above your ₹${maxTotal} limit. Choose a cheaper show or change your request.`;
  }
  if (priceForPage(task, page) !== amount) {
    task.seatPrice = { url: page.url, documentId: page.documentId, category: seatCategory, amount };
    if (maxTotal) addActivity(task, `The ticket subtotal is ₹${subtotal}. Check the final total including fees against your ₹${maxTotal} limit before payment.`);
  }
}

function bookingStillMatches(task: TaskState, page: PageSnapshot) {
  const minutes = controlMinutes(task.selectedShowtime || "");
  const count = ticketSummaryCount(page);
  if (!matchesSeatVenue(page.text, task.request)) return false;
  if (task.request.maxTotal && !priceForPage(task, page)) return false;
  if (task.autoSelectSeats && (!matchingSeatHeader(page, task.request) || count !== task.request.ticketCount)) return false;
  return isBookMyShowSeatLayoutRoute(page.url) && !!task.request.date && minutes !== undefined &&
    confirmedBookingShow(page, task.request.date, {minutes}) &&
    (count === undefined || count === task.request.ticketCount);
}

function inspectApprovedBoxes(proposal: SeatMapProposal, boxes: Awaited<ReturnType<typeof readVisibleSeatBoxes>>) {
  const seen = proposal.seats.map(seat => {
    const box = matchingBox(boxes, seat);
    if (!box || Math.abs(box.x - seat.x) > box.width*0.2 || Math.abs(box.y - seat.y) > box.height*0.2) {
      throw new Error("A highlighted seat moved, sold or disappeared.");
    }
    return {...seat, state: box.state};
  });
  if (boxes.filter(b => b.state === "selected").length !== seen.filter(s => s.state === "selected").length) {
    throw new Error("The map shows an unexpected selected seat.");
  }
  return seen;
}

async function finishSelectedSeats(task: TaskState, labels: string[]) {
  task.seatMapProposal = undefined;
  task.pendingSeatClick = undefined;
  task.selectedSeatLabels = labels;
  task.priceBreakdown = {
    ticketPrice: task.seatPrice?.amount ?? null, convenienceFee: null, taxes: null, otherFees: null, total: null, seatLabels: labels,
  };
  await pauseForUser(task,
    `Verified ${labels.length} ${task.request.seatCategory} seats: ${labels.join(", ")}. Review the booking in BookMyShow. TaskPilot stops before checkout or payment.`,
    "PRICE_HANDOFF");
}

// This operation is read-only, even when an old version discarded the plan.
// A fresh approval is required before dispatching any more gestures.
async function recheckSeatClick(task: TaskState, tabId: number) {
  const pending = task.pendingSeatClick;
  if (!pending) return;
  try {
    const page = await inspectBookingTab(tabId);
    if (!bookingStillMatches(task,page) || page.blocked || page.sensitiveFields ||
        isSeatSetupPicker(page.controls,task.request.seatCategory || "",page.text)) {
      throw new Error("Return to the original seat map with the requested ticket count to check " + pending + ".");
    }
    const first = await captureBookingScreenshot(tabId,page.url);
    await new Promise(resolve => setTimeout(resolve,650));
    const image = await captureBookingScreenshot(tabId,page.url);
    if (first.geometryFingerprint !== image.geometryFingerprint || first.imageFingerprint !== image.imageFingerprint) {
      throw new Error("The seat map is still changing. Wait until it settles and recheck.");
    }
    const boxes = await readVisibleSeatBoxes(image);
    const latest = await readTask();
    if (latest?.id !== task.id || latest.status === "CANCELLED" || latest.pendingSeatClick !== pending) return;
    if (!boxes.length) throw new Error("I could not read the seat colors. Keep the selected row visible and recheck.");
    const plan = task.seatMapProposal;
    const selected = boxes.filter(box => box.state === "selected");
    if (!selected.length && (!task.selectedSeatLabels?.length ||
        (plan?.verifyBoxes && plan.url === image.url && plan.geometryFingerprint === image.geometryFingerprint &&
          inspectApprovedBoxes(plan,boxes).every(seat=>seat.state==="available")))) {
      task.pendingSeatClick = undefined;
      task.seatMapProposal = undefined;
      task.selectedSeatLabels = [];
      await pauseForUser(task, "No selected seats were visible on two checks. Start a fresh search to choose the best available group.", "WAITING_FOR_SEAT_ANALYSIS");
      return;
    }
    if (!plan?.verifyBoxes || plan.url !== image.url || plan.geometryFingerprint !== image.geometryFingerprint) {
      throw new Error("Some seats are selected but the previous group cannot be verified. Review them in BookMyShow. To start over, clear the selection and recheck.");
    }
    const labels = inspectApprovedBoxes(plan,boxes).filter(seat => seat.state === "selected").map(seat=>seat.label);
    if (task.selectedSeatLabels?.some(label=>!labels.includes(label))) {
      throw new Error("A previously confirmed seat is missing. Review the group in BookMyShow.");
    }
    if (labels.length === task.request.ticketCount) return await finishSelectedSeats(task, labels);
    task.selectedSeatLabels = labels;
    task.pendingSeatClick = undefined;
    task.seatMapProposal = {...plan, observationId:image.observationId, imageFingerprint:image.imageFingerprint};
    seatPreview = image;
    await pauseForUser(task, `Confirmed ${labels.join(", ")}. Review the group to select the remaining seats.`, "WAITING_FOR_SEAT_APPROVAL");
  } catch (error) {
    await stopSeatAutomation(task, error instanceof Error ? error.message : "Could not read the current seat map.");
  }
}

export async function approveSeatMapPlan(observationId: string, imageFingerprint: string) {
  const tabId = (await readTask())?.bookingTabId;
  if (tabId === undefined) throw new Error("There is no visual seat proposal waiting for approval.");
  if (advancingTabs.has(tabId)) throw new Error("The BookMyShow tab is already processing another task step.");
  advancingTabs.add(tabId);
  try {
    return await selectSeatMapPlan(observationId, imageFingerprint);
  } finally {
    advancingTabs.delete(tabId);
  }
}

async function selectSeatMapPlan(observationId: string, imageFingerprint: string) {
  const task = await readTask();
  const proposal = task?.seatMapProposal;
  if (!task || task.status !== "WAITING_FOR_SEAT_APPROVAL" ||
      task.bookingTabId === undefined || !proposal) {
    throw new Error("There is no visual seat proposal waiting for approval.");
  }
  if (proposal.observationId !== observationId || proposal.imageFingerprint !== imageFingerprint) {
    throw new Error("The displayed seat proposal is stale. Capture and analyze the current map again.");
  }
  if (task.pendingSeatClick) {
    throw new Error(`Seat ${task.pendingSeatClick} may already have received a click. Check it manually; TaskPilot will not retry.`);
  }
  const settings = await readSettings();
  if (!task.screenshotConsent.granted || task.screenshotConsent.recipient !== "gemini" ||
      settings.provider !== "gemini") {
    throw new Error("The current task does not have Gemini screenshot-sharing consent.");
  }
  try {
    // A failed analysis may be retried later, after a show or quantity change.
    // The map image alone does not include the booking header.
    const page = await inspectBookingTab(task.bookingTabId);
    if (page.url !== proposal.url || !bookingStillMatches(task,page)) {
      await stopSeatAutomation(task, "Check the show, date and ticket count in BookMyShow. The booking could not be reconfirmed. No seat was clicked.");
      return task;
    }
    const firstCapture = await captureBookingScreenshot(task.bookingTabId, proposal.url);
    if (firstCapture.geometryFingerprint !== proposal.geometryFingerprint ||
        firstCapture.imageFingerprint !== proposal.imageFingerprint) {
      task.seatMapProposal = undefined;
      await save(task, "WAITING_FOR_SEAT_ANALYSIS", "The map changed after review. Analyze and review a fresh screenshot before clicking.");
      return task;
    }
    task.status = "RUNNING";
    seatPreview = undefined;
    await save(task, "RUNNING", "Rechecking each proposed seat before one controlled click at a time.");

    const selected = new Set(task.selectedSeatLabels || []);
    const inspectPlan = async (image: SeatMapScreenshot) => {
      if (proposal.verifyBoxes) {
        return inspectApprovedBoxes(proposal, await readVisibleSeatBoxes(image));
      }
      const analysis = await analyzeSeatMapWithGemini({
        request: task.request, priorSelectedSeats: [...selected],
        targetLabels: proposal.seats.map(seat => seat.label),
      }, image, task.screenshotConsent, settings);
      return analysis.result.seats.map(seat => {
        const planned = proposal.seats.find(s => s.row === seat.row && s.number === seat.number);
        return planned ? {...seat, label: planned.label} : seat;
      });
    };
    let expectedImage = firstCapture.imageFingerprint;
    for (const plannedSeat of proposal.seats) {
      if (selected.has(plannedSeat.label)) continue;
      const currentTask = await readTask();
      if (!currentTask || currentTask.bookingTabId !== task.bookingTabId) {
        throw new Error("The task was cancelled or the BookMyShow tab changed.");
      }
      if (currentTask.status === "CANCELLED") return currentTask;

      const before = await captureBookingScreenshot(task.bookingTabId, proposal.url);
      if (before.geometryFingerprint !== proposal.geometryFingerprint ||
          before.imageFingerprint !== expectedImage) {
        await stopSeatAutomation(task, "The canvas geometry changed. No further seat clicks were sent; inspect and analyze the map again.");
        return task;
      }
      const beforeSeats = await inspectPlan(before);
      const target = beforeSeats.find(seat => seat.label === plannedSeat.label);
      if (!target || target.state !== "available" ||
          beforeSeats.some(seat => seat.state === "selected" && !selected.has(seat.label)) ||
          Math.abs(target.x-plannedSeat.x)*before.imageWidth > 8 ||
          Math.abs(target.y-plannedSeat.y)*before.imageHeight > 8 ||
          target.category.toLocaleLowerCase().replace(/[^a-z0-9]/g, "") !==
            task.request.seatCategory?.toLocaleLowerCase().replace(/[^a-z0-9]/g, "") ||
          target.confidence < 0.9) {
        await stopSeatAutomation(task, `Seat ${plannedSeat.label} is no longer confidently available in the requested category. Choose seats manually.`);
        return task;
      }

      const point = screenshotPointToViewport(
        { x: target.x * before.imageWidth, y: target.y * before.imageHeight },
        { width: before.imageWidth, height: before.imageHeight },
        before.canvasGeometry.viewport,
      );
      if (!point || !isScreenshotPointInsideRegion(
        { x: target.x * before.imageWidth, y: target.y * before.imageHeight },
        { width: before.imageWidth, height: before.imageHeight },
        before.canvasGeometry,
        proposal.regionIndex,
      )) {
        await stopSeatAutomation(task, `Seat ${plannedSeat.label} mapped outside the current visible canvas. No click was sent.`);
        return task;
      }

      const immediatelyBefore = await captureBookingScreenshot(task.bookingTabId, proposal.url);
      if (immediatelyBefore.geometryFingerprint !== before.geometryFingerprint ||
          immediatelyBefore.imageFingerprint !== before.imageFingerprint) {
        await stopSeatAutomation(task, "The map rerendered before the click. No click was sent; analyze the current map again.");
        return task;
      }

      const beforeDispatch = await readTask();
      if (beforeDispatch?.id !== task.id || beforeDispatch.status !== "RUNNING" ||
          beforeDispatch.bookingTabId !== task.bookingTabId) return beforeDispatch || task;
      task.pendingSeatClick = plannedSeat.label;
      await writeTask(task);
      try {
        await dispatchBookMyShowSeatClick(task.bookingTabId, {
          expectedUrl: proposal.url,
          x: point.x,
          y: point.y,
          regionIndex: proposal.regionIndex,
          geometryFingerprint: proposal.geometryFingerprint,
        });
      } catch (error) {
        await stopSeatAutomation(
          task,
          `TaskPilot attempted one pointer gesture for ${plannedSeat.label} but cannot confirm its effect. Check the map manually; it will not retry. ${error instanceof Error ? error.message : ""}`,
        );
        return task;
      }

      const afterGesture = await readTask();
      if (afterGesture?.status === "CANCELLED") return afterGesture;
      // The canvas may update after a server round-trip. Poll observations,
      // never the click. A site can select the whole group in one gesture.
      let after: SeatMapScreenshot;
      let afterSeats: Awaited<ReturnType<typeof inspectPlan>>;
      const deadline = Date.now() + 3500;
      do {
        await new Promise(resolve => setTimeout(resolve, proposal.verifyBoxes ? 400 : 900));
        const current = await readTask();
        if (current?.id !== task.id || current.status !== "RUNNING") return current || task;
        after = await captureBookingScreenshot(task.bookingTabId, proposal.url);
        if (after.geometryFingerprint !== proposal.geometryFingerprint) {
          await stopSeatAutomation(task, "The seat map moved. Review your selected seats before continuing.");
          return task;
        }
        afterSeats = await inspectPlan(after);
        if (!proposal.verifyBoxes || afterSeats.some(seat => seat.state === "selected" && !selected.has(seat.label))) break;
      } while (Date.now() < deadline);
      const selectedAfter = afterSeats
        .filter(seat => seat.state === "selected")
        .map(seat => seat.label);
      if (!selectedAfter.includes(plannedSeat.label) ||
          [...selected].some(label => !selectedAfter.includes(label)) ||
          selectedAfter.length > proposal.seats.length ||
          afterSeats.some(seat => seat.state === "selected" &&
            (seat.confidence < 0.9 || !proposal.seats.some(approved =>
              approved.label === seat.label && approved.row === seat.row && approved.number === seat.number &&
              approved.category.toLowerCase().trim() === seat.category.toLowerCase().trim())))) {
        await stopSeatAutomation(
          task,
          `BookMyShow did not confirm ${plannedSeat.label}. Check the map, then recheck selected seats. No click will be repeated during recheck.`,
        );
        return task;
      }
      const latestAfterVerification = await readTask();
      if (latestAfterVerification?.status === "CANCELLED") return latestAfterVerification;
      selected.clear();
      expectedImage = after.imageFingerprint;
      selectedAfter.forEach(label => selected.add(label));
      task.selectedSeatLabels = [...selected];
      task.pendingSeatClick = undefined;
      await writeTask(task);
    }

    if (selected.size !== task.request.ticketCount) {
      await stopSeatAutomation(task, `TaskPilot verified ${selected.size} of ${task.request.ticketCount} requested seats. Complete or adjust selection manually.`);
      return task;
    }
    await finishSelectedSeats(task, [...selected]);
    return task;
  } catch (error) {
    const detail = error instanceof Error ? error.message.split("; crop geometry:")[0] : "The seat map could not be checked.";
    await stopSeatAutomation(task, detail + " Check BookMyShow before continuing. No click was repeated.");
    return task;
  }
}

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function exactCityControl(snapshot: PageSnapshot, city: string) {
  const wanted = bookMyShowCityKey(city);
  return snapshot.controls.find(control =>
    control.role === "option" &&
      !control.cityLabel && control.tag !== "input" &&
      bookMyShowCityKey((control.text || control.name).split(",")[0]) === wanted && !control.disabled,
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

function safeDiagnosticLabel(value: string) {
  return value
    .replace(/\S+@\S+\.\w+/g, "[redacted-email]")
    .replace(/(\+91[\s-]?)?\b\d{10,19}\b/g, "[redacted-number]")
    .replace(/\b(?:otp|one[- ]time(?:\s+(?:password|code))?)\s*[:#-]?\s*\d{4,8}\b/gi, "[redacted-code]")
    .slice(0, 72);
}

function seatSetupDiagnosticMessage(
  snapshot: PageSnapshot,
  requestedCategory: string,
  requestedCount: number,
  diagnostic: ReturnType<typeof diagnoseSeatSetup>,
  categorySelected: boolean,
  categoryAvailabilityVerified: boolean,
  categorySelectionRequired: boolean | undefined,
) {
  const diagnosticControls = diagnostic.controls
    .filter(control => !/password|passcode|\botp\b|cvv|cvc|payment|card number/i.test(`${control.name} ${control.text || ""}`))
    .map(control => ({
      tag: control.tag,
      role: control.role || "",
      name: safeDiagnosticLabel(control.name),
      text: safeDiagnosticLabel(control.text || ""),
      inputType: control.inputType || "",
      value: control.value || "",
      interactive: control.interactive === true,
      disabled: control.disabled,
      selected: control.selected === true || control.selectionState === "selected",
      availability: control.availability || "unknown",
    }));
  const canvasRegions = snapshot.canvasGeometry?.regions.length || 0;
  const categoryReady = categoryAvailabilityVerified &&
    (categorySelected || categorySelectionRequired === false);
  const payload = {
    observationId: snapshot.observationId || "",
    observedAt: snapshot.observedAt || "",
    requestedQuantity: requestedCount,
    currentQuantity: selectedSeatCount(snapshot) ?? null,
    requestedCategory,
    selectSeatsDetected: diagnostic.selectSeatsDetected,
    quantityOptionsDetected: diagnostic.quantityOptionsDetected,
    sliderDetected: diagnostic.sliderDetected,
    popupDetected: diagnostic.detected,
    categoryAvailability: diagnostic.categoryAvailability,
    categorySelection: diagnostic.categorySelection,
    categorySelectedFlag: categorySelected,
    categoryAvailabilityVerified,
    categorySelectionRequired: categorySelectionRequired ?? null,
    visibleInteractiveControlCount: snapshot.controls.filter(control => control.interactive).length,
    canvasRegionCount: canvasRegions,
    canvasHandoffCondition: {
      popupNotDetected: !diagnostic.detected,
      canvasRegionsPresent: canvasRegions > 0,
      categoryNotReady: !categoryReady,
      wouldTrigger: !diagnostic.detected && canvasRegions > 0 && !categoryReady,
    },
    controls: diagnosticControls,
    controlsTruncated: diagnostic.controls.length > diagnosticControls.length,
  };
  let serialized = JSON.stringify(payload);
  while (serialized.length > 1750 && payload.controls.length > 0) {
    payload.controls.pop();
    payload.controlsTruncated = true;
    serialized = JSON.stringify(payload);
  }
  return `Seat setup diagnostic: ${serialized}`;
}

function isSeatMap(snapshot: PageSnapshot, requestedCategory?: string) {
  return isBookMyShowSeatLayoutRoute(snapshot.url) ||
    isSeatSetupPicker(snapshot.controls, requestedCategory, snapshot.text) ||
    /select (your )?seats|seat map|choose (your )?seats/i.test(snapshot.text) ||
    snapshot.controls.filter(control => parseSeatLabel(control.name)).length >= 4;
}

function isSeatCategoryPicker(snapshot: PageSnapshot, requestedCategory: string) {
  return isSeatSetupPicker(snapshot.controls, requestedCategory, snapshot.text);
}

async function advanceTask(tabId: number) {
  if (advancingTabs.has(tabId)) return;
  advancingTabs.add(tabId);
  try {
    const task = await readTask();
    if (!task || task.bookingTabId !== tabId || !["RUNNING", "OPENING_BOOKMYSHOW"].includes(task.status)) return;
    if (task.pendingSeatClick) {
      await recheckSeatClick(task, tabId);
      return;
    }
    if (!task.request.movie || !task.request.city || !task.request.date || !task.request.ticketCount ||
        !task.request.timeRange || !task.request.seatCategory) {
      throw new Error("The task is missing a required booking detail.");
    }
    const tab = await chrome.tabs.get(tabId);
    if (tab.status !== "complete" && !["open", "search"].includes(task.bookingWait?.phase || "")) return;
    await new Promise(resolve => setTimeout(resolve, 350));
    const snapshot = await inspectBookingTab(tabId).catch(error => {
      if (!/changed during inspection|observed a different URL/.test(String(error))) throw error;
      setTimeout(() => void advanceTask(tabId), 500);
      return undefined;
    });
    if (!snapshot) return;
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
    const listing = path.includes("/buytickets/");
    const seatPage = isSeatMap(snapshot, task.request.seatCategory);
    const pageDate = bookMyShowRouteDate(snapshot.url);
    const city = task.request.city;
    const movie = bookingMovieTitle(task.request.movie);
    if (movie !== task.request.movie) {
      addActivity(task, "Corrected the saved movie title to " + movie + ".");
      task.request.movie = movie;
    }
    const date = task.request.date;
    const wait = task.bookingWait;
    const begin = (phase: string, timeout = 12000) => {
      task.bookingWait = { phase, until: Date.now() + timeout };
    };
    const poll = async (phase: string, error: string, signature?: string) => {
      if (wait?.phase !== phase) begin(phase);
      if (Date.now() >= task.bookingWait!.until) {
        task.bookingWait = undefined;
        await pauseForUser(task, error);
        return;
      }
      task.bookingWait!.signature = signature;
      await writeTask(task);
      setTimeout(() => void advanceTask(tabId), 550);
    };
    const cityInput = controls.find(c => c.tag === "input" && /search.*(?:city|location|region)/i.test(c.name));
    const header = controls.find(c => c.cityLabel && c.interactive && c.tag !== "input");
    const pageCityKey = bookMyShowHomeCityKey(snapshot.url) || bookMyShowRouteCityKey(snapshot.url) ||
      bookMyShowTitleCityKey(snapshot.title);
    const headerKey = header && bookMyShowCityKey(header.text || header.name);
    const citySelected = !cityInput && (!headerKey || headerKey === bookMyShowCityKey(city)) &&
      bookMyShowCityMatches(snapshot.url, snapshot.title, city,
        !!headerKey || !!task.cityVerified && (!listing || seatPage));
    const cityError = "Could not verify " + city + " in BookMyShow. Select the requested city and click Continue.";
    const dateError = "Could not verify listings for " + date + ". Check the booking window and select an available date before continuing.";
    const { language, format } = task.request;
    const route = movieRoute(snapshot.url);
    if (route && !sameMovie(route.title, movie) && !snapshot.headings?.some(title => sameMovie(title, movie))) {
      return await pauseForUser(task, "The movie on this page does not match " + movie + ". Open the correct movie and continue.");
    }
    const versionError = "Could not verify " + language + " " + format +
      ". Choose that language and format in BookMyShow, then click Continue once the showtimes appear.";
    if (snapshot.formatPicker && !cityInput && citySelected && !seatPage) {
      if (wait?.phase === "format") return await poll("format", versionError);
      const options = controls.filter(c => c.formatLanguage && language && format &&
        c.formatLanguage.trim().toLowerCase() === language.trim().toLowerCase() &&
        c.text?.trim().toUpperCase() === format);
      if (options.length !== 1) {
        task.languageVerificationPending = true;
        return await poll("formatOptions", versionError);
      }
      const option = options[0];
      begin("format");
      task.languageVerificationPending = undefined;
      return await actAndReinspect(task, snapshot, {
        kind: "click", id: option.id, expectedName: option.name, listingState: listingState(snapshot, option),
      }, "Selecting " + language + " " + format + ".");
    }
    if (snapshot.loading && !seatPage && !cityInput) {
      if (wait?.phase === "cityTile" || wait?.phase === "search") return await poll("city", cityError);
      return await poll(wait?.phase || "loading", listing ? dateError : cityError);
    }
    if ((!listing || seatPage) && pageDate && pageDate !== date) {
      return await pauseForUser(task, dateError);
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
      task.cityVerified = false;
      if (task.pendingShow || seatPage) return await pauseForUser(task, cityError);
      if (wait?.phase === "city") return await poll("city", cityError);
      // Only fall back to search if the original picker is still on screen.
      // After a result click or a navigation, wait for city verification.
      const triedTile = wait?.phase === "cityTile";
      if (triedTile && (!cityInput || snapshot.documentId !== task.refreshDocument)) {
        return await poll("city", cityError);
      }
      if (triedTile && Date.now() < wait.until) return await poll("cityTile", cityError);
      if (cityInput) {
        const option = !triedTile && exactCityControl(snapshot, city);
        if (option) {
          if (wait?.phase === "search") begin("city");
          else begin("cityTile", 2000);
          task.refreshDocument = snapshot.documentId;
          return await actAndReinspect(task, snapshot, {
            kind: "click", id: option.id, expectedName: option.name,
          }, "Selecting " + city + " and checking the resulting location.");
        }
        if (wait?.phase === "search") return await poll("search", cityError);
        begin("search");
        const key = bookMyShowCityKey(city);
        return await actAndReinspect(task, snapshot, {
          kind: "fill", id: cityInput.id, expectedName: cityInput.name,
          value: key !== city.toLowerCase().replace(/[^a-z0-9]/g, "") ? key : city,
        }, triedTile ? "The city picker stayed open. Searching for " + city + "." : "Searching for " + city + ".");
      }
      if (wait?.phase === "search") return await poll("city", cityError);
      const selector = header || controls.find(c => c.interactive &&
        (/select (your )?(region|city|location)/i.test(c.name) ||
         pageCityKey && bookMyShowCityKey(c.text || c.name) === pageCityKey));
      if (wait?.phase === "open") return await poll("open", cityError);
      if (!selector) return await poll("cityControl", cityError);
      begin("open");
      return await actAndReinspect(task, snapshot, {
        kind: "click", id: selector.id, expectedName: selector.name,
      }, "Opening BookMyShow's city selector.");
    }
    if (!task.cityVerified) {
      task.cityVerified = true;
      await writeTask(task);
    }

    if (task.pendingShow) {
      const pending = task.pendingShow;
      if (!seatPage || !confirmedBookingShow(snapshot, date, pending)) {
        return await poll("show", "Could not confirm the " + pending.name + " show on " + date + ". Check the booking summary before continuing.");
      }
      task.selectedShowtime = pending.name;
      addActivity(task, `Confirmed ${pending.name} on ${date} in BookMyShow.`);
      task.pendingShow = undefined;
      task.bookingWait = undefined;
      task.decisions.push({ label: "Showtime " + pending.name, reason: "Earliest matching show confirmed by BookMyShow.", automatic: true, at: new Date().toISOString() });
      await writeTask(task);
    }
    if (listing && !seatPage) {
      if (language && format && !task.languageVerified) {
        const labels = snapshot.text.split(/[\n|,\u2022]+/).map(normalized);
        const visibleVersion = labels.includes(normalized(language + " " + format)) ||
          labels.includes(normalized(language)) && labels.includes(normalized(format));
        if (wait?.phase !== "format" && !visibleVersion) {
          task.languageVerificationPending = true;
          return await pauseForUser(task, versionError);
        }
        task.languageVerified = true;
        task.languageVerificationPending = undefined;
        await writeTask(task);
      }
      const dates = snapshot.controls.filter(c => c.bookingDate && c.interactive);
      const selected = dates.filter(c => c.selected);
      const target = dates.find(c => c.bookingDate === date && !c.disabled);
      if ((pageDate || selected[0]?.bookingDate) !== date || selected.some(c => c.bookingDate !== date)) {
        if (wait?.phase === "date") return await poll("date", dateError);
        if (!target || target.selected) return await poll("calendar", dateError);
        begin("date");
        task.refreshDocument = snapshot.documentId;
        return await actAndReinspect(task, snapshot, {
          kind: "click", id: target.id, expectedName: target.name, listingState: listingState(snapshot, target),
        }, "Selecting " + date + " and checking the refreshed listings.");
      }
    }
    // A route update can precede the replacement of the cinema rows in a SPA.
    if (task.refreshDocument && !seatPage) {
      if (task.refreshDocument === snapshot.documentId) {
        if (listing && pageDate !== date) return await poll("date", dateError);
        if (wait?.phase === "reload") return await poll("reload", listing ? dateError : cityError);
        begin("reload");
        await writeTask(task);
        await chrome.tabs.reload(tabId);
        setTimeout(() => void advanceTask(tabId), 900);
        return;
      }
      task.refreshDocument = undefined;
      task.bookingWait = undefined;
      await writeTask(task);
    }

    if (seatPage) {
      if (!matchesSeatVenue(snapshot.text, task.request)) {
        return await pauseForUser(task, "I could not verify the requested cinema or area in the booking header. Check the venue before continuing.");
      }
      const headerTime = matchingSeatHeader(snapshot, task.request);
      if (task.autoSelectSeats && (!headerTime || (task.selectedShowtime &&
          controlMinutes(task.selectedShowtime) !== controlMinutes(headerTime)))) {
        return await pauseForUser(task, "Check that the movie, language, date and time in the booking header match your request. No seat was clicked.");
      }
      if (!task.selectedShowtime && headerTime) {
        task.selectedShowtime = headerTime;
        addActivity(task, "Verified " + movie + " at " + headerTime + " in the booking header.");
      }
      task.manualShowtimePending = undefined;
      const requestedCategory = task.request.seatCategory!;
      const requestedCount = task.request.ticketCount!;
      const categoryPickerVisible = isSeatCategoryPicker(snapshot, requestedCategory);
      const observedCount = selectedSeatCount(snapshot);
      if (import.meta.env?.MODE === "development") addActivity(task, seatSetupDiagnosticMessage(
        snapshot,
        requestedCategory,
        requestedCount,
        diagnoseSeatSetup(snapshot.controls, requestedCategory, snapshot.text),
        task.seatCategorySelected === true,
        task.seatCategoryAvailabilityVerified === true,
        task.seatCategorySelectionRequired,
      ));

      if (categoryPickerVisible) {
        if (task.bookingWait?.phase === "ticketPopup") task.bookingWait = undefined;
        const countControl = findSeatCountControl(snapshot.controls, requestedCount);
        // A summary behind the dialog can still show the old quantity. For
        // unmarked chips, explicitly set the requested number once and re-read.
        const hasPopupSelection = popupSeatCounts(snapshot.controls).size > 0;
        const needsClick = countControl && !hasPopupSelection &&
          (task.pendingSeatCount === undefined || countControl.selectionState === "unselected");
        if (observedCount === requestedCount && !needsClick) {
          // Keep the click recorded for unmarked chips while the same dialog
          // is open, including while the user chooses a replacement category.
          if (hasPopupSelection) task.pendingSeatCount = undefined;
          if (task.bookingWait?.phase === "quantity") task.bookingWait = undefined;
        } else if (task.pendingSeatCount !== undefined) {
          return await poll("quantity", `Could not verify ${requestedCount} tickets in the popup. Check the highlighted number and continue.`);
        } else {
          if (countControl) {
            task.pendingSeatCount = requestedCount;
            await actAndReinspect(task, snapshot, {
              kind: "click",
              id: countControl.id,
              expectedName: countControl.name,
            }, `Setting the ticket quantity to ${requestedCount}.`);
            return;
          }
          const rangeControl = findSeatCountRangeControl(snapshot.controls);
          if (!rangeControl) {
            await pauseForUser(
              task,
              `TaskPilot could not find a selectable control for ${requestedCount} tickets. Set the quantity manually, then click Continue.`,
            );
            return;
          }
          task.pendingSeatCount = requestedCount;
          await actAndReinspect(task, snapshot, {
            kind: "setRange",
            id: rangeControl.id,
            expectedName: rangeControl.name,
            value: requestedCount,
          }, `Setting the ticket quantity to ${requestedCount}.`);
          return;
        }

        const categoryAvailability = getSeatCategoryAvailability(
          snapshot.controls,
          requestedCategory,
          snapshot.text,
        );
        if (categoryAvailability !== "available") {
          return await askForAvailableCategory(task, snapshot);
        }
        const priceError = checkSeatPrice(task, snapshot, seatCategoryPrice(snapshot.controls, requestedCategory, snapshot.text));
        if (priceError) return await pauseForUser(task, priceError);
        task.seatCategoryAvailabilityVerified = true;

        const categoryState = getSeatCategoryState(
          snapshot.controls,
          requestedCategory,
        );
        task.seatCategorySelected = categoryState === "selected";
        if (task.pendingSeatCategory) {
          if (categoryState !== "selected") {
            await pauseForUser(
              task,
              `TaskPilot could not verify the ${requestedCategory} category after selecting it. Check the category manually, then click Continue.`,
            );
            return;
          }
          task.pendingSeatCategory = undefined;
        }
        const categoryControl = findSeatCategoryOption(snapshot.controls, requestedCategory);
        if (categoryControl && categoryState !== "selected") {
          task.seatCategorySelectionRequired = true;
          task.pendingSeatCategory = requestedCategory;
          await actAndReinspect(task, snapshot, {
            kind: "click",
            id: categoryControl.id,
            expectedName: categoryControl.name,
          }, `Selecting the ${requestedCategory} seat category.`);
          return;
        }
        task.seatCategorySelectionRequired = false;

        if (task.pendingSeatSetupAdvance) {
          await pauseForUser(
            task,
            "TaskPilot clicked Select Seats once but a fresh observation still shows the quantity popup. Check BookMyShow manually; TaskPilot will not click again.",
          );
          return;
        }
        const continueControl = findSeatSetupContinueControl(snapshot.controls);
        if (!continueControl) {
          await pauseForUser(
            task,
            "The requested quantity and category availability were verified, but the Select Seats control could not be verified. Continue manually in BookMyShow.",
          );
          return;
        }
        task.pendingSeatSetupAdvance = true;
        await save(task, "RUNNING", `Confirmed ${requestedCount} tickets. Opening the seat map to find ${requestedCategory} seats.`);
        const transition = await clickSeatSetupContinueOnce(
          snapshot,
          requestedCategory,
          requestedCount,
          {
            click: action => performBookingAction(tabId, action),
            inspect: async () => {
              await new Promise(resolve => setTimeout(resolve, 900));
              return inspectBookingTab(tabId);
            },
            wait: milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
          },
        );
        const latest = await readTask();
        if (latest?.id !== task.id || latest.status !== "RUNNING" || latest.bookingTabId !== tabId) return;
        const confirmedCount = ticketSummaryCount(transition.snapshot);
        if (transition.seatMapReady && confirmedCount !== undefined && confirmedCount !== requestedCount) {
          await pauseForUser(task, `BookMyShow now shows ${confirmedCount} tickets. Check the quantity before selecting seats.`);
          return;
        }
        if (!transition.seatMapReady) {
          await pauseForUser(
            task,
            "TaskPilot clicked Select Seats once but could not verify that the popup closed and the seat map loaded. Check BookMyShow manually; TaskPilot will not click again.",
          );
          return;
        }
        task.pendingSeatCount = undefined;
        task.pendingSeatCategory = undefined;
        task.pendingSeatSetupAdvance = undefined;
        if (hasSeatButtons(transition.snapshot,requestedCategory) && !isSeatMapReadyAfterSetup(transition.snapshot,requestedCategory)) {
          await save(task,"RUNNING","Seat buttons found. Checking your seating preference.");
          setTimeout(()=>void advanceTask(tabId),500);
          return;
        }
        await searchSeatMap(task);
        return;
      }

      const summaryCount = ticketSummaryCount(snapshot);
      const canvasReady = isSeatMapReadyAfterSetup(snapshot, requestedCategory);
      // A resumed booking can already be on the map. The popup is the
      // source of availability, even when several tiers have the same price.
      if (canvasReady && !task.seatCategoryAvailabilityVerified && !task.pendingSeatSetupAdvance &&
          !task.pendingSeatSelection && !task.selectedSeatLabels?.length) {
        const message = "Open the Tickets button above the seat map to check this theatre’s categories, then continue.";
        if (wait?.phase === "ticketPopup") return await poll("ticketPopup", message);
        const edit = controls.filter(control => control.interactive && !control.href &&
          /^(?:[1-9]|10)\s+tickets?$/i.test(control.text || control.name));
        if (edit.length !== 1 || /how many (?:seats|tickets)/i.test(snapshot.text)) {
          return await pauseForUser(task, message);
        }
        begin("ticketPopup", 4500);
        task.pendingSeatCount = undefined;
        return await actAndReinspect(task, snapshot, {
          kind: "click", id: edit[0].id, expectedName: edit[0].name,
        }, "Opening the ticket popup to verify the quantity and available categories.");
      }
      if (summaryCount !== undefined && summaryCount !== requestedCount) {
        await pauseForUser(task, `BookMyShow shows ${summaryCount} tickets. Set the quantity to ${requestedCount} before continuing.`);
        return;
      }
      const priceError = checkSeatPrice(task, snapshot, priceForPage(task, snapshot));
      if (priceError) return await pauseForUser(task, priceError);
      if (canvasReady) {
        const categoryReady = task.seatCategoryAvailabilityVerified === true &&
          (task.seatCategorySelected === true || task.seatCategorySelectionRequired === false);
        if (!categoryReady) {
          await pauseForUser(
            task,
            task.seatCategorySelectionRequired
              ? `TaskPilot could not verify the ${requestedCategory} category selection on the seat map. Select it manually, then continue.`
              : `TaskPilot cannot verify that ${requestedCategory} is available for this seat map. Check the category manually, then continue.`,
          );
          return;
        }

        task.pendingSeatCount = undefined;
        task.pendingSeatCategory = undefined;
        task.pendingSeatSetupAdvance = undefined;
        await searchSeatMap(task);
        return;
      }

      if (task.pendingSeatSetupAdvance && !categoryPickerVisible) {
        await pauseForUser(
          task,
          "TaskPilot clicked Select Seats once but could not verify that the seat map loaded. Check BookMyShow manually; TaskPilot will not click again.",
        );
        return;
      }

      if (task.pendingSeatCount !== undefined && observedCount !== requestedCount) {
        await pauseForUser(
          task,
          `TaskPilot could not verify ${requestedCount} tickets in BookMyShow. Set the quantity manually, then click Continue.`,
        );
        return;
      }
      task.pendingSeatCount = undefined;

      const categoryState = getSeatCategoryState(
        snapshot.controls,
        requestedCategory,
      );
      task.seatCategorySelected = categoryState === "selected";
      if (task.pendingSeatCategory && categoryState !== "selected") {
        await pauseForUser(
          task,
          `TaskPilot could not verify the ${requestedCategory} category after selecting it. Check the category manually, then click Continue.`,
        );
        return;
      }
      if (categoryState !== "selected") {
        await pauseForUser(
          task,
          categoryState === "unavailable"
            ? `The ${requestedCategory} category is unavailable. Choose another category manually or update the request.`
            : `TaskPilot cannot verify that ${requestedCategory} is the active seat category. Check the category manually, then click Continue.`,
        );
        return;
      }
      task.pendingSeatCategory = undefined;
      task.pendingSeatSetupAdvance = undefined;

      const selected = selectedSeatLabels(snapshot.controls);
      task.selectedSeatLabels = selected;
      if (!task.seatTargetLabels?.length && selected.length && !findBestAdjacentSeatBlock(
        snapshot.controls, requestedCount, selected, task.request.seatPosition,
      )) {
        await pauseForUser(task,"The existing selection does not match your seating request. Check or clear the selected seats in BookMyShow, then continue.");
        return;
      }
      if (task.seatTargetLabels && selected.some(label=>!task.seatTargetLabels!.includes(label))) {
        await pauseForUser(task,"The selected seats differ from the planned block. Review them manually before continuing.");
        return;
      }
      if (task.pendingSeatSelection) {
        if (selected.includes(task.pendingSeatSelection)) {
          task.decisions.push({
            label: `Seat ${task.pendingSeatSelection}`,
            reason: `The latest page inspection confirmed the requested ${requestedCategory} seat was selected.`,
            automatic: true,
            at: new Date().toISOString(),
          });
          task.pendingSeatSelection = undefined;
        } else {
          await pauseForUser(
            task,
            `TaskPilot did not verify that seat ${task.pendingSeatSelection} was selected. Choose seats manually in BookMyShow, then click Continue.`,
          );
          return;
        }
      }
      if (requestedSeatCountSatisfied(selected, requestedCount)) {
        await restoreSeatMapZoom(task);
        task.priceBreakdown = {
          ticketPrice: priceForPage(task, snapshot) ?? null,
          convenienceFee: null,
          taxes: null,
          otherFees: null,
          total: null,
          seatLabels: selected,
        };
        await pauseForUser(
          task,
          `Selected ${requestedCount} ${requestedCategory} seat${requestedCount === 1 ? "" : "s"}: ${task.priceBreakdown.seatLabels.join(", ")}. Review the seats in BookMyShow; TaskPilot stops before checkout or payment.`,
          "PRICE_HANDOFF",
        );
        return;
      }
      if (selected.length > requestedCount) {
        await pauseForUser(
          task,
          `BookMyShow currently shows ${selected.length} selected seats, but you requested ${requestedCount}. Adjust the seats manually, then click Continue.`,
        );
        return;
      }

      let targetLabels = task.seatTargetLabels;
      if (!targetLabels?.length) {
        const block = findBestAdjacentSeatBlock(snapshot.controls, requestedCount, selected, task.request.seatPosition);
        targetLabels = block?.map(seat => seat.label);
        if (targetLabels?.length) task.seatTargetLabels = targetLabels;
      }
      const nextLabel = targetLabels?.find(label => !selected.includes(label));
      const verified = targetLabels && findBestAdjacentSeatBlock(
        snapshot.controls,requestedCount,selected,targetLabels.join(", "),
      );
      const nextSeat = verified?.find(seat=>seat.label===nextLabel)?.control;
      if (targetLabels && !nextSeat) {
        await pauseForUser(task,"The planned seats changed or are no longer available. Check the map before continuing.");
        return;
      }
      if (nextSeat && nextLabel) {
        task.pendingSeatSelection = nextLabel;
        await actAndReinspect(task, snapshot, {
          kind: "click",
          id: nextSeat.id,
          expectedName: nextSeat.name,
        }, `Selecting ${requestedCategory} seat ${nextLabel}.`);
        return;
      }

      const hasSeatLabels = snapshot.controls.some(control => parseSeatLabel(control.name));
      if (!hasSeatLabels && await adjustSeatMap(task, tabId)) return;
      await restoreSeatMapZoom(task);
      await pauseForUser(
        task,
        `Could not verify ${requestedCount} adjacent ${requestedCategory} seats for “${task.request.seatPosition || "Best available"}”. Choose seats manually in BookMyShow, then click Continue.`,
      );
      return;
    }

    if (listing) {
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
      const showtimes = findShowtimeOptions(controls, requestedRange).filter(({ control }) => {
        const showDate = control.href && bookMyShowRouteDate(control.href);
        return (!control.href || isApprovedBookMyShowUrl(control.href)) &&
          (!showDate || showDate === date) &&
          matchesRequestedVenue(control.venue, task.request);
      });
      const signature = JSON.stringify([snapshot.documentId, snapshot.url,
        showtimes.map(({ control, minutes }) => [minutes, control.href, control.venue, control.selected])]);
      if (!showtimes.length || wait?.phase !== "listings" || wait.signature !== signature) {
        return await poll("listings", "No verified show within " + requestedRange.start + " to " + requestedRange.end +
          (task.request.cinema ? " at " + task.request.cinema : "") +
          (task.request.location ? " near " + task.request.location : "") +
          " on " + date + ". Select a matching show manually, then click Continue.", signature);
      }
      task.bookingWait = undefined;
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
      const tied = showtimes.filter(option => option.minutes === best.minutes);
      if (tied.length > 1) {
        task.manualShowtimePending = true;
        await pauseForUser(
          task,
          `More than one showtime is available at ${best.control.name}. Choose the cinema/show manually, then click Continue.`,
        );
        return;
      }
      task.pendingShow = { minutes: best.minutes, name: best.control.text || best.control.name, href: best.control.href };
      begin("show");
      await actAndReinspect(task, snapshot, {
        kind: "click",
        id: best.control.id,
        listingState: listingState(snapshot, best.control),
        expectedName: best.control.name,
      }, `Selecting the earliest available show within ${requestedRange.start}–${requestedRange.end}.`);
      return;
    }

    if (route && !route.listing) {
      if (wait?.phase === "tickets" || wait?.phase === "format" || wait?.phase === "formatOptions") {
        task.languageVerificationPending = true;
        return await poll(wait.phase, versionError);
      }
      const bookTickets = controls.find(control =>
        control.movieControl === "tickets" || control.tag === "button" && normalized(control.name) === "book tickets",
      );
      if (bookTickets) {
        begin("tickets");
        await actAndReinspect(task, snapshot, {
          kind: "click",
          id: bookTickets.id,
          expectedName: bookTickets.name,
        }, "Opening showtimes for the requested movie.");
        return;
      }
      return await poll("movieDetails", "Book Tickets is not available for " + movie + ". Check the movie page and continue.");
    }

    const movieError = "Could not find an exact movie result for " + movie + " in " + city + ". Check the title or open the movie and continue.";
    if (wait?.phase === "movieOpening") return await poll("movieOpening", movieError);
    const options = findExactMovieLinks(snapshot, movie, city);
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
      begin("movieOpening");
      await actAndReinspect(task, snapshot, {
        kind: "click",
        id: option.id,
        expectedName: option.name,
        listingState: listingState(snapshot, option),
      }, `Opening the exact movie listing for ${task.request.movie}.`);
      return;
    }

    const movieSearch = controls.find(control => control.movieControl === "input");
    const searching = wait?.phase === "movieSearch" || wait?.phase === "moviePrefix";
    if (searching) {
      const rows = controls.filter(control => matchesMovieResult(control, movie, language));
      if (rows.length === 1) {
        const row = rows[0];
        begin("movieOpening");
        return await actAndReinspect(task, snapshot, {
          kind: "click", id: row.id, expectedName: row.name, listingState: listingState(snapshot, row),
        }, "Opening the matching movie result for " + movie + ".");
      }
      const prefix = movie.split(/\s+/)[0];
      if (wait.phase === "movieSearch" && Date.now() >= wait.until && movieSearch &&
          !rows.length && prefix.length >= 4 && prefix !== movie) {
        begin("moviePrefix");
        return await actAndReinspect(task, snapshot, {
          kind: "fill", id: movieSearch.id, expectedName: movieSearch.name, value: prefix,
        }, "Checking search suggestions for the full title " + movie + ".");
      }
      return await poll(wait.phase, movieError);
    }
    if (movieSearch) {
      begin("movieSearch", 4000);
      return await actAndReinspect(task, snapshot, {
        kind: "fill", id: movieSearch.id, expectedName: movieSearch.name, value: movie,
      }, "Searching for " + movie + ".");
    }
    if (wait?.phase === "movieInput") return await poll("movieInput", movieError);
    const searchButton = controls.find(control => control.movieControl === "open");
    if (!searchButton) return await poll("movieControl", movieError);
    begin("movieInput");
    return await actAndReinspect(task, snapshot, {
      kind: "click", id: searchButton.id, expectedName: searchButton.name,
    }, "Opening search for " + movie + ".");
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

export async function continueTask(autoSelectForTask?: string) {
  const task = await readTask();
  if (!task || !["WAITING_FOR_USER", "LOGIN_HANDOFF", "BLOCKED"].includes(task.status) || task.bookingTabId === undefined) {
    throw new Error("There is no connected browser step waiting to continue.");
  }
  setSeatAuthorization(task, autoSelectForTask);
  if (task.languageVerificationPending) {
    task.languageVerified = true;
    task.languageVerificationPending = undefined;
  }
  if (!task.pendingSeatClick && await repairSeatCategory(task)) return task;
  task.pendingQuestion = undefined;
  task.error = undefined;
  await save(task, "RUNNING", "Re-inspecting the current BookMyShow page.");
  await focusBookingTab(task.bookingTabId);
  await advanceTask(task.bookingTabId);
  return await readTask() || task;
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
  if (preparation?.id === task.id) {
    preparation.controller.abort();
    preparation = undefined;
  }
  await restoreSeatMapZoom(task);
  seatPreview = undefined;
  task.pendingQuestion = undefined;
  task.decisionOptions = undefined;
  await save(task, "CANCELLED", task.bookingTabId === undefined ? "Task cancelled." : "Task cancelled. The BookMyShow tab was left open.");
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
