// Getting the chart maker's model files into the browser, fast.
//
// Autochart's own downloader (vendor/autochart/engine/web/modelStore.mjs) fetches one file after another
// inside the engine worker. Here the page fetches the same files several at a time through the same
// vendored function (fetchModelFile: hash-checked, stored once by content), so by the time the worker
// asks for a file it is already in the browser's Cache Storage. Nothing in the vendored code changes.
import catalog from "../../vendor/autochart/engine/catalog.json";
import manifest from "../../vendor/autochart/engine/manifest.json";
import { fetchModelFile, isCached, setModelSource, getModelSource } from "../../vendor/autochart/engine/web/modelStore.mjs";
import { componentFiles, componentsById, componentClosure, fileUrl } from "../../vendor/autochart/shared/modelCatalog.js";

export type Part = "guitar" | "bass" | "drums";

const GENERATOR_IDS: Record<Part, string> = {
  guitar: "autochart.fretformer.v3-guitar-onnx",
  bass: "autochart.fretformer.v3-bass-onnx",
  drums: "autochart.fretformer.v3-drums-onnx",
};

// Local development can read models from a folder (see vite.config.ts); otherwise each file comes from the
// repository and revision the catalog pins.
if (__LOCAL_MODELS__) setModelSource(new URL("models/", document.baseURI).href);
export const modelSource = (): string => getModelSource();

export function generatorFor(part: Part): any {
  return (manifest as any).generators.find((g: any) => g.id === GENERATOR_IDS[part]);
}
export function folderOf(part: Part): string {
  return generatorFor(part).models.onnxFolder;
}

let devicePromise: Promise<"webgpu" | "cpu"> | null = null;
/** The device the engine will pick for an "auto" run: WebGPU when the browser has a real adapter. */
export function runDevice(): Promise<"webgpu" | "cpu"> {
  devicePromise ??= (async () => {
    try {
      const adapter = (navigator as any).gpu ? await (navigator as any).gpu.requestAdapter() : null;
      return adapter && !adapter.info?.isFallbackAdapter ? "webgpu" : "cpu";
    } catch {
      return "cpu";
    }
  })();
  return devicePromise;
}

interface ModelFile { url: string; size: number; group: "stems" | "rest" }

const byId = componentsById(catalog);
// The stem model and its mel features come first: the engine can start splitting the song as soon as
// they are in, while the beat finder and the chart writer are still arriving.
const STEM_COMPONENTS = new Set(["melsplit-1", "mel-80-1"]);

async function filesFor(part: Part): Promise<ModelFile[]> {
  const device = await runDevice();
  const ids: string[] = componentClosure(catalog, [folderOf(part)]);
  const seen = new Set<string>();
  const out: ModelFile[] = [];
  for (const file of componentFiles(catalog, ids, { devices: [device], remoteOnly: true })) {
    if (seen.has(file.sha256)) continue;
    seen.add(file.sha256);
    out.push({
      url: fileUrl(catalog, byId.get(file.component), file, modelSource()),
      size: Number(file.size) || 0,
      group: STEM_COMPONENTS.has(file.component) ? "stems" : "rest",
    });
  }
  return out;
}

export interface DownloadState {
  /** Bytes still to fetch when the download started, and fetched since. */
  total: number;
  loaded: number;
  /** True once the stem model is in (splitting can start). */
  stemsReady: boolean;
  done: boolean;
  error: string | null;
  bytesPerSecond: number;
}

const CONCURRENCY = 4;
const downloads = new Map<Part, { state: DownloadState; stems: Promise<void>; all: Promise<void>; listeners: Set<(s: DownloadState) => void> }>();

/** What a part still needs: { missing bytes, total bytes }. Nothing is fetched. */
export async function modelNeeds(part: Part): Promise<{ missing: number; total: number }> {
  const files = await filesFor(part);
  let missing = 0;
  let total = 0;
  for (const f of files) {
    total += f.size;
    if (!(await isCached(f.url))) missing += f.size;
  }
  return { missing, total };
}

/**
 * Starts (or joins) the download of everything a part needs. `stems` resolves when splitting can start,
 * `all` when every file is in. Safe to call many times.
 */
export function ensureModels(part: Part, onState?: (s: DownloadState) => void) {
  let entry = downloads.get(part);
  if (entry && entry.state.error) { downloads.delete(part); entry = undefined; }
  if (!entry) {
    const state: DownloadState = { total: 0, loaded: 0, stemsReady: false, done: false, error: null, bytesPerSecond: 0 };
    const listeners = new Set<(s: DownloadState) => void>();
    const tell = () => { for (const fn of listeners) fn(state); };
    let stemsDone!: () => void;
    let stemsFail!: (e: unknown) => void;
    const stems = new Promise<void>((res, rej) => { stemsDone = res; stemsFail = rej; });
    stems.catch(() => {});
    const all = (async () => {
      const files = await filesFor(part);
      const missing: ModelFile[] = [];
      for (const f of files) if (!(await isCached(f.url))) missing.push(f);
      state.total = missing.reduce((n, f) => n + f.size, 0);
      if (missing.length) navigator.storage?.persist?.().catch(() => {});
      // stem files first, then the rest, biggest first so the long ones start early
      missing.sort((a, b) => (a.group === b.group ? b.size - a.size : a.group === "stems" ? -1 : 1));
      let stemsLeft = missing.filter((f) => f.group === "stems").length;
      if (!stemsLeft) { state.stemsReady = true; stemsDone(); }
      tell();
      const progress = new Map<string, number>();
      const started = performance.now();
      const sum = () => {
        let n = 0;
        for (const v of progress.values()) n += v;
        state.loaded = n;
        state.bytesPerSecond = n / Math.max(0.5, (performance.now() - started) / 1000);
        tell();
      };
      let next = 0;
      const worker = async () => {
        while (next < missing.length) {
          const f = missing[next++];
          await fetchModelFile(f.url, { onProgress: ({ loaded }: { loaded: number }) => { progress.set(f.url, loaded); sum(); } });
          progress.set(f.url, f.size);
          if (f.group === "stems" && --stemsLeft === 0) { state.stemsReady = true; stemsDone(); }
          sum();
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missing.length) }, worker));
      state.done = true;
      state.loaded = state.total;
      tell();
    })();
    all.catch((err) => { state.error = String(err?.message || err); stemsFail(err); tell(); });
    entry = { state, stems, all, listeners };
    downloads.set(part, entry);
  }
  if (onState) { entry.listeners.add(onState); onState(entry.state); }
  return { state: entry.state, stems: entry.stems, all: entry.all, off: () => { if (onState) entry!.listeners.delete(onState); } };
}

export function downloadState(part: Part): DownloadState | null {
  return downloads.get(part)?.state ?? null;
}
