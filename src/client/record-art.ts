// Recording mode (see record.ts): the drawings the computer players make. A doodle of the solo
// run becomes what a person would draw: the outline in ink, stroke by stroke, then paint in the
// closed parts. Only loaded in recording mode.
import { H, INK, Op, W } from "../shared/draw";
import { loadDoodles, unpackDoodle } from "./doodle";
import { SCALE, picture } from "./paint";

/** Words a computer player can draw: the colours for its closed parts (largest first) and wrong guesses that fit the shape. */
export const DRAWABLE: Record<string, { c: string[]; d: string[] }> = {
  cat: { c: ["#f08a24", "#f7c8a8"], d: ["fox", "tiger", "owl"] },
  fish: { c: ["#35b5c9", "#f08a24"], d: ["shark", "whale", "boat"] },
  bird: { c: ["#3b6fd4", "#f5c518"], d: ["duck", "plane", "chicken"] },
  pig: { c: ["#e667a8", "#f7c8a8"], d: ["sheep", "cow", "bear"] },
  duck: { c: ["#f5c518", "#f08a24"], d: ["bird", "goose", "swan"] },
  snail: { c: ["#f5c518", "#7a4a21"], d: ["shell", "snake", "spiral"] },
  elephant: { c: ["#b9b9c2", "#f7c8a8"], d: ["mouse", "dog", "rhino"] },
  rabbit: { c: ["#b9b9c2", "#e667a8"], d: ["cat", "mouse", "donkey"] },
  bee: { c: ["#f5c518", "#b9b9c2"], d: ["fly", "wasp", "ant"] },
  butterfly: { c: ["#8e4ec6", "#e667a8", "#35b5c9", "#f5c518"], d: ["moth", "bird", "flower"] },
  apple: { c: ["#e5484d", "#3fa66a"], d: ["cherry", "tomato", "peach"] },
  banana: { c: ["#f5c518"], d: ["moon", "boat", "smile"] },
  pizza: { c: ["#f5c518", "#e5484d", "#e5484d"], d: ["cake", "cheese", "pie"] },
  "ice cream": { c: ["#e667a8", "#f08a24", "#35b5c9"], d: ["cone", "lollipop", "rocket"] },
  carrot: { c: ["#f08a24", "#3fa66a"], d: ["pencil", "rocket", "radish"] },
  strawberry: { c: ["#e5484d", "#3fa66a"], d: ["apple", "cherry", "heart"] },
  hamburger: { c: ["#f08a24", "#7a4a21", "#3fa66a", "#f5c518"], d: ["sandwich", "cake", "bread"] },
  donut: { c: ["#e667a8", "#f7c8a8"], d: ["bagel", "tire", "ring"] },
  mushroom: { c: ["#e5484d", "#f7c8a8"], d: ["umbrella", "tree", "lamp"] },
  house: { c: ["#f5c518", "#e5484d", "#3b6fd4", "#7a4a21"], d: ["barn", "church", "tent"] },
  tree: { c: ["#3fa66a", "#7a4a21"], d: ["broccoli", "bush", "cloud"] },
  flower: { c: ["#e667a8", "#f5c518", "#3fa66a", "#e667a8"], d: ["sun", "star", "daisy"] },
  sun: { c: ["#f5c518"], d: ["flower", "star", "wheel"] },
  cloud: { c: ["#b9b9c2"], d: ["sheep", "smoke", "bush"] },
  rainbow: { c: ["#e5484d", "#f08a24", "#f5c518", "#3fa66a", "#3b6fd4"], d: ["bridge", "arch", "smile"] },
  umbrella: { c: ["#3b6fd4", "#e5484d"], d: ["mushroom", "tent", "lamp"] },
  car: { c: ["#e5484d", "#35b5c9", "#35b5c9"], d: ["bus", "truck", "boat"] },
  bus: { c: ["#f5c518", "#35b5c9", "#35b5c9", "#35b5c9"], d: ["train", "truck", "car"] },
  airplane: { c: ["#b9b9c2", "#3b6fd4"], d: ["bird", "rocket", "shark"] },
  castle: { c: ["#b9b9c2", "#e5484d", "#7a4a21"], d: ["house", "tower", "church"] },
  crown: { c: ["#f5c518", "#e5484d"], d: ["hat", "castle", "fork"] },
  key: { c: ["#f5c518"], d: ["lock", "sword", "spoon"] },
  clock: { c: ["#f5c518", "#f7c8a8"], d: ["plate", "sun", "watch"] },
  cup: { c: ["#35b5c9", "#7a4a21"], d: ["pot", "bucket", "glass"] },
  hat: { c: ["#7a4a21", "#e5484d"], d: ["cap", "crown", "bowl"] },
  guitar: { c: ["#f08a24", "#7a4a21"], d: ["violin", "racket", "bottle"] },
  cactus: { c: ["#3fa66a", "#f08a24"], d: ["tree", "fork", "plant"] },
  "t-shirt": { c: ["#3b6fd4"], d: ["dress", "jacket", "sweater"] },
  candle: { c: ["#e667a8", "#f5c518"], d: ["rocket", "lighthouse", "pen"] },
  giraffe: { c: ["#f5c518", "#f08a24"], d: ["horse", "camel", "deer"] },
  penguin: { c: ["#6b6b76", "#f08a24"], d: ["bird", "owl", "bottle"] },
  sailboat: { c: ["#e5484d", "#7a4a21", "#f5c518"], d: ["ship", "flag", "shark"] },
  watermelon: { c: ["#e5484d", "#3fa66a"], d: ["pizza", "orange", "hat"] },
};

