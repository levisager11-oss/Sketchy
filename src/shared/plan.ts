// How long a game takes. The host picks minutes; the game works out how many rounds (everyone
// draws once per round) and how many seconds a turn gets, from the number of players.

/** Seconds a turn takes besides the drawing: picking a word and looking at the result. */
export const OVERHEAD = 16;
export const MINUTES = [10, 20, 30] as const;
const SECONDS = [45, 60, 70, 80, 90];

export interface Plan { rounds: number; secs: number; /** estimated length in seconds */ est: number }

export function plan(minutes: number, players: number): Plan {
  const n = Math.max(2, players), target = minutes * 60;
  let best: Plan = { rounds: 1, secs: 45, est: n * (45 + OVERHEAD) };
  let bestCost = Infinity;
  for (let rounds = 1; rounds <= 10; rounds++) {
    for (const secs of SECONDS) {
      const est = rounds * n * (secs + OVERHEAD);
      // Close to the wished length first; among equals, turns of about 80 seconds.
      const cost = Math.abs(est - target) / target + Math.abs(secs - 80) / 400 + (est > target ? 0.04 : 0);
      if (cost < bestCost) { bestCost = cost; best = { rounds, secs, est }; }
    }
  }
  return best;
}
