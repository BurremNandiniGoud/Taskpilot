import { bookingDefaults } from "./booking-defaults.ts";

export type RequirementField = "movie" | "city" | "date" | "tickets" | "maxBudget";
export type TimeRange = { start: string; end: string };

export type Requirements = {
  movie?: string;
  city?: string;
  location?: string;
  cinema?: string;
  date?: string;
  time?: string;
  timeRange?: TimeRange;
  timeRangeExplicit?: boolean;
  tickets?: number;
  seatCategory?: string;
  seatPreference?: string;
  maxBudget?: number;
  budgetRequired: boolean;
  preferences: string[];
};

export type DecisionRecord = {
  step: string;
  selectedOption: string;
  reason: string;
  automatic: boolean;
  timestamp: string;
};

export type TaskMetrics = {
  llmCalls: number;
  llmResponseTimeMs: number;
  browserActions: number;
  userInterruptions: number;
  stepTimesMs: Record<string, number[]>;
};

export type TaskContext = Requirements & {
  timeRangeExplicit: boolean;
  taskId: string;
  originalInstruction: string;
  decisions: DecisionRecord[];
  completedSteps: string[];
  pendingQuestion?: { field?: RequirementField; text: string };
  browserSessionId?: string;
  currentState: string;
  askedRequirementFields: RequirementField[];
  metrics: TaskMetrics;
};

export type RequirementClassification = {
  critical: RequirementField[];
  optional: string[];
  decisionRequired: string[];
};

type ParsedRequirements = Omit<Requirements, "budgetRequired"> & { budgetRequired?: boolean };

const numberWords: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const requirementQuestions: Record<RequirementField, string> = {
  movie: "Which movie do you want to watch?",
  city: "Which city should I search in?",
  date: "What date should I book? You can say today, tomorrow, or give a date.",
  tickets: "How many tickets do you need?",
  maxBudget: "What is your maximum total budget, including fees?",
};

export function questionForRequirement(field: RequirementField) {
  return requirementQuestions[field];
}

function labelledFields(prompt: string) {
  const pattern = /\b(maximum\s+total|seat\s+category|tickets?|movie|film|city|location|cinema|theatre|theater|date|time|budget)\s*:?\s*/gi;
  const matches = [...prompt.matchAll(pattern)];
  if (matches.length < 2 || matches[0].index !== prompt.search(/\S/) ||
      !/^(?:movie|film)$/i.test(matches[0][1])) return undefined;

  const fields: Record<string, string> = {};
  for (let i = 0; i < matches.length; i++) {
    const label = matches[i][1].toLowerCase().replace(/\s+/g, " ");
    const key = label === "film" ? "movie"
      : label === "theatre" || label === "theater" ? "cinema"
        : label === "tickets" || label === "ticket" ? "tickets"
          : label;
    if (fields[key] !== undefined) return undefined;
    const start = matches[i].index! + matches[i][0].length;
    const end = matches[i + 1]?.index ?? prompt.length;
    fields[key] = prompt.slice(start, end).replace(/[\s,;]+$/g, "").trim();
  }
  return fields;
}

function money(value: string) {
  const amount = value.replace(/[^0-9]/g, "");
  return amount ? Number(amount) : undefined;
}

