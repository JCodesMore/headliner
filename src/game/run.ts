// One play-through of one chart: the audio transport, the YARG-rules judge and the input layer are Autochart's
// (vendor/autochart, unchanged); this file wires them to our highway and adds the keyboard-friendly "easy keys".
import { createPlaySession } from "../../vendor/autochart/src/lib/play/session.js";
import { createPlayClock } from "../../vendor/autochart/src/lib/play/clock.js";
import { createInputHub } from "../../vendor/autochart/src/lib/play/input/inputHub.js";
import { createBindings } from "../../vendor/autochart/src/lib/play/input/bindings.js";
import { GameEngine } from "../../vendor/autochart/src/highway/GameEngine.js";
import { parseChart } from "../../vendor/autochart/src/lib/chart/parseChart.js";
import { buildTempoMap } from "../../vendor/autochart/src/lib/chart/tempoMap.js";
import type { Stage } from "./stage";
import { DRUM_SESSION, DRUM_KEYCAP_ACTIONS, drumView, drumEventNote } from "./drums";
import { settings } from "../store/settings";

export interface RunResult { score: number; stars: number; percent: number; maxCombo: number; notesHit: number; totalNotes: number }
export interface RunOptions {
  stage: Stage;
  chartText: string;
  audio: ArrayBuffer;
  part: "guitar" | "bass" | "drums";
  difficulty: string;
  title: string;
  artist: string;
  onFinish: (r: RunResult) => void;
  onPause: (paused: boolean) => void;
}

const LEAD_IN = 2.6; // seconds of highway before the song starts
const CHORD_MS = 45; // easy keys: fret keys pressed this close together are one chord
const FRETS = new Set(["green", "red", "yellow", "blue", "orange"]);
const FRET_ORDER = ["green", "red", "yellow", "blue", "orange"];

/** One shared set of key and controller bindings (kept by Autochart's input layer in localStorage). */
export const bindings = createBindings();

export function keyLabel(code: string | undefined): string {
  if (!code) return "";
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  const names: Record<string, string> = { Space: "SPACE", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Enter: "ENTER", ShiftRight: "SHIFT", ShiftLeft: "SHIFT", Backspace: "BKSP", Escape: "ESC", Semicolon: ";", Comma: ",", Period: ".", Slash: "/" };
  return names[code] || code.replace(/^Numpad/, "NUM ").toUpperCase();
}

export class Run {
  highway: Stage;
  private engine: any;
  private session: any;
  private clock: any;
  private hub: any;
  private offs: Array<() => void> = [];
  private engHeld = new Set<string>(); // frets the judge currently sees held through easy keys
  private gestureAt = -1e9;
  private lastCombo = 0;
  private done = false;
  private doneTimer = 0;
  private touches = new Map<number, string>();
  private counting = 0; // a count-in is running when this is not 0
  paused = false;
  started = false;

  private constructor(private o: RunOptions) {
    this.highway = o.stage;
  }

  static async create(o: RunOptions): Promise<Run> {
    const run = new Run(o);
    await run.init();
    return run;
  }

