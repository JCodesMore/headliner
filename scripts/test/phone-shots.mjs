// The stage on a phone held upright (390x844, touch, 3x pixels), muted and headless: home, then a sample song
// played by touch on the rings, a screenshot mid-song, the frame rate with the CPU slowed 4x, and the results.
//   HL_PORT=9445 node scripts/test/phone-shots.mjs [--seconds=40] [--prefix=m] [--size=390,844] [--throttle=4]
import { chromium } from "playwright-core";
import { launch, shot, PORT } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const [w, h] = arg("size", "390,844").split(",").map(Number), prefix = arg("prefix", "m"), seconds = Number(arg("seconds", 40)), throttle = Number(arg("throttle", 4));
await launch();
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
const base = process.env.HL_URL || "http://127.0.0.1:5180/";
await page.goto(base + "?autoplay", { waitUntil: "load" });
await page.evaluate(() => localStorage.setItem("headliner.settings.v1", JSON.stringify({ volume: 0, part: "guitar", difficulty: "medium" })));
await page.reload({ waitUntil: "load" });
await page.waitForSelector("#go", { timeout: 20000 });
await page.waitForTimeout(800);
console.log(await shot(page, `${prefix}-home.png`));
await page.tap("#go");
await page.waitForFunction(() => window.__hl.run && window.__hl.run.started && window.__hl.startMs > 0, null, { timeout: 30000 });
await page.evaluate(() => {
  const run = window.__hl.run, stage = window.__hl.stage, notes = run.session.notes, root = stage.root;
  let i = 0, id = 1; const ups = [];
  const send = (type, x, y, pid) => root.dispatchEvent(new PointerEvent(type, { pointerType: "touch", pointerId: pid, clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: false }));
  const tick = () => {
    if (window.__hl.run !== run) return;
    const t = run.time;
    while (ups.length && ups[0].at <= t) { const u = ups.shift(); send("pointerup", u.x, u.y, u.pid); }
    while (i < notes.length && notes[i].time <= t + 0.004) {
      const n = notes[i++];
      const release = Math.max(n.time + 0.07, n.endTime - 0.01);
      for (const f of n.frets) { const [x, y] = stage.ringAt(f); const pid = id++; send("pointerdown", x, y, pid); ups.push({ at: release, x, y, pid }); }
      ups.sort((a, b) => a.at - b.at);
    }
    requestAnimationFrame(tick);
  };
  tick();
});
await page.waitForFunction(() => window.__hl.run && window.__hl.run.time > 30, null, { timeout: 120000 });
console.log(await shot(page, `${prefix}-play.png`));
const cdp = await ctx.newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
const fps = await page.evaluate(async () => { const s = window.__hl.stage, f0 = s.frames, t0 = performance.now(); await new Promise((r) => setTimeout(r, 3000)); return Math.round(((s.frames - f0) * 1000) / (performance.now() - t0)); });
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
const s = await page.evaluate(() => { const r = window.__hl.run, s = r.stats; return { t: +r.time.toFixed(1), hit: s.notesHit, missed: s.notesMissed, overstrums: s.overstrums, score: Math.round(s.score) }; });
console.log(`play fps at ${throttle}x CPU slowdown`, fps, JSON.stringify(s));
await page.waitForTimeout(seconds * 1000 - 30000 > 0 ? seconds * 1000 - 30000 : 0);
await page.evaluate(() => window.__hl.run.pause());
await page.waitForTimeout(600);
console.log(await shot(page, `${prefix}-pause.png`));
await ctx.close();
await browser.close();
