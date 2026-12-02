// A room and its rules: who is in it, whose turn it is, what the word is, who guessed it and
// what that is worth. The room server runs this; it has no idea about sockets or storage, it
// only takes messages and the time and says what to send to whom.
import { MAX_NUMS, MAX_OPS, DUO, INK_BUDGET, Op, TWISTS, Twist, TwistId, cleanOp, cleanPts, inkUsed, okAvatar, opLength, twistAllows } from "./draw";
import { Plan, plan } from "./plan";
import { close, fold, goodName, mask, same, tidy } from "./text";
import { Choice, LEVEL_BONUS, Lang, TOPICS, WordSet, choices, cleanOwn } from "./words";

export type Phase = "lobby" | "pick" | "draw" | "reveal" | "end";

export interface Settings extends WordSet {
  /** How long a game should take */
  minutes: number;
  twists: "off" | "some" | "all";
}

export const PICK_MS = 15000, REVEAL_MS = 7000, END_MS = 30000, COUNT_MS = 6000;
export const MAX_PRIVATE = 16, MAX_PUBLIC = 8;
/** How long a player who lost the connection keeps their place. */
const GONE_IDLE = 15000, GONE_GAME = 60000, DRAWER_GONE = 10000;
/** A guesser who is away this long is no longer waited for when everyone else has the word. */
const AWAY_SKIP = 8000;

export interface Player {
  id: string;
  name: string;
  av: string;
  /** Order of joining: the order of drawing */
  seq: number;
  score: number;
  on: boolean;
  /** When the connection was lost (0 while on) */
  off: number;
  /** Has drawn in this round (or joined during it) */
  drew: boolean;
  guessed: boolean;
  /** Points won this turn */
  gain: number;
  /** Thumb for the current drawing: 1, -1 or 0 */
  like: number;
  /** Who voted to remove this player */
  kv: string[];
  /** When they last wrote (against flooding) */
  said: number[];
  /** Who shares a connection with whom: votes from one group count once (quick play) */
  grp?: string;
  /** When they last changed their thumb */
  liked?: number[];
}

export interface Result {
  word: string;
  why: "all" | "time" | "left";
  by: string;
  gains: Record<string, number>;
  ups: number;
  downs: number;
}

/** A finished drawing in the gallery (its strokes are kept apart). */
export interface Shot {
  i: number;
  by: string;
  name: string;
  word: string;
  lv: number;
  twist: TwistId | null;
  ups: number;
  downs: number;
}

/**
 * A line in the chat. k: say = for everyone, hush = only for those who know the word,
 * sys = something that happened (e names it: join, left, ok, close, host, kicked, vote, alone).
 */
export interface Chat {
  id: number;
  k: "say" | "hush" | "sys";
  from?: string;
  n?: string;
  x?: string;
  e?: string;
}

export interface RoomState {
  code: string;
  /** A quick-play room: no host, starts by itself, anyone can be sent here */
  pub: boolean;
  host: string;
  phase: Phase;
  players: Player[];
  seq: number;
  banned: string[];
  set: Settings;
  /** Counts the games played in this room */
  game: number;
  round: number;
  rounds: number;
  secs: number;
  /** Turns played in this game */
  turn: number;
  drawer: string;
  opts: Choice[];
  word: string;
  lv: number;
  twist: Twist | null;
  lastTwist: boolean;
  /** The twist that came up last, so the next one is another */
  twistBefore: string;
  start: number;
  /** When the current phase ends (0: it waits for someone) */
  until: number;
  /** Positions of letters already shown, and when the next ones come */
  hints: number[];
  hintAt: number[];
  used: string[];
  result: Result | null;
  gallery: Shot[];
  chatSeq: number;
  log: Chat[];
}

