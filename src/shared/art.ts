// A drawing as it is published on Toki (a "creation"): a short text that rebuilds it, with the
// word it shows. Drawings of other players are read with care: every step is checked as the
// room checks it, words go through the bad-word filter.
import { DOODLES } from "./doodles";
import { MAX_OPS, Op, cleanOp } from "./draw";
import { clean, close, fold, same, tidy } from "./text";
import { WORDS } from "./wordlist";

/** Toki keeps at most 100 000 characters; a drawing is made smaller until it fits under this. */
export const ART_MAX = 90000;
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** A coordinate (-40 to 840) as two characters. */
const enc = (v: number) => { const x = Math.max(0, Math.min(4095, Math.round(v) + 64)); return B64[x >> 6] + B64[x & 63]; };
const dec = (s: string, i: number) => {
  const a = B64.indexOf(s[i]), b = B64.indexOf(s[i + 1]);
  return a < 0 || b < 0 ? NaN : a * 64 + b - 64;
};

export interface Art {
  /** The word: English (or the only one) first, then German */
  words: string[];
  /** The doodle kind (a Quick Draw category) when the matcher knows the word, else "" */
  kind: string;
  /** The rule it was drawn under ("" in a room) */
  rule: string;
  ops: Op[];
}

/** A step as text: kind, colour, width, points. */
function packOp(op: Op): string {
  if (op.k === "x") return "x";
  const pts = op.p.map(enc).join("");
  if (op.k === "f") return `f${op.c.slice(1)}${pts}`;
  return `${op.k}${op.c.slice(1)}${B64[Math.max(1, Math.min(48, op.w))]}${pts}`;
}

function unpackOp(s: string, t: number): Op[] {
  const k = s[0];
  if (k === "x") return [cleanOp({ k }, t)!];
  const c = `#${s.slice(1, 7)}`;
  const at = k === "f" ? 7 : 8;
  const w = k === "f" ? 0 : B64.indexOf(s[7]);
  const p: number[] = [];
  for (let i = at; i + 1 < s.length; i += 2) p.push(dec(s, i));
  // A long line goes in pieces, as the room sends it (a step holds at most 300 points).
  const out: Op[] = [];
  const step = k === "s" ? 598 : p.length || 2;
  for (let i = 0; i === 0 || i + 2 < p.length; i += step) {
    const op = cleanOp({ k, c, w, p: p.slice(i, i + step + 2) }, t);
    if (op) out.push(op);
  }
  return out;
}

/** Fewer points on a line where it hardly bends (Ramer-Douglas-Peucker). */
function simplify(p: number[], eps: number): number[] {
  const n = p.length / 2;
  if (n <= 2) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a * 2], ay = p[a * 2 + 1], bx = p[b * 2], by = p[b * 2 + 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let far = -1, dist = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - p[i * 2 + 1]) - (ax - p[i * 2]) * (by - ay)) / len;
      if (d > dist) { dist = d; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}

/** The drawing as Toki keeps it; "" if it can't be made small enough. */
export function encodeArt(art: Art): string {
  // Only what is still on the sheet: from the last wipe on.
  let from = 0;
  art.ops.forEach((op, i) => { if (op.k === "x") from = i + 1; });
  let ops = art.ops.slice(from);
  const text = () => JSON.stringify({ v: 1, w: art.words, k: art.kind, r: art.rule, d: ops.map(packOp).join(".") });
  // Fewer points where a line hardly bends; if that isn't enough, every second point, and so on.
  for (let eps = 0; eps <= 8; eps = eps ? eps * 2 : 0.75) {
    if (eps) ops = ops.map((op) => (op.k === "s" ? { ...op, p: simplify(op.p, eps) } : op));
    const out = text();
    if (out.length <= ART_MAX) return out;
  }
  for (let k = 0; k < 6; k++) {
    ops = ops.map((op) => (op.k === "s" ? { ...op, p: op.p.filter((_, i) => i % 4 < 2 || i >= op.p.length - 2) } : op));
    const out = text();
    if (out.length <= ART_MAX) return out;
  }
  return "";
}

/** A published drawing, read and checked; null if it isn't one. */
export function decodeArt(text: unknown): Art | null {
  if (typeof text !== "string" || text.length > 100000) return null;
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== "object" || raw.v !== 1 || typeof raw.d !== "string") return null;
  const words = (Array.isArray(raw.w) ? raw.w : []).slice(0, 2).map((w) => tidy(w, 40)).filter((w) => w && clean(w));
  if (!words.length) return null;
  const kind = typeof raw.k === "string" && DOODLES.some((r) => r[0] === raw.k) ? raw.k : "";
  const rule = typeof raw.r === "string" && /^[a-z]{1,12}$/.test(raw.r) ? raw.r : "";
  const ops: Op[] = [];
  for (const part of raw.d.split(".")) {
    if (!part) continue;
    ops.push(...unpackOp(part, ops.length * 40));
    if (ops.length >= MAX_OPS) break;
  }
  return ops.length ? { words, kind, rule, ops: ops.slice(0, MAX_OPS) } : null;
}

/** Every answer that counts for a drawing, in both languages. */
export function artAnswers(art: Art): string[] {
  const row = DOODLES.find((r) => r[0] === art.kind);
  return [...art.words, ...(row ? [...row[1], ...row[2]] : [])];
}

/** The word to show, in the player's language. */
export function artWord(art: Art, lang: "en" | "de"): string {
  const row = DOODLES.find((r) => r[0] === art.kind);
  if (row) return (lang === "de" ? row[2] : row[1])[0];
  return (lang === "de" && art.words[1]) || art.words[0];
}

/** Is this guess right? A slip of the finger in a longer word still counts. */
export function guessArt(art: Art, text: string): boolean {
  return artAnswers(art).some((w) => same(text, w) || (fold(w).length >= 5 && close(text, w)));
}

/** A room's word in both languages (when it is one of the game's), and its doodle kind if the matcher knows it. */
export function roomWord(word: string, lang: "en" | "de"): { words: string[]; kind: string } {
  const f = fold(word);
  const row = Object.values(WORDS).flat().find((r) => fold(lang === "de" ? r[1] : r[0]) === f);
  const words = row ? [row[0], row[1]] : [word];
  const kind = DOODLES.find((d) => d[1].some((w) => fold(w) === fold(words[0])) || (row && d[2].some((w) => fold(w) === fold(row[1]))))?.[0] ?? "";
  return { words, kind };
}
