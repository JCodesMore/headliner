// The saved library: songs, their charts and best scores in IndexedDB, the audio of added songs beside them.
// Sample songs ship with the game (public/samples/); only their scores are saved.
import type { Difficulty } from "../engine/charter";
import type { Part } from "../engine/models";

export interface Score { score: number; stars: number; percent: number; streak: number; at: number }
export interface Credit { text: string; license: string; url: string }
export interface Song {
  id: string;
  title: string;
  artist: string;
  source: "sample" | "upload";
  cover: string; // file name under art/
  duration: number; // seconds
  addedAt: number;
  lastPlayedAt?: number;
  /** Instruments the split found little or nothing of ("guitar", "bass"): their charts tend to be odd. */
  quietParts?: string[];
  audioSha256?: string;
  /** "guitar:medium" -> .chart text. Samples keep theirs in a file (chartsUrl). */
  charts: Record<string, string>;
  best: Record<string, Score>;
  audioUrl?: string;
  chartsUrl?: string;
  credit?: Credit;
}
export const chartKey = (part: Part, difficulty: Difficulty) => `${part}:${difficulty}`;

const DB_NAME = "headliner";
let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("songs", { keyPath: "id" });
      open.result.createObjectStore("audio");
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return dbPromise;
}
function request<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const req = run(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

let samplesPromise: Promise<Song[]> | null = null;
function samples(): Promise<Song[]> {
  samplesPromise ??= fetch("samples/index.json").then((r) => (r.ok ? r.json() : [])).catch(() => []).then((list: any[]) =>
    list.map((s) => ({ ...s, source: "sample" as const, addedAt: 0, charts: {}, best: {} })));
  return samplesPromise;
}

/** Every song: the samples first (with any saved scores), then added songs, newest first. */
export async function listSongs(): Promise<Song[]> {
  const [bundled, saved] = await Promise.all([samples(), request<Song[]>("songs", "readonly", (s) => s.getAll()).catch(() => [])]);
  const byId = new Map(saved.map((s) => [s.id, s]));
  const out = bundled.map((s) => ({ ...s, best: byId.get(s.id)?.best || {}, lastPlayedAt: byId.get(s.id)?.lastPlayedAt }));
  const added = saved.filter((s) => s.source === "upload").sort((a, b) => b.addedAt - a.addedAt);
  return [...out, ...added];
}
export async function getSong(id: string): Promise<Song | null> {
  return (await listSongs()).find((s) => s.id === id) || null;
}

async function saveRecord(song: Song): Promise<void> {
  // A sample's record holds only what the player made: scores and when they last played.
  const record = song.source === "sample" ? { ...song, charts: {} } : song;
  await request("songs", "readwrite", (s) => s.put(record));
}

export async function addSong(song: Song, audio: Blob): Promise<void> {
  await request("audio", "readwrite", (s) => s.put(audio, song.id));
  await saveRecord(song);
  navigator.storage?.persist?.().catch(() => {});
}
export async function removeSong(id: string): Promise<void> {
  await request("songs", "readwrite", (s) => s.delete(id));
  await request("audio", "readwrite", (s) => s.delete(id));
}
// Charts and scores are merged into the saved record as it is now, so a chart finished in the background
// and a score from the song being played never overwrite each other.
async function merge(song: Song, change: (record: Song) => void): Promise<void> {
  const saved = await request<Song | undefined>("songs", "readonly", (s) => s.get(song.id)).catch(() => undefined);
  const record: Song = saved || { ...song, charts: song.source === "sample" ? {} : { ...song.charts }, best: { ...song.best } };
  change(record);
  await saveRecord(record);
}
export async function saveChart(song: Song, key: string, text: string): Promise<void> {
  song.charts[key] = text;
  if (song.source === "upload") await merge(song, (r) => { r.charts[key] = text; });
}
export async function saveQuietParts(song: Song, parts: string[]): Promise<void> {
  song.quietParts = parts;
  if (song.source === "upload") await merge(song, (r) => { r.quietParts = parts; });
}
/** Keeps the run's score if it beats the saved one. Returns true for a new best. */
export async function saveScore(song: Song, key: string, score: Score): Promise<boolean> {
  let better = false;
  await merge(song, (r) => {
    const before = r.best[key];
    better = !before || score.score > before.score;
    if (better) r.best[key] = score;
    r.lastPlayedAt = score.at;
    song.best = r.best;
  });
  return better;
}

const sampleCharts = new Map<string, Promise<Record<string, string>>>();
/** The song's charts by key; a sample's come from its file. */
export async function chartsOf(song: Song): Promise<Record<string, string>> {
  if (song.source !== "sample" || !song.chartsUrl) return song.charts;
  if (!sampleCharts.has(song.id)) sampleCharts.set(song.id, fetch(song.chartsUrl).then((r) => r.json()));
  return { ...(await sampleCharts.get(song.id)!), ...song.charts };
}
export async function audioOf(song: Song): Promise<Blob> {
  if (song.source === "sample") return (await fetch(song.audioUrl!)).blob();
  const blob = await request<Blob | undefined>("audio", "readonly", (s) => s.get(song.id));
  if (!blob) throw new Error("This song's audio is no longer saved in this browser.");
  return blob;
}

// ---- title and artist from the file ------------------------------------------------------------------------

function syncsafe(b: Uint8Array, at: number) { return (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3]; }
function id3Text(body: Uint8Array): string {
  const enc = body[0];
  const data = body.subarray(1);
  const label = enc === 1 ? "utf-16" : enc === 2 ? "utf-16be" : enc === 3 ? "utf-8" : "iso-8859-1";
  try { return new TextDecoder(label).decode(data).replace(/\0+$/g, "").replace(/\0/g, " / ").trim(); } catch { return ""; }
}
/** Title and artist from an MP3's ID3v2 tag, when it has one. */
function readId3(bytes: Uint8Array): { title?: string; artist?: string } {
  if (bytes.length < 10 || String.fromCharCode(bytes[0], bytes[1], bytes[2]) !== "ID3") return {};
  const version = bytes[3];
  const end = Math.min(bytes.length, 10 + syncsafe(bytes, 6));
  const out: { title?: string; artist?: string } = {};
  let p = 10;
  while (p + 10 <= end) {
    const id = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
    const size = version === 4 ? syncsafe(bytes, p + 4) : ((bytes[p + 4] << 24) | (bytes[p + 5] << 16) | (bytes[p + 6] << 8) | bytes[p + 7]) >>> 0;
    if (!/^[A-Z0-9]{4}$/.test(id) || size <= 0 || p + 10 + size > end) break;
    if (id === "TIT2") out.title = id3Text(bytes.subarray(p + 10, p + 10 + size));
    if (id === "TPE1") out.artist = id3Text(bytes.subarray(p + 10, p + 10 + size));
    p += 10 + size;
  }
  return out;
}
/** "Artist - Title.mp3" -> both; anything else -> the file name as the title. */
export function nameFromFile(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g, " ").replace(/^\d{1,2}[\s.-]+(?=\S)/, "").trim();
  const parts = base.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(" - ").trim() };
  return { title: base || "Untitled", artist: "" };
}
export async function describeFile(file: File): Promise<{ title: string; artist: string }> {
  const fromName = nameFromFile(file.name);
  try {
    const tag = readId3(new Uint8Array(await file.slice(0, 262144).arrayBuffer()));
    return { title: tag.title || fromName.title, artist: tag.artist || fromName.artist };
  } catch {
    return fromName;
  }
}
