// Writes the sample songs' charts ahead of time, with the game's own chart maker, so a sample plays at once.
//   node scripts/make-samples.mjs            (the dev server must be running; uses a muted headless Chrome)
// Each sample's audio is public/samples/<id>/song.mp3; the charts are made from exactly that file.
// Output: public/samples/<id>/charts.json and public/samples/index.json.
import fs from "node:fs";
import path from "node:path";
import { open } from "./test/chrome.mjs";

const SAMPLES = [
  { id: "fake-it", title: "Fake It", artist: "Brad Sucks", cover: "cover-fakeit.webp",
    credit: { text: "From the album I Don't Know What I'm Doing.", license: "CC BY-SA 3.0", url: "https://creativecommons.org/licenses/by-sa/3.0/", source: "https://www.bradsucks.net/" } },
  { id: "shop-vac", title: "Shop Vac", artist: "Jonathan Coulton", cover: "cover-shopvac.webp",
    credit: { text: "From Thing a Week Two.", license: "CC BY-NC 3.0", url: "https://creativecommons.org/licenses/by-nc/3.0/", source: "https://www.jonathancoulton.com/" } },
  { id: "one-million", title: "1,000,000", artist: "Nine Inch Nails", cover: "cover-million.webp",
    credit: { text: "From the album The Slip. Shared unchanged for non-commercial use; its charts carry the same licence.", license: "CC BY-NC-SA 3.0 US", url: "https://creativecommons.org/licenses/by-nc-sa/3.0/us/", source: "https://www.nin.com/" } },
];
const PARTS = (process.env.HL_PARTS || "guitar,bass").split(",");
const LEVELS = ["easy", "medium", "hard", "expert"];
const base = process.env.HL_URL || "http://127.0.0.1:5180/";
const dir = path.resolve("public/samples");

const { page, browser } = await open({ url: base, fresh: true });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
const index = [];
const before = fs.existsSync(path.join(dir, "index.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")) : [];
for (const s of SAMPLES) {
  const file = path.join(dir, s.id, "song.mp3");
  const out = path.join(dir, s.id, "charts.json");
  const charts = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
  // a sample whose charts are all written is left as it is (HL_REDO=1 writes them again)
  const old = before.find((b) => b.id === s.id);
  if (old && !process.env.HL_REDO && PARTS.every((p) => LEVELS.every((l) => charts[`${p}:${l}`]))) { index.push({ ...old, title: s.title, artist: s.artist, cover: s.cover, credit: s.credit }); continue; }
  await page.goto(base + "#/", { waitUntil: "load" });
  await page.waitForSelector("input[type=file]", { state: "attached" });
  await page.setInputFiles("input[type=file]", file);
  await page.waitForFunction(() => location.hash.startsWith("#/song/u-"));
  const songId = await page.evaluate(() => decodeURIComponent(location.hash.slice(7)));
  let duration = 0;
  for (const part of PARTS) for (const level of LEVELS) {
    const key = `${part}:${level}`;
    const t0 = Date.now();
    const made = await page.evaluate(([id, p, l]) => window.__hl.make(id, p, l), [songId, part, level]);
    duration = made.duration;
    if (!index.length && level === "easy") console.log("stems:", await page.evaluate(() => Object.keys(window.__hl.job().levels).join(",")));
    // the song is credited to its artist; the chart's own header keeps Autochart as its writer
    charts[key] = made.text.replace(/Name = ".*?"/, `Name = "${s.title}"`).replace(/Artist = ".*?"/, `Artist = "${s.artist}"`);
    console.log(s.id, key, `${((Date.now() - t0) / 1000).toFixed(1)}s`, (made.text.match(/ = N /g) || []).length, "note lines");
    fs.writeFileSync(out, JSON.stringify(charts));
  }
  await page.evaluate((id) => window.__hl.remove(id), songId);
  index.push({ id: s.id, title: s.title, artist: s.artist, cover: s.cover, duration: Math.round(duration * 10) / 10, audioUrl: `samples/${s.id}/song.mp3`, chartsUrl: `samples/${s.id}/charts.json`, credit: s.credit });
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify(index, null, 1));
}
await browser.close();
console.log("done");
