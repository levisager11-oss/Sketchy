// Makes the pictures Toki shows for the game: the cover (from tools/cover/cover.html) and four
// screenshots: draw challenges (1, 2 and the path, 4) and a real game (3), played here by scripted
// players who draw doodles from the solo set.
// Run with the game and the room server running locally:
//   npm run server:dev   and   npm run dev   then   node tools/shots.cjs
// Needs Playwright (npm i -D playwright) and Python with Pillow for the WebP files.
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const { readFileSync, mkdirSync } = require("node:fs");
const path = require("node:path");

const GAME = process.env.GAME || "http://127.0.0.1:5173/";
const root = path.join(__dirname, "..");
const tmp = path.join(root, "node_modules", ".shots");
mkdirSync(tmp, { recursive: true });
mkdirSync(path.join(root, "public", "shots"), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WORDS = ["cat", "lighthouse", "snowman", "sailboat", "bicycle", "house", "butterfly", "umbrella"];
// Which of the packed doodles of each word looks best, and a colour for all but its first stroke.
const PICK = {
  cat: [2, "#f08a24"], lighthouse: [6, "#e5484d"], snowman: [6, "#3b6fd4"], sailboat: [5, "#3b6fd4"],
  bicycle: [1, "#3fa66a"], house: [5, "#e5484d"], butterfly: [8, "#8e4ec6"], umbrella: [4, "#e5484d"],
  crown: [0, "#f08a24"],
};

function unpack(text) {
  return text.split(" ").filter(Boolean).map((part) => {
    const p = [];
    for (let i = 0; i < part.length; i++) { const c = part.charCodeAt(i); p.push((c - 35 - (c > 92 ? 1 : 0)) / 90); }
    return p;
  });
}

let browser;
async function player(name, size = { width: 1280, height: 720 }) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: size.width >= 1280 ? 1.5 : 1, locale: "en-US" });
  const page = await ctx.newPage();
  await page.goto(GAME);
  await page.fill(".namefield input", name);
  page.who = name;
  return page;
}

/** Draws a doodle on the sheet with the mouse, as a player would. */
async function draw(page, word) {
  const [index, colour] = PICK[word] || [0, "#3b6fd4"];
  const list = JSON.parse(readFileSync(path.join(root, "public", "doodles", `${word}.json`), "utf8"));
  const strokes = unpack(list[index % list.length]);
  const box = await page.locator(".paper .over").boundingBox();
  const side = box.height * 0.82, ox = box.x + (box.width - side) / 2, oy = box.y + (box.height - side) / 2;
  for (let s = 0; s < strokes.length; s++) {
    if (s === 0 || s === 1) {
      // On smaller windows the colours sit behind the colour button.
      if (await page.locator(".toolbar.compact").count()) await page.locator('.tb[aria-label="Colour"]').click();
      await page.locator(`.sw[aria-label="${s === 1 ? colour : "#22222a"}"]`).first().click();
    }
    const p = strokes[s];
    await page.mouse.move(ox + p[0] * side, oy + p[1] * side);
    await page.mouse.down();
    for (let i = 2; i < p.length; i += 2) await page.mouse.move(ox + p[i] * side, oy + p[i + 1] * side, { steps: 3 });
    await page.mouse.up();
  }
}

async function say(page, text) { await page.fill(".say input", text); await page.press(".say input", "Enter"); }
const save = async (page, n) => {
  const png = path.join(tmp, `${n}.png`);
  await page.screenshot({ path: png });
  execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').resize((1280, 720), Image.LANCZOS).save(sys.argv[2], 'WEBP', quality=88, method=6)", png, path.join(root, "public", "shots", `${n}.webp`)]);
  console.log(`shots/${n}.webp`);
};

