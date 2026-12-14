import test from "node:test";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import {
  captureSanitizedDom,
  sanitizeSnapshotForDump,
} from "../browser-extension/src/content/snapshot-dump.js";
import { observeCanvasGeometry } from "../browser-extension/src/content/canvas-observation.js";
import { captureSeatMapScreenshot } from "../browser-extension/src/background/seat-map-capture.js";
import { canvasGeometryFingerprint } from "../browser-extension/src/shared/seat-map-geometry.js";
import {
  captureBrowserPageScreenshot,
  hasScreenshotConsentFor,
} from "../browser-extension/src/background/page-observation.js";
import { BrowserObservationSchema } from "../browser-extension/src/shared/agent-contracts.js";
import type { PageSnapshot } from "../browser-extension/src/shared/types.js";

async function captureInPage(page: Page) {
  await page.addScriptTag({ content: "window.__name = target => target;" });
  return page.evaluate(captureSanitizedDom);
}

function pngHeaderDataUrl(width: number, height: number) {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}

function genericObservation(overrides: Record<string, unknown> = {}) {
  return {
    url: "https://example.com/products",
    title: "Products",
    text: "Visible page text",
    headings: ["Products"],
    controls: [],
    blocked: false,
    sensitiveFields: 0,
    observationId: "observation-1",
    observedAt: "2026-03-01T10:00:00.000Z",
    ...overrides,
  };
}

test("generic observations validate with bounded, site-independent fields", () => {
  assert.equal(BrowserObservationSchema.safeParse(genericObservation()).success, true);
  assert.equal(BrowserObservationSchema.safeParse(genericObservation({ url: "chrome://settings/" })).success, false);
  assert.equal(BrowserObservationSchema.safeParse(genericObservation({
    controls: [{ arbitraryCode: "run()" }],
  })).success, false);
});

test("generic screenshots require consent and stay attached to the observed active page", async () => {
  let captures = 0;
  const api = {
    getTab: async (id: number) => ({
      id,
      url: "https://example.com/products?session=private",
      windowId: 7,
      active: true,
    }),
    getActiveTab: async (windowId: number) => ({ id: windowId === 7 ? 42 : undefined }),
    captureVisibleTab: async () => {
      captures++;
      return pngHeaderDataUrl(1208, 636);
    },
  };
  const page = genericObservation();
  const consent = {
    granted: true,
    recipient: "gemini",
    grantedAt: "2026-03-01T10:00:00.000Z",
  };

  assert.equal(hasScreenshotConsentFor(consent, "gemini"), true);
  assert.equal(hasScreenshotConsentFor(consent, "openai"), false);
  await assert.rejects(
    captureBrowserPageScreenshot(42, page, { granted: false, recipient: null, grantedAt: null }, "gemini", api),
    /consent was not granted/,
  );
  await assert.rejects(
    captureBrowserPageScreenshot(42, page, consent, "openai", api),
    /consent was not granted/,
  );
  assert.equal(captures, 0);

  const screenshot = await captureBrowserPageScreenshot(42, page, consent, "gemini", api);
  assert.equal(screenshot.imageWidth, 1208);
  assert.equal(screenshot.imageHeight, 636);
  assert.equal(screenshot.observationId, "observation-1");
  assert.equal(captures, 1);

  await assert.rejects(
    captureBrowserPageScreenshot(42, genericObservation({ sensitiveFields: 1 }), consent, "gemini", api),
    /restricted, sensitive, or unsupported/,
  );
  await assert.rejects(
    captureBrowserPageScreenshot(42, genericObservation({ blocked: true }), consent, "gemini", api),
    /restricted, sensitive, or unsupported/,
  );
  await assert.rejects(
    captureBrowserPageScreenshot(
      42,
      genericObservation({ url: "https://example.com/checkout" }),
      consent,
      "gemini",
      api,
    ),
    /restricted, sensitive, or unsupported/,
  );
  assert.equal(captures, 1);
});

