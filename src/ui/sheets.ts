// The two sheets: Controls (keys, speed, volume, timing) and About (credits and licences).
import { BRAND } from "../brand";
import { bindings, keyLabel } from "../game/run";
import { LANE } from "../game/colors";
import { saveSettings, settings } from "../store/settings";
import type { Song } from "../store/library";

function sheet(title: string, body: string): HTMLDialogElement {
  document.querySelector("dialog.sheet")?.remove();
  const d = document.createElement("dialog");
  d.className = "sheet";
  d.innerHTML = `<div class="sheet-in"><header><h2>${title}</h2><button class="x" aria-label="Close">×</button></header><div class="sheet-body">${body}</div></div>`;
  d.querySelector(".x")!.addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => { bindings.cancelLearn(); d.remove(); });
  document.body.append(d);
  d.showModal();
  return d;
}

const FRETS: Array<[string, string]> = [["green", "Green"], ["red", "Red"], ["yellow", "Yellow"], ["blue", "Blue"], ["orange", "Orange"]];
const OTHERS: Array<[string, string]> = [["strumDown", "Strum"], ["starPower", "Star power"], ["pause", "Pause"]];

export function openControls() {
  const d = sheet("Controls", "");
  const body = d.querySelector<HTMLElement>(".sheet-body")!;
  const draw = () => {
    const st = settings(), keys = bindings.get("keyboard", "guitar");
    const cap = (a: string) => keyLabel(keys[a]?.[0]) || "·";
    body.innerHTML = `
      <div class="row"><span>Keys</span><div class="seg"><button data-mode="easy" class="${st.keyMode === "easy" ? "on" : ""}">Press to play</button><button data-mode="strum" class="${st.keyMode === "strum" ? "on" : ""}">Hold and strum</button></div></div>
      <div class="keys">${FRETS.map(([a, name], i) => `<label class="key"><i style="background:${LANE[i]}"></i><button data-key="${a}" aria-label="${name} key">${cap(a)}</button></label>`).join("")}</div>
      <div class="keys wide">${OTHERS.map(([a, name]) => `<label class="key">${name}<button data-key="${a}">${cap(a)}</button></label>`).join("")}</div>
      <div class="keys wide drum-keys">${[["Kick","Space"],["Pads","S D F G"],["Cymbals","E R T"]].map(([n,k]) => `<span class="key">Drums: ${n}<button disabled>${k}</button></span>`).join("")}</div>
      <label class="row"><span>Note speed</span><input type="range" id="speed" min="0" max="100" value="${Math.round(((2.4 - st.ahead) / 1.5) * 100)}"></label>
      <label class="row"><span>Volume</span><input type="range" id="volume" min="0" max="100" value="${Math.round(st.volume * 100)}"></label>
      <label class="row"><span>Timing <b id="ms">${bindings.inputOffsetMs > 0 ? "+" : ""}${Math.round(bindings.inputOffsetMs)} ms</b></span><input type="range" id="offset" min="-150" max="150" step="5" value="${Math.round(bindings.inputOffsetMs)}"></label>
      <div class="row"><span></span><button class="btn" id="tap">Tap to set timing</button></div>
      <button class="btn" id="reset">Reset keys</button>`;
  };
  draw();
  let stopTap: (() => void) | null = null;
  d.addEventListener("close", () => stopTap?.());
  body.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    const mode = t.closest<HTMLElement>("[data-mode]")?.dataset.mode;
    if (mode) { saveSettings({ keyMode: mode as "easy" | "strum" }); draw(); return; }
    const key = t.closest<HTMLElement>("[data-key]");
    if (key) {
      bindings.cancelLearn();
      body.querySelectorAll(".learn").forEach((n) => n.classList.remove("learn"));
      key.classList.add("learn");
      key.textContent = "Press";
      await bindings.learn("guitar", key.dataset.key!);
      draw();
      return;
    }
    if (t.id === "tap") { stopTap = tapAlong(body, () => { stopTap = null; draw(); }); return; }
    if (t.id === "reset") { bindings.reset("keyboard", "guitar"); draw(); }
  });
  body.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === "speed") saveSettings({ ahead: 2.4 - (Number(t.value) / 100) * 1.5 });
    else if (t.id === "volume") saveSettings({ volume: Number(t.value) / 100 });
    else if (t.id === "offset") { bindings.setInputOffsetMs(Number(t.value)); body.querySelector("#ms")!.textContent = `${Number(t.value) > 0 ? "+" : ""}${t.value} ms`; }
  });
  // the next key pressed becomes the binding being learned
  const onKey = (e: KeyboardEvent) => {
    if (!bindings.learning || e.repeat) return;
    e.preventDefault(); e.stopPropagation();
    bindings.offerRaw({ dev: "key", code: e.code });
  };
  window.addEventListener("keydown", onKey, true);
  d.addEventListener("close", () => window.removeEventListener("keydown", onKey, true));
}

/**
 * Tap-along timing: a click and a flash every beat; the player taps any key (or the pad) with it, and the
 * middle of how late or early they were becomes the timing offset (positive = they hit late).
 */
