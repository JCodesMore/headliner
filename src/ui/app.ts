// The screens: home (the wall of flyers), a song's setup with its soundcheck, the play screen and the results.
import "./styles.css";
import { BRAND } from "../brand";
import { addSong, audioOf, chartKey, chartsOf, describeFile, getSong, listSongs, removeSong, saveQuietParts, saveScore, type Song } from "../store/library";
import { saveSettings, settings } from "../store/settings";
import type { Job } from "../engine/pipeline";
import type { Difficulty } from "../engine/charter";
import type { Part } from "../engine/models";
import type { RunResult } from "../game/run";
import { LANE } from "../game/colors";

// The chart maker, the judge and the sheets are fetched the first time they are used, not with the page.
type Pipeline = typeof import("../engine/pipeline");
let pipe: Pipeline | null = null;
let pipeLoading: Promise<Pipeline> | null = null;
const jobListeners = new Set<(job: Job | null) => void>();
function loadPipe(): Promise<Pipeline> {
  pipeLoading ??= import("../engine/pipeline").then((m) => { pipe = m; m.watch((job) => { for (const fn of [...jobListeners]) fn(job); }); return m; });
  return pipeLoading;
}
const currentJob = (): Job | null => pipe?.currentJob() ?? null;
const isMaking = (songId: string) => pipe?.isMaking(songId) ?? false;
function watch(fn: (job: Job | null) => void): () => void { jobListeners.add(fn); return () => jobListeners.delete(fn); }
const STEMS = ["drums", "bass", "guitar", "vocals", "other"];
const QUIET = 0.12; // an instrument under this share of the loudest one counts as barely there
const openControls = () => void import("./sheets").then((m) => m.openControls());
const openAbout = (songs: Song[]) => void import("./sheets").then((m) => m.openAbout(songs));
async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type PlayPart = "guitar" | "bass" | "drums";
const PARTS: Array<{ id: PlayPart; name: string; art: string }> = [{ id: "guitar", name: "Guitar", art: "guitar.webp" }, { id: "bass", name: "Bass", art: "bass.webp" }, { id: "drums", name: "Drums", art: "drums.webp" }];
const LEVELS: Array<{ id: Difficulty; name: string }> = [{ id: "easy", name: "Easy" }, { id: "medium", name: "Medium" }, { id: "hard", name: "Hard" }, { id: "expert", name: "Expert" }];
const INKS = ["#e2472a", "#1f8a83", "#c9951a", "#3a3f8f", "#8d2f5e", "#2e6b3a"];

