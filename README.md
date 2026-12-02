# Sketchy

One draws, the others guess. A drawing game for [Toki](https://www.playtoki.app): rooms for up to
16 friends, quick games with other players, twist turns, a gallery of everything that was drawn,
and a solo run in which you guess doodles against the clock. In English and German.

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

## How it is built

| Part | Where |
| --- | --- |
| Rules, words, drawing steps, text checks (shared by browser and server) | `src/shared/` |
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
- The cover is drawn in the game's style (`tools/cover/cover.html`); the screenshots are real
  games played by scripted players. `node tools/shots.cjs` makes both again (needs Playwright).

## Toki

- High scores: the points of a solo run go to the main list; the most doodles in one run, the
  best game with others and the number of games won have their own lists.
- Achievements: see `toki.json`.
- Play together: the game tells Toki its room code, reads `?room=CODE` from invite links and
  opens a room when Toki asks for one. Inside Toki it uses the player's Toki name.
- Pushes to `main` publish the game on Toki (`.github/workflows/toki.yml`).
