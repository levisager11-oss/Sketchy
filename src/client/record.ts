// Recording mode: ?record=1&scene=<n>&seed=<number> shows one scene of Sketchy playing by itself,
// for the daily promo videos of toki-clips (its RECORDING.md is the contract). A room runs inside
// the page with computer players, under the same rules as the room server (RoomCore). The player's
// own moves go through the real screen: typing guesses, picking a word, drawing with pen and paint
// bucket. main.tsx only loads this file with that parameter, so normal players never get it.
import { DOODLES } from "../shared/doodles";
import { DUO, H, INK, Op, TwistId, W } from "../shared/draw";
import { ClientMsg, RoomCore, ServerMsg, newRoom } from "../shared/room";
import { WORDS } from "../shared/wordlist";
import { randomAvatar, randomName } from "./avatar";
import { brush } from "./board";
import { loadDoodles } from "./doodle";
import { t } from "./i18n";
import type { Conn, Handlers } from "./net";
import { Art, DRAWABLE, LINE_W, makeArt, oneLine, paintSpot } from "./record-art";
import { soloAnswers } from "./solo";
import { app, enter, sheet, touch } from "./state";
import { saved } from "./store";

const SCENES = [
  { id: 0, name: "guess", about: "A game with five players: another player draws a doodle stroke by stroke and paints it in, the guesses pop up in the chat, the player types theirs and gets it; then the next turns, up to the winners' podium." },
  { id: 1, name: "draw", about: "The player picks one of three words, draws it with the pen and colours it in with the paint bucket, while the others guess it one after another and the points come in." },
  { id: 2, name: "twist", about: "A twist turn: the drawer may only draw one single line, or the ink fades away while drawing, and the others still try to guess the word." },
  { id: 3, name: "solo", about: "The solo run: doodles are drawn stroke by stroke and the player types what they are against the clock; quick answers and streaks give more points." },
  { id: 4, name: "results", about: "The last guesses of a game, the podium with the winner, and the gallery of everything that was drawn, a drawing played back stroke by stroke." },
];

interface Moment { t: number; kind: string; text: string }

const params = new URLSearchParams(location.search);
const sceneNo = Math.max(0, Math.min(SCENES.length - 1, Number(params.get("scene")) || 0));
const seed = Math.floor(Number(params.get("seed")) || 1);

const rec = {
  ready: false,
  canvas: null as HTMLCanvasElement | null,
  scene: SCENES[sceneNo],
  scenes: SCENES,
  moments: [] as Moment[],
  stats: {} as Record<string, number | string>,
};

// ----- chance, time and things to do later -----

/** The same seed, the same video. */
function seeded(n: number): () => number {
  let a = (n * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = seeded(seed);
const R = (a: number, b: number) => a + rnd() * (b - a);
const pickOne = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)];
function shuffle<T>(list: T[]): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** The room's clock runs ahead of the page's while the start of a game is played through at once. */
let skew = 0;
const clock = () => Date.now() + skew;
/** false while playing through at once (nothing is on screen yet), true while filmed. */
let live = false;
let readyAt = 0;

let jobs: { at: number; n: number; fn: () => void }[] = [];
let jobNo = 0;
const at = (time: number, fn: () => void) => { jobs.push({ at: time, n: jobNo++, fn }); };
const later = (ms: number, fn: () => void) => at(clock() + ms, fn);
function runJobs(now: number) {
  for (let guard = 0; guard < 5000; guard++) {
    let best = -1;
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      if (j.at <= now && (best < 0 || j.at < jobs[best].at || (j.at === jobs[best].at && j.n < jobs[best].n))) best = i;
    }
    if (best < 0) return;
    jobs.splice(best, 1)[0].fn();
  }
}

function moment(kind: string, text: string) {
  if (live) rec.moments.push({ t: +((Date.now() - readyAt) / 1000).toFixed(2), kind, text });
}

// ----- the player's hands: typing, tapping, drawing on the real screen -----

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;

/** When the player's hands are free again: one text is typed after the other. */
let typingUntil = 0;

