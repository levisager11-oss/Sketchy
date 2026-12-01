import { describe, expect, it } from "vitest";
import { INK, INK_BUDGET, PAPER, cleanOp, inkUsed, okAvatar, packAvatar, unpackAvatar } from "../src/shared/draw";
import { LobbyCore, ROOM_FRESH, newLobby } from "../src/shared/lobby";
import { COUNT_MS, END_MS, PICK_MS, REVEAL_MS, cleanSettings, defaults } from "../src/shared/room";
import { Table, fixed } from "./helpers";

const stroke = (pts: number[], c = INK) => ({ k: "s" as const, c, w: 6, p: pts, t: 0 });

describe("coming and going", () => {
  it("makes the first player the host and tells everyone who is there", () => {
    const t = new Table();
    expect(t.join("a", "Anna")).toBe("");
    expect(t.join("b", "Ben")).toBe("");
    expect(t.core.s.host).toBe("a");
    expect(t.core.who().map((w) => w.name)).toEqual(["Anna", "Ben"]);
    expect(t.got("a", "chat").some((c) => c.c.e === "join" && c.c.n === "Ben")).toBe(true);
  });
  it("gives a second player of the same name a number, and replaces rude names", () => {
    const t = new Table();
    t.join("a", "Sam"); t.join("b", "sam"); t.join("c", "shithead");
    expect(t.core.who().map((w) => w.name)).toEqual(["Sam", "sam 2", "Player"]);
  });
  it("takes at most 16 players, 8 in quick play", () => {
    const t = new Table();
    for (let i = 0; i < 16; i++) expect(t.join(`p${i}`)).toBe("");
    expect(t.join("late")).toBe("full");
    const q = new Table(true);
    for (let i = 0; i < 8; i++) expect(q.join(`p${i}`)).toBe("");
    expect(q.join("late")).toBe("full");
  });
  it("keeps a player's place for a while when the connection drops", () => {
    const t = new Table();
    t.start("a", "b", "c");
    const score = (t.core.find("b")!.score = 120);
    t.core.drop("b", t.now);
    t.pass(20000);
    expect(t.core.find("b")).toBeTruthy();
    t.join("b");
    expect(t.core.find("b")!.score).toBe(score);
    t.core.drop("b", t.now);
    t.pass(61000);
    expect(t.core.find("b")).toBeUndefined();
  });
  it("passes the host on when the host leaves", () => {
    const t = new Table();
    t.join("a"); t.join("b"); t.join("c");
    t.do("a", { t: "leave" });
    expect(t.core.s.host).toBe("b");
  });
});

