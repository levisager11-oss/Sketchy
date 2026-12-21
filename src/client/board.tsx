// The sheet on screen, and drawing on it: pointer strokes become steps that are painted here at
// once and sent to the room in small batches.
import { useEffect, useRef, useState } from "preact/hooks";
import { H, INK, INK_BUDGET, Op, PALETTE, PAPER, SIZES, Twist, W, inkUsed, opLength } from "../shared/draw";
import type { ClientMsg } from "../shared/room";
import { t } from "./i18n";
import type { Painter } from "./paint";
import { Icon } from "./parts";
import { sfx } from "./sound";
import { app, now, send, sheet, touch } from "./state";
import { save, saved } from "./store";

/**
 * Where a drawing goes: the room's sheet (steps are sent to the room), or a sheet of the player's
 * own (a draw challenge). time: milliseconds since the drawing began.
 */
export interface Pad { sheet: Painter; send(m: ClientMsg): void; time(): number }
const roomPad: Pad = { sheet, send: (m) => { send(m); }, time: () => Math.max(0, Math.round(now() - (app.view?.start ?? now()))) };
/** The pad of the board on screen (there is only ever one). */
let pad: Pad = roomPad;

export type Tool = "pen" | "eraser" | "fill" | "line" | "rect" | "ellipse" | "pipette";
export const brush = { tool: "pen" as Tool, colour: saved.colour, size: saved.size };
/** Steps taken back on this turn, to bring back with "redo". */
let undone: Op[] = [];
/** On a one-line turn: the line has been drawn. */
let lineDone = false;
/** A line or shape is being drawn right now (then nothing is taken back or wiped under the pen). */
let busy = false;
/** Every freehand line gets a number of its own. */
let nextLine = 1;

/** A new turn: a fresh sheet for the drawer. */
export function resetBrush() {
  undone = [];
  lineDone = false;
  if (brush.tool === "pipette") brush.tool = "pen";
}

const turnTime = () => pad.time();

function commit(op: Op) {
  pad.sheet.add(op);
  pad.send({ t: "op", o: op });
  undone = [];
  touch();
}

export function undo() {
  if (busy) return;
  const op = pad.sheet.undo();
  if (!op) return;
  undone.push(op);
  pad.send({ t: "undo" });
  touch();
}

export function redo() {
  if (busy) return;
  const op = undone.pop();
  if (!op) return;
  // A long line goes back in pieces, as it was drawn.
  const id = nextLine++;
  const head: Op = { ...op, p: op.k === "s" ? op.p.slice(0, 400) : op.p.slice(), t: turnTime() };
  if (op.k === "s") head.i = id;
  pad.sheet.add({ ...head, p: head.p.slice() });
  pad.send({ t: "op", o: head });
  for (let i = 400; op.k === "s" && i < op.p.length; i += 400) {
    const part = op.p.slice(i, i + 400);
    pad.sheet.extend(part);
    pad.send({ t: "pt", p: part, i: id });
  }
  touch();
}

export function clearSheet() {
  const ops = pad.sheet.ops;
  if (busy || !ops.length || ops[ops.length - 1].k === "x") return;
  commit({ k: "x", c: "", w: 0, p: [], t: turnTime() });
  sfx.page();
}

export const canUndo = () => pad.sheet.ops.length > 0;
export const canRedo = () => undone.length > 0;

/** Freehand lines on the sheet since it was last wiped (what a "three lines" rule counts). */
export function linesDrawn(ops: Op[]): number {
  let n = 0;
  for (const op of ops) n = op.k === "x" ? 0 : n + (op.k === "f" ? 0 : 1);
  return n;
}

/**
 * What the drawer may do. A draw challenge sets its own: lines = at most this many lines,
 * hidden = the ink can't be seen until the end.
 */
export interface Rules { tools: Tool[]; colours: string[] | null; undo: boolean; clear: boolean; lines?: number; hidden?: boolean; mirror?: boolean }

