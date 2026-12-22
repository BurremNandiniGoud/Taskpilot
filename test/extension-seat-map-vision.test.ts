import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeSeatMapWithGemini,
  chooseAdjacentSeats,
  planSeatMapImageCrops,
  validateSeatMapVisionResult,
} from "../browser-extension/src/ai/seat-map-vision.js";
import { canvasGeometryFingerprint } from "../browser-extension/src/shared/seat-map-geometry.js";
import { DEFAULT_BOOKING_DEFAULTS, DEFAULT_MODELS } from "../browser-extension/src/shared/defaults.js";
import type { BookingRequest, ExtensionSettings } from "../browser-extension/src/shared/types.js";
import type { SeatMapScreenshot } from "../browser-extension/src/background/seat-map-capture.js";
import type { SeatMapVisionResult } from "../browser-extension/src/ai/seat-map-vision.js";

const request: BookingRequest = {
  movie: "Example Movie",
  city: "Hyderabad",
  location: null,
  cinema: "Exact Theatre",
  language: null,
  date: "2026-12-11",
  timeRange: { start: "18:00", end: "21:00" },
  ticketCount: 2,
  seatCategory: "Sofa",
  maxTotal: null,
};

const settings: ExtensionSettings = {
  provider: "gemini",
  apiKeys: { gemini: "AQ.testGeminiKey", openai: "" },
  model: DEFAULT_MODELS.gemini,
  defaults: DEFAULT_BOOKING_DEFAULTS,
  usage: { requests: 0, inputTokens: 0, outputTokens: 0 },
};

const canvasGeometry: SeatMapScreenshot["canvasGeometry"] = {
  viewport: { width: 1200, height: 700, devicePixelRatio: 1, scrollX: 0, scrollY: 0 },
  regions: [{
    index: 0,
    rect: { left: 20, top: 40, width: 1100, height: 600 },
    layers: [],
  }],
};
const observedAt = new Date().toISOString();
const screenshot: SeatMapScreenshot = {
  url: "https://in.bookmyshow.com/movies/hyd/seat-layout/ET123/ABCD/123/20261211",
  dataUrl: "data:image/png;base64,AA==",
  imageWidth: 1200,
  imageHeight: 700,
  canvasGeometry,
  observationId: "obs-1",
  observedAt,
  geometryFingerprint: canvasGeometryFingerprint(canvasGeometry),
  imageFingerprint: "image-1",
  capturedAt: observedAt,
};

const consent = {
  granted: true,
  recipient: "gemini",
  grantedAt: "2026-12-11T00:00:00.000Z",
};

function visionResult(): SeatMapVisionResult {
  return {
    legend: [
      { label: "White", category: "Sofa", appearance: "White outlined seat" },
      { label: "Grey", category: "Sofa", appearance: "Grey filled seat" },
    ],
    rows: [{ label: "AA", seatLabels: ["AA01", "AA02", "AA03", "AA04"] }],
    seats: [
      { row: "AA", number: 1, label: "AA01", category: "Sofa", state: "available", x: 0.3, y: 0.5, confidence: 0.99, evidence: "Outlined green seat labeled 01" },
      { row: "AA", number: 2, label: "AA02", category: "Sofa", state: "available", x: 0.4, y: 0.5, confidence: 0.98, evidence: "Outlined green seat labeled 02" },
      { row: "AA", number: 3, label: "AA03", category: "Sofa", state: "sold", x: 0.5, y: 0.5, confidence: 0.99, evidence: "Grey seat labeled 03" },
      { row: "AA", number: 4, label: "AA04", category: "Sofa", state: "unknown", x: 0.6, y: 0.5, confidence: 0.99, evidence: "Seat number is unclear" },
    ],
    uncertaintyNotes: [],
  };
}

test("applies preferences to visual maps without substituting sold or unknown seats", () => {
  const { seats } = visionResult();
  const choose = (seatPosition:string) =>
    chooseAdjacentSeats(seats,{...request,seatPosition})?.map(seat=>seat.label);
  assert.deepEqual(choose("AA1, AA2"),["AA01","AA02"]);
  assert.equal(choose("AA2, AA3"),undefined);
  assert.equal(choose("Right"),undefined);
  assert.equal(choose("Front"),undefined);
  for (const seat of seats) seat.state="available";
  assert.deepEqual(choose("Right"),["AA03","AA04"]);
  assert.deepEqual(choose("Center"),["AA02","AA03"]);
});

function modelResponse(value: unknown) {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
    usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 40 },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

