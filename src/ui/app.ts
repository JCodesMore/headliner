// The one screen. The stage (plates, live highway, instruments) never goes away; the papers taped over it change:
// the setlist to choose a song, instrument and level or to drop your own, the soundcheck while your song is
// charted, the ticket with your results, the pause card. Nothing starts until you choose.
import "./styles.css";
import { BRAND } from "../brand";
import { addSong, audioOf, chartKey, chartsOf, describeFile, getSong, listSongs, removeSong, saveQuietParts, saveScore, type Song } from "../store/library";
import { saveSettings, settings } from "../store/settings";
import type { Job } from "../engine/pipeline";
import type { Difficulty } from "../engine/charter";
import type { Part } from "../engine/models";
import type { RunResult } from "../game/run";
import { LANE } from "../game/colors";
import { Stage } from "../game/stage";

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
const PARTS: Array<{ id: PlayPart; name: string }> = [{ id: "guitar", name: "Guitar" }, { id: "bass", name: "Bass" }, { id: "drums", name: "Drums" }];
const LEVELS: Array<{ id: Difficulty; name: string }> = [{ id: "easy", name: "Easy" }, { id: "medium", name: "Medium" }, { id: "hard", name: "Hard" }, { id: "expert", name: "Expert" }];

const root = document.getElementById("app")!;
let stage: Stage;
const queued = new Set<string>();
let readySong: Song | null = null; // a chart finished while the player was in a song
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
const starRow = (n: number, cls = "stars") => `<span class="${cls}" role="img" aria-label="${n} of 5 stars">${"★".repeat(n)}<i>${"★".repeat(5 - n)}</i></span>`;
const partOf = (): PlayPart => (PARTS.some((p) => p.id === settings().part) ? settings().part : "guitar");
const phone = () => matchMedia("(pointer: coarse)").matches && Math.min(innerWidth, innerHeight) < 700;

// ---- toast -------------------------------------------------------------------------------------------------
let toastNode: HTMLElement | null = null;
let toastTimer = 0;
export function toast(text: string, action?: { label: string; run: () => void }) {
  toastNode?.remove();
  clearTimeout(toastTimer);
  const node = toastNode = el(`<div class="toast" role="status"><span>${esc(text)}</span>${action ? `<button class="chip">${esc(action.label)}</button>` : ""}</div>`);
  node.querySelector("button")?.addEventListener("click", () => { node.remove(); action!.run(); });
  document.body.append(node);
  toastTimer = window.setTimeout(() => node.remove(), action ? 12000 : 4500);
}

// ---- the papers on the stage -------------------------------------------------------------------------------
/** Puts one paper card on the stage (sliding the last one away) and returns it. */
let current: HTMLElement | null = null;
let leave: (() => void) | null = null;
function mount(node: HTMLElement, onLeave: (() => void) | null = null) {
  leave?.(); leave = onLeave;
  const old = current;
  current = node;
  if (old) { old.classList.add("out"); old.addEventListener("animationend", () => old.remove(), { once: true }); setTimeout(() => old.remove(), 700); }
  stage.ui.append(node);
}
function unmount() {
  leave?.(); leave = null;
  const old = current; current = null;
  if (old) { old.classList.add("out"); setTimeout(() => old.remove(), 600); }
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
  selected = id;
  void setlist(true);
}
let veil: HTMLElement | null = null;
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types.includes("Files") || hooks.run) return;
  dragDepth++;
  if (!veil) document.body.append(veil = el(`<div class="dropveil"><span>Drop it on the stage</span></div>`));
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
  const mean = (row: ArrayLike<number> | undefined) => { let t = 0; const n = row?.length || 0; for (let i = 0; i < n; i++) t += row![i]; return n ? t / n : 0; };
  const loud = Math.max(...STEMS.map((n) => mean(job.levels[n])));
  if (loud > 0 && job.song.source === "upload") {
    const quiet = ["guitar", "bass"].filter((n) => mean(job.levels[n]) < loud * QUIET);
    hooks.lastLevels = Object.fromEntries(STEMS.map((n) => [n, Math.round((mean(job.levels[n]) / loud) * 100)]));
    void saveQuietParts(job.song, quiet).catch(() => {});
  }
  hooks.lastJob = { ms: Math.round(job.took), gear: job.gearTotal, device: job.device, song: job.song.id, key: chartKey(job.part, job.difficulty) };
  if (hooks.run) { readySong = job.song; toast(`${job.song.title} is ready`); }
});

