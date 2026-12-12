// Plays a drum chart with real key events (Space = kick, S D F G = red, yellow, blue, green) and reports the judge's numbers.
//   node scripts/test/drums.mjs --song=fake-it [--level=medium] [--seconds=25] [--skip=0] [--shot=name]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const seconds = Number(arg("seconds", 25)), skip = Number(arg("skip", 0));
const { page, browser } = await open();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`${process.env.HL_URL || "http://127.0.0.1:5180/"}#/song/${arg("song", "fake-it")}`); await page.reload();
await page.waitForSelector("[data-part=drums]", { timeout: 20000 });
await page.click("[data-part=drums]");
await page.click(`[data-level=${arg("level", "medium")}]`);
if (await page.$("#write")) { await page.click("#write"); console.log("writing a drum chart"); }
await page.waitForSelector("#go", { timeout: 600000 });
console.log("chart job", JSON.stringify(await page.evaluate(() => window.__hl.lastJob || null)));
await page.click("#go");
await page.waitForFunction(() => window.__hl.run && window.__hl.run.started && window.__hl.startMs > 0, null, { timeout: 30000 });
await page.evaluate(({ skip }) => {
  const run = window.__hl.run, notes = run.session.notes, PADS = ["KeyS", "KeyD", "KeyF", "KeyG"];
  const tap = (code) => { window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true })); setTimeout(() => window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true })), 40); };
  let i = 0;
  const tick = () => {
    if (window.__hl.run !== run) return;
    while (i < notes.length && notes[i].time <= run.time + 0.004) {
      const n = notes[i++];
      if (skip && i % skip === 0) continue;
      if (n.kick) tap("Space");
      for (const f of n.frets) tap(PADS[f]);
    }
    requestAnimationFrame(tick);
  };
  tick();
}, { skip });
await page.waitForTimeout(seconds * 1000);
if (arg("shot", "")) console.log(await shot(page, arg("shot")));
console.log(JSON.stringify(await page.evaluate(() => { const s = window.__hl.run.stats; return { t: window.__hl.run.time, score: s.score, combo: s.combo, hit: s.notesHit, missed: s.notesMissed, overhits: s.overhits, total: s.totalNotes, mult: s.multiplier }; })));
await browser.close();
