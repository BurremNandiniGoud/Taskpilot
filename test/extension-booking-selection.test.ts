import test from "node:test";
import assert from "node:assert/strict";
import { clickSeatSetupContinueOnce } from "../browser-extension/src/background/seat-setup-transition.js";
import { confirmedBookingShow, findShowtimeOptions, controlMinutes, listingState, matchesRequestedVenue } from "../browser-extension/src/shared/showtime-selection.js";
import {
  availableSeatCategories,
  findBestAdjacentSeatBlock,
  findSeatCountControl,
  findSeatCountRangeControl,
  findSeatCategoryOption,
  findSeatSetupContinueControl,
  diagnoseSeatSetup,
  getSeatCategoryAvailability,
  seatCategoryPrice,
  getSeatCategoryState,
  isSeatSetupPicker,
  prioritizeSeatSetupControls,
  parseSeatLabel,
  requestedSeatCountSatisfied,
  selectionStateFromSignals,
  selectedSeatCount,
  selectedSeatLabels,
} from "../browser-extension/src/shared/seat-selection.js";
import type { BrowserAction, PageControl, PageSnapshot } from "../browser-extension/src/shared/types.js";

function control(id: number, name: string, options: Partial<PageControl> = {}): PageControl {
  return { id, tag: "button", name, disabled: false, ...options };
}

test("venue matching requires the requested branch and area", () => {
  const request = { city: "Hyderabad", cinema: "AMB Cinemas", location: "Gachibowli" };
  assert.ok(matchesRequestedVenue("AMB Cinemas: Gachibowli, Hyderabad", request));
  assert.ok(!matchesRequestedVenue("AMB Cinemas: Kondapur, Hyderabad", request));
  assert.ok(!matchesRequestedVenue("Other Cinema, Gachibowli", request));
  assert.ok(!matchesRequestedVenue(undefined, request));
});

test("confirms the cinema, date and time line separately from other available times", () => {
  const url = "https://in.bookmyshow.com/movies/sare/seat-layout/ET1/ANST/3854/20261214";
  const header = "Asian Nithin Sitara: Sangareddy | Mon, 14 December, 2026 | 06:00 PM";
  const text = header + "\n2 Tickets\n06:00 PM\n09:00 PM\nHow many seats?";
  const matches = (body:string,controls:PageControl[]=[]) => confirmedBookingShow(
    {url,text:body,controls}, "2026-12-14", {minutes:1080,href:url});
  assert.equal(matches(text),true);
  assert.equal(matches(text.replaceAll(" | ", "\n|\u00a0")),true);
  assert.equal(matches(text.replace("14 December", "15 December")),false);
  assert.equal(matches(text.replace("06:00 PM","09:00 PM")),false);
  assert.equal(matches(text,[control(8,"09:00 PM",{selected:true})]),false);
  assert.equal(matches("06:00 PM\n09:00 PM"),false);
  assert.equal(matches("06:00 PM\n09:00 PM",[control(8,"06:00 PM",{selected:true})]),true);
});

test("the highlighted popup quantity wins over the stale edit button behind it", () => {
  const summary = control(1,"2 Tickets");
  const four = control(2,"4",{selected:true});
  const two = control(3,"2",{selected:false});
  assert.equal(selectedSeatCount({controls:[summary,four,two]}),4);
  assert.equal(findSeatCountControl([summary,four],2),undefined);
  assert.equal(findSeatCountControl([summary,four,two],2)?.id,3);
  assert.equal(selectedSeatCount({controls:[],text:"2 Tickets\nHow many seats?"}),2);
  assert.equal(selectedSeatCount({controls:[summary,four,{...two,selected:true}]}),undefined);
});

