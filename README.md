# Headliner

A five-fret rhythm game that runs entirely in the browser. Play a sample song straight away, or drop in any
song of your own: it is charted on your own computer (nothing is uploaded) and you play it.

**Play it:** [headliner-game.subs-7be.workers.dev](https://headliner-game.subs-7be.workers.dev)

If you played at [the original address](https://headliner-game-steel.vercel.app/), use it in the same browser to reach your saved songs and scores. Nothing is transferred between sites.

Built with [Autochart](https://github.com/dvar0/autochart).

## Run it locally

You need Node.js 20 or newer and Chrome or Edge.

```
npm ci
npm run dev
```

Then open http://127.0.0.1:5180/. Sample songs need nothing more. The first song you drop in downloads the
chart maker's model files (about 685 MB for guitar, once, kept by the browser).

- `npm run build` writes the static site to `dist/`; `npm run preview` serves it on http://127.0.0.1:5181/.
- `npm run typecheck` checks the TypeScript.

To host it, any static host works. Send these two headers on every page so the engine's CPU fallback can use
threads: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.
The build includes these headers in `dist/_headers` for Cloudflare Workers Static Assets. For Vercel, `vercel.json` sets them.

## What is in here

| Path | What |
|---|---|
| `src/ui/` | The screens and their styles |
| `src/game/` | The highway (one 2D canvas) and the play loop |
| `src/engine/` | The link to Autochart's engine worker and its model downloads |
| `src/store/` | The saved library and settings (in the browser, IndexedDB) |
| `public/` | Art, fonts and the sample songs with charts made ahead of time |
| `vendor/autochart/` | A pinned, unchanged copy of the parts of Autochart the game uses. See `VENDORED.md` there |

## Sample songs

The bundled songs are shared unchanged under their Creative Commons licences. Thank you to the artists.

- "Fake It" by [Brad Sucks](https://www.bradsucks.net/). From the album I Don't Know What I'm Doing. Licence: [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- "Shop Vac" by [Jonathan Coulton](https://www.jonathancoulton.com/). From Thing a Week Two. Licence: [CC BY-NC 3.0](https://creativecommons.org/licenses/by-nc/3.0/).
- "1,000,000" by [Nine Inch Nails](https://www.nin.com/). From the album The Slip. Shared unchanged for non-commercial use; its charts carry the same licence. Licence: [CC BY-NC-SA 3.0 US](https://creativecommons.org/licenses/by-nc-sa/3.0/us/).

## Licences

- **The game's code** is under the GNU Affero General Public License, version 3 or later: see [LICENSE](LICENSE).
  If you host a changed copy, you must offer its source to the people who use it.
- **Autochart's code** in `vendor/autochart/` keeps its own licences: AGPL-3.0-or-later, with the YARG.Core
  port under LGPL-3.0-or-later and its chart parser under BSD-3-Clause. See
  [vendor/autochart/VENDORED.md](vendor/autochart/VENDORED.md), [NOTICE](NOTICE) and
  [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **The models are for non-commercial use only.** The model files the engine downloads are under the
  Fretformer 3 Model License 1.0: see [LICENSE-MODELS.md](LICENSE-MODELS.md). No ads, no paid tier, and
  "Built with Autochart" must stay visible (the About sheet shows it).
- **Fonts** (Alfa Slab One, Oswald, Rye) are under the SIL Open Font License 1.1.
- **Art** in `public/art/` was made for this game.

This repository is a published snapshot of the game; each commit names the working commit it was taken from.
