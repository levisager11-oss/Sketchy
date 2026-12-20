// Step 1 of making the matcher (see train.py): fetches the first part of every doodle kind of the
// solo run from Google's Quick, Draw! dataset (CC BY 4.0) into tools/matcher/data/.
// Run: node tools/matcher/fetch.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const src = readFileSync(new URL("../../src/shared/doodles.ts", import.meta.url), "utf8");
const cats = [...src.matchAll(/^\s*\["([^"]+)",/gm)].map((m) => m[1]);
const dir = new URL("data/", import.meta.url);
mkdirSync(dir, { recursive: true });
const slug = (c) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const BYTES = 700000;

let done = 0;
const queue = [...cats];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let cat; (cat = queue.shift()); ) {
    const file = new URL(`${slug(cat)}.json`, dir);
    if (!existsSync(file)) {
      const url = `https://storage.googleapis.com/quickdraw_dataset/full/simplified/${encodeURIComponent(cat)}.ndjson`;
      let text = "";
      for (let t = 0; t < 4 && !text; t++) {
        try {
          const r = await fetch(url, { headers: { Range: `bytes=0-${BYTES}` } });
          if (r.ok) text = await r.text();
        } catch { /* try again */ }
      }
      if (!text) throw new Error(`no data for ${cat}`);
      const out = [];
      for (const line of text.split("\n").slice(0, -1)) {
        try { const d = JSON.parse(line); out.push([d.recognized ? 1 : 0, d.drawing]); } catch { /* cut off */ }
      }
      writeFileSync(file, JSON.stringify(out));
    }
    if (++done % 40 === 0) console.log(`${done}/${cats.length}`);
  }
}));
console.log(`${cats.length} kinds`);
