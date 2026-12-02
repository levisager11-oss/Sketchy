// Quick play: which open rooms there are, and who is locked out of them for a while.
// The lobby server runs this; like the room rules it knows nothing about sockets.
import type { Lang } from "./words";
import { MAX_PUBLIC } from "./room";

export interface OpenRoom {
  code: string;
  lang: Lang;
  /** Players in it, and when the room last said so */
  n: number;
  at: number;
}

export interface LobbyState {
  rooms: Record<string, OpenRoom>;
  /** Locked out of quick play until (by player id or by address) */
  locks: Record<string, number>;
  /** Who reported a player, and when the first report came */
  reports: Record<string, { by: string[]; at: number }>;
  /** How often a player was voted out lately */
  kicks: Record<string, { n: number; at: number }>;
}

/** A room that hasn't been heard of for this long is forgotten. */
export const ROOM_STALE = 12 * 60000;
/** A room just made for two players who were matched: kept this long while they come in. */
export const ROOM_FRESH = 40000;
const REPORT_WINDOW = 30 * 60000, REPORTS_TO_LOCK = 3;
const LOCK_FIRST = 15 * 60000, LOCK_AGAIN = 60 * 60000, KICK_MEMORY = 6 * 3600000;

export const newLobby = (): LobbyState => ({ rooms: {}, locks: {}, reports: {}, kicks: {} });

export class LobbyCore {
  constructor(public s: LobbyState, private rnd: () => number = Math.random) {}

  /** A room says how many players it has (0: it is empty and gone). */
  report(code: string, lang: Lang, n: number, now: number) {
    if (n <= 0) delete this.s.rooms[code];
    else this.s.rooms[code] = { code, lang, n, at: now };
  }

  /** A room to send a quick-play player to: the fullest one that still has space. */
  find(lang: Lang, now: number): string {
    this.prune(now);
    let best: OpenRoom | null = null;
    for (const r of Object.values(this.s.rooms)) {
      if (r.lang !== lang || r.n >= MAX_PUBLIC) continue;
      if (!best || r.n > best.n) best = r;
    }
    return best ? best.code : "";
  }

  /** A new room for players who were just matched; listed at once so a third finds it too. */
  open(lang: Lang, now: number): string {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    do {
      code = "";
      for (let i = 0; i < 6; i++) code += abc[Math.floor(this.rnd() * abc.length)];
    } while (this.s.rooms[code]);
    // Counted as one player until the room itself reports; forgotten soon if nobody comes.
    this.s.rooms[code] = { code, lang, n: 1, at: now - ROOM_STALE + ROOM_FRESH };
    return code;
  }

  /** A player was voted out of a room, or reported by someone. Returns true when it locks them. */
  strike(kind: "kick" | "report", id: string, by: string, now: number): boolean {
    const s = this.s;
    if (kind === "kick") {
      const k = s.kicks[id] && now - s.kicks[id].at < KICK_MEMORY ? s.kicks[id] : { n: 0, at: now };
      k.n++; k.at = now;
      s.kicks[id] = k;
      s.locks[id] = now + (k.n > 1 ? LOCK_AGAIN : LOCK_FIRST);
      return true;
    }
    let r = s.reports[id];
    if (!r || now - r.at > REPORT_WINDOW) r = s.reports[id] = { by: [], at: now };
    if (!r.by.includes(by)) r.by.push(by);
    if (r.by.length >= REPORTS_TO_LOCK) {
      delete s.reports[id];
      s.locks[id] = Math.max(s.locks[id] ?? 0, now + 2 * LOCK_FIRST);
      return true;
    }
    return false;
  }

  /** Seconds this player (or this address) is still locked out; 0 when free. */
  locked(keys: string[], now: number): number {
    let until = 0;
    for (const k of keys) if (k && this.s.locks[k] > until) until = this.s.locks[k];
    return until > now ? Math.ceil((until - now) / 1000) : 0;
  }

  /** A lock also holds the address it was earned from, so a fresh browser doesn't lift it. */
  lockAlso(id: string, key: string) {
    const until = this.s.locks[id];
    if (until && key) this.s.locks[key] = Math.max(this.s.locks[key] ?? 0, until);
  }

  /** Forgets what is over. */
  prune(now: number) {
    const s = this.s;
    for (const [code, r] of Object.entries(s.rooms)) if (now - r.at > ROOM_STALE) delete s.rooms[code];
    for (const [k, until] of Object.entries(s.locks)) if (until <= now) delete s.locks[k];
    for (const [k, r] of Object.entries(s.reports)) if (now - r.at > REPORT_WINDOW) delete s.reports[k];
    for (const [k, r] of Object.entries(s.kicks)) if (now - r.at > KICK_MEMORY) delete s.kicks[k];
  }
}
