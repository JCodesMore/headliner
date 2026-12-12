// Copies the pinned parts of Autochart into vendor/autochart/, unchanged.
//   node scripts/vendor-autochart.mjs <path to an autochart checkout at the pinned commit>
// Our own changes to the copy (if any) are listed in vendor/autochart/CHANGES.md and
// kept as patch files in vendor/patches/, applied after the copy.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PIN = { repo: "https://github.com/dvar0/autochart", tag: "v0.3.0", commit: "7827eb3f9abb5efba9ac96630f66a6631cd3dbcb" };
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(process.argv[2] || path.join(here, "../../../autochart"));
const out = path.resolve(here, "../vendor/autochart");

const head = execSync("git rev-parse HEAD", { cwd: src }).toString().trim();
if (head !== PIN.commit) throw new Error(`checkout is at ${head}, the pin is ${PIN.commit}`);
if (execSync("git status --porcelain", { cwd: src }).toString().trim()) throw new Error("checkout has local changes");

// What the game uses: the engine (worker, stages, model store), the shared files it
// and the export import, the play core (YARG rules port, clock, input), the chart
// parser, and the audio transport. Nothing from the editor screens.
const COPY = [
  "engine/lib", "engine/web", "engine/catalog.json", "engine/manifest.json", "engine/licenses",
  "shared",
  "src/lib/play", "src/lib/chart/parseChart.js", "src/lib/chart/tempoMap.js",
  "src/highway/GameEngine.js", "src/highway/timeStretch.js", "src/highway/framePacer.js",
  "LICENSE", "LICENSE-MODELS.md", "NOTICE", "README.md",
  "docs/third-party-notices.md", "docs/lgpl-3.0.txt", "docs/moonscraper-bsd.txt", "docs/onnxruntime-third-party-notices.txt",
];
// Desktop-only files inside those folders (Node addons, child processes).
const SKIP = /\.(cjs)$|[\\/]package\.json$/;

rmSync(out, { recursive: true, force: true });
for (const rel of COPY) {
  const from = path.join(src, rel);
  if (!existsSync(from)) throw new Error(`missing in checkout: ${rel}`);
  mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
  cpSync(from, path.join(out, rel), { recursive: true, filter: (file) => !SKIP.test(file) });
}
writeFileSync(path.join(out, "VENDORED.md"), `# Autochart, pinned copy

Source: ${PIN.repo} at tag \`${PIN.tag}\`, commit \`${PIN.commit}\`.
Copied by \`app/scripts/vendor-autochart.mjs\` on ${new Date().toISOString().slice(0, 10)}. Do not edit files here by hand:
changes go in \`../patches/\` and are listed in \`CHANGES.md\`, so they can be offered upstream.

Licences: the code is AGPL-3.0-or-later (\`LICENSE\`); \`src/lib/play/yarg/\` is a port of YARG.Core and stays
LGPL-3.0-or-later (\`docs/lgpl-3.0.txt\`), with its chart parser under BSD-3-Clause (\`docs/moonscraper-bsd.txt\`).
The models the engine downloads are under the Fretformer 3 Model License 1.0 (\`LICENSE-MODELS.md\`, \`NOTICE\`,
\`engine/licenses/\`): non-commercial use only, and "Built with Autochart" must be shown.

Copied paths:
${COPY.map((rel) => `- \`${rel}\``).join("\n")}
(without \`.cjs\` files and \`package.json\`, which only the desktop app uses)
`);

// Our patches, in name order.
const patches = path.resolve(here, "../vendor/patches");
const applied = [];
if (existsSync(patches)) {
  for (const name of readdirSync(patches).filter((n) => n.endsWith(".patch")).sort()) {
    execSync(`git apply --directory=app/vendor/autochart --whitespace=nowarn "${path.join(patches, name)}"`, { cwd: path.resolve(here, "../..") });
    applied.push(name);
  }
}
console.log(`vendored ${COPY.length} paths from ${head.slice(0, 7)}; patches applied: ${applied.length ? applied.join(", ") : "none"}`);