export interface View {
  code: string;
  pub: boolean;
  phase: Phase;
  host: string;
  me: string;
  game: number;
  set: Settings;
  plan: Plan;
  round: number;
  rounds: number;
  secs: number;
  turn: number;
  ps: { id: string; score: number; on: boolean; drew: boolean; guessed: boolean; gain: number; kv: number }[];
  drawer: string;
  opts?: Choice[];
  /** Only for those who know it: the drawer, and whoever guessed it */
  word?: string;
  /** The word with hidden letters as "_" */
  mask: string;
  lv: number;
  twist: Twist | null;
  start: number;
  until: number;
  now: number;
  ups: number;
  downs: number;
  like: number;
  /** Votes needed to remove someone (quick play) */
  need: number;
  result?: Result;
  gallery?: Shot[];
}

export interface Who { id: string; name: string; av: string }

export type ClientMsg =
  | { t: "hi"; name: string; av: string }
  | { t: "me"; name: string; av: string }
  | { t: "set"; s: Partial<Settings> }
  | { t: "start" }
  | { t: "pick"; i: number }
  | { t: "say"; x: string }
  | { t: "op"; o: Op }
  /** i: the number of the line these points belong to, so they never land on another one */
  | { t: "pt"; p: number[]; i?: number }
  | { t: "undo" }
  | { t: "like"; v: number }
  | { t: "kick"; id: string }
  | { t: "report"; id: string }
  | { t: "again" }
  | { t: "gal"; i: number }
  | { t: "leave" };

export type ServerMsg =
  | { t: "view"; v: View }
  | { t: "who"; p: Who[] }
  | { t: "log"; c: Chat[] }
  | { t: "chat"; c: Chat }
  | { t: "ops"; o: Op[] }
  | { t: "op"; o: Op }
  | { t: "pt"; p: number[] }
  | { t: "undo" }
  | { t: "shot"; i: number; o: Op[] }
  | { t: "out"; why: string }
  | { t: "err"; e: string; fatal?: boolean };

/** to: a player's id, or "" for everyone; not: everyone but this player; hush: only who knows the word. */
export interface Out { to: string; not?: string; hush?: boolean; m: ServerMsg }
export interface Strike { kind: "kick" | "report"; id: string; by: string }

export function defaults(lang: Lang, pub: boolean): Settings {
  return { lang, topics: [...TOPICS], levels: [1, 2, 3], own: [], ownOnly: false, minutes: pub ? 10 : 20, twists: "some" };
}

export function newRoom(code: string, pub: boolean, lang: Lang): RoomState {
  return {
    code, pub, host: "", phase: "lobby", players: [], seq: 1, banned: [], set: defaults(lang, pub),
    game: 0, round: 0, rounds: 0, secs: 0, turn: 0, drawer: "", opts: [], word: "", lv: 1, twist: null, lastTwist: false, twistBefore: "",
    start: 0, until: 0, hints: [], hintAt: [], used: [], result: null, gallery: [], chatSeq: 1, log: [],
  };
}

/** Settings from a browser, checked against the ones in place. */
export function cleanSettings(raw: unknown, cur: Settings): Settings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Settings = { ...cur };
  if (o.lang === "en" || o.lang === "de") out.lang = o.lang;
  if (o.minutes === 10 || o.minutes === 20 || o.minutes === 30) out.minutes = o.minutes;
  if (o.twists === "off" || o.twists === "some" || o.twists === "all") out.twists = o.twists;
  if (Array.isArray(o.topics)) {
    const t = TOPICS.filter((id) => (o.topics as unknown[]).includes(id));
    out.topics = t.length ? t : [...TOPICS];
  }
  if (Array.isArray(o.levels)) {
    const l = [1, 2, 3].filter((n) => (o.levels as unknown[]).includes(n));
    out.levels = l.length ? l : [1, 2, 3];
  }
  if (Array.isArray(o.own)) out.own = cleanOwn(o.own);
  if (typeof o.ownOnly === "boolean") out.ownOnly = o.ownOnly;
  if (out.own.length < 5) out.ownOnly = false;
  return out;
}

const isLetter = (ch: string) => /\p{L}/u.test(ch);