/** Types a text into the guess box letter by letter and sends it; done is called when it is sent. */
function typeIn(selector: string, text: string, ok: () => boolean, done?: () => void) {
  let at0 = Math.max(0, typingUntil + 250 - clock());
  for (let i = 1; i <= text.length; i++) {
    at0 += R(65, 115);
    later(at0, () => {
      const el = document.querySelector<HTMLInputElement>(selector);
      if (!el || !ok()) return;
      setValue.call(el, text.slice(0, i));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  later(at0 + R(180, 300), () => {
    const el = document.querySelector<HTMLInputElement>(selector);
    if (!el || !ok()) return;
    el.form?.requestSubmit();
    done?.();
  });
  typingUntil = clock() + at0 + 300;
}

function tap(el: Element | null | undefined) { (el as HTMLElement | null)?.click(); }

// Synthetic pointers have no real pointer to capture; the drawing works the same without.
const capture = Element.prototype.setPointerCapture;
Element.prototype.setPointerCapture = function (id: number) { try { capture.call(this, id); } catch { /* a synthetic pointer */ } };

/** A pen on the drawer's sheet, at a point of the sheet. */
function pen(type: "pointerdown" | "pointermove" | "pointerup", x: number, y: number) {
  const el = document.querySelector<HTMLCanvasElement>(".paper.mine canvas.over");
  if (!el) return;
  const r = el.getBoundingClientRect();
  // On a mirror turn the screen puts everything on the other side: aim for the other side.
  const mx = core.s.twist?.id === "mirror" ? W - x : x;
  el.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 7, pointerType: "pen", isPrimary: true,
    button: 0, buttons: type === "pointerup" ? 0 : 1,
    clientX: r.left + mx / W * r.width, clientY: r.top + y / H * r.height,
  }));
}

// ----- the room inside the page -----

const ME = "me";
interface Bot { id: string; name: string; av: string }
let core: RoomCore;
let bots: Bot[] = [];
let handlers: Handlers | null = null;
const shots = new Map<number, Op[]>();
const nameOf = (id: string) => (id === ME ? saved.name : bots.find((b) => b.id === id)?.name ?? "");

/** A message as it would arrive over the network: a copy, never the room's own object. */
const deliver = (m: ServerMsg) => handlers?.msg(JSON.parse(JSON.stringify(m)));

/** Sends what the room has to say to the player's screen (the room server does the same). */
function flush() {
  const now = clock();
  for (const s of core.shots.splice(0)) shots.set(s.i, s.ops);
  core.strikes.length = 0;
  core.gone.length = 0;
  core.wipe = false;
  core.opsDirty = false;
  for (const o of core.out.splice(0)) if (core.targets(o).includes(ME)) deliver(o.m);
  if (core.whoDirty) { core.whoDirty = false; deliver({ t: "who", p: core.who() }); }
  if (core.dirty) { core.dirty = false; if (core.find(ME)) deliver({ t: "view", v: core.view(ME, now) }); }
}

function act(id: string, m: ClientMsg) {
  core.handle(id, m, clock());
  flush();
  watch();
}

/** How the screen reaches this room: like a connection to the room server. */
function link(_code: string, _opt: unknown, h: Handlers): Conn {
  handlers = h;
  core.join(ME, saved.name, saved.av, clock());
  flush();
  return {
    send(m) {
      if (m.t === "gal") { const o = shots.get(m.i); if (o) deliver({ t: "shot", i: m.i, o }); return true; }
      if (m.t !== "leave") act(ME, m);
      return true;
    },
    close() { /* the room stays */ },
  };
}

/** A step of a drawing; the room passes it on to everyone but the drawer, so the player's own steps also go on their sheet. */
function drawAs(id: string, m: ClientMsg) {
  if (id === ME) {
    if (m.t === "op") sheet.add({ ...m.o, p: m.o.p.slice() });
    if (m.t === "pt") sheet.extend(m.p);
  }
  act(id, m);
}

// ----- the game: what everyone does on each turn -----

/** The words of this game, one per turn, and how each will be drawn. */
let words: string[] = [];
const arts = new Map<string, Art>();
/** Turns that must (or must not) be a twist turn. */
const twistFor = new Map<number, TwistId | null>();
const levelOf = (w: string) => {
  for (const rows of Object.values(WORDS)) for (const r of rows) if (r[0] === w) return r[2];
  return 1;
};

