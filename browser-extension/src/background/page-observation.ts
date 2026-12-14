import { ScreenshotConsentSchema, type BrowserObservation, type ScreenshotConsent } from "../shared/agent-contracts.js";
import { isSafeWebPageUrl } from "../shared/page-url.js";

export interface BrowserScreenshotTabState {
  id?: number;
  url?: string;
  windowId?: number;
  active?: boolean;
}

export interface BrowserScreenshotApi {
  getTab(tabId: number): Promise<BrowserScreenshotTabState>;
  getActiveTab(windowId: number): Promise<BrowserScreenshotTabState | undefined>;
  captureVisibleTab(windowId: number): Promise<string>;
}

export interface BrowserPageScreenshot extends BrowserObservation {
  dataUrl: string;
  imageWidth: number;
  imageHeight: number;
  capturedAt: string;
}

function normalizedPageUrl(value: string) {
  const url = new URL(value);
  url.search = "";
  url.hash = "";
  return url.href;
}

export function hasScreenshotConsentFor(consent: ScreenshotConsent, recipient: string) {
  const parsed = ScreenshotConsentSchema.safeParse(consent);
  return parsed.success &&
    parsed.data.granted &&
    parsed.data.recipient === recipient &&
    Boolean(parsed.data.grantedAt);
}

export async function captureBrowserPageScreenshot(
  tabId: number,
  observation: BrowserObservation,
  screenshotConsent: ScreenshotConsent,
  recipient: string,
  api: BrowserScreenshotApi,
): Promise<BrowserPageScreenshot> {
  if (!hasScreenshotConsentFor(screenshotConsent, recipient)) {
    throw new Error("Screenshot capture is disabled because consent was not granted for this AI provider.");
  }
  if (!isSafeWebPageUrl(observation.url)) {
    throw new Error("TaskPilot cannot capture a restricted, sensitive, or unsupported page.");
  }
  const observationPage = new URL(observation.url);
  if (
      observation.blocked ||
      observation.sensitiveFields > 0 ||
      /\/(pay|payment|checkout|billing|purchase)(\/|$)/i.test(observationPage.pathname) ||
      /\b(pay now|proceed to payment|payment details|place order|confirm purchase|complete purchase|checkout)\b/i.test(observation.text) ||
      /\b(sign in|log in|login|enter otp|one[-\s]?time password)\b/i.test(observation.text)
  ) {
    throw new Error("TaskPilot cannot capture a restricted, sensitive, or unsupported page.");
  }
  const observationUrl = normalizedPageUrl(observation.url);
  const before = await api.getTab(tabId);
  if (!before.url || normalizedPageUrl(before.url) !== observationUrl || !before.active ||
      before.windowId === undefined || before.id !== undefined && before.id !== tabId) {
    throw new Error("The observed page must remain active before screenshot capture.");
  }

  const dataUrl = await api.captureVisibleTab(before.windowId);
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) throw new Error("The page screenshot was not returned as a PNG.");
  const header = atob(dataUrl.slice(prefix.length, prefix.length + 32));
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (header.length < 24 || pngSignature.some((byte, index) => header.charCodeAt(index) !== byte)) {
    throw new Error("The page screenshot had an invalid PNG header.");
  }
  const bytes = Uint8Array.from(header, character => character.charCodeAt(0));
  const dimensions = new DataView(bytes.buffer);
  const imageWidth = dimensions.getUint32(16);
  const imageHeight = dimensions.getUint32(20);
  if (!imageWidth || !imageHeight) throw new Error("The page screenshot had invalid dimensions.");

  const [after, activeTab] = await Promise.all([
    api.getTab(tabId),
    api.getActiveTab(before.windowId),
  ]);
  if (!after.url || normalizedPageUrl(after.url) !== observationUrl || activeTab?.id !== tabId) {
    throw new Error("The page changed during screenshot capture. Inspect it again before continuing.");
  }

  return {
    ...observation,
    dataUrl,
    imageWidth,
    imageHeight,
    capturedAt: new Date().toISOString(),
  };
}
