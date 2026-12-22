// Guessing and chatting: the list of what was said, the line to type in, and on phones a
// keyboard of the game's own, so the phone's keyboard doesn't cover the drawing.
import { useEffect, useRef, useState } from "preact/hooks";
import type { Chat } from "../shared/room";
import type { Lang } from "../shared/words";
import { t } from "./i18n";
import { Icon, isTouch } from "./parts";
import { sfx } from "./sound";
import { app, send, touch, useApp } from "./state";
import { save, saved } from "./store";

function line(c: Chat, me: string) {
  const name = c.n ?? "";
  if (c.k === "sys") {
    switch (c.e) {
      case "join": return <span class="sys">{t("chat.join", { name })}</span>;
      case "left": return <span class="sys">{t("chat.left", { name })}</span>;
      case "host": return <span class="sys">{t("chat.host", { name })}</span>;
      case "kicked": return <span class="sys">{t("chat.kicked", { name })}</span>;
      case "vote": return <span class="sys">{t("chat.vote", { name, n: c.x ?? "" })}</span>;
      case "alone": return <span class="sys">{t("chat.alone")}</span>;
      case "ok": return <span class="sys ok">{c.from === me ? t("chat.okYou") : t("chat.ok", { name })}</span>;
      case "close": return <span class="sys near">{t("chat.close", { text: c.x ?? "" })}</span>;
      default: return null;
    }
  }
  return <span class={c.k === "hush" ? "hush" : ""}><b>{name}</b> {c.x}</span>;
}

export function Feed() {
  const a = useApp();
  const box = useRef<HTMLDivElement>(null);
  const last = a.chat.length ? a.chat[a.chat.length - 1].id : 0;
  useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; }, [last]);
  const me = a.view?.me ?? "";
  return (
    <div class="feed" ref={box} aria-live="polite">
      {a.chat.filter((c) => !c.from || !a.muted.has(c.from) || c.k === "sys").map((c) => <p key={c.id}>{line(c, me)}</p>)}
    </div>
  );
}

const ROWS: Record<Lang, string[]> = {
  en: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
  de: ["qwertzuiopü", "asdfghjklöä", "yxcvbnm"],
};

/**
 * The keys of the game's keyboard work on the press; the tap's own click comes a moment later and
 * must not press what the key has just put under the finger (the switch back to the game's
 * keyboard, or the chat line after a right guess). keyTap: the last press was on a key, so the
 * next click (if it comes soon) is that tap's own. Any other tap starts with a press of its own.
 */
let keyTap = false, pressedAt = 0;
const onKey = (e: Event) => !!(e.target as Element | null)?.closest?.(".key");
window.addEventListener("pointerdown", (e) => { keyTap = onKey(e); }, true);
window.addEventListener("click", (e) => {
  if (!keyTap || onKey(e)) return;
  keyTap = false;
  if (Date.now() - pressedAt > 1000) return;
  e.preventDefault();
  e.stopPropagation();
}, true);

function Keys({ lang, onKey, onBack, onSend, onNative }: { lang: Lang; onKey: (ch: string) => void; onBack: () => void; onSend: () => void; onNative?: () => void }) {
  const press = (fn: () => void) => (e: PointerEvent) => {
    e.preventDefault();
    pressedAt = Date.now();
    try { navigator.vibrate?.(6); } catch { /* not on this phone */ }
    fn();
  };
  const rows = ROWS[lang];
  return (
    <div class={`keys ${lang}`}>
      {rows.map((row, i) => (
        <div class="krow" key={row}>
          {[...row].map((ch) => <button key={ch} class="key" onPointerDown={press(() => onKey(ch))}>{ch}</button>)}
          {i === 2 && <button class="key wide" onPointerDown={press(onBack)} aria-label={t("keys.back")}><Icon n="bksp" size={20} /></button>}
        </div>
      ))}
      <div class="krow">
        {onNative && <button class="key wide" onPointerDown={press(onNative)} aria-label={t("keys.native")}><Icon n="keys" size={20} /></button>}
        <button class="key" onPointerDown={press(() => onKey("-"))}>-</button>
        <button class="key space" onPointerDown={press(() => onKey(" "))} aria-label={t("keys.space")}><Icon n="space" size={20} /></button>
        <button class="key send" onPointerDown={press(onSend)} aria-label={t("send")}><Icon n="check" size={20} /></button>
      </div>
    </div>
  );
}

/** Guessing with the game's own keyboard (phones, unless the player chose the phone's). */
export const ownKeys = (guessing: boolean) => isTouch && guessing && !saved.nativeKeys;

/**
 * The line to type in. guessing: the player is trying to find the word (then phones get the
 * built-in keyboard); otherwise it is plain chat. onSay may take the text instead of the room
 * (the solo run uses that).
 */
export function SayBox({ guessing, lang, onSay, hint }: { guessing: boolean; lang: Lang; onSay?: (text: string) => void; hint?: string }) {
  const [text, setText] = useState("");
  const [, bump] = useState(0);
  const own = ownKeys(guessing);
  const say = (x: string) => {
    const s = x.trim();
    if (!s) return;
    // Without a connection the words stay in the box instead of getting lost.
    if (onSay) onSay(s); else if (!send({ t: "say", x: s })) return;
    setText("");
  };
  const field = useRef<HTMLInputElement>(null);
  // On a computer the guess can be typed the moment the drawing starts.
  useEffect(() => { if (guessing && !isTouch) field.current?.focus(); }, [guessing]);
  const native = (on: boolean) => { save({ nativeKeys: on }); sfx.click(); bump((n) => n + 1); touch(); };
  if (own) {
    return (
      <div class="say own">
        <div class={`typed ${text ? "" : "empty"}`}>{text || hint || t("say.guess")}<i class="caret" /></div>
        <Keys
          lang={lang}
          onKey={(ch) => setText((v) => (v.length < 40 ? v + ch : v))}
          onBack={() => setText((v) => v.slice(0, -1))}
          onSend={() => say(text)}
          onNative={() => native(true)}
        />
      </div>
    );
  }
  return (
    <form class="say" onSubmit={(e) => { e.preventDefault(); say(text); }}>
      {isTouch && guessing && (
        <button type="button" class="ib" onClick={() => native(false)} aria-label={t("keys.own")}><Icon n="keys" /></button>
      )}
      <input
        ref={field} value={text} maxLength={80} enterkeyhint="send" autocomplete="off" autocapitalize="off" spellcheck={false}
        placeholder={guessing ? hint || t("say.guess") : app.view?.phase === "draw" ? t("say.hush") : t("say.chat")}
        onInput={(e) => setText((e.target as HTMLInputElement).value)}
      />
      <button class="ib go" aria-label={t("send")}><Icon n="send" /></button>
    </form>
  );
}
