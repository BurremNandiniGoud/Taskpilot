// Geometry and color corroborate a label read from a BookMyShow map. Never
// infer a row letter, price category or seat number from these pixels.
export interface SeatBox {
  x: number;
  y: number;
  width: number;
  height: number;
  state: "available" | "selected";
}

export function readSeatBoxes(image: Pick<ImageData, "data" | "width" | "height">): SeatBox[] {
  const { width, height, data } = image;
  const mask = new Uint8Array(width * height);
  for (let p = 0; p < mask.length; p++) {
    const i = p * 4;
    const g = data[i + 1];
    if (data[i + 3] > 128 && g >= 100 && g - data[i] >= 24 && g - data[i + 2] >= 16) mask[p] = 1;
  }

  // Connected outlines survive antialiasing and fractional browser zoom.
  const boxes: SeatBox[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    stack.push(start);
    mask[start] = 2;
    let left = width, top = height, right = 0, bottom = 0, area = 0;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % width, y = Math.floor(p / width);
      left = Math.min(left,x);
      right = Math.max(right,x);
      top = Math.min(top,y);
      bottom = Math.max(bottom,y);
      area++;
      for (let j = Math.max(0,y-1); j <= Math.min(height-1,y+1); j++) {
        for (let i = Math.max(0,x-1); i <= Math.min(width-1,x+1); i++) {
          const next = j * width + i;
          if (mask[next] === 1) {
            stack.push(next);
            mask[next] = 2;
          }
        }
      }
    }
    const w = right-left+1, h = bottom-top+1;
    if (w < 10 || w > 110 || h < w*0.8 || h > w*1.25 || area < (w+h)*1.25 ||
        !left || !top || right === width-1 || bottom === height-1) continue;
    const midX = Math.floor((left+right)/2), midY = Math.floor((top+bottom)/2);
    if (![midY*width+left, midY*width+right, top*width+midX, bottom*width+midX].every(p => mask[p])) continue;
    const density = area/(w*h);
    if (density > 0.45 && density < 0.66) continue;
    boxes.push({
      x: (left+w/2)/width, y: (top+h/2)/height, width: w/width, height: h/height,
      state: density >= 0.66 ? "selected" : "available",
    });
  }
  if (boxes.length < 4) return [];
  const size = boxes.map(b=>b.width).sort((a,b)=>a-b)[Math.floor(boxes.length/2)];
  const regular = boxes.filter(b=>Math.abs(b.width-size) < size*0.22);
  return regular.length >= 4 ? regular : [];
}

export function matchingBox(boxes: SeatBox[], point: {x:number; y:number}) {
  const hits = boxes.filter(box => Math.abs(box.x-point.x) <= box.width*0.52 &&
    Math.abs(box.y-point.y) <= box.height*0.52);
  return hits.length === 1 ? hits[0] : undefined;
}

// Show the observer the exact centers of plausible groups, without assigning
// identities. Repeated seat numbers and different row offsets are common.
export function groupHints(boxes: SeatBox[], count: number, position?: string | null) {
  if (!boxes.length || !count) return "";
  const rows: SeatBox[][] = [];
  for (const seat of [...boxes].sort((a,b)=>a.y-b.y)) {
    const last = rows.at(-1);
    if (!last || Math.abs(last[0].y-seat.y) > seat.height*0.35) rows.push([seat]);
    else last.push(seat);
  }
  const target = position === "Left" ? 0 : position === "Right" ? 1 : 0.5;
  const hints: string[] = [];
  for (const row of rows) {
    row.sort((a,b)=>a.x-b.x);
    const options = row.map((_,i)=>row.slice(i,i+count)).filter(block =>
      block.length === count && block.every((seat,i) => seat.state === "available" &&
        (!i || seat.x-block[i-1].x <= seat.width*1.6)));
    const score = (group: SeatBox[]) => Math.abs((group[0].x+group[count-1].x)/2-target);
    const group = options.sort((a,b)=>score(a)-score(b))[0];
    const selected = row.filter(seat => seat.state === "selected");
    if (!group && !selected.length) continue;
    hints.push("y=" + row[0].y.toFixed(4) + " x=" +
      [...(group || []), ...selected].map(s=>s.x.toFixed(4)).join(","));
  }
  return hints.length ? "Measured box centers for candidate groups and selections, across all categories. Use the coordinates for matching boxes only after verifying the category, row, number and state from the image. " + hints.slice(0,80).join(" / ") : "";
}
