// Turning a player's song into a chart, as something a screen can watch: the model files arrive (several at
// once), the band is split, the beat is found, the notes are written. One job at a time; a job keeps going
// while the player is on any other screen, including mid-song on a sample.
import * as charter from "./charter";
import type { Difficulty, EngineEvent } from "./charter";
import { ensureModels, modelNeeds, type Part } from "./models";
import { audioOf, chartKey, saveChart, type Song } from "../store/library";

export const STEMS = ["drums", "bass", "guitar", "vocals", "other"] as const;
export type Phase = "gear" | "split" | "beat" | "notes" | "done" | "error";

export interface Job {
  song: Song;
  part: Part;
  difficulty: Difficulty;
  phase: Phase;
  /** Model files: bytes to fetch this time (0 when they were all here already). */
  gearTotal: number;
  gearLoaded: number;
  gearDone: boolean;
  splitDone: boolean;
  beatDone: boolean;
  /** 0..1 inside the current phase. */
  progress: number;
  /** Loudness of each instrument through the song, 0..255 at ten a second, filled in as the split runs. */
  levels: Record<string, number[]>;
  /** The whole song's loudness, known before the split starts. */
  mix: number[];
  seconds: number; // song length
  beats: number;
  nBeats: number;
  /** Notes written so far: [song position 0..1, fret bits]. */
  notes: Map<number, Array<[number, number]>>;
  error: string | null;
  startedAt: number;
  took: number; // ms, once done
  device: string;
}

const listeners = new Set<(job: Job | null) => void>();
let current: Job | null = null;
const waiting: Array<() => void> = [];
let tellQueued = false;

export const currentJob = () => current;
export function watch(fn: (job: Job | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function tell() {
  if (tellQueued) return;
  tellQueued = true;
  requestAnimationFrame(() => { tellQueued = false; for (const fn of [...listeners]) fn(current); });
}
// A hidden tab gets no animation frames: tell at once there, so a finished job is never missed.
function tellNow() { for (const fn of [...listeners]) fn(current); }

function onEvent(job: Job, e: EngineEvent) {
  if (e.type === "runtime") job.device = e.webgpu ? "webgpu" : "cpu";
  else if (e.type === "stage") {
    if (typeof e.progress === "number" && !e.downloading) job.progress = e.progress;
    if (e.stage === "demucs" && e.status === "completed") job.splitDone = true;
    if (e.stage === "timing" && e.status === "running" && job.gearDone) { job.splitDone = true; job.phase = "beat"; }
    if (e.stage === "timing" && e.status === "completed") job.beatDone = true;
    if (e.stage === "transcription" && e.status === "running") { job.splitDone = job.beatDone = true; if (job.phase !== "notes") job.progress = 0; job.phase = "notes"; }
  } else if (e.type === "song_map") {
    if (e.kind === "mix") { job.seconds = Number(e.seconds) || job.seconds; if (Array.isArray(e.levels)) job.mix = e.levels; }
    else if (e.kind === "stems" && e.levels) {
      const from = Number(e.from) || 0;
      for (const [name, values] of Object.entries(e.levels as Record<string, number[]>)) {
        const row = (job.levels[name] ||= []);
        for (let i = 0; i < values.length; i++) row[from + i] = values[i];
      }
    } else if (e.kind === "beats") job.beats = Math.max(job.beats, (Number(e.from) || 0) + (e.beats?.length || 0));
  } else if (e.type === "beat_diffusion") {
    if (e.kind === "plan") job.nBeats = Number(e.nBeats) || 0;
    else if (e.kind === "step" && Array.isArray(e.set) && job.nBeats) {
      for (const [beat, notes] of e.set as Array<[number, number[][]]>) {
        job.notes.set(beat, (notes || []).map((n) => [(beat + (Number(n[0]) || 0) / 48) / job.nBeats, Number(n[1]) || 0]));
      }
      if (e.total) job.progress = Math.min(1, (Number(e.step) || 0) / e.total);
    }
  }
  tell();
}

/**
 * Makes one chart for a song (or returns at once when it is already made). Resolves when the chart is saved.
 * Jobs queue; the newest waits for the one before it.
 */
export async function makeChart(song: Song, part: Part, difficulty: Difficulty): Promise<void> {
  const key = chartKey(part, difficulty);
  if (song.charts[key]) return;
  if (current && current.phase !== "done" && current.phase !== "error") {
    if (current.song.id === song.id && current.part === part && current.difficulty === difficulty) return finished(current);
    await new Promise<void>((resolve) => waiting.push(resolve));
    if (song.charts[key]) return;
  }
  const job: Job = current = {
    song, part, difficulty, phase: "gear", gearTotal: 0, gearLoaded: 0, gearDone: false, splitDone: false, beatDone: false, progress: 0,
    levels: {}, mix: [], seconds: song.duration, beats: 0, nBeats: 0, notes: new Map(), error: null, startedAt: performance.now(), took: 0, device: "",
  };
  tellNow();
  try {
    const blob = await audioOf(song);
    const audio = { blob, sha256: song.audioSha256 || (await charter.sha256Hex(await blob.arrayBuffer())), title: song.title, artist: song.artist };
    const models = ensureModels(part, (s) => {
      job.gearTotal = s.total; job.gearLoaded = s.loaded; job.gearDone = s.done;
      if (s.done && job.phase === "gear") { job.phase = job.splitDone ? "beat" : "split"; job.progress = 0; }
      tell();
    });
    const event = (e: EngineEvent) => onEvent(job, e);
    // The band can be split as soon as the stem model is in, while the rest is still arriving.
    await models.stems;
    const splitting = charter.split(audio, part, event).then(() => { job.splitDone = true; if (job.phase === "split") { job.phase = "beat"; job.progress = 0; } tell(); });
    await Promise.all([splitting, models.all]);
    models.off();
    job.gearDone = true;
    const text = await charter.chart(audio, part, difficulty, event);
    if (!text) throw new Error("The chart came back empty.");
    await saveChart(song, key, text);
    job.phase = "done";
    job.took = performance.now() - job.startedAt;
  } catch (err: any) {
    job.phase = "error";
    job.error = String(err?.message || err);
    console.error("[chart]", err);
  }
  tellNow();
  waiting.shift()?.();
  if (job.phase === "error") throw new Error(job.error || "The chart could not be made.");
}

function finished(job: Job): Promise<void> {
  return new Promise((resolve, reject) => {
    const off = watch((j) => {
      if (j !== job || (job.phase !== "done" && job.phase !== "error")) return;
      off();
      job.phase === "done" ? resolve() : reject(new Error(job.error || "The chart could not be made."));
    });
  });
}

/** True while this song's chart is being made (or waiting its turn). */
export const isMaking = (songId: string) => Boolean(current && current.song.id === songId && current.phase !== "done" && current.phase !== "error");

let warmed = false;
/**
 * Fetches the guitar model files quietly while the player is busy with a sample, so their own first song
 * starts sooner. Skipped on a metered or data-saver connection, and when the files are already here.
 */
export async function warmUp(): Promise<void> {
  if (warmed) return;
  warmed = true;
  const c = (navigator as any).connection;
  if (c?.saveData || /2g/.test(c?.effectiveType || "")) return;
  try {
    if ((await modelNeeds("guitar")).missing > 0) ensureModels("guitar").all.catch(() => {});
  } catch { /* offline: the real request will say so */ }
}
