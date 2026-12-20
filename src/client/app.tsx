// The whole game: one of three screens, and what can lie over any of them.
import { ArtScreen } from "./art";
import { Draw, Path } from "./draw";
import { Ending, Gone } from "./ending";
import { Game } from "./game";
import { Home } from "./home";
import { t } from "./i18n";
import { Lobby } from "./lobby";
import { Icon, Layout, useLayout, useTick } from "./parts";
import { Solo } from "./solo";
import { acceptOffer, declineOffer, useApp } from "./state";

function Room({ layout }: { layout: Layout }) {
  const a = useApp(), v = a.view;
  if (a.fatal) return <Gone why={a.fatal} />;
  if (!v) return <div class="center"><p class="loading">{t("connecting")}</p></div>;
  return (
    <>
      {!a.online && <div class="banner">{t("reconnecting")}</div>}
      {v.phase === "lobby" ? <Lobby v={v} layout={layout} /> : v.phase === "end" ? <Ending v={v} layout={layout} /> : <Game v={v} layout={layout} />}
    </>
  );
}

/** Quick play found someone while the player was busy with the solo run. */
function Offer() {
  const a = useApp();
  useTick(500);
  if (!a.offer) return null;
  const left = Math.max(0, Math.ceil((a.offer.until - Date.now()) / 1000));
  return (
    <div class="offer">
      <b><Icon n="users" /> {t("offer.title")}</b>
      <span>{t("offer.text")}</span>
      <div class="row">
        <button class="btn primary" onClick={acceptOffer}>{t("offer.join")} ({left})</button>
        <button class="btn" onClick={declineOffer}>{t("offer.later")}</button>
      </div>
    </div>
  );
}

export function App() {
  const a = useApp();
  const layout = useLayout();
  return (
    <div class="app">
      {a.screen === "home" && <Home layout={layout} />}
      {a.screen === "solo" && <Solo layout={layout} />}
      {a.screen === "room" && <Room layout={layout} />}
      {a.screen === "path" && <Path layout={layout} />}
      {a.screen === "draw" && a.task && <Draw layout={layout} />}
      {a.screen === "art" && <ArtScreen layout={layout} />}
      <Offer />
      {a.toast && <div class="toast" role="status">{a.toast}</div>}
    </div>
  );
}
