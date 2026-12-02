// Which language the game speaks, and looking up its texts.
import { save, saved } from "./store";
import { Key, TEXTS } from "./texts";

export type { Key };
const en = TEXTS.en;

export function lang(): "en" | "de" {
  if (saved.lang === "en" || saved.lang === "de") return saved.lang;
  return (navigator.language || "en").toLowerCase().startsWith("de") ? "de" : "en";
}

const listeners = new Set<() => void>();
export function onLang(fn: () => void) { listeners.add(fn); }

export function setLang(l: "en" | "de") {
  save({ lang: l });
  document.documentElement.lang = l;
  for (const f of listeners) f();
}

export function t(key: Key, vars?: Record<string, string | number>): string {
  let s: string = TEXTS[lang()][key] ?? en[key] ?? key;
  if (vars) for (const k in vars) s = s.split(`{${k}}`).join(String(vars[k]));
  return s;
}
