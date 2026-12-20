// Drawings shared on Toki (Toki calls them creations): publishing one, the players' drawings
// screen (New, Friends, Mine), and looking at one: watch it being drawn, guess it, draw it too,
// report it or take your own down. Names and words come from players: they are only ever shown
// as plain text.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { Art, artWord, decodeArt, encodeArt, guessArt } from "../shared/art";
import { RULES, RuleId } from "../shared/challenges";
import type { Op } from "../shared/draw";
import { kindOf } from "../shared/match";
import { DOODLES } from "../shared/doodles";
import { clean, fold, tidy } from "../shared/text";
import { WORDS } from "../shared/wordlist";
import { ruleName, startTask } from "./draw";
import { Key, lang, t } from "./i18n";
import { Painter, picture, replay } from "./paint";
import { Icon, Layout, Modal } from "./parts";
import { sfx } from "./sound";
import { app, goHome, toast, touch, useApp } from "./state";
import { ArtItem, artGuessed, artShared, failCode, toki } from "./toki";

const fail = (e: unknown) => toast(t(`toki.${failCode(e)}` as Key));

/** Where the players' drawings screen goes back to. */
let from: "home" | "path" = "home";
export function openArt(back: "home" | "path", id = "") {
  from = back;
  app.screen = "art";
  app.artOpen = id;
  touch();
}

/** A small picture of a drawing for Toki (JPEG: every browser can make one). */
function snapshot(ops: Op[]): string {
  const big = picture(ops), c = document.createElement("canvas");
  c.width = 480; c.height = 360;
  c.getContext("2d")!.drawImage(big, 0, 0, 480, 360);
  return c.toDataURL("image/jpeg", 0.82);
}

/** Only pictures from the web or made here are shown. */
const safePic = (url: unknown) => (typeof url === "string" && /^(https:\/\/|data:image\/(jpeg|webp|png);)/.test(url) ? url : "");

/** A room's word in both languages (when it is one of the game's), and its doodle kind if the matcher knows it. */
export function roomWord(word: string, lang: "en" | "de"): { words: string[]; kind: string } {
  const f = fold(word);
  const row = Object.values(WORDS).flat().find((r) => fold(lang === "de" ? r[1] : r[0]) === f);
  const words = row ? [row[0], row[1]] : [word];
  const kind = DOODLES.find((d) => d[1].some((w) => fold(w) === fold(words[0])) || (row && d[2].some((w) => fold(w) === fold(row[1]))))?.[0] ?? "";
  return { words, kind };
}

