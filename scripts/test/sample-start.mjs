// Times "Play now" on the home page: click to the song running.
import { open } from "./chrome.mjs";
const base = process.env.HL_URL || "http://127.0.0.1:5180/";
const { page, browser } = await open({ url: base, fresh: true });
await page.goto(base + "#/", { waitUntil: "load" }); await page.reload({ waitUntil: "load" });
await page.waitForSelector("#now");
const t0 = Date.now();
await page.click("#now");
await page.waitForFunction(() => window.__hl.run?.started && window.__hl.startMs > 0, null, { timeout: 60000 });
console.log("click to running:", Date.now() - t0, "ms; in-page:", await page.evaluate(() => window.__hl.startMs), "ms");
await page.waitForTimeout(3000);
console.log("song time after 3 s:", await page.evaluate(() => window.__hl.run.time.toFixed(2)));
await page.goto(base + "#/");
await browser.close();
