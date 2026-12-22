import { z } from "zod";

export interface AgentActivityEntry {
  at: string;
  message: string;
}

export interface AgentDecisionRecord {
  label: string;
  reason: string;
  automatic: boolean;
  at: string;
}

export interface AgentTaskCore {
  id: string;
  instruction: string;
  adapterId: string;
  screenshotConsent: ScreenshotConsent;
  status: string;
  currentStep: string;
  createdAt: string;
  activity: AgentActivityEntry[];
  decisions: AgentDecisionRecord[];
  error?: string;
}

export interface ScreenshotConsent {
  granted: boolean;
  recipient: string | null;
  grantedAt: string | null;
}

export const ScreenshotConsentSchema = z.object({
  granted: z.boolean(),
  recipient: z.string().max(40).nullable(),
  grantedAt: z.string().datetime().nullable(),
}).strict();

export const AgentTaskCoreSchema = z.object({
  id: z.string().min(1).max(100),
  instruction: z.string().min(1).max(2000),
  adapterId: z.string().min(1).max(64),
  screenshotConsent: ScreenshotConsentSchema.default({
    granted: false,
    recipient: null,
    grantedAt: null,
  }),
  status: z.string().min(1).max(64),
  currentStep: z.string().max(1000),
  createdAt: z.string().datetime(),
  activity: z.array(z.object({
    at: z.string().datetime(),
    message: z.string().max(2000),
  }).strict()).max(1000),
  decisions: z.array(z.object({
    label: z.string().max(300),
    reason: z.string().max(1000),
    automatic: z.boolean(),
    at: z.string().datetime(),
  }).strict()).max(1000),
  error: z.string().max(2000).optional(),
}).passthrough();

export interface BrowserControl {
  id: number;
  tag: string;
  name: string;
  text?: string;
  disabled: boolean;
  role?: string;
  selected?: boolean;
  selectionState?: "selected" | "unselected" | "unknown";
  availability?: "available" | "unavailable" | "unknown";
  seatX?: number;
  seatY?: number;
  screenEdge?: "top" | "bottom";
  bookingDate?: string;
  venue?: string;
  formatLanguage?: string;
  movieControl?: "open" | "input" | "result" | "tickets";
  cityLabel?: boolean;
  interactive?: boolean;
  value?: string;
  href?: string;
  inputType?: string;
}

export interface ViewportGeometry {
  width: number;
  height: number;
  devicePixelRatio: number;
  scrollX: number;
  scrollY: number;
}

export interface ElementGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CanvasLayerGeometry {
  index: number;
  intrinsicWidth: number;
  intrinsicHeight: number;
  rect: ElementGeometry;
  zIndex: string;
  pointerEvents: string;
}

export interface CanvasRegionGeometry {
  index: number;
  rect: ElementGeometry;
  layers: CanvasLayerGeometry[];
}

export interface CanvasPageGeometry {
  viewport: ViewportGeometry;
  regions: CanvasRegionGeometry[];
}

export interface SeatMapScreenshot {
  url: string;
  dataUrl: string;
  imageWidth: number;
  imageHeight: number;
  canvasGeometry: CanvasPageGeometry;
  observationId: string;
  observedAt: string;
  geometryFingerprint: string;
  imageFingerprint: string;
  capturedAt: string;
}

export interface VisualSeatCandidate {
  row: string;
  number: number;
  label: string;
  category: string;
  state: "available" | "sold" | "selected" | "blocked" | "unknown";
  x: number;
  y: number;
  confidence: number;
}

export interface SeatMapProposal {
  verifyBoxes?: boolean;
  rowsCutOffBelow?: boolean;
  url: string;
  observationId: string;
  geometryFingerprint: string;
  imageFingerprint: string;
  imageWidth: number;
  imageHeight: number;
  regionIndex: number;
  seats: VisualSeatCandidate[];
}

export interface BrowserObservation {
  documentId?: string;
  formatPicker?: boolean;
  loading?: boolean;
  url: string;
  title: string;
  text: string;
  headings?: string[];
  canvasGeometry?: CanvasPageGeometry;
  controls: BrowserControl[];
  blocked: boolean;
  sensitiveFields: number;
  observationId?: string;
  observedAt?: string;
}

export interface SeatMapPointerAction {
  expectedUrl: string;
  x: number;
  y: number;
  regionIndex: number;
  geometryFingerprint: string;
}

export type BrowserAction =
  | { kind: "click"; id: number; expectedName: string; listingState?: string }
  | { kind: "fill"; id: number; expectedName: string; value: string }
  | { kind: "setRange"; id: number; expectedName: string; value: number }
  | { kind: "navigate"; url: string }
  | { kind: "scroll"; direction: "up" | "down" }
  | { kind: "wait"; milliseconds: number };

