// Plays the first sample with perfect keys and takes pictures of the play screen's moments:
// a hit, a call-out, star power, the count-in after a pause.   node scripts/test/look.mjs [--size=1440,900] [--tag=d]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const tag = arg("tag", "d"), wait = Number(arg("wait", 34));
const { page } = await open();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
const [w, h] = arg("size", "1440,900").split(",").map(Number);
await page.setViewportSize({ width: w, height: h });
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("headliner.settings.v1") || "{}"); s.keyMode = "easy"; localStorage.setItem("headliner.settings.v1", JSON.stringify(s)); });
await page.reload();
await page.waitForSelector("#go, #now", { timeout: 20000 });
if (await page.$("#go")) { await page.click("[data-part=guitar]"); await page.click("[data-level=medium]"); await page.click("#go"); } else await page.click("#now");
await page.waitForFunction(() => window.__hl.run && window.__hl.run.started && window.__hl.startMs > 0, null, { timeout: 30000 });
await page.evaluate(() => {
  const run = window.__hl.run, notes = run.session.notes, CODES = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG"];
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  let i = 0; const ups = []; window.__frames = 0;
  const tick = () => {
    if (window.__hl.run !== run) return;
    window.__frames++;
    const t = run.time;
    while (ups.length && ups[0].at <= t) key("keyup", ups.shift().code);
    while (i < notes.length && notes[i].time <= t + 0.004) {
      const n = notes[i++], codes = n.frets.map((f) => CODES[f]);
      if (!codes.length) { key("keydown", "Enter"); key("keyup", "Enter"); } else codes.forEach((c) => key("keydown", c));
      for (const c of codes) ups.push({ at: Math.max(n.time + 0.07, n.endTime - 0.01), code: c });
      ups.sort((a, b) => a.at - b.at);
    }
    requestAnimationFrame(tick);
  };
  tick();
});
const stats = () => page.evaluate(() => { const r = window.__hl.run, s = r.stats; return { t: +r.time.toFixed(2), score: s.score, combo: s.combo, hit: s.notesHit, missed: s.notesMissed, mult: s.multiplier, paused: r.paused }; });
await page.waitForTimeout(wait * 1000);
const f0 = await page.evaluate(() => window.__frames); await page.waitForTimeout(3000);
console.log("fps", Math.round(((await page.evaluate(() => window.__frames)) - f0) / 3));
console.log(await shot(page, `look-${tag}-1-play`), JSON.stringify(await stats()));
await page.evaluate(() => window.__hl.run.highway.callout("100 NOTE STREAK!"));
await page.waitForTimeout(500);
console.log(await shot(page, `look-${tag}-2-callout`));
await page.evaluate(() => { const sp = window.__hl.run.session.stats.starPower; window.__hl.run.highway.forceStar = true; window.__hl.run.highway.callout("STAR POWER READY", "#58e6ff"); });
await page.waitForTimeout(350);
console.log(await shot(page, `look-${tag}-3-star`)); await page.evaluate(() => { window.__hl.run.highway.forceStar = false; });
await page.keyboard.press("Escape");
await page.waitForTimeout(400);
const a = await stats();
await page.keyboard.press("Escape");
await page.waitForTimeout(900);
console.log(await shot(page, `look-${tag}-4-count`));
const mid = await stats();
await page.waitForTimeout(3000);
const b = await stats();
console.log("times", a.t, mid.t, b.t); console.log("pause held:", a.paused, "| count-in holds time:", Math.abs(mid.t - a.t) < 0.05, "| resumed:", b.t > a.t + 0.5 && !b.paused, JSON.stringify(b));
process.exit(0);
