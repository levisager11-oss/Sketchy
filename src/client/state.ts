// What is on screen right now, and everything that changes it: entering and leaving rooms,
// messages from the room, quick play. The screens only read this and call these functions.
import { useEffect, useState } from "preact/hooks";
import type { Challenge } from "../shared/challenges";
import type { Op } from "../shared/draw";
import type { Chat, ClientMsg, ServerMsg, Shot, View, Who } from "../shared/room";
import { Key, lang, onLang, t } from "./i18n";
import { Conn, Handlers, connect, quick, randomCode, waitForPlayers } from "./net";
import { Painter } from "./paint";
import { sfx } from "./sound";
import { toki } from "./toki";

/** The sheet of the room: the one drawing everyone looks at. */
export const sheet = new Painter();

/** A drawing to make: one of the path's challenges, the drawing of the day, or one after another player's. */
export interface Task { c: Challenge; kind: "path" | "daily" | "redraw"; remixOf: string | null }

export interface App {
  screen: "home" | "room" | "solo" | "path" | "draw" | "art";
  /** The draw challenge on screen */
  task: Task | null;
  /** A drawing of another player to open on the players' drawings screen */
  artOpen: string;
  code: string;
  view: View | null;
  who: Record<string, Who>;
  chat: Chat[];
  online: boolean;
  /** Why the room is gone ("" while all is well) */
  fatal: string;
  /** The finished drawings of this game, by turn */
  shots: Map<number, Op[]>;
  /** Players this player doesn't want to hear from, and ones already reported */
  muted: Set<string>;
  reported: Set<string>;
  /** Quick play: asking the lobby, waiting for others while playing alone, a room on offer */
  busy: boolean;
  searching: boolean;
  offer: { code: string; until: number } | null;
  toast: string;
}

export const app: App = {
  screen: "home", task: null, artOpen: "", code: "", view: null, who: {}, chat: [], online: true, fatal: "",
  shots: new Map(), muted: new Set(), reported: new Set(),
  busy: false, searching: false, offer: null, toast: "",
};

const subs = new Set<() => void>();
/** Something changed: draw the screens again. */
export function touch() { for (const f of subs) f(); }
export function useApp(): App {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((n) => n + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return app;
}

onLang(touch);

let toastTimer = 0;
export function toast(text: string) {
  app.toast = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { app.toast = ""; touch(); }, 3200);
  touch();
}

// ----- the room -----

let conn: Conn | null = null;
/** The room's clock minus this device's. */
let offset = 0;
export const now = () => Date.now() + offset;
/** How far into the turn the player guessed the word (-1: not yet). */
let guessedAt = -1;

export function send(m: ClientMsg): boolean { return conn?.send(m) ?? false; }

/** link: how the room is reached (the recording mode puts a room inside the page instead). */
export function enter(code: string, opt: { create?: boolean; pub?: boolean } = {}, link: (code: string, opt: { create?: boolean; pub?: boolean; lang: "en" | "de" }, h: Handlers) => Conn = connect) {
  conn?.close();
  stopSearch();
  Object.assign(app, { screen: "room", code, view: null, who: {}, chat: [], online: true, fatal: "", shots: new Map() });
  sheet.setFade(null);
  sheet.set([]);
  if (!opt.pub && link === connect) toki.event(opt.create ? "room-opened" : "room-joined");
  conn = link(code, { ...opt, lang: lang() }, {
    msg: onMsg,
    status(on) { app.online = on; touch(); },
    fatal(why) {
      conn = null;
      toki.room(null);
      // Quick play sent the player to a room that filled up in the meantime: look for another.
      if (why === "full" && opt.pub && quickTries < 2) {
        quickTries++;
        app.screen = "home";
        app.view = null;
        touch();
        void playNow(true);
        return;
      }
      // Leaving on purpose just goes home; everything else is explained.
      if (why === "closed") { app.screen = "home"; app.view = null; } else app.fatal = why;
      touch();
    },
  });
  touch();
}

export function openRoom() { enter(randomCode(), { create: true }); }

export function leave() {
  conn?.close();
  conn = null;
  toki.room(null);
  sheet.setFade(null);
  Object.assign(app, { screen: "home", view: null, fatal: "", code: "" });
  touch();
}

function onMsg(m: ServerMsg) {
  switch (m.t) {
    case "view": {
      const prev = app.view, v = m.v;
      const d = v.now - Date.now();
      offset = Math.abs(d - offset) > 250 ? d : offset + (d - offset) * 0.2;
      if (!prev) toki.room(v.code);
      app.view = v;
      changed(prev, v);
      break;
    }
    case "who": {
      const n = Object.keys(app.who).length;
      app.who = Object.fromEntries(m.p.map((w) => [w.id, w]));
      if (n && m.p.length > n) sfx.pop();
      if (m.p.length < n) sfx.bye();
      break;
    }
    case "log": app.chat = m.c.slice(); break;
    case "chat":
      app.chat.push(m.c);
      if (app.chat.length > 160) app.chat.splice(0, app.chat.length - 160);
      if (m.c.e === "ok" && m.c.from !== app.view?.me) sfx.ding();
      if (m.c.e === "close") sfx.close();
      break;
    case "ops": sheet.set(m.o); return;
    case "op": sheet.add(m.o); if (m.o.k === "x") sfx.page(); if (m.o.k === "f") sfx.splash(); return;
    case "pt": sheet.extend(m.p); return;
    case "undo": sheet.undo(); return;
    case "shot": app.shots.set(m.i, m.o); break;
    case "err": {
      const key = `err.${m.e}` as Key;
      if (m.e === "slow" || m.e === "few") toast(t(key));
      return;
    }
    default: return;
  }
  touch();
}

