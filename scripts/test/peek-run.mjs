// Reports the state of the run in an already open test Chrome (HL_PORT), without touching it.
import { chromium } from "playwright-core";
const b = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.HL_PORT || 9444}`);
for (const c of b.contexts()) for (const p of c.pages()) console.log(p.url(), JSON.stringify(await p.evaluate(() => { const r = window.__hl?.run; return r ? { t: r.time, started: r.started, paused: r.paused, hit: r.stats.notesHit, missed: r.stats.notesMissed, total: r.stats.totalNotes, dur: window.__hl.stage?.info?.duration, hidden: document.hidden } : { run: null }; })));
process.exit(0);
