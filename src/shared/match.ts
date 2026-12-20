// The game's own eye for drawings: how much a drawing looks like each of the doodle kinds of the
// solo run. No service is asked; everything happens on the device.
//
// A drawing becomes a small picture of where its lines run and in which direction (four
// directions on a coarse grid, and again on a coarser one). A small network, learned from the
// doodles of Google's Quick, Draw! dataset (CC BY 4.0) by tools/matcher/train.py, turns that into a
// score for each kind. The weights are in public/matcher.bin.

import { DOODLES } from "./doodles";
import { H, Op, W } from "./draw";
import { fold } from "./text";

/** Cells per side of the fine and the coarse grid, and the four directions of a line. */
const GRIDS = [8, 4];
const DIRS = 4;
export const DIM = GRIDS.reduce((n, g) => n + g * g * DIRS, 0);

/**
 * The features of a drawing: strokes as [x0, y0, x1, y1, …] in any units (only the shape
 * counts: where it is drawn and how big doesn't matter).
 */
export function features(strokes: number[][]): Float32Array {
  const out = new Float32Array(DIM);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of strokes) {
    for (let i = 0; i + 1 < s.length; i += 2) {
      if (s[i] < minX) minX = s[i];
      if (s[i] > maxX) maxX = s[i];
      if (s[i + 1] < minY) minY = s[i + 1];
      if (s[i + 1] > maxY) maxY = s[i + 1];
    }
  }
  const box = Math.max(maxX - minX, maxY - minY);
  if (!(box > 0)) return out;
  // The drawing fills a square of side 1, its shorter side in the middle.
  const k = 1 / box, ox = (1 - (maxX - minX) * k) / 2 - minX * k, oy = (1 - (maxY - minY) * k) / 2 - minY * k;
  let base = 0;
  for (const g of GRIDS) {
    const plane = g * g;
    const add = (x: number, y: number, d: number, w: number) => {
      // Spread over the four nearest cell centres.
      const fx = x * g - 0.5, fy = y * g - 0.5;
      const cx = Math.floor(fx), cy = Math.floor(fy), ax = fx - cx, ay = fy - cy;
      for (let j = 0; j < 2; j++) {
        const yy = cy + j;
        if (yy < 0 || yy >= g) continue;
        const wy = j ? ay : 1 - ay;
        for (let i = 0; i < 2; i++) {
          const xx = cx + i;
          if (xx < 0 || xx >= g) continue;
          out[base + d * plane + yy * g + xx] += w * wy * (i ? ax : 1 - ax);
        }
      }
    };
    for (const s of strokes) {
      const n = s.length >> 1;
      if (n === 1) {
        // A dot: a little of every direction.
        const x = s[0] * k + ox, y = s[1] * k + oy;
        for (let d = 0; d < DIRS; d++) add(x, y, d, 0.01);
        continue;
      }
      for (let p = 0; p + 1 < n; p++) {
        const x0 = s[p * 2] * k + ox, y0 = s[p * 2 + 1] * k + oy, x1 = s[p * 2 + 2] * k + ox, y1 = s[p * 2 + 3] * k + oy;
        const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
        if (len < 1e-6) continue;
        // The direction, without its sense (a line drawn up is the same as one drawn down).
        let a = Math.atan2(dy, dx);
        if (a < 0) a += Math.PI;
        const b = (a / Math.PI) * DIRS, b0 = Math.floor(b) % DIRS, b1 = (b0 + 1) % DIRS, f = b - Math.floor(b);
        const steps = Math.max(1, Math.ceil(len * g * 2));
        const w = len / steps;
        for (let t = 0; t < steps; t++) {
          const u = (t + 0.5) / steps, x = x0 + dx * u, y = y0 + dy * u;
          add(x, y, b0, w * (1 - f));
          add(x, y, b1, w * f);
        }
      }
    }
    // Soften each direction's picture a little, so a line a cell off still counts.
    const tmp = new Float32Array(plane);
    for (let d = 0; d < DIRS; d++) {
      const o = base + d * plane;
      for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) {
        let v = out[o + y * g + x] * 2, n = 2;
        if (x > 0) { v += out[o + y * g + x - 1]; n++; }
        if (x < g - 1) { v += out[o + y * g + x + 1]; n++; }
        tmp[y * g + x] = v / n;
      }
      for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) {
        let v = tmp[y * g + x] * 2, n = 2;
        if (y > 0) { v += tmp[(y - 1) * g + x]; n++; }
        if (y < g - 1) { v += tmp[(y + 1) * g + x]; n++; }
        out[o + y * g + x] = v / n;
      }
    }
    base += plane * DIRS;
  }
  // Square roots, so a long line doesn't drown out the small ones, then length 1.
  let sum = 0;
  for (let i = 0; i < DIM; i++) { out[i] = Math.sqrt(out[i]); sum += out[i] * out[i]; }
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < DIM; i++) out[i] /= norm;
  return out;
}

// ----- the network -----


/** For each doodle kind, the kinds that share an answer with it (a mug is also a cup): these count as one. */
export const KIN: number[][] = (() => {
  const answers = DOODLES.map((r) => new Set([...r[1].map(fold), ...r[2].map((w) => `de:${fold(w)}`)]));
  return answers.map((a) => answers.flatMap((b, j) => ([...a].some((w) => b.has(w)) ? [j] : [])));
})();

