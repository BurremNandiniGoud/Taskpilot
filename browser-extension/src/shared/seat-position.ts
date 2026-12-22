export const seatPositions = ["Best available", "Center", "Left", "Right", "Front", "Back"] as const;
export type ScreenEdge = "top" | "bottom" | "unknown";

export function parseSeatPosition(answer:string, count:number):string | undefined {
  if (!Number.isInteger(count) || count < 1 || count > 10) return;
  const text = answer.trim().toLowerCase().replace(/\s+/g," ");
  if (/^(?:best(?: available)?|any(?:where)?|no preference|adjacent)(?: seats?)?$/.test(text)) return "Best available";
  const position = text.replace(/^(?:the |on the |in the )/,"").replace(/ (?:side|row|seats?)$/,"")
    .replace(/^(?:centre|middle)$/,"center").replace(/^(?:rear|last)$/,"back").replace(/^first$/,"front");
  const option = seatPositions.find(value=>value.toLowerCase()===position);
  if (option) return option;
  const row = text.match(/^(?:row\s+([a-z]{1,3})|([a-z]{1,3})\s+row)$/);
  if (row) return "Row "+(row[1] || row[2]).toUpperCase();

  const labels = text.replace(/^seats?\s+/,"").replace(/\s*(?:,|&|\band\b)\s*/g," ").split(" ");
  if (labels.length !== count) return;
  const parts = labels.map(label=>/^([a-z]{1,3})-?(\d{1,3})$/i.exec(label));
  const first = parts[0];
  if (!first || parts.some(part=>!part || part[1] !== first[1])) return;
  const numbers = parts.map(part=>Number(part![2])).sort((a,b)=>a-b);
  if (!numbers[0] || numbers.some((n,i)=>n !== numbers[0]+i)) return;
  return numbers.map(n=>first[1].toUpperCase()+n).join(", ");
}

// Extract only explicit instructions. Words in movie titles or inferred model
// preferences must not silently choose where the user sits.
export function explicitSeatPosition(prompt:string, count:number | null) {
  if (!count || /\b(?:no|not|never|avoid|except|without|don['’]t)\b/i.test(prompt)) return null;
  const positions = new Set<string>();
  for (const match of prompt.matchAll(/\b(?:seats?\s+(?:in |on )?(?:the )?)?(row\s+[a-z]{1,3}|(?:front|back|rear|first|last|middle|center|centre|left|right|best available) (?:row|side|seats?)|seats? (?:in |on )?(?:the )?(?:middle|center|centre|left|right|front|back)|seats? [a-z]{1,3}\d{1,3}(?:(?:,\s*|\s+(?:and\s+)?)[a-z]{1,3}\d{1,3})*)\b/gi)) {
    const value = parseSeatPosition(match[1].replace(/^seats? /i,""),count);
    if (!value) return null;
    positions.add(value);
  }
  return positions.size === 1 ? [...positions][0] : null;
}

type Point = {row:string;number:number;x?:number;y?:number};
export function preferredBlock<T extends Point>(
  blocks:T[][], layout:Point[], preference?:string|null, screen:ScreenEdge="unknown",
): T[] | undefined {
  if (!blocks.length) return;
  if (!preference || preference === "Best available") return blocks[0];
  if (preference.startsWith("Row ")) return blocks.find(block=>block[0].row===preference.slice(4));
  if (!seatPositions.some(value=>value===preference))
    return blocks.find(block=>block.map(s=>s.row+s.number).join(", ")===preference);

  const vertical = preference==="Front" || preference==="Back";
  if (vertical && screen==="unknown") return;
  const axis = vertical ? "y" : "x";
  const coordinates = layout.map(s=>s[axis]).filter((v):v is number=>v!==undefined && Number.isFinite(v));
  if (!coordinates.length) return;
  const low = Math.min(...coordinates);
  const high = Math.max(...coordinates);
  const center = (low+high)/2;
  const towardLow = vertical ? (screen==="top")===(preference==="Front") : preference==="Left";
  const target = preference==="Center" ? center : towardLow ? low : high;
  let best:T[]|undefined;
  let distance = Infinity;
  // Blocks arrive in the existing adjacency/center preference order for ties.
  for (const block of blocks) {
    if (block.some(s=>s[axis]===undefined)) continue;
    const mid = block.reduce((sum,s)=>sum+s[axis]!,0)/block.length;
    if (preference!=="Center" && (towardLow ? mid>=center : mid<=center)) continue;
    if (Math.abs(mid-target)<distance) {
      best=block;
      distance=Math.abs(mid-target);
    }
  }
  return best;
}
