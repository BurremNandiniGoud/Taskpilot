import test from "node:test";
import assert from "node:assert/strict";
import {
  canvasGeometryFingerprint,
  isScreenshotPointInsideRegion,
  sameCanvasGeometry,
  screenshotPointToViewport,
} from "../browser-extension/src/shared/seat-map-geometry.js";
import type { CanvasPageGeometry } from "../browser-extension/src/shared/agent-contracts.js";

function geometry(overrides: Partial<CanvasPageGeometry["viewport"]> = {}): CanvasPageGeometry {
  return {
    viewport: {
      width: 1280,
      height: 720,
      devicePixelRatio: 1,
      scrollX: 0,
      scrollY: 0,
      ...overrides,
    },
    regions: [{
      index: 0,
      rect: { left: 40, top: 50, width: 1200, height: 600 },
      layers: [{
        index: 0,
        intrinsicWidth: 1600,
        intrinsicHeight: 800,
        rect: { left: 40, top: 50, width: 1200, height: 600 },
        zIndex: "1",
        pointerEvents: "auto",
      }],
    }],
  };
}

test("maps screenshot pixels with measured horizontal and vertical scale", () => {
  assert.deepEqual(
    screenshotPointToViewport(
      { x: 1200, y: 900 },
      { width: 2560, height: 1440 },
      geometry().viewport,
    ),
    { x: 600, y: 450 },
  );
});

test("rejects points outside the screenshot and invalid dimensions", () => {
  const viewport = geometry().viewport;
  assert.equal(screenshotPointToViewport({ x: -1, y: 2 }, { width: 1280, height: 720 }, viewport), undefined);
  assert.equal(screenshotPointToViewport({ x: 2, y: 720 }, { width: 1280, height: 720 }, viewport), undefined);
  assert.equal(screenshotPointToViewport({ x: 2, y: 2 }, { width: 0, height: 720 }, viewport), undefined);
  assert.equal(screenshotPointToViewport({ x: Number.NaN, y: 2 }, { width: 1280, height: 720 }, viewport), undefined);
});

test("maps only points inside the visible portion of a clipped canvas region", () => {
  const clipped = geometry();
  clipped.regions[0].rect = { left: -40, top: 100, width: 500, height: 700 };

  assert.equal(
    isScreenshotPointInsideRegion({ x: 500, y: 300 }, { width: 1280, height: 720 }, clipped, 0),
    false,
  );
  assert.equal(
    isScreenshotPointInsideRegion({ x: 500, y: 300 }, { width: 1280, height: 720 }, geometry(), 0),
    true,
  );
  assert.equal(
    isScreenshotPointInsideRegion({ x: 100, y: 300 }, { width: 1280, height: 720 }, clipped, 0),
    true,
  );
});

test("geometry fingerprints invalidate scroll, resize, canvas movement, and rerender dimensions", () => {
  const original = geometry();
  assert.equal(sameCanvasGeometry(original, geometry()), true);
  assert.notEqual(canvasGeometryFingerprint(original), canvasGeometryFingerprint(geometry({ scrollY: 100 })));
  assert.notEqual(canvasGeometryFingerprint(original), canvasGeometryFingerprint(geometry({ width: 1000 })));

  const moved = geometry();
  moved.regions[0].layers[0].intrinsicWidth++;
  assert.equal(sameCanvasGeometry(original, moved), false);
});
