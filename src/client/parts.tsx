// Small pieces every screen uses: icons, pop-up sheets, the layout the screen has room for.
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

// Icons, drawn like the rest: a felt-tip line, a little off.
const ICONS: Record<string, string> = {
  pen: "M4 20l1.2-4.6L16.4 4.2a1.8 1.8 0 012.6 0l.9.9a1.8 1.8 0 010 2.6L8.7 18.9 4 20zM14.6 6.2l3.3 3.3",
  eraser: "M8.6 19.6l-4.3-4.3a1.6 1.6 0 010-2.3l8.5-8.6a1.6 1.6 0 012.3 0l4.6 4.6a1.6 1.6 0 010 2.3l-8.3 8.3H8.6zM9.2 8.8l6 6M11.4 19.6h8.3",
  bucket: "M5.2 11.3l6.6-6.7 7.1 7.2-5.9 5.9a2 2 0 01-2.8 0l-5-5a1 1 0 010-1.4zM9.8 6.6L8 4.6M5.4 11.6h13.2M20.6 15.2s-1.6 2-1.6 3.2a1.6 1.6 0 003.2 0c0-1.2-1.6-3.2-1.6-3.2z",
  line: "M4.5 19.5L19.5 4.5",
  rect: "M4.6 6.2c4.8-.5 9.9-.4 14.9 0 .3 4 .3 7.8 0 11.6-5 .4-10 .4-14.9 0-.4-3.9-.4-7.7 0-11.6z",
  circle: "M12 4.4c4.4 0 7.7 3.3 7.7 7.5 0 4.3-3.4 7.7-7.8 7.7-4.3 0-7.6-3.3-7.6-7.6 0-4.2 3.3-7.6 7.7-7.6z",
  undo: "M8.5 5.5L4.2 9.8l4.3 4.3M4.6 9.8h9.2a5.2 5.2 0 010 10.4H9.6",
  redo: "M15.5 5.5l4.3 4.3-4.3 4.3M19.4 9.8h-9.2a5.2 5.2 0 000 10.4h4.2",
  trash: "M4.8 7.2h14.4M9.4 7V4.8h5.2V7M6.6 7.4l.9 12.2h9l.9-12.2M10.2 10.6v5.8M13.8 10.6v5.8",
  pipette: "M13.2 6.8l4 4M15 5l1.6-1.4a2.2 2.2 0 013.4 2.8L18.6 8l-7.8 8.2-3.6 1 .8-3.8L15 5zM5.6 20.4l1.6-3.2",
  up: "M7.4 10.6v9M7.4 11.2l3.4-6.6c1.6-.2 2.6 1 2.3 2.6l-.5 2.9h4.8c1.3 0 2.2 1.1 1.9 2.4l-1.3 5.5c-.2.9-1 1.6-2 1.6H7.4M4.2 10.6h3.2v9H4.2z",
  down: "M7.4 13.4v-9M7.4 12.8l3.4 6.6c1.6.2 2.6-1 2.3-2.6l-.5-2.9h4.8c1.3 0 2.2-1.1 1.9-2.4l-1.3-5.5c-.2-.9-1-1.6-2-1.6H7.4M4.2 13.4h3.2v-9H4.2z",
  sound: "M4.4 9.6h3.2l4.6-4v12.8l-4.6-4H4.4V9.6zM15.4 9.2a4 4 0 010 5.6M17.8 6.8a7.4 7.4 0 010 10.4",
  mute: "M4.4 9.6h3.2l4.6-4v12.8l-4.6-4H4.4V9.6zM15.6 9.6l4.6 4.8M20.2 9.6l-4.6 4.8",
  music: "M9.2 17.6V6.2l9.6-2v11.2M9.2 17.6a2.4 2.4 0 11-4.8 0 2.4 2.4 0 014.8 0zM18.8 15.4a2.4 2.4 0 11-4.8 0 2.4 2.4 0 014.8 0z",
  copy: "M9 8.6h9.4a1 1 0 011 1v9.8a1 1 0 01-1 1H9a1 1 0 01-1-1V9.6a1 1 0 011-1zM5.6 15.4h-.9a1 1 0 01-1-1V4.6a1 1 0 011-1h9.6a1 1 0 011 1v.9",
  crown: "M4.2 17.8L3 8.2l5 3.8L12 5l4 7 5-3.8-1.2 9.6H4.2zM4.6 20.6h14.8",
  star: "M12 3.6l2.5 5.4 5.9.7-4.4 4 1.2 5.8L12 16.6l-5.2 2.9L8 13.7l-4.4-4 5.9-.7L12 3.6z",
  heart: "M12 20.2S4 15.4 4 9.6a4.2 4.2 0 018-1.9 4.2 4.2 0 018 1.9c0 5.8-8 10.6-8 10.6z",
  keys: "M3.6 6.6h16.8a1 1 0 011 1v8.8a1 1 0 01-1 1H3.6a1 1 0 01-1-1V7.6a1 1 0 011-1zM6.4 10h.2M10 10h.2M13.8 10h.2M17.4 10h.2M7.4 14h9.2",
  send: "M4 11.8l16-7.2-5.4 16-3.2-6.4L4 11.8zM11.4 14.2l4-4.4",
  close: "M5.4 5.4l13.2 13.2M18.6 5.4L5.4 18.6",
  dots: "M5.4 12h.2M12 12h.2M18.6 12h.2",
  flag: "M5.4 21V4.2M5.4 5c4-2.4 6.6 2 12.8-.4v8.6c-6.2 2.4-8.8-2-12.8.4",
  boot: "M8.4 4.4v9.4l-3.6 2.8v2.8h14.4v-1.8c0-1.6-1-3-2.6-3.4l-3-.8V4.4H8.4zM4.8 16.6h14",
  back: "M10.4 5.4L3.8 12l6.6 6.6M4.4 12h15.8",
  play: "M7.4 4.8l11.4 7.2-11.4 7.2V4.8z",
  dice: "M5.8 4.4h12.4a1.4 1.4 0 011.4 1.4v12.4a1.4 1.4 0 01-1.4 1.4H5.8a1.4 1.4 0 01-1.4-1.4V5.8a1.4 1.4 0 011.4-1.4zM8.6 8.6h.2M15.4 8.6h.2M12 12h.2M8.6 15.4h.2M15.4 15.4h.2",
  check: "M4.6 12.8l4.8 4.8L19.6 6.6",
  users: "M9 11a3.4 3.4 0 100-6.8A3.4 3.4 0 009 11zM2.8 19.8c0-3.4 2.8-5.6 6.2-5.6s6.2 2.2 6.2 5.6M16 4.6a3.2 3.2 0 010 6.2M18 14.6c2 .6 3.4 2.4 3.4 5",
  clock: "M12 20.4a8.4 8.4 0 100-16.8 8.4 8.4 0 000 16.8zM12 7.4v4.8l3.2 2",
  save: "M12 4v11M7.6 10.8L12 15.2l4.4-4.4M4.6 19.6h14.8",
  replay: "M4.6 12a7.4 7.4 0 107.4-7.4c-2.3 0-4.3 1-5.7 2.5M4.4 4.4v3.8h3.8",
  globe: "M12 20.4a8.4 8.4 0 100-16.8 8.4 8.4 0 000 16.8zM3.8 12h16.4M12 3.8c-2.6 2.4-3.6 5-3.6 8.2 0 3.2 1 5.8 3.6 8.2M12 3.8c2.6 2.4 3.6 5 3.6 8.2 0 3.2-1 5.8-3.6 8.2",
  plus: "M12 4.6v14.8M4.6 12h14.8",
  help: "M12 20.4a8.4 8.4 0 100-16.8 8.4 8.4 0 000 16.8zM9.4 9.6c.2-1.4 1.2-2.2 2.6-2.2 1.6 0 2.8 1 2.8 2.4 0 2-2.6 2-2.6 4M12.2 16.8v.2",
  chat: "M4.4 5h15.2a1 1 0 011 1v9.6a1 1 0 01-1 1h-8l-4.4 3.6V16.6h-2.8a1 1 0 01-1-1V6a1 1 0 011-1z",
  expand: "M4.4 9.4v-5h5M19.6 9.4v-5h-5M4.4 14.6v5h5M19.6 14.6v5h-5",
  palette: "M12 3.8c-4.8 0-8.4 3.4-8.4 7.8 0 4.6 3.8 8.6 8.8 8.6 1.4 0 2-.8 2-1.6 0-1.4-1.2-1.6-1.2-2.8 0-1 .8-1.6 1.8-1.6h2c2 0 3.4-1.4 3.4-3.6 0-3.8-3.8-6.8-8.4-6.8zM7.8 11.2h.2M10.6 7.8h.2M14.6 8h.2",
  bolt: "M13.4 3.6L5.6 13.4h5.6l-1 7 8-10h-5.8l1-6.8z",
  eye: "M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6zM12 14.6a2.6 2.6 0 100-5.2 2.6 2.6 0 000 5.2z",
  lock: "M6.4 10.6h11.2a1 1 0 011 1v7.4a1 1 0 01-1 1H6.4a1 1 0 01-1-1v-7.4a1 1 0 011-1zM8.4 10.4V7.8a3.6 3.6 0 017.2 0v2.6",
  space: "M4.6 10v4.4h14.8V10",
  bksp: "M9 5.6h10.4a1 1 0 011 1v10.8a1 1 0 01-1 1H9l-5.6-6.4L9 5.6zM11.6 9.6l4.8 4.8M16.4 9.6l-4.8 4.8",
};