function tapAlong(body: HTMLElement, done: () => void): () => void {
  const BEAT = 600, NEED = 10, SKIP = 2;
  body.innerHTML = `<div class="tapalong"><button class="pad" id="pad" aria-label="Tap on the beat"><i></i></button><p class="tap-say" aria-live="polite">Tap any key on the beat</p><div class="tap-dots">${"<i></i>".repeat(NEED)}</div><button class="btn" id="tapdone">Cancel</button></div>`;
  const pad = body.querySelector<HTMLElement>("#pad")!, say = body.querySelector<HTMLElement>(".tap-say")!, dots = [...body.querySelectorAll<HTMLElement>(".tap-dots i")];
  const Ctx: typeof AudioContext | undefined = window.AudioContext || (window as any).webkitAudioContext;
  let ctx: AudioContext | null = null;
  try { ctx = Ctx ? new Ctx() : null; void ctx?.resume(); } catch { ctx = null; }
  const start = performance.now() + 500, ctxStart = ctx ? ctx.currentTime + 0.5 : 0;
  // when the click scheduled at a context time is heard, on the page's clock
  const heardAt = (n: number) => {
    if (!ctx) return start + n * BEAT;
    const at = ctxStart + (n * BEAT) / 1000, stamp = ctx.getOutputTimestamp?.();
    if (stamp && stamp.performanceTime! > 0 && stamp.contextTime! > 0) return stamp.performanceTime! + (at - stamp.contextTime!) * 1000;
    return start + n * BEAT + ((ctx.outputLatency || ctx.baseLatency || 0) * 1000);
  };
  let queued = 0, raf = 0, over = false, flashed = -1;
  const taps: number[] = [];
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    if (ctx) while (ctxStart + (queued * BEAT) / 1000 < ctx.currentTime + 0.3) {
      const o = ctx.createOscillator(), g = ctx.createGain(), at = Math.max(ctx.currentTime, ctxStart + (queued * BEAT) / 1000);
      o.frequency.value = 1400; g.gain.setValueAtTime(0.5 * settings().volume, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
      o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.06); queued++;
    }
    if (over) return;
    const n = Math.floor((now - heardAt(0)) / BEAT);
    if (n > flashed && n >= 0) { flashed = n; pad.classList.remove("beat"); void pad.offsetWidth; pad.classList.add("beat"); }
  };
  const finish = () => {
    over = true;
    const used = taps.slice(SKIP).sort((a, b) => a - b), mid = used[Math.floor(used.length / 2)];
    const ms = Math.max(-150, Math.min(150, Math.round(mid / 5) * 5));
    bindings.setInputOffsetMs(ms);
    say.textContent = `Timing set to ${ms > 0 ? "+" : ""}${ms} ms`;
    body.querySelector("#tapdone")!.textContent = "Done";
  };
  const tap = (at: number) => {
    if (over || at < heardAt(0) - BEAT / 2) return;
    const first = heardAt(0), n = Math.round((at - first) / BEAT);
    taps.push(at - (first + n * BEAT));
    dots[taps.length - 1]?.classList.add("on");
    pad.classList.remove("hit"); void pad.offsetWidth; pad.classList.add("hit");
    if (taps.length >= NEED) finish();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.key === "Escape" || e.key === "Tab") return;
    if ((e.target as HTMLElement).id === "tapdone" && (e.key === "Enter" || e.key === " ")) return;
    e.preventDefault(); e.stopPropagation();
    tap(e.timeStamp || performance.now());
  };
  const onDown = (e: PointerEvent) => { e.preventDefault(); tap(e.timeStamp || performance.now()); };
  const stop = () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey, true); void ctx?.close(); };
  window.addEventListener("keydown", onKey, true);
  pad.addEventListener("pointerdown", onDown);
  body.querySelector("#tapdone")!.addEventListener("click", (e) => { e.stopPropagation(); stop(); done(); });
  frame();
  return stop;
}

export async function openAbout(songs: Song[]) {
  const credits = songs.filter((s) => s.credit).map((s) => `<p><b>${s.title}</b> by ${s.artist}. ${s.credit!.text} <a href="${s.credit!.url}" target="_blank" rel="noopener">${s.credit!.license}</a></p>`).join("");
  const d = sheet("About", `
    <div><h3>Built with Autochart</h3><p>${BRAND.name} turns songs into charts and judges your playing with <a href="${BRAND.autochartUrl}" target="_blank" rel="noopener">Autochart</a>, an open-source chart maker by dvar0. Its engine and play rules run here unchanged, inside this page. Your songs never leave your computer.</p>${BRAND.sourceUrl ? `<p><a href="${BRAND.sourceUrl}" target="_blank" rel="noopener">Source code (AGPL-3.0)</a></p>` : ""}</div>
    ${credits ? `<div><h3>Songs</h3>${credits}</div>` : ""}
    <div><h3>Licences</h3><p>${BRAND.name} is free software under the GNU AGPL, version 3 or later.</p></div>
    <details data-doc="notice"><summary>Autochart notice</summary></details>
    <details data-doc="license"><summary>GNU AGPL 3.0</summary></details>
    <details data-doc="models"><summary>Model licences</summary></details>
    <details data-doc="third"><summary>Third-party notices</summary></details>`);
  const docs: Record<string, () => Promise<{ default: string }>> = {
    notice: () => import("../../vendor/autochart/NOTICE?raw"),
    license: () => import("../../vendor/autochart/LICENSE?raw"),
    models: () => import("../../vendor/autochart/LICENSE-MODELS.md?raw"),
    third: () => import("../../vendor/autochart/docs/third-party-notices.md?raw"),
  };
  d.querySelectorAll<HTMLDetailsElement>("details").forEach((det) => det.addEventListener("toggle", async () => {
    if (!det.open || det.querySelector("pre")) return;
    const pre = document.createElement("pre");
    pre.textContent = (await docs[det.dataset.doc!]()).default;
    det.append(pre);
  }));
}
