// Fetches the doodles of the solo run from Google's Quick, Draw! dataset (CC BY 4.0,
// https://github.com/googlecreativelab/quickdraw-dataset) and packs a dozen per category into
// public/doodles/<category>.json. Run: node tools/doodles.mjs
//
// A packed doodle is a text: strokes separated by spaces, each point two characters (x, y) on
// a grid of 91 steps. See src/client/doodle.ts for the reading side.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const PER = 12, BYTES = 700000;
const src = readFileSync(new URL("../src/shared/doodles.ts", import.meta.url), "utf8");
const cats = [...src.matchAll(/^\s*\["([^"]+)",/gm)].map((m) => m[1]);
const out = new URL("../public/doodles/", import.meta.url);
mkdirSync(out, { recursive: true });

export const slug = (cat) => cat.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const ch = (v) => { const i = Math.max(0, Math.min(90, Math.round(v * 90 / 255))); return String.fromCharCode(35 + i + (35 + i >= 92 ? 1 : 0)); };

// The same doodles every run.
let seed = 20261201;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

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
    if (strokes.length < 2 || strokes.length > 14 || points < 22 || points > 130) continue;
    good.push({ strokes, points });
  }
  // Prefer the more detailed half, then pick at random among them.
  good.sort((a, b) => b.points - a.points);
  const pool = good.slice(0, Math.max(PER, Math.floor(good.length * 0.6)));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const packed = pool.slice(0, PER).map((d) => d.strokes.map((s) => s[0].map((x, i) => ch(x) + ch(s[1][i])).join("")).join(" "));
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
console.log(`${cats.length} categories, ${(total / 1024).toFixed(0)} KB`);
