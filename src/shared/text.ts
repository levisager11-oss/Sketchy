// Comparing guesses with the word, tidying what players type, and the bad-word filter.

/** A word as it is compared: no capitals, spaces or hyphens, ä = ae, accents dropped. */
export function fold(s: string): string {
  return s.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** The same, but ä = a: for players without umlauts on their keyboard. */
function plain(s: string): string {
  return s.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
}

export function same(guess: string, word: string): boolean {
  const a = fold(guess);
  return a.length > 0 && (a === fold(word) || plain(guess) === plain(word));
}

/** Edit distance, given up as soon as it passes max. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

/** Nearly right: one letter off (two for long words). */
export function close(guess: string, word: string): boolean {
  const a = fold(guess), b = fold(word);
  if (b.length < 4 || a === b) return false;
  const max = b.length >= 10 ? 2 : 1;
  return distance(a, b, max) <= max;
}

/** What a player typed, made safe to show: one line, no markup, not too long. */
export function tidy(s: unknown, max: number): string {
  if (typeof s !== "string") return "";
  return s.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

// The filter. "Whole" words only count when they stand alone; "inside" ones also count as part
// of a longer word. Letters swapped for digits and stretched letters are seen through.
const WHOLE = new Set((
  "ass arse dick cock cum tits tit boobs sex sexy anal piss pissed prick homo kys hoe hoes nude nudes horny rape raped rapes raping rapist nazi nazis twat " +
  "arsch hure huren nutte nutten neger mongo muschi titten pimmel penis vagina fotze kacke wixer"
).split(" "));
const INSIDE = (
  "fuck shit bitch cunt nigg fagg whore slut porn hitler retard wank pussy bastard asshole arsehole " +
  "dildo tranny blowjob handjob jerkoff motherf cocksuck dickhead " +
  "fick scheiss arschloch hurensohn schlampe wichs wixx schwuchtel spast missgeburt kanake vergewaltig judensau " +
  "drecksau bumsen hackfresse fotze siegheil"
).split(" ");
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

function bad(token: string): boolean {
  let w = token.toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c]);
  w = w.replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");
  if (!w) return false;
  const squeezed = w.replace(/(.)\1+/g, "$1");
  for (const v of [w, squeezed]) {
    if (WHOLE.has(v)) return true;
    for (const part of INSIDE) if (v.includes(part)) return true;
  }
  // "f u c k" and "f.u.c.k" arrive as one token without their gaps: see below.
  return false;
}

/** The text with bad words starred out. */
export function mask(text: string): string {
  // Spelled out with gaps or dots: join runs of single letters first.
  const joined = text.replace(/\b(?:[\p{L}\d@$!][ .\-_*]){2,}[\p{L}\d@$!]\b/gu, (run) => {
    return bad(run.replace(/[ .\-_*]/g, "")) ? "*".repeat(run.length) : run;
  });
  return joined.replace(/[\p{L}\d@$!]+/gu, (tok) => (bad(tok) ? "*".repeat(tok.length) : tok));
}

export function clean(text: string): boolean {
  return mask(text) === text;
}

/** A name for the room: tidy, at most 16 characters, "" when it is empty or rude. */
export function goodName(raw: unknown): string {
  const n = tidy(raw, 16);
  return n && clean(n) ? n : "";
}
