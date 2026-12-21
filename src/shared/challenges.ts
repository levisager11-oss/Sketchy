// Draw challenges: a word to draw under a rule, judged by the game's own matcher (match.ts).
// A path of six chapters with six challenges each, and a drawing of the day.
import { kindOf } from "./match";

/**
 * The rules. secs: the time to draw (the clock starts with the first line). ease: how much the
 * rule makes drawing harder, so the stars come a little easier (see `starsFor`).
 */
export type RuleId = "free" | "quick" | "line" | "three" | "mirror" | "flip" | "fade" | "ink" | "ruler" | "shapes" | "blind";
export const RULES: Record<RuleId, { secs: number; ease: number }> = {
  free: { secs: 45, ease: 0 },
  quick: { secs: 10, ease: 1 },
  line: { secs: 45, ease: 1 },
  three: { secs: 45, ease: 1 },
  mirror: { secs: 45, ease: 1 },
  flip: { secs: 45, ease: 1 },
  fade: { secs: 45, ease: 1 },
  ink: { secs: 45, ease: 1 },
  ruler: { secs: 60, ease: 1 },
  shapes: { secs: 60, ease: 2 },
  blind: { secs: 30, ease: 2 },
};
export const RULE_IDS = Object.keys(RULES) as RuleId[];

/** A challenge has one rule, or (the sixth chapter) two that are played together: `rule` and `and`. */
export interface Challenge { id: string; cat: string; rule: RuleId; and?: RuleId }
/** All the rules of a challenge. */
export const rulesOf = (c: { rule: RuleId; and?: RuleId }): RuleId[] => (c.and ? [c.rule, c.and] : [c.rule]);
export interface Chapter { id: number; need: number; list: Challenge[] }

/** The path. `need`: the stars that open the chapter. Keep the ids: saves keep stars by them. */
const PATH: [need: number, words: [string, RuleId, RuleId?][]][] = [
  [0, [["apple", "free"], ["house", "free"], ["ice cream", "three"], ["cloud", "quick"], ["umbrella", "line"], ["crown", "free"]]],
  [8, [["fish", "free"], ["snail", "mirror"], ["spider", "quick"], ["giraffe", "three"], ["butterfly", "mirror"], ["octopus", "fade"]]],
  [18, [["chair", "ruler"], ["mug", "ink"], ["headphones", "line"], ["envelope", "ruler"], ["light bulb", "fade"], ["hourglass", "ink"]]],
  [30, [["bus", "shapes"], ["sailboat", "flip"], ["ladder", "quick"], ["hot air balloon", "shapes"], ["The Eiffel Tower", "line"], ["tree", "flip"]]],
  [44, [["rainbow", "blind"], ["lollipop", "flip"], ["rollerskates", "three"], ["diamond", "blind"], ["windmill", "mirror"], ["tornado", "line"]]],
  [60, [["pear", "mirror", "quick"], ["bucket", "ink", "mirror"], ["door", "ruler", "quick"], ["snowman", "line", "flip"], ["television", "fade", "shapes"], ["sword", "blind", "three"]]],
];

export const CHAPTERS: Chapter[] = PATH.map(([need, words], c) => ({
  id: c + 1, need, list: words.map(([cat, rule, and], i) => ({ id: `${c + 1}-${i + 1}`, cat, rule, ...(and ? { and } : {}) })),
}));
export const ALL: Challenge[] = CHAPTERS.flatMap((c) => c.list);
export const MAX_STARS = ALL.length * 3;

/** How much the rules together make drawing harder (two rules add up, at most 3 places). */
export const easeOf = (rules: RuleId | RuleId[]): number =>
  Math.min(3, [rules].flat().reduce((n, r) => n + RULES[r].ease, 0));

/**
 * The stars a drawing earns: how far down the matcher's list the right kind is (rank 0 is its first
 * guess), and the rules. 3 stars: the first guess; 2: the first five; 1: the first fifteen. Hard
 * rules allow a few places more (`ease`).
 */
export function starsFor(rank: number, rules: RuleId | RuleId[], p = 1): number {
  const e = easeOf(rules);
  if (p < 0.002) return 0;
  if (rank <= e) return 3;
  if (rank < 5 + 2 * e) return 2;
  if (rank < 15 + 5 * e) return 1;
  return 0;
}

