import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALL, CHAPTERS, DAILY_WORDS, MAX_STARS, RULE_IDS, rulesOf, challengeOpen, dailyPlan, dayNumber, knownKind, nextChallenge, pointsFor, starsFor } from "../src/shared/challenges";
import { DOODLES } from "../src/shared/doodles";
import { Matcher, kindOf, opStrokes, verdict } from "../src/shared/match";
import { TEXTS } from "../src/client/texts";

const slug = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const unpack = (t: string) => t.split(" ").filter(Boolean).map((part) => {
  const p: number[] = [];
  for (let i = 0; i < part.length; i++) { const c = part.charCodeAt(i); p.push((c - 35 - (c > 92 ? 1 : 0)) * 255 / 90); }
  return p;
});
const buf = readFileSync("public/matcher.bin");
const matcher = new Matcher(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

describe("the path of challenges", () => {
  it("has six chapters of six, with unique ids and words the matcher knows", () => {
    expect(CHAPTERS.length).toBe(6);
    for (const ch of CHAPTERS) expect(ch.list.length).toBe(6);
    expect(new Set(ALL.map((c) => c.id)).size).toBe(ALL.length);
    expect(new Set(ALL.map((c) => c.cat)).size).toBe(ALL.length);
    for (const c of ALL) expect(knownKind(c.cat), c.cat).toBe(true);
    expect(MAX_STARS).toBe(108);
  });
  it("opens chapters with stars that can be earned before them", () => {
    CHAPTERS.forEach((ch, i) => {
      expect(ch.need).toBeLessThanOrEqual(i * 18 * 0.7);
      if (i) expect(ch.need).toBeGreaterThan(CHAPTERS[i - 1].need);
    });
  });
  it("makes the sixth chapter of two rules each, that go together", () => {
    const six = CHAPTERS[5];
    expect(six.need).toBe(60);
    for (const c of six.list) {
      expect(c.and, c.cat).toBeTruthy();
      expect(c.and).not.toBe(c.rule);
      expect(rulesOf(c).includes("free")).toBe(false);
    }
    // Only one of these can be a twist other than the mirror, and a line rule needs a pen to draw with.
    const twisty = (r: string) => ["ink", "fade"].includes(r);
    for (const c of six.list) expect(rulesOf(c).filter(twisty).length, c.cat).toBeLessThanOrEqual(1);
    expect(starsFor(2, ["mirror", "quick"])).toBe(3);
    expect(starsFor(3, ["mirror", "quick"]) >= starsFor(3, "mirror")).toBe(true);
  });
  it("opens challenges one after another, and leads the start button to the next one", () => {
    expect(nextChallenge({}).id).toBe("1-1");
    expect(challengeOpen({}, ALL[1])).toBe(false);
    expect(challengeOpen({ "1-1": { s: 1, p: 300 } }, ALL[1])).toBe(true);
    // Three tries without a star also open the next one.
    expect(challengeOpen({ "1-1": { s: 0, p: 0, n: 3 } }, ALL[1])).toBe(true);
    expect(nextChallenge({ "1-1": { s: 2, p: 600 } }).id).toBe("1-2");
    expect(challengeOpen({ "1-1": { s: 3, p: 900 } }, CHAPTERS[1].list[0])).toBe(false);
    const eight = Object.fromEntries(CHAPTERS[0].list.slice(0, 3).map((c) => [c.id, { s: 3, p: 900 }]));
    expect(challengeOpen(eight, CHAPTERS[1].list[0])).toBe(true);
  });
  it("gives stars by how high the word is on the matcher's list, more easily under hard rules", () => {
    for (const r of RULE_IDS) {
      let last = 3;
      for (let rank = 0; rank < 40; rank++) {
        const s = starsFor(rank, r);
        expect(s).toBeLessThanOrEqual(last);
        last = s;
      }
      expect(starsFor(0, r)).toBe(3);
      expect(starsFor(39, r)).toBe(0);
    }
    expect(starsFor(1, "free")).toBe(2);
    expect(starsFor(1, "blind")).toBe(3);
    // 3 stars for the first guess, 2 in the first five, 1 in the first fifteen; hard rules allow more.
    expect([0, 1, 4, 5, 14, 15].map((r) => starsFor(r, "free"))).toEqual([3, 2, 2, 1, 1, 0]);
    expect([1, 4, 6, 7, 19, 20].map((r) => starsFor(r, "line"))).toEqual([3, 2, 2, 1, 1, 0]);
    expect(starsFor(3, ["fade", "shapes"])).toBe(3);
    expect(starsFor(0, "free", 0.0001)).toBe(0);
    expect(pointsFor(1, 0, 1)).toBe(1000);
    expect(pointsFor(0.5, 2, 1)).toBe(350);
  });
  it("has a name and a how-to for every rule and chapter in both languages", () => {
    for (const r of RULE_IDS) for (const k of [`rule.${r}.name`, `rule.${r}.how`]) {
      expect(TEXTS.en[k as keyof typeof TEXTS.en], k).toBeTruthy();
      expect(TEXTS.de[k as keyof typeof TEXTS.en], k).toBeTruthy();
    }
    for (const ch of CHAPTERS) expect(TEXTS.de[`ch.c${ch.id}` as keyof typeof TEXTS.en]).toBeTruthy();
  });
});

describe("the drawing of the day", () => {
  it("is the same for everyone on a day, changes at midnight UTC and never repeats a word the next day", () => {
    expect(dailyPlan(20000)).toEqual(dailyPlan(20000));
    expect(dayNumber(Date.UTC(2026, 11, 20, 23, 59))).toBe(dayNumber(Date.UTC(2026, 11, 20, 0, 0)));
    expect(dayNumber(Date.UTC(2026, 11, 21, 0, 0))).toBe(dayNumber(Date.UTC(2026, 11, 20, 0, 0)) + 1);
    const seen = new Set<string>();
    for (let n = 20000; n < 21500; n++) {
      const a = dailyPlan(n), b = dailyPlan(n + 1);
      expect(a.cat === b.cat, `day ${n}`).toBe(false);
      seen.add(a.cat);
    }
    expect(seen.size).toBeGreaterThan(DAILY_WORDS.length * 0.9);
    for (const w of DAILY_WORDS) expect(knownKind(w), w).toBe(true);
  });
});

describe("the matcher", () => {
  it("recognises the solo run's doodles of the path's and the day's words", () => {
    const words = [...new Set([...ALL.map((c) => c.cat), ...DAILY_WORDS])];
    let stars = 0, n = 0;
    for (const w of words) {
      const list = JSON.parse(readFileSync(`public/doodles/${slug(w)}.json`, "utf8")) as string[];
      let mine = 0;
      for (const d of list) {
        const v = verdict(matcher.probs(unpack(d)), kindOf(w));
        mine += starsFor(v.rank, "free", v.p);
      }
      expect(mine / list.length, w).toBeGreaterThanOrEqual(1.8);
      stars += mine; n += list.length;
    }
    expect(stars / n).toBeGreaterThan(2.6);
  });
  it("counts look-alikes as the same (a mug is also a cup)", () => {
    const mug = kindOf("mug"), cup = kindOf("coffee cup");
    const doodle = unpack(JSON.parse(readFileSync("public/doodles/coffee-cup.json", "utf8"))[0]);
    expect(verdict(matcher.probs(doodle), mug).rank).toBe(verdict(matcher.probs(doodle), cup).rank);
  });
  it("doesn't care where on the sheet or how big something is drawn", () => {
    const d = unpack(JSON.parse(readFileSync("public/doodles/apple.json", "utf8"))[0]);
    const a = matcher.probs(d), b = matcher.probs(d.map((s) => s.map((v, i) => (i % 2 ? v * 0.5 + 300 : v * 0.5 + 40))));
    for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(1e-4);
  });
  it("reads boxes, circles and lines, and turns an upside-down drawing round", () => {
    const s = opStrokes([
      { k: "s", c: "#22222a", w: 9, p: [10, 10, 20, 20], t: 0 },
      { k: "x", c: "", w: 0, p: [], t: 1 },
      { k: "r", c: "#22222a", w: 9, p: [100, 100, 200, 150], t: 2 },
      { k: "e", c: "#22222a", w: 9, p: [0, 0, 100, 50], t: 3 },
      { k: "f", c: "#e5484d", w: 0, p: [50, 20], t: 4 },
      { k: "l", c: "#22222a", w: 9, p: [5, 6, 7, 8], t: 5 },
    ]);
    expect(s.length).toBe(3);
    expect(s[0]).toEqual([100, 100, 200, 100, 200, 150, 100, 150, 100, 100]);
    expect(s[1].length).toBe(50);
    expect(opStrokes([{ k: "l", c: "#22222a", w: 9, p: [5, 6, 7, 8], t: 0 }], true)).toEqual([[795, 594, 793, 592]]);
    expect(DOODLES.length).toBe(matcher.c);
  });
});
