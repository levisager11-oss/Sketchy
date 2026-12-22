// The start screen: who you are, and the ways to play.
import { useState } from "preact/hooks";
import { goodName } from "../shared/text";
import { Avatar, AvatarEditor, randomName } from "./avatar";
import { nextChallenge, starsOf, MAX_STARS } from "../shared/challenges";
import { openArt } from "./art";
import { startTask, wordOf } from "./draw";
import { GameMenu } from "./game";
import { lang, setLang, t } from "./i18n";
import { Icon, Layout, Modal } from "./parts";
import { sfx } from "./sound";
import { app, enter, openRoom, playNow, toast, touch, useApp } from "./state";
import { save, saved } from "./store";
import { inToki, toki } from "./toki";

function Logo() {
  return (
    <div class="logo" aria-label="Sketchy">
      <svg viewBox="0 0 300 96" role="img" aria-hidden="true">
        <text x="12" y="62" class="logo-text">Sketchy</text>
        <path class="logo-line" d="M14 78c40-7 74 6 112-1s80-9 124 2" />
        <g class="logo-pen" transform="translate(246 60) rotate(38)">
          <path d="M0 0l7-18h10l7 18z" fill="#f7c8a8" stroke="#22222a" stroke-width="2.5" stroke-linejoin="round" />
          <path d="M7-18h10v-46H7z" fill="#f5c518" stroke="#22222a" stroke-width="2.5" stroke-linejoin="round" />
          <path d="M7-64h10v-9a5 5 0 00-10 0z" fill="#e667a8" stroke="#22222a" stroke-width="2.5" stroke-linejoin="round" />
          <path d="M9.5-5l2.5 5 2.5-5z" fill="#22222a" />
        </g>
      </svg>
    </div>
  );
}

export function Help({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ["pen", t("help.draw")], ["chat", t("help.guess")], ["clock", t("help.fast")], ["bolt", t("help.twist")],
    ["up", t("help.like")], ["users", t("help.rooms")], ["star", t("help.challenges")], ["heart", t("help.solo")], ["eye", t("help.art")],
  ];
  return (
    <Modal title={t("help.title")} onClose={onClose}>
      <ul class="help">{rows.map(([icon, text]) => <li key={icon}><Icon n={icon} /> <span>{text}</span></li>)}</ul>
    </Modal>
  );
}

function About({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={t("about.title")} onClose={onClose}>
      <div class="about">
        <p>{t("about.safe")}</p>
        <p>{t("about.data")}</p>
        <p>{t("about.doodles")} <a href="https://github.com/googlecreativelab/quickdraw-dataset" target="_blank" rel="noopener">Quick, Draw! Dataset</a> (Google, CC BY 4.0).</p>
        <p>{t("about.music")}</p>
      </div>
    </Modal>
  );
}

export function Home({ layout }: { layout: Layout }) {
  const a = useApp();
  const [code, setCode] = useState("");
  const [pop, setPop] = useState<"" | "avatar" | "help" | "about" | "menu">("");
  const [hint] = useState(randomName);
  const stars = starsOf(saved.ch);
  const name = (raw: string) => { save({ name: raw.slice(0, 16), nameOwn: raw.trim() !== "" }); touch(); };
  /** Before going anywhere with others: a name that is fit to be seen. */
  const ready = (): boolean => {
    const n = goodName(saved.name);
    if (saved.name.trim() && !n) { toast(t("home.badName")); return false; }
    if (!n) save({ name: hint });
    sfx.click();
    return true;
  };
  const join = () => {
    const c = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(c)) { toast(t("home.badCode")); return; }
    if (ready()) enter(c);
  };
  return (
    <div class={`home ${layout.mode} ${layout.tiny ? "tiny" : ""}`}>
      <div class="home-top">
        <div class="seg small">
          <button class={lang() === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
          <button class={lang() === "de" ? "on" : ""} onClick={() => setLang("de")}>DE</button>
        </div>
        <span class="gap" />
        <button class="ib" onClick={() => setPop("help")} aria-label={t("help.title")}><Icon n="help" /></button>
        <button class="ib" onClick={() => setPop("menu")} aria-label={t("menu.title")}><Icon n={saved.sfx ? "sound" : "mute"} /></button>
      </div>
      <div class="home-body">
        <div class="home-head">
          <Logo />
          <p class="tagline">{t("home.tagline")}</p>
          {layout.tiny && inToki && <p class="tiny-hint"><Icon n="expand" size={18} /> {t("home.tiny")}</p>}
        </div>
        <div class="card me-card">
          <button class="av-btn" onClick={() => setPop("avatar")} aria-label={t("av.title")}>
            <Avatar av={saved.av} size={72} />
            <i class="badge pen"><Icon n="pen" size={14} /></i>
          </button>
          <label class="namefield">
            <span>{t("home.name")}</span>
            <input value={saved.name} maxLength={16} placeholder={hint} autocomplete="off" spellcheck={false} onInput={(e) => name((e.target as HTMLInputElement).value)} />
          </label>
        </div>
        <div class="home-play">
          <button class="btn primary big" onClick={() => { sfx.click(); startTask(nextChallenge(saved.ch)); }}>
            <Icon n="pen" /> <span><b>{t("home.draw")}</b><small>{stars > 0 ? t("home.drawNext", { word: wordOf(nextChallenge(saved.ch).cat), stars, max: MAX_STARS }) : t("home.drawFirst")}</small></span>
          </button>
          <button class="btn big" disabled={a.busy} onClick={() => { if (ready()) void playNow(); }}>
            <Icon n="bolt" /> <span><b>{t("home.quick")}</b><small>{t("home.quickSub")}</small></span>
          </button>
          <button class="btn big" onClick={() => { if (ready()) openRoom(); }}>
            <Icon n="users" /> <span><b>{t("home.room")}</b><small>{t("home.roomSub")}</small></span>
          </button>
          <button class="btn big" onClick={() => { sfx.click(); app.screen = "solo"; touch(); }}>
            <Icon n="heart" /> <span><b>{t("home.solo")}</b><small>{t("home.soloSub")}</small></span>
          </button>
          {toki.shareState !== "off" && (
            <button class="btn big art-btn" onClick={() => { sfx.click(); openArt("home"); }}>
              <Icon n="eye" /> <span><b>{t("home.art")}</b><small>{t("home.artSub")}</small></span>
            </button>
          )}
          <form class="joinrow" onSubmit={(e) => { e.preventDefault(); join(); }}>
            <input value={code} maxLength={8} placeholder={t("home.code")} autocomplete="off" autocapitalize="characters" spellcheck={false} onInput={(e) => setCode((e.target as HTMLInputElement).value.toUpperCase())} />
            <button class="btn" aria-label={t("home.join")}><Icon n="play" /><span>{t("home.join")}</span></button>
          </form>
        </div>
        <div class="home-foot">
          {saved.games > 0 || saved.soloBest > 0 ? <span>{t("home.stats", { wins: saved.wins, games: saved.games, best: saved.soloBest })}</span> : <span />}
          <button class="link" onClick={() => setPop("about")}>{t("about.title")}</button>
        </div>
      </div>
      {pop === "avatar" && <AvatarEditor av={saved.av} onClose={() => setPop("")} onDone={(av) => { save({ av }); setPop(""); touch(); }} />}
      {pop === "help" && <Help onClose={() => setPop("")} />}
      {pop === "about" && <About onClose={() => setPop("")} />}
      {pop === "menu" && <GameMenu v={null} onClose={() => setPop("")} />}
    </div>
  );
}