test("sends a task-consented seat-map image and booking context to the configured Gemini model", async () => {
  let requestUrl = "";
  let requestKey = "";
  let body: Record<string, unknown> = {};
  const analysis = await analyzeSeatMapWithGemini({
    request,
    priorSelectedSeats: [],
  }, screenshot, consent, settings, async (input, init) => {
    requestUrl = String(input);
    requestKey = new Headers(init?.headers).get("x-goog-api-key") || "";
    body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return modelResponse(visionResult());
  }, undefined, async source => source.dataUrl);

  assert.match(requestUrl, /models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(requestKey, settings.apiKeys.gemini);
  const contents = body.contents as Array<{ parts: Array<Record<string, unknown>> }>;
  assert.ok(contents[0].parts.some(part =>
    typeof part.inlineData === "object" &&
    (part.inlineData as { mimeType?: string }).mimeType === "image/png",
  ));
  assert.match(String(contents[0].parts[0].text), /Exact Theatre/);
  assert.deepEqual(analysis.result.seats.map(seat => seat.label), ["AA01", "AA02", "AA03", "AA04"]);
  assert.equal(analysis.result.seats[0].number, 1);
  assert.equal(analysis.result.seats[0].row, "AA");
  assert.equal(analysis.result.seats[0].x, (20 + 0.3 * 1100) / 1200);
  assert.equal(analysis.requestCount, 1);
  assert.equal(analysis.inputTokens, 25);
  assert.equal(analysis.outputTokens, 40);
});

test("never sends a screenshot without task-specific Gemini consent", async () => {
  let sent = false;
  await assert.rejects(
    analyzeSeatMapWithGemini({
      request,
      priorSelectedSeats: [],
    }, screenshot, { granted: false, recipient: null, grantedAt: null }, settings, async () => {
      sent = true;
      return modelResponse(visionResult());
    }),
    /without task-specific Gemini consent/,
  );
  assert.equal(sent, false);
});

test("preserves Gemini's clipped-row warning even on a viewport-sized canvas", async () => {
  const result = { ...visionResult(), rowsCutOffBelow: true };
  const analysis = await analyzeSeatMapWithGemini({request, priorSelectedSeats: []}, screenshot,
    consent, settings, async () => modelResponse(result), undefined, async source => source.dataUrl);
  assert.equal(analysis.result.rowsCutOffBelow, true);
});

test("retries bounded 429 and 503 responses without any browser action", async () => {
  let calls = 0;
  const waits: number[] = [];
  const analysis = await analyzeSeatMapWithGemini({
    request,
    priorSelectedSeats: [],
  }, screenshot, consent, settings, async () => {
    calls++;
    return calls < 3
      ? new Response("busy", { status: calls === 1 ? 429 : 503 })
      : modelResponse(visionResult());
  }, async milliseconds => { waits.push(milliseconds); }, async source => source.dataUrl);

  assert.equal(analysis.result.seats.length, 4);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [400, 800]);
});

test("accepts separate row and seat numbers while checking both against the map", () => {
  const result = visionResult();
  result.rows = [{label:"aa",seatLabels:["01","02","AA-03","AA 04"]}];
  result.seats[0].label = "01";
  result.seats[1].label = "aa2";
  const checked = validateSeatMapVisionResult(result);
  assert.deepEqual(checked.seats.map(s=>s.label),["AA01","AA02","AA03","AA04"]);
  result.seats[0].label="A01";
  assert.throws(()=>validateSeatMapVisionResult(result),/inconsistent/);
});

test("excludes inconsistent AA metadata without hiding a possible existing selection", async () => {
  const result = visionResult();
  result.rows.push({label:"A",seatLabels:["01","02"]});
  result.rows[0].seatLabels = ["AA1","AA01"];
  const gold = result.seats.slice(0,2).map(s=>({...s,row:"A",label:String(s.number),category:"Gold"}));
  result.seats.push(...gold);
  const analyze = () => analyzeSeatMapWithGemini({
    request:{...request,seatCategory:"Gold"},priorSelectedSeats:[],
  },screenshot,consent,settings,async()=>modelResponse(result),undefined,async source=>source.dataUrl);
  const analysis = await analyze();
  assert.deepEqual(analysis.result.seats.map(s=>s.label),["A01","A02"]);
  result.seats[0].state="selected";
  await assert.rejects(analyze(),/inconsistent/);
});

test("uses only green outlined seats and rejects consecutively numbered seats across an aisle", () => {
  const seats = visionResult().seats.map(seat=>({...seat,state:"available" as const}));
  const boxes = seats.map(s => ({x:s.x,y:s.y,width:0.08,height:0.08,state:"available" as const}));
  assert.deepEqual(chooseAdjacentSeats(seats,request,0.9,"unknown",boxes)?.map(s=>s.number),[2,3]);
  boxes[2].x = seats[2].x = 0.59;
  boxes[3].x = seats[3].x = 0.69;
  assert.equal(chooseAdjacentSeats(seats,{...request,seatPosition:"AA2, AA3"},0.9,"unknown",boxes),undefined);
  assert.equal(chooseAdjacentSeats(seats,{...request,seatPosition:"AA1, AA2"},0.9,"unknown",boxes.slice(1)),undefined);
});

