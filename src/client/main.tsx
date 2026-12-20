import { render } from "preact";
import "@fontsource/patrick-hand/400.css";
import "@fontsource/shantell-sans/700.css";
import "./style.css";
import { App } from "./app";
import { randomAvatar, randomName } from "./avatar";
import { lang } from "./i18n";
import { app, enter, openRoom, send, touch } from "./state";
import { watchSafeArea } from "./safe";
import { save, saved } from "./store";
import { openArt } from "./art";
import { inviteCode, toki } from "./toki";

document.documentElement.lang = lang();
watchSafeArea();
// Everyone starts with a face, so a room is never a row of blanks.
if (!saved.av) save({ av: randomAvatar() });

// Inside Toki the player's Toki name is used, unless they typed another one here.
toki.onName((name) => {
  if (saved.nameOwn || saved.name === name) return;
  save({ name: name.slice(0, 16) });
  if (app.screen === "room") send({ t: "me", name: saved.name, av: saved.av });
  touch();
});
// "Invite friends" on Toki before a room is open: open one.
toki.onHost(() => {
  if (app.screen === "room" && !app.fatal) return;
  if (!saved.name) save({ name: toki.name || randomName() });
  openRoom();
});

// Drawings on Toki: "Publish" shows once Toki says the player can, and a drawing opened on
// Toki's page opens here.
toki.onShare(() => touch());
toki.onCreation((id) => {
  if (app.screen === "room" && !app.fatal) return;
  openArt(app.screen === "path" ? "path" : "home", id);
});

render(<App />, document.getElementById("app")!);

// Recording mode (?record=1): a scene that plays by itself, for promo videos. Its code is only
// loaded then.
const code = inviteCode();
if (new URLSearchParams(location.search).has("record")) void import("./record").then((m) => m.start());
// An invite link (?room=CODE) leads straight into the room.
else if (code) {
  if (!saved.name) save({ name: toki.name || randomName() });
  enter(code);
}
