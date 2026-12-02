// The room before a game: who is there, the invite link, and the host's settings.
import { useEffect, useState } from "preact/hooks";
import { plan } from "../shared/plan";
import type { Settings, View } from "../shared/room";
import { TOPICS, cleanOwn } from "../shared/words";
import { Avatar } from "./avatar";
import { Feed, SayBox } from "./chat";
import { GameMenu } from "./game";
import { Key, t } from "./i18n";
import { Icon, Layout, Modal, useTick } from "./parts";
import { sfx } from "./sound";
import { app, leave, now, search, send, toast, touch, useApp } from "./state";

function Seg<T extends string | number>({ value, options, onPick, disabled }: { value: T; options: [T, string][]; onPick: (v: T) => void; disabled?: boolean }) {
  return (
    <div class="seg">
      {options.map(([v, label]) => (
        <button key={String(v)} class={v === value ? "on" : ""} disabled={disabled} onClick={() => { sfx.click(); onPick(v); }}>{label}</button>
      ))}
    </div>
  );
}

function OwnWords({ set, onClose }: { set: Settings; onClose: () => void }) {
  const [text, setText] = useState(set.own.join(", "));
  const [only, setOnly] = useState(set.ownOnly);
  // Counted as the room will take them: letters only, no doubles.
  const words = cleanOwn(text.split(/[,;\n]+/));
  return (
    <Modal title={t("own.title")} onClose={onClose}>
      <p class="hint">{t("own.hint")}</p>
      <textarea class="own" rows={6} value={text} maxLength={5200} placeholder={t("own.example")} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <label class="check">
        <input type="checkbox" checked={only && words.length >= 5} disabled={words.length < 5} onChange={(e) => setOnly((e.target as HTMLInputElement).checked)} />
        {t("own.only")}
      </label>
      <div class="pop-foot">
        <button class="btn primary" onClick={() => { send({ t: "set", s: { own: words, ownOnly: only && words.length >= 5 } }); onClose(); }}>
          {t("own.save", { n: words.length })}
        </button>
      </div>
    </Modal>
  );
}

function SettingsPanel({ v }: { v: View }) {
  const [own, setOwn] = useState(false);
  const host = v.host === v.me, s = v.set;
  const set = (patch: Partial<Settings>) => send({ t: "set", s: patch });
  const flip = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const p = plan(s.minutes, v.ps.length);
  return (
    <div class={`settings ${host ? "" : "ro"}`}>
      <h3>{t("set.title")} {!host && <small>{t("set.hostOnly", { name: app.who[v.host]?.name ?? "" })}</small>}</h3>
      <div class="field">
        <label>{t("set.lang")}</label>
        <Seg value={s.lang} disabled={!host} options={[["en", "English"], ["de", "Deutsch"]]} onPick={(lang) => set({ lang })} />
      </div>
      <div class="field">
        <label>{t("set.length")}</label>
        <Seg value={s.minutes} disabled={!host} options={[[10, t("set.min", { n: 10 })], [20, t("set.min", { n: 20 })], [30, t("set.min", { n: 30 })]]} onPick={(minutes) => set({ minutes })} />
        <small class="note">{t(p.rounds === 1 ? "set.plan1" : "set.plan", { rounds: p.rounds, secs: p.secs, min: Math.round(p.est / 60) })}</small>
      </div>
      <div class="field">
        <label>{t("set.topics")}</label>
        <div class="chips">
          {TOPICS.map((id) => (
            <button key={id} class={s.topics.includes(id) ? "on" : ""} disabled={!host || s.ownOnly} onClick={() => set({ topics: flip(s.topics, id) })}>{t(`topic.${id}` as Key)}</button>
          ))}
        </div>
      </div>
      <div class="field">
        <label>{t("set.levels")}</label>
        <div class="chips">
          {[1, 2, 3].map((lv) => (
            <button key={lv} class={s.levels.includes(lv) ? "on" : ""} disabled={!host || s.ownOnly} onClick={() => set({ levels: flip(s.levels, lv) })}>{t(`level.${lv}` as Key)}</button>
          ))}
        </div>
      </div>
      <div class="field">
        <label>{t("set.twists")}</label>
        <Seg value={s.twists} disabled={!host} options={[["off", t("set.twOff")], ["some", t("set.twSome")], ["all", t("set.twAll")]]} onPick={(twists) => set({ twists })} />
        <small class="note">{t("set.twNote")}</small>
      </div>
      <div class="field">
        <label>{t("set.own")}</label>
        <button class="btn small" disabled={!host} onClick={() => setOwn(true)}>
          <Icon n="pen" size={16} /> {s.own.length ? t("set.ownN", { n: s.own.length }) : t("set.ownAdd")}{s.ownOnly ? ` · ${t("set.ownOnly")}` : ""}
        </button>
      </div>
      {own && <OwnWords set={s} onClose={() => setOwn(false)} />}
    </div>
  );
}