/** A drawing as a person would make it: lines in sheet units (densely spaced points) and the paint afterwards. */
export interface Art {
  word: string;
  lines: number[][];
  fills: { x: number; y: number; c: string }[];
}

/** Points along a line about every `step` units, so it can be drawn out bit by bit. */
function dense(p: number[], step: number): number[] {
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const x0 = p[i - 2], y0 = p[i - 1], x1 = p[i], y1 = p[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 1; k <= n; k++) out.push(Math.round(x0 + (x1 - x0) * k / n), Math.round(y0 + (y1 - y0) * k / n));
  }
  return out;
}

/** A doodle (0..255) laid out in the middle of the sheet. */
function layout(strokes: number[][]): number[][] {
  let minX = 255, minY = 255, maxX = 0, maxY = 0;
  for (const s of strokes) for (let i = 0; i < s.length; i += 2) {
    minX = Math.min(minX, s[i]); maxX = Math.max(maxX, s[i]);
    minY = Math.min(minY, s[i + 1]); maxY = Math.max(maxY, s[i + 1]);
  }
  const k = Math.min(560 / Math.max(1, maxX - minX), 430 / Math.max(1, maxY - minY));
  const ox = W / 2 - (minX + maxX) / 2 * k, oy = H / 2 + 6 - (minY + maxY) / 2 * k;
  return strokes.map((s) => dense(s.map((v, i) => (i % 2 ? oy + v * k : ox + v * k)), 7));
}

export const LINE_W = 9;
const inkOps = (lines: number[][]): Op[] => lines.map((p) => ({ k: "s", c: INK, w: LINE_W, p, t: 0 }));

interface Region { area: number; x: number; y: number }