export function Icon({ n, size = 22 }: { n: string; size?: number }) {
  return (
    <svg class="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={ICONS[n] ?? ""} />
    </svg>
  );
}

/**
 * A sheet of paper over the screen. Closes on the cross, on Escape and on a tap beside it. The tap
 * closes it with its own click: closed on the press, the click that follows landed on whatever lay
 * under the sheet (a tap beside the menu also pressed "Join" on the start screen).
 */
export function Modal({ title, onClose, children, wide }: { title?: string; onClose?: () => void; children: ComponentChildren; wide?: boolean }) {
  const beside = useRef(false);
  useEffect(() => {
    if (!onClose) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div
      class="veil"
      // Only a tap that also began beside the sheet: a line drawn on the sheet may end beside it.
      onPointerDown={(e) => { beside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (beside.current && e.target === e.currentTarget) onClose?.(); beside.current = false; }}
    >
      <div class={`sheet-pop ${wide ? "wide" : ""}`} role="dialog" aria-label={title}>
        {(title || onClose) && (
          <div class="pop-head">
            <h2>{title}</h2>
            {onClose && <button class="ib" onClick={onClose} aria-label="Close"><Icon n="close" /></button>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export type Mode = "wide" | "tall" | "squat";
export interface Layout { mode: Mode; w: number; h: number; /** Toki's small frame on a phone: hardly room to play */ tiny: boolean }

function measure(): Layout {
  const w = window.innerWidth, h = window.innerHeight;
  const mode: Mode = h < 440 ? "squat" : w >= 780 ? "wide" : "tall";
  return { mode, w, h, tiny: h < 340 && w < 560 };
}

/** Which layout fits the window (it changes when a phone turns or the game goes full screen). */
export function useLayout(): Layout {
  const [l, set] = useState(measure);
  useEffect(() => {
    const f = () => set(measure());
    window.addEventListener("resize", f);
    f();
    return () => window.removeEventListener("resize", f);
  }, []);
  useEffect(() => { document.documentElement.dataset.mode = l.mode; }, [l.mode]);
  return l;
}

export const isTouch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Runs every so often while a component is shown (clocks, countdowns). */
export function useTick(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
