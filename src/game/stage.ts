// The one screen: the ray-traced stage plates behind, the live WebGL highway, and the instruments and effects on
// top. It never goes away. Before a song it idles (the board drifts, the lights breathe); during a song it is
// the play screen the judge's session drives (it takes the old 2D highway's place in Run and GameEngine).
import { Board3D, CONTACT, FAR_Z, lin, MAT } from "./board3d";
import { Hud, flameFrames, loadFlames, lightning, FIRE_W, FIRE_H, FIRE_BASE, FONT, SCORE_W, SCORE_H, GAUGE_W, GAUGE_H, type HudState } from "./hud";
import { LANE } from "./colors";

const L = FAR_Z - CONTACT;
const POP = [-1.42, -0.49, 0.13, 0.41, 0.28, 0.065, -0.04, -0.013, 0]; // each ring's travel per 30 fps frame
const ICE = lin(0x31eaff);
const GREY = lin(0x555555);
const IDLE_BEAT = 2, IDLE_AHEAD = 6; // seconds: the slow drift while you choose
export type Look = "dark" | "home" | "play" | "power" | "encore";
const PLATES = ["dark", "home", "play", "power", "encore", "boom"] as const;
export interface HighwayInfo { title: string; artist: string; duration: number; keycaps: string[]; starKey: string }
interface Lane { x: number; color: [number, number, number]; hex: string }
interface Spark { lane: number; x: number; y: number; vx: number; vy: number; life: number; k: number; sp: boolean }

const GUITAR: Lane[] = LANE.map((hex, i) => ({ x: i - 2, color: lin(hex), hex }));
const DRUM_HEX = ["", "#ea3a32", "#f2c81f", "#3186f2", "#27c35d"];
const DRUMS: Lane[] = DRUM_HEX.map((hex, i) => ({ x: i ? -1.875 + (i - 1) * 1.25 : NaN, color: hex ? lin(hex) : [0, 0, 0], hex }));

const BASE_LIGHTS = [[-4, 7, 10, 26, 24, 23], [4, 5, 17, 17, 21, 26], [0, 9, 32, 21, 19, 19]];

export class Stage {
  readonly root: HTMLElement;
  readonly ui: HTMLElement;
  private plates: Record<string, HTMLImageElement> = {};
  private glCanvas: HTMLCanvasElement;
  private fx: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private board: Board3D | null = null;
  readonly webgl: boolean;
  private hud = new Hud();
  private W = 1; private H = 1; private dpr = 1;
  private ro: ResizeObserver;
  private raf = 0;
  private lastExternal = -1e9;

  // what Run and GameEngine set (the old Highway's interface)
  session: any = null;
  ahead = 1.6;
  info: HighwayInfo = { title: "", artist: "", duration: 0, keycaps: [], starKey: "SPACE" };
  /** Key labels shown under the rings on the home screen (empty on touch screens). */
  idleCaps: string[] = [];
  /** Key labels per instrument family for the home screen ("guitar" also covers bass, "drums"). */
  idleKeys: Record<string, string[]> = {};
  private idlePart = "guitar";
  forceStar = false;
  count = 0;
  countAt = 0;

  private lanes: Lane[] = GUITAR;
  private flash = [0, 0, 0, 0, 0];
  private burn = [0, 0, 0, 0, 0];
  private missLane = [0, 0, 0, 0, 0];
  private sparks: Spark[] = [];
  private call: { text: string; color: string; at: number } | null = null;
  private missAt = -9e9;
  private spAt = -9e9;
  private shownScore = 0;
  private crowd = 0.6;
  private crowdShown = 0.6;
  private beats: number[] = [];
  private bars = new Set<number>();
  private beatAt = 0;
  private first = 0;
  private lastTime = 0;
  private lastNow = 0;
  private lastDraw = 0;
  private scroll = 0;
  private aheadShown = IDLE_AHEAD;
  private wasReady = false;
  private runStartedAt = 0;
  private look: Look = "dark";
  private pulse = 0;
  // arrival
  private t0 = Infinity; // performance.now() of the arrival's time zero; Infinity: not yet, -Infinity: done
  private boomFired = false;
  onBoom: (() => void) | null = null;
  /** Frames drawn and when (for the frame-rate readout in the test scripts). */
  frames = 0;

