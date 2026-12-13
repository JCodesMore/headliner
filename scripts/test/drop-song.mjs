// Drops a song onto the setlist card, shoots the soundcheck while Autochart writes the chart on the stage,
// then plays the new chart for a few seconds (muted). Run against a build (HL_URL) or the dev server.
//   node scripts/test/drop-song.mjs [file] [--size=1920,1080] [--prefix=u] [--seconds=8]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const file = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "../fretmap-testdata/audio/Jonathan Coulton - Shop Vac.mp3";
const [w, h] = arg("size", "1920,1080").split(",").map(Number);
const prefix = arg("prefix", "u"), seconds = Number(arg("seconds", 8));
const { page, browser } = await open({ fresh: true });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text().slice(0, 200)); });
await page.setViewportSize({ width: w, height: h });
const base = process.env.HL_URL || "http://127.0.0.1:5180/";
await page.goto(`${base}?autoplay#/`, { waitUntil: "load" });
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("headliner.settings.v1") || "{}"); s.volume = 0; localStorage.setItem("headliner.settings.v1", JSON.stringify(s)); });
await page.reload({ waitUntil: "load" });
await page.waitForSelector("[data-part]", { timeout: 20000 });
await page.waitForTimeout(600);
const t0 = Date.now();
await page.setInputFiles("input[type=file]", file);
for (const at of [2500, 9000, 20000]) {
  const wait = at - (Date.now() - t0);
  if (wait > 0) await page.waitForTimeout(wait);
  if (await page.$("#go")) break;
  console.log(await shot(page, `${prefix}-charting-${at / 1000}s.png`));
}
await page.waitForSelector("#go", { timeout: 600000 });
console.log("charted in", Date.now() - t0, "ms", JSON.stringify(await page.evaluate(() => window.__hl.lastJob || null)).slice(0, 300));
await page.waitForTimeout(500);
console.log(await shot(page, `${prefix}-ready.png`));
await page.click("#go");
await page.waitForFunction(() => window.__hl.run && window.__hl.run.started, null, { timeout: 30000 });
await page.waitForTimeout(seconds * 1000);
console.log(await shot(page, `${prefix}-playing.png`));
console.log(JSON.stringify(await page.evaluate(() => { const r = window.__hl.run; if (!r) return null; const s = r.stats; return { t: +r.time.toFixed(2), total: s.totalNotes, missed: s.notesMissed }; })));
await browser.close();
