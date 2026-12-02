// Avatars: everyone doodles their own little face (or rolls one), and names for the shy.
import { useRef, useState } from "preact/hooks";
import { AV, AV_COLOURS, AV_MAX, AV_WIDTHS, AvStroke, packAvatar, unpackAvatar } from "../shared/draw";
import { lang, t } from "./i18n";
import { Icon, Modal } from "./parts";
import { sfx } from "./sound";

function path(p: number[]): string {
  if (p.length < 4) return `M${p[0]} ${p[1]}l0.01 0`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`;
  return d + `L${p[p.length - 2]} ${p[p.length - 1]}`;
}

function Strokes({ strokes }: { strokes: AvStroke[] }) {
  return (
    <>
      {strokes.map((s, i) => (
        <path key={i} d={path(s.p)} stroke={AV_COLOURS[s.c]} stroke-width={AV_WIDTHS[s.w]} fill="none" stroke-linecap="round" stroke-linejoin="round" />
      ))}
    </>
  );
}

const parsed = new Map<string, AvStroke[]>();
function strokesOf(av: string): AvStroke[] {
  let s = parsed.get(av);
  if (!s) { s = unpackAvatar(av); if (parsed.size > 200) parsed.clear(); parsed.set(av, s); }
  return s;
}

/** A player's face. Without a doodle (or for someone muted) it is a plain smiley. */
export function Avatar({ av, size = 40, plain }: { av: string; size?: number; plain?: boolean }) {
  const strokes = plain || !av ? PLAIN : strokesOf(av);
  return (
    <svg class="av" width={size} height={size} viewBox={`0 0 ${AV} ${AV}`} aria-hidden="true">
      <Strokes strokes={strokes.length ? strokes : PLAIN} />
    </svg>
  );
}

// ----- rolling a face -----

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];

/** A wobbly closed curve around a centre. */
function blob(cx: number, cy: number, rx: number, ry: number, wobble: number, from = 0, to = 360): number[] {
  const p: number[] = [];
  for (let a = from; a <= to; a += 24) {
    const r = 1 + rnd(-wobble, wobble);
    p.push(cx + Math.cos(a * Math.PI / 180) * rx * r, cy + Math.sin(a * Math.PI / 180) * ry * r);
  }
  return p;
}

export function randomAvatar(): string {
  const s: AvStroke[] = [];
  const hue = 1 + Math.floor(Math.random() * 7);
  const cx = 32, cy = 35, rx = rnd(17, 21), ry = rnd(17, 21);
  // Something on top first, so the head's line lies over it.
  const top = pick(["spikes", "hat", "ears", "curl", "bun", "none", "antenna", "flat"]);
  if (top === "spikes") { const p: number[] = []; for (let x = -15; x <= 15; x += 5) p.push(cx + x, cy - ry + 4 - Math.abs(x) / 6, cx + x + 2.5, cy - ry - rnd(5, 10)); s.push({ c: hue, w: 1, p }); }
  if (top === "hat") s.push({ c: hue, w: 2, p: [cx - 12, cy - ry + 3, cx, cy - ry - 16, cx + 12, cy - ry + 3, cx - 12, cy - ry + 3] }, { c: 3, w: 2, p: [cx, cy - ry - 17, cx + 0.5, cy - ry - 17] });
  if (top === "ears") s.push({ c: hue, w: 1, p: [cx - 17, cy - 9, cx - 16, cy - 27, cx - 5, cy - 18] }, { c: hue, w: 1, p: [cx + 17, cy - 9, cx + 16, cy - 27, cx + 5, cy - 18] });
  if (top === "curl") s.push({ c: hue, w: 1, p: blob(cx, cy - ry - 3, 6, 5, 0.1) });
  if (top === "bun") s.push({ c: hue, w: 2, p: blob(cx, cy - ry - 4, 5, 4, 0.15) }, { c: hue, w: 2, p: [cx - 16, cy - 10, cx - 6, cy - ry - 1, cx + 6, cy - ry - 1, cx + 16, cy - 10] });
  if (top === "antenna") s.push({ c: 0, w: 0, p: [cx, cy - ry, cx + 2, cy - ry - 10] }, { c: hue, w: 2, p: [cx + 2, cy - ry - 12, cx + 2.5, cy - ry - 12] });
  if (top === "flat") s.push({ c: hue, w: 3, p: [cx - 15, cy - ry + 5, cx - 5, cy - ry - 1, cx + 6, cy - ry - 1, cx + 15, cy - ry + 5] });
  s.push({ c: 0, w: 0, p: blob(cx, cy, rx, ry, 0.045) });
  const ex = rnd(6, 8.5), ey = cy - rnd(3, 6);
  const eyes = pick(["dots", "rings", "happy", "wide", "glasses", "wink"]);
  for (const side of [-1, 1]) {
    const x = cx + side * ex;
    if (eyes === "dots") s.push({ c: 0, w: 1, p: [x, ey, x + 0.4, ey + 0.4] });
    if (eyes === "rings" || eyes === "glasses") s.push({ c: 0, w: 0, p: blob(x, ey, eyes === "glasses" ? 5 : 3.2, eyes === "glasses" ? 4.5 : 3.6, 0.06) }, { c: 0, w: 0, p: [x + 0.6, ey + 0.4, x + 1, ey + 0.8] });
    if (eyes === "happy" || (eyes === "wink" && side < 0)) s.push({ c: 0, w: 0, p: [x - 3, ey + 1, x, ey - 2, x + 3, ey + 1] });
    if (eyes === "wink" && side > 0) s.push({ c: 0, w: 1, p: [x, ey, x + 0.4, ey + 0.4] });
    if (eyes === "wide") s.push({ c: 0, w: 2, p: [x, ey - 1, x, ey + 1.5] });
  }
  if (eyes === "glasses") s.push({ c: 0, w: 0, p: [cx - ex + 5, ey, cx + ex - 5, ey] });
  const my = cy + rnd(7, 10);
  const mouth = pick(["smile", "grin", "o", "flat", "tongue", "smirk", "teeth"]);
  if (mouth === "smile" || mouth === "tongue") s.push({ c: 0, w: 0, p: [cx - 7, my - 2, cx - 3, my + 2, cx + 3, my + 2, cx + 7, my - 2] });
  if (mouth === "tongue") s.push({ c: 1, w: 2, p: [cx + 1, my + 3, cx + 2, my + 5] });
  if (mouth === "grin") s.push({ c: 0, w: 0, p: [cx - 8, my - 2, cx + 8, my - 2, cx + 4, my + 4, cx - 4, my + 4, cx - 8, my - 2] });
  if (mouth === "o") s.push({ c: 0, w: 0, p: blob(cx, my, 2.6, 3.2, 0.08) });
  if (mouth === "flat") s.push({ c: 0, w: 0, p: [cx - 5, my, cx + 5, my + rnd(-1, 1)] });
  if (mouth === "smirk") s.push({ c: 0, w: 0, p: [cx - 5, my + 1, cx + 2, my + 1.5, cx + 7, my - 2] });
  if (mouth === "teeth") s.push({ c: 0, w: 0, p: [cx - 7, my - 1, cx - 4, my + 2, cx - 1, my - 1, cx + 2, my + 2, cx + 5, my - 1, cx + 7, my + 1] });
  if (Math.random() < 0.45) s.push({ c: 7, w: 2, p: [cx - 13, cy + 4, cx - 11, cy + 4.5] }, { c: 7, w: 2, p: [cx + 11, cy + 4, cx + 13, cy + 4.5] });
  for (const st of s) st.p = st.p.map((v) => Math.max(1, Math.min(62, v)));
  return packAvatar(s);
}

const PLAIN: AvStroke[] = unpackAvatar(packAvatar([
  { c: 0, w: 0, p: blob(32, 35, 19, 19, 0) },
  { c: 0, w: 1, p: [25, 30, 25.4, 30.4] }, { c: 0, w: 1, p: [39, 30, 39.4, 30.4] },
  { c: 0, w: 0, p: [25, 42, 29, 45, 35, 45, 39, 42] },
]));

// ----- names for players who don't type one -----

const NAMES = {
  en: [["Wobbly", "Shy", "Bold", "Tiny", "Lucky", "Sleepy", "Jolly", "Fuzzy", "Zippy", "Sunny", "Inky", "Messy"], ["Pencil", "Crayon", "Marker", "Brush", "Doodle", "Eraser", "Sketch", "Scribble", "Inkblot"]],
  de: [["Flinker", "Kleiner", "Bunter", "Wilder", "Schlauer", "Frecher", "Müder", "Froher", "Schiefer", "Stiller"], ["Stift", "Pinsel", "Klecks", "Radierer", "Strich", "Krakel", "Farbtopf", "Spitzer"]],
};

export function randomName(): string {
  const [a, b] = NAMES[lang()];
  for (let i = 0; i < 20; i++) {
    const n = `${pick(a)} ${pick(b)}`;
    if (n.length <= 16) return n;
  }
  return "Doodle";
}

// ----- drawing your own -----

export function AvatarEditor({ av, onDone, onClose }: { av: string; onDone: (av: string) => void; onClose: () => void }) {
  const [strokes, setStrokes] = useState<AvStroke[]>(() => unpackAvatar(av));
  const [colour, setColour] = useState(0);
  const [width, setWidth] = useState(1);
  const [full, setFull] = useState(false);
  const cur = useRef<AvStroke | null>(null);
  const [, redraw] = useState(0);

  const pos = (e: PointerEvent) => {
    const r = (e.currentTarget as Element).getBoundingClientRect();
    const round = (v: number) => Math.round(Math.max(0, Math.min(63, v)) * 2) / 2;
    return [round((e.clientX - r.left) / r.width * AV), round((e.clientY - r.top) / r.height * AV)];
  };
  const down = (e: PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    cur.current = { c: colour, w: width, p: pos(e) };
    redraw((n) => n + 1);
  };
  const move = (e: PointerEvent) => {
    const s = cur.current;
    if (!s || s.p.length >= 300) return;
    const [x, y] = pos(e), n = s.p.length;
    if (Math.hypot(x - s.p[n - 2], y - s.p[n - 1]) < 1.5) return;
    s.p.push(x, y);
    redraw((k) => k + 1);
  };
  const up = () => {
    const s = cur.current;
    cur.current = null;
    if (!s) return;
    const next = [...strokes, s];
    // The room takes a short text only: a doodle that doesn't fit any more is not added.
    const fits = next.length <= 40 && unpackAvatar(packAvatar(next)).length === next.length && packAvatar(next).length <= AV_MAX;
    setFull(!fits);
    if (fits) setStrokes(next);
    else redraw((k) => k + 1);
  };

  return (
    <Modal title={t("av.title")} onClose={onClose}>
      <div class="av-edit">
        <svg
          class="av-pad" viewBox={`0 0 ${AV} ${AV}`}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        >
          <Strokes strokes={cur.current ? [...strokes, cur.current] : strokes} />
        </svg>
        <div class="av-tools">
          <div class="row">
            {AV_COLOURS.map((c, i) => (
              <button key={c} class={`sw ${colour === i ? "on" : ""}`} style={{ background: c }} onClick={() => setColour(i)} aria-label={c} />
            ))}
          </div>
          <div class="row">
            {AV_WIDTHS.map((w, i) => (
              <button key={w} class={`tb ${width === i ? "on" : ""}`} onClick={() => setWidth(i)} aria-label={`${w}`}>
                <span class="dot" style={{ width: `${4 + w * 1.6}px`, height: `${4 + w * 1.6}px` }} />
              </button>
            ))}
            <span class="gap" />
            <button class="tb" onClick={() => { setStrokes(strokes.slice(0, -1)); setFull(false); }} disabled={!strokes.length} aria-label={t("tool.undo")}><Icon n="undo" /></button>
            <button class="tb" onClick={() => { setStrokes([]); setFull(false); sfx.page(); }} disabled={!strokes.length} aria-label={t("tool.clear")}><Icon n="trash" /></button>
            <button class="tb" onClick={() => { setStrokes(unpackAvatar(randomAvatar())); setFull(false); sfx.click(); }} aria-label={t("av.random")}><Icon n="dice" /></button>
          </div>
          <p class="hint">{full ? t("av.full") : t("av.hint")}</p>
        </div>
      </div>
      <div class="pop-foot">
        <button class="btn primary" onClick={() => onDone(packAvatar(strokes))}>{t("done")}</button>
      </div>
    </Modal>
  );
}
