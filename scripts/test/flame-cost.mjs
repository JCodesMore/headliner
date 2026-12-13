// Times building the flame sprites (normal and star power) in the page.
import { open } from "./chrome.mjs";
const { page, browser } = await open();
await page.goto(`${process.env.HL_URL || "http://127.0.0.1:5180/"}#/`, { waitUntil: "load" });
console.log(await page.evaluate(async () => { const m = await import("/src/game/hud.ts"); const t0 = performance.now(); m.flameFrames(false); const t1 = performance.now(); m.flameFrames(true); const t2 = performance.now(); return { fire: Math.round(t1 - t0), ice: Math.round(t2 - t1) }; }));
await browser.close();