test("uses map coordinates for sides and the screen direction for front and back", () => {
  const seats = ["A","B"].flatMap((row,y)=>Array.from({length:6},(_,x)=>
    control(y*6+x, row+(x+1), {seatX: 6-x, seatY: y, availability:"available"})));
  const choose = (position:string) => findBestAdjacentSeatBlock(seats,2,[],position)?.map(s=>s.label);
  assert.deepEqual(choose("Right"),["A1","A2"]);
  assert.deepEqual(choose("Center"),["A3","A4"]);
  assert.deepEqual(choose("Left"),["A5","A6"]);
  assert.deepEqual(choose("Row B"),["B3","B4"]);
  assert.equal(choose("Front"),undefined);
  seats[0].screenEdge="bottom";
  assert.deepEqual(choose("Front"),["B3","B4"]);
  assert.deepEqual(choose("Back"),["A3","A4"]);
  seats[0].screenEdge="top";
  assert.deepEqual(choose("Front"),["A3","A4"]);
  assert.deepEqual(choose("B1, B2"),["B1","B2"]);
  seats[6].availability="unavailable";
  assert.equal(choose("B1, B2"),undefined);
  assert.equal(choose("Row C"),undefined);
});

const screenshotPopupText = [
  "Alias Rukmini - Telugu",
  "Asian Nithin Sitara: Sangareddy",
  "Fri, 11 December, 2026 | 06:00 PM",
  "How many seats?",
  "1 2 3 4 5 6 7 8 9 10",
  "SOFA",
  "₹225",
  "AVAILABLE",
  "GOLD",
  "₹150",
  "AVAILABLE",
  "SILVER",
  "₹50",
  "AVAILABLE",
  "Select Seats",
].join("\n");

function setupSnapshot(popup: boolean): PageSnapshot {
  const controls = popup
    ? [
        control(1, "2", {
          role: "button",
          selected: true,
          selectionState: "selected",
          interactive: true,
        }),
        control(2, "How many seats?", {
          tag: "input",
          role: "slider",
          inputType: "range",
          value: "2",
          interactive: true,
        }),
        control(3, "Select Seats", { role: "button", interactive: true }),
      ]
    : [control(1, "2 Tickets")];
  return {
    url: "https://in.bookmyshow.com/movies/sare/seat-layout/ET00521603/ANST/3854/20261211",
    title: "Alias Rukmini Movie Tickets",
    text: popup ? screenshotPopupText : "Alias Rukmini - Telugu | Asian Nithin Sitara: Sangareddy",
    controls,
    blocked: false,
    sensitiveFields: 0,
    observationId: popup ? "popup-observation" : "seat-map-observation",
    observedAt: "2026-12-11T08:53:35.509Z",
    canvasGeometry: {
      viewport: {
        width: 1440,
        height: 900,
        devicePixelRatio: 1,
        scrollX: 0,
        scrollY: 0,
      },
      regions: popup
        ? [{
            index: 0,
            rect: { left: 100, top: 100, width: 800, height: 600 },
            layers: [{
              index: 0,
              intrinsicWidth: 800,
              intrinsicHeight: 600,
              rect: { left: 100, top: 100, width: 800, height: 600 },
              zIndex: "1",
              pointerEvents: "auto",
            }],
          }]
        : [{
            index: 0,
            rect: { left: 100, top: 100, width: 800, height: 600 },
            layers: [{
              index: 0,
              intrinsicWidth: 800,
              intrinsicHeight: 600,
              rect: { left: 100, top: 100, width: 800, height: 600 },
              zIndex: "1",
              pointerEvents: "auto",
            }],
          }],
    },
  };
}