  private async init() {
    const o = this.o, hw = this.highway, st = settings();
    const session = this.session = createPlaySession({ chartText: o.chartText, part: o.part, difficulty: o.difficulty, ...(o.part === "drums" ? DRUM_SESSION : {}) });
    const drums = o.part === "drums";
    const engine = this.engine = new GameEngine(hw);
    engine.playMode = true;
    await engine.loadAudio(o.audio);
    const chart = parseChart(o.chartText);
    engine.chartOffset = Number(chart.song?.offset) || 0;
    engine.setVolume(st.volume);
    const duration = engine.duration as number;

    // fret wires from the chart's own tempo map
    const res = Number(chart.song?.resolution) || 192;
    const tempo = buildTempoMap(chart.sync || {}, res);
    const sigs = (tempo.timeSignatures || []).slice().sort((a: any, b: any) => a.tick - b.tick);
    const beats: number[] = [], bars = new Set<number>();
    let tick = 0, si = 0, inBar = 0, num = 4, den = 4;
    for (let guard = 0; guard < 20000; guard++) {
      while (si < sigs.length && sigs[si].tick <= tick) { num = sigs[si].numerator || 4; den = sigs[si].denominator || 4; inBar = 0; si++; }
      const t = tempo.tickToSeconds(tick);
      if (t > duration + 1) break;
      if (inBar === 0) bars.add(beats.length);
      beats.push(t);
      inBar = (inBar + 1) % num;
      tick += Math.max(1, Math.round((res * 4) / den));
    }
    hw.setBeats(beats, bars);
    hw.session = drums ? drumView(session) : session;
    hw.ahead = st.ahead;
    const keys = bindings.get("keyboard", drums ? "drums" : "guitar");
    const coarse = matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
    hw.info = { title: o.title, artist: o.artist, duration, keycaps: coarse ? [] : (drums ? DRUM_KEYCAP_ACTIONS : FRET_ORDER).map((a) => keyLabel(keys[a]?.[0])), starKey: coarse ? "TAP THE STAGE" : drums ? "" : keyLabel(keys.starPower?.[0]) || "SPACE" };

    this.clock = createPlayClock({ engine, inputOffsetMs: bindings.inputOffsetMs });
    this.hub = createInputHub({ bindings });

    const on = (ev: string, fn: (e: any) => void) => this.offs.push(session.on(ev, fn));
    on("hit", (e) => {
      hw.hit(drums ? drumEventNote(e) : e.note);
      const c = session.stats.combo as number;
      if (c === 50 || (c >= 100 && c % 100 === 0)) hw.callout(`${c} NOTE STREAK!`);
    });
    on("miss", (e) => { hw.miss(this.lastCombo >= 10, drums ? drumEventNote(e) : e?.note); this.duck(); });
    on("overstrum", () => { hw.miss(this.lastCombo >= 10); this.clack(); });
    on("starPower", (e) => hw.starPower(e.active));
    on("soloStart", () => hw.callout("SOLO!", "#efe2c4"));
    on("finished", () => { this.doneTimer = window.setTimeout(() => this.finish(), 1800); });

    engine.onFrame = () => {
      this.clock.refresh();
      this.feed();
      this.lastCombo = session.stats.combo;
      session.update(this.clock.frameTime());
    };
    engine.onEnded = () => this.finish();

    this.offs.push(this.hub.subscribe((ev: any) => {
      if (ev.value <= 0) return;
      if (ev.action === "pause") this.paused ? this.resume() : this.pause();
      else if (ev.action === "restart") this.restart();
    }));
    const hide = () => { if (document.hidden && this.started && !this.paused && !this.done) this.pause(); };
    document.addEventListener("visibilitychange", hide);
    this.offs.push(() => document.removeEventListener("visibilitychange", hide));
    this.touch();

    session.start(-LEAD_IN);
    engine.seekLeadIn(-LEAD_IN);
  }

  // ---- inputs ---------------------------------------------------------------------------------------------
  private feed() {
    const easyKeys = settings().keyMode === "easy";
    for (const ev of this.hub.drain() as any[]) {
      const t = this.clock.inputTimeAt(ev.time);
      const easy = this.o.part !== "drums" && FRETS.has(ev.action) && (ev.device === "touch" || (easyKeys && ev.device === "keyboard"));
      if (!easy) { this.session.queueInput(ev.action, ev.value, t); continue; }
      // Easy keys: a fret key is the fret and the strum in one press. Keys pressed together are a chord (the
      // judge's own strum leniency waits for the second one); a new press lets go of the notes before it, so
      // a key still resting on the last note never spoils the next.
      const a = ev.action as string;
      if (ev.value > 0) {
        const partner = ev.time - this.gestureAt <= CHORD_MS;
        if (!partner) {
          for (const f of this.engHeld) if (f !== a) this.session.queueInput(f, false, t);
          this.engHeld.clear();
          this.gestureAt = ev.time;
        }
        this.session.queueInput(a, true, t);
        this.engHeld.add(a);
        if (!partner) { this.session.queueInput("strumDown", true, t); this.session.queueInput("strumDown", false, t); }
      } else if (this.engHeld.has(a)) {
        this.session.queueInput(a, false, t);
        this.engHeld.delete(a);
      }
    }
  }