let seen = "";
/** The pick the computer drawer is about to make (the guess scene starts with it at once). */
let pickNow: (() => void) | null = null;
let drawStart = 0, inkEnd = 0, paintEnd = 0;

function watch() {
  const s = core.s;
  const key = `${s.game}:${s.phase}:${s.turn}`;
  if (key === seen) return;
  seen = key;
  if (s.phase === "pick") onPick();
  else if (s.phase === "draw") onDraw();
  else if (s.phase === "reveal") onReveal();
  else if (s.phase === "end") onEnd();
}

function onPick() {
  const s = core.s, k = s.turn, word = words[k % words.length], lv = levelOf(word);
  // The word to draw and two others of other levels, as the room would offer them.
  const others = shuffle(Object.values(WORDS).flat().filter((r) => r[2] !== lv && !(r[0] in DRAWABLE)));
  const opts = [{ w: word, lv }];
  for (const r of others) if (opts.length < 3 && !opts.some((o) => o.lv === r[2])) opts.push({ w: r[0], lv: r[2] });
  s.opts = opts.sort((a, b) => a.lv - b.lv);
  const i = s.opts.findIndex((o) => o.w === word);
  if (twistFor.has(k)) {
    const id = twistFor.get(k)!;
    s.twist = id ? (id === "duo" ? { id, c: pickOne(DUO) } : { id }) : null;
    if (id) s.twistBefore = id;
  }
  core.dirty = true;
  flush();
  if (s.twist) moment("twist", `twist turn: ${t(`twist.${s.twist.id}.name` as "twist.line.name")}`);
  const drawer = s.drawer;
  // The player draws the outline with the black pen of medium size.
  if (drawer === ME) Object.assign(brush, { tool: "pen", colour: INK, size: LINE_W });
  if (drawer === ME) {
    // The player taps the word on screen once filming has begun.
    later(1500, () => {
      if (core.s.phase !== "pick" || core.s.turn !== k) return;
      if (live) { tap(document.querySelectorAll(".choices .choice")[i]); moment("pick", `the player picks "${word}"`); } else act(ME, { t: "pick", i });
    });
  } else {
    pickNow = () => { if (core.s.phase === "pick" && core.s.turn === k) act(drawer, { t: "pick", i }); };
    later(drawer === ME ? 1500 : R(1400, 2400), pickNow);
  }
}

let lineNo = 1;

