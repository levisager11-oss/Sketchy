// After a game: the ranking and the gallery of everything that was drawn.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Op } from "../shared/draw";
import type { Shot, View } from "../shared/room";
import { Avatar } from "./avatar";
import { Feed, SayBox } from "./chat";
import { GameMenu, Stars, twistName } from "./game";
import { t } from "./i18n";
import { Painter, picture, replay } from "./paint";
import { Icon, Layout, Modal, useTick } from "./parts";
import { roomWord } from "../shared/art";
import { Publish } from "./art";
import { app, bestShot, leave, now, send, useApp } from "./state";
import { toki } from "./toki";

/** Small pictures of the drawings, made once. */
const thumbs = new Map<Op[], string>();
function thumb(ops: Op[]): string {
  let url = thumbs.get(ops);
  if (!url) {
    const big = picture(ops), c = document.createElement("canvas");
    c.width = 320; c.height = 240;
    c.getContext("2d")!.drawImage(big, 0, 0, 320, 240);
    url = c.toDataURL("image/webp", 0.85);
    if (thumbs.size > 80) thumbs.clear();
    thumbs.set(ops, url);
  }
  return url;
}

/** The drawing with its word and the drawer's name underneath, as a picture to keep. */
function keepsake(ops: Op[], shot: Shot): string {
  const big = picture(ops), c = document.createElement("canvas");
  c.width = big.width; c.height = big.height + 130;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fbf6ea";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(big, 0, 0);
  ctx.strokeStyle = "#22222a"; ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, c.width - 4, big.height - 2);
  ctx.fillStyle = "#22222a";
  ctx.textBaseline = "middle";
  ctx.font = "700 56px 'Shantell Sans', cursive";
  ctx.fillText(shot.word, 36, big.height + 62, c.width - 420);
  ctx.font = "38px 'Patrick Hand', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(t("gal.by", { name: shot.name }), c.width - 36, big.height + 48, 360);
  ctx.fillStyle = "#8a8578";
  ctx.fillText("Sketchy · playtoki.app", c.width - 36, big.height + 92, 360);
  return c.toDataURL("image/png");
}

function Viewer({ shot, ops, best, onClose, mine, lang }: { shot: Shot; ops: Op[]; best: boolean; onClose: () => void; mine: boolean; lang: "en" | "de" }) {
  const [pub, setPub] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const p = useMemo(() => new Painter(), []);
  const [playing, setPlaying] = useState(false);
  const [kept, setKept] = useState("");
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    p.set(ops);
    host.current!.appendChild(p.canvas);
    return () => { stop.current?.(); };
  }, []);
  const play = () => {
    stop.current?.();
    if (playing) { p.set(ops); setPlaying(false); return; }
    setPlaying(true);
    stop.current = replay(p, ops, () => setPlaying(false));
  };
  return (
    <Modal title={shot.word} onClose={onClose} wide>
      <div class="viewer">
        {kept ? <img class="keep" src={kept} alt={shot.word} /> : <div class="paper" ref={host} />}
        <div class="viewer-info">
          <span>{t("gal.by", { name: shot.name })}</span>
          <Stars lv={shot.lv} />
          {shot.twist && <span class="tag"><Icon n="bolt" size={14} /> {twistName(shot.twist)}</span>}
          <span class="tag"><Icon n="up" size={14} /> {shot.ups}</span>
          {best && <span class="tag best"><Icon n="crown" size={14} /> {t("gal.best")}</span>}
        </div>
        {kept ? (
          <div class="pop-foot">
            <p class="hint">{t("gal.keepHint")}</p>
            <a class="btn primary" href={kept} download={`sketchy-${shot.word.replace(/[^\p{L}]+/gu, "-")}.png`}><Icon n="save" /> {t("gal.download")}</a>
            <button class="btn" onClick={() => setKept("")}>{t("back")}</button>
          </div>
        ) : (
          <div class="pop-foot">
            <button class="btn" onClick={play}><Icon n={playing ? "close" : "replay"} /> {playing ? t("gal.stop") : t("gal.replay")}</button>
            <button class="btn" onClick={() => { stop.current?.(); setPlaying(false); setKept(keepsake(ops, shot)); }}><Icon n="save" /> {t("gal.save")}</button>
            {mine && toki.shareState === "ready" && <button class="btn" onClick={() => setPub(true)}><Icon n="globe" /> {t("pub.button")}</button>}
          </div>
        )}
      </div>
      {pub && <Publish ops={ops} {...roomWord(shot.word, lang)} rule={shot.twist ?? ""} remixOf={null} onClose={() => setPub(false)} />}
    </Modal>
  );
}