(async () => {
  browser = await chromium.launch();

  // The cover.
  const c = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await c.goto("file://" + path.join(root, "tools", "cover", "cover.html"));
  await sleep(600);
  const coverPng = path.join(tmp, "cover.png");
  await c.screenshot({ path: coverPng });
  execFileSync("python3", ["-c", "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], 'JPEG', quality=90, optimize=True)", coverPng, path.join(root, "public", "cover.jpg")]);
  console.log("cover.jpg");
  await c.close();

  // A game of five with words we have doodles for.
  const mia = await player("Mia");
  await mia.click("text=Open a room");
  await mia.waitForSelector(".lobby");
  const code = (await mia.textContent(".lobby .say-top")).replace("Room ", "").trim();
  const others = [];
  for (const name of ["Jonas", "Lea", "Ben", "Sofia"]) {
    const p = await player(name, { width: 1000, height: 640 });
    await p.fill(".joinrow input", code); await p.click(".joinrow .btn"); await p.waitForSelector(".lobby");
    others.push(p);
  }
  await mia.click("text=Add your own words");
  await mia.fill("textarea.own", WORDS.join(", "));
  await mia.check(".check input");
  await mia.click(".pop-foot .btn.primary");
  await mia.click("text=10 min"); await mia.click("text=Off");
  await sleep(300);
  await mia.click("text=Start the game");
  const all = [mia, ...others];
  const wrong = {
    cat: ["dog", "tiger", "a lion?"], lighthouse: ["tower", "rocket", "candle"], snowman: ["ghost", "bear", "penguin"],
    sailboat: ["ship", "shark fin", "tent"], bicycle: ["glasses", "motorbike", "scooter"], house: ["barn", "tent", "church"],
    butterfly: ["bow tie", "moth", "flower"], umbrella: ["mushroom", "parachute", "jellyfish"],
  };
  let shot1 = false;
  for (let turn = 0; turn < 5; turn++) {
    await Promise.race(all.map((p) => p.waitForSelector(".choices", { timeout: 30000 })));
    let d = mia;
    for (const p of all) if (await p.locator(".choices").count()) d = p;
    await d.locator(".choice").first().click();
    await d.waitForSelector(".toolbar");
    const word = (await d.locator(".top .word").innerText()).replace(/^Draw\s*/i, "").trim();
    const guessers = all.filter((p) => p !== d);
    await draw(d, word);
    await say(guessers[guessers.length - 1], wrong[word][0]); await sleep(150);
    await say(guessers[guessers.length - 2], wrong[word][1]); await sleep(150);
    await guessers[guessers.length - 1].locator(".lk").first().click();
    await guessers[guessers.length - 2].locator(".lk").first().click();
    if (turn % 2 === 0) await guessers[0].locator(".lk").first().click();
    await say(guessers[guessers.length - 1], word); await sleep(200);
    await say(guessers[guessers.length - 3], wrong[word][2]); await sleep(400);
    // A game with others: Mia still guessing while a friend draws.
    if (d !== mia && turn >= 1 && !shot1) { shot1 = true; await save(mia, 3); }
    for (const p of guessers) if (await p.locator(".say input").count()) await say(p, word).catch(() => {});
    await sleep(500);
  }
  for (const p of all) await p.context().close();

  // Draw challenges: chapter one done, chapter two under way.
  const ch = await player("Mia");
  await ch.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("sketchy:v1") || "{}");
    s.ch = { "1-1": { s: 3, p: 954, n: 1 }, "1-2": { s: 3, p: 902, n: 2 }, "1-3": { s: 2, p: 611, n: 1 }, "1-4": { s: 3, p: 870, n: 1 },
      "1-5": { s: 2, p: 540, n: 3 }, "2-1": { s: 3, p: 930, n: 1 }, "2-2": { s: 1, p: 210, n: 1 }, "2-3": { s: 3, p: 860, n: 1 } };
    localStorage.setItem("sketchy:v1", JSON.stringify(s));
  });
  await ch.reload();
  await ch.click(".home-play .btn.primary");
  await ch.waitForSelector(".paper.mine .over");
  await sleep(800);
  await draw(ch, "crown");
  await sleep(900);
  await save(ch, 1);
  await ch.click(".meter .btn.primary");
  await sleep(2600);
  await save(ch, 2);
  await ch.click("text=All challenges");
  await ch.waitForSelector(".path-main");
  await sleep(500);
  await save(ch, 4);
  await browser.close();
})().catch(async (e) => { console.error(e); await browser?.close(); process.exit(1); });
