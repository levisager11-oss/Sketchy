// The doodles of the solo run: loading them, and drawing one stroke by stroke.
// They come from Google's Quick, Draw! dataset (CC BY 4.0), packed by tools/doodles.mjs.
import { INK } from "../shared/draw";

export const slug = (cat: string) => cat.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const cache = new Map<string, Promise<string[]>>();

/** The packed doodles of a category. */
export function loadDoodles(cat: string): Promise<string[]> {
  let p = cache.get(cat);
  if (!p) {
    p = fetch(`./doodles/${slug(cat)}.json`).then((r) => {
      if (!r.ok) throw new Error("no doodles");
      return r.json() as Promise<string[]>;
    });
    p.catch(() => cache.delete(cat));
    cache.set(cat, p);
  }
  return p;
}

/** A packed doodle as strokes of x, y pairs between 0 and 255. */
export function unpackDoodle(text: string): number[][] {
  return text.split(" ").filter(Boolean).map((part) => {
    const p: number[] = [];
    for (let i = 0; i < part.length; i++) {
      const c = part.charCodeAt(i);
      p.push((c - 35 - (c > 92 ? 1 : 0)) * 255 / 90);
    }
    return p;
  });
}

/** Draws a doodle on a canvas, as far as `progress` (0 to 1) of its points. */
export function drawDoodle(canvas: HTMLCanvasElement, strokes: number[][], progress: number) {
  const ctx = canvas.getContext("2d")!;
  const size = Math.min(canvas.width, canvas.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  let minX = 255, minY = 255, maxX = 0, maxY = 0, total = 0;
  for (const s of strokes) {
    total += s.length / 2;
    for (let i = 0; i < s.length; i += 2) {
      minX = Math.min(minX, s[i]); maxX = Math.max(maxX, s[i]);
      minY = Math.min(minY, s[i + 1]); maxY = Math.max(maxY, s[i + 1]);
    }
  }
  const box = Math.max(maxX - minX, maxY - minY, 1);
  const scale = size * 0.8 / box;
  const ox = (canvas.width - (maxX - minX) * scale) / 2 - minX * scale;
  const oy = (canvas.height - (maxY - minY) * scale) / 2 - minY * scale;
  ctx.setTransform(scale, 0, 0, scale, ox, oy);
  ctx.strokeStyle = INK;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.016 / scale;
  let left = Math.max(0, Math.min(1, progress)) * total;
  for (const s of strokes) {
    if (left <= 0) break;
    const n = Math.min(s.length / 2, Math.ceil(left));
    left -= s.length / 2;
    ctx.beginPath();
    ctx.moveTo(s[0], s[1]);
    for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(s[i * 2], s[i * 2 + 1], (s[i * 2] + s[i * 2 + 2]) / 2, (s[i * 2 + 1] + s[i * 2 + 3]) / 2);
    if (n > 1) ctx.lineTo(s[n * 2 - 2], s[n * 2 - 1]);
    else ctx.lineTo(s[0] + 0.01, s[1]);
    ctx.stroke();
  }
}
