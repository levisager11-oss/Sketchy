// The solo run: doodles are drawn one after another, you type what they are. A quick answer
// gives more points, a miss costs one of three lives. It is also what you play while quick
// play looks for other people.
import { useEffect, useRef, useState } from "preact/hooks";
import { DOODLES, DoodleRow } from "../shared/doodles";
import { close, fold, same } from "../shared/text";
import { SayBox, ownKeys } from "./chat";
import { drawDoodle, loadDoodles, unpackDoodle } from "./doodle";
import { Blanks, GameMenu } from "./game";
import { lang, t } from "./i18n";
import { Icon, Layout } from "./parts";
import { sfx } from "./sound";
import { goHome, playNow, useApp } from "./state";
import { saved } from "./store";
import { toki } from "./toki";

type Stage = "ready" | "load" | "play" | "hit" | "miss" | "over" | "error";
interface Run { n: number; lives: number; points: number; guessed: number; streak: number; best: number; used: Set<string> }
interface Doodle {
  row: DoodleRow; strokes: number[][]; answer: string; limit: number; elapsed: number; gain: number;
  /** Letters given away so far, and the order in which the rest will follow */
  shown: number[];
  hints: number[];
}

/** Which letters are given away, in order: the first one first, then others, never more than half. */
function hintOrder(answer: string): number[] {
  const letters = [...answer].map((ch, i) => (/\p{L}/u.test(ch) ? i : -1)).filter((i) => i >= 0);
  if (letters.length < 3) return [];
  const rest = letters.slice(1);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  return [letters[0], ...rest].slice(0, letters.length <= 3 ? 1 : Math.ceil(letters.length / 2));
}

/** The answers for the doodle on the sheet (the recording mode's player reads them). */
export let soloAnswers: string[] = [];

const fresh = (): Run => ({ n: 0, lives: 3, points: 0, guessed: 0, streak: 0, best: 0, used: new Set() });
const BONUS = [1, 1, 1.25, 1.5];

/** Easy doodles first, harder ones the longer the run lasts. */
function tierFor(n: number): number {
  const r = Math.random();
  if (n < 6) return 1;
  if (n < 14) return r < 0.7 ? 1 : 2;
  if (n < 24) return r < 0.4 ? 1 : r < 0.85 ? 2 : 3;
  return r < 0.25 ? 1 : r < 0.7 ? 2 : 3;
}

function pickRow(run: Run): DoodleRow {
  const tier = tierFor(run.n);
  let pool = DOODLES.filter((d) => d[3] === tier && !run.used.has(d[0]));
  if (!pool.length) pool = DOODLES.filter((d) => !run.used.has(d[0]));
  if (!pool.length) { run.used.clear(); pool = DOODLES; }
  return pool[Math.floor(Math.random() * pool.length)];
}