export class RoomCore {
  out: Out[] = [];
  /** Everyone needs a fresh view / the list of names and avatars */
  dirty = false;
  whoDirty = false;
  /** The current drawing changed (the server stores it now and then) */
  opsDirty = false;
  /** A new game began: the stored drawings of the last one can go */
  wipe = false;
  /** Finished drawings to store for the gallery */
  shots: { i: number; ops: Op[] }[] = [];
  /** For the lobby: players voted out or reported in a quick-play room */
  strikes: Strike[] = [];
  /** Players taken out of the room: their connections are closed */
  gone: { id: string; why: string }[] = [];
  private resynced = 0;

  constructor(public s: RoomState, public ops: Op[] = [], private rnd: () => number = Math.random) {}

  find(id: string): Player | undefined { return this.s.players.find((p) => p.id === id); }
  live(): Player[] { return this.s.players.filter((p) => p.on); }
  get empty(): boolean { return this.s.players.length === 0; }
  private knows(p: Player): boolean { return p.guessed || p.id === this.s.drawer; }
  private playing(): boolean { return this.s.phase === "pick" || this.s.phase === "draw" || this.s.phase === "reveal"; }

  private send(to: string, m: ServerMsg) { this.out.push({ to, m }); }
  private chat(c: Omit<Chat, "id">, opt: { to?: string; hush?: boolean } = {}) {
    const line: Chat = { id: this.s.chatSeq++, ...c };
    this.out.push({ to: opt.to ?? "", hush: opt.hush, m: { t: "chat", c: line } });
    // Newcomers see the last lines that were for everyone.
    if (!opt.to && !opt.hush) {
      this.s.log.push(line);
      if (this.s.log.length > 40) this.s.log.splice(0, this.s.log.length - 40);
    }
  }

  // ----- coming and going -----

  join(id: string, rawName: unknown, av: unknown, now: number, grp = ""): string {
    const s = this.s;
    let p = this.find(id);
    const name = this.freeName(goodName(rawName) || "Player", id);
    const avatar = okAvatar(av) ? av : "";
    if (p) {
      p.on = true; p.off = 0;
      if (grp) p.grp = grp;
      if (p.name !== name || p.av !== avatar) { p.name = name; p.av = avatar; }
    } else {
      if (s.banned.includes(id)) return "banned";
      if (s.players.length >= (s.pub ? MAX_PUBLIC : MAX_PRIVATE)) return "full";
      p = {
        id, name, av: avatar, seq: s.seq++, score: 0, on: true, off: 0,
        // Whoever joins during a round guesses at once and draws from the next round on.
        drew: this.playing(), guessed: false, gain: 0, like: 0, kv: [], said: [], grp: grp || undefined,
      };
      s.players.push(p);
      if (!s.pub && !this.find(s.host)) s.host = id;
      this.chat({ k: "sys", e: "join", n: p.name });
    }
    this.whoDirty = true;
    this.dirty = true;
    this.send(id, { t: "log", c: s.log });
    this.send(id, { t: "ops", o: this.playing() ? this.ops : [] });
    this.tick(now);
    return "";
  }

  private freeName(name: string, id: string): string {
    const taken = (n: string) => this.s.players.some((p) => p.id !== id && fold(p.name) === fold(n));
    if (!taken(name)) return name;
    for (let i = 2; i < 40; i++) {
      const n = `${name.slice(0, 13)} ${i}`;
      if (!taken(n)) return n;
    }
    return name;
  }

  /** The connection is gone; the place is kept for a while. */
  drop(id: string, now: number) {
    const p = this.find(id);
    if (!p || !p.on) return;
    p.on = false; p.off = now;
    this.dirty = true;
    this.tick(now);
  }

