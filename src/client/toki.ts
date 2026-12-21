// Everything Sketchy does with Toki (https://playtoki.app): high scores, achievements, inviting
// friends into a room, the player's name and drawings shared with other players (creations).
// Outside Toki these calls do nothing (or fail with "not_in_toki").
import { ALL, CHAPTERS, MAX_STARS, RuleId, starsOf } from "../shared/challenges";
import { save, saved } from "./store";

/** A drawing published on Toki, as Toki lists it. */
export interface ArtItem { id: string; name: string; by: string; picture: string; remixOf: string | null; at: string; mine: boolean }
export type ShareState = "ready" | "login" | "off";

interface TokiApi {
  score?(n: number, board?: string): void;
  achievement?(id: string): void;
  event?(name: string): void;
  room?(code: string | null): void;
  onHost?(fn: () => void): void;
  onName?(fn: (name: string) => void): void;
  name?: string | null;
  share?(c: { name: string; data: string; picture: string; remixOf: string | null }): Promise<{ id: string }>;
  creations?(o: { list: string; after: string | null; limit: number }): Promise<{ items: ArtItem[]; next: string | null }>;
  creation?(id: string): Promise<ArtItem & { data: string }>;
  unshare?(id: string): Promise<boolean>;
  report?(id: string): Promise<boolean>;
  onCreation?(fn: (id: string) => void): void;
  onShare?(fn: (state: ShareState) => void): void;
  shareState?: ShareState | null;
}
const api = (): TokiApi | undefined => (window as unknown as { toki?: TokiApi }).toki;

export const inToki = window.parent !== window;

export const toki = {
  achievement(id: string) { api()?.achievement?.(id); },
  event(name: string) { api()?.event?.(name); },
  room(code: string | null) { api()?.room?.(code); },
  onHost(fn: () => void) { api()?.onHost?.(fn); },
  onName(fn: (name: string) => void) { api()?.onName?.(fn); },
  get name(): string { return api()?.name || ""; },
  /** Can drawings be published ("ready"), only looked at ("login"), or not at all ("off")? */
  get shareState(): ShareState { return api()?.shareState ?? (inToki ? "login" : "off"); },
  onShare(fn: (state: ShareState) => void) { api()?.onShare?.(fn); },
  onCreation(fn: (id: string) => void) { api()?.onCreation?.(fn); },

  // Creations. Each one gives a Promise that fails with an Error whose code says why.
  share(c: { name: string; data: string; picture: string; remixOf: string | null }) { return call((t) => t.share?.(c)); },
  creations(list: "new" | "friends" | "mine", after: string | null) { return call((t) => t.creations?.({ list, after, limit: 12 })); },
  creation(id: string) { return call((t) => t.creation?.(id)); },
  unshare(id: string) { return call((t) => t.unshare?.(id)); },
  report(id: string) { return call((t) => t.report?.(id)); },

  /** A solo run is over: the points go to the main list, the doodles guessed to their own. */
  soloDone(points: number, guessed: number, streak: number) {
    save({ soloBest: Math.max(saved.soloBest, points), soloMost: Math.max(saved.soloMost, guessed) });
    if (points > 0) api()?.score?.(points);
    if (guessed > 0) api()?.score?.(guessed, "doodles");
    toki.event("solo-done");
    if (guessed >= 10) toki.achievement("solo-10");
    if (guessed >= 25) toki.achievement("solo-25");
    if (streak >= 10) toki.achievement("sharp-eye");
  },

  /** A game with others is over. key names the game, so a reload doesn't count it twice. */
  gameDone(key: string, points: number, won: boolean, players: number, bestDrawing: boolean) {
    if (saved.counted === key) return;
    save({
      counted: key, games: saved.games + 1, wins: saved.wins + (won ? 1 : 0),
      bestGame: Math.max(saved.bestGame, points),
    });
    if (points > 0) api()?.score?.(points, "party");
    if (won) {
      api()?.score?.(saved.wins, "wins");
      toki.achievement("first-win");
      if (saved.wins >= 10) toki.achievement("wins-10");
    }
    toki.event("game-end");
    if (won) toki.event("game-won");
    if (players >= 8) toki.achievement("full-house");
    if (bestDrawing) toki.achievement("best-drawing");
  },
};

