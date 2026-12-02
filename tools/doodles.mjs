// Fetches the doodles of the solo run from Google's Quick, Draw! dataset (CC BY 4.0,
// https://github.com/googlecreativelab/quickdraw-dataset) and packs a dozen per category into
// public/doodles/<category>.json. Run: node tools/doodles.mjs
//
// A packed doodle is a text: strokes separated by spaces, each point two characters (x, y) on
// a grid of 91 steps. See src/client/doodle.ts for the reading side.
//
// Of the first few hundred doodles of a category, the most typical ones are taken: they are
// the easiest to recognise.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";

const PER = 12, BYTES = 900000;
const src = readFileSync(new URL("../src/shared/doodles.ts", import.meta.url), "utf8");
const cats = [...src.matchAll(/^\s*\["([^"]+)",/gm)].map((m) => m[1]);
const out = new URL("../public/doodles/", import.meta.url);
mkdirSync(out, { recursive: true });

export const slug = (cat) => cat.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const ch = (v) => { const i = Math.max(0, Math.min(90, Math.round(v * 90 / 255))); return String.fromCharCode(35 + i + (35 + i >= 92 ? 1 : 0)); };

/** A doodle as a coarse, slightly blurred picture of G x G cells (for comparing doodles). */
const G = 14;
function grid(strokes) {
  let maxX = 1, maxY = 1;
  for (const s of strokes) for (let i = 0; i < s[0].length; i++) { maxX = Math.max(maxX, s[0][i]); maxY = Math.max(maxY, s[1][i]); }
  const box = Math.max(maxX, maxY), ox = (box - maxX) / 2, oy = (box - maxY) / 2;
  const g = new Float32Array(G * G);
  const dab = (x, y) => {
    const fx = (x + ox) / box * (G - 1), fy = (y + oy) / box * (G - 1);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = Math.round(fx) + dx, cy = Math.round(fy) + dy;
      if (cx >= 0 && cy >= 0 && cx < G && cy < G) g[cy * G + cx] = Math.max(g[cy * G + cx], dx || dy ? 0.5 : 1);
    }
  };
  for (const s of strokes) {
    for (let i = 0; i < s[0].length; i++) {
      dab(s[0][i], s[1][i]);
      if (!i) continue;
      const n = Math.ceil(Math.hypot(s[0][i] - s[0][i - 1], s[1][i] - s[1][i - 1]) / 8);
      for (let k = 1; k < n; k++) dab(s[0][i - 1] + (s[0][i] - s[0][i - 1]) * k / n, s[1][i - 1] + (s[1][i] - s[1][i - 1]) * k / n);
    }
  }
  return g;
}

async function one(cat) {
  const url = `https://storage.googleapis.com/quickdraw_dataset/full/simplified/${encodeURIComponent(cat)}.ndjson`;
  let text = "";
  for (let tries = 0; tries < 4 && !text; tries++) {
    try {
      const res = await fetch(url, { headers: { Range: `bytes=0-${BYTES}` } });
      if (res.ok) text = await res.text();
    } catch { /* try again */ }
  }
  if (!text) throw new Error(`no data for ${cat}`);
  const lines = text.split("\n").slice(0, -1);
  const good = [];
  for (const line of lines) {
    let d;
    try { d = JSON.parse(line); } catch { continue; }
    if (!d.recognized) continue;
    const strokes = d.drawing, points = strokes.reduce((n, s) => n + s[0].length, 0);
    // Neither a scribble of three points nor a tangle: something drawn with a little care.
    if (strokes.length < 2 || strokes.length > 16 || points < 22 || points > 160) continue;
    good.push({ strokes, points, grid: grid(strokes) });
  }
  // The clearest doodles are the typical ones: those that look most like what everyone drew.
  // Each doodle becomes a coarse picture; the dozen closest to the average picture are taken.
  const mean = new Float32Array(G * G);
  for (const d of good) for (let i = 0; i < mean.length; i++) mean[i] += d.grid[i] / good.length;
  const like = (g) => {
    let dot = 0, a = 0, b = 0;
    for (let i = 0; i < g.length; i++) { dot += g[i] * mean[i]; a += g[i] * g[i]; b += mean[i] * mean[i]; }
    return dot / (Math.sqrt(a * b) || 1);
  };
  for (const d of good) { d.score = like(d.grid); d.ink = d.grid.reduce((n, v) => n + v, 0); }
  // Heavy scribbles cover everything and so resemble anything: only doodles with a usual amount
  // of line are in the running.
  const inks = good.map((d) => d.ink).sort((a, b) => a - b);
  const lo = inks[Math.floor(inks.length * 0.2)], hi = inks[Math.floor(inks.length * 0.7)];
  const usual = good.filter((d) => d.ink >= lo && d.ink <= hi);
  usual.sort((a, b) => b.score - a.score);
  const packed = usual.slice(0, PER).map((d) => d.strokes.map((s) => s[0].map((x, i) => ch(x) + ch(s[1][i])).join("")).join(" "));
  if (packed.length < 6) throw new Error(`too few doodles for ${cat}: ${packed.length}`);
  writeFileSync(new URL(`${slug(cat)}.json`, out), JSON.stringify(packed));
  return packed.join("").length;
}

let total = 0, done = 0;
const queue = [...cats];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let cat; (cat = queue.shift()); ) {
    total += await one(cat);
    if (++done % 40 === 0) console.log(`${done}/${cats.length}`);
  }
}));
// Doodles of kinds that are no longer in the table go.
const wanted = new Set(cats.map((c) => `${slug(c)}.json`));
for (const f of readdirSync(out)) if (!wanted.has(f)) rmSync(new URL(f, out));
console.log(`${cats.length} categories, ${(total / 1024).toFixed(0)} KB`);
