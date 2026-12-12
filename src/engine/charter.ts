// The bridge to Autochart's engine worker (vendor/autochart/engine/web/engine.worker.mjs).
// It sends the worker's own job messages, unchanged, and hands back its events and results:
//   split(song)                 the stem model's pass over the song (kept by the engine for later runs)
//   chart(song, part, level)    beats + the chart writer; returns the .chart text
// One job runs at a time; further jobs wait in line. Audio never leaves the page.
import manifest from "../../vendor/autochart/engine/manifest.json";
import { decodeAudioFile } from "../../vendor/autochart/engine/web/audio.mjs";
import { componentBaseUrl } from "../../vendor/autochart/engine/web/modelStore.mjs";
import { folderOf, generatorFor, modelSource, type Part } from "./models";

export type Difficulty = "easy" | "medium" | "hard" | "expert";
export interface SongAudio { blob: Blob; sha256: string; title: string; artist: string }
export type EngineEvent = { type: string; [key: string]: any };

const WASM_BASE = import.meta.env.DEV ? new URL("/ort/", document.baseURI).href : null;

interface Queued {
  id: string;
  kind: "generate" | "prepareDemucs";
  build: () => Promise<{ job: any; transfer: ArrayBuffer[] }>;
  onEvent: (e: EngineEvent) => void;
  resolve: (r: any) => void;
  reject: (e: Error) => void;
}

let worker: Worker | null = null;
let active: Queued | null = null;
const queue: Queued[] = [];

function startWorker() {
  worker = new Worker(new URL("../../vendor/autochart/engine/web/engine.worker.mjs", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => {
    if (!active || data?.id !== active.id) return;
    if (data.type === "event") active.onEvent(data.event);
    else if (data.type === "result") finish(null, data.result);
    else if (data.type === "error") {
      if (data.stack) console.error("[engine]", data.stack);
      finish(Object.assign(new Error(data.message), { code: data.code }));
    }
  };
  worker.onerror = (event) => { if (active) finish(new Error(event.message || "The chart maker stopped unexpectedly.")); };
}

function finish(error: Error | null, result: any = null) {
  const job = active!;
  active = null;
  if (error) job.reject(error); else job.resolve(result);
  void next();
}

async function next() {
  if (active || !queue.length) return;
  const job = queue.shift()!;
  active = job;
  try {
    const { job: payload, transfer } = await job.build();
    if (!worker) startWorker();
    worker!.postMessage({ type: "job", id: job.id, kind: job.kind, job: payload, wasmPaths: WASM_BASE, modelSource: modelSource() }, [...new Set(transfer)]);
  } catch (err) {
    finish(err instanceof Error ? err : new Error(String(err)));
  }
}

function enqueue(kind: Queued["kind"], build: Queued["build"], onEvent: Queued["onEvent"]): Promise<any> {
  return new Promise((resolve, reject) => {
    queue.push({ id: crypto.randomUUID(), kind, build, onEvent, resolve, reject });
    void next();
  });
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const NO_LEAD_IN = { kind: "original", leadInSilenceSeconds: 0, leadInSilenceMs: 0, key: "lead-in:0", label: "No lead-in" };

async function baseJob(song: SongAudio, part: Part, difficulty: Difficulty) {
  const generator = generatorFor(part);
  let audio;
  try {
    audio = await decodeAudioFile(await song.blob.arrayBuffer());
  } catch {
    throw Object.assign(new Error("This browser can't read that file. Try an MP3, OGG, FLAC or WAV."), { code: "decode_failed" });
  }
  const seed = 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % (2 ** 31 - 2));
  const job = {
    schemaVersion: 1,
    generatorId: generator.id,
    generatorLabel: generator.label,
    generator,
    engineVersion: (manifest as any).engineVersion,
    modelUrl: componentBaseUrl(folderOf(part)),
    audio,
    audioSha256: song.sha256,
    sourceTransform: NO_LEAD_IN,
    separationId: "demucs_default",
    title: song.title,
    metadata: { title: song.title, artist: song.artist, charter: "Autochart" },
    difficulty,
    // Autochart's "Standard" preset; drums sample tighter (its own table).
    generation: {
      presetId: "standard",
      presetName: "Standard",
      part,
      controls: { seedMode: "random", difficulty, ...(part === "drums" ? { temperature: 0.4, topP: 0.98 } : {}) },
      resolved: { seed, difficulty, ...(part === "drums" ? { temperature: 0.4, topP: 0.98 } : {}) },
    },
    device: "auto",
  };
  const transfer = [audio.left.buffer, ...(audio.right.buffer !== audio.left.buffer ? [audio.right.buffer] : [])];
  return { job, transfer };
}

/** Splits the song into instrument pictures (and keeps them); cheap to call again for the same song. */
export function split(song: SongAudio, part: Part, onEvent: (e: EngineEvent) => void): Promise<void> {
  return enqueue("prepareDemucs", () => baseJob(song, part, "expert"), onEvent).then(() => undefined);
}

/** Finds the beat (kept after the first time) and writes the chart. Resolves with the .chart text. */
export function chart(song: SongAudio, part: Part, difficulty: Difficulty, onEvent: (e: EngineEvent) => void): Promise<string> {
  return enqueue("generate", () => baseJob(song, part, difficulty), onEvent).then((result) => String(result.chartText || ""));
}

export const engineBusy = (): boolean => Boolean(active) || queue.length > 0;