describe("a turn", () => {
  it("lets only the host start, and only with two players", () => {
    const t = new Table();
    t.join("a");
    expect(t.do("a", { t: "start" })).toBe("few");
    t.join("b");
    expect(t.do("b", { t: "start" })).toBe("no");
    expect(t.do("a", { t: "start" })).toBe("");
    expect(t.core.s.phase).toBe("pick");
  });
  it("shows the three words to the drawer only, and picks one when they wait too long", () => {
    const t = new Table();
    t.join("a"); t.join("b");
    t.do("a", { t: "start" });
    expect(t.view("a").opts).toHaveLength(3);
    expect(t.view("b").opts).toBeUndefined();
    t.pass(PICK_MS);
    expect(t.core.s.phase).toBe("draw");
    expect(t.core.s.word).not.toBe("");
  });
  it("hides the word from guessers and shows its shape", () => {
    const t = new Table();
    t.start("a", "b");
    t.core.s.word = "ice cream";
    expect(t.view("a").word).toBe("ice cream");
    expect(t.view("b").word).toBeUndefined();
    expect(t.view("b").mask).toBe("___ _____");
  });
  it("pays fast guessers more, the first one a bonus, and hard words more", () => {
    const t = new Table();
    t.start("a", "b", "c", "d");
    const s = t.core.s;
    s.word = "cat"; s.lv = 1;
    t.do("b", { t: "say", x: "Cat" });
    expect(t.core.find("b")!.gain).toBe(340);
    t.pass(s.secs * 500);
    t.do("c", { t: "say", x: "cat" });
    expect(t.core.find("c")!.gain).toBe(180);
    s.lv = 3;
    t.do("d", { t: "say", x: "cat" });
    expect(s.phase).toBe("reveal");
    expect(t.core.find("d")!.gain).toBe(270);
    // The drawer gets the guessers' average.
    expect(t.core.find("a")!.gain).toBe(Math.round((340 + 180 + 270) / 3));
    expect(t.view("b").result).toMatchObject({ word: "cat", why: "all", by: "a" });
  });
  it("gives the drawer nothing when nobody guessed", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.pass(t.core.s.secs * 1000);
    expect(t.core.s.phase).toBe("reveal");
    expect(t.core.find("a")!.score).toBe(0);
    expect(t.view("b").result?.why).toBe("time");
    expect(t.view("b").word).toBe(t.core.s.word);
  });
  it("tells only the guesser about a near miss, and everyone about a wrong guess", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.core.s.word = "lighthouse";
    t.do("b", { t: "say", x: "lighthose" });
    expect(t.got("b", "chat").some((c) => c.c.e === "close")).toBe(true);
    expect(t.got("c", "chat").some((c) => c.c.x === "lighthose")).toBe(false);
    t.do("b", { t: "say", x: "is it a lighthouse?" });
    expect(t.got("c", "chat").some((c) => (c.c.x ?? "").includes("lighthouse"))).toBe(false);
    t.do("b", { t: "say", x: "tower" });
    expect(t.got("c", "chat").some((c) => c.c.x === "tower")).toBe(true);
  });
  it("keeps what guessers who got it say among those who know the word", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.core.s.word = "cat";
    t.do("b", { t: "say", x: "cat" });
    t.do("b", { t: "say", x: "that was a cat, easy" });
    t.do("a", { t: "say", x: "nice" });
    const forC = t.got("c", "chat").map((c) => c.c.x);
    expect(forC).not.toContain("that was a cat, easy");
    expect(forC).not.toContain("nice");
    expect(t.got("a", "chat").map((c) => c.c.x)).toContain("that was a cat, easy");
    expect(t.got("c", "chat").some((c) => c.c.e === "ok" && c.c.from === "b")).toBe(true);
  });
  it("shows hint letters as time passes, but never the whole word", () => {
    const t = new Table();
    t.start("a", "b");
    const s = t.core.s;
    s.word = "elephant"; s.hints = [];
    s.hintAt = [t.now + 1000, t.now + 2000];
    t.pass(1500);
    expect(t.view("b").mask.replace(/_/g, "")).toHaveLength(1);
    t.pass(1000);
    expect(t.view("b").mask.replace(/_/g, "")).toHaveLength(2);
    expect(t.view("a").mask.replace(/_/g, "")).toHaveLength(2);
  });
  it("stops flooding", () => {
    const t = new Table();
    t.start("a", "b");
    let slow = 0;
    for (let i = 0; i < 10; i++) if (t.do("b", { t: "say", x: `guess ${i}` }) === "slow") slow++;
    expect(slow).toBe(4);
    t.pass(4100);
    expect(t.do("b", { t: "say", x: "again" })).toBe("");
  });
  it("counts thumbs for the drawer and the gallery", () => {
    const t = new Table();
    t.start("a", "b", "c", "d");
    t.core.s.word = "cat"; t.core.s.lv = 1;
    t.do("a", { t: "op", o: stroke([10, 10, 50, 50]) });
    t.do("b", { t: "like", v: 1 }); t.do("c", { t: "like", v: 1 }); t.do("d", { t: "like", v: -1 });
    t.do("a", { t: "like", v: 1 });
    expect(t.view("a")).toMatchObject({ ups: 2, downs: 1 });
    t.do("b", { t: "say", x: "cat" });
    t.pass(t.core.s.secs * 1000);
    expect(t.core.find("a")!.gain).toBe(Math.round(340 / 3) + 10);
    t.do("d", { t: "like", v: 1 });
    t.pass(REVEAL_MS);
    expect(t.core.s.gallery[0]).toMatchObject({ i: 0, by: "a", word: "cat", ups: 3, downs: 0 });
    expect(t.core.shots).toHaveLength(1);
  });
});