export function Gallery({ shots, me, lang }: { shots: Shot[]; me: string; lang: "en" | "de" }) {
  const a = useApp();
  const [open, setOpen] = useState(-1);
  const best = bestShot(shots);
  const isBest = (g: Shot) => g === best;
  const cur = shots.find((g) => g.i === open), curOps = cur && a.shots.get(cur.i);
  if (!shots.length) return null;
  return (
    <div class="gallery">
      {shots.map((g) => {
        const ops = a.shots.get(g.i);
        return (
          <button key={g.i} class={`shot ${isBest(g) ? "best" : ""}`} disabled={!ops} onClick={() => setOpen(g.i)}>
            {ops ? <img src={thumb(ops)} alt={g.word} /> : <span class="shot-wait" />}
            {isBest(g) && <i class="ribbon"><Icon n="crown" size={13} /> {t("gal.best")}</i>}
            <b>{g.word}</b>
            <small>{g.name}{g.ups > 0 && <em><Icon n="up" size={12} /> {g.ups}</em>}</small>
          </button>
        );
      })}
      {cur && curOps && <Viewer shot={cur} ops={curOps} best={isBest(cur)} onClose={() => setOpen(-1)} mine={cur.by === me} lang={lang} />}
    </div>
  );
}

export function Ending({ v, layout }: { v: View; layout: Layout }) {
  const a = useApp();
  useTick(500);
  const [menu, setMenu] = useState(false);
  const order = [...v.ps].sort((x, y) => y.score - x.score);
  const top = order[0];
  const youWin = top && top.id === v.me && top.score > 0;
  const next = v.until ? Math.max(0, Math.ceil((v.until - now()) / 1000)) : 0;
  const medal = ["gold", "silver", "bronze"];
  return (
    <div class={`ending ${layout.mode}`}>
      <div class="top">
        <button class="ib" onClick={leave} aria-label={t("menu.leave")}><Icon n="back" /></button>
        <div class="mid"><span class="say-top">{!top || !top.score ? t("end.title") : youWin ? t("end.youWin") : t("end.wins", { name: a.who[top.id]?.name ?? "" })}</span></div>
        <button class="ib" onClick={() => setMenu(true)} aria-label={t("menu.title")}><Icon n="dots" /></button>
      </div>
      <div class="ending-main">
        <div class="card">
          <div class="podium">
            {order.slice(0, 3).map((p, i) => (
              <div key={p.id} class={`pod ${medal[i]}`}>
                <Avatar av={a.who[p.id]?.av ?? ""} size={i === 0 ? 72 : 56} plain={a.muted.has(p.id)} />
                <b>{a.who[p.id]?.name ?? "…"}</b>
                <span>{p.score}</span>
                <i>{i + 1}</i>
              </div>
            ))}
          </div>
          {order.length > 3 && (
            <ol class="rest" start={4}>
              {order.slice(3).map((p) => <li key={p.id} class={p.id === v.me ? "me" : ""}><span>{a.who[p.id]?.name ?? "…"}</span><b>{p.score}</b></li>)}
            </ol>
          )}
          <div class="startbox">
            {v.pub ? <p class="hint">{v.ps.length > 1 ? t("end.next", { n: next }) : t("end.nextAlone")}</p>
              : v.host === v.me ? <button class="btn primary big" onClick={() => send({ t: "again" })}><Icon n="replay" /> {t("end.again")}</button>
                : <p class="hint">{t("end.waitHost", { name: a.who[v.host]?.name ?? "" })}</p>}
          </div>
        </div>
        {!!v.gallery?.length && (
          <div class="card">
            <h3>{t("gal.title")}</h3>
            <Gallery shots={v.gallery} me={v.me} lang={v.set.lang} />
          </div>
        )}
      </div>
      <div class="side">
        <Feed />
        <SayBox guessing={false} lang={v.set.lang} />
      </div>
      {menu && <GameMenu v={v} onClose={() => setMenu(false)} />}
    </div>
  );
}

/** Why the room is gone, and the way back. */
export function Gone({ why }: { why: string }) {
  const [code, arg] = why.split(":");
  const known = ["no_room", "full", "banned", "locked", "kicked", "voted", "replaced", "lost", "offline"].includes(code) ? code : "lost";
  return (
    <div class="center">
      <div class="card gone">
        <h2>{t(`gone.${known}.title` as "gone.lost.title")}</h2>
        <p>{t(`gone.${known}.text` as "gone.lost.text", { code: app.code, n: Math.max(1, Math.ceil(Number(arg || 0) / 60)) })}</p>
        <button class="btn primary" onClick={leave}>{t("back")}</button>
      </div>
    </div>
  );
}