test("recognizes the screenshot popup from text when category rows are absent from controls", () => {
  const snapshot = setupSnapshot(true);

  for (const category of ["Sofa", "Gold"]) {
    const diagnostic = diagnoseSeatSetup(snapshot.controls, category, snapshot.text);
    assert.equal(diagnostic.detected, true);
    assert.equal(diagnostic.selectSeatsDetected, true);
    assert.equal(diagnostic.categoryAvailability, "available");
    assert.equal(diagnostic.categorySelection, "ambiguous");
    assert.equal(isSeatSetupPicker(snapshot.controls, category, snapshot.text), true);
    assert.equal(selectedSeatCount(snapshot), 2);
    assert.equal(findSeatCategoryOption(snapshot.controls, category), undefined);
  }

  const missingGoldAvailability = snapshot.text.replace("GOLD\n₹150\nAVAILABLE\n", "GOLD\n₹150\n");
  assert.equal(isSeatSetupPicker(snapshot.controls, "Gold", missingGoldAvailability), true);
  assert.equal(getSeatCategoryAvailability(snapshot.controls, "Gold", missingGoldAvailability), "unknown");

  const popupWithoutCategoryText = ["Select Seats"].join("\n");
  const quantityPopup = diagnoseSeatSetup(snapshot.controls, "Gold", popupWithoutCategoryText);
  assert.equal(quantityPopup.detected, true);
  assert.equal(quantityPopup.categoryAvailability, "unknown");
});

test("Filling Fast belongs only to the exact priced tier in the open quantity dialog", () => {
  const popup = "₹295 GOLD\nAVAILABLE\nHow many seats?\n1 2 3 4 5 6\n" +
    "PLATINUM\n₹350\nSOLD OUT\nGOLD\n₹295\nFILLING FAST\nLOUNGERS\n₹295\nSOLD OUT\nSelect Seats";
  assert.equal(getSeatCategoryAvailability([], "Gold", popup), "available");
  assert.equal(seatCategoryPrice([], "Gold", popup), 295);
  assert.equal(seatCategoryPrice([], "Gold", popup.replace("GOLD\n₹295", "GOLD PLUS\n₹295")), undefined);
  assert.equal(seatCategoryPrice([control(4, "Gold ₹310")], "Gold", popup), undefined);
  assert.equal(getSeatCategoryAvailability([], "Gold", popup.replace("₹295\nFILLING", "₹295FILLING")), "available");
  assert.equal(getSeatCategoryAvailability([], "Gold", popup.replace("FILLING FAST", "Filling\nFast")), "available");
  assert.equal(getSeatCategoryAvailability([], "Platinum", popup), "unavailable");
  assert.equal(getSeatCategoryAvailability([], "Loungers", popup), "unavailable");
  assert.equal(getSeatCategoryAvailability([], "Gold", popup.replace("FILLING FAST", "SOLD OUT")), "unavailable");
  assert.equal(getSeatCategoryAvailability([], "Gold", popup.replace("FILLING FAST", "")), "unknown");
  assert.equal(getSeatCategoryAvailability([], "Gold", popup.replaceAll("GOLD", "GOLD PLUS")), "unknown");
  assert.equal(getSeatCategoryAvailability([control(1, "GOLD ₹295 FILLING FAST", {role:"row", interactive:false})], "Gold"), "available");
});

test("offers only categories confirmed available for this theatre, including multi-word labels", () => {
  const popup = "GOLD ₹200 AVAILABLE\nHow many seats?\n1 2 3 4 5 6\n" +
    "BOX\n₹150\nSOLD OUT\nBALCONY\n₹150\nAVAILABLE\nDRESS CIRCLE\n₹80\nAVAILABLE\n" +
    "Book the Bestseller Seats in this cinema at no extra cost!\nSelect Seats\n₹150 GOLD\nAVAILABLE";
  const options = [{ name: "Balcony", price: 150 }, { name: "Dress Circle", price: 80 }];
  assert.deepEqual(availableSeatCategories([], popup), options);
  assert.deepEqual(availableSeatCategories([], "How many seats? 1 2 3 BOX ₹150 SOLD OUT BALCONY ₹150 FILLING FAST DRESS CIRCLE ₹80 AVAILABLE Select Seats"), options);
  assert.deepEqual(availableSeatCategories([], popup.replace("BALCONY\n₹150\nAVAILABLE", "BALCONY\n₹150")), [options[1]]);
  assert.deepEqual(availableSeatCategories([control(1,"Balcony ₹150 SOLD OUT")], popup), [options[1]]);
  assert.deepEqual(availableSeatCategories([
    control(1, "Box ₹150", {disabled:true}), control(2, "Balcony ₹150", {availability:"available"}),
    control(3, "Dress Circle ₹80 AVAILABLE", {role:"row", interactive:false}),
  ], ""), options);
  assert.equal(getSeatCategoryAvailability([], "Gold", popup), "unknown");
  assert.equal(getSeatCategoryAvailability([], "Dress Circle", popup), "available");
  assert.equal(seatCategoryPrice([], "Dress Circle", popup), 80);
});

