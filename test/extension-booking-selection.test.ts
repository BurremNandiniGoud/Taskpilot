import test from "node:test";
import assert from "node:assert/strict";
import { findShowtimeOptions } from "../browser-extension/src/shared/showtime-selection.js";
import {
  findBestAdjacentSeatBlock,
  findSeatCategoryOption,
  selectedSeatLabels,
} from "../browser-extension/src/shared/seat-selection.js";
import type { PageControl } from "../browser-extension/src/shared/types.js";

function control(id: number, name: string, options: Partial<PageControl> = {}): PageControl {
  return { id, tag: "button", name, disabled: false, ...options };
}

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
    control(2, "Seat A1"),
    control(3, "Seat A2"),
    control(4, "Seat A3"),
    control(5, "Seat C1"),
    control(6, "Seat C2"),
    control(7, "Seat C3"),
    control(8, "Seat C4", { disabled: true }),
    control(9, "Seat C5"),
    control(10, "Seat E1"),
    control(11, "Seat E2"),
    control(12, "Seat E3"),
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
    control(1, "Seat A1"),
    control(2, "Seat A3"),
  ], 2);
  assert.equal(block, undefined);
});