/** The tools a twist leaves the drawer. */
export function allowed(twist: Twist | null): Rules {
  const all: Tool[] = ["pen", "eraser", "fill", "line", "rect", "ellipse"];
  switch (twist?.id) {
    case "line": return { tools: ["pen"], colours: null, undo: false, clear: false };
    case "ink": return { tools: ["pen", "eraser", "line", "rect", "ellipse"], colours: null, undo: true, clear: false };
    case "fade": return { tools: ["pen", "line", "rect", "ellipse"], colours: null, undo: false, clear: false };
    case "duo": return { tools: all, colours: [INK, twist.c ?? INK], undo: true, clear: true };
    default: return { tools: all, colours: null, undo: true, clear: true };
  }
}

/**
 * The sheet. draw: this player may draw on it now. A draw challenge brings its own pad and rules
 * (and hears about each finished line with onLine).
 */
export function Board({ draw, twist, own, rules: given, onLine }: { draw: boolean; twist: Twist | null; own?: Pad; rules?: Rules; onLine?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  pad = own ?? roomPad;
  const sheet = pad.sheet;

  useEffect(() => {
    host.current!.insertBefore(sheet.canvas, host.current!.firstChild);
    return () => sheet.canvas.remove();
  }, [sheet]);

  useEffect(() => {
    const el = over.current!;
    const ctx = el.getContext("2d")!;
    const clear = () => ctx.clearRect(0, 0, W, H);
    clear();
    if (!draw) return;
    const rules = given ?? allowed(twist);
    if (!rules.tools.includes(brush.tool)) brush.tool = rules.tools[0];
    if (rules.colours && !rules.colours.includes(brush.colour)) brush.colour = rules.colours[0];
    touch();

    // The line being drawn, a shape being pulled open.
    let line: { x: number; y: number; lx: number; ly: number; batch: number[]; ink: number } | null = null;
    let shape: { k: "l" | "r" | "e"; x: number; y: number } | null = null;
    let timer = 0;
    /** The finger (or mouse) that draws; a second one on the sheet is ignored. */
    let pointer = -1;
    /** The number of the line being drawn: its points carry it, so the room knows where they belong. */
    let lineId = 0;

    const pos = (e: PointerEvent): [number, number] => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
      // On a mirror turn everything lands on the other side.
      return [twist?.id === "mirror" || rules.mirror ? W - x : x, y];
    };
    const flush = () => {
      timer = 0;
      if (!line || !line.batch.length) return;
      send({ t: "pt", p: line.batch, i: lineId });
      line.batch = [];
    };
    const point = (x: number, y: number) => {
      if (!line) return;
      const rx = Math.round(x), ry = Math.round(y), d = Math.hypot(rx - line.lx, ry - line.ly);
      if (d < 1.5) return;
      if (twist?.id === "ink") {
        if (line.ink + d > INK_BUDGET) { end(); return; }
        line.ink += d;
      }
      line.lx = rx; line.ly = ry;
      sheet.extend([rx, ry]);
      line.batch.push(rx, ry);
      if (line.batch.length >= 160) flush();
      else if (!timer) timer = window.setTimeout(flush, 60);
    };
    const end = () => {
      if (!line) return;
      clearTimeout(timer);
      flush();
      line = null;
      busy = false;
      pointer = -1;
      if (twist?.id === "line") lineDone = true;
      touch();
      onLine?.();
    };
    const ring = (x: number, y: number) => {
      clear();
      if (brush.tool !== "pen" && brush.tool !== "eraser") return;
      ctx.beginPath();
      ctx.arc(x, y, brush.size / 2, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(34,34,42,.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    };

    const down = (e: PointerEvent) => {
      if (e.button > 0 || line || shape) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      pointer = e.pointerId;
      const [x, y] = pos(e), tool = brush.tool, time = turnTime();
      if (tool === "pipette") {
        const c = sheet.colourAt(Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y)));
        if (!rules.colours || rules.colours.includes(c)) pickColour(c);
        brush.tool = "pen";
        touch();
        return;
      }
      if (tool === "fill") {
        if (x < 0 || y < 0 || x >= W || y >= H) return;
        commit({ k: "f", c: brush.colour, w: 0, p: [Math.floor(x), Math.floor(y)], t: time });
        sfx.splash();
        return;
      }
      if (rules.lines !== undefined && linesDrawn(sheet.ops) >= rules.lines) { sfx.wrong(); touch(); return; }
      if (tool === "line" || tool === "rect" || tool === "ellipse") {
        shape = { k: tool === "line" ? "l" : tool === "rect" ? "r" : "e", x: Math.round(x), y: Math.round(y) };
        busy = true;
        return;
      }
      if (twist?.id === "line" && (lineDone || sheet.ops.length)) return;
      const used = twist?.id === "ink" ? inkUsed(sheet.ops) : 0;
      if (used >= INK_BUDGET) return;
      const rx = Math.round(x), ry = Math.round(y);
      lineId = nextLine++;
      commit({ k: "s", c: tool === "eraser" ? PAPER : brush.colour, w: brush.size, p: [rx, ry], t: time, i: lineId });
      line = { x, y, lx: rx, ly: ry, batch: [], ink: used };
      busy = true;
    };
    const move = (e: PointerEvent) => {
      if ((line || shape) && e.pointerId !== pointer) return;
      const [x, y] = pos(e);
      if (line) {
        const list = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
        for (const ev of list.length ? list : [e]) {
          const [tx, ty] = pos(ev);
          // The pen follows the finger a little softly, which takes the shake out of a line.
          line.x += (tx - line.x) * 0.55;
          line.y += (ty - line.y) * 0.55;
          point(line.x, line.y);
          if (!line) break;
        }
        return;
      }
      if (shape) {
        clear();
        ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.strokeStyle = brush.colour; ctx.lineWidth = brush.size;
        ctx.beginPath();
        const X = Math.round(x), Y = Math.round(y);
        if (shape.k === "l") { ctx.moveTo(shape.x, shape.y); ctx.lineTo(X, Y); }
        else if (shape.k === "r") ctx.rect(Math.min(shape.x, X), Math.min(shape.y, Y), Math.abs(X - shape.x), Math.abs(Y - shape.y));
        else ctx.ellipse((shape.x + X) / 2, (shape.y + Y) / 2, Math.abs(X - shape.x) / 2, Math.abs(Y - shape.y) / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
        return;
      }
      if (e.pointerType === "mouse") ring(x, y);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      const [x, y] = pos(e);
      if (line) {
        // The very end of the line is where the finger really was.
        point(x, y);
        end();
      }
      if (shape) {
        const s = shape;
        shape = null;
        busy = false;
        pointer = -1;
        clear();
        const op: Op = { k: s.k, c: brush.colour, w: brush.size, p: [s.x, s.y, Math.round(x), Math.round(y)], t: turnTime() };
        if (Math.hypot(op.p[2] - s.x, op.p[3] - s.y) < 3) return;
        if (twist?.id === "ink" && inkUsed(sheet.ops) + opLength(op) > INK_BUDGET) return;
        commit(op);
        onLine?.();
      }
    };
    const out = () => { if (!line && !shape) clear(); };
    const cancel = (e: PointerEvent) => { if (e.pointerId !== pointer) return; end(); shape = null; busy = false; pointer = -1; clear(); };

    // Ctrl+Z and Ctrl+Y (or Shift+Ctrl+Z), as everywhere.
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement | null)?.tagName === "INPUT") return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey && rules.undo) { e.preventDefault(); undo(); }
      else if ((k === "y" || (k === "z" && e.shiftKey)) && rules.undo) { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", key);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("pointerleave", out);
    return () => {
      end();
      shape = null;
      busy = false;
      clear();
      window.removeEventListener("keydown", key);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("pointerleave", out);
    };
  }, [draw, twist?.id, twist?.c, sheet, given]);

  return (
    <div class={`paper ${draw ? "mine" : ""} ${given?.hidden ? "blind" : ""}`} ref={host}>
      <canvas class="over" ref={over} width={W} height={H} />
    </div>
  );
}