test("clicks Select Seats once, then verifies a fresh seat-map observation without payment", async () => {
  const initial = setupSnapshot(true);
  const freshSeatMap = setupSnapshot(false);
  const actions: BrowserAction[] = [];
  let observations = 0;

  const transition = await clickSeatSetupContinueOnce(initial, "Sofa", 2, {
    click: async action => {
      actions.push(action);
    },
    inspect: async () => {
      observations++;
      return freshSeatMap;
    },
    wait: async () => {},
  });

  assert.equal(transition.seatMapReady, true);
  assert.equal(transition.snapshot.observationId, "seat-map-observation");
  assert.equal(observations, 1);
  assert.deepEqual(actions, [{ kind: "click", id: 3, expectedName: "Select Seats" }]);
  assert.equal(actions.some(action =>
    action.kind === "click" && /pay|purchase|checkout/i.test(action.expectedName),
  ), false);
});

test("does not repeat the Select Seats click when a fresh observation still shows the popup", async () => {
  const initial = setupSnapshot(true);
  let clicks = 0;
  let observations = 0;
  const result = await clickSeatSetupContinueOnce(initial, "Sofa", 2, {
    click: async () => {
      clicks++;
    },
    inspect: async () => {
      observations++;
      return initial;
    },
    wait: async () => {},
  });

  assert.equal(result.seatMapReady, false);
  assert.equal(clicks, 1);
  assert.equal(observations, 3);
});

test("does not click Select Seats when requested category availability is unknown", async () => {
  const initial = setupSnapshot(true);
  initial.text = ["How many seats?", "1 2 3 4 5 6 7 8 9 10", "Select Seats"].join("\n");
  let clicks = 0;

  await assert.rejects(
    clickSeatSetupContinueOnce(initial, "Gold", 2, {
      click: async () => {
        clicks++;
      },
      inspect: async () => initial,
      wait: async () => {},
    }),
    /does not confirm that Gold is available/,
  );
  assert.equal(clicks, 0);
});

test("matches both boundaries for interactive Sangareddy showtime chips", () => {
  const chips = ["11:00 AM", "02:00 PM", "06:00 PM", "09:00 PM"].map((text, id) =>
    control(id, "Screen 2", { tag: "div", interactive: true, text }));
  const times = findShowtimeOptions(chips, { start: "18:00", end: "21:00" });
  assert.deepEqual(times.map(t => t.minutes), [1080, 1260]);
  assert.equal(times[0].control.id, 2);
  assert.deepEqual(chips.map(c => controlMinutes(c.text!)), [660, 840, 1080, 1260]);
  assert.equal(controlMinutes("12:00 AM"), 0);
  assert.equal(controlMinutes("12:00 PM"), 720);
  assert.equal(controlMinutes("Screen 2 | 6.00 p.m."), 1080);
  assert.equal(controlMinutes("06:00"), 360);
  assert.equal(controlMinutes("18:00"), 1080);
  assert.equal(controlMinutes("18:00 21:00"), undefined);
  assert.equal(controlMinutes("Screen 21"), undefined);
  const page = setupSnapshot(false);
  assert.notEqual(listingState(page, chips[2]), listingState(page, chips[3]));
  assert.notEqual(listingState(page, chips[2]), listingState({ ...page, documentId: "new" }, chips[2]));
});

