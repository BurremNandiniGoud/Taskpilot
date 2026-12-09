export interface TimeRange {
  start: string;
  end: string;
}

export type ApiProvider = "gemini" | "openai";

export interface BookingRequest {
  movie: string | null;
  city: string | null;
  location: string | null;
  cinema: string | null;
  date: string | null;
  timeRange: TimeRange | null;
  ticketCount: number | null;
  seatCategory: string | null;
  maxTotal: number | null;
}

export type RequirementField = "movie" | "city" | "date" | "ticketCount" | "timeRange" | "seatCategory";

export interface BookingDefaults {
  timezone: string;
  preferredTimeRange: TimeRange;
  timeOfDayRanges: Record<"morning" | "afternoon" | "evening" | "night", TimeRange>;
  defaultSeatCategory: string;
  cinemaSelection: "nearest" | "best_match";
  showSelection: "best_match" | "earliest";
  seatPreference: "adjacent";
  allowAlternativeCinema: boolean;
  allowAlternativeShowtime: boolean;
  requireApprovalForMaterialChanges: boolean;
  stopBeforePayment: true;
}

export type TaskStatus =
  | "PARSING"
  | "WAITING_FOR_REQUIREMENTS"
  | "WAITING_FOR_APPROVAL"
  | "OPENING_BOOKMYSHOW"
  | "RUNNING"
  | "WAITING_FOR_USER"
  | "LOGIN_HANDOFF"
  | "WAITING_FOR_DECISION"
  | "PRICE_HANDOFF"
  | "PAYMENT_HANDOFF"
  | "BLOCKED"
  | "FAILED"
  | "CANCELLED";

export interface ActivityEntry {
  at: string;
  message: string;
}

export interface DecisionOption {
  id: string;
  label: string;
  details: string;
}

export interface PriceBreakdown {
  ticketPrice: number | null;
  convenienceFee: number | null;
  taxes: number | null;
  otherFees: number | null;
  total: number | null;
  seatLabels: string[];
}

export interface TaskState {
  id: string;
  instruction: string;
  status: TaskStatus;
  currentStep: string;
  request: BookingRequest;
  createdAt: string;
  activity: ActivityEntry[];
  decisions: Array<{ label: string; reason: string; automatic: boolean; at: string }>;
  cityVerified?: boolean;
  bookingTabId?: number;
  pendingField?: RequirementField;
  pendingQuestion?: string;
  decisionOptions?: DecisionOption[];
  priceBreakdown?: PriceBreakdown;
  selectedShowtime?: string;
  manualShowtimePending?: boolean;
  seatCategorySelected?: boolean;
  seatTargetLabels?: string[];
  selectedSeatLabels?: string[];
  seatMapAdjustmentStage?: number;
  seatMapOriginalZoom?: number;
  error?: string;
}

export interface ExtensionSettings {
  provider: ApiProvider;
  apiKeys: Record<ApiProvider, string>;
  model: string;
  defaults: BookingDefaults;
  usage: {
    requests: number;
    inputTokens: number;
    outputTokens: number;
  };
}

export interface PublicExtensionSettings {
  provider: ApiProvider;
  apiKeysConfigured: Record<ApiProvider, boolean>;
  model: string;
  defaults: BookingDefaults;
  usage: ExtensionSettings["usage"];
}

export interface PageControl {
  id: number;
  tag: string;
  name: string;
  disabled: boolean;
  role?: string;
  selected?: boolean;
  href?: string;
  inputType?: string;
}

export interface PageSnapshot {
  url: string;
  title: string;
  text: string;
  controls: PageControl[];
  blocked: boolean;
  sensitiveFields: number;
}

export type BrowserAction =
  | { kind: "click"; id: number; expectedName: string }
  | { kind: "fill"; id: number; expectedName: string; value: string }
  | { kind: "navigate"; url: string }
  | { kind: "scroll"; direction: "up" | "down" }
  | { kind: "wait"; milliseconds: number };
