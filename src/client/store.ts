// What the game remembers on this device. Inside Toki, localStorage follows the player to
// their other devices by itself.
import type { Progress } from "../shared/challenges";

export interface Saved {
  /** A random id for this browser: the room knows returning players by it. Never shown. */
  pid: string;
  name: string;
  /** The player typed this name here (so Toki's name doesn't replace it) */
  nameOwn: boolean;
  /** The avatar doodle, packed (see shared/draw.ts) */
  av: string;
  lang: "en" | "de" | "";
  sfx: boolean;
  music: boolean;
  /** Brush settings from last time */
  colour: string;
  size: number;
  /** The phone keyboard instead of the built-in one */
  nativeKeys: boolean;
  games: number;
  wins: number;
  bestGame: number;
  soloBest: number;
  soloMost: number;
  /** The last game whose result was counted (so a reload doesn't count it twice) */
  counted: string;
  seenHelp: boolean;
  /** Draw challenges: stars, best points and tries by challenge id */
  ch: Progress;
  /** The drawing of the day: its day number, the best points and stars that day */
  day: { n: number; best: number; s: number };
  /** On how many days the drawing of the day was finished */
  days: number;
  /** Drawings of other players guessed (the last few ids, so one isn't counted twice), and how many */
  artSeen: string[];
  artGuessed: number;
}

const KEY = "sketchy:v1";

function newPid(): string {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 28);
}

function load(): Saved {
  const base: Saved = {
    pid: "", name: "", nameOwn: false, av: "", lang: "", sfx: true, music: true, colour: "#22222a", size: 9, nativeKeys: false,
    games: 0, wins: 0, bestGame: 0, soloBest: 0, soloMost: 0, counted: "", seenHelp: false,
    ch: {}, day: { n: 0, best: 0, s: 0 }, days: 0, artSeen: [], artGuessed: 0,
  };
  try { Object.assign(base, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { /* fresh start */ }
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(base.pid)) base.pid = newPid();
  if (typeof base.name !== "string") base.name = "";
  if (typeof base.av !== "string") base.av = "";
  // Saves from before the draw challenges (or broken ones) get empty progress.
  if (!base.ch || typeof base.ch !== "object" || Array.isArray(base.ch)) base.ch = {};
  for (const [id, v] of Object.entries(base.ch)) {
    if (!v || typeof v !== "object" || !(v.s >= 0 && v.s <= 3)) delete base.ch[id];
  }
  if (!base.day || typeof base.day !== "object" || typeof base.day.n !== "number") base.day = { n: 0, best: 0, s: 0 };
  if (!Array.isArray(base.artSeen)) base.artSeen = [];
  if (!(base.days >= 0)) base.days = 0;
  if (!(base.artGuessed >= 0)) base.artGuessed = 0;
  return base;
}

export const saved: Saved = load();

export function save(patch: Partial<Saved> = {}) {
  Object.assign(saved, patch);
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ }
}
save();
