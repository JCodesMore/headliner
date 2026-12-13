// Bakes the flame sprites (src/game/hud.ts buildFlames) into public/fx/{fire,ice}-0..4.webp, so the game loads
// them instead of spending about 0.4 s building each set on the first hit and the first star power.
// Run with the dev server up (npm run dev):  node scripts/bake-flames.mjs
import fs from "node:fs";
import { open } from "./test/chrome.mjs";
const { page, browser } = await open();
await page.goto(`${process.env.HL_URL || "http://127.0.0.1:5180/"}#/`, { waitUntil: "load" });
const sets = await page.evaluate(async () => {
  const m = await import("/src/game/hud.ts");
  return { fire: m.buildFlames(false).map((c) => c.toDataURL("image/webp", 0.92)), ice: m.buildFlames(true).map((c) => c.toDataURL("image/webp", 0.92)) };
});
for (const [key, urls] of Object.entries(sets)) urls.forEach((u, i) => {
  const out = new URL(`../public/fx/${key}-${i}.webp`, import.meta.url);
  fs.writeFileSync(out, Buffer.from(u.split(",")[1], "base64"));
  console.log(out.pathname, fs.statSync(out).size);
});
await browser.close();