describe("a game", () => {
  it("lets everyone draw once per round and ends with the scores", () => {
    const t = new Table();
    t.join("a"); t.join("b"); t.join("c");
    t.do("a", { t: "set", s: { minutes: 10 } });
    t.do("a", { t: "start" });
    const s = t.core.s, drawers: string[] = [];
    expect(s.rounds).toBe(2);
    for (let guard = 0; guard < 40 && s.phase !== "end"; guard++) {
      if (s.phase === "pick") { drawers.push(s.drawer); t.do(s.drawer, { t: "pick", i: 1 }); }
      t.do(s.drawer, { t: "op", o: stroke([1, 1, 9, 9]) });
      for (const id of ["a", "b", "c"]) if (id !== s.drawer) t.do(id, { t: "say", x: s.word });
      expect(s.phase).toBe("reveal");
      t.pass(REVEAL_MS);
    }
    expect(drawers).toEqual(["a", "b", "c", "a", "b", "c"]);
    expect(s.phase).toBe("end");
    expect(t.view("a").gallery).toHaveLength(6);
    expect(new Set(s.used).size).toBe(6);
    expect(t.do("b", { t: "again" })).toBe("no");
    t.do("a", { t: "again" });
    expect(s.phase).toBe("lobby");
  });
  it("lets a late player guess at once and draw from the next round", () => {
    const t = new Table();
    t.join("a"); t.join("b");
    t.do("a", { t: "set", s: { minutes: 10 } });
    t.do("a", { t: "start" });
    const s = t.core.s;
    t.do("a", { t: "pick", i: 0 });
    t.join("z");
    t.do("z", { t: "say", x: s.word });
    expect(t.core.find("z")!.score).toBeGreaterThan(0);
    t.do("b", { t: "say", x: s.word });
    t.pass(REVEAL_MS);
    expect(s.drawer).toBe("b");
    t.do("b", { t: "pick", i: 0 });
    t.pass(s.secs * 1000); t.pass(REVEAL_MS);
    expect(s.round).toBe(2);
    t.do("a", { t: "pick", i: 0 }); t.pass(s.secs * 1000); t.pass(REVEAL_MS);
    t.do("b", { t: "pick", i: 0 }); t.pass(s.secs * 1000); t.pass(REVEAL_MS);
    expect(s.drawer).toBe("z");
  });
  it("ends the turn when the drawer leaves, and the game when one player is left", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.do("a", { t: "leave" });
    expect(t.core.s.phase).toBe("reveal");
    expect(t.view("b").result?.why).toBe("left");
    t.do("c", { t: "leave" });
    expect(t.core.s.phase).toBe("end");
  });
  it("goes back to the lobby when everyone else leaves before a turn was played", () => {
    const t = new Table();
    t.join("a"); t.join("b");
    t.do("a", { t: "start" });
    t.do("b", { t: "leave" });
    expect(t.core.s.phase).toBe("lobby");
  });
  it("ends the turn when the drawer stays away", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.core.drop("a", t.now);
    t.pass(10000);
    expect(t.core.s.phase).toBe("reveal");
  });
  it("ends the turn when the last one missing leaves", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.do("b", { t: "say", x: t.core.s.word });
    t.do("c", { t: "leave" });
    expect(t.core.s.phase).toBe("reveal");
  });
});