  private remove(p: Player, now: number, why: "left" | "kicked" | "voted") {
    const s = this.s;
    const i = s.players.indexOf(p);
    if (i < 0) return;
    s.players.splice(i, 1);
    for (const q of s.players) q.kv = q.kv.filter((v) => v !== p.id);
    this.chat({ k: "sys", e: why === "left" ? "left" : "kicked", n: p.name });
    if (why !== "left") this.gone.push({ id: p.id, why });
    if (!s.pub && s.host === p.id) {
      const next = [...this.live()].sort((a, b) => a.seq - b.seq)[0] ?? s.players[0];
      s.host = next ? next.id : "";
      if (next) this.chat({ k: "sys", e: "host", n: next.name });
    }
    this.whoDirty = true;
    this.dirty = true;
    if (p.id === s.drawer) {
      if (s.phase === "draw") this.endTurn("left", now);
      else if (s.phase === "pick") this.nextTurn(now);
    } else if (s.phase === "draw") {
      this.checkAllGuessed(now);
    }
    if (this.playing() && s.players.length < 2) this.finish(now);
  }

  // ----- messages from players -----

  handle(id: string, m: ClientMsg, now: number): string {
    const err = this.act(id, m, now);
    this.tick(now);
    return err;
  }

  private act(id: string, m: ClientMsg, now: number): string {
    const s = this.s, p = this.find(id);
    if (!p || !m || typeof m !== "object") return "gone";
    const host = !s.pub && s.host === id;
    switch (m.t) {
      case "me": {
        const name = this.freeName(goodName(m.name) || p.name, id);
        const av = okAvatar(m.av) ? m.av : p.av;
        if (name !== p.name || av !== p.av) { p.name = name; p.av = av; this.whoDirty = true; }
        return "";
      }
      case "set":
        if (!host || s.phase !== "lobby") return "no";
        s.set = cleanSettings(m.s, s.set);
        this.dirty = true;
        return "";
      case "start":
        if (!host || s.phase !== "lobby") return "no";
        return this.startGame(now);
      case "again":
        if (!host || s.phase !== "end") return "no";
        this.toLobby();
        return "";
      case "pick":
        if (s.phase !== "pick" || s.drawer !== id) return "no";
        this.choose(Number(m.i), now);
        return "";
      case "say":
        return this.say(p, m.x, now);
      case "op": case "pt": case "undo":
        if (s.phase !== "draw" || s.drawer !== id) return "";
        this.draw(m, now);
        return "";
      case "like": {
        if ((s.phase !== "draw" && s.phase !== "reveal") || id === s.drawer || !this.ops.length) return "";
        const v = m.v === 1 ? 1 : m.v === -1 ? -1 : 0;
        if (p.like === v) return "";
        p.liked = (p.liked ?? []).filter((t) => now - t < 5000);
        if (p.liked.length >= 5) return "";
        p.liked.push(now);
        p.like = v;
        this.dirty = true;
        return "";
      }
      case "kick": return this.kick(p, String(m.id), now);
      case "report": {
        const q = this.find(String(m.id));
        if (!s.pub || !q || q === p) return "no";
        this.strikes.push({ kind: "report", id: q.id, by: id });
        return "";
      }
      case "leave":
        this.remove(p, now, "left");
        return "";
      default:
        return "";
    }
  }

  private kick(p: Player, target: string, now: number): string {
    const s = this.s, q = this.find(target);
    if (!q || q === p) return "no";
    if (!s.pub) {
      if (s.host !== p.id) return "no";
      s.banned.push(q.id);
      this.remove(q, now, "kicked");
      return "";
    }
    if (q.kv.includes(p.id)) q.kv = q.kv.filter((v) => v !== p.id);
    else q.kv.push(p.id);
    this.dirty = true;
    if (this.votes(q) >= this.votesNeeded()) {
      s.banned.push(q.id);
      this.strikes.push({ kind: "kick", id: q.id, by: p.id });
      this.remove(q, now, "voted");
    } else if (q.kv.includes(p.id)) {
      this.chat({ k: "sys", e: "vote", n: q.name, x: `${this.votes(q)}/${this.votesNeeded()}` });
    }
    return "";
  }