/** True when this browser has no working WebGPU, so charting a song runs on the slow path. */
let slowPromise: Promise<boolean> | null = null;
function slowHere(): Promise<boolean> {
  slowPromise ??= (async () => {
    const gpu = (navigator as any).gpu;
    if (!gpu) return true;
    try { return !(await Promise.race([gpu.requestAdapter(), new Promise((r) => setTimeout(() => r(undefined), 1500))])); } catch { return true; }
  })();
  return slowPromise;
}

// ---- the setlist ---------------------------------------------------------------------------------------------
let selected = "";
let setlistToken = 0;
async function setlist(fresh = false) {
  const token = ++setlistToken;
  const songs = await listSongs();
  if (token !== setlistToken) return;
  if (!songs.some((s) => s.id === selected)) selected = songs[0]?.id || "";
  let song = songs.find((s) => s.id === selected) || null;
  let part: PlayPart = partOf();
  let level: Difficulty = settings().difficulty;
  let charts: Record<string, string> = song ? await chartsOf(song) : {};
  if (token !== setlistToken) return;
  const card = el(`
    <section class="card setlist" aria-label="Setlist">
      <i class="tape tl"></i><i class="tape tr"></i>
      <h2><span class="star" aria-hidden="true">★</span>Setlist<span class="star" aria-hidden="true">★</span></h2>
      <ol class="songs" role="listbox" aria-label="Songs"></ol>
      <label class="drop" tabindex="0"><input type="file" accept="audio/*,.mp3,.flac,.ogg,.wav,.m4a,.opus" hidden>
        <svg viewBox="0 0 220 60" aria-hidden="true"><g class="wave">${[10, 18, 30, 15, 8, 19, 26, 12, 6, 11, 4].map((h, i) => `<rect x="${92 - 8 - i * 8}" y="${30 - h}" width="4" height="${h * 2}"/><rect x="${128 + i * 8}" y="${30 - h}" width="4" height="${h * 2}"/>`).join("")}</g><path class="arrow" d="M104 6h12v26h14l-20 22-20-22h14z"/><path class="tray" d="M84 46v10h52V46" fill="none"/></svg>
        <b>Drop your own song</b><span class="sub">It is charted right here, on your computer</span></label>
      <div class="pick">
        <div class="choose" role="radiogroup" aria-label="Instrument" data-row="part"></div>
        <div class="choose" role="radiogroup" aria-label="Level" data-row="level"></div>
      </div>
      <div class="action"></div>
      <p class="hint" hidden></p>
      <footer><span>Built with <a href="${BRAND.autochartUrl}" target="_blank" rel="noopener">Autochart</a></span><button class="lnk" id="controls">Controls</button><button class="lnk" id="about">About</button></footer>
    </section>`);
  const list = card.querySelector<HTMLElement>(".songs")!, action = card.querySelector<HTMLElement>(".action")!, hint = card.querySelector<HTMLElement>(".hint")!;
  const partRow = card.querySelector<HTMLElement>("[data-row=part]")!, levelRow = card.querySelector<HTMLElement>("[data-row=level]")!;
  const drop = card.querySelector<HTMLElement>(".drop")!, input = drop.querySelector("input")!;
  input.addEventListener("change", () => { const f = input.files?.[0]; input.value = ""; if (f) void addFile(f); });
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  if (phone()) drop.querySelector(".sub")!.textContent = "Best on a computer: charting takes a while on a phone";
  card.querySelector("#controls")!.addEventListener("click", () => openControls());
  card.querySelector("#about")!.addEventListener("click", () => openAbout(songs));
  let stopCanvas: (() => void) | null = null;
  let shown = "";

  const rows = () => {
    list.innerHTML = songs.map((s, i) => {
      const best = s.best[chartKey(part, level)];
      return `<li role="option" aria-selected="${s.id === selected}" class="${s.id === selected ? "on" : ""}" data-id="${esc(s.id)}" tabindex="${s.id === selected ? 0 : -1}">
        <span class="n">${s.id === selected ? "" : i + 1}</span><span class="t"><b>${esc(s.title)}</b><span>${esc(s.artist || "Your song")}</span></span>
        ${best && best.score > 0 ? starRow(best.stars, "best") : isMaking(s.id) ? `<span class="best busy">charting</span>` : s.source === "upload" && !Object.keys(s.charts).length ? `<span class="best">new</span>` : ""}</li>`;
    }).join("");
    list.querySelector("li.on")?.scrollIntoView({ block: "nearest" });
  };
  const choose = () => {
    partRow.innerHTML = PARTS.map((p) => `<button role="radio" aria-checked="${p.id === part}" class="${p.id === part ? "on" : ""}" data-part="${p.id}">${p.name}</button>`).join("");
    levelRow.innerHTML = LEVELS.map((l) => `<button role="radio" aria-checked="${l.id === level}" class="${l.id === level ? "on" : ""}" data-level="${l.id}">${l.name}</button>`).join("");
  };
  const draw = () => {
    rows(); choose();
    if (!song) { action.innerHTML = ""; return; }
    const quiet = song.quietParts || [], other = PARTS.find((p) => p.id !== part && p.id !== "drums")!;
    hint.hidden = !quiet.includes(part);
    if (!hint.hidden) hint.textContent = quiet.includes(other.id) ? `Not much ${part} in this song, so its notes may feel off.` : `Not much ${part} in this song. ${other.name} will play better.`;
    const key = chartKey(part, level), job = currentJob();
    const busy = job && job.phase !== "done" && job.phase !== "error" && (job.song.id === song.id || queued.has(`${song.id}:${key}`));
    const failed = job && job.phase === "error" && job.song.id === song.id && job.part === part && job.difficulty === level;
    const state = charts[key] ? "play" : busy ? "check" : failed ? "oops" : "write";
    card.classList.toggle("checking", state === "check");
    if (state === shown && state === "check") return;
    shown = state;
    stopCanvas?.(); stopCanvas = null;
    if (state === "play") {
      action.innerHTML = `<button class="slab" id="go"><span>Play</span></button>${song.source === "upload" ? `<button class="lnk remove" id="remove">Remove song</button>` : ""}`;
      action.querySelector("#go")!.addEventListener("click", () => void play(song!, part, level));
      action.querySelector("#remove")?.addEventListener("click", async () => { await removeSong(song!.id); selected = ""; void setlist(); });
    } else if (state === "check") {
      const sample = songs.find((s) => s.source === "sample");
      action.innerHTML = `<div class="soundcheck"><h3>Soundcheck<small></small></h3><p class="gear" hidden></p><canvas></canvas><ol class="steps"><li>Gear</li><li>Split the band</li><li>Find the beat</li><li>Write the notes</li></ol></div>${sample ? `<button class="lnk" id="meanwhile">Play ${esc(sample.title)} while you wait</button>` : ""}`;
      stopCanvas = soundcheck(action.querySelector(".soundcheck")!);
      action.querySelector("#meanwhile")?.addEventListener("click", () => void playDefault(sample!));
    } else if (state === "oops") {
      action.innerHTML = `<div class="oops"><p>${esc(job!.error || "The chart could not be made.")}</p><button class="slab small" id="again"><span>Try again</span></button></div>`;
      action.querySelector("#again")!.addEventListener("click", () => { startChart(song!, part, level); draw(); });
    } else {
      action.innerHTML = `<button class="slab" id="write"><span>Chart it</span></button>`;
      action.querySelector("#write")!.addEventListener("click", () => { startChart(song!, part, level); draw(); });
    }
  };
  const pickSong = async (id: string) => {
    if (id === selected) return;
    selected = id;
    history.replaceState(null, "", "#/song/" + encodeURIComponent(id));
    song = songs.find((s) => s.id === id) || null;
    charts = song ? await chartsOf(song) : {};
    shown = "";
    // a song you dropped starts charting on its own
    if (song && song.source === "upload" && !Object.keys(charts).length && !isMaking(song.id)) startChart(song, part, level);
    draw();
  };
  list.addEventListener("click", (e) => { const li = (e.target as HTMLElement).closest<HTMLElement>("[data-id]"); if (li) void pickSong(li.dataset.id!); });
  card.querySelector(".pick")!.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-part], [data-level]");
    if (!b) return;
    if (b.dataset.part) { part = b.dataset.part as PlayPart; saveSettings({ part }); stage.showPart(part); }
    if (b.dataset.level) { level = b.dataset.level as Difficulty; saveSettings({ difficulty: level }); }
    shown = ""; draw();
  });
  // the keyboard, like a game: up and down for songs, left and right for the level, Enter to play
  const onKey = (e: KeyboardEvent) => {
    if (document.querySelector("dialog[open]") || hooks.run || (e.target as HTMLElement).closest?.("input")) return;
    const i = songs.findIndex((s) => s.id === selected);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = songs[Math.max(0, Math.min(songs.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]; if (n) void pickSong(n.id); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const k = LEVELS.findIndex((l) => l.id === level) + (e.key === "ArrowRight" ? 1 : -1);
      if (k >= 0 && k < LEVELS.length) { e.preventDefault(); level = LEVELS[k].id; saveSettings({ difficulty: level }); shown = ""; draw(); }
    } else if (e.key === "Enter" && !(e.target as HTMLElement).closest?.("button, label, a")) { const go = card.querySelector<HTMLElement>("#go, #write"); if (go) { e.preventDefault(); go.click(); } }
  };
  window.addEventListener("keydown", onKey);
  let phase = currentJob()?.phase;
  const off = watch((job) => {
    if (job?.phase === phase) return;
    phase = job?.phase;
    if (job?.phase === "done" && song && job.song.id === song.id) { charts[chartKey(job.part, job.difficulty)] = job.song.charts[chartKey(job.part, job.difficulty)]; part = job.part as PlayPart; level = job.difficulty; }
    shown = ""; draw();
  });
  // the one-time download of the chart maker, while it arrives in the background
  const warm = el(`<p class="warm" hidden></p>`);
  card.querySelector(".drop")!.after(warm);
  const tickWarm = async () => {
    if (!pipe) return;
    const st = (await import("../engine/models")).downloadState("guitar");
    const on = Boolean(st && !st.done && !st.error && st.total > 0);
    warm.hidden = !on;
    if (on) warm.textContent = `Getting ready for your songs: ${Math.round(st!.loaded / 1048576)} of ${Math.round(st!.total / 1048576)} MB, one time`;
  };
  const timer = window.setInterval(() => void tickWarm(), 700);
  if (!phone()) void slowHere().then((slow) => { if (slow && card.isConnected) { const n = el(`<p class="warm">Your own songs take several minutes to chart in this browser; Chrome or Edge is much faster.</p>`); warm.after(n); } });
  if (!fresh) card.classList.add("again");
  mount(card, () => { off(); stopCanvas?.(); clearInterval(timer); window.removeEventListener("keydown", onKey); });
  if (song && song.source === "upload" && !Object.keys(charts).length && !isMaking(song.id)) startChart(song, part, level);
  draw();
  if (!phone()) list.querySelector<HTMLElement>("li.on")?.focus({ preventScroll: true });
}

