import { describe, expect, it } from "vitest";
import { ART_MAX, artWord, decodeArt, encodeArt, guessArt } from "../src/shared/art";
import type { Op } from "../src/shared/draw";

const line = (n: number, y = 100): Op => ({ k: "s", c: "#22222a", w: 9, p: Array.from({ length: n * 2 }, (_, i) => (i % 2 ? y + Math.round(Math.sin(i) * 30) : 20 + (i >> 1) % 700)), t: 0 });

describe("a drawing shared on Toki", () => {
  it("comes back as it was drawn", () => {
    const ops: Op[] = [
      line(20), { k: "f", c: "#e5484d", w: 0, p: [400, 300], t: 0 },
      { k: "r", c: "#3b6fd4", w: 4, p: [-10, 5, 300, 200], t: 0 }, { k: "e", c: "#3fa66a", w: 34, p: [10, 10, 790, 590], t: 0 },
    ];
    const text = encodeArt({ words: ["apple", "Apfel"], kind: "apple", rule: "mirror", ops });
    const art = decodeArt(text)!;
    expect(art.words).toEqual(["apple", "Apfel"]);
    expect(art.kind).toBe("apple");
    expect(art.rule).toBe("mirror");
    expect(art.ops.map((o) => [o.k, o.c, o.w, o.p])).toEqual(ops.map((o) => [o.k, o.c, o.w, o.p]));
  });
  it("keeps only what is on the sheet after the last wipe", () => {
    const text = encodeArt({ words: ["sun"], kind: "", rule: "", ops: [line(5), { k: "x", c: "", w: 0, p: [], t: 0 }, line(3, 300)] });
    expect(decodeArt(text)!.ops.length).toBe(1);
  });
  it("is made smaller until it fits, and long lines are cut into pieces the game accepts", () => {
    // Smooth lines lose the points they don't need; a wild scribble every other point.
    const smooth = (y: number): Op => ({ k: "s", c: "#22222a", w: 9, p: Array.from({ length: 2800 }, (_, i) => (i % 2 ? y + Math.round(40 * Math.sin(i / 300)) : 20 + (i >> 1) / 2)), t: 0 });
    const calm = encodeArt({ words: ["waves"], kind: "", rule: "", ops: Array.from({ length: 60 }, (_, i) => smooth(50 + i * 9)) });
    expect(calm.length).toBeGreaterThan(0);
    expect(calm.length).toBeLessThanOrEqual(ART_MAX);
    const ops = Array.from({ length: 60 }, (_, i) => line(1400, 50 + i * 9));
    const text = encodeArt({ words: ["scribble"], kind: "", rule: "", ops });
    expect(text.length).toBeGreaterThan(0);
    expect(text.length).toBeLessThanOrEqual(ART_MAX);
    const art = decodeArt(text)!;
    for (const op of art.ops) expect(op.p.length).toBeLessThanOrEqual(600);
  });
  it("refuses what isn't a drawing, and hides rude words", () => {
    expect(decodeArt("nonsense")).toBeNull();
    expect(decodeArt(JSON.stringify({ v: 2, w: ["a"], d: "x" }))).toBeNull();
    expect(decodeArt(JSON.stringify({ v: 1, w: ["fuck"], k: "", r: "", d: "s22222aJAAAA" }))).toBeNull();
    const art = decodeArt(JSON.stringify({ v: 1, w: ["<b>cat</b>"], k: "evil", r: "<x>", d: "s22222aJBBBB.qzzzzzz.fzzzzzzzzzz" }))!;
    expect(art.words[0]).not.toMatch(/[<>]/);
    expect(art.kind).toBe("");
    expect(art.rule).toBe("");
    expect(art.ops.length).toBe(1);
  });
  it("can be guessed in either language, with a typo in a longer word", () => {
    const art = decodeArt(encodeArt({ words: ["butterfly", "Schmetterling"], kind: "butterfly", rule: "", ops: [line(4)] }))!;
    expect(guessArt(art, "Schmeterling")).toBe(true);
    expect(guessArt(art, "butterfly")).toBe(true);
    expect(guessArt(art, "bird")).toBe(false);
    expect(artWord(art, "de")).toBe("Schmetterling");
  });
});

describe("a room's drawing", () => {
  it("knows its word in both languages and its doodle kind", async () => {
    const { roomWord } = await import("../src/shared/art");
    expect(roomWord("Katze", "de")).toEqual({ words: ["cat", "Katze"], kind: "cat" });
    expect(roomWord("cat", "en").kind).toBe("cat");
    expect(roomWord("Glorbix", "en")).toEqual({ words: ["Glorbix"], kind: "" });
  });
});