export function extractRequirements(prompt: string): Requirements {
  const labelled = labelledFields(prompt);
  const ticketMatch = prompt.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:(?:Gold|Silver|Premium|Recliner|Balcony)\s+)?(?:tickets?|seats?)\b/i);
  const budgetMatch = prompt.match(/(?:under|budget(?: of)?|below|max(?:imum)?(?: total)?(?: of)?)[^\d]*(₹?\s*\d[\d,]*)/i);
  const categoryMatch = prompt.match(/\b(Gold|Silver|Premium|Recliner|Balcony)\b/i);
  const cityMatch = prompt.match(/\b(Hyderabad|Secunderabad|Mumbai|Delhi|Bengaluru|Bangalore|Chennai|Pune|Kolkata)\b/i)
    || prompt.match(/\bin\s+([A-Z][A-Za-z]+(?:[\s-][A-Z][A-Za-z]+)*)\b/);
  const timeMatch = prompt.match(/\b(?:at\s*)?(\d{1,2}(?::\d{2})?\s*(?:AM|PM)|morning|afternoon|evening|night)\b/i);
  const date = parseDateAnswer(labelled?.date || prompt.match(/\b(today|tomorrow|20\d{2}-\d{2}-\d{2})\b/i)?.[1] || "");
  const movieMatch = prompt.match(/\b(?:tickets?|seats?)\s+(?:for|to see)\s+(.+?)(?=\s+(?:in|at|near|on|under|below|tomorrow|today|evening|night)\b|[,.]|$)/i);
  const cinemaMatch = prompt.match(/\b(?:cinema|theatre|theater)\s+(?:near\s+)?(.+?)(?=\s+(?:date|time|tickets?|seat\s+category|maximum\s+total|budget)\b|,|\.|tomorrow|today|evening|night|$)/i);
  const locationMatch = prompt.match(/\bnear\s+([A-Z][A-Za-z]+(?:[\s-][A-Z][A-Za-z]+)*)/);
  const labelledCinema = labelled?.cinema && !/^(?:flexible|any|no preference)$/i.test(labelled.cinema)
    ? labelled.cinema
    : undefined;
  const labelledCategory = labelled?.["seat category"]?.match(/\b(Gold|Silver|Premium|Recliner|Balcony)\b/i)?.[1];
  const labelledTicketText = labelled?.tickets?.toLowerCase();
  const labelledTicketNumber = labelledTicketText?.match(/\d+/)?.[0];
  const labelledTicketCountValue = labelledTicketNumber
    ? Number(labelledTicketNumber)
    : labelledTicketText ? numberWords[labelledTicketText] : undefined;
  const labelledTicketCount = labelledTicketCountValue && Number.isSafeInteger(labelledTicketCountValue)
    ? labelledTicketCountValue
    : undefined;
  const labelledTime = labelled?.time && !/^(?:flexible|any|no preference)$/i.test(labelled.time)
    ? labelled.time
    : undefined;
  const ticketCount = ticketMatch
    ? /^\d+$/.test(ticketMatch[1])
      ? Number(ticketMatch[1])
      : numberWords[ticketMatch[1].toLowerCase()]
    : labelledTicketCount;
  return {
    movie: labelled?.movie || movieMatch?.[1].trim(),
    city: labelled?.city || cityMatch?.[1],
    location: locationMatch?.[1],
    cinema: labelledCinema || (labelled ? undefined : cinemaMatch?.[1].trim()),
    date,
    time: labelledTime || (labelled ? undefined : timeMatch?.[1]),
    timeRangeExplicit: !!(labelledTime || (!labelled && timeMatch)),
    tickets: ticketCount,
    seatCategory: labelledCategory || categoryMatch?.[1],
    maxBudget: labelled?.["maximum total"] || labelled?.budget
      ? money(labelled["maximum total"] || labelled.budget)
      : budgetMatch ? money(budgetMatch[1]) : undefined,
    budgetRequired: /\b(?:budget|under|below|maximum|max(?:imum)? total|at most|within)\b/i.test(prompt),
    preferences: /\bpreferably\b/i.test(prompt) ? ["Flexible where stated"] : [],
  };
}

function recordDefault(context: TaskContext, step: string, selectedOption: string, reason: string) {
  context.decisions.push({
    step,
    selectedOption,
    reason,
    automatic: true,
    timestamp: new Date().toISOString(),
  });
}

function timeRangeFor(label: string | undefined, exactTime: string | undefined): TimeRange {
  if (label && label in bookingDefaults.timeOfDayRanges) {
    return { ...bookingDefaults.timeOfDayRanges[label as keyof typeof bookingDefaults.timeOfDayRanges] };
  }
  if (exactTime) {
    const match = exactTime.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i);
    if (match) {
      let hour = Number(match[1]) % 12;
      if (match[3].toUpperCase() === "PM") hour += 12;
      const startMinutes = hour * 60 + Number(match[2] || 0);
      const endMinutes = Math.min(startMinutes + 30, 23 * 60 + 59);
      const format = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      return { start: format(startMinutes), end: format(endMinutes) };
    }
  }
  return { ...bookingDefaults.preferredTimeRange };
}

export function createTaskContext(
  taskId: string,
  originalInstruction: string,
  parsed: ParsedRequirements,
): TaskContext {
  const context: TaskContext = {
    ...parsed,
    budgetRequired: parsed.budgetRequired ?? false,
    preferences: parsed.preferences || [],
    taskId,
    originalInstruction,
    timeRange: parsed.timeRange || timeRangeFor(parsed.time, parsed.time),
    seatCategory: parsed.seatCategory || bookingDefaults.defaultSeatCategory,
    seatPreference: bookingDefaults.seatSelection,
    decisions: [],
    completedSteps: [],
    currentState: "REQUIREMENTS_COLLECTION",
    askedRequirementFields: [],
    timeRangeExplicit: parsed.timeRangeExplicit ?? false,
    metrics: {
      llmCalls: 0,
      llmResponseTimeMs: 0,
      browserActions: 0,
      userInterruptions: 0,
      stepTimesMs: {},
    },
  };

  if (!parsed.timeRange) {
    const range = context.timeRange!;
    recordDefault(
      context,
      "time_range",
      `${range.start}-${range.end}`,
      parsed.time
        ? `Used the configured ${parsed.time} time range.`
        : "Used the configured preferred time range because no time was specified.",
    );
  }
  if (!parsed.seatCategory) {
    recordDefault(
      context,
      "seat_category",
      context.seatCategory!,
      `Used the configured default seat category (${context.seatCategory}).`,
    );
  }
  recordDefault(context, "seat_preference", context.seatPreference!, "Prefer adjacent seats when available.");
  return context;
}