async function playDefault(song: Song) {
  const charts = await chartsOf(song);
  const st = settings();
  const key = [chartKey(partOf(), st.difficulty), "guitar:medium", ...Object.keys(charts)].find((k) => charts[k]);
  if (!key) return;
  const [part, difficulty] = key.split(":") as [PlayPart, Difficulty];
  void play(song, part, difficulty);
}

/** The soundcheck picture: each instrument's sound appearing as the band is split, then the notes landing. */
function soundcheck(box: HTMLElement): () => void {
  const canvas = box.querySelector("canvas")!, g = canvas.getContext("2d")!, clock = box.querySelector("small")!, gear = box.querySelector<HTMLElement>(".gear")!, steps = [...box.querySelectorAll("li")];
  const INK: Record<string, string> = { drums: "#c32818", bass: "#1f8a83", guitar: "#c9951a", vocals: "#1c191b", other: "#8a6f4d" };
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
    const slow = !fetching && (job.device === "cpu" || (slowKnown && job.device !== "webgpu")) && job.phase !== "done";
    gear.hidden = !fetching && !slow;
    if (slow) { gear.textContent = "This browser has no WebGPU, so this takes several minutes. Chrome or Edge is much faster."; gear.style.setProperty("--p", "0"); }
    if (fetching) { gear.textContent = `One-time download: ${mb(job.gearLoaded)} of ${mb(job.gearTotal)} MB. Your next songs skip this.`; gear.style.setProperty("--p", String(job.gearLoaded / job.gearTotal)); }
    const hasStems = Object.keys(job.levels).length > 0;
    const on = [!job.gearDone, !job.splitDone && (hasStems || job.phase === "split"), job.phase === "beat" && !job.beatDone, job.phase === "notes"];
    const done = [job.gearDone, job.splitDone, job.beatDone, false];
    steps.forEach((li, i) => { li.className = done[i] ? "done" : on[i] ? "on" : ""; });
    const x0 = 54, x1 = W - 2, rowH = Math.max(10, (H - 40) / 6 - 3), frames = Math.max(1, Math.round(job.seconds * 10));
    g.font = "600 10px 'Libre Franklin', Arial"; g.textBaseline = "middle";
    STEMS.forEach((name, r) => {
      const y = rowH / 2 + 2 + r * (rowH + 3), row = job.levels[name] || [];
      g.fillStyle = "#1c191b"; g.globalAlpha = row.length ? 1 : 0.45; g.textAlign = "left";
      g.fillText(name[0].toUpperCase() + name.slice(1), 0, y);
      g.globalAlpha = 0.25; g.fillRect(x0, y - 0.5, x1 - x0, 1); g.globalAlpha = 1;
      g.fillStyle = INK[name];
      for (let x = x0; x < x1; x += 3) {
        const a = Math.floor(((x - x0) / (x1 - x0)) * frames), b = Math.max(a + 1, Math.floor(((x + 3 - x0) / (x1 - x0)) * frames));
        let v = 0;
        for (let i = a; i < b && i < row.length; i++) if (row[i] > v) v = row[i];
        if (v > 0) { const h = Math.max(1.5, (v / 255) * rowH); g.fillRect(x, y - h / 2, 2, h); }
        else if (a >= row.length && job.mix.length) {
          let m = 0;
          for (let i = a; i < b && i < job.mix.length; i++) if (job.mix[i] > m) m = job.mix[i];
          if (m > 0) { g.globalAlpha = 0.16; g.fillStyle = "#1c191b"; g.fillRect(x, y - (m / 255) * rowH * 0.4, 2, (m / 255) * rowH * 0.8); g.globalAlpha = 1; g.fillStyle = INK[name]; }
        }
      }
    });
    const sy = 2 + 5 * (rowH + 3) + 2, sh = H - sy - 2;
    g.fillStyle = "#211d20"; g.fillRect(x0, sy, x1 - x0, sh);
    g.fillStyle = "#1c191b"; g.globalAlpha = job.notes.size ? 1 : 0.45; g.fillText("Notes", 0, sy + sh / 2); g.globalAlpha = 1;
    if (job.phase === "beat" || (job.beatDone && !job.notes.size)) {
      const upTo = job.beatDone ? 1 : job.progress;
      g.fillStyle = "rgba(255,241,204,.55)";
      for (let i = 0; i < 96 * upTo; i++) g.fillRect(x0 + ((x1 - x0) * i) / 96, sy + (i % 4 ? sh * 0.3 : 0), 1, i % 4 ? sh * 0.4 : sh);
    }
    for (const notes of job.notes.values()) for (const [pos, bits] of notes) {
      const x = x0 + pos * (x1 - x0);
      for (let lane = 0; lane < 5; lane++) if (bits & (1 << lane)) { g.fillStyle = LANE[lane]; g.fillRect(x - 1, sy + 3 + (lane * (sh - 6)) / 5, 2.5, (sh - 6) / 5 - 1); }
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
    if (performance.now() - t0 > 300) onProgress(Math.min(1, got / total));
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
  const loading = el(`<section class="card loading" aria-live="polite"><i class="tape tl"></i><b>${esc(song.title)}</b><span>${esc(song.artist)}</span><i class="bar"><i></i></i></section>`);
  mount(loading);
  let run: import("../game/run").Run | null = null, gone = false, pauseCard: HTMLElement | null = null;
  const pauseBtn = el(`<button class="pause-btn" aria-label="Pause"><i></i><i></i></button>`);
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && run && !document.querySelector("dialog[open]")) { e.preventDefault(); run.paused ? void run.resume() : run.pause(); } };
  const cleanup = () => { gone = true; run?.dispose(); hooks.run = null; window.removeEventListener("keydown", onKey); pauseBtn.remove(); pauseCard?.remove(); };
  leave = cleanup;
  window.addEventListener("keydown", onKey);
  const quit = () => { cleanup(); leave = null; stage.endRun("home"); void setlist(); };
  const paused = (is: boolean) => {
    pauseCard?.remove(); pauseCard = null;
    if (!is) return;
    pauseCard = el(`<section class="card pause"><i class="tape tl"></i><i class="tape tr"></i><h2>Paused</h2><button class="slab" data-do="resume"><span>Resume</span></button><div class="pause-more"><button class="lnk" data-do="restart">Restart</button><button class="lnk" data-do="controls">Controls</button><button class="lnk" data-do="quit">Quit</button></div></section>`);
    pauseCard.addEventListener("click", (e) => {
      const what = (e.target as HTMLElement).closest<HTMLElement>("[data-do]")?.dataset.do;
      if (what === "resume") void run!.resume();
      else if (what === "restart") void run!.restart();
      else if (what === "controls") openControls();
      else if (what === "quit") quit();
    });
    stage.ui.append(pauseCard);
    pauseCard.querySelector<HTMLElement>("button")!.focus();
  };
  try {
    const bar = loading.querySelector<HTMLElement>(".bar > i")!;
    const [charts, audio] = await Promise.all([chartsOf(song), song.source === "sample" && song.audioUrl
      ? fetchWithProgress(song.audioUrl, (p) => { bar.style.width = `${Math.round(p * 100)}%`; })
      : audioOf(song).then((b) => b.arrayBuffer())]);
    bar.style.width = "100%";
    const chartText = charts[chartKey(part, difficulty)];
    if (!chartText) throw new Error("That chart is not written yet.");
    const { Run } = await import("../game/run");
    if (gone) return;
    stage.beginRun(part);
    run = await Run.create({
      stage, chartText, audio, part, difficulty, title: song.title, artist: song.artist,
      onPause: paused,
      onFinish: (r) => void finished(song, part, difficulty, r),
    });
    if (gone) { run.dispose(); return; }
    hooks.run = run;
    leave = null;
    unmount();
    leave = cleanup;
    stage.ui.append(pauseBtn);
    pauseBtn.addEventListener("click", () => run!.pause());
    await run.start();
    hooks.startMs = Math.round(performance.now() - t0);
    if (readySong?.id === song.id) readySong = null;
    // while a sample plays, the chart maker's files start arriving for the player's own songs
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
  leave?.(); leave = null;
  stage.endRun("encore");
  const next = readySong && readySong.id !== song.id ? readySong : null;
  const node = el(`
    <section class="card ticket" aria-label="Results">
      <i class="tape tl"></i><i class="tape tr"></i>
      <div class="frame">
        <h2>${esc(song.title)}</h2>
        <p class="who">${esc(song.artist || "Your song")}</p>
        <p class="meta">${PARTS.find((p) => p.id === part)!.name} · ${LEVELS.find((l) => l.id === difficulty)!.name}</p>
        ${starRow(r.stars, "bigstars")}
        <div class="score">${r.score.toLocaleString("en-US")}</div>
        ${best && r.score > 0 ? `<span class="stamp">New best</span>` : before > 0 ? `<p class="prev">Your best ${before.toLocaleString("en-US")}</p>` : ""}
        <div class="facts"><div><b>${r.percent}%</b><span>Notes hit</span></div><div><b>${r.maxCombo}</b><span>Best streak</span></div></div>
      </div>
      <div class="stub">
        ${next ? `<button class="slab" id="next"><span>Play ${esc(next.title)}</span></button>` : `<button class="slab" id="continue"><span>Continue</span></button>`}
        <button class="lnk" id="again">Play again</button>
      </div>
    </section>`);
  node.querySelector("#again")!.addEventListener("click", () => void play(song, part, difficulty));
  node.querySelector("#continue")?.addEventListener("click", () => { stage.setLook("home", 900); void setlist(); });
  node.querySelector("#next")?.addEventListener("click", () => { selected = next!.id; readySong = null; stage.setLook("home", 900); void setlist(); });
  const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && !(e.target as HTMLElement).closest?.("button")) { e.preventDefault(); node.querySelector<HTMLElement>(".slab")!.click(); } };
  window.addEventListener("keydown", onKey);
  hooks.result = r;
  mount(node, () => window.removeEventListener("keydown", onKey));
  node.querySelector<HTMLElement>(".slab")!.focus({ preventScroll: true });
}