/** The doodle kind of a Quick Draw category name, or -1. */
export const kindOf = (cat: string) => DOODLES.findIndex((r) => r[0] === cat);

export class Matcher {
  private d: number; private h: number; readonly c: number;
  private s1: Float32Array; private b1: Float32Array; private s2: Float32Array; private b2: Float32Array;
  private w1: Int8Array; private w2: Int8Array;

  /** The weights as tools/matcher/train.py writes them (public/matcher.bin). */
  constructor(buf: ArrayBuffer) {
    const head = new Uint8Array(buf, 0, 4);
    if (String.fromCharCode(...head) !== "SKM1") throw new Error("not a matcher");
    const n = new Uint16Array(buf, 4, 4);
    this.d = n[0]; this.h = n[1]; this.c = n[2];
    if (this.d !== DIM || this.c !== DOODLES.length) throw new Error("matcher doesn't fit");
    let at = 12;
    const floats = (k: number) => { const a = new Float32Array(buf.slice(at, at + k * 4)); at += k * 4; return a; };
    this.s1 = floats(this.h); this.b1 = floats(this.h); this.s2 = floats(this.c); this.b2 = floats(this.c);
    this.w1 = new Int8Array(buf, at, this.d * this.h); at += this.d * this.h;
    this.w2 = new Int8Array(buf, at, this.h * this.c);
  }

  /** How likely the drawing is each doodle kind (they add up to 1). */
  probs(strokes: number[][]): Float32Array {
    const { d, h, c, w1, w2 } = this;
    const x = features(strokes), k = Math.sqrt(d);
    const hid = new Float32Array(h);
    for (let i = 0; i < d; i++) {
      const v = x[i] * k;
      if (!v) continue;
      const row = i * h;
      for (let j = 0; j < h; j++) hid[j] += v * w1[row + j];
    }
    for (let j = 0; j < h; j++) hid[j] = Math.max(0, hid[j] * this.s1[j] + this.b1[j]);
    const z = new Float32Array(c);
    for (let j = 0; j < h; j++) {
      const v = hid[j];
      if (!v) continue;
      const row = j * c;
      for (let i = 0; i < c; i++) z[i] += v * w2[row + i];
    }
    let max = -Infinity;
    for (let i = 0; i < c; i++) { z[i] = z[i] * this.s2[i] + this.b2[i]; if (z[i] > max) max = z[i]; }
    let sum = 0;
    for (let i = 0; i < c; i++) { z[i] = Math.exp(z[i] - max); sum += z[i]; }
    for (let i = 0; i < c; i++) z[i] /= sum;
    return z;
  }
}

export interface Verdict {
  /** How sure the matcher is that it is the asked kind (0 to 1) */
  p: number;
  /** How many other kinds it looks more like (0: the matcher's first thought) */
  rank: number;
  /** What the matcher sees most, best first, look-alikes only once */
  top: number[];
}

/** What the matcher makes of a drawing that should be the kind `target`. */
export function verdict(probs: Float32Array, target: number): Verdict {
  const kin = new Set(KIN[target] ?? [target]);
  let p = 0;
  for (const j of kin) p = Math.max(p, probs[j]);
  let rank = 0;
  for (let i = 0; i < probs.length; i++) if (!kin.has(i) && probs[i] > p) rank++;
  const order = Array.from(probs.keys()).sort((a, b) => probs[b] - probs[a]);
  const top: number[] = [], seen = new Set<number>();
  for (const i of order) {
    if (seen.has(i)) continue;
    for (const j of KIN[i]) seen.add(j);
    top.push(kin.has(i) ? target : i);
    if (top.length >= 3) break;
  }
  return { p, rank, top };
}

/**
 * The lines of a drawing as the matcher reads them (fills and colours don't count; boxes and
 * circles become their outlines). flip: turned upside down first.
 */
export function opStrokes(ops: Op[], flip = false): number[][] {
  let out: number[][] = [];
  const f = (x: number, y: number) => (flip ? [W - x, H - y] : [x, y]);
  for (const op of ops) {
    const p = op.p;
    if (op.k === "x") { out = []; continue; }
    if (op.k === "s") {
      const s: number[] = [];
      for (let i = 0; i + 1 < p.length; i += 2) s.push(...f(p[i], p[i + 1]));
      out.push(s);
    } else if (op.k === "l") out.push([...f(p[0], p[1]), ...f(p[2], p[3])]);
    else if (op.k === "r") out.push([...f(p[0], p[1]), ...f(p[2], p[1]), ...f(p[2], p[3]), ...f(p[0], p[3]), ...f(p[0], p[1])]);
    else if (op.k === "e") {
      const cx = (p[0] + p[2]) / 2, cy = (p[1] + p[3]) / 2, rx = Math.abs(p[2] - p[0]) / 2, ry = Math.abs(p[3] - p[1]) / 2;
      const s: number[] = [];
      for (let i = 0; i <= 24; i++) s.push(...f(cx + rx * Math.cos(i * Math.PI / 12), cy + ry * Math.sin(i * Math.PI / 12)));
      out.push(s);
    }
  }
  return out;
}