/** A creations call, failing with "not_in_toki" where there is no Toki (or an old one). */
function call<T>(fn: (t: TokiApi) => Promise<T> | undefined): Promise<T> {
  const t = api();
  const p = t ? fn(t) : undefined;
  if (p) return p;
  const err = new Error("toki: not_in_toki") as Error & { code: string };
  err.code = "not_in_toki";
  return Promise.reject(err);
}

/** The code of a failed creations call. */
export const failCode = (e: unknown): string => {
  const c = (e as { code?: unknown })?.code;
  return typeof c === "string" && /^(not_in_toki|login|off|too_big|limit|name|gone|busy|error)$/.test(c) ? c : "error";
};

/** A draw challenge is over. path: it is one of the path's (not the day's or a redraw). */
export function challengeDone(id: string, rules: RuleId[], stars: number, points: number, path: boolean) {
  const before = starsOf(saved.ch);
  if (path) {
    const old = saved.ch[id] ?? { s: 0, p: 0, n: 0 };
    save({ ch: { ...saved.ch, [id]: { s: Math.max(old.s, stars), p: Math.max(old.p, points), n: (old.n ?? 0) + 1 } } });
  }
  const total = starsOf(saved.ch);
  if (stars > 0) { toki.event("challenge-done"); toki.achievement("first-sketch"); }
  if (stars >= 3) {
    toki.event("challenge-3-stars");
    toki.achievement("spot-on");
    if (rules.includes("line")) toki.achievement("one-liner");
    if (rules.includes("mirror")) toki.achievement("mirror-image");
    if (rules.includes("quick")) toki.achievement("speed-sketch");
    if (rules.includes("flip")) toki.achievement("upside-down");
    if (rules.includes("blind")) toki.achievement("blindfold");
  }
  if (!path) return;
  if (total > before) api()?.score?.(total, "stars");
  if (total >= 30) toki.achievement("stars-30");
  if (total >= 60) toki.achievement("stars-60");
  if (total >= MAX_STARS) toki.achievement("stars-90");
  for (const ch of CHAPTERS) {
    if (ch.need > 0 && before < ch.need && total >= ch.need) toki.event(`chapter-${ch.id}`);
  }
  if (total >= CHAPTERS[1].need) toki.achievement("new-page");
  if (ALL.every((c) => (saved.ch[c.id]?.s ?? 0) > 0)) { toki.event("path-done"); toki.achievement("last-page"); }
}

/** The drawing of the day is done: its points go to the day's list (Toki keeps the best). */
export function dailyDone(n: number, stars: number, points: number) {
  const first = saved.day.n !== n;
  save({
    day: { n, best: first ? points : Math.max(saved.day.best, points), s: first ? stars : Math.max(saved.day.s, stars) },
    days: saved.days + (first ? 1 : 0),
  });
  api()?.score?.(points, "daily");
  toki.event("daily-played");
  toki.achievement("daily-1");
  if (saved.days >= 7) toki.achievement("daily-7");
}

/** A drawing was published on Toki. */
export function artShared() {
  toki.event("drawing-published");
  toki.achievement("on-display");
}

/** The player guessed another player's drawing (each drawing counts once). */
export function artGuessed(id: string) {
  toki.event("drawing-guessed");
  if (saved.artSeen.includes(id)) return;
  save({ artSeen: [...saved.artSeen, id].slice(-60), artGuessed: saved.artGuessed + 1 });
  if (saved.artGuessed >= 5) toki.achievement("art-critic");
}

/** The room code of an invite link (?room=CODE). */
export function inviteCode(): string {
  const c = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(c) ? c : "";
}