  constructor(parent: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "stage";
    loadFlames();
    const plates = document.createElement("div");
    plates.className = "plates";
    for (const name of PLATES) {
      const im = document.createElement("img");
      im.alt = ""; im.decoding = "async"; im.dataset.plate = name; im.draggable = false;
      im.sizes = "max(100vw, 177.78vh)";
      if (name === "dark" || name === "home" || name === "boom") this.load(im);
      plates.append(im);
      this.plates[name] = im;
    }
    this.glCanvas = document.createElement("canvas"); this.glCanvas.className = "gl";
    this.fx = document.createElement("canvas"); this.fx.className = "fx";
    this.ui = document.createElement("div"); this.ui.className = "ui";
    this.root.append(plates, this.glCanvas, this.fx, this.ui);
    parent.append(this.root);
    this.g = this.fx.getContext("2d")!;
    let ok = false;
    try { this.board = new Board3D(this.glCanvas); ok = true; } catch (e) { console.error(e); }
    this.webgl = ok;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.root);
    this.resize();
    this.setLook("dark", 0);
    void document.fonts?.ready.then(() => this.hud.prepare(this.hud ? this.dpr : 1, true));
    const tick = () => { this.raf = requestAnimationFrame(tick); if (performance.now() - this.lastExternal > 45) this.frame(this.session ? this.lastTime : 0, false); };
    this.raf = requestAnimationFrame(tick);
  }

  private load(im: HTMLImageElement) {
    if (im.srcset) return;
    const n = im.dataset.plate!;
    im.srcset = `stage/${n}-1280.webp 1280w, stage/${n}-1920.webp 1920w, stage/${n}-2560.webp 2560w`;
    im.src = `stage/${n}-1920.webp`;
  }
  /** Fetches the plates the arrival does not need, once it is over. */
  loadAllPlates() { for (const n of PLATES) this.load(this.plates[n]); }

  setLook(look: Look, ms = 450) {
    this.look = look;
    this.load(this.plates[look]);
    for (const n of PLATES) {
      if (n === "boom") continue;
      const im = this.plates[n];
      im.style.transitionDuration = `${ms}ms`;
      im.classList.toggle("on", n === look);
    }
  }

  private resize() {
    const r = this.root.getBoundingClientRect();
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    // a cap on pixels keeps phones and 4K screens smooth
    const max = this.W * this.H > 2.2e6 ? 1.25 : 2;
    this.dpr = Math.min(max, window.devicePixelRatio || 1);
    this.board?.resize(this.W, this.H, this.dpr);
    this.fx.width = Math.round(this.W * this.dpr); this.fx.height = Math.round(this.H * this.dpr);
    this.frame(this.session ? this.lastTime : 0, false);
  }

  get portrait() { return this.W < this.H * 1.05; }

  // ---- the arrival -------------------------------------------------------------------------------------------
  /** Starts the arrival `delayMs` from now (the clink is scheduled to the same instant). */
  arrive(delayMs = 0) { this.t0 = performance.now() + delayMs; this.boomFired = false; this.setLook("dark", 0); }
  /** Skips to the end of the arrival (a returning player, reduced motion). */
  arrived() { this.t0 = -Infinity; this.boomFired = true; this.setLook("home", 0); this.onBoom?.(); }
  /** Test scripts: hold the arrival at one moment (seconds), or null to let it run. */
  holdArrival: number | null = null;
  private arrivalT(): number { if (this.holdArrival !== null) return this.holdArrival; return this.t0 === Infinity ? -1 : this.t0 === -Infinity ? 99 : (performance.now() - this.t0) / 1000; }

  // ---- runs --------------------------------------------------------------------------------------------------
  beginRun(part: string) {
    this.lanes = part === "drums" ? DRUMS : GUITAR;
    this.reset();
    this.runStartedAt = performance.now();
    this.setLook("play");
  }
  /** The setlist's chosen instrument: between songs the board shows its lanes and keys. */
  showPart(part: string) {
    this.idlePart = part === "drums" ? "drums" : "guitar";
    this.idleCaps = this.idleKeys[this.idlePart] || [];
    if (!this.session) { this.lanes = this.idlePart === "drums" ? DRUMS : GUITAR; this.redraw(); }
  }
  endRun(look: Look = "encore") {
    this.session = null;
    this.lanes = this.idlePart === "drums" ? DRUMS : GUITAR;
    this.beats = []; this.bars = new Set();
    this.call = null; this.count = 0;
    this.setLook(look, 900);
  }
  /** Kept for Run's old interface: the stage outlives every run. */
  dispose() { /* the stage stays */ }
  destroy() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.root.remove(); }

  setBeats(beats: number[], barStarts: Set<number>) { this.beats = beats; this.bars = barStarts; this.beatAt = 0; }
  reset() {
    this.flash.fill(0); this.burn.fill(0); this.missLane.fill(0); this.sparks = []; this.call = null; this.missAt = -9e9; this.spAt = -9e9;
    this.shownScore = 0; this.crowd = 0.6; this.crowdShown = 0.6; this.first = 0; this.beatAt = 0; this.wasReady = false; this.count = 0;
  }
  redraw() { this.frame(this.lastTime, true); }
  // GameEngine's renderer interface
  setNotes() {}
  clearEffects() {}
  flashLane() {}
  draw(now: number) { this.lastExternal = performance.now(); this.frame(now, true); }

  hit(note: any) {
    const sp = Boolean(this.session?.stats.starPower.active);
    const lanes: number[] = note.open ? this.lanes.map((l, i) => (Number.isNaN(l.x) ? -1 : i)).filter((i) => i >= 0) : note.frets;
    for (const lane of lanes) {
      this.flash[lane] = 1; this.burn[lane] = 1;
      for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, v = 3 + Math.random() * 6; this.sparks.push({ lane, x: (Math.random() - 0.5) * 0.4, y: -0.2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, k: 2.2 + Math.random() * 2.5, sp }); }
    }
    this.crowd = Math.min(1, this.crowd + 0.02);
  }
  miss(hadStreak: boolean, note?: any) {
    if (note && !note.open && Array.isArray(note.frets)) for (const l of note.frets) this.missLane[l] = 1;
    else if (!note) this.missLane.fill(0.7);
    if (hadStreak) this.missAt = performance.now();
    this.crowd = Math.max(0, this.crowd - 0.05);
  }
  starPower(active: boolean) { this.spAt = performance.now(); if (active) this.callout("STAR POWER!", "#77f5ff"); this.setLook(active ? "power" : "play", active ? 160 : 700); }
  callout(text: string, color = "#ffbd38") { this.call = { text, color, at: performance.now() }; }

  /** The lane under a point (touch play); `top` for the upper part of the screen (star power). */
  laneAt(clientX: number, clientY: number): { lane: number; top: boolean } {
    const r = this.root.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top;
    let best = 0, bd = Infinity;
    this.lanes.forEach((l, i) => {
      if (Number.isNaN(l.x) || !this.board) return;
      const d = Math.abs(this.board.project(l.x, 0, CONTACT)[0] - x);
      if (d < bd) { bd = d; best = i; }
    });
    return { lane: best, top: y < this.H * 0.36 };
  }
  /** Where a lane's ring sits on screen (css px), for the UI. */
  ringAt(lane: number): [number, number] { const l = GUITAR[lane]; const p = this.board?.project(l.x, 0, CONTACT) || [0, 0]; return [p[0], p[1]]; }
  /** The board's top end and near rails (css px), for laying out the UI around it. */
  boardBox() {
    if (!this.board) return { left: this.W * 0.3, right: this.W * 0.7, top: this.H * 0.43, bottom: this.H };
    const a = this.board.project(-2.6, 0, CONTACT), b = this.board.project(2.6, 0, CONTACT), t = this.board.project(0, 0, FAR_Z);
    return { left: a[0], right: b[0], top: t[1], bottom: a[1] };
  }

  // ---- one frame -----------------------------------------------------------------------------------------------
  private frame(now: number, external: boolean) {
    void external;
    const tNow = performance.now();
    const dt = Math.min(0.05, Math.max(0, (tNow - this.lastDraw) / 1000));
    this.lastDraw = tNow;
    this.frames++;
    const s = this.session;
    const run = Boolean(s);
    if (run) this.lastTime = now;
    const stats = s?.stats;
    const held: boolean[] = s ? s.heldLanes.lanes : [false, false, false, false, false];
    for (let i = 0; i < 5; i++) {
      this.flash[i] = Math.max(0, this.flash[i] - dt * 5);
      this.burn[i] = Math.max(0, this.burn[i] - dt * 4);
      this.missLane[i] = Math.max(0, this.missLane[i] - dt * 3.5);
    }
    for (const p of this.sparks) { p.life -= dt * p.k; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 14 * dt; }
    if (this.sparks.length) this.sparks = this.sparks.filter((p) => p.life > 0);
    if (stats) {
      this.shownScore += (stats.score - this.shownScore) * Math.min(1, dt * 12);
    }
    this.crowdShown += (this.crowd - this.crowdShown) * Math.min(1, dt * 7);

    // time base: the song's when a run is on, a slow drift otherwise
    const tIdle = tNow / 1000;
    const tb = run ? now : tIdle;
    const target = run ? this.ahead : IDLE_AHEAD;
    this.aheadShown += (target - this.aheadShown) * Math.min(1, dt * 4);
    if (Math.abs(target - this.aheadShown) < 0.002) this.aheadShown = target;
    const ahead = this.aheadShown;
    if (run) { this.scroll += ((now - this.lastNow) * L) / ahead; } else this.scroll += (dt * L) / ahead;
    this.lastNow = now;
    if (Math.abs(this.scroll) > 8000) this.scroll %= 8;

    // beats for the bars and the light pulse
    let beatPhase = 1, barPulse = false;
    const beats = run ? this.beats : null;
    if (beats && beats.length) {
      while (this.beatAt + 1 < beats.length && beats[this.beatAt + 1] <= now) this.beatAt++;
      while (this.beatAt > 0 && beats[this.beatAt] > now) this.beatAt--;
      const b0 = beats[this.beatAt] ?? 0, b1 = beats[this.beatAt + 1] ?? b0 + 0.5;
      beatPhase = now >= b0 && b1 > b0 ? Math.min(1, (now - b0) / (b1 - b0)) : 1;
      barPulse = this.bars.has(this.beatAt);
    } else beatPhase = (tIdle % IDLE_BEAT) / IDLE_BEAT;

    const sp = Boolean(stats?.starPower.active) || this.forceStar;
    const rdy = Boolean(stats?.starPower.ready) && !sp;
    if (rdy && !this.wasReady && now > 0) this.callout("STAR POWER READY", "#77f5ff");
    this.wasReady = rdy;

    // the arrival's clock
    const at = this.arrivalT();
    const rise = at < 0 ? 9999 : 620 * (1 - smooth((at - 0.3) / 1.0));
    if (at >= 1.9 && !this.boomFired) { this.boomFired = true; this.setLook("home", 120); this.onBoom?.(); }
    if (at > 3 && this.t0 !== -Infinity) { this.t0 = -Infinity; this.loadAllPlates(); }

    // the lights: the boom, then a breath on the beat
    let boom = 0;
    if (at >= 1.8 && at < 3) boom = Math.exp(-(((at - 1.9) / 0.13) ** 2)) + Math.max(0, 1 - (at - 1.9) / 0.9) * 0.25 * (at > 1.9 ? 1 : 0);
    const kick = Math.max(0, 1 - beatPhase * 3.2);
    if (run) this.pulse = this.look === "power" ? 0 : kick * (barPulse ? 0.26 : 0.13) * (0.4 + this.crowdShown);
    else if (at > 3) this.pulse = 0.05 + 0.05 * Math.sin((tIdle / IDLE_BEAT) * Math.PI * 2);
    else this.pulse = 0;
    this.plates.boom.style.opacity = String(Math.min(1, boom + this.pulse));

    if (this.board) this.board3d(now, tb, ahead, run, sp, held, rise, at);
    this.overlay(now, run, sp, stats, rise, at);
  }

  private board3d(now: number, tb: number, ahead: number, run: boolean, sp: boolean, held: boolean[], rise: number, at: number) {
    const B = this.board!, b = B.batch, lanes = this.lanes;
    b.n = 0;
    const groups: Array<{ mesh: "socket" | "note" | "rodZ" | "rodX"; from: number; to: number }> = [];
    const zOf = (t: number) => CONTACT + ((t - tb) / ahead) * L * 0.985;
    // -- fret bars and kick bars
    let from = b.n;
    const bar = (t: number, kind: number) => {
      const z = zOf(t);
      if (z < CONTACT - 2.6 || z > FAR_Z - 0.15) return;
      if (kind) b.push([0, 0.008, z], [4.92, 0.037, 0.037], lin(0xd4d6d6), 0, kind === 2 ? 0.56 : 0.27, MAT.FRET, 1);
      else b.push([0, 0.008, z], [4.92, 0.018, 0.018], lin(0x625d58), 0, 0.04, MAT.FRET, 1);
    };
    if (run && this.beats.length) {
      const beats = this.beats;
      let i = this.beatAt;
      while (i > 0 && beats[i] > now - ahead * 0.2) i--;
      for (; i < beats.length && beats[i] < now + ahead; i++) {
        bar(beats[i], this.bars.has(i) ? 2 : 1);
        if (i + 1 < beats.length) bar((beats[i] + beats[i + 1]) / 2, 0);
      }
    } else if (!run) {
      const k0 = Math.floor((tb - ahead * 0.3) / IDLE_BEAT);
      for (let k = k0; k * IDLE_BEAT < tb + ahead; k++) { bar(k * IDLE_BEAT, 1); bar(k * IDLE_BEAT + IDLE_BEAT / 2, 0); }
    }
    // visible notes
    const notes: any[] = run ? this.session.notes : [];
    this.first = Math.min(this.first, notes.length); // the list can shrink or empty (between songs, chart swaps)
    while (this.first < notes.length && notes[this.first].endTime < now - 0.5) this.first++;
    while (this.first > 0 && notes[this.first - 1].endTime >= now - 0.5) this.first--;
    let last = this.first;
    while (last < notes.length && notes[last].time < now + ahead) last++;
    for (let i = last - 1; i >= this.first; i--) { // kick bars
      const n = notes[i];
      if (!n.open || n.play.state === "hit" || n.play.state === "skipped") continue;
      const d = (n.time - now) / ahead; if (d < -0.12) continue;
      const z = zOf(n.time), missed = n.play.state === "missed";
      const alpha = Math.min(1, (FAR_Z - z) / 1.8) * (missed ? 0.35 : 1);
      const col = missed ? GREY : sp ? ICE : this.lanes === DRUMS ? lin(0xf58a1e) : lin(0xb46bff);
      b.push([0, 0.09, z], [4.7, 0.085, 0.085], col, 0, 0.3, MAT.GLASS, alpha, 0, 0, 0);
    }
    groups.push({ mesh: "rodX", from, to: b.n });
    // -- rails, strings, sustains
    from = b.n;
    for (const side of [-1, 1]) {
      const len = FAR_Z - 5;
      b.push([2.55 * side, -0.032, 5], [0.088, 0.088, len], [0, 0, 0], 0, 0, MAT.IRON, 1);
      b.push([2.571 * side, 0.031, 5], [0.046, 0.046, len], [0, 0, 0], 0, 0, MAT.STEEL, 1);
      b.push([2.507 * side, 0.064, 5], [0.016, 0.016, len], sp ? ICE : lin(0xffefd3), 0, sp ? 6 : 0.56, MAT.LAMP, 1);
      if (sp) b.push([2.461 * side, 0.026, 5], [0.017, 0.017, len], ICE, 0, 1, MAT.LAMP, 1);
      else b.push([2.461 * side, 0.026, 5], [0.017, 0.017, len], [0, 0, 0], 0, 0, MAT.GOLD, 1);
    }
    for (const l of lanes) if (!Number.isNaN(l.x)) b.push([l.x, 0.033, 5], [0.015, 0.015, FAR_Z - 0.56 - 5], [0, 0, 0], 0, 0, MAT.WIRE, 1);
    let fire = 0;
    for (let i = last - 1; i >= this.first; i--) {
      const n = notes[i];
      if (!(n.sustain > 0) || n.endTime <= now - 0.05 || n.play.state === "skipped" || n.open) continue;
      const p = n.play, lit = p.sustain === "held", dead = p.state === "missed" || p.sustain === "dropped";
      const z1 = Math.min(FAR_Z - 0.1, zOf(n.endTime));
      for (const lane of n.frets) {
        const l = lanes[lane]; if (!l || Number.isNaN(l.x)) continue;
        const z0 = lit ? CONTACT + 0.3 : Math.max(zOf(n.time), CONTACT - 2.6);
        if (z1 <= z0) continue;
        const col = dead ? lin(0x4a4540) : sp || n.star ? ICE : l.color;
        const r = lit ? 0.156 : 0.12;
        b.push([l.x, 0.165, z0], [r, r, z1 - z0], col, lit ? 1 : 0, dead ? -1 : 0, MAT.TAIL, Math.min(1, (FAR_Z - z0) / 1.8), lane);
        if (lit) { this.burn[lane] = Math.max(this.burn[lane], 0.8); this.flash[lane] = Math.max(this.flash[lane], 0.45); fire = Math.max(fire, 1); }
      }
    }
    groups.push({ mesh: "rodZ", from, to: b.n });
    // -- the five rings
    from = b.n;
    lanes.forEach((l, i) => {
      if (Number.isNaN(l.x)) return;
      let travel = 0, popFlash = 0;
      if (at < 99) {
        const age = (at - 1.3 - i * 0.1) * 30;
        if (age < 0) return;
        const f = Math.floor(age), u = age - f;
        travel = f >= POP.length - 1 ? 0 : POP[f] + (POP[f + 1] - POP[f]) * u;
        popFlash = 1.6 * Math.exp(-(((age - 3) / 1.5) ** 2));
      }
      const z = CONTACT + travel;
      b.push([l.x, Math.max(travel, 0) * 0.23, z], [1, 1, 1], l.color, held[i] ? 1 : 0, popFlash + this.flash[i] * 1.3 - this.missLane[i] * 0.6, -1, 1, -1, l.x, z);
    });
    groups.push({ mesh: "socket", from, to: b.n });
    // -- gems, far to near
    from = b.n;
    for (let i = last - 1; i >= this.first; i--) {
      const n = notes[i], p = n.play;
      if (n.open || p.state === "hit" || p.state === "skipped") continue;
      const d = (n.time - now) / ahead; if (d < -0.12) continue;
      const z = zOf(n.time), missed = p.state === "missed";
      const alpha = Math.min(1, (FAR_Z - z) / 1.8) * (missed ? 0.35 : 1);
      const kind = n.tap ? 2 : n.hopo ? 1 : 0;
      for (const lane of n.frets) {
        const l = lanes[lane]; if (!l || Number.isNaN(l.x)) continue;
        b.push([l.x, 0, z], [1, 1, 1], missed ? GREY : sp ? ICE : l.color, 0, 0, -1, alpha, kind, n.star && !sp && !missed ? 1 : 0, 0);
      }
    }
    groups.push({ mesh: "note", from, to: b.n });
    // lights
    const lp = new Float32Array(12), lc = new Float32Array(12);
    BASE_LIGHTS.forEach((l, i) => { lp.set(l.slice(0, 3), i * 3); lc.set(l.slice(3).map((v) => v * 1), i * 3); });
    fire = Math.max(fire, ...this.burn.map((v) => v * 0.8));
    lp.set([0.56, 1.3, CONTACT], 9);
    const fc = sp ? ICE : lin(0xff8934);
    lc.set(fc.map((v) => v * 1.45 * fire), 9);
    const laneX = new Float32Array(5);
    const live = lanes.filter((l) => !Number.isNaN(l.x));
    live.forEach((l, i) => (laneX[i] = l.x));
    B.render({ rise: Math.min(rise, 2000), star: sp, time: tb, scroll: this.scroll, ripple: (performance.now() / 1000) * Math.PI * 2 * 5, lightP: lp, lightC: lc, laneX, lanes: live.length }, groups);
  }

  // ---- flames, sparks, lightning, instruments and words on the 2D layer --------------------------------------
  private overlay(now: number, run: boolean, sp: boolean, stats: any, rise: number, at: number) {
    const g = this.g, W = this.W, H = this.H, dpr = this.dpr, tNow = performance.now(), B = this.board;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!B) return;
    const lanes = this.lanes;
    const unit = B.project(0, 0, CONTACT)[2] / 153; // css px per concept pixel at the strike line
    // star power lightning along the rails
    if ((sp || tNow - this.spAt < 400) && run) {
      const rail = (k: number) => { const pts: Array<[number, number]> = []; for (let z = FAR_Z; z > CONTACT - 2.4; z -= 0.6) { const p = B.project(k * 2.55, 0.064, z, rise); pts.push([p[0], p[1]]); } return pts; };
      lightning(g, [rail(-1), rail(1)], Math.floor(tNow / 70), unit, sp ? 1 : Math.max(0, 1 - (tNow - this.spAt) / 400));
    }
    // flames at the rings
    const frames = flameFrames(sp);
    if (frames.length) {
      g.save(); g.globalCompositeOperation = "lighter";
      lanes.forEach((l, i) => {
        const v = this.burn[i];
        if (v <= 0.02 || Number.isNaN(l.x)) return;
        const [x, y] = B.project(l.x, 0.13, CONTACT, rise);
        const im = frames[(Math.floor(tNow / 45) + i * 2) % frames.length];
        const w = FIRE_W * unit * (0.9 + 0.1 * Math.sin(tNow / 37 + i)), h = FIRE_H * unit * (0.55 + 0.45 * v);
        g.globalAlpha = Math.min(1, v * 1.25);
        g.drawImage(im, x - w / 2, y - (FIRE_BASE / FIRE_H) * h, w, h);
      });
      g.restore();
    }
    // sparks
    g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = "round";
    for (const p of this.sparks) {
      const l = lanes[p.lane]; if (!l || Number.isNaN(l.x)) continue;
      const [x0, y0] = B.project(l.x, 0.13, CONTACT, rise);
      const x = x0 + p.x * 60 * unit, y = y0 + p.y * 60 * unit;
      g.globalAlpha = Math.min(1, p.life * 1.4); g.strokeStyle = p.sp ? "#c9f7ff" : p.life > 0.5 ? "#ffffff" : l.hex;
      g.lineWidth = 2.4 * unit;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - p.vx * 3.2 * unit, y - p.vy * 3.6 * unit); g.stroke();
    }
    g.restore();
    // Keycaps under the rings: which key plays which ring. Full strength on the home screen and through the first
    // 20 s of a song, then a little quieter, never gone. A pressed key lights up in its lane's colour.
    const caps = run ? this.info.keycaps : this.idleCaps;
    const capsA = caps.length >= 5 && (run || at > 2.2) ? (run ? Math.max(0.72, Math.min(1, 1 - (tNow - this.runStartedAt - 20000) / 2000)) : Math.min(1, (at - 2.2) * 3)) : 0;
    if (capsA > 0) {
      const hl = run ? this.session.heldLanes : null, held = hl ? (hl.lanes as boolean[]) : [];
      const kw = Math.max(26, 44 * unit), kh = Math.max(24, 40 * unit), r = 7 * unit;
      g.textAlign = "center"; g.textBaseline = "middle";
      lanes.forEach((l, i) => {
        if (!caps[i]) return;
        // drums: the kick has no ring; its key sits between the middle pads, in the kick bar's orange
        const kick = Number.isNaN(l.x);
        if (kick && lanes !== DRUMS) return;
        const hex = kick ? "#f58a1e" : l.hex;
        const [x, y0] = B.project(kick ? 0 : l.x, 0, CONTACT - 1.05, rise);
        const y = Math.min(y0, H - kh / 2 - 4);
        const on = Boolean(kick ? hl?.kick : held[i]);
        const label = caps[i], w = label.length > 2 ? Math.max(kw, (label.length * 15 + 16) * unit) : kw;
        g.globalAlpha = capsA;
        // the key's body, its coloured skirt, then its face
        g.fillStyle = on ? hex : "rgba(0,0,0,.55)"; g.beginPath(); g.roundRect(x - w / 2, y - kh / 2 + 4 * unit, w, kh, r); g.fill();
        g.fillStyle = on ? hex : "#141114"; g.strokeStyle = hex; g.lineWidth = Math.max(2, 3 * unit);
        g.beginPath(); g.roundRect(x - w / 2, y - kh / 2, w, kh, r); g.fill(); g.stroke();
        g.font = `${Math.round((label.length > 2 ? 20 : 27) * Math.max(unit, 0.62))}px ${FONT.impact}`;
        g.fillStyle = on ? "#1c191b" : "#fff1cc"; g.fillText(label, x, y + 1 * unit);
      });
      g.globalAlpha = 1;
    }
    if (!run || !stats) { void now; void at; return; }
    // the instruments
    const box = this.boardBox();
    const base = sp ? stats.multiplier / 2 : stats.multiplier;
    const st: HudState = {
      score: this.shownScore, combo: stats.combo, multiplier: stats.multiplier,
      lamps: sp || base >= (stats.maxMultiplier || 4) ? 10 : stats.combo % 10,
      starActive: sp, starAmount: Math.max(0, Math.min(1, stats.starPower.amount)), starReady: Boolean(stats.starPower.ready) && !sp,
      crowd: this.crowdShown, title: this.info.title, artist: this.info.artist,
      progress: this.info.duration > 0 ? Math.max(0, Math.min(1, now / this.info.duration)) : 0, stars: Number(stats.stars) || 0, starKey: this.info.starKey,
    };
    const slide = Math.min(1, Math.max(0, (tNow - this.runStartedAt) / 500));
    const ease = 1 - (1 - slide) ** 3;
    if (!this.portrait) {
      const s = B.view.sx;
      const hs = Math.max(0.45, Math.min(s, (box.left - 24) / (SCORE_W + 16), (W - box.right - 16) / (GAUGE_W + 4)));
      const yb = box.bottom - 12 * s;
      this.hud.score(g, box.left - (16 + SCORE_W) * hs - (1 - ease) * 300 * hs, yb - SCORE_H * hs, hs, st, dpr);
      this.hud.gauge(g, box.right + 4 * hs + (1 - ease) * 340 * hs, yb - GAUGE_H * hs, hs, st, dpr, tNow / 1000);
      this.hud.song(g, Math.max(0, B.view.ox) - (1 - ease) * 400 * s, 0, s, st, dpr);
    } else {
      const hs = Math.min(0.46, W / 860);
      this.hud.song(g, -14 * hs - (1 - ease) * 200, -6 * hs, hs * 0.92, st, dpr);
      this.hud.score(g, 6 - (1 - ease) * 200, 200 * hs, hs, st, dpr);
      this.hud.gauge(g, W - GAUGE_W * hs - 4 + (1 - ease) * 200, 112 * hs, hs, st, dpr, tNow / 1000);
    }
    // callouts
    const call = this.call;
    if (call) {
      const age = (tNow - call.at) / 1000;
      if (age < 1.9) {
        const pop = Math.min(1, age * 8), a = age > 1.5 ? 1 - (age - 1.5) / 0.4 : 1;
        const [cx, cy] = B.project(0, 0, CONTACT + L * 0.5, rise);
        const size = Math.min(W / 9, 64 * unit * 1.6) * (0.7 + 0.3 * pop + Math.max(0, 0.2 - age) * 0.7);
        g.save(); g.globalAlpha = a; g.translate(cx, cy); g.transform(1, 0, -0.12, 1, 0, 0);
        g.font = `${size}px ${FONT.impact}`; g.textAlign = "center"; g.textBaseline = "middle";
        g.lineJoin = "round"; g.lineWidth = size * 0.14; g.strokeStyle = "#1c191b"; g.strokeText(call.text, 0, 0);
        g.fillStyle = call.color; g.fillText(call.text, 0, 0);
        g.restore();
      } else this.call = null;
    }
    if (this.count > 0) {
      const age = Math.min(0.6, (tNow - this.countAt) / 1000), size = Math.min(W, H) * 0.22 * (1.15 - Math.min(0.15, age * 1.2));
      g.fillStyle = "rgba(10,8,8,.45)"; g.fillRect(0, 0, W, H);
      g.font = `${size}px ${FONT.impact}`; g.textAlign = "center"; g.textBaseline = "middle";
      g.lineWidth = size * 0.08; g.strokeStyle = "#1c191b"; g.lineJoin = "round"; g.strokeText(String(this.count), W / 2, H * 0.45);
      g.fillStyle = "#fff1cc"; g.fillText(String(this.count), W / 2, H * 0.45);
    }
    const ms = (tNow - this.missAt) / 1000;
    if (ms < 0.35) {
      const v = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.9); v.addColorStop(0, "transparent"); v.addColorStop(1, `rgba(255,60,45,${0.35 * (1 - ms / 0.35)})`);
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
  }
}

function smooth(x: number) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