function pickColour(c: string) {
  brush.colour = c;
  if (brush.tool === "eraser" || brush.tool === "pipette") brush.tool = "pen";
  save({ colour: c });
  touch();
}

// ----- the colour wheel -----

function hsv(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, "0");
  };
  return `#${f(5)}${f(3)}${f(1)}`;
}

function Wheel({ onPick }: { onPick: (c: string) => void }) {
  const [hue, setHue] = useState(200);
  const [sv, setSv] = useState<[number, number]>([0.75, 0.9]);
  const set = (h: number, s: number, v: number) => { setHue(h); setSv([s, v]); onPick(hsv(h, s, v)); };
  const drag = (e: PointerEvent) => {
    if (e.type === "pointermove" && !e.buttons && e.pointerType === "mouse") return;
    const r = (e.currentTarget as Element).getBoundingClientRect();
    if (e.type === "pointerdown") (e.currentTarget as Element).setPointerCapture(e.pointerId);
    set(hue, Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)));
  };
  return (
    <div class="wheel">
      <div
        class="wheel-sv" style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${hsv(hue, 1, 1)})` }}
        onPointerDown={drag} onPointerMove={drag}
      >
        <i style={{ left: `${sv[0] * 100}%`, top: `${(1 - sv[1]) * 100}%`, background: hsv(hue, sv[0], sv[1]) }} />
      </div>
      <input
        class="wheel-hue" type="range" min="0" max="359" value={hue} aria-label={t("tool.colour")}
        onInput={(e) => set(Number((e.target as HTMLInputElement).value), sv[0], sv[1])}
      />
    </div>
  );
}

// ----- the toolbar -----

const TOOL_ICON: Record<Tool, string> = { pen: "pen", eraser: "eraser", fill: "bucket", line: "line", rect: "rect", ellipse: "circle", pipette: "pipette" };

/** compact: on phones, colours, sizes and shapes open as small sheets instead of lying in a row. */
export function Toolbar({ twist, compact, rules: given }: { twist: Twist | null; compact: boolean; rules?: Rules }) {
  const [open, setOpen] = useState<"" | "colour" | "size" | "shape" | "wheel">("");
  const rules = given ?? allowed(twist);
  const colours = rules.colours ?? PALETTE;
  const tool = (id: Tool) => { brush.tool = id; setOpen(""); sfx.click(); touch(); };
  const size = (s: number) => { brush.size = s; save({ size: s }); setOpen(""); touch(); };
  const colour = (c: string, keep = false) => { pickColour(c); if (!keep) setOpen(""); };
  const has = (id: Tool) => rules.tools.includes(id);
  const shapes = (["line", "rect", "ellipse"] as Tool[]).filter(has);
  const shapeOn = shapes.includes(brush.tool);
  const toggle = (what: typeof open) => setOpen(open === what ? "" : what);

  const swatches = (
    <div class="swatches">
      {colours.map((c) => (
        <button key={c} class={`sw ${brush.colour === c && brush.tool !== "eraser" ? "on" : ""}`} style={{ background: c }} onClick={() => colour(c)} aria-label={c} />
      ))}
      {!rules.colours && (
        <>
          <button class={`sw rainbow ${open === "wheel" ? "on" : ""}`} onClick={() => setOpen(open === "wheel" ? (compact ? "colour" : "") : "wheel")} aria-label={t("tool.colour")} />
          <button class={`tb small ${brush.tool === "pipette" ? "on" : ""}`} onClick={() => tool("pipette")} aria-label={t("tool.pipette")} title={t("tool.pipette")}><Icon n="pipette" size={18} /></button>
        </>
      )}
    </div>
  );
  const sizes = SIZES.map((s) => (
    <button key={s} class={`tb ${brush.size === s ? "on" : ""}`} onClick={() => size(s)} aria-label={`${t("tool.size")} ${s}`}>
      <span class="dot" style={{ width: `${Math.min(22, 3 + s * 0.6)}px`, height: `${Math.min(22, 3 + s * 0.6)}px` }} />
    </button>
  ));
  const toolBtn = (id: Tool) => has(id) && (
    <button key={id} class={`tb ${brush.tool === id ? "on" : ""}`} onClick={() => tool(id)} aria-label={t(`tool.${id}`)} title={t(`tool.${id}`)}>
      <Icon n={TOOL_ICON[id]} />
    </button>
  );
  const ink = twist?.id === "ink" ? Math.max(0, 1 - inkUsed(pad.sheet.ops) / INK_BUDGET) : -1;
  const full = rules.lines !== undefined && linesDrawn(pad.sheet.ops) >= rules.lines;

  return (
    <div class={`toolbar ${compact ? "compact" : ""}`}>
      {ink >= 0 && <div class="ink" title={t("twist.ink")}><i style={{ width: `${ink * 100}%` }} /></div>}
      {twist?.id === "line" && lineDone && !given && <div class="tool-note">{t("twist.lineDone")}</div>}
      {full && <div class="tool-note">{t(rules.lines === 1 ? "ch.lineUsed" : "ch.linesUsed", { n: rules.lines ?? 0 })}</div>}
      {compact ? (
        <>
          <button class={`tb ${open === "colour" || open === "wheel" ? "on" : ""}`} onClick={() => toggle("colour")} aria-label={t("tool.colour")}>
            <span class="cur" style={{ background: brush.colour }} />
          </button>
          <button class={`tb ${open === "size" ? "on" : ""}`} onClick={() => toggle("size")} aria-label={t("tool.size")}>
            <span class="dot" style={{ width: `${Math.min(22, 3 + brush.size * 0.6)}px`, height: `${Math.min(22, 3 + brush.size * 0.6)}px` }} />
          </button>
        </>
      ) : (
        <>
          {swatches}
          <span class="sep" />
          {sizes}
          <span class="sep" />
        </>
      )}
      {toolBtn("pen")}{toolBtn("eraser")}{toolBtn("fill")}
      {compact && shapes.length > 0 ? (
        <button class={`tb ${shapeOn || open === "shape" ? "on" : ""}`} onClick={() => toggle("shape")} aria-label={t("tool.shapes")}>
          <Icon n={shapeOn ? TOOL_ICON[brush.tool] : "rect"} />
        </button>
      ) : shapes.map(toolBtn)}
      <span class="sep grow" />
      {rules.undo && <button class="tb" onClick={undo} disabled={!canUndo()} aria-label={t("tool.undo")} title={t("tool.undo")}><Icon n="undo" /></button>}
      {rules.undo && <button class="tb" onClick={redo} disabled={!canRedo()} aria-label={t("tool.redo")} title={t("tool.redo")}><Icon n="redo" /></button>}
      {rules.clear && <button class="tb" onClick={clearSheet} disabled={!canUndo()} aria-label={t("tool.clear")} title={t("tool.clear")}><Icon n="trash" /></button>}

      {compact && open === "colour" && <div class="tool-pop">{swatches}</div>}
      {compact && open === "size" && <div class="tool-pop row">{sizes}</div>}
      {compact && open === "shape" && <div class="tool-pop row">{shapes.map(toolBtn)}</div>}
      {open === "wheel" && (
        <div class="tool-pop">
          <Wheel onPick={(c) => colour(c, true)} />
          <button class="btn small" onClick={() => setOpen("")}>{t("done")}</button>
        </div>
      )}
    </div>
  );
}