/** The closed parts of a picture: paper that does not reach the edge, largest first. */
export function regions(canvas: HTMLCanvasElement): Region[] {
  const w = canvas.width, h = canvas.height;
  const d = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const label = new Int32Array(w * h);
  const out: Region[] = [];
  const stack: number[] = [];
  let id = 0;
  const visit = (j: number) => {
    if (label[j] || d[j * 4] < 200 || d[j * 4 + 1] < 200 || d[j * 4 + 2] < 200) return;
    label[j] = id;
    stack.push(j);
  };
  for (let start = 0; start < w * h; start++) {
    if (label[start] || d[start * 4] < 200 || d[start * 4 + 1] < 200 || d[start * 4 + 2] < 200) continue;
    id++;
    let area = 0, sx = 0, sy = 0, edge = false;
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      area++; sx += x; sy += y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    if (edge) continue;
    // A point well inside: the centroid if it lies in the part, else the part's point nearest to it.
    let cx = Math.round(sx / area), cy = Math.round(sy / area);
    if (label[cy * w + cx] !== id) {
      let best = Infinity;
      for (let i = 0; i < w * h; i++) {
        if (label[i] !== id) continue;
        const x = i % w, y = (i - x) / w, dd = (x - sx / area) ** 2 + (y - sy / area) ** 2;
        if (dd < best) { best = dd; cx = x; cy = y; }
      }
    }
    out.push({ area, x: cx, y: cy });
  }
  return out.sort((a, b) => b.area - a.area);
}

/** Is the paper at this point of the sheet closed in (so paint stays inside)? */
export function closedAt(canvas: HTMLCanvasElement, x: number, y: number): boolean {
  const w = canvas.width, h = canvas.height;
  const px = Math.floor(x * SCALE), py = Math.floor(y * SCALE);
  const d = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const white = (i: number) => d[i * 4] > 200 && d[i * 4 + 1] > 200 && d[i * 4 + 2] > 200;
  const startI = py * w + px;
  if (!white(startI)) return false;
  const seen = new Uint8Array(w * h);
  const stack = [startI];
  seen[startI] = 1;
  let n = 0;
  while (stack.length) {
    const i = stack.pop()!, cx = i % w, cy = (i - cx) / w;
    if (cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1) return false;
    if (++n > w * h * 0.45) return false;
    for (const j of [i - 1, i + 1, i - w, i + w]) if (!seen[j] && white(j)) { seen[j] = 1; stack.push(j); }
  }
  return true;
}

export const MIN_AREA = W * H * SCALE * SCALE * 0.0035;

/** Where to paint on the sheet as it is now: the planned point if it is closed in, else the largest closed part still blank. */
export function paintSpot(canvas: HTMLCanvasElement, x: number, y: number): { x: number; y: number } | null {
  if (closedAt(canvas, x, y)) return { x, y };
  const r = regions(canvas).find((g) => g.area >= MIN_AREA);
  return r ? { x: r.x / SCALE, y: r.y / SCALE } : null;
}

/** Plans a drawing of a word: the doodle that leaves the nicest parts to paint, and the paint. */
export async function makeArt(word: string, rnd: () => number): Promise<Art> {
  const list = await loadDoodles(word);
  const colours = DRAWABLE[word]?.c ?? ["#3b6fd4"];
  // Look at a few of the doodles, keep the one with the most to paint (and not too many lines).
  const order = list.map((_, i) => i).sort(() => rnd() - 0.5).slice(0, 6);
  let best: Art | null = null, bestScore = -1;
  for (const i of order) {
    const lines = layout(unpackDoodle(list[i]));
    const parts = regions(picture(inkOps(lines))).filter((r) => r.area >= MIN_AREA).slice(0, colours.length);
    const painted = parts.reduce((a, r) => a + r.area, 0) / (W * H * SCALE * SCALE);
    const score = Math.min(0.35, painted) + Math.min(parts.length, colours.length) * 0.04 - Math.max(0, lines.length - 12) * 0.02 + rnd() * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = { word, lines, fills: parts.map((r, k) => ({ x: r.x / SCALE, y: r.y / SCALE, c: colours[k % colours.length] })) };
    }
  }
  return best!;
}

/** The whole drawing as one single line (the one-line twist): each line joined to the next. */
export function oneLine(art: Art): number[] {
  const out: number[] = [];
  for (const p of art.lines) {
    if (out.length) out.push(...dense([out[out.length - 2], out[out.length - 1], p[0], p[1]], 7).slice(2));
    out.push(...(out.length ? p.slice(2) : p));
  }
  return out;
}
