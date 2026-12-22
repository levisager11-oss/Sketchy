# Sketchy

One draws, the others guess. A drawing game for [Toki](https://www.playtoki.app): rooms for up to
16 friends, quick games with other players, twist turns, a gallery of everything that was drawn,
draw challenges judged by the game's own eye for drawings (with a drawing of the day), drawings
shared on Toki, and a solo run in which you guess doodles against the clock. In English and German.

## The rules in short

- Everyone draws once per round. The drawer picks one of three words (easy, normal, hard; harder
  words give up to 50% more points) and has 45 to 90 seconds.
- The others type guesses. A right guess gives 60 to 300 points depending on the time left, plus
  40 for being first. Wrong guesses are shown to everyone; a guess that is one letter off is only
  answered with "close!". Letters of the word appear as time passes.
- The drawer gets the average of what the guessers got (those who didn't guess count as 0), half
  as much again on a twist turn, and up to 50 for thumbs up.
- Twist turns (about one in four; the host can turn them off or make every turn one): one single
  line, ink that runs out, ink that fades, mirrored strokes, only two colours.
- The host picks how long a game takes (10, 20 or 30 minutes); the game works out the rounds and
  the seconds per turn from the number of players (`src/shared/plan.ts`).
- Words: 600 in ten topics and three levels, in English and German (`src/shared/wordlist.ts`).
  The host can switch topics and levels off and add own words.
- Quick play ("Play now") puts up to 8 players of one language in a public room that starts by
  itself and plays game after game. Alone, you play the solo run until someone else comes.
- Solo run: doodles are drawn stroke by stroke, you type what they are. Fast answers and streaks
  give more points, a miss costs one of three lives.
- Draw challenges (since 2.0, the first button on the start screen leads straight into the next
  one): draw a word under a rule (no rule, 10 seconds, one line, three lines, mirrored, upside
  down, fading ink, little ink, straight lines, boxes and circles, blind). The clock starts with the
  first line. The game's matcher (below) looks at the drawing while it grows and shows the stars it
  would give; "Done" (or the end of the time) settles them. Stars: 3 when the word is the matcher's
  first thought, 2 in its first five, 1 in its first fifteen; rules that make drawing harder allow a
  place or two more (two rules together add up, at most three) (`starsFor` in `src/shared/challenges.ts`). Points (at most 1000): 700 for how
  sure the matcher is, up to 300 for time left when the word is its first thought.
- The path: six chapters of six challenges (`CHAPTERS`), opened by stars (0, 8, 18, 30, 44, 60 of
  108). The sixth, "Mixed rules", gives every challenge two rules (`rule` and `and`; `rulesFor` in
  `draw.tsx` merges them: the tools both leave, the fewer lines, one ink/fade twist, mirror and blind
  on top). In a chapter, a challenge opens when the one before has a star (or three tries). Progress
  is saved as `ch` (stars, best points and tries by challenge id), so keep the ids.
- The drawing of the day: one word and rule for everyone, seeded by the day number (UTC,
  `dailyPlan`), never the same word two days running. Its points go to a day list on Toki.
- Players' drawings: drawings from challenges and the player's own drawings from a room's gallery
  can be published on Toki (creations). The screen "Players' drawings" lists New, Friends and Mine;
  a drawing draws itself again, the player guesses the word, can draw it too (a challenge without
  stars for the path, published as a remix), report others' drawings or take their own down.

## How it is built

| Part | Where |
| --- | --- |
| Rules, words, drawing steps, text checks (shared by browser and server) | `src/shared/` |
| The matcher, the challenges and the drawing of the day, shared drawings as text | `src/shared/match.ts`, `challenges.ts`, `art.ts` |
| The challenge screens, the players' drawings screen | `src/client/draw.tsx`, `src/client/art.tsx` |
| The screens (Preact + Vite) | `src/client/` |
| Online rooms and the quick-play lobby (Cloudflare Worker + Durable Objects) | `server/worker.ts`, `wrangler.toml` |
| Doodles of the solo run, music, cover and screenshots | `public/` |
| Toki details (title, achievements, high-score lists) | `toki.json` |

```bash
npm install
npm run server:dev   # the room server on localhost:8787
npm run dev          # the game on localhost:5173
npm test
```

`npm run build` writes the game to `dist/`. The address of the room server is set in
`.env.production` (`VITE_SERVER`); `npm run server:deploy` puts the server on Cloudflare.

### A drawing

A drawing is a list of steps (`src/shared/draw.ts`): freehand strokes, lines, rectangles,
ellipses, fills and "wipe". The drawer's browser paints each step at once and sends it to the
room; the room checks it (also against the turn's twist), keeps it for latecomers and the gallery
and passes it on. Every browser paints on a sheet of the same size (1200 x 900), so a fill ends
at the same edges for everyone (`src/client/paint.ts`).

### The room server

One Durable Object per room code. It holds the room's state in memory and in its storage, so it
survives being put to sleep, and deletes everything when the last player has left. A second
object, the lobby, knows the open quick-play rooms, who is waiting for one, and who is locked out
of quick play for a while (voted out of a room, or reported by three players).

On Cloudflare's free plan this is good for roughly 80 to 100 games a day (the limit is the number
of messages a drawing sends). The paid Workers plan lifts that.

### The matcher

The draw challenges are judged on the device; no service is asked. A drawing's lines become a
small picture of where they run in which of four directions, on an 8 x 8 and a 4 x 4 grid
(`features` in `src/shared/match.ts`; position and size don't matter). A small network (320 inputs,
384 hidden, one output per doodle kind of the solo run) turns that into how likely each kind is.
Kinds that share an answer (a mug is also a cup) count as one. It was learned from about 600
doodles per kind of Google's Quick, Draw! dataset (CC BY 4.0) plus a turned, squeezed or mirrored
copy of each; on doodles it never saw, the right kind is its first thought 68% of the time and in
its first three 86% (more for the words the path uses). Its weights are `public/matcher.bin`
(8-bit, 214 KB), loaded when the first challenge opens. To make it again (needed after any change
to the doodle kinds in `src/shared/doodles.ts`):

```bash
node tools/matcher/fetch.mjs          # the doodles (about 100 MB, not kept in git)
npx vite-node tools/matcher/features.ts
python3 tools/matcher/train.py        # needs numpy; writes public/matcher.bin
```

### Recording mode

`?record=1&scene=<n>&seed=<number>` shows one scene playing by itself, for the daily promo videos
of toki-clips (its `RECORDING.md` is the contract). A room runs inside the page with four computer
players under the same rules as the room server (`RoomCore`); the player's own moves go through the
real screen (typing guesses, picking a word, drawing with pen and paint bucket). The computer
players draw doodles of the solo run and paint their closed parts (`src/client/record-art.ts`).
Scenes: 0 guessing (a whole round, ending on the podium), 1 drawing, 2 a twist turn (one line or
fading ink), 3 the solo run, 4 the podium and the gallery. The code is in `src/client/record.ts`
and is only loaded with that parameter.

## Safety

Quick play brings strangers together, so: names, guesses and chat go through a bad-word filter
(`src/shared/text.ts`); anyone can mute a player (their messages and their face disappear for
that player only); in public rooms players vote to remove someone (more than half of the others,
never one player alone) and can report; whoever is voted out or reported by three players is
locked out of quick play for 15 minutes to an hour. Own words only exist in private rooms.

Nothing is recorded: a room's drawings and messages are deleted with the room. The lock is kept
by the random id of the browser and by a hashed form of the internet address, and is deleted when
it ends.

## Doodles, music, pictures

- The doodles of the solo run are from Google's
  [Quick, Draw! dataset](https://github.com/googlecreativelab/quickdraw-dataset) (CC BY 4.0):
  12 per category, 224 categories, picked and packed by `node tools/doodles.mjs` (of the first
  few hundred doodles of a category it takes the most typical ones, which are the clearest).
  `src/shared/doodles.ts` has the answers that count for each, in both languages.
- The two music loops were made with ElevenLabs Music. The sound effects are made in the browser.
- The cover is drawn in the game's style (`tools/cover/cover.html`); the screenshots are a draw
  challenge (being drawn, its result, the path) and a real game played by scripted players.
  `node tools/shots.cjs` makes both again (needs Playwright, the game and the room server).

## Toki

- High scores: the points of a solo run go to the main list; the most doodles in one run, the
  best game with others, the number of games won, the stars of the draw challenges (`stars`) and
  the drawing of the day (`daily`, a day list) have their own lists.
- Creations: drawings are published with `toki.share` as text (`encodeArt` in `src/shared/art.ts`,
  under 100 000 characters: points are thinned until it fits) with a 480 x 360 JPEG. Drawings of
  others are checked step by step like the room checks them; their words go through the bad-word
  filter; names are only shown as text. "Publish" only shows when Toki says `ready`.
- Stats moments (`toki.event`, each counted once per player and day):

  | Name | When |
  | --- | --- |
  | `solo-start` | a solo run starts |
  | `solo-done` | a solo run ends |
  | `game-start` | a game with others starts |
  | `game-end` | a game with others ends |
  | `game-won` | the player won it |
  | `room-opened` | the player opened a room for friends |
  | `room-joined` | the player joined a room by code or invite link |
  | `challenge-start` | a draw challenge (or the drawing of the day) opens |
  | `challenge-done` | a challenge ends with at least one star |
  | `challenge-3-stars` | a challenge ends with three stars |
  | `chapter-2`, `chapter-3`, `chapter-4`, `chapter-5`, `chapter-6` | the stars open that chapter |
  | `path-done` | every challenge of the path has a star |
  | `daily-played` | the drawing of the day was finished |
  | `drawings-opened` | the players' drawings screen opens |
  | `drawing-guessed` | the player guessed another player's drawing |
  | `drawing-published` | the player published a drawing |
- Achievements: see `toki.json`.
- Play together: the game tells Toki its room code, reads `?room=CODE` from invite links and
  opens a room when Toki asks for one. Inside Toki it uses the player's Toki name.
- On a phone, Toki first shows the game in a small frame of about 390 x 291 (320 x 291 on the
  narrowest phones). The `(max-width: 560px) and (max-height: 440px)` rules in `style.css` and
  `layout.tiny` (`parts.tsx`) are for it: everything fits there. While guessing with the game's
  own keyboard, the keyboard spans the whole width under a smaller sheet (`.game.typing`,
  `.solo.ownkeys`).
- Pushes to `main` publish the game on Toki (`.github/workflows/toki.yml`).
