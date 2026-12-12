// Closes the browser completely, starts it again on the same profile, and shows what the library kept.
import { open, close, shot } from "./chrome.mjs";
const base = process.env.HL_URL || "http://127.0.0.1:5180/";
await close();
await new Promise((r) => setTimeout(r, 2500));
const { page, browser } = await open({ url: base, fresh: true });
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(base + "#/", { waitUntil: "load" });
await page.waitForSelector(".flyer");
await page.waitForTimeout(800);
console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll(".flyer")].map((f) => f.innerText.replace(/\n+/g, " | ")))));
console.log(await shot(page, process.argv[2] || "reopened-home"));
const song = process.argv[3];
if (song) {
  await page.goto(base + "#/song/" + song); await page.waitForSelector(".action > *"); await page.waitForTimeout(600);
  console.log("song screen:", await page.evaluate(() => document.querySelector(".action").innerText.replace(/\n+/g, " | ")));
  console.log(await shot(page, (process.argv[2] || "reopened") + "-song"));
}
await browser.close();