/** Publishing a drawing: a name for it, and off to Toki. */
export function Publish({ ops, words, kind, rule, remixOf, onClose }: {
  ops: Op[]; words: string[]; kind: string; rule: string; remixOf: string | null; onClose: () => void;
}) {
  const word = lang() === "de" && words[1] ? words[1] : words[0];
  const [name, setName] = useState(word.slice(0, 40));
  const [busy, setBusy] = useState(false);
  const pic = useMemo(() => snapshot(ops), [ops]);
  const go = async () => {
    const n = tidy(name, 40);
    if (!n || !clean(n)) { toast(t("pub.badName")); return; }
    const data = encodeArt({ words, kind, rule, ops });
    if (!data) { toast(t("toki.too_big")); return; }
    setBusy(true);
    try {
      await toki.share({ name: n, data, picture: pic, remixOf });
      artShared();
      sfx.correct();
      toast(t("pub.done"));
      onClose();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  };
  return (
    <Modal title={t("pub.title")} onClose={onClose}>
      <form class="publish" onSubmit={(e) => { e.preventDefault(); if (!busy) void go(); }}>
        <img src={pic} alt="" />
        <label class="field">
          <span>{t("pub.name")}</span>
          <input value={name} maxLength={40} autocomplete="off" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <p class="hint">{t("pub.hint")}</p>
        <div class="pop-foot">
          <button type="button" class="btn" onClick={onClose}>{t("back")}</button>
          <button class="btn primary" disabled={busy}><Icon n="globe" /> {busy ? t("pub.busy") : t("pub.go")}</button>
        </div>
      </form>
    </Modal>
  );
}

/** One drawing of another player (or the player's own): it draws itself, then you guess. */
function Viewer({ item: given, onClose, onGone }: { item: ArtItem; onClose: () => void; onGone: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [item, setItem] = useState(given);
  const p = useMemo(() => new Painter(), []);
  const [art, setArt] = useState<Art | null>(null);
  const [state, setState] = useState<"load" | "bad" | "guess" | "right" | "shown">("load");
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [sure, setSure] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  const play = (a: Art) => { stop.current?.(); stop.current = replay(p, a.ops, () => {}); };

  useEffect(() => {
    host.current?.appendChild(p.canvas);
    let live = true;
    toki.creation(item.id).then((c) => {
      if (!live) return;
      const a = decodeArt(c?.data);
      if (!a) { setState("bad"); return; }
      const mine = c.mine === true;
      setItem({ ...item, by: typeof c.by === "string" ? c.by : item.by, mine, remixOf: typeof c.remixOf === "string" ? c.remixOf : null });
      setArt(a);
      setState(mine ? "shown" : "guess");
      play(a);
    }, (e) => { if (!live) return; setState("bad"); fail(e); });
    return () => { live = false; stop.current?.(); };
  }, [item.id]);

  const guess = (e: Event) => {
    e.preventDefault();
    if (!art || !text.trim()) return;
    if (guessArt(art, text)) {
      sfx.correct();
      setState("right");
      artGuessed(item.id);
    } else {
      sfx.wrong();
      setNote(t("art.wrong"));
      window.setTimeout(() => setNote(""), 1400);
    }
    setText("");
  };
  const drawToo = () => {
    if (!art) return;
    const rule = (art.rule in RULES ? art.rule : "free") as RuleId;
    stop.current?.();
    startTask({ id: "r", cat: art.kind, rule }, "redraw", item.id);
  };
  const report = () => { toki.report(item.id).then((ok) => { if (ok) toast(t("art.reported")); }, fail); };
  const takeDown = () => {
    if (!sure) { setSure(true); return; }
    toki.unshare(item.id).then(() => { toast(t("art.taken")); onGone(item.id); onClose(); }, fail);
  };
  const open = state === "right" || state === "shown";

  return (
    <Modal title={open && art ? artWord(art, lang()) : t("art.what")} onClose={onClose} wide>
      <div class="viewer">
        <div class="paper" ref={host} />
        {state === "load" && <p class="loading">…</p>}
        <div class="viewer-info">
          <span>{t("art.by", { name: item.by || "?" })}</span>
          {art?.rule && art.rule in RULES && <span class="tag"><Icon n="bolt" size={14} /> {ruleName(art.rule as RuleId)}</span>}
          {item.remixOf && <span class="tag"><Icon n="replay" size={14} /> {t("art.remix")}</span>}
        </div>
        {state === "bad" && <p class="hint">{t("toki.gone")}</p>}
        {state === "guess" && (
          <form class="guessrow" onSubmit={guess}>
            <input value={text} maxLength={40} placeholder={t("art.what")} autocomplete="off" spellcheck={false} onInput={(e) => setText((e.target as HTMLInputElement).value)} />
            <button class="btn primary"><Icon n="send" /></button>
          </form>
        )}
        {note && <p class="hint wrong">{note}</p>}
        {state === "right" && art && <p class="right"><Icon n="check" /> {t("art.right")} {t("art.word", { word: artWord(art, lang()) })}</p>}
        <div class="pop-foot">
          {art && <button class="btn" onClick={() => play(art)}><Icon n="replay" /> {t("art.replay")}</button>}
          {state === "guess" && <button class="btn" onClick={() => setState("shown")}><Icon n="eye" /> {t("art.show")}</button>}
          {open && art && kindOf(art.kind) >= 0 && <button class="btn primary" onClick={drawToo}><Icon n="pen" /> {t("art.drawToo")}</button>}
          {!item.mine && state !== "load" && <button class="btn" onClick={report}><Icon n="flag" /> {t("art.report")}</button>}
          {item.mine && <button class="btn danger" onClick={takeDown}><Icon n="trash" /> {sure ? t("art.downSure") : t("art.down")}</button>}
        </div>
      </div>
    </Modal>
  );
}

type List = "new" | "friends" | "mine";

/** The players' drawings screen. */
export function ArtScreen({ layout }: { layout: Layout }) {
  const a = useApp();
  const [list, setList] = useState<List>("new");
  const [items, setItems] = useState<ArtItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"load" | "ok" | "fail">("load");
  const [open, setOpen] = useState<ArtItem | null>(null);
  const share = toki.shareState;

  const load = (which: List, after: string | null) => {
    setState("load");
    toki.creations(which, after).then((r) => {
      const got = (r?.items ?? []).filter((x) => x && typeof x.id === "string");
      setItems((old) => (after ? [...old, ...got] : got));
      setNext(typeof r?.next === "string" ? r.next : null);
      setState("ok");
    }, (e) => { setState("fail"); fail(e); });
  };
  useEffect(() => { toki.event("drawings-opened"); }, []);
  useEffect(() => { setItems([]); load(list, null); }, [list]);
  // Opened from Toki's page (or from a link in the game): show that drawing.
  useEffect(() => {
    if (!a.artOpen) return;
    setOpen({ id: a.artOpen, name: "", by: "", picture: "", remixOf: null, at: "", mine: false });
    app.artOpen = "";
  }, [a.artOpen]);

  const back = () => { if (from === "path") { app.screen = "path"; touch(); } else goHome(); };
  return (
    <div class={`art ${layout.mode}`}>
      <div class="top">
        <button class="ib" onClick={back} aria-label={t("back")}><Icon n="back" /></button>
        <div class="mid"><span class="say-top">{t("art.title")}</span></div>
      </div>
      <div class="art-main">
        <div class="seg">
          {(["new", "friends", "mine"] as List[]).map((l) => (
            <button key={l} class={list === l ? "on" : ""} disabled={l !== "new" && share !== "ready"} onClick={() => setList(l)}>{t(`art.${l}` as Key)}</button>
          ))}
        </div>
        {share === "login" && <p class="hint">{t("art.login")}</p>}
        <div class="gallery art-grid">
          {items.map((x) => (
            <button key={x.id} class="shot" onClick={() => setOpen(x)}>
              {safePic(x.picture) ? <img src={safePic(x.picture)} alt="" loading="lazy" /> : <span class="shot-wait" />}
              <b>{x.mine || list === "mine" ? x.name : "?"}</b>
              <small>{t("art.by", { name: x.by || "?" })}</small>
            </button>
          ))}
        </div>
        {state === "load" && <p class="loading">…</p>}
        {state === "ok" && !items.length && <p class="hint">{list === "mine" ? t("art.emptyMine") : t("art.empty")}</p>}
        {state === "fail" && <button class="btn" onClick={() => load(list, null)}>{t("solo.retry")}</button>}
        {state === "ok" && next && <button class="btn" onClick={() => load(list, next)}>{t("art.more")}</button>}
      </div>
      {open && (
        <Viewer
          item={open} onClose={() => setOpen(null)}
          onGone={(id) => setItems((old) => old.filter((x) => x.id !== id))}
        />
      )}
    </div>
  );
}