  /** Votes against a player; several players on one connection count as one voice. */
  private votes(q: Player): number {
    return new Set(q.kv.map((v) => this.find(v)?.grp || v)).size;
  }

  /** More than half of the others, and never one player alone. */
  votesNeeded(): number {
    return Math.max(2, Math.floor((this.live().length - 1) / 2) + 1);
  }

  private say(p: Player, raw: unknown, now: number): string {
    const s = this.s, text = tidy(raw, 80);
    if (!text) return "";
    p.said = p.said.filter((t) => now - t < 4000);
    if (p.said.length >= 6) return "slow";
    p.said.push(now);
    if (s.phase === "draw" && !this.knows(p)) {
      if (same(text, s.word)) { this.correct(p, now); return ""; }
      // Nearly right, or the word inside a sentence: only the guesser hears about it.
      if (close(text, s.word) || fold(text).includes(fold(s.word))) {
        this.chat({ k: "sys", e: "close", x: mask(text) }, { to: p.id });
        return "";
      }
      this.chat({ k: "say", from: p.id, n: p.name, x: mask(text) });
      return "";
    }
    if (s.phase === "draw") this.chat({ k: "hush", from: p.id, n: p.name, x: mask(text) }, { hush: true });
    else this.chat({ k: "say", from: p.id, n: p.name, x: mask(text) });
    return "";
  }

  private correct(p: Player, now: number) {
    const s = this.s;
    const left = Math.max(0, s.until - now) / (s.secs * 1000);
    const first = !s.players.some((q) => q.guessed);
    const pts = Math.round((60 + 240 * Math.min(1, left) + (first ? 40 : 0)) * (LEVEL_BONUS[s.lv] ?? 1));
    p.guessed = true;
    p.gain = pts;
    p.score += pts;
    this.dirty = true;
    this.chat({ k: "sys", e: "ok", from: p.id, n: p.name });
    this.checkAllGuessed(now);
  }

  private checkAllGuessed(now: number) {
    const s = this.s;
    if (s.phase !== "draw") return;
    const guessers = this.live().filter((p) => p.id !== s.drawer);
    if (guessers.length && guessers.every((p) => p.guessed)) this.endTurn("all", now);
  }

  /** The drawer's sheet has something the room refused: send them the room's version (not too often). */
  private resync(now: number) {
    if (now - this.resynced < 1500) return;
    this.resynced = now;
    this.send(this.s.drawer, { t: "ops", o: this.ops });
  }

  private draw(m: ClientMsg, now: number) {
    const s = this.s, ops = this.ops;
    if (m.t === "undo") {
      if (!ops.length || s.twist?.id === "line" || s.twist?.id === "fade") { this.resync(now); return; }
      ops.pop();
      this.opsDirty = true;
      this.out.push({ to: "", not: s.drawer, m: { t: "undo" } });
      return;
    }
    if (m.t === "op") {
      const op = cleanOp(m.o, now - s.start);
      if (!op || ops.length >= MAX_OPS || this.nums() + op.p.length > MAX_NUMS || !twistAllows(s.twist, ops, op)) {
        this.resync(now);
        return;
      }
      ops.push(op);
      this.opsDirty = true;
      this.out.push({ to: "", not: s.drawer, m: { t: "op", o: op } });
      return;
    }
    if (m.t === "pt") {
      const last = ops[ops.length - 1];
      const pts = cleanPts(m.p, 400);
      if (!pts) return;
      // Points for a line the room doesn't have (taken back meanwhile, or refused) are dropped.
      const fits = !!last && last.k === "s" && (typeof m.i !== "number" || m.i === last.i);
      if (!fits || this.nums() + pts.length > MAX_NUMS) { this.resync(now); return; }
      if (s.twist?.id === "ink") {
        const tail = [last.p[last.p.length - 2], last.p[last.p.length - 1], ...pts];
        if (inkUsed(ops) + opLength({ ...last, p: tail }) > INK_BUDGET + 60) { this.resync(now); return; }
      }
      for (const n of pts) last.p.push(n);
      this.opsDirty = true;
      this.out.push({ to: "", not: s.drawer, m: { t: "pt", p: pts } });
    }
  }

