// Drops a song in, watches the soundcheck, and stops on the song screen with PLAY ready.
//   node scripts/test/upload.mjs [file] [--size=1440,900]
import { open, shot } from "./chrome.mjs";
const file = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "../fretmap-testdata/audio/Brad Sucks - Fake It.mp3";
const { page, browser } = await open({ fresh: true });
await page.setViewportSize({ width: 1440, height: 900 });
page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text().slice(0, 300)); });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
await page.goto("http://127.0.0.1:5180/#/", { waitUntil: "load" });
await page.waitForSelector(".logo");
await page.waitForTimeout(800);
console.log(await shot(page, "home-desktop"));
const t0 = Date.now();
await page.setInputFiles("input[type=file]", file);
await page.waitForSelector(".soundcheck, #go", { timeout: 30000 });
for (const at of [4000, 12000, 22000]) {
  await page.waitForTimeout(at - (Date.now() - t0) > 0 ? at - (Date.now() - t0) : 0);
  if (await page.$(".soundcheck")) console.log(await shot(page, `soundcheck-${at / 1000}s`));
}
await page.waitForSelector("#go", { timeout: 600000 });
console.log("ready after", Date.now() - t0, "ms", JSON.stringify(await page.evaluate(() => window.__hl.lastJob)));
console.log(await shot(page, "song-ready"));
await browser.close();