const root = document.getElementById("app")!;
let leave: (() => void) | null = null;
let readySong: Song | null = null; // a chart finished while the player was elsewhere
const queued = new Set<string>();
// For the test scripts and the sample maker (scripts/): the run on screen, timings, and "write this chart".
const hooks: any = ((window as any).__hl = {
  run: null, startMs: 0, job: currentJob,
  async make(id: string, part: Part, difficulty: Difficulty) {
    const song = await getSong(id);
    if (!song) throw new Error("no such song");
    await (await loadPipe()).makeChart(song, part, difficulty);
    return { text: song.charts[chartKey(part, difficulty)], duration: song.duration, ms: Math.round(currentJob()?.took || 0) };
  },
  remove: removeSong,
});

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
function el<T extends HTMLElement = HTMLElement>(html: string): T {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as T;
}
function show(node: HTMLElement, onLeave: (() => void) | null = null) {
  leave?.();
  leave = onLeave;
  root.replaceChildren(node);
}
const stars = (n: number) => `<span class="stars" role="img" aria-label="${n} of 5 stars">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>`;
const partOf = (): PlayPart => (PARTS.some((p) => p.id === settings().part) ? settings().part : "guitar");
function cover(song: Song) {
  let n = 0;
  for (const ch of song.id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="cover" style="background-color:${INKS[n % INKS.length]}"><span class="cover-name" aria-hidden="true">${esc(song.title)}</span>${song.source === "sample" ? `<span class="tag-sample">Sample</span>` : ""}${song.cover ? `<img src="art/${esc(song.cover)}" alt="" loading="lazy" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover" onerror="this.remove()">` : ""}</span>`;
}
function bestOf(song: Song) {
  let top: { score: number; stars: number } | null = null;
  for (const s of Object.values(song.best)) if (s.score > 0 && (!top || s.score > top.score)) top = s;
  return top;
}
function flyer(song: Song, link: boolean) {
  const best = bestOf(song);
  const body = `${cover(song)}<b>${esc(song.title)}</b><span>${esc(song.artist || "Your song")}</span>${best ? `<span class="best">${stars(best.stars)}<span>${best.score.toLocaleString("en-US")}</span></span>` : ""}${isMaking(song.id) ? `<span class="stamp">SOUNDCHECK</span>` : ""}`;
  return link ? `<a class="flyer paper tape" href="#/song/${encodeURIComponent(song.id)}">${body}</a>` : `<div class="flyer paper tape">${body}</div>`;
}

// ---- toast -------------------------------------------------------------------------------------------------
let toastNode: HTMLElement | null = null;
let toastTimer = 0;
export function toast(text: string, action?: { label: string; run: () => void }) {
  toastNode?.remove();
  clearTimeout(toastTimer);
  const node = toastNode = el(`<div class="toast paper" role="status"><span>${esc(text)}</span>${action ? `<button class="btn">${esc(action.label)}</button>` : ""}</div>`);
  node.querySelector("button")?.addEventListener("click", () => { node.remove(); action!.run(); });
  document.body.append(node);
  toastTimer = window.setTimeout(() => node.remove(), action ? 12000 : 4500);
}

// ---- adding a song -----------------------------------------------------------------------------------------
function durationOf(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio(), url = URL.createObjectURL(file);
    const end = (d: number) => { URL.revokeObjectURL(url); resolve(Number.isFinite(d) && d > 0 ? d : 0); };
    a.preload = "metadata";
    a.onloadedmetadata = () => end(a.duration);
    a.onerror = () => end(0);
    setTimeout(() => end(0), 8000);
    a.src = url;
  });
}
export async function addFile(file: File) {
  if (!/^(audio|video)\//.test(file.type) && !/\.(mp3|flac|ogg|oga|wav|m4a|aac|opus|webm|mp4)$/i.test(file.name)) return toast("That is not a song file.");
  const sha = await sha256Hex(await file.arrayBuffer());
  const id = "u-" + sha.slice(0, 16);
  if (!(await getSong(id))) {
    const duration = await durationOf(file);
    if (!duration) return toast("This browser can't read that file. Try an MP3.");
    const { title, artist } = await describeFile(file);
    const song: Song = { id, title, artist, source: "upload", cover: `cover-${String(1 + (parseInt(sha.slice(0, 6), 16) % 10)).padStart(2, "0")}.webp`, duration, addedAt: Date.now(), audioSha256: sha, charts: {}, best: {} };
    await addSong(song, file);
  }
  go("#/song/" + id);
}
function pickFile(input: HTMLInputElement) {
  input.addEventListener("change", () => { const f = input.files?.[0]; input.value = ""; if (f) void addFile(f); });
}
let veil: HTMLElement | null = null;
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types.includes("Files") || hooks.run) return;
  dragDepth++;
  if (!veil) document.body.append(veil = el(`<div class="dropveil">DROP IT</div>`));
});
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; veil?.remove(); veil = null; } });
window.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); });
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0; veil?.remove(); veil = null;
  const f = e.dataTransfer?.files?.[0];
  if (f && !hooks.run) void addFile(f);
});

// ---- making charts -----------------------------------------------------------------------------------------
function startChart(song: Song, part: Part, difficulty: Difficulty) {
  const id = `${song.id}:${chartKey(part, difficulty)}`;
  if (queued.has(id)) return;
  queued.add(id);
  loadPipe().then((m) => m.makeChart(song, part, difficulty)).catch(() => {}).finally(() => queued.delete(id));
}
const announced = new WeakSet<Job>();
watch((job) => {
  if (!job || job.phase !== "done" || announced.has(job)) return;
  announced.add(job);
  // how much of each instrument the split found, next to the loudest one
  const mean = (row: ArrayLike<number> | undefined) => { let t = 0; const n = row?.length || 0; for (let i = 0; i < n; i++) t += row![i]; return n ? t / n : 0; };
  const loud = Math.max(...STEMS.map((n) => mean(job.levels[n])));
  if (loud > 0 && job.song.source === "upload") {
    const quiet = ["guitar", "bass"].filter((n) => mean(job.levels[n]) < loud * QUIET);
    hooks.lastLevels = Object.fromEntries(STEMS.map((n) => [n, Math.round((mean(job.levels[n]) / loud) * 100)]));
    void saveQuietParts(job.song, quiet).catch(() => {});
  }
  hooks.lastJob = { ms: Math.round(job.took), gear: job.gearTotal, device: job.device, song: job.song.id, key: chartKey(job.part, job.difficulty) };
  if (location.hash === "#/song/" + job.song.id && !hooks.run) return; // its own screen shows it
  readySong = job.song;
  if (hooks.run) toast(`${job.song.title} is ready`);
  else toast(`${job.song.title} is ready`, { label: "Play", run: () => go("#/song/" + job.song.id) });
});

/** True when this browser has no working WebGPU, so charting a song runs on the slow path. */
let slowPromise: Promise<boolean> | null = null;
function slowHere(): Promise<boolean> {
  slowPromise ??= (async () => {
    const gpu = (navigator as any).gpu;
    if (!gpu) return true;
    try { return !(await Promise.race([gpu.requestAdapter(), new Promise((r) => setTimeout(() => r(undefined), 1500))])) ; } catch { return true; }
  })();
  return slowPromise;
}

// ---- home --------------------------------------------------------------------------------------------------
async function home() {
  const songs = await listSongs();
  const samples = songs.filter((s) => s.source === "sample"), sample = samples[0];
  const mine = songs.length - samples.length;
  const phone = matchMedia("(pointer: coarse)").matches && Math.min(innerWidth, innerHeight) < 700;
  const note = phone ? "Best with a keyboard or a guitar controller. Adding your own songs needs a computer."
    : (await slowHere()) ? "Samples play fine here. Your own songs take several minutes to chart in this browser; Chrome or Edge is much faster." : "";
  const node = el(`
    <main class="screen wall"><div class="home">
      <header><h1 class="logo">${esc(BRAND.name)}</h1><p class="tag">${esc(BRAND.tagline)}</p></header>
      <div class="choices">
        ${sample ? `<span class="ticket-wrap"><button class="ticket ticket-red" id="now"><span class="ticket-small">Sample song</span><span class="ticket-big">Play now</span><span class="ticket-sub">${esc(sample.title)} · ${esc(sample.artist)}</span></button></span>` : ""}
        <span class="ticket-wrap"><label class="ticket ticket-paper" tabindex="0"><input type="file" accept="audio/*,.mp3,.flac,.ogg,.wav,.m4a,.opus" hidden><span class="ticket-small">Your song</span><span class="ticket-big">Drop it in</span><span class="ticket-sub">Stays on your computer</span></label></span>
      </div>
      <p class="warm" hidden></p>
      ${note ? `<p class="note paper">${note}</p>` : ""}
      <section class="shelf"><h2 class="shelf-name">${samples.length} sample songs${mine ? ` · ${mine} of yours` : ""}</h2>
      <nav class="strip" aria-label="Songs">${songs.map((s) => flyer(s, true)).join("")}</nav></section>
      <footer class="foot"><button class="link" id="controls">Controls</button><button class="link" id="about">About</button></footer>
    </div></main>`);
  node.querySelector("#now")?.addEventListener("click", () => void playDefault(sample!));
  const input = node.querySelector<HTMLInputElement>("input[type=file]")!;
  pickFile(input);
  input.parentElement!.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  node.querySelector("#controls")!.addEventListener("click", () => openControls());
  node.querySelector("#about")!.addEventListener("click", () => openAbout(songs));
  // a flyer's SOUNDCHECK stamp comes off when its chart is done
  let was = currentJob()?.phase;
  const off = watch((job) => { if (job?.phase !== was) { was = job?.phase; if (job?.phase === "done" || job?.phase === "error") void home(); } });
  // the chart maker's files arriving in the background (it starts while a sample plays)
  const warm = node.querySelector<HTMLElement>(".warm")!;
  const tick = async () => {
    if (!pipe) return;
    const st = (await import("../engine/models")).downloadState("guitar");
    const on = Boolean(st && !st.done && !st.error && st.total > 0);
    warm.hidden = !on;
    if (on) warm.textContent = `Getting ready for your songs: ${Math.round(st!.loaded / 1048576)} of ${Math.round(st!.total / 1048576)} MB, one time`;
  };
  const timer = window.setInterval(() => void tick(), 700);
  void tick();
  show(node, () => { off(); clearInterval(timer); });
}

async function playDefault(song: Song) {
  const charts = await chartsOf(song);
  const st = settings();
  const key = [chartKey(partOf(), st.difficulty), "guitar:medium", ...Object.keys(charts)].find((k) => charts[k]);
  if (!key) { go("#/song/" + song.id); return; }
  const [part, difficulty] = key.split(":") as [PlayPart, Difficulty];
  void play(song, part, difficulty);
}

// ---- song --------------------------------------------------------------------------------------------------
async function songScreen(id: string) {
  const song = await getSong(id);
  if (!song) { go("#/"); return; }
  const charts = await chartsOf(song);
  const st = settings();
  let part: PlayPart = partOf();
  let level: Difficulty = st.difficulty;
  // open on something already written when there is one
  if (!charts[chartKey(part, level)]) {
    const have = Object.keys(charts).find((k) => k.startsWith(part + ":")) || Object.keys(charts)[0];
    if (have && !isMaking(song.id)) [part, level] = have.split(":") as [PlayPart, Difficulty];
  }
  const sample = song.source === "sample" ? null : (await listSongs()).find((s) => s.source === "sample") || null;
  const node = el(`
    <main class="screen wall"><div class="song">
      <a class="link back" href="#/">← Songs</a>
      <div class="bill">
        ${flyer(song, false)}
        <div class="setup">
          <div><div class="label">Instrument</div><div class="parts"></div></div>
          <div><div class="label">Level</div><div class="tabs" role="tablist"></div><p class="hint" hidden></p></div>
          <div class="action"></div>
        </div>
      </div>
    </div></main>`);
  const partsBox = node.querySelector(".parts")!, tabsBox = node.querySelector(".tabs")!, action = node.querySelector<HTMLElement>(".action")!, hint = node.querySelector<HTMLElement>(".hint")!;
  let stopCanvas: (() => void) | null = null;
  let shown = "";

  const draw = () => {
    partsBox.innerHTML = PARTS.map((p) => `<button class="part${p.id === part ? " on" : ""}" data-part="${p.id}" aria-pressed="${p.id === part}"><img src="art/${p.art}" alt="">${p.name}</button>`).join("");
    tabsBox.innerHTML = LEVELS.map((l) => {
      const best = song.best[chartKey(part, l.id)];
      return `<button class="tab${l.id === level ? " on" : ""}" role="tab" aria-selected="${l.id === level}" data-level="${l.id}">${l.name}${best && best.score > 0 ? stars(best.stars) : ""}</button>`;
    }).join("");
    const quiet = song.quietParts || [], other = PARTS.find((p) => p.id !== part)!;
    hint.hidden = !quiet.includes(part);
    if (!hint.hidden) hint.textContent = quiet.includes(other.id) ? `Not much ${part} in this song, so its notes may feel off.` : `Not much ${part} in this song. ${other.name} will play better.`;
    const key = chartKey(part, level), job = currentJob();
    const busy = job && job.phase !== "done" && job.phase !== "error" && (job.song.id === song.id || queued.has(`${song.id}:${key}`));
    const failed = job && job.phase === "error" && job.song.id === song.id && job.part === part && job.difficulty === level;
    const state = charts[key] ? "play" : busy ? "check" : failed ? "oops" : "write";
    if (state === shown && state === "check") return;
    shown = state;
    stopCanvas?.(); stopCanvas = null;
    if (state === "play") {
      action.innerHTML = `<span class="ticket-wrap"><button class="ticket ticket-red" id="go"><span class="ticket-small">${PARTS.find((p) => p.id === part)!.name} · ${LEVELS.find((l) => l.id === level)!.name}</span><span class="ticket-big">Play</span></button></span>${song.source === "upload" ? `<button class="link remove" id="remove">Remove song</button>` : ""}`;
      action.querySelector("#go")!.addEventListener("click", () => void play(song, part, level));
      action.querySelector("#remove")?.addEventListener("click", async () => { await removeSong(song.id); go("#/"); });
    } else if (state === "check") {
      action.innerHTML = `<div class="soundcheck paper tape"><h3>Soundcheck<small></small></h3><p class="gear" hidden></p><canvas></canvas><ol class="steps"><li>Gear</li><li>Split the band</li><li>Find the beat</li><li>Write the notes</li></ol></div>${sample ? `<button class="btn" id="meanwhile">Play ${esc(sample.title)} while you wait</button>` : ""}`;
      stopCanvas = soundcheck(action.querySelector(".soundcheck")!);
      action.querySelector("#meanwhile")?.addEventListener("click", () => void playDefault(sample!));
    } else if (state === "oops") {
      action.innerHTML = `<div class="oops paper"><p>${esc(job!.error || "The chart could not be made.")}</p><button class="btn" id="again">Try again</button></div>`;
      action.querySelector("#again")!.addEventListener("click", () => { startChart(song, part, level); draw(); });
    } else {
      action.innerHTML = `<span class="ticket-wrap"><button class="ticket ticket-paper" id="write"><span class="ticket-small">${PARTS.find((p) => p.id === part)!.name} · ${LEVELS.find((l) => l.id === level)!.name}</span><span class="ticket-big">Write it</span></button></span>`;
      action.querySelector("#write")!.addEventListener("click", () => { startChart(song, part, level); draw(); });
    }
  };
  partsBox.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-part]");
    if (b) { part = b.dataset.part as PlayPart; saveSettings({ part }); draw(); }
  });
  tabsBox.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-level]");
    if (b) { level = b.dataset.level as Difficulty; saveSettings({ difficulty: level }); draw(); }
  });
  let phase = currentJob()?.phase;
  const off = watch((job) => {
    if (job?.phase === phase) return;
    phase = job?.phase;
    if (job?.phase === "done" && job.song.id === song.id) { charts[chartKey(job.part, job.difficulty)] = job.song.charts[chartKey(job.part, job.difficulty)]; part = job.part as PlayPart; level = job.difficulty; }
    draw();
  });
  show(node, () => { off(); stopCanvas?.(); });
  // a new song starts its first chart by itself
  if (song.source === "upload" && !Object.keys(charts).length && !isMaking(song.id)) startChart(song, part, level);
  draw();
}

/** The soundcheck picture: each instrument's sound appearing as the band is split, then the notes landing. */
function soundcheck(box: HTMLElement): () => void {
  const canvas = box.querySelector("canvas")!, g = canvas.getContext("2d")!, clock = box.querySelector("small")!, gear = box.querySelector<HTMLElement>(".gear")!, steps = [...box.querySelectorAll("li")];
  const INK: Record<string, string> = { drums: "#e2472a", bass: "#1f8a83", guitar: "#c9951a", vocals: "#1a1410", other: "#8a6f4d" };
  let raf = 0, slowKnown = false;
  void slowHere().then((v) => { slowKnown = v; });
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const job = currentJob();
    if (!job) return;
    const dpr = Math.min(2, devicePixelRatio || 1), W = canvas.clientWidth, H = canvas.clientHeight;
    if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const secs = Math.floor((performance.now() - job.startedAt) / 1000);
    clock.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    const mb = (n: number) => Math.round(n / 1048576);
    const fetching = job.gearTotal > 0 && !job.gearDone && job.gearLoaded < job.gearTotal;
    steps[0].textContent = "Gear";
    gear.hidden = !fetching;
    const slow = !fetching && (job.device === "cpu" || (slowKnown && job.device !== "webgpu")) && job.phase !== "done";
    gear.hidden = !fetching && !slow;
    if (slow) { gear.textContent = "This browser has no WebGPU, so this takes several minutes. Chrome or Edge is much faster."; gear.style.setProperty("--p", "0"); }
    if (fetching) { gear.textContent = `One-time download: ${mb(job.gearLoaded)} of ${mb(job.gearTotal)} MB. Your next songs skip this.`; gear.style.setProperty("--p", String(job.gearLoaded / job.gearTotal)); }
    const hasStems = Object.keys(job.levels).length > 0;
    const on = [!job.gearDone, !job.splitDone && (hasStems || job.phase === "split"), job.phase === "beat" && !job.beatDone, job.phase === "notes"];
    const done = [job.gearDone, job.splitDone, job.beatDone, false];
    steps.forEach((li, i) => { li.className = done[i] ? "done" : on[i] ? "on" : ""; });

    const x0 = 58, x1 = W - 2, rowH = 19, frames = Math.max(1, Math.round(job.seconds * 10));
    g.font = "600 11px Oswald, Arial"; g.textBaseline = "middle";
    STEMS.forEach((name, r) => {
      const y = 10 + r * (rowH + 3), row = job.levels[name] || [];
      g.fillStyle = "#1a1410"; g.globalAlpha = row.length ? 1 : 0.45; g.textAlign = "left";
      g.fillText(name.toUpperCase(), 0, y);
      g.globalAlpha = 0.25; g.fillRect(x0, y - 0.5, x1 - x0, 1); g.globalAlpha = 1;
      g.fillStyle = INK[name];
      for (let x = x0; x < x1; x += 3) {
        const a = Math.floor(((x - x0) / (x1 - x0)) * frames), b = Math.max(a + 1, Math.floor(((x + 3 - x0) / (x1 - x0)) * frames));
        let v = 0;
        for (let i = a; i < b && i < row.length; i++) if (row[i] > v) v = row[i];
        if (v > 0) { const h = Math.max(1.5, (v / 255) * rowH); g.fillRect(x, y - h / 2, 2, h); }
        else if (a >= row.length && job.mix.length) { // not split yet: the whole song's outline, faint
          let m = 0;
          for (let i = a; i < b && i < job.mix.length; i++) if (job.mix[i] > m) m = job.mix[i];
          if (m > 0) { g.globalAlpha = 0.16; g.fillStyle = "#1a1410"; g.fillRect(x, y - (m / 255) * rowH * 0.4, 2, (m / 255) * rowH * 0.8); g.globalAlpha = 1; g.fillStyle = INK[name]; }
        }
      }
    });
    // the fretboard strip the notes land on
    const sy = 10 + 5 * (rowH + 3) + 2, sh = H - sy - 2;
    g.fillStyle = "#2b140b"; g.fillRect(x0, sy, x1 - x0, sh);
    g.fillStyle = "#1a1410"; g.globalAlpha = job.notes.size ? 1 : 0.45; g.fillText("NOTES", 0, sy + sh / 2); g.globalAlpha = 1;
    if (job.phase === "beat" || (job.beatDone && !job.notes.size)) {
      const upTo = job.beatDone ? 1 : job.progress;
      g.fillStyle = "rgba(239,226,196,.5)";
      for (let i = 0; i < 96 * upTo; i++) g.fillRect(x0 + ((x1 - x0) * i) / 96, sy + (i % 4 ? sh * 0.3 : 0), 1, i % 4 ? sh * 0.4 : sh);
    }
    for (const notes of job.notes.values()) {
      for (const [pos, bits] of notes) {
        const x = x0 + pos * (x1 - x0);
        for (let lane = 0; lane < 5; lane++) if (bits & (1 << lane)) { g.fillStyle = LANE[lane]; g.fillRect(x - 1, sy + 3 + (lane * (sh - 6)) / 5, 2.5, (sh - 6) / 5 - 1); }
      }
    }
  };
  frame();
  return () => cancelAnimationFrame(raf);
}

/** Fetches a file whole, reporting how much has arrived (0..1) when the size is known and it takes a moment. */
async function fetchWithProgress(url: string, onProgress: (p: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("The song could not be fetched. Check your connection.");
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body || !total) return res.arrayBuffer();
  const reader = res.body.getReader(), parts: Uint8Array[] = [], t0 = performance.now();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (performance.now() - t0 > 400) onProgress(Math.min(1, got / total));
  }
  const out = new Uint8Array(got);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out.buffer;
}

// ---- play --------------------------------------------------------------------------------------------------
async function play(song: Song, part: PlayPart, difficulty: Difficulty) {
  const t0 = performance.now();
  // Safari only lets sound start inside the tap itself, and the song's own audio is made after the files arrive:
  // a silent blip now, while the tap still counts, opens sound for the page.
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (Ctx) { const c: AudioContext = new Ctx(), b = c.createBufferSource(); b.buffer = c.createBuffer(1, 1, 22050); b.connect(c.destination); b.start(0); void c.resume().catch(() => {}); setTimeout(() => void c.close().catch(() => {}), 1500); }
  } catch { /* no sound on this browser: the run says so */ }
  const node = el(`<main class="play"><canvas></canvas><button class="pause-btn" aria-label="Pause"></button><div class="loading"><b>${esc(song.title)}</b><span>${esc(song.artist)}</span><i class="bar" hidden><i></i></i></div></main>`);
  let run: import("../game/run").Run | null = null, gone = false, curtain: HTMLElement | null = null;
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && run && !document.querySelector("dialog[open]")) { e.preventDefault(); run.paused ? void run.resume() : run.pause(); } };
  const onBack = () => { /* leaving by the back button */ };
  show(node, () => { gone = true; run?.dispose(); hooks.run = null; window.removeEventListener("keydown", onKey); window.removeEventListener("hashchange", onBack); });
  window.addEventListener("keydown", onKey);
  const quit = () => go("#/song/" + song.id);
  const paused = (is: boolean) => {
    curtain?.remove(); curtain = null;
    if (!is) return;
    curtain = el(`<div class="curtain"><div class="card paper tape"><h2>Paused</h2><button class="btn main" data-do="resume">Resume</button><button class="btn" data-do="restart">Restart</button><button class="btn" data-do="controls">Controls</button><button class="btn" data-do="quit">Quit</button></div></div>`);
    curtain.addEventListener("click", (e) => {
      const what = (e.target as HTMLElement).closest<HTMLElement>("[data-do]")?.dataset.do;
      if (what === "resume") void run!.resume();
      else if (what === "restart") void run!.restart();
      else if (what === "controls") openControls();
      else if (what === "quit") quit();
    });
    node.append(curtain);
    curtain.querySelector<HTMLElement>("button")!.focus();
  };
  try {
    const bar = node.querySelector<HTMLElement>(".bar")!;
    const [charts, audio] = await Promise.all([chartsOf(song), song.source === "sample" && song.audioUrl
      ? fetchWithProgress(song.audioUrl, (p) => { bar.hidden = false; (bar.firstElementChild as HTMLElement).style.width = `${Math.round(p * 100)}%`; })
      : audioOf(song).then((b) => b.arrayBuffer())]);
    const chartText = charts[chartKey(part, difficulty)];
    if (!chartText) throw new Error("That chart is not written yet.");
    const { Run } = await import("../game/run");
    run = await Run.create({
      canvas: node.querySelector("canvas")!, chartText, audio, part, difficulty, title: song.title, artist: song.artist,
      onPause: paused,
      onFinish: (r) => void finished(song, part, difficulty, r),
    });
    if (gone) { run.dispose(); return; }
    hooks.run = run;
    node.querySelector(".loading")!.remove();
    node.querySelector(".pause-btn")!.addEventListener("click", () => run!.pause());
    await run.start();
    hooks.startMs = Math.round(performance.now() - t0);
    if (readySong?.id === song.id) readySong = null;
    // while a sample plays, the chart maker's files start arriving for the player's own songs
    // (not on a phone or mobile data: it is hundreds of megabytes for a device that is not the one to chart on)
    const net = (navigator as any).connection, touch = matchMedia("(pointer: coarse)").matches;
    if (song.source === "sample" && !(touch && (Math.min(innerWidth, innerHeight) < 700 || !net)) && net?.type !== "cellular") void loadPipe().then((m) => m.warmUp());
  } catch (err: any) {
    console.error(err);
    if (!gone) { quit(); setTimeout(() => toast(/audio/i.test(String(err?.message || err)) || !(window as any).AudioContext ? "This browser can't play the song. Try Chrome, Edge or Firefox on a computer." : String(err?.message || err)), 60); }
  }
}

async function finished(song: Song, part: PlayPart, difficulty: Difficulty, r: RunResult) {
  const key = chartKey(part, difficulty);
  let best = false;
  const before = song.best[key]?.score || 0;
  try { if (r.score > 0) best = await saveScore(song, key, { score: r.score, stars: r.stars, percent: r.percent, streak: r.maxCombo, at: Date.now() }); } catch (err) { console.error(err); }
  const next = readySong && readySong.id !== song.id ? readySong : null;
  const node = el(`
    <main class="screen wall"><div class="results"><div class="setlist paper tape">
      <div class="who">${esc(song.artist || "Your song")} · ${PARTS.find((p) => p.id === part)!.name} · ${LEVELS.find((l) => l.id === difficulty)!.name}</div>
      <h2>${esc(song.title)}</h2>
      ${stars(r.stars)}
      <div class="score">${r.score.toLocaleString("en-US")}</div>
      ${!best && before > 0 ? `<div class="prev">Your best ${before.toLocaleString("en-US")}</div>` : ""}
      ${best && r.score > 0 ? `<span class="stamp">NEW BEST</span>` : ""}
      <div class="facts"><div><b>${r.percent}%</b><span>Notes hit</span></div><div><b>${r.maxCombo}</b><span>Best streak</span></div></div>
      ${next
        ? `<span class="ticket-wrap"><button class="ticket ticket-red" id="next"><span class="ticket-small">Your song is ready</span><span class="ticket-big">Play it</span><span class="ticket-sub">${esc(next.title)}</span></button></span><button class="link" id="again">Play again</button>`
        : `<span class="ticket-wrap"><button class="ticket ticket-red" id="again"><span class="ticket-small">One more</span><span class="ticket-big">Play again</span></button></span>`}
      <div class="after"><a class="link" href="#/song/${encodeURIComponent(song.id)}">Another level</a><a class="link" href="#/">Songs</a></div>
    </div></div></main>`);
  node.querySelector("#again")!.addEventListener("click", () => void play(song, part, difficulty));
  node.querySelector("#next")?.addEventListener("click", () => go("#/song/" + next!.id));
  hooks.result = r;
  show(node);
  node.querySelector<HTMLElement>(".ticket")!.focus();
}

// ---- routes ------------------------------------------------------------------------------------------------
/** Goes to a screen, also when the address already says so (a song played from its own screen). */
function go(hash: string) {
  if ((location.hash || "#/") === hash) route(); else location.hash = hash;
}
function route() {
  const m = location.hash.match(/^#\/song\/(.+)$/);
  if (m) void songScreen(decodeURIComponent(m[1]));
  else void home();
}
export function startApp() {
  document.title = BRAND.name;
  window.addEventListener("hashchange", route);
  route();
}
