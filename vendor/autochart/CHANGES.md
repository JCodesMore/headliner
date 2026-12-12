# Changes to Autochart's code

None. Every file under this folder is byte-for-byte what `v0.3.0` (commit `7827eb3`) ships;
`app/vendor/patches/` is empty.

What the game does differently is done outside this folder:

| What | Where | How it avoids a change here |
|---|---|---|
| Model files download several at a time | `app/src/engine/models.ts` | The page calls the copy's own `fetchModelFile` for four files at once before the worker asks for them; the worker then finds each file already in Cache Storage |
| Splitting the band starts before every model is in | `app/src/engine/pipeline.ts` | Sends the worker its own `prepareDemucs` job as soon as the stem model is in, then `generate` |
| "Press to play" keys | `app/src/game/run.ts` | Turns a fret key press into the fret plus a strum before calling the copy's `session.queueInput`; the judge is untouched |
| Touch lanes | `app/src/game/run.ts` | Feeds taps into the copy's input hub through its `_emit` |
| Our own highway | `app/src/game/highway.ts` | Passed to the copy's `GameEngine` as its renderer (it only calls `draw`) |

Worth offering upstream one day: parallel model downloads inside `modelStore.mjs`, and a public way to add
an input source to the hub (we use `_emit`).