test("sanitizes snapshot text and strips URL query and fragment data", () => {
  const snapshot: PageSnapshot = {
    url: "https://in.bookmyshow.com/movies/hyd/seat-layout/ET12345678?token=private#seat",
    title: "Bookings for jane@example.com",
    text: "Call +91 9876543210; OTP: 123456",
    headings: ["Bookings for jane@example.com"],
    controls: [{
      id: 1,
      tag: "button",
      name: "Seat 16",
      text: "Call +91 9876543210",
      disabled: false,
      href: "https://in.bookmyshow.com/seat?token=private",
    }],
    blocked: false,
    sensitiveFields: 0,
  };

  const result = sanitizeSnapshotForDump(snapshot);
  assert.equal(result.url, "https://in.bookmyshow.com/movies/hyd/seat-layout/ET12345678");
  assert.equal(result.title, "Bookings for [email]");
  assert.equal(result.text, "Call [number]; [code]");
  assert.deepEqual(result.headings, ["Bookings for [email]"]);
  assert.equal(result.controls[0].text, "Call [number]");
  assert.equal(result.controls[0].href, "https://in.bookmyshow.com/seat");
});

test("exports a sanitized semantic region while preserving seat state attributes", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html>
      <main id="seat-region">
        <h2>₹225 Sofa</h2>
        <div role="button" aria-label="Seat AA16" aria-pressed="true"
          class="seat selected" data-row="AA">16</div>
        <p>Contact jane@example.com or 9876543210; OTP: 123456</p>
        <input type="text" value="private value" placeholder="private hint">
        <textarea>private textarea value</textarea>
        <script>window.fixtureSecret = true;</script>
        <div data-session-token="private-token">seat map region</div>
        <iframe srcdoc="<script>window.fixtureSecret = true</script>"></iframe>
        <div style="background-image:url(https://example.test/image)">style state</div>
        <a href="https://example.test/?token=private">link</a>
      </main>`);
    const region = await captureInPage(page);

    assert.equal(region.scope, "main");
    assert.match(region.html, /aria-pressed="true"/);
    assert.match(region.html, /class="seat selected"/);
    assert.match(region.html, /data-row="AA"/);
    assert.match(region.html, /Seat AA16/);
    assert.match(region.html, /₹225 Sofa/);
    assert.match(region.html, /\[email\]/);
    assert.match(region.html, /\[number\]/);
    assert.match(region.html, /\[code\]/);
    assert.doesNotMatch(region.html, /private value|private hint|private textarea value|private-token|fixtureSecret|example\.test|srcdoc=/);
    assert.doesNotMatch(region.html, /href=/);
    assert.match(region.html, /url\(\[redacted\]\)/);
  } finally {
    await browser.close();
  }
});

test("labels body fallback when the page has no semantic main region", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent("<div>Seat layout</div>");
    const region = await captureInPage(page);
    assert.equal(region.scope, "body");
    assert.match(region.html, /Seat layout/);
  } finally {
    await browser.close();
  }
});

test("observes positioned and scaled canvas regions with multiple layers", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.setContent(`<!doctype html>
      <div class="konvajs-content" style="position:absolute;left:40px;top:50px;width:1208px;height:636px">
        <canvas width="1630" height="858" style="position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none"></canvas>
        <canvas width="1630" height="858" style="position:absolute;inset:0;width:100%;height:100%;z-index:1"></canvas>
      </div>
      <div class="konvajs-content" style="position:absolute;left:900px;top:80px;width:250px;height:250px">
        <canvas width="250" height="250" style="width:100%;height:100%"></canvas>
      </div>
      <div class="konvajs-content" style="display:none">
        <canvas width="300" height="200"></canvas>
      </div>`);

    await page.addScriptTag({ content: "window.__name = target => target;" });
    const observation = await page.evaluate(observeCanvasGeometry);
    assert.deepEqual(
      observation.regions.map(region => region.layers.length),
      [2, 1],
    );
    assert.deepEqual(observation.regions[0].rect, {
      left: 40,
      top: 50,
      width: 1208,
      height: 636,
    });
    assert.deepEqual(
      observation.regions[0].layers.map(layer => [layer.intrinsicWidth, layer.intrinsicHeight]),
      [[1630, 858], [1630, 858]],
    );
    assert.deepEqual(
      [observation.regions[1].rect.width, observation.regions[1].rect.height],
      [250, 250],
    );
    assert.equal(observation.viewport.width, 1280);
    assert.equal(observation.viewport.height, 720);
    assert.ok(observation.viewport.devicePixelRatio > 0);
  } finally {
    await browser.close();
  }
});

test("captures only an active approved BookMyShow tab and rejects stale screenshots", async () => {
  let captures = 0;
  const seatMapUrl = "https://in.bookmyshow.com/movies/sare/seat-layout/ET00521603/ANST/3816/20261210";
  const canvasGeometry = {
    viewport: { width: 1280, height: 720, devicePixelRatio: 1, scrollX: 0, scrollY: 0 },
    regions: [{
      index: 0,
      rect: { left: 40, top: 50, width: 1208, height: 636 },
      layers: [{
        index: 0,
        intrinsicWidth: 1630,
        intrinsicHeight: 858,
        rect: { left: 40, top: 50, width: 1208, height: 636 },
        zIndex: "1",
        pointerEvents: "auto",
      }],
    }],
  };
  let observationCount = 0;
  const api = {
    getTab: async (id: number) => ({
      id,
      url: seatMapUrl,
      windowId: 7,
      active: true,
    }),
    getActiveTab: async (windowId: number) => ({ id: windowId === 7 ? 42 : undefined }),
    captureVisibleTab: async () => {
      captures++;
      return pngHeaderDataUrl(1208, 636);
    },
    observeTab: async () => ({
      url: seatMapUrl,
      title: "Seat layout - BookMyShow",
      text: "Choose your seats",
      controls: [],
      blocked: false,
      sensitiveFields: 0,
      observationId: `observation-${++observationCount}`,
      observedAt: "2026-03-01T10:00:00.000Z",
      canvasGeometry,
    }),
  };
  const screenshot = await captureSeatMapScreenshot(
    42,
    seatMapUrl,
    api,
  );
  assert.equal(screenshot.imageWidth, 1208);
  assert.equal(screenshot.imageHeight, 636);
  assert.ok(screenshot.dataUrl.startsWith("data:image/png;base64,"));
  assert.equal(screenshot.url, seatMapUrl);
  assert.deepEqual(screenshot.canvasGeometry, canvasGeometry);
  assert.equal(screenshot.observationId, "observation-1");
  assert.equal(screenshot.geometryFingerprint, canvasGeometryFingerprint(canvasGeometry));
  assert.ok(Number.isFinite(Date.parse(screenshot.capturedAt)));
  assert.equal(captures, 1);

  await assert.rejects(
    captureSeatMapScreenshot(42, seatMapUrl, {
      ...api,
      getActiveTab: async () => ({ id: 99 }),
    }),
    /page changed during screenshot capture/,
  );
  await assert.rejects(
    captureSeatMapScreenshot(42, "https://in.bookmyshow.com/checkout", {
      ...api,
      getTab: async id => ({
        id,
        url: "https://in.bookmyshow.com/checkout",
        windowId: 7,
        active: true,
      }),
    }),
    /seat-map page/,
  );
  await assert.rejects(
    captureSeatMapScreenshot(42, seatMapUrl, {
      ...api,
      observeTab: (() => {
        let changed = false;
        return async () => {
          changed = !changed;
          return {
            url: seatMapUrl,
            title: "Seat layout - BookMyShow",
            text: "Choose your seats",
            controls: [],
            blocked: false,
            sensitiveFields: 0,
            observationId: `observation-${changed ? "before" : "after"}`,
            observedAt: "2026-03-01T10:00:00.000Z",
            canvasGeometry: {
              ...canvasGeometry,
              viewport: { ...canvasGeometry.viewport, scrollY: changed ? 0 : 20 },
            },
          };
        };
      })(),
    }),
    /page changed during screenshot capture/,
  );
  assert.equal(captures, 3);
});