/** Quick play with nobody else there: wait a little, then play alone until someone comes. */
function Waiting({ v }: { v: View }) {
  useTick(500);
  const alone = v.ps.length < 2;
  const [since] = useState(() => Date.now());
  const solo = () => { leave(); search(); app.screen = "solo"; touch(); };
  const wait = Math.max(0, 20 - Math.floor((Date.now() - since) / 1000));
  useEffect(() => { if (alone && wait === 0) solo(); }, [alone, wait]);
  if (!alone) {
    const left = v.until ? Math.max(0, Math.ceil((v.until - now()) / 1000)) : 0;
    return <div class="waiting"><h3>{t("quick.starts", { n: left })}</h3></div>;
  }
  return (
    <div class="waiting">
      <h3>{t("quick.looking")}</h3>
      <p class="hint">{t("quick.soloSoon", { n: wait })}</p>
      <button class="btn" onClick={solo}><Icon n="play" /> {t("quick.soloNow")}</button>
    </div>
  );
}

export function Lobby({ v, layout }: { v: View; layout: Layout }) {
  const a = useApp();
  const [menu, setMenu] = useState(false);
  const host = v.host === v.me;
  const link = `${location.origin}${location.pathname}?room=${v.code}`;
  const copy = () => { void navigator.clipboard?.writeText(link).then(() => toast(t("copied")), () => toast(link)); };
  return (
    <div class={`lobby ${layout.mode}`}>
      <div class="top">
        <button class="ib" onClick={leave} aria-label={t("menu.leave")}><Icon n="back" /></button>
        <div class="mid"><span class="say-top">{v.pub ? t("quick.title") : t("lobby.room", { code: v.code })}</span></div>
        <button class="ib" onClick={() => setMenu(true)} aria-label={t("menu.title")}><Icon n="dots" /></button>
      </div>
      <div class="lobby-main">
        <div class="card">
          <h3>{t("lobby.players", { n: v.ps.length, max: v.pub ? 8 : 16 })}</h3>
          <div class="faces">
            {v.ps.map((p) => (
              <div key={p.id} class={`facecard ${p.on ? "" : "off"}`}>
                <Avatar av={a.who[p.id]?.av ?? ""} size={56} plain={a.muted.has(p.id)} />
                <b>{a.who[p.id]?.name ?? "…"}</b>
                {p.id === v.host && !v.pub && <i class="badge crown"><Icon n="crown" size={13} /></i>}
              </div>
            ))}
          </div>
          {!v.pub && (
            <div class="invite">
              <button class="btn" onClick={copy}><Icon n="copy" /> {t("lobby.copy")}</button>
              <small class="note">{t("lobby.inviteHint", { code: v.code })}</small>
            </div>
          )}
          {v.pub ? <Waiting v={v} /> : host ? (
            <div class="startbox">
              <button class="btn primary big" disabled={v.ps.length < 2} onClick={() => { sfx.click(); send({ t: "start" }); }}><Icon n="play" /> {t("lobby.start")}</button>
              {v.ps.length < 2 && <small class="note">{t("lobby.needTwo")}</small>}
            </div>
          ) : <p class="hint">{t("lobby.waitHost", { name: a.who[v.host]?.name ?? "" })}</p>}
        </div>
        {!v.pub && <div class="card"><SettingsPanel v={v} /></div>}
        {v.pub && (
          <div class="card">
            <h3>{t("help.title")}</h3>
            <ul class="help">
              {([["pen", "help.draw"], ["chat", "help.guess"], ["clock", "help.fast"], ["bolt", "help.twist"]] as const).map(([icon, key]) => (
                <li key={key}><Icon n={icon} /> <span>{t(key)}</span></li>
              ))}
            </ul>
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
