// Painting a drawing: every browser turns the same steps into the same picture.
import { FADE_MS, FADE_TAIL, H, Op, PAPER, W } from "../shared/draw";

/** Pixels per unit of the sheet. Fixed, so a fill ends at the same edges for everyone. */
export const SCALE = 1.5;

function prepare(ctx: CanvasRenderingContext2D, op: Op) {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = op.c;
  ctx.fillStyle = op.c;
  ctx.lineWidth = op.w;
}

/** A freehand line from its point number `from` on, rounded through the midpoints. */
function strokeFrom(ctx: CanvasRenderingContext2D, op: Op, from: number) {
  const p = op.p, n = p.length / 2;
  prepare(ctx, op);
  if (n === 1) {
    ctx.beginPath();
    ctx.arc(p[0], p[1], op.w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const start = Math.max(0, Math.min(from, n - 2));
  ctx.beginPath();
  if (start === 0) ctx.moveTo(p[0], p[1]);
  else ctx.moveTo((p[start * 2 - 2] + p[start * 2]) / 2, (p[start * 2 - 1] + p[start * 2 + 1]) / 2);
  for (let i = Math.max(1, start); i < n - 1; i++) {
    ctx.quadraticCurveTo(p[i * 2], p[i * 2 + 1], (p[i * 2] + p[i * 2 + 2]) / 2, (p[i * 2 + 1] + p[i * 2 + 3]) / 2);
  }
  ctx.lineTo(p[n * 2 - 2], p[n * 2 - 1]);
  ctx.stroke();
}

function rgb(c: string): [number, number, number] {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}

/** Fills the area around a point that has (nearly) the colour of that point. */
function flood(ctx: CanvasRenderingContext2D, x: number, y: number, colour: string) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const sx = Math.min(w - 1, Math.max(0, Math.floor(x * SCALE))), sy = Math.min(h - 1, Math.max(0, Math.floor(y * SCALE)));
  const img = ctx.getImageData(0, 0, w, h);
  const px = new Uint32Array(img.data.buffer);
  const target = px[sy * w + sx];
  const [r, g, b] = rgb(colour);
  const paint = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
  if (target === paint) return;
  const tr = target & 255, tg = (target >> 8) & 255, tb = (target >> 16) & 255, TOL = 40;
  const mark = new Uint8Array(w * h);
  const hit = (i: number) => {
    if (mark[i]) return false;
    const v = px[i];
    return Math.abs((v & 255) - tr) <= TOL && Math.abs(((v >> 8) & 255) - tg) <= TOL && Math.abs(((v >> 16) & 255) - tb) <= TOL;
  };
  const stack = [sx, sy];
  while (stack.length) {
    const cy = stack.pop()!;
    let cx = stack.pop()!;
    let i = cy * w + cx;
    if (!hit(i)) continue;
    while (cx > 0 && hit(i - 1)) { cx--; i--; }
    let up = false, down = false;
    for (; cx < w && hit(i); cx++, i++) {
      mark[i] = 1;
      if (cy > 0) {
        const a = hit(i - w);
        if (a && !up) stack.push(cx, cy - 1);
        up = a;
      }
      if (cy < h - 1) {
        const d = hit(i + w);
        if (d && !down) stack.push(cx, cy + 1);
        down = d;
      }
    }
  }
  // One pixel further in every direction, so no pale rim stays along the lines.
  for (let cy = 0, i = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++, i++) {
      if (mark[i] !== 1) continue;
      px[i] = paint;
      if (cx > 0 && !mark[i - 1]) { px[i - 1] = paint; mark[i - 1] = 2; }
      if (cx < w - 1 && !mark[i + 1]) { px[i + 1] = paint; mark[i + 1] = 2; }
      if (cy > 0 && !mark[i - w]) { px[i - w] = paint; mark[i - w] = 2; }
      if (cy < h - 1 && !mark[i + w]) { px[i + w] = paint; mark[i + w] = 2; }
    }
  }
  ctx.putImageData(img, 0, 0);
}