const BrowserControlSchema = z.object({
  id: z.number().int().nonnegative(),
  tag: z.string().min(1).max(32),
  name: z.string().max(160),
  text: z.string().max(160).optional(),
  disabled: z.boolean(),
  role: z.string().max(64).optional(),
  selected: z.boolean().optional(),
  selectionState: z.enum(["selected", "unselected", "unknown"]).optional(),
  availability: z.enum(["available", "unavailable", "unknown"]).optional(),
  seatX: z.number().finite().optional(),
  seatY: z.number().finite().optional(),
  screenEdge: z.enum(["top","bottom"]).optional(),
  bookingDate: z.string().max(10).optional(),
  venue: z.string().max(160).optional(),
  formatLanguage: z.string().max(80).optional(),
  movieControl: z.enum(["open", "input", "result", "tickets"]).optional(),
  cityLabel: z.boolean().optional(),
  interactive: z.boolean().optional(),
  value: z.string().max(200).optional(),
  href: z.string().url().max(2048).optional(),
  inputType: z.string().max(32).optional(),
}).strict();

const WebPageUrlSchema = z.string().url().max(2048).refine(value => {
  const url = new URL(value);
  return (url.protocol === "https:" || url.protocol === "http:") &&
    !url.username && !url.password;
});

const GeometrySchema = z.object({
  left: z.number().finite(),
  top: z.number().finite(),
  width: z.number().finite().nonnegative(),
  height: z.number().finite().nonnegative(),
}).strict();

const CanvasGeometrySchema = z.object({
  viewport: z.object({
    width: z.number().finite().positive(),
    height: z.number().finite().positive(),
    devicePixelRatio: z.number().finite().positive(),
    scrollX: z.number().finite(),
    scrollY: z.number().finite(),
  }).strict(),
  regions: z.array(z.object({
    index: z.number().int().nonnegative(),
    rect: GeometrySchema,
    layers: z.array(z.object({
      index: z.number().int().nonnegative(),
      intrinsicWidth: z.number().int().nonnegative(),
      intrinsicHeight: z.number().int().nonnegative(),
      rect: GeometrySchema,
      zIndex: z.string().max(32),
      pointerEvents: z.string().max(32),
    }).strict()).max(32),
  }).strict()).max(64),
}).strict();

export const BrowserObservationSchema = z.object({
  documentId: z.string().optional(),
  formatPicker: z.boolean().optional(),
  loading: z.boolean().optional(),
  url: WebPageUrlSchema,
  title: z.string().max(300),
  text: z.string().max(12000),
  headings: z.array(z.string().max(300)).max(100).optional(),
  canvasGeometry: CanvasGeometrySchema.optional(),
  controls: z.array(BrowserControlSchema).max(1200),
  blocked: z.boolean(),
  sensitiveFields: z.number().int().nonnegative(),
  observationId: z.string().max(100).optional(),
  observedAt: z.string().datetime().optional(),
}).strict();

export const BrowserActionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("click"),
    listingState: z.string().max(12000).optional(),
    id: z.number().int().nonnegative(),
    expectedName: z.string().max(160),
  }).strict(),
  z.object({
    kind: z.literal("fill"),
    id: z.number().int().nonnegative(),
    expectedName: z.string().max(160),
    value: z.string().max(200),
  }).strict(),
  z.object({
    kind: z.literal("setRange"),
    id: z.number().int().nonnegative(),
    expectedName: z.string().max(160),
    value: z.number().int().min(1).max(10),
  }).strict(),
  z.object({ kind: z.literal("navigate"), url: z.string().url().max(2048) }).strict(),
  z.object({ kind: z.literal("scroll"), direction: z.enum(["up", "down"]) }).strict(),
  z.object({ kind: z.literal("wait"), milliseconds: z.number().int().min(0).max(10000) }).strict(),
]);

export const SeatMapPointerActionSchema = z.object({
  expectedUrl: WebPageUrlSchema,
  x: z.number().finite().nonnegative(),
  y: z.number().finite().nonnegative(),
  regionIndex: z.number().int().nonnegative(),
  geometryFingerprint: z.string().min(1).max(50000),
}).strict();

export const AgentDecisionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("ACTION"),
    action: BrowserActionSchema,
    reason: z.string().max(500),
    expectedOutcome: z.string().max(500),
  }).strict(),
  z.object({
    type: z.literal("ASK_USER"),
    question: z.string().min(1).max(1000),
  }).strict(),
  z.object({
    type: z.literal("HANDOFF"),
    reason: z.string().min(1).max(1000),
  }).strict(),
  z.object({
    type: z.literal("STOP"),
    reason: z.string().min(1).max(1000),
  }).strict(),
]);

export type AgentDecision = z.infer<typeof AgentDecisionSchema>;
