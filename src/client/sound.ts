// The sounds: small effects made in the browser, and background music (recorded loops).
import { saved } from "./store";

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (!saved.sfx) return null;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
  } catch { /* no sound on this device */ }
  return ctx;
}

function tone(freq: number, at: number, len: number, type: OscillatorType = "triangle", vol = 0.08, to = 0) {
  const c = audio();
  if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  const t = c.currentTime + at;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

/** A short burst of filtered noise: a pencil on paper, a page, a tap. */
function noise(at: number, len: number, freq: number, vol: number, q = 1) {
  const c = audio();
  if (!c) return;
  const n = Math.floor(c.sampleRate * len);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n);
  const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
  src.buffer = buf;
  f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
  g.gain.value = vol;
  src.connect(f).connect(g).connect(c.destination);
  src.start(c.currentTime + at);
}

export const sfx = {
  click() { noise(0, 0.04, 2400, 0.12, 2); },
  /** Someone came in / went. */
  pop() { tone(520, 0, 0.09, "sine", 0.07, 780); },
  bye() { tone(480, 0, 0.12, "sine", 0.05, 300); },
  /** A new turn: a pencil flourish. */
  turn() { noise(0, 0.16, 3200, 0.1, 1.5); noise(0.14, 0.22, 2600, 0.1, 1.5); tone(660, 0.3, 0.12, "triangle", 0.05); },
  /** It is your turn to draw. */
  yours() { [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.16, "triangle", 0.08)); },
  /** You got the word. */
  correct() { [659, 784, 988, 1319].forEach((f, i) => tone(f, i * 0.07, 0.2, "triangle", 0.09)); },
  /** Someone else got it. */
  ding() { tone(988, 0, 0.18, "sine", 0.05); },
  close() { tone(440, 0, 0.1, "triangle", 0.06); tone(494, 0.09, 0.14, "triangle", 0.06); },
  wrong() { tone(196, 0, 0.22, "sawtooth", 0.05, 130); },
  tick() { noise(0, 0.03, 1800, 0.14, 4); },
  hint() { tone(880, 0, 0.07, "sine", 0.04); },
  /** The turn is over: a little tune when it went well, a sigh when not. */
  reveal(good: boolean) {
    if (good) [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, 0.24, "triangle", 0.07));
    else { tone(392, 0, 0.25, "triangle", 0.06, 330); tone(294, 0.22, 0.4, "triangle", 0.06, 247); }
  },
  win() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.12, 0.3, "triangle", 0.08)); },
  like() { tone(700, 0, 0.08, "sine", 0.05, 1000); },
  /** The paper is wiped / a page turns. */
  page() { noise(0, 0.25, 1400, 0.12, 0.8); },
  splash() { noise(0, 0.18, 700, 0.14, 0.7); tone(300, 0, 0.15, "sine", 0.04, 180); },
  offer() { [784, 988, 784, 988].forEach((f, i) => tone(f, i * 0.13, 0.16, "sine", 0.07)); },
};

// Music: a few calm loops, one after the other.
const TRACKS = ["music/doodle-time.mp3", "music/paper-planes.mp3"];
let player: HTMLAudioElement | null = null;
let track = Math.floor(Math.random() * TRACKS.length);

export function music(on: boolean) {
  if (!on) { player?.pause(); return; }
  if (!player) {
    player = new Audio();
    player.volume = 0.22;
    player.addEventListener("ended", () => {
      track = (track + 1) % TRACKS.length;
      player!.src = `./${TRACKS[track]}`;
      void player!.play().catch(() => { /* not allowed yet */ });
    });
    player.src = `./${TRACKS[track]}`;
  }
  void player.play().catch(() => { /* waits for the first tap */ });
}

// Browsers only let sound start after a tap; and nobody wants music from a hidden tab.
window.addEventListener("pointerdown", () => { audio(); if (saved.music && (!player || player.paused) && !document.hidden) music(true); }, { capture: true });
document.addEventListener("visibilitychange", () => { if (document.hidden) player?.pause(); else if (saved.music && player) music(true); });
