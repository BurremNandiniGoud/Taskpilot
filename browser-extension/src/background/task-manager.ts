import { parseBookingInstruction } from "../ai/api-client";
import {
  analyzeSeatMapWithGemini,
  chooseAdjacentSeats,
} from "../ai/seat-map-vision";
import {
  requestedCity,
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
import { findExactMovieLinks } from "../shared/movie-matching";
import {
  bookMyShowRouteDate,
  localDate,
  calendarDate,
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
} from "./seat-setup-transition";
import { readSettings, readTask, writeSettings, writeTask } from "../storage/storage";
import {
  movieFormats,
  normalizeExplicitPreferences,
  parseShowtimePreference,
} from "../shared/booking-preferences";
import { controlMinutes, findShowtimeOptions, listingState } from "../shared/showtime-selection";
import {
  findBestAdjacentSeatBlock,
  findSeatCountControl,
  findSeatCountRangeControl,
  findSeatCategoryOption,
  findSeatSetupContinueControl,
  diagnoseSeatSetup,
  getSeatCategoryAvailability,
  getSeatCategoryState,
  isSeatSetupPicker,
  parseSeatLabel,
  requestedSeatCountSatisfied,
  selectedSeatCount,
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
import type { SeatMapScreenshot } from "../shared/agent-contracts";

const advancingTabs = new Set<number>();
const criticalFields: RequirementField[] = [
  "movie", "city", "language", "format", "date", "ticketCount", "timeRange", "seatCategory",
];
function questionFor(field: RequirementField, defaults: Awaited<ReturnType<typeof readSettings>>["defaults"]) {
  if (field === "movie") return "Which movie should I look for?";
  if (field === "city") return "Which city should I search in?";
  if (field === "language") return "Which language would you like to watch the movie in?";
  if (field === "format") return "Which screening format would you like, such as 2D or 3D?";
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
    language: null,
    format: null,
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
    `Language: ${request.language || "Needs details"}`,
    `Format: ${request.format || "Needs details"}`,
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

export async function startTask(instruction: string, screenshotConsent = false) {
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
    adapterId: "bookmyshow",
    screenshotConsent: {
      granted: screenshotConsent,
      recipient: screenshotConsent ? settings.provider : null,
      grantedAt: screenshotConsent ? new Date().toISOString() : null,
    },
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
    if (task.request.date) task.request.date = localDate(task.request.date, settings.defaults.timezone) || null;
    task.request.city = requestedCity(prompt, task.request.city);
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

export async function analyzeCurrentSeatMap(shareWithGemini: boolean) {
  const task = await readTask();
  if (!task || !["WAITING_FOR_SEAT_ANALYSIS", "WAITING_FOR_SEAT_APPROVAL"].includes(task.status) ||
      task.bookingTabId === undefined) {
    throw new Error("There is no BookMyShow seat map ready for visual analysis.");
  }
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

  const tab = await chrome.tabs.get(task.bookingTabId);
  if (!tab.url) throw new Error("The BookMyShow seat-map tab has no URL.");
  task.seatMapProposal = undefined;
  await save(task, "RUNNING", "Capturing the seat map for consented Gemini visual analysis.");

  try {
    const screenshot = await captureBookingScreenshot(task.bookingTabId, tab.url);
    const latest = await readTask();
    if (latest?.id === task.id && latest.status === "CANCELLED") {
      return { task: latest, screenshot };
    }
    const analysis = await analyzeSeatMapWithGemini({
      instruction: task.instruction,
      request: task.request,
      priorSelectedSeats: task.selectedSeatLabels || [],
    }, screenshot, task.screenshotConsent, settings);
    await save(task, "RUNNING", `Gemini image crop measurements: ${analysis.cropGeometryReport}`);
    settings.usage.requests += analysis.requestCount;
    settings.usage.inputTokens += analysis.inputTokens;
    settings.usage.outputTokens += analysis.outputTokens;
    await writeSettings(settings);

    const candidates = chooseAdjacentSeats(analysis.result.seats, task.request);
    if (!candidates || candidates.length !== task.request.ticketCount) {
      await pauseForUser(
        task,
        "Gemini could not identify enough high-confidence adjacent available seats in the requested category. Choose seats manually in BookMyShow.",
      );
      return { task, screenshot };
    }
    const regionIndex = chooseSeatMapRegion(screenshot, candidates);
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
    task.seatMapProposal = {
      url: screenshot.url,
      observationId: screenshot.observationId,
      geometryFingerprint: screenshot.geometryFingerprint,
      imageFingerprint: screenshot.imageFingerprint,
      imageWidth: screenshot.imageWidth,
      imageHeight: screenshot.imageHeight,
      regionIndex,
      seats: candidates,
    };
    await save(
      task,
      "WAITING_FOR_SEAT_APPROVAL",
      `Gemini proposed ${candidates.map(seat => seat.label).join(", ")}. Review the screenshot and approve before any seat click.`,
    );
    return { task, screenshot };
  } catch (error) {
    const latest = await readTask();
    if (latest?.id === task.id && latest.status === "CANCELLED") throw error;
    task.seatMapProposal = undefined;
    await save(
      task,
      "WAITING_FOR_SEAT_ANALYSIS",
      `Visual analysis failed; no seat click was repeated or sent. ${error instanceof Error ? error.message : "Retry the analysis or choose seats manually."}`,
    );
    throw error;
  }
}

async function stopSeatAutomation(task: TaskState, message: string) {
  const latest = await readTask();
  if (!latest || latest.id !== task.id || latest.status === "CANCELLED") return latest || task;
  task.seatMapProposal = undefined;
  task.pendingQuestion = message;
  return save(task, "WAITING_FOR_USER", message);
}

export async function approveSeatMapPlan(observationId: string, imageFingerprint: string) {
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
  if (advancingTabs.has(task.bookingTabId)) {
    throw new Error("The BookMyShow tab is already processing another task step.");
  }
  advancingTabs.add(task.bookingTabId);
  try {
    const firstCapture = await captureBookingScreenshot(task.bookingTabId, proposal.url);
    if (firstCapture.geometryFingerprint !== proposal.geometryFingerprint ||
        firstCapture.imageFingerprint !== proposal.imageFingerprint) {
      task.seatMapProposal = undefined;
      await save(task, "WAITING_FOR_SEAT_ANALYSIS", "The map changed after review. Analyze and review a fresh screenshot before clicking.");
      return task;
    }
    task.status = "RUNNING";
    await save(task, "RUNNING", "Rechecking each proposed seat before one controlled click at a time.");

    const selected = new Set(task.selectedSeatLabels || []);
    for (const plannedSeat of proposal.seats) {
      if (selected.has(plannedSeat.label)) continue;
      const currentTask = await readTask();
      if (!currentTask || currentTask.bookingTabId !== task.bookingTabId) {
        throw new Error("The task was cancelled or the BookMyShow tab changed.");
      }
      if (currentTask.status === "CANCELLED") return currentTask;

      const before = await captureBookingScreenshot(task.bookingTabId, proposal.url);
      if (before.geometryFingerprint !== proposal.geometryFingerprint) {
        await stopSeatAutomation(task, "The canvas geometry changed. No further seat clicks were sent; inspect and analyze the map again.");
        return task;
      }
      const beforeAnalysis = await analyzeSeatMapWithGemini({
        instruction: task.instruction,
        request: task.request,
        priorSelectedSeats: [...selected],
      }, before, task.screenshotConsent, settings);
      const target = beforeAnalysis.result.seats.find(seat => seat.label === plannedSeat.label);
      if (target?.state === "selected") {
        selected.add(target.label);
        task.selectedSeatLabels = [...selected];
        await writeTask(task);
        continue;
      }
      if (!target || target.state !== "available" ||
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
      if (beforeDispatch?.status === "CANCELLED") return beforeDispatch;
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
      const after = await captureBookingScreenshot(task.bookingTabId, proposal.url);
      if (after.geometryFingerprint !== proposal.geometryFingerprint) {
        await stopSeatAutomation(task, `The map changed after the ${plannedSeat.label} gesture. Verify it manually; no click was repeated.`);
        return task;
      }
      const afterAnalysis = await analyzeSeatMapWithGemini({
        instruction: task.instruction,
        request: task.request,
        priorSelectedSeats: [...selected],
      }, after, task.screenshotConsent, settings);
      const selectedAfter = afterAnalysis.result.seats
        .filter(seat => seat.state === "selected")
        .map(seat => seat.label);
      if (!selectedAfter.includes(plannedSeat.label) ||
          selectedAfter.length !== selected.size + 1 ||
          !afterAnalysis.result.seats.some(seat =>
            seat.label === plannedSeat.label && seat.confidence >= 0.9 &&
            seat.category.toLocaleLowerCase().replace(/[^a-z0-9]/g, "") ===
              task.request.seatCategory?.toLocaleLowerCase().replace(/[^a-z0-9]/g, ""),
          )) {
        await stopSeatAutomation(
          task,
          `A fresh screenshot did not unambiguously verify ${plannedSeat.label} and the selected-seat count. Check the map manually; TaskPilot will not retry.`,
        );
        return task;
      }
      const latestAfterVerification = await readTask();
      if (latestAfterVerification?.status === "CANCELLED") return latestAfterVerification;
      selected.clear();
      selectedAfter.forEach(label => selected.add(label));
      task.selectedSeatLabels = [...selected];
      task.pendingSeatClick = undefined;
      await writeTask(task);
    }

    if (selected.size !== task.request.ticketCount) {
      await stopSeatAutomation(task, `TaskPilot verified ${selected.size} of ${task.request.ticketCount} requested seats. Complete or adjust selection manually.`);
      return task;
    }
    task.seatMapProposal = undefined;
    task.priceBreakdown = {
      ticketPrice: null,
      convenienceFee: null,
      taxes: null,
      otherFees: null,
      total: null,
      seatLabels: [...selected],
    };
    await pauseForUser(
      task,
      `Verified ${selected.size} ${task.request.seatCategory} seats: ${[...selected].join(", ")}. Review the booking in BookMyShow; TaskPilot stops before checkout or payment.`,
      "PRICE_HANDOFF",
    );
    return task;
  } finally {
    advancingTabs.delete(task.bookingTabId);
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
      await pauseForUser(
        task,
        `Seat ${task.pendingSeatClick} may already have received a click. Check the BookMyShow map manually; TaskPilot will not retry.`,
      );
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
    const date = task.request.date;
    const wait = task.bookingWait;
    const begin = (phase: string) => {
      task.bookingWait = { phase, until: Date.now() + 12000 };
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
      if (cityInput) {
        const option = exactCityControl(snapshot, city);
        if (option) {
          begin("city");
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
        }, "Searching for " + city + ".");
      }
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
      const confirmedLink = pending.href && isBookMyShowSeatLayoutRoute(snapshot.url) &&
        new URL(pending.href).pathname === new URL(snapshot.url).pathname;
      const times = snapshot.text.split(/\n/).filter(line => controlMinutes(line) !== undefined);
      const dated = times.filter(line => calendarDate(line.split("|")[0], date));
      const summary = dated.length ? dated : times;
      const summaryDate = summary.length === 1 && calendarDate(summary[0].split("|")[0], date);
      const confirmedTime = summary.length === 1 && controlMinutes(summary[0]) === pending.minutes &&
        (!summaryDate || summaryDate === date);
      if (!seatPage || pageDate !== date || !(summary.length ? confirmedTime : confirmedLink)) {
        return await poll("show", "Could not confirm the " + pending.name + " show on " + date + ". Check the booking summary before continuing.");
      }
      task.selectedShowtime = pending.name;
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
      task.manualShowtimePending = undefined;
      const requestedCategory = task.request.seatCategory!;
      const requestedCount = task.request.ticketCount!;
      const setupDiagnostic = diagnoseSeatSetup(snapshot.controls, requestedCategory, snapshot.text);
      const categoryPickerVisible = isSeatCategoryPicker(snapshot, requestedCategory);
      const observedCount = selectedSeatCount(snapshot);
      addActivity(task, seatSetupDiagnosticMessage(
        snapshot,
        requestedCategory,
        requestedCount,
        setupDiagnostic,
        task.seatCategorySelected === true,
        task.seatCategoryAvailabilityVerified === true,
        task.seatCategorySelectionRequired,
      ));

      if (categoryPickerVisible) {
        if (observedCount === requestedCount) {
          task.pendingSeatCount = undefined;
        } else if (task.pendingSeatCount !== undefined) {
          await pauseForUser(
            task,
            `TaskPilot could not verify ${requestedCount} tickets in BookMyShow. Set the quantity manually, then click Continue.`,
          );
          return;
        } else {
          const countControl = findSeatCountControl(snapshot.controls, requestedCount);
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
        if (categoryAvailability === "unavailable") {
          await pauseForUser(
            task,
            `The ${requestedCategory} category is unavailable. Choose another category manually or update the request.`,
          );
          return;
        }
        if (categoryAvailability !== "available") {
          await pauseForUser(
            task,
            `TaskPilot cannot verify that ${requestedCategory} is available in BookMyShow. Check the visible category label, then continue.`,
          );
          return;
        }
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
        if (categoryState === "unavailable") {
          await pauseForUser(
            task,
            `The ${requestedCategory} category is unavailable. Choose another category manually or update the request.`,
          );
          return;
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
        await save(task, "RUNNING", "Opening the seat map for the requested category.");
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
        await pauseForUser(
          task,
          "The canvas seat map is ready. Capture and analyze it before proposing any seat clicks.",
          "WAITING_FOR_SEAT_ANALYSIS",
        );
        return;
      }

      if (!categoryPickerVisible && isSeatMapReadyAfterSetup(snapshot, requestedCategory)) {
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
        await pauseForUser(
          task,
          "The canvas seat map is ready. Capture and analyze it before proposing any seat clicks.",
          "WAITING_FOR_SEAT_ANALYSIS",
        );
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
      if (task.pendingSeatSelection) {
        if (selected.includes(task.pendingSeatSelection)) {
          task.decisions.push({
            label: `Seat ${task.pendingSeatSelection}`,
            reason: `The latest page inspection confirmed the requested ${requestedCategory} seat was selected.`,
            automatic: true,
            at: new Date().toISOString(),
          });
          task.pendingSeatSelection = undefined;
        } else if (selected.length >= requestedCount) {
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
          ticketPrice: null,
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
        const block = findBestAdjacentSeatBlock(snapshot.controls, requestedCount, selected);
        targetLabels = block?.map(seat => seat.label);
        if (targetLabels?.length) task.seatTargetLabels = targetLabels;
      }
      const nextLabel = targetLabels?.find(label => !selected.includes(label));
      const nextSeat = nextLabel
        ? controls.find(control => !control.disabled && parseSeatLabel(control.name)?.label === nextLabel)
        : undefined;
      if (nextSeat && nextLabel) {
        task.pendingSeatSelection = nextLabel;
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
        const venue = control.venue && normalized(control.venue);
        const cinema = task.request.cinema && normalized(task.request.cinema);
        return (!control.href || isApprovedBookMyShowUrl(control.href)) &&
          (!showDate || showDate === date) &&
          (!cinema || venue === cinema || venue === normalized(cinema + " " + city));
      });
      const signature = JSON.stringify([snapshot.documentId, snapshot.url,
        showtimes.map(({ control, minutes }) => [minutes, control.href, control.venue, control.selected])]);
      if (!showtimes.length || wait?.phase !== "listings" || wait.signature !== signature) {
        return await poll("listings", "No verified show within " + requestedRange.start + " to " + requestedRange.end +
          (task.request.cinema ? " at " + task.request.cinema : "") +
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

    if (/\/movies\/[^/]+\/[^/]+/.test(path)) {
      if (wait?.phase === "tickets" || wait?.phase === "format" || wait?.phase === "formatOptions") {
        task.languageVerificationPending = true;
        return await poll(wait.phase, versionError);
      }
      const bookTickets = controls.find(control =>
        control.tag === "button" && normalized(control.name) === "book tickets",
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
  if (task.languageVerificationPending) {
    task.languageVerified = true;
    task.languageVerificationPending = undefined;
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
