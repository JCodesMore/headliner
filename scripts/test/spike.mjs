import { open, close } from "./chrome.mjs";
const { page, browser } = await open({ fresh: true });
page.on("console", (m) => { if (m.type() === "error") console.log("[console]", m.text().slice(0, 300)); });
page.on("pageerror", (e) => console.log("[pageerror]", String(e).slice(0, 300)));
await page.setInputFiles("#f", "../fretmap-testdata/audio/Brad Sucks - Fake It.mp3");
const out = await page.evaluate(() => window.__run("medium"));
console.log(JSON.stringify(out, null, 1));
await browser.close();
