// A turn on screen: the sheet, the word (or its blanks), the clock, who is in, and the chat.
import { useEffect, useRef, useState } from "preact/hooks";
import { LEVEL_BONUS } from "../shared/words";
import type { View } from "../shared/room";
import { Avatar } from "./avatar";
import { Board, Toolbar, resetBrush } from "./board";
import { Feed, SayBox, ownKeys } from "./chat";
import { Key, t } from "./i18n";
import { Icon, Layout, Modal, isTouch, useTick } from "./parts";
import { Players } from "./players";
import { music, sfx } from "./sound";
import { leave, now, send, toast, touch, useApp } from "./state";
import { save, saved } from "./store";

export const twistName = (id: string) => t(`twist.${id}.name` as Key);
export const twistHow = (id: string) => t(`twist.${id}.how` as Key);

/** Seconds until the phase ends. */
function useLeft(v: View): number {
  useTick(250);
  return v.until ? Math.max(0, Math.ceil((v.until - now()) / 1000)) : 0;
}

function Clock({ v }: { v: View }) {
  const left = useLeft(v);
  const last = useRef(0);
  const low = v.phase === "draw" && left <= 10;
  useEffect(() => {
    if (low && left > 0 && left !== last.current) sfx.tick();
    last.current = left;
  }, [left, low]);
  if (!v.until) return null;
  return <div class={`clock ${low ? "low" : ""}`}><Icon n="clock" size={18} /> {left}</div>;
}

/** The word as blanks, with the letters that were given away. */
export function Blanks({ mask }: { mask: string }) {
  const words = mask.split(" ");
  return (
    <span class="blanks">
      {words.map((w, i) => (
        <span class="bw" key={i}>
          {[...w].map((ch, k) => <i key={k} class={ch === "_" ? "" : ch === "-" ? "dash" : "shown"}>{ch === "_" ? "" : ch}</i>)}
        </span>
      ))}
      <small>{words.map((w) => [...w].filter((c) => c !== "-").length).join(" + ")}</small>
    </span>
  );
}

function TopBar({ v, onMenu }: { v: View; onMenu: () => void }) {
  const a = useApp();
  const me = v.me, drawing = v.drawer === me;
  const name = a.who[v.drawer]?.name ?? "";
  let mid;
  if (v.phase === "pick") mid = <span class="say-top">{drawing ? t("top.choose") : t("top.choosing", { name })}</span>;
  else if (v.phase === "reveal") mid = <span class="word shown">{v.word}</span>;
  else if (v.word) mid = <span class={`word ${drawing ? "" : "got"}`}><small>{drawing ? t("top.draw") : t("top.got")}</small>{v.word}</span>;
  else mid = <Blanks mask={v.mask} />;
  return (
    <div class="top">
      <div class="round">{t("top.round", { i: v.round, n: v.rounds })}</div>
      <div class="mid">{mid}</div>
      <Clock v={v} />
      <button class="ib" onClick={onMenu} aria-label={t("menu.title")}><Icon n="dots" /></button>
    </div>
  );
}

export function Stars({ lv }: { lv: number }) {
  return <span class="stars">{[1, 2, 3].map((n) => <Icon key={n} n="star" size={14} />).slice(0, lv)}</span>;
}

function TwistCard({ v }: { v: View }) {
  if (!v.twist) return null;
  return (
    <div class="twist-card">
      <b><Icon n="bolt" size={18} /> {t("twist.title", { name: twistName(v.twist.id) })}</b>
      <span>{twistHow(v.twist.id)} {v.twist.id === "duo" && <i class="chip" style={{ background: v.twist.c }} />}</span>
      <small>{t("twist.bonus")}</small>
    </div>
  );
}

