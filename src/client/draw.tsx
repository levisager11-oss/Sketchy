// Draw challenges on screen: the path of challenges with the drawing of the day, and drawing one.
// The game's own matcher (shared/match.ts) watches the drawing and gives the stars.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  ALL, CHAPTERS, Challenge, MAX_STARS, RULES, RuleId, challengeOpen, chapterOpen, dailyPlan, dayNumber,
  pointsFor, rulesOf, starsFor, starsOf,
} from "../shared/challenges";
import { DOODLES } from "../shared/doodles";
import { H, Op, Twist, W } from "../shared/draw";
import { Verdict, kindOf, opStrokes, verdict } from "../shared/match";
import { Publish, openArt } from "./art";
import { Board, Pad, Rules, Toolbar, Tool, brush, resetBrush } from "./board";
import { GameMenu } from "./game";
import { Key, lang, t } from "./i18n";
import { loadMatcher, ready } from "./matcher";
import { Painter } from "./paint";
import { Icon, Layout, useTick } from "./parts";
import { sfx } from "./sound";
import { Task, app, goHome, toast, touch, useApp } from "./state";
import { saved } from "./store";
import { challengeDone, dailyDone, toki } from "./toki";

/** A doodle kind's word in the player's language. */
export function wordOf(cat: string): string {
  const k = kindOf(cat);
  return k < 0 ? cat : DOODLES[k][lang() === "de" ? 2 : 1][0];
}
export const ruleName = (r: RuleId) => t(`rule.${r}.name` as Key);
export const ruleHow = (r: RuleId) => t(`rule.${r}.how` as Key);
/** The names and the how-to of all of a challenge's rules (two in the sixth chapter). */
export const rulesName = (c: { rule: RuleId; and?: RuleId }) => rulesOf(c).map(ruleName).join(" + ");
export const rulesHow = (c: { rule: RuleId; and?: RuleId }) => rulesOf(c).map(ruleHow).join(" ");
const chapterName = (n: number) => t(`ch.c${n}` as Key);

/** A drawing turned round (an upside-down challenge is published the right way up). */
const turned = (ops: Op[]): Op[] => ops.map((o) => ({ ...o, p: o.p.map((v, i) => (i % 2 ? H : W) - v - (o.k === "f" ? 1 : 0)) }));

export function startTask(c: Challenge, kind: Task["kind"] = "path", remixOf: string | null = null) {
  app.task = { c, kind, remixOf };
  app.screen = "draw";
  toki.event("challenge-start");
  touch();
}

export function openPath() { app.screen = "path"; touch(); }

/** The tools and the twist of a rule. */
const PEN: Tool[] = ["pen", "fill", "line", "rect", "ellipse"];
function ruleOne(rule: RuleId): { rules: Rules; twist: Twist | null } {
  const base = { colours: null, undo: true, clear: true };
  switch (rule) {
    case "line": return { rules: { ...base, tools: ["pen"], lines: 1 }, twist: null };
    case "three": return { rules: { ...base, tools: ["pen", "line", "fill"], lines: 3 }, twist: null };
    case "mirror": return { rules: { ...base, tools: PEN }, twist: { id: "mirror" } };
    case "fade": return { rules: { ...base, tools: ["pen", "line", "rect", "ellipse"], undo: false, clear: false }, twist: { id: "fade" } };
    case "ink": return { rules: { ...base, tools: ["pen", "line", "rect", "ellipse"], clear: false }, twist: { id: "ink" } };
    case "ruler": return { rules: { ...base, tools: ["line"] }, twist: null };
    case "shapes": return { rules: { ...base, tools: ["rect", "ellipse"] }, twist: null };
    case "blind": return { rules: { ...base, tools: ["pen", "line", "rect", "ellipse"], undo: false, hidden: true }, twist: null };
    default: return { rules: { ...base, tools: PEN }, twist: null };
  }
}

/** Two rules together: only the tools both leave, the fewer lines, the ink and the mirror of both. */
function rulesFor(c: { rule: RuleId; and?: RuleId }): { rules: Rules; twist: Twist | null } {
  const a = ruleOne(c.rule);
  if (!c.and) return a;
  const b = ruleOne(c.and);
  const tools = a.rules.tools.filter((x) => b.rules.tools.includes(x));
  const lines = a.rules.lines === undefined ? b.rules.lines : b.rules.lines === undefined ? a.rules.lines : Math.min(a.rules.lines, b.rules.lines);
  const twists = [a.twist, b.twist].filter((x): x is Twist => !!x);
  // Only one twist can run at a time; a mirror is carried by the rules, so it can go with another twist.
  const twist = twists.find((x) => x.id !== "mirror") ?? twists[0] ?? null;
  const mirror = twists.some((x) => x.id === "mirror") && twist?.id !== "mirror";
  return {
    rules: {
      ...a.rules, tools, undo: a.rules.undo && b.rules.undo, clear: a.rules.clear && b.rules.clear,
      hidden: a.rules.hidden || b.rules.hidden || undefined, mirror: mirror || undefined, ...(lines !== undefined ? { lines } : {}),
    },
    twist,
  };
}