/** The points of a drawing (at most 1000): how sure the matcher is, and time left when it was sure. */
export function pointsFor(p: number, rank: number, timeLeft: number): number {
  return Math.round(700 * Math.max(0, Math.min(1, p)) + (rank === 0 ? 300 * Math.max(0, Math.min(1, timeLeft)) : 0));
}

/** What the player has done so far: stars and best points by challenge id. */
export type Progress = Record<string, { s: number; p: number; n?: number }>;

export const starsOf = (pr: Progress): number => ALL.reduce((n, c) => n + (pr[c.id]?.s ?? 0), 0);

/** Is this chapter open? */
export const chapterOpen = (pr: Progress, ch: Chapter): boolean => starsOf(pr) >= ch.need;

/** Is this challenge open: its chapter is, and the one before it has a star (or three tries). */
export function challengeOpen(pr: Progress, c: Challenge): boolean {
  const ch = CHAPTERS.find((x) => x.list.includes(c));
  if (!ch || !chapterOpen(pr, ch)) return false;
  const i = ch.list.indexOf(c);
  if (i === 0) return true;
  const before = pr[ch.list[i - 1].id];
  return !!before && (before.s > 0 || (before.n ?? 0) >= 3);
}

/** The challenge the big button on the start screen leads to: the first open one without three stars. */
export function nextChallenge(pr: Progress): Challenge {
  return ALL.find((c) => challengeOpen(pr, c) && !(pr[c.id]?.s > 0))
    ?? ALL.find((c) => challengeOpen(pr, c) && (pr[c.id]?.s ?? 0) < 3)
    ?? ALL[0];
}

// ----- the drawing of the day -----

/** Words the matcher knows well, for the drawing of the day. */
export const DAILY_WORDS = [
  "apple", "snail", "sailboat", "chair", "crown", "cloud", "rainbow", "giraffe", "donut", "ladder", "bus", "umbrella",
  "hand", "ice cream", "candle", "star", "door", "car", "snowman", "carrot", "t-shirt", "helicopter", "television",
  "house", "headphones", "hammer", "The Eiffel Tower", "swing set", "skull", "skateboard", "jacket", "birthday cake",
  "pants", "washing machine", "bathtub", "camera", "pear", "toothbrush", "pineapple", "horse", "envelope",
  "hourglass", "octopus", "lollipop", "bucket", "bowtie", "shorts", "dumbbell", "diamond", "paper clip", "tornado",
  "mushroom", "banana", "spider", "mountain", "flower", "cactus", "cookie", "light bulb", "fence", "computer",
  "hot air balloon", "broccoli", "tent", "laptop", "campfire", "angel", "barn", "pillow", "parachute", "golf club",
];
const DAILY_RULES: RuleId[] = ["free", "quick", "line", "three", "mirror", "flip", "fade", "ink", "ruler", "shapes", "blind", "quick", "three", "mirror"];

/** Days since 1 January 1970 in UTC: the drawing of the day changes at midnight UTC. */
export const dayNumber = (ms: number = Date.now()) => Math.floor(ms / 86400000);

function seeded(n: number): () => number {
  let a = (n * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Day n's drawing, the same on every device. Never the same word two days running. */
export function dailyPlan(n: number): Challenge {
  const pick = (d: number) => {
    const r = seeded(d);
    return { cat: DAILY_WORDS[Math.floor(r() * DAILY_WORDS.length)], rule: DAILY_RULES[Math.floor(r() * DAILY_RULES.length)] };
  };
  // Walk from a few days back, moving a word on by one when it would come twice in a row.
  let prev = pick(n - 4);
  for (let d = n - 3; d <= n; d++) {
    const cur = pick(d);
    if (cur.cat === prev.cat) cur.cat = DAILY_WORDS[(DAILY_WORDS.indexOf(cur.cat) + 1) % DAILY_WORDS.length];
    prev = cur;
  }
  return { id: `d${n}`, ...prev };
}

/** Every word of the path and the day is a doodle kind the matcher knows. */
export const knownKind = (cat: string) => kindOf(cat) >= 0;