describe("players who are away for a moment", () => {
  it("are waited for at the end of a turn instead of ending a game of two", () => {
    const t = new Table();
    t.start("a", "b");
    t.do("a", { t: "op", o: stroke([1, 1, 9, 9]) });
    // The phone locks a few seconds before the turn is over.
    t.pass(t.core.s.secs * 1000 - 3000);
    t.core.drop("b", t.now);
    t.pass(3000);
    expect(t.core.s.phase).toBe("reveal");
    t.pass(REVEAL_MS);
    t.pass(5000);
    expect(t.core.s.phase).toBe("reveal");
    t.join("b");
    t.pass(2100);
    expect(t.core.s.phase).toBe("pick");
    expect(t.core.s.drawer).toBe("b");
  });
  it("end the game when they don't come back", () => {
    const t = new Table();
    t.start("a", "b");
    t.do("a", { t: "op", o: stroke([1, 1, 9, 9]) });
    // The phone locks a few seconds before the turn is over.
    t.pass(t.core.s.secs * 1000 - 3000);
    t.core.drop("b", t.now);
    t.pass(3000);
    for (let i = 0; i < 40 && t.core.s.phase !== "end"; i++) t.pass(2000);
    expect(t.core.s.phase).toBe("end");
    expect(t.core.find("b")).toBeUndefined();
  });
  it("don't hold up a turn when everyone else has the word", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.do("b", { t: "say", x: t.core.s.word });
    t.core.drop("c", t.now);
    t.pass(4000);
    expect(t.core.s.phase).toBe("draw");
    t.pass(4100);
    expect(t.core.s.phase).toBe("reveal");
    expect(t.view("b").result?.why).toBe("all");
  });
  it("still get their time when nobody has guessed yet", () => {
    const t = new Table();
    t.start("a", "b", "c");
    t.core.drop("c", t.now);
    t.pass(20000);
    expect(t.core.s.phase).toBe("draw");
  });
});