export function Solo({ layout }: { layout: Layout }) {
  const a = useApp();
  const [stage, setStage] = useState<Stage>("ready");
  const [note, setNote] = useState<"" | "close" | "nope">("");
  const [menu, setMenu] = useState(false);
  const [, bump] = useState(0);
  const run = useRef<Run>(fresh());
  const cur = useRef<Doodle | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef(stage);
  live.current = stage;
  const timers = useRef<number[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  const answers = (row: DoodleRow) => (lang() === "de" ? row[2] : row[1]);

  const next = async () => {
    const r = run.current, row = pickRow(r);
    r.used.add(row[0]);
    setStage("load");
    setNote("");
    try {
      const list = await loadDoodles(row[0]);
      if (live.current !== "load") return;
      const strokes = unpackDoodle(list[Math.floor(Math.random() * list.length)]);
      const answer = answers(row)[0];
      soloAnswers = answers(row);
      cur.current = { row, strokes, answer, limit: Math.max(15, 25 - r.n * 0.25) * 1000, elapsed: 0, shown: [], hints: hintOrder(answer), gain: 0 };
      setStage("play");
    } catch {
      setStage("error");
    }
  };

  const start = () => { run.current = fresh(); toki.event("solo-start"); sfx.turn(); void next(); };

  const finish = () => {
    const r = run.current;
    toki.soloDone(r.points, r.guessed, r.best);
    sfx.reveal(r.guessed >= 5);
    setStage("over");
  };

  const miss = () => {
    const r = run.current;
    r.lives--; r.streak = 0; r.n++;
    sfx.wrong();
    setStage("miss");
    later(() => { if (r.lives > 0) void next(); else finish(); }, 2200);
  };

  const guess = (text: string) => {
    const d = cur.current, r = run.current;
    if (live.current !== "play" || !d) return;
    const list = answers(d.row);
    // A slip of the finger in a longer word still counts.
    if (list.some((w) => same(text, w) || (fold(w).length >= 5 && close(text, w)))) {
      const left = Math.max(0, 1 - d.elapsed / d.limit);
      r.streak++; r.best = Math.max(r.best, r.streak); r.guessed++; r.n++;
      d.gain = Math.round((40 + 160 * left) * BONUS[d.row[3]]) + Math.min(50, 5 * (r.streak - 1));
      r.points += d.gain;
      sfx.correct();
      setStage("hit");
      later(() => void next(), 1300);
      return;
    }
    const near = list.some((w) => close(text, w));
    if (near) sfx.close();
    setNote(near ? "close" : "nope");
    later(() => setNote(""), 1100);
  };

  // The clock only runs while the game is on screen.
  useEffect(() => {
    let raf = 0, last = performance.now();
    const loop = (now: number) => {
      const d = cur.current, dt = Math.min(100, now - last);
      last = now;
      if (d && canvas.current) {
        if (live.current === "play" && !document.hidden) {
          d.elapsed += dt;
          // Letters are given away one by one: the first after a third of the time, the last
          // shortly before the end.
          const at = d.elapsed / d.limit;
          const want = at < 0.3 ? 0 : Math.min(d.hints.length, 1 + Math.floor((at - 0.3) / 0.55 * d.hints.length));
          if (d.shown.length < want) { d.shown.push(d.hints[d.shown.length]); sfx.hint(); bump((n) => n + 1); }
          if (d.elapsed >= d.limit) miss();
        }
        drawDoodle(canvas.current, d.strokes, live.current === "play" ? d.elapsed / (d.limit * 0.4) : 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const clock = window.setInterval(() => bump((n) => n + 1), 250);
    return () => { cancelAnimationFrame(raf); clearInterval(clock); timers.current.forEach(clearTimeout); };
  }, []);

  const r = run.current, d = cur.current;
  const playing = stage === "play" || stage === "hit" || stage === "miss" || stage === "load";
  const left = d && stage === "play" ? Math.max(0, Math.ceil((d.limit - d.elapsed) / 1000)) : 0;
  const mask = d ? [...d.answer].map((ch, i) => (!/\p{L}/u.test(ch) || d.shown.includes(i) || stage !== "play" ? ch : "_")).join("") : "";

  return (
    <div class={`solo ${layout.mode} ${playing ? "typing" : ""} ${playing && ownKeys(true) ? "ownkeys" : ""}`}>
      <div class="top">
        <button class="ib" onClick={goHome} aria-label={t("back")}><Icon n="back" /></button>
        <div class="lives" aria-label={t("solo.lives", { n: r.lives })}>
          {[0, 1, 2].map((i) => <span key={i} class={i < r.lives ? "" : "lost"}><Icon n="heart" size={20} /></span>)}
        </div>
        <div class="mid"><span class="score"><Icon n="star" size={20} /> {r.points}</span></div>
        {stage === "play" && <div class={`clock ${left <= 5 ? "low" : ""}`}><Icon n="clock" size={18} /> {left}</div>}
        <button class="ib" onClick={() => setMenu(true)} aria-label={t("menu.title")}><Icon n="dots" /></button>
      </div>
      {a.searching && <div class="searching"><i class="pulse" /> {t("quick.searching")}</div>}
      <div class="stage">
        <div class="sheet-wrap square">
          <div class="paper"><canvas ref={canvas} width={640} height={640} /></div>
          {stage === "ready" && (
            <div class="over-card">
              <h3>{t("solo.title")}</h3>
              <p>{t("solo.how")}</p>
              {saved.soloBest > 0 && <p class="hint">{t("solo.best", { n: saved.soloBest })}</p>}
              <button class="btn primary big" onClick={start}><Icon n="play" /> {t("solo.start")}</button>
            </div>
          )}
          {stage === "over" && (
            <div class="over-card">
              <h3>{t("solo.over")}</h3>
              <p class="bigscore">{r.points}</p>
              <p>{t("solo.result", { n: r.guessed })}</p>
              <p class="hint">{r.points >= saved.soloBest && r.points > 0 ? t("solo.newBest") : t("solo.best", { n: saved.soloBest })}</p>
              <div class="row">
                <button class="btn primary" onClick={start}><Icon n="replay" /> {t("solo.again")}</button>
                {!a.searching && <button class="btn" disabled={a.busy} onClick={() => void playNow()}><Icon n="users" /> {t("home.quick")}</button>}
              </div>
            </div>
          )}
          {stage === "error" && (
            <div class="over-card">
              <h3>{t("solo.error")}</h3>
              <button class="btn primary" onClick={() => void next()}>{t("solo.retry")}</button>
            </div>
          )}
          {stage === "hit" && d && <div class="stamp good">+{d.gain}</div>}
          {stage === "miss" && d && <div class="stamp bad">{t("solo.miss")}</div>}
        </div>
      </div>
      {playing && (
        <div class="side">
          <div class={`solo-word ${stage} ${note}`}>
            {d && stage !== "load" ? (stage === "play" ? <Blanks mask={mask} /> : <span class={`word ${stage === "hit" ? "got" : "shown"}`}>{d.answer}</span>) : <span class="hint">…</span>}
            {note && <em>{note === "close" ? t("solo.close") : t("solo.nope")}</em>}
          </div>
          <SayBox guessing lang={lang()} onSay={guess} hint={t("solo.type")} />
        </div>
      )}
      {menu && <GameMenu v={null} onClose={() => setMenu(false)} />}
    </div>
  );
}
