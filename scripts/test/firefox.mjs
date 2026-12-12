// The screens in a muted headless Firefox (no WebGPU there): intro, controls, a song's screen, a few seconds of play.
//   node scripts/test/firefox.mjs [out-folder]
import { firefox } from "playwright-core";
import path from "node:path";
const base = process.env.HL_URL || "http://127.0.0.1:5180/", out = path.resolve(process.argv[2] || "scripts/test/shots");
const browser = await firefox.launch({ headless: true, firefoxUserPrefs: { "media.volume_scale": "0.0" } });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 200)); });
await page.goto(base + "#/", { waitUntil: "load" });
await page.waitForSelector(".flyer"); await page.waitForTimeout(800);
console.log("note:", await page.textContent(".note").catch(() => "(none)"));
await page.screenshot({ path: path.join(out, "firefox-home.png") });
await page.click("#controls"); await page.waitForSelector("#tap"); await page.click("#tap"); await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(out, "firefox-tap.png") });
await page.keyboard.press("Escape");
await page.click(".flyer"); await page.waitForSelector("#go"); await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, "firefox-song.png") });
await page.click("#go");
await page.waitForFunction(() => window.__hl.run && window.__hl.run.started, null, { timeout: 30000 });
await page.waitForTimeout(6000);
await page.screenshot({ path: path.join(out, "firefox-play.png") });
console.log("play time:", await page.evaluate(() => window.__hl.run.time));
console.log("errors:", JSON.stringify(errs));
await browser.close();
