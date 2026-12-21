import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DOODLES } from "../src/shared/doodles";
import { TEXTS } from "../src/client/texts";

const toki = JSON.parse(readFileSync("toki.json", "utf8"));
const source = readdirSync("src/client").filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(`src/client/${f}`, "utf8")).join("\n");

describe("what Toki is told about the game", () => {
  it("lists every achievement the game gives, and no other", () => {
    const given = new Set([...source.matchAll(/achievement\("([a-z0-9-]+)"\)/g)].map((m) => m[1]));
    const listed = new Set<string>(toki.achievements.map((a: { id: string }) => a.id));
    expect([...given].sort()).toEqual([...listed].sort());
    for (const a of toki.achievements) {
      expect(a.name.length <= 40 && a.name_de.length <= 40, a.id).toBe(true);
      expect(a.description.length <= 120 && a.description_de.length <= 120, a.id).toBe(true);
    }
  });
  it("has at most 30 achievements, with unique ids", () => {
    const ids = toki.achievements.map((a: { id: string }) => a.id);
    expect(ids.length).toBeLessThanOrEqual(30);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("has the drawing of the day as a day list", () => {
    expect(toki.boards.find((b: { id: string }) => b.id === "daily")?.day_list).toBe(true);
    expect(toki.creations).toBe(true);
  });
  it("sends at most 20 stats moments, all listed in the readme", () => {
    const names = [...new Set([...source.matchAll(/event\("([a-z0-9-]+)"\)/g)].map((m) => m[1]))];
    // The chapters are sent as chapter-<number> (toki.ts).
    names.push("chapter-2", "chapter-3", "chapter-4", "chapter-5", "chapter-6");
    expect(names.length).toBeLessThanOrEqual(20);
    const readme = readFileSync("README.md", "utf8");
    for (const n of names) expect(readme.includes(`\`${n}\``), n).toBe(true);
  });
  it("lists every high-score list the game sends to", () => {
    const sent = new Set([...source.matchAll(/score\?\.\([^,)]+, "([a-z0-9-]+)"\)/g)].map((m) => m[1]));
    const listed = new Set<string>(toki.boards.map((b: { id: string }) => b.id).filter(Boolean));
    expect([...sent].sort()).toEqual([...listed].sort());
  });
});

describe("the texts", () => {
  it("are all there in both languages, with the same blanks", () => {
    const blanks = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
    for (const key of Object.keys(TEXTS.en) as (keyof typeof TEXTS.en)[]) {
      expect(TEXTS.de[key], key).toBeTruthy();
      expect(blanks(TEXTS.de[key]), key).toBe(blanks(TEXTS.en[key]));
    }
  });
  it("write German the Swiss way and with German quotes", () => {
    for (const [key, text] of Object.entries(TEXTS.de)) {
      expect(text.includes("ß"), key).toBe(false);
      expect(/["”]/.test(text), key).toBe(false);
    }
  });
});

describe("the doodles of the solo run", () => {
  it("are there for every category", () => {
    const files = new Set(readdirSync("public/doodles"));
    for (const [cat] of DOODLES) {
      const file = `${cat.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
      expect(files.has(file), cat).toBe(true);
      const list = JSON.parse(readFileSync(`public/doodles/${file}`, "utf8"));
      expect(list.length, cat).toBeGreaterThanOrEqual(6);
    }
  });
});