test("rejects malformed, mislabeled, and unassociated visual seats", () => {
  const result = visionResult();
  assert.throws(() => validateSeatMapVisionResult({
    ...result,
    seats: [{ ...result.seats[0], label: "AA02" }],
  }), /inconsistent seat label/);
  assert.throws(() => validateSeatMapVisionResult({
    ...result,
    rows: [{ label: "A", seatLabels: ["A01"] }],
  }), /did not associate seat AA01/);
  assert.throws(() => validateSeatMapVisionResult({
    ...result,
    seats: [{ ...result.seats[0], x: 1 }],
  }), /invalid/);
  assert.throws(() => validateSeatMapVisionResult({
    ...result,
    seats: [{ ...result.seats[0], evidence: undefined }],
  }), /invalid/);
});

test("accepts UNKNOWN only for visually ambiguous seats and never selects them", () => {
  const result = visionResult();
  result.seats[3].label = "UNKNOWN";
  assert.doesNotThrow(() => validateSeatMapVisionResult(result));
  assert.deepEqual(chooseAdjacentSeats(result.seats, request)?.map(seat => seat.label), ["AA01", "AA02"]);

  result.seats[3].state = "available";
  assert.throws(() => validateSeatMapVisionResult(result), /inconsistent seat label "UNKNOWN"/);
});

test("chooses only high-confidence available adjacent seats in the requested category", () => {
  const selected = chooseAdjacentSeats(visionResult().seats, request);
  assert.deepEqual(selected?.map(seat => seat.label), ["AA01", "AA02"]);
  assert.equal(chooseAdjacentSeats(
    visionResult().seats.map(seat => ({ ...seat, confidence: 0.5 })),
    request,
  ), undefined);
  assert.equal(chooseAdjacentSeats(
    visionResult().seats.map(seat => ({ ...seat, category: "Gold" })),
    request,
  ), undefined);
  assert.equal(chooseAdjacentSeats(
    visionResult().seats.map(seat => ({ ...seat, state: "selected" as const })),
    request,
  ), undefined);
});

test("composites a large seat map with a small overlapping canvas layer", () => {
  const multiCanvasGeometry: SeatMapScreenshot["canvasGeometry"] = {
    ...canvasGeometry,
    regions: [
      {
        index: 0,
        rect: { left: 20, top: 40, width: 1100, height: 600 },
        layers: [{
          index: 0,
          intrinsicWidth: 2200,
          intrinsicHeight: 1200,
          rect: { left: 20, top: 40, width: 1100, height: 600 },
          zIndex: "1",
          pointerEvents: "auto",
        }],
      },
      {
        index: 1,
        rect: { left: 300, top: 25, width: 40, height: 20 },
        layers: [{
          index: 0,
          intrinsicWidth: 40,
          intrinsicHeight: 20,
          rect: { left: 300, top: 25, width: 40, height: 20 },
          zIndex: "2",
          pointerEvents: "none",
        }],
      },
    ],
  };
  const multiScreenshot = {
    ...screenshot,
    canvasGeometry: multiCanvasGeometry,
    geometryFingerprint: canvasGeometryFingerprint(multiCanvasGeometry),
  };
  assert.deepEqual(planSeatMapImageCrops(multiScreenshot), [
    { regionIndices: [0, 1], left: 20, top: 25, width: 1100, height: 615 },
  ]);
});

test("uses screenshot scaling for clipped layers and reports DPR and scroll without applying them twice", () => {
  const scaledGeometry: SeatMapScreenshot["canvasGeometry"] = {
    viewport: { width: 1200, height: 700, devicePixelRatio: 1.5, scrollX: 100, scrollY: 80 },
    regions: [
      {
        index: 0,
        rect: { left: -40, top: 100, width: 500, height: 700 },
        layers: [{
          index: 0,
          intrinsicWidth: 1000,
          intrinsicHeight: 1400,
          rect: { left: -40, top: 100, width: 500, height: 700 },
          zIndex: "1",
          pointerEvents: "auto",
        }],
      },
      {
        index: 1,
        rect: { left: 600, top: 40, width: 400, height: 200 },
        layers: [{
          index: 0,
          intrinsicWidth: 840,
          intrinsicHeight: 440,
          rect: { left: 590, top: 30, width: 420, height: 220 },
          zIndex: "2",
          pointerEvents: "auto",
        }],
      },
    ],
  };
  const scaledScreenshot = {
    ...screenshot,
    imageWidth: 2400,
    imageHeight: 1400,
    canvasGeometry: scaledGeometry,
    geometryFingerprint: canvasGeometryFingerprint(scaledGeometry),
  };
  const crop = planSeatMapImageCrops(scaledScreenshot)[0];
  assert.deepEqual(crop, { regionIndices: [0, 1], left: 0, top: 60, width: 2020, height: 1340 });
});