function onDraw() {
  const s = core.s, k = s.turn, drawer = s.drawer, word = s.word, twist = s.twist;
  const art = arts.get(word)!;
  const ok = () => core.s.phase === "draw" && core.s.turn === k;
  // Letters come sooner than in a real game, so a short clip shows them.
  s.hintAt = s.hintAt.map((_, i) => clock() + 7000 + i * 4500);
  drawStart = clock();
  const viaScreen = drawer === ME && live;

  // The lines: as drawn by a person, a little faster than most.
  const speed = R(330, 400) / 1000;
  const lines = twist?.id === "line" ? [oneLine(art)] : art.lines;
  let tm = drawStart + R(250, 450);
  for (const p of lines) {
    const id = lineNo++;
    if (viaScreen) {
      at(tm, () => { if (ok()) pen("pointerdown", p[0], p[1]); });
    } else {
      at(tm, () => { if (ok()) drawAs(drawer, { t: "op", o: { k: "s", c: INK, w: LINE_W, p: [p[0], p[1]], t: 0, i: id } }); });
    }
    let batch: number[] = [], batchAt = tm;
    for (let j = 2; j < p.length; j += 2) {
      tm += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]) / speed;
      const x = p[j], y = p[j + 1];
      if (viaScreen) { at(tm, () => { if (ok()) pen("pointermove", x, y); }); continue; }
      batch.push(x, y);
      if (tm - batchAt >= 45 || batch.length >= 300 || j === p.length - 2) {
        const b = batch;
        at(tm, () => { if (ok()) drawAs(drawer, { t: "pt", p: b, i: id }); });
        batch = [];
        batchAt = tm;
      }
    }
    if (viaScreen) { const x = p[p.length - 2], y = p[p.length - 1]; at(tm + 16, () => { if (ok()) pen("pointerup", x, y); }); }
    tm += R(140, 360);
  }
  inkEnd = tm;

  // Then the paint, where the twist allows it.
  const paints = twist && twist.id !== "duo" ? [] : art.fills.slice(0, twist?.id === "duo" ? 2 : 4).map((f) => ({ ...f, c: twist?.id === "duo" ? twist.c! : f.c }));
  tm += R(300, 600);
  if (viaScreen && paints.length) {
    // On screen: colour, paint bucket, a tap into the part; the parts are looked for on the sheet as drawn.
    const toolbar = (sel: string) => document.querySelector(`.toolbar ${sel}`);
    let current = "", bucket = false;
    for (const f of paints) {
      at(tm, () => {
        const spot = ok() ? paintSpot(sheet.canvas, f.x, f.y) : null;
        if (!spot) return;
        let wait = 0;
        if (f.c !== current) {
          current = f.c;
          later(0, () => { if (ok()) tap(document.querySelector(".toolbar > .tb")); });
          later(380, () => { if (ok()) tap(toolbar(`.tool-pop .sw[aria-label="${f.c}"]`)); });
          wait = 700;
        }
        if (!bucket) {
          bucket = true;
          later(wait, () => { if (ok()) tap(toolbar(`button[title="${t("tool.fill")}"]`)); });
          wait += 380;
        }
        later(wait, () => {
          const now = ok() ? paintSpot(sheet.canvas, spot.x, spot.y) : null;
          if (!now) return;
          pen("pointerdown", now.x, now.y);
          pen("pointerup", now.x, now.y);
          moment("paint", "the player colours the drawing in");
        });
      });
      tm += 1500;
    }
    at(tm, () => { if (ok() && bucket) tap(toolbar(`button[title="${t("tool.pen")}"]`)); });
  } else {
    for (const f of paints) {
      at(tm, () => {
        const spot = ok() ? paintSpot(sheet.canvas, f.x, f.y) : null;
        if (spot) drawAs(drawer, { t: "op", o: { k: "f", c: f.c, w: 0, p: [Math.floor(spot.x), Math.floor(spot.y)], t: 0 } });
      });
      tm += R(650, 950);
    }
  }
  paintEnd = tm;

  // The guessers: wrong guesses first, the word once enough of it is there; the player is among the first.
  const ink = inkEnd - drawStart;
  const guessers = shuffle(s.players.filter((p) => p.id !== drawer).map((p) => p.id));
  const mine = guessers.indexOf(ME);
  if (mine >= 0) { guessers.splice(mine, 1); guessers.splice(Math.min(guessers.length, rnd() < 0.6 ? 1 : 0), 0, ME); }
  const decoys = DRAWABLE[word]?.d ?? [];
  guessers.forEach((id, n) => {
    const frac = 0.62 + 0.45 * (n / Math.max(1, guessers.length - 1));
    let when = Math.max(drawStart + 3200 + n * 600, drawStart + ink * frac + R(200, 1200));
    if (n === guessers.length - 1) when = Math.max(when, paintEnd + R(400, 1200));
    const wrong = shuffle(decoys).slice(0, rnd() < 0.25 ? 0 : rnd() < 0.7 ? 1 : 2);
    if (id === ME && live) {
      // The player: one wrong idea, then nearly, then right, typed into the real guess box.
      const box = ".game .say input";
      const first = drawStart + ink * 0.28;
      if (wrong[0]) at(first, () => { if (ok()) typeIn(box, wrong[0], ok); });
      const near = word.length >= 5 && !word.includes(" ") ? word.slice(0, 2) + word.slice(3) : "";
      if (near) at(Math.max(first + 1800, when - 2600), () => { if (ok()) typeIn(box, near, ok); });
      at(when - word.length * 90 - 250, () => { if (ok()) typeIn(box, word, ok, () => moment("guess", `the player guesses "${word}"`)); });
      // Should the box have been busy, the guess still goes in.
      at(when + 3500, () => { if (ok() && !core.find(ME)?.guessed) act(ME, { t: "say", x: word }); });
      return;
    }
    wrong.forEach((w, i) => at(drawStart + ink * (0.25 + 0.2 * i) + R(0, 900), () => { if (ok() && !core.find(id)?.guessed) act(id, { t: "say", x: w }); }));
    at(when, () => {
      if (!ok() || core.find(id)?.guessed) return;
      moment("guess", `${nameOf(id)} guesses "${word}"`);
      act(id, { t: "say", x: word });
    });
    if (id !== ME && rnd() < 0.7) at(when + R(500, 2400), () => { if (core.s.turn === k || core.s.turn === k + 1) act(id, { t: "like", v: 1 }); });
  });
  rec.stats.turns = k + 1;
}

