// What is on the test page right now: a screenshot and the run's numbers.
import { open, shot } from "./chrome.mjs";
const { page, browser } = await open();
console.log(page.url(), JSON.stringify(await page.evaluate(() => { const r = window.__hl?.run; const s = r?.stats; return r ? { t: r.time, paused: r.paused, score: s.score, combo: s.combo, hit: s.notesHit, missed: s.notesMissed, over: s.overstrums, total: s.totalNotes, hidden: document.hidden } : { result: window.__hl?.result, hidden: document.hidden }; })));
console.log(await shot(page, process.argv[2] || "peek"));
await browser.close();