export function createTaskContextFromLegacy(task: {
  id: string;
  prompt: string;
  status: string;
  requirements?: Partial<Requirements>;
}): TaskContext {
  const context = createTaskContext(task.id, task.prompt, {
    ...task.requirements,
    budgetRequired: task.requirements?.budgetRequired,
    preferences: task.requirements?.preferences || [],
  });
  context.currentState = task.status;
  if (!(context as Partial<TaskContext>).metrics) {
    context.metrics = {
      llmCalls: 0,
      llmResponseTimeMs: 0,
      browserActions: 0,
      userInterruptions: 0,
      stepTimesMs: {},
    };
  }
  return context;
}

export function requirementsFromContext(context: TaskContext): Requirements {
  return {
    movie: context.movie,
    city: context.city,
    location: context.location,
    cinema: context.cinema,
    date: context.date,
    time: context.time,
    timeRange: context.timeRange,
    timeRangeExplicit: context.timeRangeExplicit,
    tickets: context.tickets,
    seatCategory: context.seatCategory,
    seatPreference: context.seatPreference,
    maxBudget: context.maxBudget,
    budgetRequired: context.budgetRequired,
    preferences: context.preferences,
  };
}

export function classifyRequirements(context: TaskContext): RequirementClassification {
  const critical: RequirementField[] = [];
  if (!context.movie) critical.push("movie");
  if (!context.city) critical.push("city");
  if (!context.date) critical.push("date");
  if (!context.tickets) critical.push("tickets");
  if (context.budgetRequired && !context.maxBudget) critical.push("maxBudget");

  const optional: string[] = [];
  if (!context.cinema) optional.push("cinema");
  if (!context.timeRange) optional.push("timeRange");
  if (!context.seatCategory) optional.push("seatCategory");
  if (!context.seatPreference) optional.push("seatPreference");

  return { critical, optional, decisionRequired: [] };
}

function parseDateAnswer(value: string): string | undefined {
  const text = value.trim().toLowerCase();
  const timezone = bookingDefaults.timezone;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  if (text === "today") return today;
  if (text === "tomorrow") {
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const parsed = new Date(`${text}T12:00:00Z`);
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text ? undefined : text;
  }
  const monthNames: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  const monthDate = text.match(/^([a-z]{3,9})\.?\s*(\d{1,2})(?:,?\s+(20\d{2}))?$/);
  if (monthDate) {
    const month = monthNames[monthDate[1].slice(0, 3)];
    const day = Number(monthDate[2]);
    const year = Number(monthDate[3] || today.slice(0, 4));
    if (month === undefined) return undefined;
    const parsed = new Date(Date.UTC(year, month, day, 12));
    const isoDate = parsed.toISOString().slice(0, 10);
    if (parsed.getUTCMonth() !== month || parsed.getUTCDate() !== day ||
        (!monthDate[3] && isoDate < today)) return undefined;
    return isoDate;
  }
  return undefined;
}

export function applyRequirementAnswer(
  context: TaskContext,
  field: RequirementField,
  answer: string,
): { ok: true } | { ok: false; message: string } {
  const value = answer.trim();
  if (!value) return { ok: false, message: "Please provide a non-empty answer." };

  if (field === "movie") context.movie = value;
  else if (field === "city") context.city = value;
  else if (field === "date") {
    const date = parseDateAnswer(value);
    if (!date) return { ok: false, message: "I couldn't interpret that date." };
    context.date = date;
  } else if (field === "tickets") {
    const match = value.match(/\d+/);
    const word = value.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/i)?.[1].toLowerCase();
    const tickets = match ? Number(match[0]) : word ? numberWords[word] : undefined;
    if (!tickets || !Number.isSafeInteger(tickets)) {
      return { ok: false, message: "Please enter a positive whole-number ticket count." };
    }
    context.tickets = tickets;
  } else if (field === "maxBudget") {
    const amount = Number(value.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(amount) || amount <= 0) {
      return { ok: false, message: "Please enter a positive maximum total budget." };
    }
    context.maxBudget = amount;
  }
  return { ok: true };
}