const CHEERS = ["nice one!", "haha", "so fast", "great drawing", "wow", "lol", "easy", "love it"];

function onReveal() {
  const s = core.s;
  // A shorter look at the result than in a real game.
  s.until = clock() + 4200;
  core.dirty = true;
  flush();
  if (s.result) moment("reveal", `the word was "${s.result.word}"`);
  if (s.result && Object.keys(s.result.gains).length > 1 && rnd() < 0.7) {
    const b = pickOne(bots);
    later(R(700, 1600), () => { if (core.s.phase === "reveal") act(b.id, { t: "say", x: pickOne(CHEERS) }); });
  }
}

function onEnd() {
  const order = [...core.s.players].sort((a, b) => b.score - a.score);
  moment("podium", `${nameOf(order[0].id)} wins with ${order[0].score} points`);
  rec.stats.winner = nameOf(order[0].id);
  rec.stats.top = order[0].score;
  shuffle(bots).slice(0, 3).forEach((b, i) => later(1200 + i * R(700, 1300), () => act(b.id, { t: "say", x: pickOne(["gg", "gg!", "good game", "that was fun", "again!"]) })));
  if (sceneNo === 4 && live) later(3600, browse);
}

// ----- the gallery after the game (scene 4) -----

let browsed = 0;
function browse() {
  const list = [...document.querySelectorAll<HTMLButtonElement>(".gallery .shot:not([disabled])")];
  if (!list.length) return;
  const best = document.querySelector<HTMLButtonElement>(".gallery .shot.best");
  const el = browsed === 0 && best ? best : list[(list.indexOf(best!) + 1 + browsed * 3) % list.length];
  browsed++;
  // Bring the gallery into view first, the way a thumb would.
  const main = document.querySelector<HTMLElement>(".ending-main");
  if (main) {
    const from = main.scrollTop, to = Math.max(0, Math.min(main.scrollHeight - main.clientHeight, el.offsetTop - main.offsetTop - 80));
    for (let i = 1; i <= 20; i++) later(i * 30, () => { main.scrollTop = from + (to - from) * (1 - (1 - i / 20) ** 3); });
  }
  later(900, () => {
    tap(el);
    later(900, () => {
      tap(document.querySelector(".viewer .pop-foot .btn"));
      moment("replay", "a drawing from the gallery is played back stroke by stroke");
      // As long as the playback takes (paint.ts: about ten seconds at most), and a moment to look.
      const shot = core.s.gallery[[...document.querySelectorAll(".gallery .shot")].indexOf(el)];
      const ops = shot ? shots.get(shot.i) : undefined;
      let total = 0;
      for (const op of ops ?? []) total += op.k === "s" ? op.p.length / 2 + 4 : 10;
      const secs = total ? total / Math.max(140, total / 10) : 8;
      later(secs * 1000 + 2200, () => {
        tap(document.querySelector(".sheet-pop .pop-head .ib"));
        later(1400, browse);
      });
    });
  });
}

// ----- the solo run (scene 3) -----

