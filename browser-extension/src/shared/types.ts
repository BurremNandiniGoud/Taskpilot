import type {
  AgentTaskCore,
  BrowserAction as GenericBrowserAction,
  BrowserControl,
  BrowserObservation,
  CanvasLayerGeometry,
  CanvasPageGeometry,
  CanvasRegionGeometry,
  ElementGeometry,
  SeatMapProposal,
  ViewportGeometry,
} from "./agent-contracts.js";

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
  language: string | null;
  format?: string | null;
  date: string | null;
  timeRange: TimeRange | null;
  ticketCount: number | null;
  seatCategory: string | null;
  seatPosition?: string | null;
  maxTotal: number | null;
}

export type RequirementField = "language" | "format" | "movie" | "city" | "date" | "ticketCount" | "seatPosition" | "timeRange" | "seatCategory";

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
  | "WAITING_FOR_SEAT_ANALYSIS"
  | "WAITING_FOR_SEAT_APPROVAL"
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

export interface TaskState extends AgentTaskCore {
  adapterId: "bookmyshow";
  id: string;
  instruction: string;
  status: TaskStatus;
  currentStep: string;
  request: BookingRequest;
  createdAt: string;
  activity: ActivityEntry[];
  decisions: Array<{ label: string; reason: string; automatic: boolean; at: string }>;
  bookingWait?: { phase: string; until: number; signature?: string };
  pendingShow?: { minutes: number; name: string; href?: string };
  refreshDocument?: string;
  cityVerified?: boolean;
  autoSelectSeats?: boolean;
  languageVerified?: boolean;
  languageVerificationPending?: boolean;
  bookingTabId?: number;
  pendingField?: RequirementField;
  pendingQuestion?: string;
  seatCategoryOptions?: Array<{ name: string; price?: number }>;
  decisionOptions?: DecisionOption[];
  priceBreakdown?: PriceBreakdown;
  selectedShowtime?: string;
  manualShowtimePending?: boolean;
  seatCategorySelected?: boolean;
  seatCategoryAvailabilityVerified?: boolean;
  seatPrice?: { url: string; documentId?: string; category: string; amount: number };
  seatCategorySelectionRequired?: boolean;
  pendingSeatCount?: number;
  pendingSeatCategory?: string;
  pendingSeatSetupAdvance?: boolean;
  pendingSeatSelection?: string;
  seatTargetLabels?: string[];
  selectedSeatLabels?: string[];
  seatMapProposal?: SeatMapProposal;
  seatMapViews?: number;
  pendingSeatClick?: string;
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

export type PageControl = BrowserControl;
export type PageSnapshot = BrowserObservation;
export type BrowserAction = GenericBrowserAction;

export type {
  CanvasLayerGeometry,
  CanvasPageGeometry,
  CanvasRegionGeometry,
  ElementGeometry,
  ViewportGeometry,
};
