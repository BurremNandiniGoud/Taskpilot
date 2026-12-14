import type {
  CanvasPageGeometry,
  CanvasRegionGeometry,
  ViewportGeometry,
} from "./agent-contracts.js";

export interface ScreenshotPoint {
  x: number;
  y: number;
}

export interface ScreenshotDimensions {
  width: number;
  height: number;
}

export interface ViewportPoint {
  x: number;
  y: number;
}

export async function screenshotFingerprint(dataUrl: string) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("The screenshot data URL is malformed.");
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map(value => value.toString(16).padStart(2, "0")).join("");
}

export function canvasGeometryFingerprint(geometry: CanvasPageGeometry) {
  return JSON.stringify({
    viewport: geometry.viewport,
    regions: geometry.regions.map(region => ({
      rect: region.rect,
      layers: region.layers.map(layer => ({
        intrinsicWidth: layer.intrinsicWidth,
        intrinsicHeight: layer.intrinsicHeight,
        rect: layer.rect,
        zIndex: layer.zIndex,
        pointerEvents: layer.pointerEvents,
      })),
    })),
  });
}

export function sameCanvasGeometry(left: CanvasPageGeometry, right: CanvasPageGeometry) {
  return canvasGeometryFingerprint(left) === canvasGeometryFingerprint(right);
}

export function screenshotPointToViewport(
  point: ScreenshotPoint,
  image: ScreenshotDimensions,
  viewport: ViewportGeometry,
): ViewportPoint | undefined {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) ||
      !Number.isFinite(image.width) || !Number.isFinite(image.height) ||
      image.width <= 0 || image.height <= 0 ||
      !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) ||
      viewport.width <= 0 || viewport.height <= 0 ||
      point.x < 0 || point.y < 0 || point.x >= image.width || point.y >= image.height) {
    return undefined;
  }

  const scaleX = image.width / viewport.width;
  const scaleY = image.height / viewport.height;
  const result = { x: point.x / scaleX, y: point.y / scaleY };
  if (!Number.isFinite(result.x) || !Number.isFinite(result.y) ||
      result.x < 0 || result.y < 0 ||
      result.x >= viewport.width || result.y >= viewport.height) {
    return undefined;
  }
  return result;
}

function visibleRect(region: CanvasRegionGeometry, viewport: ViewportGeometry) {
  const left = Math.max(0, region.rect.left);
  const top = Math.max(0, region.rect.top);
  const right = Math.min(viewport.width, region.rect.left + region.rect.width);
  const bottom = Math.min(viewport.height, region.rect.top + region.rect.height);
  return right > left && bottom > top ? { left, top, right, bottom } : undefined;
}

export function isViewportPointInsideRegion(
  point: ViewportPoint,
  region: CanvasRegionGeometry,
  viewport: ViewportGeometry,
) {
  const visible = visibleRect(region, viewport);
  return Boolean(visible &&
    point.x >= visible.left && point.x < visible.right &&
    point.y >= visible.top && point.y < visible.bottom);
}

export function isScreenshotPointInsideRegion(
  point: ScreenshotPoint,
  image: ScreenshotDimensions,
  geometry: CanvasPageGeometry,
  regionIndex: number,
) {
  const viewportPoint = screenshotPointToViewport(point, image, geometry.viewport);
  const region = geometry.regions[regionIndex];
  return Boolean(viewportPoint && region &&
    isViewportPointInsideRegion(viewportPoint, region, geometry.viewport));
}
