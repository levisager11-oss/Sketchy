// Who is in the room: the list with scores, and what you can do about a player.
import { useState } from "preact/hooks";
import type { View } from "../shared/room";
import { Avatar } from "./avatar";
import { t } from "./i18n";
import { Icon, Modal } from "./parts";
import { app, send, toast, touch, useApp } from "./state";

/** strip: a row of small faces (phones); otherwise a list with names. */
export function Players({ v, strip }: { v: View; strip?: boolean }) {
  const a = useApp();
  const [menu, setMenu] = useState("");
  const order = [...v.ps].sort((x, y) => y.score - x.score);
  const playing = v.phase !== "lobby";
  return (
    <div class={strip ? "players strip" : "players"}>
      {order.map((p, i) => {
        const w = a.who[p.id];
        const cls = [
          "pl", p.id === v.me ? "me" : "", p.on ? "" : "off", p.guessed ? "got" : "",
          p.id === v.drawer && (v.phase === "draw" || v.phase === "pick") ? "draws" : "",
        ].join(" ");
        return (
          <button key={p.id} class={cls} onClick={() => p.id !== v.me && setMenu(p.id)} title={w?.name}>
            {playing && !strip && <span class="rank">{i + 1}</span>}
            <span class="face">
              <Avatar av={w?.av ?? ""} size={strip ? 34 : 38} plain={a.muted.has(p.id)} />
              {p.id === v.drawer && (v.phase === "draw" || v.phase === "pick") && <i class="badge pen"><Icon n="pen" size={13} /></i>}
              {p.guessed && <i class="badge ok"><Icon n="check" size={13} /></i>}
              {p.id === v.host && !v.pub && <i class="badge crown"><Icon n="crown" size={13} /></i>}
            </span>
            <span class="who">
              <b>{w?.name ?? "…"}{p.id === v.me && !strip && <span class="you"> ({t("you")})</span>}</b>
              {playing && <small>{p.score}{v.phase === "reveal" && p.gain > 0 && <em> +{p.gain}</em>}</small>}
              {!playing && !p.on && <small>{t("away")}</small>}
            </span>
            {p.kv > 0 && <span class="votes" title={t("pl.votes")}>{p.kv}/{v.need}</span>}
          </button>
        );
      })}
      {menu && v.ps.some((p) => p.id === menu) && <PlayerMenu v={v} id={menu} onClose={() => setMenu("")} />}
    </div>
  );
}

function PlayerMenu({ v, id, onClose }: { v: View; id: string; onClose: () => void }) {
  const a = useApp();
  const w = a.who[id];
  const muted = a.muted.has(id), reported = a.reported.has(id);
  const p = v.ps.find((x) => x.id === id)!;
  return (
    <Modal title={w?.name ?? ""} onClose={onClose}>
      <div class="pl-menu">
        <Avatar av={w?.av ?? ""} size={84} plain={muted} />
        <button class="btn" onClick={() => { if (muted) app.muted.delete(id); else app.muted.add(id); touch(); }}>
          <Icon n={muted ? "sound" : "mute"} /> {muted ? t("pl.unmute") : t("pl.mute")}
        </button>
        <p class="hint">{t("pl.muteHint")}</p>
        {!v.pub && v.host === v.me && (
          <button class="btn danger" onClick={() => { send({ t: "kick", id }); onClose(); }}><Icon n="boot" /> {t("pl.kick")}</button>
        )}
        {v.pub && (
          <>
            <button class="btn danger" onClick={() => { send({ t: "kick", id }); onClose(); }}>
              <Icon n="boot" /> {t("pl.vote")} ({p.kv}/{v.need})
            </button>
            <p class="hint">{v.ps.length < 3 ? t("pl.voteFew") : t("pl.voteHint", { n: v.need })}</p>
            <button class="btn" disabled={reported} onClick={() => { send({ t: "report", id }); app.reported.add(id); app.muted.add(id); toast(t("pl.reported")); onClose(); }}>
              <Icon n="flag" /> {reported ? t("pl.reportedShort") : t("pl.report")}
            </button>
            <p class="hint">{t("pl.reportHint")}</p>
          </>
        )}
      </div>
    </Modal>
  );
}