function Picking({ v }: { v: View }) {
  const a = useApp();
  if (v.drawer !== v.me) {
    const w = a.who[v.drawer];
    return (
      <div class="over-card">
        <Avatar av={w?.av ?? ""} size={64} plain={a.muted.has(v.drawer)} />
        <h3>{t("pick.wait", { name: w?.name ?? "" })}</h3>
        <TwistCard v={v} />
      </div>
    );
  }
  return (
    <div class="over-card">
      <h3>{t("pick.title")}</h3>
      <TwistCard v={v} />
      <div class="choices">
        {(v.opts ?? []).map((c, i) => (
          <button key={c.w} class="btn choice" onClick={() => { sfx.click(); send({ t: "pick", i }); }}>
            <b>{c.w}</b>
            <span><Stars lv={c.lv} /> {LEVEL_BONUS[c.lv] > 1 ? t("pick.bonus", { n: Math.round((LEVEL_BONUS[c.lv] - 1) * 100) }) : t("pick.easy")}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Reveal({ v }: { v: View }) {
  const a = useApp();
  const res = v.result;
  if (!res) return null;
  const rows = v.ps.filter((p) => p.gain > 0 || p.id === res.by).sort((x, y) => y.gain - x.gain).slice(0, 7);
  return (
    <div class="over-card reveal">
      <small>{t(`reveal.${res.why}` as Key)}</small>
      <h3>{t("reveal.word")} <b>{res.word}</b></h3>
      <div class="gains">
        {rows.map((p) => (
          <div key={p.id} class={p.gain ? "" : "zero"}>
            <Avatar av={a.who[p.id]?.av ?? ""} size={26} plain={a.muted.has(p.id)} />
            <span>{a.who[p.id]?.name ?? "…"}{p.id === res.by && <Icon n="pen" size={14} />}</span>
            <b>+{p.gain}</b>
          </div>
        ))}
        {rows.every((p) => !p.gain) && <p class="hint">{t("reveal.none")}</p>}
      </div>
    </div>
  );
}

function Likes({ v }: { v: View }) {
  const like = (n: number) => { sfx.like(); send({ t: "like", v: v.like === n ? 0 : n }); };
  // The drawer only sees what the others think, and only once someone has said so.
  if (v.drawer === v.me || v.result?.by === v.me) {
    if (!v.ups && !v.downs) return null;
    return (
      <div class="likes mine">
        {v.ups > 0 && <span class="lk"><Icon n="up" size={15} /><b>{v.ups}</b></span>}
        {v.downs > 0 && <span class="lk"><Icon n="down" size={15} /><b>{v.downs}</b></span>}
      </div>
    );
  }
  return (
    <div class="likes">
      <button class={`lk ${v.like === 1 ? "on" : ""}`} onClick={() => like(1)} aria-label={t("like.up")}><Icon n="up" size={18} />{v.ups > 0 && <b>{v.ups}</b>}</button>
      <button class={`lk ${v.like === -1 ? "on" : ""}`} onClick={() => like(-1)} aria-label={t("like.down")}><Icon n="down" size={18} />{v.downs > 0 && <b>{v.downs}</b>}</button>
    </div>
  );
}

export function GameMenu({ v, onClose }: { v: View | null; onClose: () => void }) {
  const [, bump] = useState(0);
  const flip = (k: "sfx" | "music") => {
    save({ [k]: !saved[k] });
    if (k === "music") music(saved.music);
    sfx.click();
    bump((n) => n + 1);
  };
  const link = v ? `${location.origin}${location.pathname}?room=${v.code}` : "";
  return (
    <Modal title={t("menu.title")} onClose={onClose}>
      <div class="menu">
        {v && !v.pub && (
          <button class="btn" onClick={() => { void navigator.clipboard?.writeText(link).then(() => toast(t("copied")), () => toast(link)); }}>
            <Icon n="copy" /> {t("menu.copy", { code: v.code })}
          </button>
        )}
        <button class="btn" onClick={() => flip("sfx")}><Icon n={saved.sfx ? "sound" : "mute"} /> {t("menu.sfx")}: {saved.sfx ? t("on") : t("off")}</button>
        <button class="btn" onClick={() => flip("music")}><Icon n="music" /> {t("menu.music")}: {saved.music ? t("on") : t("off")}</button>
        {isTouch && (
          <button class="btn" onClick={() => { save({ nativeKeys: !saved.nativeKeys }); bump((n) => n + 1); touch(); }}>
            <Icon n="keys" /> {t("menu.keys")}: {saved.nativeKeys ? t("menu.keysPhone") : t("menu.keysOwn")}
          </button>
        )}
        {v && <button class="btn danger" onClick={() => { onClose(); leave(); }}><Icon n="back" /> {t("menu.leave")}</button>}
      </div>
    </Modal>
  );
}

export function Game({ v, layout }: { v: View; layout: Layout }) {
  const [menu, setMenu] = useState(false);
  const me = v.me, drawing = v.drawer === me;
  const mine = v.ps.find((p) => p.id === me);
  const canDraw = v.phase === "draw" && drawing;
  const guessing = v.phase === "draw" && !drawing && !mine?.guessed;
  const wide = layout.mode === "wide";
  useEffect(() => { resetBrush(); }, [v.turn, v.game]);
  const typing = ownKeys(guessing, layout.tiny);

  return (
    <div class={`game ${canDraw ? "drawer" : ""} ${typing ? "typing" : ""}`}>
      <TopBar v={v} onMenu={() => setMenu(true)} />
      <Players v={v} strip={!wide} />
      <div class="stage">
        <div class="sheet-wrap">
          <Board draw={canDraw} twist={v.twist} />
          {v.phase === "draw" && v.twist && (
            <button class="twist-tag" onClick={() => toast(twistHow(v.twist!.id))}><Icon n="bolt" size={15} /> {twistName(v.twist.id)}</button>
          )}
          {(v.phase === "draw" || v.phase === "reveal") && <Likes v={v} />}
          {v.phase === "pick" && <Picking v={v} />}
          {v.phase === "reveal" && <Reveal v={v} />}
        </div>
      </div>
      {canDraw && <Toolbar twist={v.twist} compact={!wide || layout.w < 1140} />}
      <div class="side">
        <Feed />
        <SayBox guessing={guessing} lang={v.set.lang} tiny={layout.tiny} />
      </div>
      {menu && <GameMenu v={v} onClose={() => setMenu(false)} />}
    </div>
  );
}
