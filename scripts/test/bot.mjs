// Plays the song on screen with real key events, like a player would, and reports what the judge made of it.
//   node scripts/test/bot.mjs [--mode=easy|strum] [--stagger=0] [--seconds=0] [--skip=0] [--shot=name] [--song=id] [--level=medium] [--part=guitar]
// --stagger: ms between the keys of a chord.  --skip: miss every Nth note on purpose.  --seconds: stop early.
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const mode = arg("mode", "easy"), stagger = Number(arg("stagger", 0)), seconds = Number(arg("seconds", 0)), skip = Number(arg("skip", 0));
const { page, browser } = await open();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
const [w, h] = arg("size", "1440,900").split(",").map(Number);
await page.setViewportSize({ width: w, height: h });
if (arg("song", "")) { await page.goto(`${process.env.HL_URL || "http://127.0.0.1:5180/"}#/song/${arg("song")}`); await page.reload(); }
await page.evaluate(([m]) => { const s = JSON.parse(localStorage.getItem("headliner.settings.v1") || "{}"); s.keyMode = m; localStorage.setItem("headliner.settings.v1", JSON.stringify(s)); }, [mode]);
await page.reload();
await page.waitForSelector("#go, #now", { timeout: 20000 });
if (await page.$("#go")) {
  await page.click(`[data-part=${arg("part", "guitar")}]`);
  await page.click(`[data-level=${arg("level", "medium")}]`);
  await page.click("#go");
} else await page.click("#now");
await page.waitForFunction(() => window.__hl.run && window.__hl.run.started && window.__hl.startMs > 0, null, { timeout: 30000 });
console.log("start took", await page.evaluate(() => window.__hl.startMs), "ms");
await page.evaluate(({ mode, stagger, skip }) => {
  const run = window.__hl.run, notes = run.session.notes, CODES = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG"];
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  let i = 0; const ups = [];
  const tick = () => {
    if (window.__hl.run !== run) return;
    const t = run.time;
    while (ups.length && ups[0].at <= t) { const u = ups.shift(); key("keyup", u.code); }
    while (i < notes.length && notes[i].time <= t + 0.004) {
      const n = notes[i++];
      if (skip && i % skip === 0) continue;
      const codes = n.frets.map((f) => CODES[f]);
      const release = Math.max(n.time + 0.07, n.endTime - 0.01);
      if (mode === "strum") {
        codes.forEach((c) => key("keydown", c));
        key("keydown", "Enter"); key("keyup", "Enter");
      } else if (!codes.length) { key("keydown", "Enter"); key("keyup", "Enter"); }
      else codes.forEach((c, k) => (k && stagger ? setTimeout(() => key("keydown", c), k * stagger) : key("keydown", c)));
      for (const c of codes) ups.push({ at: release, code: c });
      ups.sort((a, b) => a.at - b.at);
    }
    requestAnimationFrame(tick);
  };
  tick();
}, { mode, stagger, skip });
if (seconds) {
  await page.waitForTimeout(seconds * 1000);
  if (arg("shot", "")) console.log(await shot(page, arg("shot")));
  console.log(JSON.stringify(await page.evaluate(() => { const s = window.__hl.run.stats; return { t: window.__hl.run.time, score: s.score, combo: s.combo, hit: s.notesHit, missed: s.notesMissed, overstrums: s.overstrums, total: s.totalNotes, mult: s.multiplier }; })));
} else {
  await page.waitForSelector(".setlist", { timeout: 600000 });
  await page.waitForTimeout(1200);
  if (arg("shot", "")) console.log(await shot(page, arg("shot")));
  console.log(JSON.stringify(await page.evaluate(() => window.__hl.result)));
}
await browser.close();