test("chooses the earliest enabled showtime inside the requested range", () => {
  const options = findShowtimeOptions([
    control(1, "7:30 PM"),
    control(2, "6:45 PM"),
    control(3, "5:30 PM"),
    control(4, "6:15 PM", { disabled: true }),
  ], { start: "18:00", end: "22:00" });
  assert.equal(options[0].control.id, 2);
  assert.deepEqual(options.map(option => option.minutes), [18 * 60 + 45, 19 * 60 + 30]);
});

test("finds the requested category and a centered adjacent available seat block", () => {
  const controls = [
    control(1, "Gold"),
    control(2, "Seat A1", { availability: "available" }),
    control(3, "Seat A2", { availability: "available" }),
    control(4, "Seat A3", { availability: "available" }),
    control(5, "Seat C1", { availability: "available" }),
    control(6, "Seat C2", { availability: "available" }),
    control(7, "Seat C3", { availability: "available" }),
    control(8, "Seat C4", { disabled: true, availability: "unavailable" }),
    control(9, "Seat C5", { availability: "available" }),
    control(10, "Seat E1", { availability: "available" }),
    control(11, "Seat E2", { availability: "available" }),
    control(12, "Seat E3", { availability: "available" }),
  ];
  assert.equal(findSeatCategoryOption(controls, "Gold")?.id, 1);
  const block = findBestAdjacentSeatBlock(controls.slice(1), 2);
  assert.ok(block);
  assert.equal(block.length, 2);
  assert.equal(block[0].row, "C");
  assert.equal(block[0].row, block[1].row);
  assert.equal(block[1].number, block[0].number + 1);
  assert.deepEqual(selectedSeatLabels([
    control(9, "Seat A2 selected", { selected: true }),
    control(10, "A3 (selected)"),
  ]), ["A2", "A3"]);
});

test("does not invent a non-adjacent block when the available seats are split", () => {
  const block = findBestAdjacentSeatBlock([
    control(1, "Seat A1", { availability: "available" }),
    control(2, "Seat A3", { availability: "available" }),
  ], 2);
  assert.equal(block, undefined);
});

test("does not infer an active category from its visible heading or price", () => {
  const headings = ["₹225 SOFA"];

  assert.equal(findSeatCategoryOption([], "Sofa"), undefined);
  assert.equal(getSeatCategoryState([], "Sofa"), "ambiguous");
  assert.equal(getSeatCategoryState([
    control(2, "₹225 SOFA", { tag: "h2", interactive: false }),
  ], "Sofa"), "ambiguous");
});

test("does not mistake an unselected class for a selected state", () => {
  assert.equal(selectionStateFromSignals(null, null, null, "seat unselected"), "unselected");
  assert.equal(selectionStateFromSignals(null, null, null, "chip not-selected"), "unselected");
  assert.equal(selectionStateFromSignals(null, null, null, "seat-selected"), "selected");
  assert.equal(selectionStateFromSignals("false", null, null, "seat selected"), "unselected");
  assert.equal(selectionStateFromSignals(null, null, null, "", "true"), "selected");
});

test("distinguishes selected, unselected, unavailable, and ambiguous category rows", () => {
  const selected = control(1, "GOLD ₹150 AVAILABLE", {
    tag: "div",
    role: "row",
    interactive: true,
    selected: true,
    selectionState: "selected",
  });
  const unselected = control(2, "GOLD ₹150 AVAILABLE", {
    tag: "div",
    role: "row",
    interactive: true,
    selectionState: "unselected",
  });
  const unavailable = control(3, "GOLD ₹150 SOLD", {
    tag: "div",
    role: "row",
    interactive: true,
    disabled: true,
  });
  const ambiguous = control(4, "GOLD ₹150", {
    tag: "div",
    role: "row",
    interactive: true,
    selectionState: "unknown",
  });

  assert.equal(getSeatCategoryState([selected], "Gold"), "selected");
  assert.equal(getSeatCategoryState([unselected], "Gold"), "unselected");
  assert.equal(getSeatCategoryState([unavailable], "Gold"), "unavailable");
  assert.equal(getSeatCategoryState([ambiguous], "Gold"), "ambiguous");
  assert.equal(findSeatCategoryOption([unselected], "Gold")?.id, 2);
  assert.equal(findSeatCategoryOption([
    control(5, "GOLD PLUS ₹250 AVAILABLE", {
      tag: "div",
      role: "row",
      interactive: true,
    }),
  ], "Gold"), undefined);
});

