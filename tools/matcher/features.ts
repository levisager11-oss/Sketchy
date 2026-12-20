// Step 2 of making the matcher (see train.py): turns the fetched doodles into the game's own
// features (src/shared/match.ts), so the network learns from exactly what the game will see.
// Run: npx vite-node tools/matcher/features.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { DOODLES } from "../../src/shared/doodles";
import { DIM, features } from "../../src/shared/match";

const TRAIN = 600, TEST = 60;
const here = (f: string) => new URL(f, import.meta.url);
mkdirSync(here("out/"), { recursive: true });
const slug = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-");

// A seeded generator, so the same data gives the same network.
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

type Raw = number[][][];
const flat = (d: Raw) => d.map((s) => { const p: number[] = []; for (let i = 0; i < s[0].length; i++) p.push(s[0][i], s[1][i]); return p; });

/** The same doodle as someone else might have drawn it: turned a little, squeezed, maybe the other way round. */
function vary(strokes: number[][]): number[][] {
  const a = (rnd() - 0.5) * 0.4, sx = 0.85 + rnd() * 0.3, flip = rnd() < 0.5 ? -1 : 1, shear = (rnd() - 0.5) * 0.2;
  const c = Math.cos(a), s = Math.sin(a);
  return strokes.map((p) => {
    const q: number[] = [];
    for (let i = 0; i < p.length; i += 2) {
      const x = (p[i] - 128) * sx * flip, y = p[i + 1] - 128;
      q.push(c * x - s * y + shear * y, s * x + c * y);
    }
    return q;
  });
}

const sets: Record<string, { f: Float32Array[]; y: number[] }> = { train: { f: [], y: [] }, test: { f: [], y: [] }, bad: { f: [], y: [] } };
DOODLES.forEach(([cat], ci) => {
  const all = JSON.parse(readFileSync(here(`data/${slug(cat)}.json`), "utf8")) as [number, Raw][];
  const good = all.filter((d) => d[0]).map((d) => flat(d[1]));
  const bad = all.filter((d) => !d[0]).map((d) => flat(d[1]));
  const testFrom = good.length - TEST;
  for (const d of good.slice(0, Math.min(TRAIN, testFrom))) {
    sets.train.f.push(features(d), features(vary(d)));
    sets.train.y.push(ci, ci);
  }
  for (const d of good.slice(testFrom)) { sets.test.f.push(features(d)); sets.test.y.push(ci); }
  for (const d of bad.slice(0, 30)) { sets.bad.f.push(features(d)); sets.bad.y.push(ci); }
});
for (const [k, s] of Object.entries(sets)) {
  const f = new Float32Array(s.f.length * DIM);
  s.f.forEach((v, i) => f.set(v, i * DIM));
  writeFileSync(here(`out/feat_${k}.f32`), Buffer.from(f.buffer));
  writeFileSync(here(`out/lab_${k}.u16`), Buffer.from(new Uint16Array(s.y).buffer));
  console.log(k, s.y.length);
}
writeFileSync(here("out/dim.txt"), String(DIM));