  private touch() {
    const c = this.o.stage.root, hub = this.hub;
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || this.paused || !this.started) return;
      if ((e.target as HTMLElement).closest?.("button, a, input, label, dialog, .card")) return;
      e.preventDefault();
      const { lane, top } = this.highway.laneAt(e.clientX, e.clientY);
      const action = top ? "starPower" : FRET_ORDER[lane];
      this.touches.set(e.pointerId, action);
      hub._emit({ action, value: 1, time: e.timeStamp, device: "touch" });
    };
    const up = (e: PointerEvent) => {
      const action = this.touches.get(e.pointerId);
      if (!action) return;
      this.touches.delete(e.pointerId);
      hub._emit({ action, value: 0, time: e.timeStamp, device: "touch" });
    };
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    this.offs.push(() => { c.removeEventListener("pointerdown", down); c.removeEventListener("pointerup", up); c.removeEventListener("pointercancel", up); });
  }

  // ---- sound feedback ----------------------------------------------------------------------------------------
  private duck() {
    const g = this.engine.gainNode, ctx = this.engine.audioCtx;
    if (!g || !ctx) return;
    const v = settings().volume, now = ctx.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(v * 0.45, now);
    g.gain.linearRampToValueAtTime(v, now + 0.22);
    this.clack();
  }
  private clack() {
    const ctx = this.engine.audioCtx as AudioContext | null;
    if (!ctx || ctx.state !== "running") return;
    const len = Math.floor(ctx.sampleRate * 0.06), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = "bandpass"; f.frequency.value = 1400; f.Q.value = 1.2; g.gain.value = 0.22 * settings().volume;
    src.buffer = buf; src.connect(f).connect(g).connect(ctx.destination); src.start();
  }

  // ---- transport ---------------------------------------------------------------------------------------------
  async start() {
    if (this.started) return;
    this.started = true;
    await this.hub.start({ part: this.o.part });
    await this.engine.play();
  }
  pause() {
    if (this.paused || this.done || !this.started) return;
    this.paused = true;
    this.engine.pause();
    this.session.pause();
    this.hub.capture = false;
    this.o.onPause(true);
  }
  async resume() {
    if (!this.paused || this.done || this.counting) return;
    // 3, 2, 1 on the board before the song moves again
    const token = this.counting = Math.random() + 1;
    this.o.onPause(false);
    for (let n = 3; n >= 1; n--) {
      this.highway.count = n; this.highway.countAt = performance.now();
      const until = performance.now() + 600;
      while (performance.now() < until) {
        this.highway.redraw();
        await new Promise((ok) => setTimeout(ok, 16));
        if (this.counting !== token || this.done) return;
      }
    }
    this.highway.count = 0; this.counting = 0;
    this.paused = false;
    this.hub.capture = true;
    this.hub.drain();
    this.highway.ahead = settings().ahead;
    this.engine.setVolume(settings().volume);
    this.clock.setInputOffsetMs(bindings.inputOffsetMs);
    await this.engine.play();
    this.session.resume(this.clock.frameTime());
  }
  async restart() {
    if (!this.started) return;
    clearTimeout(this.doneTimer);
    this.done = false;
    this.counting = 0; this.highway.count = 0;
    this.engine.pause();
    this.hub.drain();
    this.engHeld.clear();
    this.highway.reset();
    this.highway.ahead = settings().ahead;
    this.engine.setVolume(settings().volume);
    this.clock.setInputOffsetMs(bindings.inputOffsetMs);
    this.session.start(-LEAD_IN);
    this.engine.seekLeadIn(-LEAD_IN);
    this.paused = false;
    this.hub.capture = true;
    this.o.onPause(false);
    await this.engine.play();
  }
  /** Stats so far (also used by tests). */
  get stats() { return this.session.stats; }
  get time(): number { return this.engine.chartTime; }

  private finish() {
    if (this.done) return;
    this.done = true;
    clearTimeout(this.doneTimer);
    const s = this.session.stats;
    const r: RunResult = { score: Math.round(s.score), stars: Math.max(0, Math.min(5, Math.floor(s.stars || 0))), percent: s.totalNotes ? Math.round((s.notesHit / s.totalNotes) * 100) : 0, maxCombo: s.maxCombo, notesHit: s.notesHit, totalNotes: s.totalNotes };
    this.engine.pause();
    this.hub.stop();
    this.o.onFinish(r);
  }

  dispose() {
    clearTimeout(this.doneTimer);
    this.done = true;
    for (const off of this.offs.splice(0)) off();
    try { this.hub.stop(); } catch { /* not started */ }
    try { this.session.dispose(); } catch { /* already gone */ }
    try { this.engine.dispose(); } catch { /* already gone */ }
    this.highway.dispose();
  }
}