// ---- the arrival -------------------------------------------------------------------------------------------
/** The intro sound: fetched and decoded early, played on the arrival's time zero. */
let clinkBytes: Promise<ArrayBuffer | null> | null = null;
async function clink(ctx: AudioContext): Promise<AudioBuffer | null> {
  const bytes = await clinkBytes;
  if (!bytes) return null;
  try { return await ctx.decodeAudioData(bytes.slice(0)); } catch { return null; }
}
async function arrival() {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (sessionStorage.getItem("headliner.arrived") && reduce) { stage.arrived(); return; }
  clinkBytes = fetch("sound/clink.mp3").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  let ctx: AudioContext | null = null;
  try { ctx = Ctx ? new Ctx({ latencyHint: "interactive" }) : null; } catch { ctx = null; }
  const go = async () => {
    const buf = ctx ? await clink(ctx) : null;
    let delay = 80;
    if (ctx && buf && ctx.state === "running") {
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      gain.gain.value = settings().volume;
      src.buffer = buf; src.connect(gain).connect(ctx.destination);
      const when = ctx.currentTime + 0.08;
      src.start(when);
      src.onended = () => void ctx!.close().catch(() => {});
      delay = 80 + ((ctx as any).outputLatency || ctx.baseLatency || 0) * 1000;
    }
    stage.arrive(delay);
    sessionStorage.setItem("headliner.arrived", "1");
  };
  // Sound may only start after a key or a tap unless this browser already allows it.
  if (ctx) { try { await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 250))]); } catch { /* blocked */ } }
  // (The dev server always waits here, so a preview pane that opens it stays silent; tests pass ?autoplay.)
  const devHold = import.meta.env.DEV && !new URLSearchParams(location.search).has("autoplay");
  if (!devHold && (!ctx || ctx.state === "running")) { await go(); return; }
  const gate = el(`<button class="gate"><b>${phone() ? "Tap to take the stage" : "Press any key"}</b><span>Sound on</span></button>`);
  stage.ui.append(gate);
  gate.focus({ preventScroll: true });
  await new Promise<void>((done) => {
    const start = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.key === "Tab" || e.metaKey || e.ctrlKey || e.altKey)) return;
      window.removeEventListener("keydown", start, true); window.removeEventListener("pointerdown", start, true);
      e.preventDefault();
      void ctx!.resume().finally(() => done());
    };
    window.addEventListener("keydown", start, true);
    window.addEventListener("pointerdown", start, true);
  });
  gate.classList.add("out"); setTimeout(() => gate.remove(), 500);
  await go();
}

export function startApp() {
  document.title = BRAND.name;
  stage = new Stage(root);
  hooks.stage = stage;
  if (!stage.webgl) toast("This browser can't draw the stage in 3D. Try a current Chrome, Edge, Firefox or Safari.");
  const m = location.hash.match(/^#\/song\/(.+)$/);
  if (m) selected = decodeURIComponent(m[1]);
  stage.onBoom = () => void setlist(true);
  // the home screen shows which keys play the rings, as soon as the key layer has loaded
  const coarse = matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
  if (!coarse) void Promise.all([import("../game/run"), import("../game/drums")]).then(([m, d]) => {
    const label = (part: string, actions: string[]) => { const keys = m.bindings.get("keyboard", part); return actions.map((a) => m.keyLabel(keys[a]?.[0])); };
    stage.idleKeys = { guitar: label("guitar", ["green", "red", "yellow", "blue", "orange"]), drums: label("drums", d.DRUM_KEYCAP_ACTIONS) };
    stage.showPart(partOf());
  });
  void arrival();
}