describe("drawing", () => {
  it("passes strokes on to the others and keeps them for latecomers", () => {
    const t = new Table();
    t.start("a", "b");
    t.do("a", { t: "op", o: stroke([10, 10, 20, 20]) });
    t.do("a", { t: "pt", p: [30, 30, 40, 40] });
    expect(t.core.ops[0].p).toEqual([10, 10, 20, 20, 30, 30, 40, 40]);
    expect(t.got("b", "op")).toHaveLength(1);
    expect(t.got("b", "pt")).toHaveLength(1);
    expect(t.got("a", "op")).toHaveLength(0);
    t.join("c");
    expect(t.got("c", "ops").pop()!.o).toHaveLength(1);
    t.do("a", { t: "undo" });
    expect(t.core.ops).toHaveLength(0);
    expect(t.got("b", "undo")).toHaveLength(1);
  });
  it("never glues points onto another line, and shows the drawer what the room really has", () => {
    const t = new Table();
    t.start("a", "b");
    t.do("a", { t: "op", o: { ...stroke([10, 10, 20, 20]), i: 1 } });
    t.do("a", { t: "op", o: { ...stroke([50, 50, 60, 60]), i: 2 } });
    t.do("a", { t: "undo" });
    // Points of the line that was just taken back arrive late.
    t.do("a", { t: "pt", p: [70, 70], i: 2 });
    expect(t.core.ops).toHaveLength(1);
    expect(t.core.ops[0].p).toEqual([10, 10, 20, 20]);
    expect(t.got("a", "ops").length).toBeGreaterThan(1);
    t.do("a", { t: "pt", p: [30, 30], i: 1 });
    expect(t.core.ops[0].p).toEqual([10, 10, 20, 20, 30, 30]);
    expect(t.got("b", "pt")).toHaveLength(1);
  });
  it("doesn't let thumbs be flipped without end", () => {
    const t = new Table();
    t.start("a", "b");
    t.do("a", { t: "op", o: stroke([10, 10, 20, 20]) });
    for (let i = 0; i < 20; i++) t.do("b", { t: "like", v: i % 2 ? -1 : 1 });
    expect(t.core.find("b")!.liked).toHaveLength(5);
    expect(t.core.find("b")!.like).toBe(1);
  });
  it("ignores drawing by anyone but the drawer, and nonsense", () => {
    const t = new Table();
    t.start("a", "b");
    t.do("b", { t: "op", o: stroke([1, 1, 2, 2]) });
    t.do("a", { t: "op", o: { k: "s", c: "red", w: 6, p: [1, 1], t: 0 } });
    t.do("a", { t: "op", o: { k: "s", c: INK, w: 6, p: [1, 1, 2], t: 0 } });
    t.do("a", { t: "op", o: { k: "f", c: INK, w: 0, p: [900, 5], t: 0 } });
    t.do("a", { t: "pt", p: [1, 1] });
    expect(t.core.ops).toHaveLength(0);
    expect(cleanOp({ k: "r", c: INK, w: 100, p: [0, 0, 5, 5] }, 0)).toBeNull();
    expect(cleanOp({ k: "s", c: INK, w: 6, p: [-500, 5000] }, 7)).toMatchObject({ p: [-40, 640], t: 7 });
  });
  it("allows one single line on a one-line turn", () => {
    const t = new Table();
    t.start("a", "b");
    t.core.s.twist = { id: "line" };
    t.do("a", { t: "op", o: stroke([1, 1, 5, 5]) });
    t.do("a", { t: "pt", p: [9, 9] });
    t.do("a", { t: "op", o: stroke([50, 50, 60, 60]) });
    t.do("a", { t: "undo" });
    expect(t.core.ops).toHaveLength(1);
    expect(t.core.ops[0].p).toHaveLength(6);
  });
  it("stops drawing when the ink is used up", () => {
    const t = new Table();
    t.start("a", "b");
    t.core.s.twist = { id: "ink" };
    t.do("a", { t: "op", o: stroke([0, 0, 700, 0]) });
    for (let i = 0; i < 10; i++) t.do("a", { t: "pt", p: i % 2 ? [700, 0] : [0, 0] });
    expect(inkUsed(t.core.ops)).toBeLessThanOrEqual(INK_BUDGET + 60);
    expect(inkUsed(t.core.ops)).toBeGreaterThan(INK_BUDGET - 700);
    t.do("a", { t: "op", o: { k: "f", c: INK, w: 0, p: [5, 5], t: 0 } });
    expect(t.core.ops).toHaveLength(1);
  });
  it("keeps a two-colour turn to its colours", () => {
    const t = new Table();
    t.start("a", "b");
    t.core.s.twist = { id: "duo", c: "#e5484d" };
    t.do("a", { t: "op", o: stroke([1, 1, 5, 5], "#3b6fd4") });
    t.do("a", { t: "op", o: stroke([1, 1, 5, 5], "#e5484d") });
    t.do("a", { t: "op", o: stroke([1, 1, 5, 5], INK) });
    t.do("a", { t: "op", o: stroke([1, 1, 5, 5], PAPER) });
    expect(t.core.ops).toHaveLength(3);
  });
  it("gives twist turns half as much again for the drawer", () => {
    const t = new Table(false, fixed(0.99, 0.99, 0.99, 0.99));
    t.start("a", "b");
    t.core.s.twist = { id: "mirror" }; t.core.s.word = "cat"; t.core.s.lv = 1;
    t.do("b", { t: "say", x: "cat" });
    expect(t.core.find("a")!.gain).toBe(Math.round(340 * 1.5));
  });
  it("brings twists now and then, never twice in a row", () => {
    const t = new Table(false, () => 0.1);
    t.join("a"); t.join("b");
    t.do("a", { t: "start" });
    expect(t.core.s.twist).not.toBeNull();
    t.do("a", { t: "pick", i: 0 });
    t.pass(t.core.s.secs * 1000); t.pass(REVEAL_MS);
    expect(t.core.s.twist).toBeNull();
    const off = new Table(false, () => 0.1);
    off.join("a"); off.join("b");
    off.do("a", { t: "set", s: { twists: "off" } });
    off.do("a", { t: "start" });
    expect(off.core.s.twist).toBeNull();
  });
  it("packs avatars into a short text and back", () => {
    const text = packAvatar([{ c: 1, w: 2, p: [0, 0, 63, 63, 31.6, 10] }, { c: 0, w: 0, p: [5, 5, 6, 6] }]);
    expect(okAvatar(text)).toBe(true);
    expect(unpackAvatar(text)).toEqual([{ c: 1, w: 2, p: [0, 0, 63, 63, 32, 10] }, { c: 0, w: 0, p: [5, 5, 6, 6] }]);
    expect(okAvatar("<script>")).toBe(false);
    expect(okAvatar("x".repeat(5000))).toBe(false);
    expect(okAvatar("")).toBe(true);
  });
});