test("uses explicit popup availability for the requested category", () => {
  const sofaOption = control(1, "SOFA ₹225", {
    tag: "div",
    role: "row",
    text: "AVAILABLE",
    interactive: false,
    selectionState: "unknown",
    availability: "available",
  });

  assert.equal(getSeatCategoryState([sofaOption], "Sofa"), "unselected");
  assert.equal(getSeatCategoryAvailability([sofaOption], "Sofa"), "available");
  assert.equal(findSeatCategoryOption([sofaOption], "Sofa"), undefined);
});

test("recognizes the live BookMyShow popup without mistaking availability for selection", () => {
  const controls = [
    control(1, "", { role: "slider", inputType: "range", value: "2", interactive: true }),
    ...Array.from({ length: 10 }, (_, index) => control(index + 2, String(index + 1), {
      id: index + 2,
      role: "button",
      interactive: true,
      selectionState: index === 1 ? "selected" : "unselected",
      selected: index === 1,
    })),
    control(12, "SOFA₹225", { text: "AVAILABLE", tag: "tr", role: "row", availability: "available", interactive: false }),
    control(13, "GOLD₹150", { text: "AVAILABLE", tag: "tr", role: "row", availability: "available", interactive: false }),
    control(14, "SILVER₹50", { text: "AVAILABLE", tag: "tr", role: "row", availability: "available", interactive: false }),
    control(15, "Select Seats", { role: "button", interactive: true }),
  ];

  const diagnostic = diagnoseSeatSetup(controls, "Sofa");
  assert.equal(diagnostic.detected, true);
  assert.equal(diagnostic.selectSeatsDetected, true);
  assert.deepEqual(diagnostic.quantityOptionsDetected, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(diagnostic.sliderDetected, true);
  assert.equal(diagnostic.categoryAvailability, "available");
  assert.equal(diagnostic.categorySelection, "unselected");
  assert.equal(isSeatSetupPicker(controls, "Sofa"), true);
  assert.equal(selectedSeatCount({ controls }), 2);
  assert.equal(findSeatCountRangeControl(controls)?.id, 1);
  assert.equal(findSeatCategoryOption(controls, "Sofa"), undefined);
  assert.ok(diagnostic.controls.some(item => item.text === "AVAILABLE"));
});

test("recognizes quantity radios and alternate Select Seats accessible names", () => {
  const controls = [
    control(1, "Choose your seats", { role: "button", interactive: true }),
    control(2, "Sofa ₹225", { text: "AVAILABLE", role: "row", availability: "available", interactive: false }),
    control(3, "Select 2 seats", { role: "radio", interactive: true, selected: true, selectionState: "selected" }),
  ];

  assert.equal(isSeatSetupPicker(controls, "Sofa"), true);
  assert.equal(findSeatSetupContinueControl(controls)?.id, 1);
  assert.equal(findSeatCountControl(controls, 2)?.id, 3);
  assert.equal(selectedSeatCount({ controls }), 2);
  assert.equal(isSeatSetupPicker(controls.filter(item => item.id !== 1), "Sofa"), false);
});

test("keeps quantity-popup controls when seat-map controls exceed the observation cap", () => {
  const seatMapControls = Array.from({ length: 1200 }, (_, index) =>
    control(index, `Seat A${index + 1}`, { availability: "available" }),
  );
  const popupControls = [
    control(1201, "2", { role: "radio", selected: true }),
    control(1202, "Sofa ₹225", { text: "AVAILABLE", role: "row", availability: "available", interactive: false }),
    control(1203, "Select Seats", { role: "button", interactive: true }),
  ];
  const observed = prioritizeSeatSetupControls(
    [...seatMapControls, ...popupControls],
    item => item,
    1200,
  );

  assert.ok(observed.some(item => item.id === 1201));
  assert.ok(observed.some(item => item.id === 1202));
  assert.ok(observed.some(item => item.id === 1203));
  assert.equal(observed.length, 1200);
});

test("parses multi-character seat rows and keeps their row association", () => {
  assert.deepEqual(parseSeatLabel("Seat AA16"), { row: "AA", number: 16, label: "AA16" });
  assert.deepEqual(parseSeatLabel("Row AB, Seat 17"), { row: "AB", number: 17, label: "AB17" });
  assert.deepEqual(parseSeatLabel("AC18"), { row: "AC", number: 18, label: "AC18" });

  const block = findBestAdjacentSeatBlock([
    control(1, "Seat AA16", { availability: "available" }),
    control(2, "Seat AA17", { availability: "available" }),
    control(3, "Seat AB16", { availability: "available" }),
    control(4, "Seat AB17", { availability: "available" }),
  ], 2);
  assert.ok(block);
  assert.equal(block[0].row, block[1].row);
  assert.equal(block[1].number, block[0].number + 1);
});

test("counts only seats marked selected in the latest controls", () => {
  const controls = [
    control(1, "Seat AA16", { selected: true }),
    control(2, "Seat AA17", { disabled: true, availability: "unavailable" }),
    control(3, "Seat AB16", { availability: "available" }),
    control(4, "Seat AB17", { availability: "available" }),
  ];

  assert.deepEqual(selectedSeatLabels(controls), ["AA16"]);
  const block = findBestAdjacentSeatBlock(controls, 2, selectedSeatLabels(controls));
  assert.equal(block, undefined);
  assert.equal(requestedSeatCountSatisfied(["AA16"], 2), false);
  assert.equal(requestedSeatCountSatisfied(["AA16", "AB17"], 2), true);
  assert.equal(requestedSeatCountSatisfied(["AA16", "AB17", "AC18"], 2), false);
});

test("does not treat unknown or sold seats as available candidates", () => {
  const block = findBestAdjacentSeatBlock([
    control(1, "Seat AA16", { availability: "available" }),
    control(2, "Seat AA17", { availability: "unknown" }),
    control(3, "Seat AA18", { availability: "unavailable" }),
  ], 2);
  assert.equal(block, undefined);
});

test("finds the requested ticket count and does not treat an unselected click target as selected", () => {
  const countControls = [
    control(1, "2 Tickets"),
    control(2, "2"),
  ];
  assert.equal(selectedSeatCount({ controls: countControls }), 2);
  assert.equal(findSeatCountControl(countControls, 2)?.id, 2);
  assert.equal(selectedSeatCount({
    controls: [control(3, "", { tag: "input", inputType: "range", value: "2" })],
  }), 2);
  assert.equal(selectedSeatCount({
    controls: [control(5, "2", { selectionState: "selected" })],
  }), 2);

  const afterNoOpClick = [control(4, "Seat AA16", { selected: false })];
  assert.deepEqual(selectedSeatLabels(afterNoOpClick), []);
  assert.equal(requestedSeatCountSatisfied(selectedSeatLabels(afterNoOpClick), 1), false);
});

test("reinspection does not infer an active category from a heading-only snapshot", () => {
  const repeatedSnapshot = {
    controls: [],
    headings: ["₹225 SOFA"],
  };

  assert.equal(getSeatCategoryState(repeatedSnapshot.controls, "Sofa"), "ambiguous");
  assert.equal(getSeatCategoryState(repeatedSnapshot.controls, "Sofa"), "ambiguous");
});
