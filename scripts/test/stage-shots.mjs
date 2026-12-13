// Screenshots of the one-screen stage at the concept's moments, in a muted headless Chrome.
//   node scripts/test/stage-shots.mjs [--size=1920,1080] [--prefix=s] [--only=home]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const [w, h] = arg("size", "1920,1080").split(",").map(Number);
const prefix = arg("prefix", "s"), only = arg("only", "");
const { page, browser } = await open();
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text().slice(0, 300)); });
await page.setViewportSize({ width: w, height: h });
await page.goto((process.env.HL_URL || "http://127.0.0.1:5180/") + "?autoplay", { waitUntil: "load" });
await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("headliner.settings.v1") || "{}"); s.volume = 0; localStorage.setItem("headliner.settings.v1", JSON.stringify(s)); });
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => window.__hl && window.__hl.stage);
await page.waitForTimeout(1500);
const want = (n) => !only || only.split(",").includes(n);
for (const [name, t] of [["arrival-rise", 0.9], ["arrival-pop", 1.633], ["arrival-boom", 1.95]]) {
  if (!want(name)) continue;
  await page.evaluate((t) => { window.__hl.stage.holdArrival = t; }, t);
  await page.waitForTimeout(250);
  console.log(await shot(page, `${prefix}-${name}.png`));
}
await page.evaluate(() => { window.__hl.stage.holdArrival = null; });
await page.waitForTimeout(2600);
if (want("home")) console.log(await shot(page, `${prefix}-home.png`));
const fps = await page.evaluate(async () => { const s = window.__hl.stage, f0 = s.frames, t0 = performance.now(); await new Promise((r) => setTimeout(r, 2000)); return Math.round(((s.frames - f0) * 1000) / (performance.now() - t0)); });
console.log("home fps", fps);
await browser.close();