export function StarRow({ n, size = 20, of = 3 }: { n: number; size?: number; of?: number }) {
  return (
    <span class="starrow" aria-label={`${n} / ${of}`}>
      {Array.from({ length: of }, (_, i) => <i key={i} class={i < n ? "on" : ""}><Icon n="star" size={size} /></i>)}
    </span>
  );
}

// ----- the path -----

function DailyCard() {
  const n = dayNumber(), c = dailyPlan(n);
  const best = saved.day.n === n ? saved.day.best : 0;
  return (
    <div class="card daily">
      <div class="daily-head">
        <h3><Icon n="clock" size={20} /> {t("day.title")}</h3>
        {best > 0 && <StarRow n={saved.day.s} size={16} />}
      </div>
      <p><b>{t("day.today", { word: wordOf(c.cat) })}</b> · <span class="rule-chip"><Icon n="bolt" size={14} /> {ruleName(c.rule)}</span></p>
      <p class="hint">{best > 0 ? t("day.best", { n: best }) : t("day.sub")}</p>
      <button class="btn primary small" onClick={() => { sfx.click(); startTask(c, "daily"); }}><Icon n="pen" /> {t("day.play")}</button>
    </div>
  );
}

export function Path({ layout }: { layout: Layout }) {
  useApp();
  const stars = starsOf(saved.ch);
  const seen = new Set<RuleId>();
  const art = toki.shareState !== "off";
  return (
    <div class={`path ${layout.mode}`}>
      <div class="top">
        <button class="ib" onClick={goHome} aria-label={t("back")}><Icon n="back" /></button>
        <div class="mid"><span class="say-top">{t("ch.title")}</span></div>
        <span class="score small"><Icon n="star" size={20} /> {stars}<small>/{MAX_STARS}</small></span>
      </div>
      <div class="path-main">
        <DailyCard />
        {art && (
          <button class="btn big" onClick={() => { sfx.click(); openArt("path"); }}>
            <Icon n="eye" /> <span><b>{t("home.art")}</b><small>{t("home.artSub")}</small></span>
          </button>
        )}
        {stars >= MAX_STARS / 3 && ALL.every((c) => (saved.ch[c.id]?.s ?? 0) > 0) && <p class="hint">{t("ch.allDone")}</p>}
        {CHAPTERS.map((ch) => {
          const open = chapterOpen(saved.ch, ch);
          const got = ch.list.reduce((n, c) => n + (saved.ch[c.id]?.s ?? 0), 0);
          return (
            <div key={ch.id} class={`card chapter ${open ? "" : "shut"}`}>
              <div class="chapter-head">
                <h3>{t("ch.chapter", { n: ch.id })} · {chapterName(ch.id)}</h3>
                {open ? <span class="hint">{t("ch.stars", { n: got, max: ch.list.length * 3 })}</span>
                  : <span class="hint"><Icon n="lock" size={15} /> {t("ch.need", { n: ch.need })}</span>}
              </div>
              <div class="tiles">
                {ch.list.map((c, i) => {
                  const ok = challengeOpen(saved.ch, c), s = saved.ch[c.id]?.s ?? 0;
                  const fresh = !c.and && !seen.has(c.rule) && c.rule !== "free";
                  seen.add(c.rule);
                  return (
                    <button
                      key={c.id} class={`tile ${ok ? "" : "locked"} ${s ? "won" : ""}`}
                      onClick={() => {
                        if (!ok) { toast(open ? t("ch.locked") : t("ch.lockedChapter", { n: ch.need })); return; }
                        sfx.click();
                        startTask(c);
                      }}
                    >
                      <i class="num">{i + 1}</i>
                      {fresh && <em class="new">{t("ch.newRule")}</em>}
                      <b>{wordOf(c.cat)}</b>
                      <small>{rulesName(c)}</small>
                      {ok ? <StarRow n={s} size={15} /> : <Icon n="lock" size={16} />}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ----- drawing one -----

interface Result { v: Verdict; stars: number; points: number; best: boolean; opened: number }

export function Draw({ layout }: { layout: Layout }) {
  const a = useApp();
  const task = a.task!;
  const c = task.c, kind = kindOf(c.cat), secs = Math.min(...rulesOf(c).map((r) => RULES[r].secs)), all = rulesOf(c);
  const { rules, twist } = useMemo(() => rulesFor(c), [c.rule, c.and]);
  const [round, setRound] = useState(0);
  const clock = useRef(0);
  const [started, setStarted] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [live, setLive] = useState<Verdict | null>(null);
  const [eye, setEye] = useState<"" | "wait" | "fail">(ready ? "" : "wait");
  const [menu, setMenu] = useState(false);
  const [pub, setPub] = useState(false);
  useTick(250);

  // A fresh sheet for every try. Its clock starts with the first line.
  const pad = useMemo<Pad>(() => {
    clock.current = 0;
    return {
      sheet: new Painter(),
      send: () => {},
      time: () => {
        if (!clock.current) { clock.current = Date.now(); setStarted(true); }
        return Date.now() - clock.current;
      },
    };
  }, [round, c.id]);
  const elapsed = () => (clock.current ? Date.now() - clock.current : 0);

  // Each try starts with the rule's first tool (the pen, where it is allowed).
  useEffect(() => { resetBrush(); brush.tool = rules.tools[0]; setResult(null); setLive(null); setStarted(false); }, [pad]);
  useEffect(() => {
    if (ready) return;
    loadMatcher().then(() => setEye(""), () => setEye("fail"));
  }, [eye === "fail"]);
  useEffect(() => {
    pad.sheet.setFade(all.includes("fade") && !result ? () => elapsed() : null);
    return () => pad.sheet.setFade(null);
  }, [pad, result, c.rule, c.and]);

  const judge = (): Verdict | null => {
    if (!ready || kind < 0) return null;
    const strokes = opStrokes(pad.sheet.ops, all.includes("flip"));
    if (!strokes.length) return null;
    return verdict(ready.probs(strokes), kind);
  };

  // The matcher looks again whenever the drawing has changed.
  const seen = useRef("");
  useEffect(() => {
    const id = window.setInterval(() => {
      if (result) return;
      const ops = pad.sheet.ops, sig = `${ops.length}:${ops.reduce((n, o) => n + o.p.length, 0)}`;
      if (sig === seen.current) return;
      seen.current = sig;
      setLive(judge());
    }, 350);
    return () => clearInterval(id);
  }, [pad, result, eye]);

  const finish = (timeUp = false) => {
    if (result) return;
    const v = judge();
    if (!v) {
      if (!ready) return;
      if (!timeUp) { toast(t("ch.empty")); return; }
    }
    const verdictNow = v ?? { p: 0, rank: 999, top: [] };
    const stars = starsFor(verdictNow.rank, all, verdictNow.p);
    const points = v ? pointsFor(verdictNow.p, verdictNow.rank, 1 - elapsed() / (secs * 1000)) : 0;
    const before = starsOf(saved.ch), oldBest = task.kind === "path" ? saved.ch[c.id]?.p ?? 0 : saved.day.n === dayNumber() ? saved.day.best : 0;
    // The day it was started on counts, also when it is finished after midnight.
    if (task.kind === "daily") dailyDone(Number(c.id.slice(1)) || dayNumber(), stars, points);
    challengeDone(c.id, all, stars, points, task.kind === "path");
    const after = starsOf(saved.ch);
    const opened = CHAPTERS.find((ch) => before < ch.need && after >= ch.need)?.id ?? 0;
    sfx.reveal(stars > 0);
    if (opened) window.setTimeout(() => sfx.win(), 500);
    else if (stars === 3) window.setTimeout(() => sfx.correct(), 350);
    setResult({ v: verdictNow, stars, points, best: points > oldBest && points > 0, opened });
    touch();
  };

  // Out of time: the drawing is judged as it is.
  const left = started && !result ? Math.max(0, secs - elapsed() / 1000) : secs;
  useEffect(() => { if (started && !result && left <= 0) finish(true); });
  const lastTick = useRef(0);
  useEffect(() => {
    const s = Math.ceil(left);
    if (started && !result && s <= 5 && s !== lastTick.current) sfx.tick();
    lastTick.current = s;
  });

  const again = () => { sfx.click(); setRound((n) => n + 1); };
  const next = task.kind === "path" ? ALL.find((x, i) => i > ALL.indexOf(c) && challengeOpen(saved.ch, x)) : undefined;
  const back = () => { app.screen = task.kind === "redraw" ? "art" : "path"; touch(); };
  const wide = layout.mode === "wide";
  const hasLines = pad.sheet.ops.some((o) => o.k !== "f" && o.k !== "x");
  const firstTime = !Object.keys(saved.ch).length && task.kind === "path";
  const liveStars = live ? starsFor(live.rank, all, live.p) : 0;
  // A soft ding when the drawing earns another star.
  const shownStars = useRef(0);
  useEffect(() => {
    if (!result && liveStars > shownStars.current) sfx.hint();
    shownStars.current = liveStars;
  }, [liveStars]);
  const words = kind >= 0 ? [DOODLES[kind][1][0], DOODLES[kind][2][0]] : [c.cat];

  return (
    <div class={`draw ${layout.mode} ${result ? "done" : ""}`}>
      <div class="top">
        <button class="ib" onClick={back} aria-label={t("ch.map")}><Icon n="back" /></button>
        <div class="mid"><span class="word"><small>{t("ch.draw")}</small>{wordOf(c.cat)}</span></div>
        {!result && <div class={`clock ${started && left <= 5 ? "low" : ""}`}><Icon n="clock" size={18} /> {Math.ceil(left)}</div>}
        <button class="ib" onClick={() => setMenu(true)} aria-label={t("menu.title")}><Icon n="dots" /></button>
      </div>
      <div class="stage">
        <div class={`sheet-wrap ${result && all.includes("flip") ? "turned" : ""} ${result ? "shown" : ""}`}>
          <Board key={round} draw={!result && !!ready} twist={twist} own={pad} rules={rules} />
          <button class="twist-tag" onClick={() => toast(rulesHow(c))}><Icon n="bolt" size={15} /> {rulesName(c)}</button>
          {!started && !result && (
            <div class="prompt">
              <b>{t("ch.draw")}: {wordOf(c.cat)}</b>
              <span>{rulesHow(c)}</span>
              <small>{firstTime ? t("ch.first") : t("ch.go")}</small>
            </div>
          )}
          {!ready && (
            <div class="over-card">
              {eye === "fail" ? (
                <>
                  <p>{t("ch.loadErr")}</p>
                  <button class="btn primary" onClick={() => setEye("wait")}>{t("solo.retry")}</button>
                </>
              ) : <p class="loading">{t("ch.loading")}</p>}
            </div>
          )}
          {result && <div class="stamp stars-stamp" key={`s${round}`}><StarRow n={result.stars} size={40} /></div>}
        </div>
      </div>
      <div class="side">
        {result ? (
          <div class="card result">
            <StarRow n={result.stars} size={30} />
            <h3>{t(`ch.r${result.stars}` as Key)}</h3>
            {result.v.top.length > 0 && (
              <p>{result.v.rank === 0
                ? t("ch.sure", { n: Math.max(1, Math.round(result.v.p * 100)), word: wordOf(c.cat) })
                : t("ch.saw", { list: result.v.top.map((i) => wordOf(DOODLES[i][0])).join(", ") })}</p>
            )}
            <p class="hint">{t("ch.points", { n: result.points })}{result.best ? ` · ${t("ch.newBest")}` : ""}</p>
            {result.opened > 0 && <p class="opened"><Icon n="star" size={18} /> {t("ch.opened", { n: result.opened, name: chapterName(result.opened) })}</p>}
            <div class="row">
              {task.kind === "path" && result.stars > 0 && next && (
                <button class="btn primary" onClick={() => { sfx.click(); startTask(next); setRound((n) => n + 1); }}><Icon n="play" /> {t("ch.next")}</button>
              )}
              <button class={`btn ${result.stars > 0 && next ? "" : "primary"}`} onClick={again}><Icon n="replay" /> {t("ch.again")}</button>
              {toki.shareState === "ready" && hasLines && <button class="btn" onClick={() => setPub(true)}><Icon n="globe" /> {t("pub.button")}</button>}
              <button class="btn" onClick={back}><Icon n={task.kind === "redraw" ? "back" : "star"} /> {task.kind === "redraw" ? t("back") : t("ch.map")}</button>
            </div>
          </div>
        ) : (
          <div class="meter card">
            <StarRow n={liveStars} size={26} />
            <span class="sees">
              {live && live.top.length
                ? <><small>{t("ch.sees")}</small> <b>{wordOf(DOODLES[live.top[0]][0])}</b></>
                : <small>{started ? t("ch.seesNothing") : rulesName(c)}</small>}
            </span>
            <button class="btn primary" disabled={!ready || !started} onClick={() => finish()}><Icon n="check" /> {t("ch.done")}</button>
          </div>
        )}
      </div>
      {!result && <Toolbar twist={twist} rules={rules} compact={!wide || layout.w < 1140} />}
      {menu && <GameMenu v={null} onClose={() => setMenu(false)} />}
      {pub && (
        <Publish
          ops={all.includes("flip") ? turned(pad.sheet.ops) : pad.sheet.ops} words={words} kind={kind >= 0 ? c.cat : ""} rule={c.rule} remixOf={task.remixOf}
          onClose={() => setPub(false)}
        />
      )}
    </div>
  );
}