function soloLoop() {
  let last: string[] | null = null, n = 0;
  const all = DOODLES.map((d) => d[1][0]);
  const tick = () => {
    runJobs(clock());
    if (soloAnswers !== last && soloAnswers.length) {
      last = soloAnswers;
      const ans = soloAnswers, word = ans[0], k = ++n;
      const ok = () => soloAnswers === ans && !!document.querySelector(".solo .say input");
      const box = ".solo .say input";
      const react = R(2400, 4800) + (k === 1 ? 600 : 0);
      if (rnd() < 0.4) {
        const pool = DRAWABLE[word]?.d ?? all.filter((w) => w !== word && !ans.includes(w));
        later(react - 1700, () => { if (ok()) typeIn(box, pickOne(pool), ok); });
      }
      later(react, () => {
        if (!ok()) return;
        typeIn(box, word, ok, () => {
          moment("guess", `the player guesses "${word}"`);
          rec.stats.guessed = k;
        });
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ----- starting a scene -----

/** One step of the room's time: things due, the room's own clock, the screen. */
function step() {
  const now = clock();
  runJobs(now);
  core.tick(now);
  flush();
  watch();
}

/** Plays on at once (nothing is filmed yet) until the scene's moment has come. */
function playThrough(until: () => boolean) {
  for (let guard = 0; guard < 40000 && !until(); guard++) {
    skew += 50;
    step();
  }
}

export async function start() {
  Math.random = rnd;
  Object.assign(saved, { lang: "en", sfx: false, music: false, name: randomName(), av: randomAvatar(), nativeKeys: false, seenHelp: true });
  (window as unknown as { __record: typeof rec }).__record = rec;
  await document.fonts.ready;

  if (sceneNo === 3) {
    // Every doodle at hand before filming, so none has to load on camera.
    await Promise.all(DOODLES.map((d) => loadDoodles(d[0]).catch(() => [])));
    app.screen = "solo";
    touch();
    setTimeout(() => {
      tap(document.querySelector(".solo .over-card .btn.primary"));
      live = true;
      readyAt = Date.now();
      soloLoop();
      setTimeout(() => { rec.ready = true; readyAt = Date.now(); }, 50);
    }, 100);
    return;
  }

  // Five players; who joins first draws first in each round.
  const taken = new Set([saved.name]);
  bots = Array.from({ length: 4 }, (_, i) => {
    let name = randomName();
    for (let g = 0; g < 20 && taken.has(name); g++) name = randomName();
    taken.add(name);
    return { id: `bot${i}`, name, av: randomAvatar() };
  });
  core = new RoomCore(newRoom("DOODL", false, "en"), [], rnd);
  words = shuffle(Object.keys(DRAWABLE)).slice(0, 12);
  await Promise.all(words.map(async (w) => arts.set(w, await makeArt(w, rnd))));

  const meFirst = sceneNo === 1;
  if (!meFirst) core.join(bots[0].id, bots[0].name, bots[0].av, clock());
  enter("DOODL", {}, link);
  for (const b of meFirst ? bots : bots.slice(1)) core.join(b.id, b.name, b.av, clock());
  flush();
  // A few words in the chat before the game starts.
  act(bots[1].id, { t: "say", x: "hi all" });
  act(bots[2].id, { t: "say", x: "let's go!" });

  const players = 5, first = players; // the first turn of the second round
  // The filmed turn: no twist, except in the twist scene (one line or fading ink).
  twistFor.set(first, sceneNo === 2 ? (seed % 2 ? "line" : "fade") : null);
  // The player's own turn in the second round is filmed in the guess scene's long version: keep it plain too.
  if (sceneNo === 0) twistFor.set(first + 1, null);
  act(meFirst ? ME : bots[0].id, { t: "start" });
  core.s.rounds = 2;
  core.s.secs = 60;
  core.dirty = true;
  flush();

  const lastTurn = players * 2 - 1;
  playThrough(() => {
    const s = core.s;
    if (sceneNo === 4) return s.phase === "draw" && s.turn === lastTurn && clock() >= drawStart + (inkEnd - drawStart) * 0.75;
    return s.round >= 2 && s.phase === "pick";
  });
  live = true;
  readyAt = Date.now();
  // The guess scene begins with the first lines at once.
  if (sceneNo === 0) pickNow?.();
  if (core.s.twist) moment("twist", `twist turn: ${t(`twist.${core.s.twist.id}.name` as "twist.line.name")}`);
  const loop = () => { step(); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  later(80, () => { rec.ready = true; readyAt = Date.now(); });
  rec.stats.players = players;
}
