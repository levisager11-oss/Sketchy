import { describe, expect, it } from "vitest";
import { DOODLES } from "../src/shared/doodles";
import { plan } from "../src/shared/plan";
import { clean, fold } from "../src/shared/text";
import { TOPICS, choices, cleanOwn } from "../src/shared/words";
import { WORDS } from "../src/shared/wordlist";
import { readFileSync } from "node:fs";

const OK_EN = /^[a-z]+(?:[ -][a-z]+){0,2}$/i, OK_DE = /^[a-zäöü]+(?:[ -][a-zäöü]+){0,2}$/i;

describe("the word list", () => {
  it("has ten topics of sixty words", () => {
    expect(TOPICS).toHaveLength(10);
    for (const t of TOPICS) expect(WORDS[t], t).toHaveLength(60);
  });
  it("has only words the built-in keyboard can type, and none twice", () => {
    const en = new Set<string>(), de = new Set<string>();
    for (const t of TOPICS) {
      for (const [e, d, lv] of WORDS[t]) {
        expect(OK_EN.test(e), e).toBe(true);
        expect(OK_DE.test(d), d).toBe(true);
        expect(e.length <= 22 && d.length <= 22, e).toBe(true);
        expect([1, 2, 3]).toContain(lv);
        expect(en.has(fold(e)), `twice: ${e}`).toBe(false);
        expect(de.has(fold(d)), `twice: ${d}`).toBe(false);
        en.add(fold(e)); de.add(fold(d));
        // A word the filter stars out could never be talked about.
        expect(clean(e), e).toBe(true);
        expect(clean(d), d).toBe(true);
      }
    }
  });
});

describe("the doodle table", () => {
  const cats = readFileSync("tools/categories.txt", "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  it("names real categories once, with answers in both languages", () => {
    const seen = new Set<string>();
    expect(DOODLES.length).toBeGreaterThan(280);
    for (const [cat, en, de, tier] of DOODLES) {
      expect(cats, cat).toContain(cat);
      expect(seen.has(cat), cat).toBe(false);
      seen.add(cat);
      expect(en.length && de.length, cat).toBeTruthy();
      expect([1, 2, 3]).toContain(tier);
      for (const a of [...en, ...de]) {
        expect(/^[a-zäöü]+(?:[ -][a-zäöü]+){0,3}$/i.test(a), a).toBe(true);
        expect(clean(a), a).toBe(true);
      }
    }
  });
});

describe("picking words", () => {
  const set = { lang: "en" as const, topics: [...TOPICS], levels: [1, 2, 3], own: [], ownOnly: false };
  it("offers three different words, one of each level", () => {
    for (let i = 0; i < 200; i++) {
      const c = choices(set, []);
      expect(c).toHaveLength(3);
      expect(new Set(c.map((x) => x.w)).size).toBe(3);
      expect(c.map((x) => x.lv)).toEqual([1, 2, 3]);
    }
  });
  it("keeps to the topics, levels and language", () => {
    const c = choices({ ...set, lang: "de", topics: ["animals"], levels: [1] }, []);
    const easy = WORDS.animals.filter((r) => r[2] === 1).map((r) => r[1]);
    for (const x of c) expect(easy).toContain(x.w);
  });
  it("doesn't repeat words until it has to", () => {
    const small = { ...set, topics: ["food"], levels: [1] };
    const used: string[] = [];
    for (let i = 0; i < 8; i++) {
      const c = choices(small, used);
      for (const x of c) expect(used).not.toContain(x.w);
      used.push(...c.map((x) => x.w));
    }
    expect(choices(small, used)).toHaveLength(3);
  });
  it("uses the host's own words", () => {
    const own = cleanOwn(["Uncle Bob", "uncle bob", "x", "the red sofa", "b4d", "Zürich", "Frau Meier", "ski trip", "our cat Momo"]);
    expect(own).toEqual(["Uncle Bob", "the red sofa", "Zürich", "Frau Meier", "ski trip", "our cat Momo"]);
    for (let i = 0; i < 50; i++) {
      for (const x of choices({ ...set, own, ownOnly: true }, [])) expect(own).toContain(x.w);
    }
  });
});

describe("the length of a game", () => {
  it("fits the minutes the host picked", () => {
    for (const minutes of [10, 20, 30]) {
      for (let n = 2; n <= 8; n++) {
        const p = plan(minutes, n);
        expect(p.rounds).toBeGreaterThanOrEqual(1);
        expect(Math.abs(p.est - minutes * 60) / (minutes * 60), `${minutes} min, ${n} players`).toBeLessThan(0.3);
      }
    }
  });
  it("gives a full room one short round at least", () => {
    const p = plan(10, 16);
    expect(p).toMatchObject({ rounds: 1, secs: 45 });
  });
  it("gives more rounds for more time", () => {
    expect(plan(30, 4).rounds).toBeGreaterThan(plan(10, 4).rounds);
  });
});
