// Keeping clear of a phone's notch, rounded corners and home bar. Inside Toki the game can fill
// the whole screen of a phone, also behind those; on a computer there is nothing to keep clear
// of, and the game goes from edge to edge as before.
//
// The phone tells the page how much to keep clear (safe-area-inset). That only matters where the
// game really reaches the screen's edge: lying on its side from edge to edge, or upright down to
// the bottom. Some iPhones don't pass the numbers on to a game shown inside another page; for a
// phone with a notch that fills the screen the usual sizes are taken then.

function reported(): { l: number; r: number; b: number } {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;padding:0 env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const out = { l: parseFloat(cs.paddingLeft) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0 };
  probe.remove();
  return out;
}

export interface Insets { l: number; r: number; b: number }

/** How much to keep clear on the left, right and bottom, for a window of w x h on this screen. */
export function insetsFor(w: number, h: number, screenW: number, screenH: number, env: Insets, iphone: boolean): Insets {
  const long = Math.max(screenW, screenH), short = Math.min(screenW, screenH);
  // iPhones with a notch are the long, narrow ones.
  const notched = iphone && long / short > 2.05;
  if (w > h) {
    // On its side: only when the game spans the whole width of the screen.
    if (w < long - 2) return { l: 0, r: 0, b: 0 };
    const side = Math.max(env.l, env.r) || (notched ? 50 : 0);
    const reachesBottom = h >= short - 24;
    return { l: side, r: side, b: reachesBottom ? env.b || (notched ? 21 : 0) : 0 };
  }
  // Upright: only the home bar, and only when the game is tall enough to reach it (not in Toki's
  // small frame in the middle of the page).
  if (h <= w) return { l: 0, r: 0, b: 0 };
  return { l: 0, r: 0, b: env.b || (notched && h >= long - 125 ? 30 : 0) };
}

export function watchSafeArea() {
  const iphone = /iPhone|iPod/.test(navigator.userAgent);
  const apply = () => {
    const i = insetsFor(window.innerWidth, window.innerHeight, screen.width, screen.height, reported(), iphone);
    const root = document.documentElement.style;
    root.setProperty("--sl", `${i.l}px`);
    root.setProperty("--sr", `${i.r}px`);
    root.setProperty("--sb", `${i.b}px`);
  };
  apply();
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", () => setTimeout(apply, 300));
}
