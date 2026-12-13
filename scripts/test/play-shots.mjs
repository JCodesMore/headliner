// Plays a sample song from the setlist with real key events (muted, headless), fires star power when it is
// ready, takes screenshots at given song times, measures the frame rate, and reports the judge's numbers.
//   node scripts/test/play-shots.mjs [--song=fake-it] [--part=guitar] [--level=expert] [--at=20,40] [--seconds=0 (whole song)]
//     [--size=1920,1080] [--prefix=p] [--mobile] [--skip=0]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const flag = (k) => process.argv.includes(`--${k}`);
const [w, h] = arg("size", "1920,1080").split(",").map(Number);
const part = arg("part", "guitar"), level = arg("level", "expert"), song = arg("song", "fake-it"), prefix = arg("prefix", "p");
const at = arg("at", "").split(",").filter(Boolean).map(Number), seconds = Number(arg("seconds", 0)), skip = Number(arg("skip", 0));
const { page, browser } = await open();
page.on("pageerror", (e) => console.log("[pageerror]", String(e.stack || e).slice(0, 700)));
page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text().slice(0, 200)); });
await page.setViewportSize({ width: w, height: h });
const base = process.env.HL_URL || "http://127.0.0.1:5180/";
await page.goto(`${base}?autoplay#/song/${song}`, { waitUntil: "load" });
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("headliner.settings.v1") || "{}"); s.volume = 0; s.keyMode = "easy"; localStorage.setItem("headliner.settings.v1", JSON.stringify(s)); });
await page.reload({ waitUntil: "load" });
await page.waitForSelector(`[data-part=${part}]`, { timeout: 20000 });
await page.click(`[data-part=${part}]`);
await page.click(`[data-level=${level}]`);
if (at.includes(0)) console.log(await shot(page, `${prefix}-chosen.png`));
if (await page.$("#write")) {
  const t0 = Date.now();
  await page.click("#write");
  await page.waitForTimeout(2500);
  console.log(await shot(page, `${prefix}-charting.png`));
  await page.waitForSelector("#go", { timeout: 600000 });
  console.log("charted in", Date.now() - t0, "ms");
}
await page.waitForSelector("#go", { timeout: 20000 });
await page.click("#go");
await page.waitForFunction(() => window.__hl.run && window.__hl.run.started && window.__hl.startMs > 0, null, { timeout: 30000 });
console.log("start took", await page.evaluate(() => window.__hl.startMs), "ms");
await page.evaluate(({ part, skip }) => {
  const run = window.__hl.run, notes = run.session.notes, drums = part === "drums";
  const CODES = drums ? { kick: "Space", 0: "KeyS", 1: "KeyD", 2: "KeyF", 3: "KeyG" } : ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG"];
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  let i = 0, spAt = 0; const ups = [];
  window.__fired = 0;
  const tick = () => {
    if (window.__hl.run !== run) return;
    const t = run.time;
    while (ups.length && ups[0].at <= t) { const u = ups.shift(); key("keyup", u.code); }
    while (i < notes.length && notes[i].time <= t + 0.004) {
      const n = notes[i++];
      if (skip && i % skip === 0) continue;
      const codes = drums ? [...(n.kick ? [CODES.kick] : []), ...n.frets.map((f) => CODES[f])] : n.frets.map((f) => CODES[f]);
      const release = drums ? n.time + 0.05 : Math.max(n.time + 0.07, n.endTime - 0.01);
      if (!codes.length) { key("keydown", "Enter"); key("keyup", "Enter"); }
      codes.forEach((c) => key("keydown", c));
      for (const c of codes) ups.push({ at: release, code: c });
      ups.sort((a, b) => a.at - b.at);
    }
    const sp = run.session.stats.starPower;
    if (!drums && sp.ready && !sp.active && performance.now() - spAt > 1000) { spAt = performance.now(); window.__fired++; window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true })); setTimeout(() => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " ", bubbles: true })), 40); }
    requestAnimationFrame(tick);
  };
  tick();
}, { part, skip });
const stats = () => page.evaluate(() => { const r = window.__hl.run; if (!r) return null; const s = r.stats; return { t: +r.time.toFixed(2), score: Math.round(s.score), combo: s.combo, hit: s.notesHit, missed: s.notesMissed, overstrums: s.overstrums, total: s.totalNotes, mult: s.multiplier, sp: s.starPower.active, spFired: window.__fired }; });
const fpsOver = (ms) => page.evaluate(async (ms) => { const s = window.__hl.stage, f0 = s.frames, t0 = performance.now(); await new Promise((r) => setTimeout(r, ms)); return Math.round(((s.frames - f0) * 1000) / (performance.now() - t0)); }, ms);
const spShot = flag("spshot");
for (const t of at.filter((x) => x > 0)) {
  await page.waitForFunction((t) => !window.__hl.run || window.__hl.run.time >= t, t, { timeout: 400000 });
  console.log(await shot(page, `${prefix}-t${t}.png`), JSON.stringify(await stats()));
}
if (spShot) {
  await page.waitForFunction(() => !window.__hl.run || window.__hl.run.stats.starPower.active, null, { timeout: 400000 });
  await page.waitForTimeout(700);
  console.log(await shot(page, `${prefix}-starpower.png`), JSON.stringify(await stats()));
}
console.log("play fps", await fpsOver(3000));
if (seconds) { await page.waitForTimeout(seconds * 1000); console.log(JSON.stringify(await stats())); }
else {
  let last = null;
  while (await page.evaluate(() => !!window.__hl.run)) { last = await stats() || last; await page.waitForTimeout(2000); }
  console.log("final", JSON.stringify(last));
  await page.waitForTimeout(1200);
  console.log("result", JSON.stringify(await page.evaluate(() => window.__hl.result)));
  console.log(await shot(page, `${prefix}-results.png`));
  if (flag("back")) { await page.click("#continue"); await page.waitForTimeout(1500); console.log(await shot(page, `${prefix}-back-home.png`)); }
}
await browser.close();