  private nums(): number {
    let n = 0;
    for (const op of this.ops) n += op.p.length;
    return n;
  }

  // ----- the game -----

  private startGame(now: number): string {
    const s = this.s, live = this.live();
    if (live.length < 2) return "few";
    const pl = plan(s.set.minutes, live.length);
    s.rounds = pl.rounds; s.secs = pl.secs;
    s.round = 1; s.turn = 0; s.game++;
    s.gallery = []; s.result = null;
    s.used = s.used.slice(-300);
    this.wipe = true;
    this.shots = [];
    for (const p of s.players) { p.score = 0; p.drew = false; p.gain = 0; p.guessed = false; p.like = 0; }
    this.nextTurn(now);
    return "";
  }

  private toLobby() {
    const s = this.s;
    s.phase = "lobby"; s.until = 0; s.drawer = ""; s.word = ""; s.opts = []; s.result = null; s.twist = null;
    s.hints = []; s.hintAt = [];
    this.ops = []; this.opsDirty = true;
    this.dirty = true;
  }

  /** A game can't go on (too few players): show the scores if something was played. */
  private finish(now: number) {
    if (this.s.turn > 0) this.endGame(now);
    else { this.toLobby(); this.chat({ k: "sys", e: "alone" }); }
  }

  private endGame(now: number) {
    const s = this.s;
    this.closeLikes();
    s.phase = "end";
    s.until = s.pub ? now + END_MS : 0;
    s.drawer = ""; s.word = ""; s.opts = []; s.result = null; s.twist = null;
    s.hints = []; s.hintAt = [];
    this.ops = []; this.opsDirty = true;
    this.dirty = true;
  }

  /** Thumbs given while the result was shown still count for the gallery. */
  private closeLikes() {
    const s = this.s, shot = s.gallery[s.gallery.length - 1];
    if (!shot || shot.i !== s.turn - 1 || s.phase !== "reveal" || !s.result) return;
    shot.ups = s.players.filter((p) => p.id !== shot.by && p.like === 1).length;
    shot.downs = s.players.filter((p) => p.id !== shot.by && p.like === -1).length;
  }

  private nextTurn(now: number) {
    const s = this.s;
    this.closeLikes();
    if (this.live().length < 2) {
      // Someone is only away for a moment (their place is kept): the game waits for them.
      if (s.players.length >= 2) {
        if (s.phase !== "reveal") { s.phase = "reveal"; s.result = null; s.drawer = ""; s.word = ""; s.opts = []; }
        s.until = now + 2000;
        this.dirty = true;
        return;
      }
      this.finish(now);
      return;
    }
    const waiting = () => this.live().filter((p) => !p.drew).sort((a, b) => a.seq - b.seq);
    let next = waiting()[0];
    if (!next) {
      if (s.round >= s.rounds) { this.endGame(now); return; }
      s.round++;
      for (const p of s.players) p.drew = false;
      next = waiting()[0];
    }
    next.drew = true;
    for (const p of s.players) { p.guessed = false; p.gain = 0; p.like = 0; }
    s.drawer = next.id;
    s.word = ""; s.lv = 1; s.result = null; s.hints = []; s.hintAt = [];
    this.ops = []; this.opsDirty = true;
    const odds = s.set.twists === "all" ? 1 : s.set.twists === "some" && !s.lastTwist ? 0.25 : 0;
    s.twist = null;
    if (this.rnd() < odds) {
      // Not the same twist twice in a row.
      const pool = TWISTS.filter((id) => id !== s.twistBefore);
      const id = pool[Math.floor(this.rnd() * pool.length)];
      s.twistBefore = id;
      s.twist = id === "duo" ? { id, c: DUO[Math.floor(this.rnd() * DUO.length)] } : { id };
    }
    s.opts = choices(s.set, s.used, this.rnd);
    s.phase = "pick";
    s.start = now;
    s.until = now + PICK_MS;
    this.dirty = true;
  }

