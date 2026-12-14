import { isApprovedBookMyShowUrl } from "./content-script-bridge.js";
import type { BrowserObservation, CanvasPageGeometry, SeatMapScreenshot } from "../shared/agent-contracts.js";
import { isBookMyShowSeatLayoutRoute } from "../shared/bookmyshow-route.js";
import {
  canvasGeometryFingerprint,
  sameCanvasGeometry,
  screenshotFingerprint,
} from "../shared/seat-map-geometry.js";
import type { BrowserScreenshotTabState } from "./page-observation.js";

export type ScreenshotTabState = BrowserScreenshotTabState;
export type { SeatMapScreenshot } from "../shared/agent-contracts.js";

export interface SeatMapScreenshotApi {
  getTab(tabId: number): Promise<ScreenshotTabState>;
  getActiveTab(windowId: number): Promise<ScreenshotTabState | undefined>;
  captureVisibleTab(windowId: number): Promise<string>;
  observeTab(tabId: number): Promise<BrowserObservation>;
}

function pngDimensions(dataUrl: string) {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) throw new Error("BookMyShow screenshot was not returned as a PNG.");
  const header = atob(dataUrl.slice(prefix.length, prefix.length + 32));
  if (header.length < 24 ||
      header.charCodeAt(0) !== 0x89 ||
      header.slice(1, 4) !== "PNG" ||
      header.charCodeAt(4) !== 0x0d ||
      header.charCodeAt(5) !== 0x0a ||
      header.charCodeAt(6) !== 0x1a ||
      header.charCodeAt(7) !== 0x0a) {
    throw new Error("BookMyShow screenshot had an invalid PNG header.");
  }
  const view = new DataView(Uint8Array.from(header, character => character.charCodeAt(0)).buffer);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!width || !height) throw new Error("BookMyShow screenshot had invalid dimensions.");
  return { width, height };
}

export async function captureSeatMapScreenshot(
  tabId: number,
  expectedUrl: string,
  api: SeatMapScreenshotApi,
): Promise<SeatMapScreenshot> {
  const before = await api.getTab(tabId);
  if (!before.url || before.url !== expectedUrl || !isApprovedBookMyShowUrl(before.url)) {
    throw new Error("A screenshot can only be captured from an approved BookMyShow tab.");
  }
  if (!isBookMyShowSeatLayoutRoute(before.url) ||
      /(pay|checkout|billing|purchase)/i.test(new URL(before.url).pathname)) {
    throw new Error("TaskPilot can capture only a BookMyShow seat-map page.");
  }
  if (before.windowId === undefined || !before.active ||
      before.id !== undefined && before.id !== tabId) {
    throw new Error("The BookMyShow tab must be active before capturing its seat map.");
  }

  const observation = await api.observeTab(tabId);
  if (observation.url !== before.url || observation.blocked || observation.sensitiveFields > 0 ||
      !observation.canvasGeometry?.regions.length) {
    throw new Error("A safe, visible BookMyShow canvas seat map could not be observed.");
  }

  const dataUrl = await api.captureVisibleTab(before.windowId);
  const dimensions = pngDimensions(dataUrl);
  const [after, activeTab, afterObservation] = await Promise.all([
    api.getTab(tabId),
    api.getActiveTab(before.windowId),
    api.observeTab(tabId),
  ]);
  if (after.url !== before.url || activeTab?.id !== tabId ||
      afterObservation.url !== observation.url || afterObservation.blocked ||
      afterObservation.sensitiveFields > 0 ||
      !afterObservation.canvasGeometry ||
      !sameCanvasGeometry(observation.canvasGeometry, afterObservation.canvasGeometry)) {
    throw new Error("The BookMyShow page changed during screenshot capture. Inspect it again before continuing.");
  }

  return {
    url: before.url,
    dataUrl,
    imageWidth: dimensions.width,
    imageHeight: dimensions.height,
    canvasGeometry: observation.canvasGeometry,
    observationId: observation.observationId || "",
    observedAt: observation.observedAt || new Date().toISOString(),
    geometryFingerprint: canvasGeometryFingerprint(observation.canvasGeometry),
    imageFingerprint: await screenshotFingerprint(dataUrl),
    capturedAt: new Date().toISOString(),
  };
}