describe("settings", () => {
  it("only the host changes them, and only sensible values stay", () => {
    const t = new Table();
    t.join("a"); t.join("b");
    expect(t.do("b", { t: "set", s: { minutes: 30 } })).toBe("no");
    t.do("a", { t: "set", s: { minutes: 30, lang: "de", topics: ["animals", "nope"], levels: [3, 9] } });
    expect(t.core.s.set).toMatchObject({ minutes: 30, lang: "de", topics: ["animals"], levels: [3] });
    const d = defaults("en", false);
    expect(cleanSettings({ minutes: 7, topics: [], levels: [], ownOnly: true, twists: "x" }, d)).toEqual(d);
    expect(cleanSettings({ own: ["one", "two", "three", "four", "five"], ownOnly: true }, d).ownOnly).toBe(true);
  });
  it("shows the plan for the players who are there", () => {
    const t = new Table();
    t.join("a"); t.join("b");
    const two = t.view("a").plan;
    for (const id of ["c", "d", "e", "f"]) t.join(id);
    expect(t.view("a").plan.rounds).toBeLessThan(two.rounds);
  });
});

describe("removing players", () => {
  it("lets the host of a private room kick, for good", () => {
    const t = new Table();
    t.join("a"); t.join("b");
    expect(t.do("b", { t: "kick", id: "a" })).toBe("no");
    t.do("a", { t: "kick", id: "b" });
    expect(t.core.find("b")).toBeUndefined();
    expect(t.core.gone).toEqual([{ id: "b", why: "kicked" }]);
    expect(t.join("b")).toBe("banned");
  });
  it("needs most of the others to vote someone out of quick play", () => {
    const t = new Table(true);
    for (const id of ["a", "b", "c", "d", "e"]) t.join(id);
    t.do("a", { t: "kick", id: "e" });
    t.do("b", { t: "kick", id: "e" });
    expect(t.core.find("e")).toBeTruthy();
    expect(t.view("a").ps.find((p) => p.id === "e")!.kv).toBe(2);
    t.do("a", { t: "kick", id: "e" });
    expect(t.view("a").ps.find((p) => p.id === "e")!.kv).toBe(1);
    t.do("a", { t: "kick", id: "e" });
    t.do("c", { t: "kick", id: "e" });
    expect(t.core.find("e")).toBeUndefined();
    expect(t.core.strikes).toEqual([{ kind: "kick", id: "e", by: "c" }]);
  });
  it("counts the votes of players on one connection as one", () => {
    const t = new Table(true);
    t.core.join("a", "a", "", t.now, "net1"); t.core.join("b", "b", "", t.now, "net1"); t.core.join("c", "c", "", t.now, "net1");
    t.core.join("d", "d", "", t.now, "net2"); t.core.join("victim", "v", "", t.now, "net3");
    t.do("a", { t: "kick", id: "victim" }); t.do("b", { t: "kick", id: "victim" }); t.do("c", { t: "kick", id: "victim" });
    expect(t.core.find("victim")).toBeTruthy();
    expect(t.view("a").ps.find((p) => p.id === "victim")!.kv).toBe(1);
    t.do("d", { t: "kick", id: "victim" });
    expect(t.core.find("victim")).toBeTruthy();
  });
  it("never lets one player remove the only other one", () => {
    const t = new Table(true);
    t.join("a"); t.join("b");
    t.do("a", { t: "kick", id: "b" });
    expect(t.core.find("b")).toBeTruthy();
    t.do("a", { t: "report", id: "b" });
    expect(t.core.strikes).toEqual([{ kind: "report", id: "b", by: "a" }]);
  });
});