  private choose(i: number, now: number) {
    const s = this.s;
    const c = s.opts[i] ?? s.opts[Math.floor(this.rnd() * s.opts.length)];
    if (!c) { this.nextTurn(now); return; }
    s.word = c.w; s.lv = c.lv; s.opts = [];
    s.used.push(c.w);
    s.phase = "draw";
    s.start = now;
    s.until = now + s.secs * 1000;
    const letters = [...c.w].filter(isLetter).length;
    const n = letters <= 3 ? 0 : letters <= 5 ? 1 : letters <= 8 ? 2 : letters <= 12 ? 3 : 4;
    s.hints = [];
    s.hintAt = Array.from({ length: n }, (_, k) => Math.round(now + s.secs * 1000 * (0.45 + 0.4 * (k + 0.5) / n)));
    this.dirty = true;
  }

  private endTurn(why: Result["why"], now: number) {
    const s = this.s, d = this.find(s.drawer);
    const guessers = s.players.filter((p) => p.id !== s.drawer && (p.on || p.guessed));
    const got = guessers.filter((p) => p.guessed);
    const ups = guessers.filter((p) => p.like === 1).length, downs = guessers.filter((p) => p.like === -1).length;
    if (d && got.length && why !== "left") {
      // The drawer earns what the guessers earned on average, so a drawing everyone gets fast
      // pays best. Twist turns pay half as much again, and thumbs up a little on top.
      const avg = got.reduce((a, p) => a + p.gain, 0) / guessers.length;
      d.gain = Math.round(avg * (s.twist ? 1.5 : 1)) + Math.min(50, 10 * Math.max(0, ups - downs));
      d.score += d.gain;
    }
    const gains: Record<string, number> = {};
    for (const p of s.players) if (p.gain > 0) gains[p.id] = p.gain;
    s.result = { word: s.word, why, by: s.drawer, gains, ups, downs };
    if (this.ops.length) {
      s.gallery.push({ i: s.turn, by: s.drawer, name: d?.name ?? "?", word: s.word, lv: s.lv, twist: s.twist?.id ?? null, ups, downs });
      this.shots.push({ i: s.turn, ops: this.ops.slice() });
    }
    s.turn++;
    s.lastTwist = !!s.twist;
    s.hintAt = [];
    s.phase = "reveal";
    s.until = now + REVEAL_MS;
    this.dirty = true;
  }

  /** Lets time pass: ends phases, shows hint letters, lets go of players who stayed away. */
  tick(now: number) {
    const s = this.s;
    for (let guard = 0; guard < 50; guard++) {
      const idle = s.phase === "lobby" || s.phase === "end";
      const late = s.players.find((p) => !p.on && now - p.off >= (idle ? GONE_IDLE : GONE_GAME));
      if (late) { this.remove(late, now, "left"); continue; }
      const d = this.find(s.drawer);
      if (s.phase === "pick") {
        if (d && !d.on && now - d.off >= DRAWER_GONE / 2) { this.nextTurn(now); continue; }
        if (now >= s.until) { this.choose(-1, now); continue; }
      } else if (s.phase === "draw") {
        if (d && !d.on && now - d.off >= DRAWER_GONE) { this.endTurn("left", now); continue; }
        if (now >= s.until) { this.endTurn("time", now); continue; }
        const missing = s.players.filter((p) => p.id !== s.drawer && !p.guessed);
        if (missing.length && s.players.some((p) => p.guessed) && missing.every((p) => !p.on && now - p.off >= AWAY_SKIP)) {
          this.endTurn("all", now);
          continue;
        }
        if (s.hintAt.length && now >= s.hintAt[0]) {
          s.hintAt.shift();
          const hidden = [...s.word].map((ch, i) => (isLetter(ch) && !s.hints.includes(i) ? i : -1)).filter((i) => i >= 0);
          if (hidden.length > 1) s.hints.push(hidden[Math.floor(this.rnd() * hidden.length)]);
          this.dirty = true;
          continue;
        }
      } else if (s.phase === "reveal") {
        if (now >= s.until) { this.nextTurn(now); continue; }
      } else if (s.pub) {
        // Quick play runs by itself: a short countdown once two are there, and game after game.
        const enough = this.live().length >= 2;
        if (s.phase === "end" && now >= s.until) {
          if (enough) this.startGame(now); else this.toLobby();
          continue;
        }
        if (s.phase === "lobby") {
          if (!enough && s.until) { s.until = 0; this.dirty = true; continue; }
          if (enough && !s.until) { s.until = now + COUNT_MS; this.dirty = true; continue; }
          if (enough && now >= s.until) { this.startGame(now); continue; }
        }
      }
      break;
    }
  }

