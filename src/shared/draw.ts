// What a drawing is made of. The drawer's browser sends these steps to the room, the room
// checks and passes them on, and every browser paints them the same way.

/** The sheet everyone draws on, in its own units (the screen scales it). */
export const W = 800, H = 600;
export const PAPER = "#ffffff";
export const INK = "#22222a";

/** The fixed colours of the palette (the colour wheel adds any other). */
export const PALETTE = [
  "#22222a", "#6b6b76", "#b9b9c2", "#ffffff",
  "#e5484d", "#f08a24", "#f5c518", "#7a4a21",
  "#3fa66a", "#1d7a4c", "#35b5c9", "#3b6fd4",
  "#23358f", "#8e4ec6", "#e667a8", "#f7c8a8",
];
/** The second colour of a two-colour turn is one of these. */
export const DUO = ["#e5484d", "#3b6fd4", "#3fa66a", "#f08a24", "#8e4ec6"];
export const SIZES = [4, 9, 18, 34];

/** Twist turns: how much line the ink lasts for, and how long a stroke stays before it fades. */
export const INK_BUDGET = 3000;
export const FADE_MS = 6500, FADE_TAIL = 1500;

/** Limits of one drawing, so a room can't be flooded. */
export const MAX_OPS = 1500, MAX_NUMS = 80000;

/**
 * One step of a drawing. k: s = freehand stroke (p: x0,y0,x1,y1,…), l = line, r = rectangle,
 * e = ellipse (p: the two corners), f = fill from a point, x = wipe the sheet.
 * t: milliseconds since the turn began (for replays and fading).
 */
export interface Op {
  k: "s" | "l" | "r" | "e" | "f" | "x";
  c: string;
  w: number;
  p: number[];
  t: number;
  /** A freehand line's number, so points sent after it find the line they belong to */
  i?: number;
}

export type TwistId = "line" | "ink" | "fade" | "mirror" | "duo";
export const TWISTS: TwistId[] = ["line", "ink", "fade", "mirror", "duo"];
/** A turn's handicap; c is the second colour of a two-colour turn. */
export interface Twist { id: TwistId; c?: string }

const COLOUR = /^#[0-9a-f]{6}$/;
const coord = (n: unknown, max: number) => Math.max(-40, Math.min(max + 40, Math.round(Number(n))));

/** Points as the room accepts them: whole numbers on (or just off) the sheet, or null. */
export function cleanPts(raw: unknown, max: number): number[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length % 2 || raw.length > max) return null;
  const out: number[] = [];
  for (let i = 0; i < raw.length; i += 2) {
    if (!Number.isFinite(Number(raw[i])) || !Number.isFinite(Number(raw[i + 1]))) return null;
    out.push(coord(raw[i], W), coord(raw[i + 1], H));
  }
  return out;
}

/** A step from a browser, checked; null when it makes no sense. */
export function cleanOp(raw: unknown, t: number): Op | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const k = o.k;
  if (k === "x") return { k, c: "", w: 0, p: [], t };
  if (typeof o.c !== "string" || !COLOUR.test(o.c)) return null;
  if (k === "f") {
    const p = cleanPts(o.p, 2);
    if (!p || p[0] < 0 || p[1] < 0 || p[0] >= W || p[1] >= H) return null;
    return { k, c: o.c, w: 0, p, t };
  }
  const w = Math.round(Number(o.w));
  if (!(w >= 1 && w <= 48)) return null;
  if (k === "s") {
    const p = cleanPts(o.p, 600);
    if (!p) return null;
    const i = Math.round(Number(o.i));
    return i >= 0 && i < 1e9 ? { k, c: o.c, w, p, t, i } : { k, c: o.c, w, p, t };
  }
  if (k === "l" || k === "r" || k === "e") {
    const p = cleanPts(o.p, 4);
    return p && p.length === 4 ? { k, c: o.c, w, p, t } : null;
  }
  return null;
}

/** How much line a step draws (what the ink twist counts). */
export function opLength(op: Op): number {
  const p = op.p;
  if (op.k === "s") {
    let d = 0;
    for (let i = 2; i < p.length; i += 2) d += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    return d;
  }
  if (op.k === "l") return Math.hypot(p[2] - p[0], p[3] - p[1]);
  const a = Math.abs(p[2] - p[0]), b = Math.abs(p[3] - p[1]);
  if (op.k === "r") return 2 * (a + b);
  if (op.k === "e") return Math.PI * (3 * (a + b) / 2 - Math.sqrt((3 * a / 2 + b / 2) * (a / 2 + 3 * b / 2)));
  return 0;
}

/** The line drawn so far, counted from the last wipe. */
export function inkUsed(ops: Op[]): number {
  let d = 0;
  for (const op of ops) d += opLength(op);
  return d;
}

/** May this step be added on a turn with this twist? */
export function twistAllows(twist: Twist | null, ops: Op[], op: Op): boolean {
  if (!twist) return true;
  if (twist.id === "line") return op.k === "s" && ops.length === 0;
  if (twist.id === "ink") return op.k !== "f" && op.k !== "x" && inkUsed(ops) + opLength(op) <= INK_BUDGET + 60;
  if (twist.id === "fade") return op.k !== "f" && op.k !== "x" && op.c !== PAPER;
  if (twist.id === "duo") return op.k === "x" || op.c === INK || op.c === PAPER || op.c === twist.c;
  return true;
}

// Avatars: a small doodle on a 64 x 64 grid, packed into a short text. Each stroke is a colour
// digit, a width digit and two characters per point; strokes are joined with dots.
export const AV = 64;
export const AV_COLOURS = ["#22222a", "#e5484d", "#f08a24", "#f5c518", "#3fa66a", "#3b6fd4", "#8e4ec6", "#e667a8"];
export const AV_WIDTHS = [2.5, 4.5, 7, 11];
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const AV_OK = /^[0-7][0-3](?:[\w-]{2}){1,200}(?:\.[0-7][0-3](?:[\w-]{2}){1,200}){0,39}$/;
export const AV_MAX = 1400;

export interface AvStroke { c: number; w: number; p: number[] }

export function okAvatar(s: unknown): s is string {
  return typeof s === "string" && s.length <= AV_MAX && (s === "" || AV_OK.test(s));
}

export function packAvatar(strokes: AvStroke[]): string {
  const parts: string[] = [];
  for (const s of strokes) {
    if (s.p.length < 2) continue;
    let out = `${s.c}${s.w}`;
    for (let i = 0; i + 1 < s.p.length && i < 400; i += 2) {
      out += B64[Math.max(0, Math.min(63, Math.round(s.p[i])))] + B64[Math.max(0, Math.min(63, Math.round(s.p[i + 1])))];
    }
    parts.push(out);
  }
  let text = parts.slice(0, 40).join(".");
  // Too much doodle for the room: drop the last strokes until it fits.
  while (text.length > AV_MAX && parts.length) { parts.pop(); text = parts.slice(0, 40).join("."); }
  return text;
}

export function unpackAvatar(text: string): AvStroke[] {
  if (!okAvatar(text) || !text) return [];
  return text.split(".").map((part) => {
    const p: number[] = [];
    for (let i = 2; i < part.length; i++) p.push(B64.indexOf(part[i]));
    return { c: Number(part[0]), w: Number(part[1]), p };
  });
}
