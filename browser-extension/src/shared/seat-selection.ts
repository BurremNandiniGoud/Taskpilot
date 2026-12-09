import type { PageControl } from "./types.js";

export interface SeatOption {
  control: PageControl;
  row: string;
  number: number;
  label: string;
}

function normalized(value: string) {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isInteractive(control: PageControl) {
  return control.tag === "button" || control.role === "button" || control.role === "option";
}

export function parseSeatLabel(name: string): { row: string; number: number; label: string } | undefined {
  const rowFirst = name.match(/\brow\s+([a-z])\s*[,;:-]?\s*seat\s*(\d{1,2})\b/i);
  const seatFirst = name.match(/\bseat\s+([a-z])\s*[- ]?\s*(\d{1,2})\b/i);
  const compact = name.trim().match(/^(?:selected\s+)?([a-z])\s*[- ]?\s*(\d{1,2})(?:\s*\(?\s*(?:selected|available)\s*\)?)?$/i);
  const match = rowFirst || seatFirst || compact;
  if (!match) return undefined;
  const row = (match[1] || "").toUpperCase();
  const number = Number(match[2]);
  if (row < "A" || row > "Z" || number < 1 || number > 99) return undefined;
  return { row, number, label: `${row}${number}` };
}

function isUnavailable(control: PageControl) {
  return control.disabled || /\b(booked|sold|occupied|unavailable|reserved|blocked|not available)\b/i.test(control.name);
}


export function findSeatCategoryOption(controls: PageControl[], category: string) {
  const wanted = normalized(category);

  return controls.find(control =>
    isInteractive(control) &&
    !parseSeatLabel(control.name) &&
    (!control.disabled || control.selected) &&
    normalized(control.name).includes(wanted),
  );
}


export function selectedSeatLabels(controls: PageControl[]) {
  return controls.flatMap(control => {
    const seat = parseSeatLabel(control.name);
    return seat && (control.selected || /\bselected\b/i.test(control.name)) ? [seat.label] : [];
  });
}

export function findBestAdjacentSeatBlock(
  controls: PageControl[],
  ticketCount: number,
  requiredLabels: string[] = [],
): SeatOption[] | undefined {
  const seats = controls.flatMap(control => {
    if (!isInteractive(control)) return [];
    const seat = parseSeatLabel(control.name);
    if (!seat || (isUnavailable(control) && !selectedSeatLabels([control]).length)) return [];
    return [{ control, ...seat }];
  });
  const required = new Set(requiredLabels);
  const rows = new Map<string, SeatOption[]>();
  for (const seat of seats) {
    const row = rows.get(seat.row) || [];
    row.push(seat);
    rows.set(seat.row, row);
  }
  if (required.size > ticketCount || [...required].some(label => !seats.some(seat => seat.label === label))) {
    return undefined;
  }

  const rowCodes = [...rows.keys()].map(row => row.charCodeAt(0));
  if (!rowCodes.length) return undefined;
  const rowCenter = (Math.min(...rowCodes) + Math.max(...rowCodes)) / 2;
  const candidates: Array<{ block: SeatOption[]; score: number }> = [];
  for (const [row, rowSeats] of rows) {
    const ordered = [...new Map(rowSeats.map(seat => [seat.number, seat])).values()]
      .sort((left, right) => left.number - right.number);
    const seatCenter = (ordered[0].number + ordered[ordered.length - 1].number) / 2;
    for (let index = 0; index <= ordered.length - ticketCount; index++) {
      const block = ordered.slice(index, index + ticketCount);
      if (block.some((seat, position) => position > 0 && seat.number !== block[position - 1].number + 1)) continue;
      if ([...required].some(label => !block.some(seat => seat.label === label))) continue;
      const selectedCount = selectedSeatLabels(block.map(seat => seat.control)).length;
      if (selectedCount !== required.size) continue;
      const blockCenter = (block[0].number + block[block.length - 1].number) / 2;
      const rowDistance = Math.abs(row.charCodeAt(0) - rowCenter);
      candidates.push({
        block,
        score: rowDistance * 1000 + Math.abs(blockCenter - seatCenter),
      });
    }
  }
  return candidates.sort((left, right) => left.score - right.score)[0]?.block;
}