function wipe(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

export function drawOp(ctx: CanvasRenderingContext2D, op: Op) {
  const p = op.p;
  if (op.k === "x") { wipe(ctx); return; }
  if (op.k === "f") { flood(ctx, p[0], p[1], op.c); return; }
  if (op.k === "s") { strokeFrom(ctx, op, 0); return; }
  prepare(ctx, op);
  ctx.beginPath();
  if (op.k === "l") { ctx.moveTo(p[0], p[1]); ctx.lineTo(p[2], p[3]); }
  else if (op.k === "r") ctx.rect(Math.min(p[0], p[2]), Math.min(p[1], p[3]), Math.abs(p[2] - p[0]), Math.abs(p[3] - p[1]));
  else ctx.ellipse((p[0] + p[2]) / 2, (p[1] + p[3]) / 2, Math.abs(p[2] - p[0]) / 2, Math.abs(p[3] - p[1]) / 2, 0, 0, Math.PI * 2);
  ctx.stroke();
}

/** A sheet and the steps drawn on it. */
export class Painter {
  readonly canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  ops: Op[] = [];
  /** On a fading turn: the turn's clock (ms since it began); strokes vanish as it runs. */
  private fade: (() => number) | null = null;
  private raf = 0;

  constructor() {
    this.canvas.width = W * SCALE;
    this.canvas.height = H * SCALE;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
    wipe(this.ctx);
  }

  set(ops: Op[]) {
    this.ops = ops.map((o) => ({ ...o, p: o.p.slice() }));
    this.redraw();
  }

  add(op: Op) {
    this.ops.push(op);
    if (!this.fade) drawOp(this.ctx, op);
  }

  /** More points for the freehand line being drawn. */
  extend(pts: number[]) {
    const op = this.ops[this.ops.length - 1];
    if (!op || op.k !== "s") return;
    const from = op.p.length / 2;
    for (const n of pts) op.p.push(n);
    if (!this.fade) strokeFrom(this.ctx, op, from - 2);
  }

  undo(): Op | undefined {
    const op = this.ops.pop();
    this.redraw();
    return op;
  }

  redraw() {
    wipe(this.ctx);
    let start = 0;
    for (let i = this.ops.length - 1; i >= 0; i--) if (this.ops[i].k === "x") { start = i + 1; break; }
    const now = this.fade ? this.fade() : 0;
    for (let i = start; i < this.ops.length; i++) {
      const op = this.ops[i];
      if (this.fade) {
        const age = now - op.t;
        if (age >= FADE_MS + FADE_TAIL) continue;
        this.ctx.globalAlpha = age <= FADE_MS ? 1 : 1 - (age - FADE_MS) / FADE_TAIL;
      }
      drawOp(this.ctx, op);
    }
    this.ctx.globalAlpha = 1;
  }

  setFade(clock: (() => number) | null) {
    if (!!clock === !!this.fade) { this.fade = clock; return; }
    this.fade = clock;
    cancelAnimationFrame(this.raf);
    if (clock) {
      const loop = () => { this.redraw(); this.raf = requestAnimationFrame(loop); };
      this.raf = requestAnimationFrame(loop);
    } else this.redraw();
  }

  /** The colour under a point of the sheet (for the pipette). */
  colourAt(x: number, y: number): string {
    const d = this.ctx.getImageData(Math.floor(x * SCALE), Math.floor(y * SCALE), 1, 1).data;
    return "#" + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("");
  }
}

/** A finished drawing as a picture. */
export function picture(ops: Op[]): HTMLCanvasElement {
  const p = new Painter();
  p.set(ops);
  return p.canvas;
}

/** Plays a drawing back stroke by stroke. Returns a function that stops it. */
export function replay(p: Painter, ops: Op[], done: () => void): () => void {
  let total = 0;
  for (const op of ops) total += op.k === "s" ? op.p.length / 2 + 4 : 10;
  // Any drawing plays in about ten seconds at most.
  const speed = Math.max(140, total / 10);
  p.setFade(null);
  p.set([]);
  let i = 0, k = 0, budget = 0, last = performance.now(), raf = 0, stopped = false;
  const step = (now: number) => {
    if (stopped) return;
    budget += (now - last) * speed / 1000;
    last = now;
    while (budget >= 1 && i < ops.length) {
      const op = ops[i];
      if (op.k !== "s") { p.add({ ...op, p: op.p.slice() }); i++; budget -= 10; continue; }
      const n = op.p.length / 2;
      if (k === 0) { p.add({ ...op, p: op.p.slice(0, 2) }); k = 1; budget -= 1; continue; }
      const take = Math.min(n - k, Math.floor(budget));
      if (take > 0) { p.extend(op.p.slice(k * 2, (k + take) * 2)); k += take; budget -= take; }
      if (k >= n) { i++; k = 0; budget -= 4; }
    }
    if (i < ops.length) raf = requestAnimationFrame(step);
    else done();
  };
  raf = requestAnimationFrame(step);
  return () => { stopped = true; cancelAnimationFrame(raf); };
}