describe("quick play", () => {
  it("starts by itself when two are there, and plays game after game", () => {
    const t = new Table(true);
    t.join("a");
    t.pass(60000);
    expect(t.core.s.phase).toBe("lobby");
    t.join("b");
    expect(t.core.s.until).toBe(t.now + COUNT_MS);
    expect(t.do("a", { t: "start" })).toBe("no");
    t.pass(COUNT_MS);
    const s = t.core.s;
    expect(s.phase).toBe("pick");
    for (let guard = 0; guard < 60 && s.phase !== "end"; guard++) t.pass(Math.max(1, t.core.wake(t.now) - t.now));
    expect(s.phase).toBe("end");
    t.pass(END_MS);
    expect(s.phase).toBe("pick");
    expect(s.game).toBe(2);
  });
  it("stops the countdown when someone leaves", () => {
    const t = new Table(true);
    t.join("a"); t.join("b");
    t.do("b", { t: "leave" });
    expect(t.core.s.until).toBe(0);
    t.pass(COUNT_MS);
    expect(t.core.s.phase).toBe("lobby");
  });
});

describe("the lobby", () => {
  it("sends players to the fullest room of their language that has space", () => {
    const l = new LobbyCore(newLobby());
    l.report("AAAAAA", "en", 3, 1000);
    l.report("BBBBBB", "en", 5, 1000);
    l.report("CCCCCC", "en", 8, 1000);
    l.report("DDDDDD", "de", 7, 1000);
    expect(l.find("en", 2000)).toBe("BBBBBB");
    expect(l.find("de", 2000)).toBe("DDDDDD");
    l.report("BBBBBB", "en", 0, 3000);
    expect(l.find("en", 4000)).toBe("AAAAAA");
    expect(l.find("en", 1000 + 13 * 60000)).toBe("");
  });
  it("lists a room made for a match until the players are in, and forgets it if nobody comes", () => {
    const l = new LobbyCore(newLobby());
    const code = l.open("en", 1000);
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    expect(l.find("en", 2000)).toBe(code);
    expect(l.find("en", 1000 + ROOM_FRESH + 1)).toBe("");
  });
  it("locks out who was voted out, longer the second time", () => {
    const l = new LobbyCore(newLobby());
    expect(l.locked(["x"], 0)).toBe(0);
    l.strike("kick", "x", "a", 0);
    l.lockAlso("x", "ip:1");
    expect(l.locked(["x"], 0)).toBe(900);
    expect(l.locked(["new", "ip:1"], 1000)).toBe(899);
    expect(l.locked(["x"], 901000)).toBe(0);
    l.strike("kick", "x", "a", 1000000);
    expect(l.locked(["x"], 1000000)).toBe(3600);
  });
  it("locks out who was reported by three different players", () => {
    const l = new LobbyCore(newLobby());
    expect(l.strike("report", "x", "a", 0)).toBe(false);
    expect(l.strike("report", "x", "a", 10)).toBe(false);
    expect(l.strike("report", "x", "b", 20)).toBe(false);
    expect(l.locked(["x"], 30)).toBe(0);
    expect(l.strike("report", "x", "c", 40)).toBe(true);
    expect(l.locked(["x"], 40)).toBe(1800);
    l.prune(40 + 31 * 60000);
    expect(l.s.locks).toEqual({});
  });
});
