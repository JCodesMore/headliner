// A first visit, timed, against the built site and the real model host, in a browser profile that has never
// seen the game. Set HL_URL (the built site), HL_PORT and HL_PROFILE (a new folder) before running.
//   node scripts/test/firstvisit.mjs <song file> [tag]
import { open, shot } from "./chrome.mjs";
const base = process.env.HL_URL || "http://127.0.0.1:5181/";
const file = process.argv[2], tag = process.argv[3] || "first";
const { page, browser } = await open({ url: base, fresh: true });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(base + "#/", { waitUntil: "load" });
await page.waitForSelector(".logo");
await page.waitForTimeout(1500);
const load = await page.evaluate(() => {
  const nav = performance.getEntriesByType("navigation")[0];
  const res = performance.getEntriesByType("resource");
  return { loadMs: Math.round(nav.loadEventEnd), files: res.length + 1, kB: Math.round((nav.transferSize + res.reduce((n, r) => n + r.transferSize, 0)) / 1024), crossOriginIsolated, gpu: Boolean(navigator.gpu) };
});
console.log("home", JSON.stringify(load));
const t0 = Date.now();
await page.setInputFiles("input[type=file]", file);
const marks = {};
const mark = (k) => { if (!(k in marks)) { marks[k] = Math.round((Date.now() - t0) / 100) / 10; console.log(k, marks[k] + "s"); } };
let shots = 0, lastShot = 0;
for (;;) {
  const j = await page.evaluate(() => { const j = window.__hl.job(); return j && { phase: j.phase, gearDone: j.gearDone, gearTotal: j.gearTotal, gearLoaded: j.gearLoaded, stems: Object.keys(j.levels).length, splitDone: j.splitDone, beatDone: j.beatDone, notes: j.notes.size, error: j.error, device: j.device }; });
  if (j) {
    if (j.gearTotal && !marks.gearMB) { marks.gearMB = Math.round(j.gearTotal / 1048576); console.log("to fetch", marks.gearMB, "MB"); }
    if (j.stems) mark("first instrument sound on screen");
    if (j.splitDone) mark("band split");
    if (j.gearDone) mark("all model files in");
    if (j.beatDone) mark("beat found");
    if (j.notes) mark("first notes on screen");
    if (j.phase === "done") { mark("chart ready"); break; }
    if (j.phase === "error") { console.log("ERROR", j.error); break; }
    if (Date.now() - lastShot > 20000 && shots < 6) { lastShot = Date.now(); await shot(page, `${tag}-soundcheck-${++shots}`); console.log("  ", j.phase, Math.round(j.gearLoaded / 1048576), "MB", j.device); }
  }
  await page.waitForTimeout(250);
}
await page.waitForSelector("#go", { timeout: 20000 });
await shot(page, `${tag}-ready`);
console.log(JSON.stringify(await page.evaluate(() => window.__hl.lastJob)));
await browser.close();