  /** When tick has to run next (0: nothing is waiting). */
  wake(now: number): number {
    const s = this.s;
    const times: number[] = [];
    if (s.until) times.push(s.until);
    if (s.phase === "draw" && s.hintAt.length) times.push(s.hintAt[0]);
    const idle = s.phase === "lobby" || s.phase === "end";
    for (const p of s.players) {
      if (p.on) continue;
      times.push(p.off + (idle ? GONE_IDLE : GONE_GAME));
      if (p.id === s.drawer && s.phase === "draw") times.push(p.off + DRAWER_GONE);
      else if (s.phase === "draw" && !p.guessed) times.push(p.off + AWAY_SKIP);
      if (p.id === s.drawer && s.phase === "pick") times.push(p.off + DRAWER_GONE / 2);
    }
    if (!times.length) return 0;
    return Math.max(now + 20, Math.min(...times));
  }

  // ----- what a player sees -----

  view(id: string, now: number): View {
    const s = this.s, me = this.find(id);
    const knows = !!me && (this.knows(me) || s.phase === "reveal");
    const shown = s.phase === "reveal" || s.phase === "end";
    const letters = [...s.word].map((ch, i) => (!isLetter(ch) || shown || s.hints.includes(i) ? ch : "_")).join("");
    const others = s.players.filter((p) => p.id !== s.drawer);
    const v: View = {
      code: s.code, pub: s.pub, phase: s.phase, host: s.host, me: id, game: s.game, set: s.set,
      plan: this.playing() || s.phase === "end" ? { rounds: s.rounds, secs: s.secs, est: 0 } : plan(s.set.minutes, this.live().length),
      round: s.round, rounds: s.rounds, secs: s.secs, turn: s.turn,
      ps: s.players.map((p) => ({ id: p.id, score: p.score, on: p.on, drew: p.drew, guessed: p.guessed, gain: p.gain, kv: this.votes(p) })),
      drawer: s.drawer, mask: letters, lv: s.lv, twist: s.twist,
      start: s.start, until: s.until, now,
      ups: others.filter((p) => p.like === 1).length, downs: others.filter((p) => p.like === -1).length,
      like: me?.like ?? 0, need: this.votesNeeded(),
    };
    if (s.phase === "pick" && id === s.drawer) v.opts = s.opts;
    if (s.word && knows) v.word = s.word;
    if (s.result && s.phase === "reveal") v.result = s.result;
    if (s.phase === "end" || s.phase === "reveal") v.gallery = s.gallery;
    return v;
  }

  who(): Who[] { return this.s.players.map((p) => ({ id: p.id, name: p.name, av: p.av })); }

  /** Who a queued message is for. */
  targets(o: Out): string[] {
    if (o.to) return [o.to];
    return this.s.players.filter((p) => p.id !== o.not && (!o.hush || this.knows(p))).map((p) => p.id);
  }
}
