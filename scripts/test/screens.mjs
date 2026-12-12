// Screenshots of every screen at one size, for looking them over.
//   node scripts/test/screens.mjs --size=390,844 --tag=phone [--song=<id>]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const [w, h] = arg("size", "1440,900").split(",").map(Number), tag = arg("tag", "desktop");
const base = process.env.HL_URL || "http://127.0.0.1:5180/";
const { page, browser } = await open({ url: base });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
await page.setViewportSize({ width: w, height: h });
const snap = async (name) => { await page.waitForTimeout(500); console.log(await shot(page, `${tag}-${name}`)); };
await page.goto(base + "#/"); await page.reload(); await page.waitForSelector(".logo");
await snap("1-home");
await page.click("#controls"); await snap("2-controls"); await page.click(".x");
await page.click("#about"); await snap("3-about"); await page.click(".x");
const song = arg("song", "") || (await page.evaluate(() => document.querySelector(".flyer")?.getAttribute("href")?.slice(7)));
await page.goto(base + "#/song/" + song); await page.waitForSelector(".action > *");
await snap("4-song");
if (await page.$("#go")) {
  await page.click("#go");
  await page.waitForFunction(() => window.__hl.run?.started);
  await page.waitForFunction(() => window.__hl.run.time > 9, null, { timeout: 60000 });
  await snap("5-play");
  await page.keyboard.press("Escape");
  await snap("6-paused");
  // jump to the end: the results screen
  await page.evaluate(() => { const r = window.__hl.run; r.resume().then(() => r.finish()); });
  await page.waitForSelector(".setlist");
  await snap("7-results");
}
await browser.close();
