// Home screen with an instrument picked on the setlist: the idle board shows that instrument's lanes and keys.
//   node scripts/test/part-shot.mjs [--part=drums] [--prefix=h]
import { open, shot } from "./chrome.mjs";
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : d; };
const part = arg("part", "drums"), prefix = arg("prefix", "h");
const { page, browser } = await open();
await page.setViewportSize({ width: 1920, height: 1080 });
await page.goto(`${process.env.HL_URL || "http://127.0.0.1:5180/"}?autoplay#/`, { waitUntil: "load" });
await page.waitForSelector(`[data-part=${part}]`, { timeout: 20000 });
await page.click(`[data-part=${part}]`);
await page.waitForTimeout(800);
console.log(await shot(page, `${prefix}-${part}.png`));
await browser.close();
