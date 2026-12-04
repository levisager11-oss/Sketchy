// Everything Sketchy does with Toki (https://playtoki.app): high scores, achievements, inviting
// friends into a room and the player's name. Outside Toki these calls do nothing.
import { save, saved } from "./store";

interface TokiApi {
  score?(n: number, board?: string): void;
  achievement?(id: string): void;
  event?(name: string): void;
  room?(code: string | null): void;
  onHost?(fn: () => void): void;
  onName?(fn: (name: string) => void): void;
  name?: string | null;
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

/** The room code of an invite link (?room=CODE). */
export function inviteCode(): string {
  const c = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(c) ? c : "";
}