test("rejects genuinely unreadable composite crops and stale screenshot observations", async () => {
  const tinyGeometry: SeatMapScreenshot["canvasGeometry"] = {
    ...canvasGeometry,
    regions: [{ index: 0, rect: { left: 20, top: 40, width: 200, height: 120 }, layers: [] }],
  };
  assert.throws(() => planSeatMapImageCrops({
    ...screenshot,
    canvasGeometry: tinyGeometry,
    geometryFingerprint: canvasGeometryFingerprint(tinyGeometry),
  }), /composite visible canvas crop is too small.*screenshot=1200x700px; viewport=1200x700 CSS px; dpr=1; scroll=0,0; scale=1\.000,1\.000; crop=20,40,200,120px/);

  let calls = 0;
  await assert.rejects(analyzeSeatMapWithGemini({
    request,
    priorSelectedSeats: [],
  }, {
    ...screenshot,
    capturedAt: new Date(Date.now() - 31_000).toISOString(),
  }, consent, settings, async () => {
    calls++;
    return modelResponse(visionResult());
  }, undefined, async source => source.dataUrl), /stale/);
  assert.equal(calls, 0);
});

test("sends one composite crop for multiple regions and maps its seat center to screenshot coordinates", async () => {
  const multiCanvasGeometry: SeatMapScreenshot["canvasGeometry"] = {
    ...canvasGeometry,
    regions: [
      { index: 0, rect: { left: 20, top: 40, width: 400, height: 300 }, layers: [] },
      { index: 1, rect: { left: 500, top: 40, width: 400, height: 300 }, layers: [] },
    ],
  };
  const multiScreenshot = {
    ...screenshot,
    canvasGeometry: multiCanvasGeometry,
    geometryFingerprint: canvasGeometryFingerprint(multiCanvasGeometry),
  };
  let cropIndex = 0;
  const analysis = await analyzeSeatMapWithGemini({
    request,
    priorSelectedSeats: [],
  }, multiScreenshot, consent, settings, async (_input, init) => {
    cropIndex++;
    const body = JSON.parse(String(init?.body)) as {
      contents: Array<{ parts: Array<{ text?: string }> }>;
    };
    assert.match(body.contents[0].parts[0].text || "", /composite of visible canvas regions 0, 1/);
    return modelResponse(visionResult());
  }, undefined, async source => source.dataUrl);

  assert.equal(analysis.requestCount, 1);
  assert.equal(cropIndex, 1);
  assert.deepEqual(analysis.result.rows.map(row => row.label), ["AA"]);
  assert.deepEqual(analysis.result.seats.map(seat => [seat.label, seat.x, seat.y]), [
    ["AA01", (20 + 0.3 * 880) / 1200, (40 + 0.5 * 300) / 700],
    ["AA02", (20 + 0.4 * 880) / 1200, (40 + 0.5 * 300) / 700],
    ["AA03", (20 + 0.5 * 880) / 1200, (40 + 0.5 * 300) / 700],
    ["AA04", (20 + 0.6 * 880) / 1200, (40 + 0.5 * 300) / 700],
  ]);
  assert.match(analysis.cropGeometryReport, /screenshot=1200x700px/);
  assert.match(analysis.cropGeometryReport, /viewport=1200x700 CSS px/);
});

test("rejects malformed Gemini JSON and retries service unavailability without another browser action", async () => {
  await assert.rejects(analyzeSeatMapWithGemini({
    request,
    priorSelectedSeats: [],
  }, screenshot, consent, settings, async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: "{not json" }] } }],
  }), { status: 200 }), undefined, async source => source.dataUrl), /invalid seat-map JSON/);

  let calls = 0;
  const waits: number[] = [];
  const result = await analyzeSeatMapWithGemini({
    request,
    priorSelectedSeats: [],
  }, screenshot, consent, settings, async () => {
    calls++;
    return calls === 1
      ? new Response("unavailable", { status: 503 })
      : modelResponse(visionResult());
  }, async milliseconds => { waits.push(milliseconds); }, async source => source.dataUrl);
  assert.equal(result.result.seats.length, 4);
  assert.equal(calls, 2);
  assert.deepEqual(waits, [400]);
});

test("reports the rejected Gemini label and measured crop geometry", async () => {
  const invalid = visionResult();
  invalid.seats[0].label = "UNKNOWN";
  await assert.rejects(analyzeSeatMapWithGemini({
    request,
    priorSelectedSeats: [],
  }, screenshot, consent, settings, async () => modelResponse(invalid), undefined, async source => source.dataUrl),
  /inconsistent seat label "UNKNOWN".*crop geometry: screenshot=1200x700px; viewport=1200x700 CSS px/);
});
