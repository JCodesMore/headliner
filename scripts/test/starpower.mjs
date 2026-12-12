// Plays the first sample with perfect keys, fires star power with the key as soon as it is ready, and takes a picture.
//   node scripts/test/starpower.mjs [--size=1440,900] [--max=150]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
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
  let i = 0; const ups = [];
  const tick = () => {
    if (window.__hl.run !== run) return;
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
const sp = () => page.evaluate(() => { const r = window.__hl.run, s = r.stats; return { t: +r.time.toFixed(1), ready: !!s.starPower.ready, active: !!s.starPower.active, amount: +s.starPower.amount.toFixed(2), mult: s.multiplier, hit: s.notesHit, missed: s.notesMissed, stars: s.stars }; });
const max = Number(arg("max", 150));
let st;
for (let i = 0; i < max * 2; i++) { st = await sp(); if (st.ready) break; await page.waitForTimeout(500); }
console.log("ready:", JSON.stringify(st));
if (st.ready) {
  await page.waitForTimeout(700);
  console.log(await shot(page, "sp-ready"));
  await page.keyboard.press("Space");
  await page.waitForTimeout(1500);
  console.log(await shot(page, "sp-live"), JSON.stringify(await sp()));
}
process.exit(0);
