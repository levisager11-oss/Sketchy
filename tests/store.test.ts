import { describe, expect, it, vi } from "vitest";

/** Loads the game's memory as a browser with this save would. */
async function loadWith(raw: unknown) {
  const data = new Map<string, string>([["sketchy:v1", typeof raw === "string" ? raw : JSON.stringify(raw)]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
  vi.resetModules();
  const { saved } = await import("../src/client/store");
  return { saved, written: JSON.parse(data.get("sketchy:v1")!) };
}

describe("a save from before the draw challenges", () => {
  it("keeps everything it had and starts the challenges empty", async () => {
    const old = { pid: "abcdefghijklmnopqrst", name: "Mia", av: "", lang: "de", games: 7, wins: 3, bestGame: 900, soloBest: 1200, soloMost: 14, counted: "X:1", seenHelp: true };
    const { saved, written } = await loadWith(old);
    expect(saved).toMatchObject(old);
    expect(saved.ch).toEqual({});
    expect(saved.day).toEqual({ n: 0, best: 0, s: 0 });
    expect(saved.days).toBe(0);
    expect(saved.artSeen).toEqual([]);
    expect(written.games).toBe(7);
  });
  it("drops broken challenge entries instead of failing", async () => {
    const { saved } = await loadWith({ pid: "abcdefghijklmnopqrst", ch: { "1-1": { s: 2, p: 500 }, "1-2": { s: 9 }, "1-3": null }, day: "x", artSeen: 5 });
    expect(saved.ch).toEqual({ "1-1": { s: 2, p: 500 } });
    expect(saved.day.n).toBe(0);
    expect(saved.artSeen).toEqual([]);
  });
  it("starts afresh from a save that isn't JSON", async () => {
    const { saved } = await loadWith("{oops");
    expect(saved.ch).toEqual({});
    expect(saved.pid).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });
});
