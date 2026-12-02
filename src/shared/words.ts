// Picking the words a drawer chooses from.
import { fold } from "./text";
import { WORDS } from "./wordlist";

export type Lang = "en" | "de";
export const TOPICS = Object.keys(WORDS);
/** Harder words give more points. */
export const LEVEL_BONUS = [1, 1, 1.25, 1.5];

export interface WordSet {
  lang: Lang;
  topics: string[];
  levels: number[];
  /** The host's own words, and whether only those are used */
  own: string[];
  ownOnly: boolean;
}
export interface Choice { w: string; lv: number }

const OWN_OK = /^[\p{L}][\p{L} -]{1,23}$/u;

/** The host's own words, checked: letters, spaces and hyphens, no doubles, at most 200. */
export function cleanOwn(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(), out: string[] = [];
  for (const r of raw.slice(0, 400)) {
    if (typeof r !== "string") continue;
    const w = r.replace(/\s+/g, " ").trim();
    const f = fold(w);
    if (!OWN_OK.test(w) || f.length < 2 || seen.has(f)) continue;
    seen.add(f);
    out.push(w);
    if (out.length >= 200) break;
  }
  return out;
}

function pool(set: WordSet): Choice[] {
  const out: Choice[] = [];
  const col = set.lang === "de" ? 1 : 0;
  if (!(set.ownOnly && set.own.length >= 5)) {
    for (const topic of set.topics) {
      for (const row of WORDS[topic] ?? []) if (set.levels.includes(row[2])) out.push({ w: row[col], lv: row[2] });
    }
  }
  for (const w of set.own) out.push({ w, lv: 2 });
  return out;
}

/**
 * Three words for the drawer: not used in this room yet, and of different levels where the
 * settings allow, so there is always an easy way out and a brave one.
 */
export function choices(set: WordSet, used: string[], rnd: () => number = Math.random): Choice[] {
  const seen = new Set(used.map(fold));
  let all = pool(set);
  if (all.length < 3) all = pool({ ...set, topics: TOPICS, levels: [1, 2, 3], ownOnly: false });
  let fresh = all.filter((c) => !seen.has(fold(c.w)));
  if (fresh.length < 3) fresh = all;
  const pick = (list: Choice[]) => list[Math.floor(rnd() * list.length)];
  const out: Choice[] = [];
  const own = fresh.filter((c) => set.own.includes(c.w));
  // With own words mixed in, one of the three is usually one of them.
  if (own.length && !set.ownOnly && rnd() < 0.6) out.push(pick(own));
  for (const lv of [1, 2, 3]) {
    if (out.length >= 3) break;
    const of = fresh.filter((c) => c.lv === lv && !out.some((o) => fold(o.w) === fold(c.w)));
    if (of.length) out.push(pick(of));
  }
  for (let guard = 0; out.length < 3 && guard < 200; guard++) {
    const c = pick(fresh);
    if (!out.some((o) => fold(o.w) === fold(c.w))) out.push(c);
  }
  return out.sort((a, b) => a.lv - b.lv);
}