/** Looks at what is new in the room: sounds, the fading twist, the gallery, Toki's lists. */
function changed(prev: View | null, v: View) {
  const me = v.me, phase = v.phase, was = prev?.phase;
  if (prev?.game !== v.game && prev) app.shots = new Map();
  sheet.setFade(phase === "draw" && v.twist?.id === "fade" ? () => now() - (app.view?.start ?? 0) : null);

  const mine = v.ps.find((p) => p.id === me), before = prev?.ps.find((p) => p.id === me);
  if (mine?.guessed && !before?.guessed && phase === "draw") { guessedAt = now() - v.start; sfx.correct(); }
  if (prev && v.mask !== prev.mask && phase === "draw" && was === "draw" && !v.word) sfx.hint();

  if (phase === was && prev?.turn === v.turn) return;
  // A new turn, or no turn at all: a clean sheet.
  if (phase !== "draw" && phase !== "reveal" && was !== undefined) sheet.set([]);
  if (phase === "pick") {
    guessedAt = -1;
    if (was === "lobby") toki.event("game-start");
    if (v.drawer === me) sfx.yours(); else sfx.turn();
  }
  if (phase === "reveal" && v.result) {
    const res = v.result, shot = v.gallery?.find((g) => g.i === v.turn - 1);
    if (shot && sheet.ops.length) app.shots.set(shot.i, sheet.ops.map((o) => ({ ...o, p: o.p.slice() })));
    const got = Object.keys(res.gains).filter((id) => id !== res.by).length;
    sfx.reveal(got > 0);
    if (res.by !== me && res.gains[me] > 0) {
      toki.achievement("first-guess");
      if (guessedAt >= 0 && guessedAt < 5000) toki.achievement("lightning");
    }
    if (res.by === me && res.gains[me] > 0) {
      toki.achievement("first-drawing");
      if (res.why === "all" && v.ps.length >= 4) toki.achievement("crystal-clear");
      if (res.ups >= 3) toki.achievement("crowd-pleaser");
      if (v.twist) toki.achievement("twisted");
      if (v.lv === 3) toki.achievement("hard-word");
    }
  }
  if (phase === "end" && was !== "end") {
    const top = Math.max(...v.ps.map((p) => p.score));
    const won = !!mine && mine.score === top && top > 0 && v.ps.length >= 2;
    const bestMine = bestShot(v.gallery ?? [])?.by === me;
    // Only a game the player was in from the start of at least one turn counts.
    if (prev && mine) toki.gameDone(`${v.code}:${v.game}`, mine.score, won, v.ps.length, bestMine);
    if (prev) (won ? sfx.win : sfx.reveal)(true);
    for (const g of v.gallery ?? []) if (!app.shots.has(g.i)) send({ t: "gal", i: g.i });
  }
}

/** The drawing the players liked most (the earlier one when two are level); none without a like. */
export function bestShot(shots: Shot[]): Shot | null {
  let best: Shot | null = null;
  for (const g of shots) {
    const n = g.ups - g.downs;
    if (n > 0 && (!best || n > best.ups - best.downs || (n === best.ups - best.downs && g.ups > best.ups))) best = g;
  }
  return best;
}

// ----- quick play -----

/** How often quick play has looked again because a room was full. */
let quickTries = 0;
let waiter: { later(): void; close(): void } | null = null;
let offerTimer = 0;
let snooze = 0;

function locked(secs: number) {
  stopSearch();
  toast(t("quick.locked", { n: Math.max(1, Math.ceil(secs / 60)) }));
}

/** "Play now": into a room with others, or a solo run until someone else comes. */
export async function playNow(again = false) {
  if (app.busy) return;
  if (!again) quickTries = 0;
  app.busy = true;
  touch();
  const a = await quick(lang());
  app.busy = false;
  if (a.offline) { toast(t("quick.offline")); return; }
  if (a.locked) { locked(a.locked); return; }
  if (a.room) { enter(a.room, { create: true, pub: true }); return; }
  search();
  app.screen = "solo";
  touch();
}

/** Tells the lobby this player would like company (while they play alone). */
export function search() {
  stopSearch();
  snooze = 0;
  app.searching = true;
  waiter = waitForPlayers(lang(), (code) => {
    // "Not now" holds for a while, also when the connection to the lobby was made anew.
    if (Date.now() < snooze) return;
    app.offer = { code, until: Date.now() + 20000 };
    sfx.offer();
    clearTimeout(offerTimer);
    offerTimer = window.setTimeout(() => declineOffer(), 20000);
    touch();
  }, locked);
  touch();
}

export function acceptOffer() {
  const o = app.offer;
  if (o) enter(o.code, { create: true, pub: true });
}

export function declineOffer() {
  clearTimeout(offerTimer);
  if (!app.offer) return;
  snooze = Date.now() + 90000;
  waiter?.later();
  app.offer = null;
  touch();
}

export function stopSearch() {
  clearTimeout(offerTimer);
  waiter?.close();
  waiter = null;
  app.searching = false;
  app.offer = null;
}

export function goHome() {
  stopSearch();
  app.screen = "home";
  touch();
}
