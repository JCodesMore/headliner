// The gameplay picture: stage, fretboard highway, gems, strike line, sustains, star power and the amp-box
// HUD, drawn on one 2D canvas in the Headliner look (ported from design/concepts/prototype).
// It only draws: the notes, held frets and stats it shows come from the play session (the YARG rules).

import { LANE } from "./colors";
export { LANE };
const LANE_HI = ["#9dffbf", "#ffa39c", "#fff1a3", "#a8d0ff", "#ffd09c"];
const SPC = "#58e6ff"; // star power
const OPEN = "#b46bff";
const PAPER = "#efe2c4";

export interface HighwayInfo {
  title: string;
  artist: string;
  duration: number;
  keycaps: string[]; // five labels under the strike line ("A".."G"); empty hides them
  starKey: string;
}
interface Particle { lane: number; x: number; y: number; vx: number; vy: number; life: number; k: number; sp: boolean; spark?: boolean }

const ART: Record<string, HTMLImageElement> = {};
function art(name: string, src: string) {
  if (ART[name]) return;
  const im = new Image();
  im.onload = () => { ART[name] = im; };
  im.src = src;
}

export class Highway {
  private g: CanvasRenderingContext2D;
  private W = 0; private H = 0; private U = 1; private cx = 0; private hw = 0; private strikeY = 0; private vanY = 0;
  private portrait = false;
  private flash = [0, 0, 0, 0, 0];
  private lift = [0, 0, 0, 0, 0];
  private parts: Particle[] = [];
  private call: { text: string; color: string; at: number } | null = null;
  private missAt = -9e9;
  private missLane = [0, 0, 0, 0, 0];
  private wasReady = false;
  /** Count-in number shown over the board (0 hides it). */
  count = 0;
  countAt = 0;
  private spAt = -9e9;
  private shownScore = 0;
  private crowd = 0.6;
  private crowdShown = 0.6;
  private lastDraw = 0;
  private first = 0; // index of the first note that can still be on screen
  private beats: number[] = [];
  private bars = new Set<number>();
  private beatAt = 0;
  private ro: ResizeObserver;

  session: any = null;
  /** Seconds of highway visible. */
  ahead = 1.6;
  info: HighwayInfo = { title: "", artist: "", duration: 0, keycaps: [], starKey: "SPACE" };

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext("2d", { alpha: false })!;
    art("stage", "art/stage.webp");
    art("wood", "art/wood.jpg");
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
  }
  dispose() { this.ro.disconnect(); }

  /** The lane a point on the canvas falls in (touch play), or -1; `top` true for the upper half. */
  laneAt(clientX: number, clientY: number): { lane: number; top: boolean } {
    const r = this.canvas.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    const rel = (x - this.cx) / this.hw;
    const lane = Math.max(0, Math.min(4, Math.round(rel / 0.37 + 2)));
    return { lane, top: y < this.H * 0.4 };
  }

  resize() {
    const g = this.g;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = this.W = this.canvas.clientWidth || 1, H = this.H = this.canvas.clientHeight || 1;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.portrait = W < H * 0.95;
    this.U = Math.max(0.5, Math.min(1.6, this.portrait ? W / 470 : Math.min(W / 1280, H / 720)));
    this.cx = W / 2;
    this.hw = this.portrait ? W * 0.47 : Math.min(W * 0.27, H * 0.5);
    this.strikeY = H * (this.portrait ? 0.8 : 0.86);
    this.vanY = H * (this.portrait ? 0.1 : 0.04);
    if (this.session) this.draw(this.lastTime);
  }

  /** Draw the last frame again (while the song stands still, for the count-in). */
  redraw() { if (this.session) this.draw(this.lastTime); }

  /** Beat times (seconds) and which of them start a bar, for the fret wires. */
  setBeats(beats: number[], barStarts: Set<number>) { this.beats = beats; this.bars = barStarts; this.beatAt = 0; }

  reset() {
    this.flash.fill(0); this.lift.fill(0); this.missLane.fill(0); this.wasReady = false; this.count = 0; this.parts = []; this.call = null; this.missAt = -9e9; this.spAt = -9e9;
    this.shownScore = 0; this.crowd = 0.6; this.crowdShown = 0.6; this.first = 0; this.beatAt = 0;
  }

  // ---- what the run tells the picture ----------------------------------------------------------------------
  hit(note: any) {
    const sp = this.session?.stats.starPower.active;
    for (const lane of note.open ? [0, 1, 2, 3, 4] : note.frets) {
      this.flash[lane] = 1;
      const n = note.open ? 4 : 9;
      for (let i = 0; i < n; i++) this.parts.push({ lane, x: (Math.random() - 0.5) * 0.7, y: 0, vx: (Math.random() - 0.5) * 1.6, vy: -(1.2 + Math.random() * 2.6), life: 1, k: 1.8 + Math.random() * 2.2, sp });
      for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, v = 3 + Math.random() * 6; this.parts.push({ lane, x: (Math.random() - 0.5) * 0.4, y: -0.2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, k: 2.2 + Math.random() * 2.5, sp, spark: true }); }
    }
    this.crowd = Math.min(1, this.crowd + 0.02);
  }
  miss(hadStreak: boolean, note?: any) {
    if (note && !note.open && Array.isArray(note.frets)) for (const l of note.frets) this.missLane[l] = 1;
    else if (!note) this.missLane.fill(0.7);
    if (hadStreak) this.missAt = performance.now();
    this.crowd = Math.max(0, this.crowd - 0.05);
  }
  starPower(active: boolean) { this.spAt = performance.now(); if (active) this.callout("STAR POWER!", SPC); }
  callout(text: string, color = "#f6d037") { this.call = { text, color, at: performance.now() }; }

  // ---- projection -------------------------------------------------------------------------------------------
  private K = 2.7;
  private sc(d: number) { return 1 / (1 + d * this.K); } // d: 0 at the strike line, 1 at the far end
  private py(d: number) { return this.vanY + (this.strikeY - this.vanY) * this.sc(d); }
  private px(x: number, d: number) { return this.cx + x * this.hw * this.sc(d); } // x: -1..1 across the board
  private laneX(i: number) { return (i - 2) * 0.37; }

  // GameEngine's renderer interface
  setNotes() {}
  clearEffects() {}
  flashLane() {}
  private lastTime = 0;

  draw(now: number) {
    const s = this.session;
    if (!s) return;
    this.lastTime = now;
    const tNow = performance.now();
    const dt = Math.min(0.05, Math.max(0, (tNow - this.lastDraw) / 1000));
    this.lastDraw = tNow;
    const stats = s.stats;
    const held = s.heldLanes.lanes as boolean[];
    for (let i = 0; i < 5; i++) {
      this.flash[i] = Math.max(0, this.flash[i] - dt * 5);
      this.lift[i] = held[i] ? 1 : Math.max(0, this.lift[i] - dt * 9);
      this.missLane[i] = Math.max(0, this.missLane[i] - dt * 3.5);
    }
    for (const p of this.parts) { p.life -= dt * p.k; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.spark ? 14 : 2.2) * dt; }
    if (this.parts.length) this.parts = this.parts.filter((p) => p.life > 0);
    this.shownScore += (stats.score - this.shownScore) * Math.min(1, dt * 12);
    this.crowdShown += (this.crowd - this.crowdShown) * Math.min(1, dt * 7);

    // where in the beat we are, for the lights and the board's nod
    const beats = this.beats;
    while (this.beatAt + 1 < beats.length && beats[this.beatAt + 1] <= now) this.beatAt++;
    while (this.beatAt > 0 && beats[this.beatAt] > now) this.beatAt--;
    const b0 = beats[this.beatAt] ?? 0, b1 = beats[this.beatAt + 1] ?? b0 + 0.5;
    const beatPhase = now >= b0 && b1 > b0 ? Math.min(1, (now - b0) / (b1 - b0)) : 1;

    const sp = Boolean(stats.starPower.active);
    const rdy = Boolean(stats.starPower.ready) && !sp;
    if (rdy && !this.wasReady && now > 0) this.callout("STAR POWER READY", SPC);
    this.wasReady = rdy;
    this.background(tNow / 1000, beatPhase, sp);
    const g = this.g;
    g.save();
    g.translate(0, Math.max(0, 1 - beatPhase * 5) * 2.5 * this.U);
    this.board(now, sp);
    this.notes(now, sp);
    this.targets(sp);
    g.restore();
    this.hud(now, stats, sp);
  }

  private background(t: number, beatPhase: number, sp: boolean) {
    const { g, W, H, U, cx } = this;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, sp ? "#04121c" : "#120a07"); bg.addColorStop(0.55, sp ? "#0a2233" : "#2a130b"); bg.addColorStop(1, "#070403");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const plate = ART.stage;
    if (plate) {
      const k = Math.max(W / plate.width, H / plate.height), aw = plate.width * k, ah = plate.height * k;
      const nod = Math.max(0, 1 - beatPhase * 3.5), z = 1 + 0.012 * nod * (0.4 + this.crowdShown);
      g.drawImage(plate, (W - aw * z) / 2, (H - ah * z) * 0.35 + nod * 3 * U, aw * z, ah * z);
      g.fillStyle = sp ? "rgba(4,40,70,.62)" : `rgba(10,5,3,${(0.58 - this.crowdShown * 0.42).toFixed(3)})`; g.fillRect(0, 0, W, H);
      if (this.crowdShown > 0.7) { // camera flashes in the crowd
        g.save(); g.globalCompositeOperation = "lighter";
        for (let i = 0; i < 3; i++) {
          const seed = Math.floor(t * 9) * 7 + i * 13, r1 = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1, r2 = Math.abs(Math.sin(seed * 78.233) * 12345.678) % 1;
          if (r1 > (this.crowdShown - 0.55)) continue;
          const fx = W * (0.08 + r2 * 0.84), fy = H * (0.2 + r1 * 0.5), fr = 26 * U;
          const fg = g.createRadialGradient(fx, fy, 0, fx, fy, fr); fg.addColorStop(0, "#fff"); fg.addColorStop(0.2, "rgba(255,240,200,.7)"); fg.addColorStop(1, "transparent");
          g.fillStyle = fg; g.fillRect(fx - fr, fy - fr, fr * 2, fr * 2);
        }
        g.restore();
      }
      const vg = g.createRadialGradient(cx, H * 0.62, H * 0.1, cx, H * 0.62, Math.max(W, H) * 0.75);
      vg.addColorStop(0, "rgba(6,3,2,.5)"); vg.addColorStop(0.45, "rgba(6,3,2,.12)"); vg.addColorStop(1, "rgba(6,3,2,.72)");
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
    }
    // truss lights, pulsing on the beat
    g.globalCompositeOperation = "lighter";
    const cols = sp ? ["#3fd7ff", "#88aaff", "#3fd7ff", "#bbffff", "#3fd7ff"] : ["#ff9a3c", "#ffcf6b", "#ff5a36", "#ffcf6b", "#ff9a3c"];
    for (let i = 0; i < 5; i++) {
      const lx = W * (0.1 + i * 0.2), sway = Math.sin(t * 0.6 + i * 1.7) * W * 0.09;
      const pulse = ((plate ? 0.05 : 0.14) + 0.16 * Math.max(0, 1 - beatPhase * 2.2) + (sp ? 0.1 : 0)) * (0.45 + this.crowdShown * 1.1);
      const gr = g.createLinearGradient(lx, 0, lx + sway, H * 0.8); gr.addColorStop(0, cols[i]); gr.addColorStop(1, "transparent");
      g.globalAlpha = pulse; g.fillStyle = gr;
      g.beginPath(); g.moveTo(lx - 6, 0); g.lineTo(lx + 6, 0); g.lineTo(lx + sway + W * 0.09, H * 0.82); g.lineTo(lx + sway - W * 0.09, H * 0.82); g.fill();
      g.globalAlpha = plate ? 0.35 : 0.9;
      const fl = g.createRadialGradient(lx, 4, 0, lx, 4, 46 * U); fl.addColorStop(0, "#fff"); fl.addColorStop(0.25, cols[i]); fl.addColorStop(1, "transparent");
      g.fillStyle = fl; g.fillRect(lx - 60 * U, 0, 120 * U, 60 * U);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    const haze = g.createLinearGradient(0, H * 0.45, 0, H); haze.addColorStop(0, "transparent"); haze.addColorStop(1, sp ? "rgba(40,150,200,.22)" : "rgba(255,120,50,.2)");
    g.fillStyle = haze; g.fillRect(0, H * 0.45, W, H * 0.55);
  }

  private quad(a: number, b: number, d0: number, d1: number) {
    const g = this.g;
    g.beginPath(); g.moveTo(this.px(a, d0), this.py(d0)); g.lineTo(this.px(b, d0), this.py(d0)); g.lineTo(this.px(b, d1), this.py(d1)); g.lineTo(this.px(a, d1), this.py(d1)); g.closePath();
  }

  private board(now: number, sp: boolean) {
    const { g, W, H, U, cx, hw, strikeY, vanY, K } = this;
    const wood = g.createLinearGradient(0, this.py(1), 0, this.py(-0.09));
    if (sp) { wood.addColorStop(0, "#04202e"); wood.addColorStop(1, "#0b4a66"); } else { wood.addColorStop(0, "#120906"); wood.addColorStop(0.5, "#2b140b"); wood.addColorStop(1, "#40200f"); }
    this.quad(-1, 1, -0.09, 1); g.fillStyle = wood; g.fill();
    g.save(); g.clip();
    const tex = ART.wood;
    const y0 = Math.floor(this.py(1)), y1 = Math.min(H, Math.ceil(this.py(-0.09)));
    if (tex) { // scanline perspective: one texture row per 2px, scrolling with the song
      const span = strikeY - vanY;
      for (let y = y0; y < y1; y += 2) {
        const sy = (y - vanY) / span, d = (1 / sy - 1) / K;
        const v = (((now + d * this.ahead) * 520) % tex.height + tex.height) % tex.height;
        g.drawImage(tex, 0, tex.height - 1 - Math.floor(v), tex.width, 1, cx - hw * sy, y, hw * 2 * sy, 2);
      }
      const sh = g.createLinearGradient(this.px(-1, 0), 0, this.px(1, 0), 0);
      sh.addColorStop(0, "rgba(0,0,0,.55)"); sh.addColorStop(0.18, "rgba(0,0,0,.12)"); sh.addColorStop(0.82, "rgba(0,0,0,.12)"); sh.addColorStop(1, "rgba(0,0,0,.55)");
      g.fillStyle = sh; g.fillRect(0, y0, W, y1 - y0);
      if (sp) { g.fillStyle = "rgba(10,110,160,.62)"; g.fillRect(0, y0, W, y1 - y0); }
    }
    // fret wires on the song's own beats; bar lines heavier
    const beats = this.beats;
    let i = this.beatAt;
    while (i > 0 && beats[i] > now - 0.15) i--;
    for (; i < beats.length && beats[i] < now + this.ahead; i++) {
      const d = (beats[i] - now) / this.ahead;
      if (d < -0.085) continue;
      const strong = this.bars.has(i), y = this.py(d);
      const lw = Math.max(1, (strong ? 9 : 4) * this.sc(d) * U);
      g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = lw; g.beginPath(); g.moveTo(this.px(-1, d), y + lw * 0.7); g.lineTo(this.px(1, d), y + lw * 0.7); g.stroke();
      g.strokeStyle = strong ? (sp ? "#d9fbff" : "#cfcac0") : (sp ? "rgba(160,240,255,.75)" : "rgba(170,163,150,.8)");
      g.beginPath(); g.moveTo(this.px(-1, d), y); g.lineTo(this.px(1, d), y); g.stroke();
      g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = Math.max(0.6, lw * 0.28); g.beginPath(); g.moveTo(this.px(-1, d), y - lw * 0.3); g.lineTo(this.px(1, d), y - lw * 0.3); g.stroke();
    }
    // strings
    for (let l = 0; l < 5; l++) {
      const x = this.laneX(l);
      const xa = this.px(x, -0.09), ya = this.py(-0.09), xb = this.px(x, 1), yb = this.py(1), wa = 3.4 * U, wb = 0.9 * U;
      g.fillStyle = sp ? "#8fe9ff" : LANE[l]; g.globalAlpha = 0.95;
      g.beginPath(); g.moveTo(xa - wa, ya); g.lineTo(xa + wa, ya); g.lineTo(xb + wb, yb); g.lineTo(xb - wb, yb); g.fill();
      g.fillStyle = sp ? "#eaffff" : LANE_HI[l]; g.globalAlpha = 0.9;
      g.beginPath(); g.moveTo(xa - wa * 0.3, ya); g.lineTo(xa + wa * 0.3, ya); g.lineTo(xb + wb * 0.3, yb); g.lineTo(xb - wb * 0.3, yb); g.fill();
    }
    g.globalAlpha = 1;
    // far fog
    const fog = g.createLinearGradient(0, this.py(1), 0, this.py(0.62));
    fog.addColorStop(0, sp ? "#04121c" : "#0d0705"); fog.addColorStop(0.25, sp ? "rgba(4,18,28,.8)" : "rgba(13,7,5,.8)"); fog.addColorStop(1, "transparent");
    g.fillStyle = fog; g.fillRect(0, this.py(1) - 2, W, this.py(0.6) - this.py(1) + 2);
    g.restore();
    // chrome rails
    for (const s of [-1, 1]) {
      this.quad(s * 1.07, s * 1.13, -0.09, 1); g.fillStyle = sp ? "#06364a" : "#1b1714"; g.fill(); // the rail's outer wall
      this.quad(s * 0.99, s * 1.08, -0.09, 1);
      const rail = g.createLinearGradient(this.px(s * 0.99, 0), 0, this.px(s * 1.08, 0), 0);
      rail.addColorStop(0, sp ? "#2aa9cf" : "#6f6b64"); rail.addColorStop(0.3, sp ? "#e9fdff" : "#fbf9f4"); rail.addColorStop(0.6, sp ? "#39c9ee" : "#a8a49c"); rail.addColorStop(1, sp ? "#0e6d8c" : "#55514b");
      g.fillStyle = rail; g.fill();
      g.strokeStyle = "rgba(0,0,0,.6)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(this.px(s * 0.99, -0.09), this.py(-0.09)); g.lineTo(this.px(s * 0.99, 1), this.py(1)); g.stroke();
    }
    // star power lightning along the rails
    if (sp || performance.now() - this.spAt < 500) {
      g.save(); g.globalCompositeOperation = "lighter"; g.strokeStyle = "#9ff1ff"; g.shadowColor = "#3fd7ff"; g.shadowBlur = 18 * U; g.lineWidth = 2.4 * U;
      for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
        g.beginPath(); let d = -0.06; g.moveTo(this.px(s * 1.04, d), this.py(d));
        while (d < 0.95) { d += 0.02 + Math.random() * 0.06; g.lineTo(this.px(s * (1.04 + (Math.random() - 0.35) * 0.2), d), this.py(d)); }
        g.stroke();
      }
      g.restore();
    }
  }

  private ell(x: number, y: number, rx: number, ry: number) { this.g.beginPath(); this.g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, 7); }

  private gem(x: number, y: number, s: number, col: string, hi: string, alpha: number, star: boolean, hopo: boolean) {
    const g = this.g, r = this.hw * 0.178 * s, ry = r * 0.52, top = y - r * 0.3;
    g.globalAlpha = alpha;
    this.ell(x, y + r * 0.2, r * 1.1, ry * 1.1); g.fillStyle = "rgba(0,0,0,.6)"; g.fill();
    // chrome base ring
    this.ell(x, y + r * 0.07, r, ry); g.fillStyle = "#3b3833"; g.fill();
    const ring = g.createLinearGradient(x - r, 0, x + r, 0); ring.addColorStop(0, "#8f8b84"); ring.addColorStop(0.3, "#ffffff"); ring.addColorStop(0.65, "#b9b5ad"); ring.addColorStop(1, "#6d6963");
    this.ell(x, y - r * 0.02, r, ry); g.fillStyle = ring; g.fill();
    this.ell(x, y - r * 0.05, r * 0.86, ry * 0.86); g.fillStyle = "#141210"; g.fill();
    // the coloured dome: a wall up to a lid
    if (r > 5) {
      const dome = g.createRadialGradient(x - r * 0.25, top - ry * 0.2, r * 0.05, x, y - r * 0.1, r * 0.95);
      dome.addColorStop(0, hi); dome.addColorStop(0.45, col); dome.addColorStop(1, "rgba(0,0,0,.85)");
      g.fillStyle = dome;
    } else g.fillStyle = col;
    g.beginPath(); g.ellipse(x, y - r * 0.08, r * 0.82, ry * 0.82, 0, 0, Math.PI); g.ellipse(x, top, r * 0.66, ry * 0.66, 0, Math.PI, 0, true); g.closePath(); g.fill();
    this.ell(x, top, r * 0.66, ry * 0.66); g.fill();
    // white cap; a hammer-on is all cap, glowing
    if (hopo) {
      this.ell(x, top, r * 0.6, ry * 0.6); g.fillStyle = "#ffffff"; g.fill();
    } else {
      this.ell(x, top, r * 0.44, ry * 0.44); g.fillStyle = "rgba(0,0,0,.45)"; g.fill();
      const cap = g.createLinearGradient(0, top - ry * 0.4, 0, top + ry * 0.4); cap.addColorStop(0, "#ffffff"); cap.addColorStop(1, star ? "#bdf6ff" : "#d2cfc8");
      this.ell(x, top - r * 0.03, r * 0.36, ry * 0.36); g.fillStyle = cap; g.fill();
    }
    if (r > 7) { // gloss
      g.globalAlpha = alpha * 0.55; g.fillStyle = "#fff";
      g.beginPath(); g.ellipse(x - r * 0.42, top + ry * 0.12, r * 0.16, ry * 0.3, -0.5, 0, 7); g.fill();
      g.globalAlpha = alpha;
    }
    if (star) {
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = alpha * 0.55;
      const gl = g.createRadialGradient(x, y - r * 0.2, 0, x, y - r * 0.2, r * 1.9); gl.addColorStop(0, "#bff6ff"); gl.addColorStop(1, "transparent");
      g.fillStyle = gl; g.fillRect(x - r * 2, y - r * 2, r * 4, r * 4); g.restore();
    }
    g.globalAlpha = 1;
  }

  private tail(n: any, lane: number, now: number, sp: boolean) {
    const g = this.g;
    const d0 = Math.max(0, (n.time - now) / this.ahead), d1 = Math.min(1, (n.endTime - now) / this.ahead);
    if (d1 <= d0) return;
    const x = this.laneX(lane), p = n.play, w = p.sustain === "held" ? 0.075 + 0.015 * Math.sin(performance.now() / 40) : 0.055;
    const lit = p.sustain === "held";
    const dead = p.state === "missed" || p.sustain === "dropped";
    const col = dead ? "#4a4540" : (sp || n.star) ? SPC : LANE[lane];
    g.beginPath(); g.moveTo(this.px(x - w, d0), this.py(d0)); g.lineTo(this.px(x + w, d0), this.py(d0)); g.lineTo(this.px(x + w, d1), this.py(d1)); g.lineTo(this.px(x - w, d1), this.py(d1)); g.closePath();
    if (lit) { g.save(); g.shadowColor = col; g.shadowBlur = 22 * this.U; g.fillStyle = "#fff"; g.fill(); g.restore(); }
    g.fillStyle = col; g.globalAlpha = lit ? 0.85 : 0.95; g.fill(); g.globalAlpha = 1;
    g.strokeStyle = "rgba(0,0,0,.5)"; g.lineWidth = 1; g.stroke();
    if (!dead) { const c = w * 0.35; g.beginPath(); g.moveTo(this.px(x - c, d0), this.py(d0)); g.lineTo(this.px(x + c, d0), this.py(d0)); g.lineTo(this.px(x + c, d1), this.py(d1)); g.lineTo(this.px(x - c, d1), this.py(d1)); g.closePath(); g.fillStyle = "#fff"; g.globalAlpha = lit ? 0.95 : 0.45; g.fill(); g.globalAlpha = 1; }
    if (lit) this.flash[lane] = Math.max(this.flash[lane], 0.55);
    if (lit && Math.random() < 0.5) this.parts.push({ lane, x: (Math.random() - 0.5) * 0.5, y: 0, vx: Math.random() - 0.5, vy: -(1 + Math.random() * 2), life: 0.7, k: 2, sp });
  }

  private openBar(d: number, alpha: number, col: string) {
    const g = this.g, y = this.py(d), s = this.sc(d), h = this.hw * 0.07 * s;
    g.globalAlpha = alpha;
    g.beginPath(); g.roundRect(this.px(-0.94, d), y - h * 0.5, this.px(0.94, d) - this.px(-0.94, d), h, h * 0.5);
    g.fillStyle = "#0d0d0d"; g.fill();
    g.beginPath(); g.roundRect(this.px(-0.92, d), y - h * 0.38, this.px(0.92, d) - this.px(-0.92, d), h * 0.62, h * 0.3);
    g.fillStyle = col; g.fill();
    g.globalAlpha = 1;
  }

  private notes(now: number, sp: boolean) {
    const notes = this.session.notes as any[];
    while (this.first < notes.length && notes[this.first].endTime < now - 0.5) this.first++;
    while (this.first > 0 && notes[this.first - 1].endTime >= now - 0.5) this.first--;
    let last = this.first;
    while (last < notes.length && notes[last].time < now + this.ahead) last++;
    // tails first, then gems, far to near
    for (let i = last - 1; i >= this.first; i--) {
      const n = notes[i];
      if (n.sustain > 0 && n.endTime > now - 0.05 && n.play.state !== "skipped") for (const lane of n.frets) this.tail(n, lane, now, sp);
    }
    for (let i = last - 1; i >= this.first; i--) {
      const n = notes[i], p = n.play;
      if (p.state === "hit" || p.state === "skipped") continue;
      const d = (n.time - now) / this.ahead;
      if (d < -0.085) continue;
      const missed = p.state === "missed";
      const star = (n.star || sp) && !missed;
      const fade = Math.min(1, (1 - d) * 5) * (missed ? 0.35 : 1);
      if (n.open) { this.openBar(d, fade, missed ? "#555" : star ? SPC : OPEN); continue; }
      for (const lane of n.frets) {
        this.gem(this.px(this.laneX(lane), d), this.py(d), this.sc(d), missed ? "#555" : star ? SPC : LANE[lane], missed ? "#888" : star ? "#eaffff" : LANE_HI[lane], fade, star, n.hopo || n.tap);
      }
    }
  }

  private targets(sp: boolean) {
    const { g, hw, strikeY, U } = this;
    // the chunky strike bar
    this.quad(-1, 1, -0.011, 0.012);
    const bar = g.createLinearGradient(0, this.py(0.012), 0, this.py(-0.011));
    bar.addColorStop(0, sp ? "#e9fdff" : "#f3f0ea"); bar.addColorStop(0.35, sp ? "#39c9ee" : "#9b978f"); bar.addColorStop(0.7, sp ? "#0e6d8c" : "#4b4741"); bar.addColorStop(1, "#1a1715");
    g.fillStyle = bar; g.fill(); g.strokeStyle = "rgba(0,0,0,.7)"; g.lineWidth = 1.5; g.stroke();
    for (let i = 0; i < 5; i++) {
      const lift = this.lift[i], fl = this.flash[i], ms = this.missLane[i];
      const x = this.px(this.laneX(i), 0), y = strikeY, r = hw * 0.19 * (1 + fl * 0.12), ry = r * 0.52;
      const col = sp ? SPC : LANE[i], hi = sp ? "#eaffff" : LANE_HI[i];
      this.ell(x, y + r * 0.2, r * 1.12, ry * 1.12); g.fillStyle = "rgba(0,0,0,.7)"; g.fill();
      this.ell(x, y + r * 0.09, r, ry); g.fillStyle = "#3b3833"; g.fill();
      const ring = g.createLinearGradient(x - r, 0, x + r, 0); ring.addColorStop(0, "#8f8b84"); ring.addColorStop(0.3, "#ffffff"); ring.addColorStop(0.65, "#b9b5ad"); ring.addColorStop(1, "#6d6963");
      this.ell(x, y, r, ry); g.fillStyle = ring; g.fill();
      this.ell(x, y - r * 0.02, r * 0.86, ry * 0.86); g.fillStyle = ms > 0.05 ? "#7a1410" : col; g.fill();
      this.ell(x, y - r * 0.02, r * 0.66, ry * 0.66); g.fillStyle = "#0c0a09"; g.fill();
      const hy = y - r * 0.04 - lift * r * 0.34; // the button head rises when pressed
      if (lift > 0.02) { g.beginPath(); g.ellipse(x, y - r * 0.02, r * 0.56, ry * 0.56, 0, 0, Math.PI); g.ellipse(x, hy, r * 0.56, ry * 0.56, 0, Math.PI, 0, true); g.closePath(); g.fillStyle = col; g.fill(); }
      this.ell(x, hy, r * 0.56, ry * 0.56); g.fillStyle = lift > 0.05 ? hi : "#34302c"; g.fill();
      this.ell(x, hy, r * 0.38, ry * 0.38); g.fillStyle = lift > 0.05 ? "#fff" : col; g.globalAlpha = lift > 0.05 ? 1 : 0.5; g.fill(); g.globalAlpha = 1;
      if (ms > 0.05) { // a miss: the fret goes red with a cross
        g.save(); g.globalAlpha = Math.min(1, ms * 1.6); g.strokeStyle = "#ff3b2a"; g.lineWidth = 5 * U; g.lineCap = "round";
        const c = r * 0.42; g.beginPath(); g.moveTo(x - c, y - c * 0.52); g.lineTo(x + c, y + c * 0.52); g.moveTo(x + c, y - c * 0.52); g.lineTo(x - c, y + c * 0.52); g.stroke(); g.restore();
      }
      if (fl > 0) {
        g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.min(1, fl * 1.2);
        const fg = g.createRadialGradient(x, y - r * 0.4, 0, x, y - r * 0.4, r * 2.2); fg.addColorStop(0, "#fff"); fg.addColorStop(0.3, sp ? SPC : "#ffb347"); fg.addColorStop(1, "transparent");
        g.fillStyle = fg; g.fillRect(x - r * 2.5, y - r * 3, r * 5, r * 5);
        // flame tongues
        const tNow = performance.now() / 1000, fh = r * (1.6 + 2.2 * fl);
        const fgr = g.createLinearGradient(0, y, 0, y - fh);
        fgr.addColorStop(0, "#ffffff"); fgr.addColorStop(0.25, sp ? "#9ff1ff" : "#ffe36a"); fgr.addColorStop(0.6, sp ? "#2aa9ff" : "#ff7a1a"); fgr.addColorStop(1, "transparent");
        g.fillStyle = fgr;
        for (let k = -1; k <= 1; k++) {
          const bx = x + k * r * 0.42, w = r * (k ? 0.3 : 0.44), h = fh * (k ? 0.62 : 1) * (0.85 + 0.15 * Math.sin(tNow * 38 + i * 2 + k));
          const tipX = bx + Math.sin(tNow * 23 + i + k * 2) * r * 0.22 + k * r * 0.25;
          g.beginPath(); g.moveTo(bx - w, y - r * 0.1); g.quadraticCurveTo(bx - w * 0.9, y - h * 0.5, tipX, y - h); g.quadraticCurveTo(bx + w * 0.9, y - h * 0.5, bx + w, y - r * 0.1); g.closePath(); g.fill();
        }
        g.restore();
      }
    }
    g.save(); g.globalCompositeOperation = "lighter";
    for (const p of this.parts) {
      const x = this.px(this.laneX(p.lane), 0) + p.x * hw * 0.2, y = strikeY + p.y * hw * 0.22 - hw * 0.05, r = hw * 0.075 * (0.35 + p.life);
      if (p.spark) {
        g.globalAlpha = Math.min(1, p.life * 1.4); g.strokeStyle = p.sp ? "#c9f7ff" : p.life > 0.5 ? "#fff3b0" : "#ffa52e"; g.lineWidth = 2.2 * U; g.lineCap = "round";
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - p.vx * hw * 0.006, y - p.vy * hw * 0.0066); g.stroke(); continue;
      }
      const fg = g.createRadialGradient(x, y, 0, x, y, r);
      fg.addColorStop(0, p.sp ? "#c9f7ff" : "#ffd97a"); fg.addColorStop(0.35, p.sp ? "#3fd7ff" : p.life > 0.5 ? "#ff9a1f" : "#ff4a1c"); fg.addColorStop(1, "transparent");
      g.globalAlpha = Math.min(0.75, p.life * 0.9); g.fillStyle = fg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
    const caps = this.info.keycaps;
    if (caps.length === 5) {
      g.font = `700 ${13 * U}px Oswald, Arial`; g.textAlign = "center"; g.textBaseline = "middle";
      for (let i = 0; i < 5; i++) {
        const x = this.px(this.laneX(i), 0), y = strikeY + hw * 0.2, w = Math.max(22 * U, g.measureText(caps[i]).width + 10 * U);
        g.fillStyle = PAPER; g.beginPath(); g.roundRect(x - w / 2, y - 10 * U, w, 20 * U, 3 * U); g.fill();
        g.fillStyle = "#1a1410"; g.fillText(caps[i], x, y + 1);
      }
    }
  }

  /** A spiky poster starburst around the origin. */
  private burst(rx: number, ry: number, spikes: number, fill: string, stroke: string, lw: number) {
    const g = this.g;
    g.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2, k = i % 2 ? 0.74 : 1 + 0.12 * Math.sin(i * 2.7);
      const x = Math.cos(a) * rx * k, y = Math.sin(a) * ry * k;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath(); g.fillStyle = fill; g.fill();
    if (stroke) { g.lineJoin = "round"; g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); }
  }

  private rr(x: number, y: number, w: number, h: number, r: number) { this.g.beginPath(); this.g.roundRect(x, y, w, h, r); }

  private hud(now: number, stats: any, sp: boolean) {
    const { g, W, H, cx, hw, strikeY, vanY, portrait } = this;
    const u = this.U, m = stats.multiplier as number, base = sp ? m / 2 : m;
    const combo = stats.combo as number, spAmount = stats.starPower.amount as number, ready = Boolean(stats.starPower.ready) && !sp;
    const small = portrait;
    const k = small ? 0.72 : 1; // the two amp boxes shrink on a phone and sit above the board
    /* ---- left: amp-head score box + multiplier ---- */
    const bw = 196 * u * k, bh = 150 * u * k;
    const bx = small ? 10 : cx - hw * 1.12 - bw - 26 * u, by = small ? 54 : strikeY - bh - 8 * u;
    const s = u * k;
    g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 20 * s; g.shadowOffsetY = 8 * s; this.rr(bx, by, bw, bh, 10 * s); g.fillStyle = "#15110f"; g.fill(); g.restore();
    this.rr(bx + 1.5, by + 1.5, bw - 3, bh - 3, 9 * s); g.strokeStyle = "#c9c4b8"; g.lineWidth = 3 * s; g.stroke();
    this.rr(bx + 10 * s, by + 10 * s, bw - 20 * s, 52 * s, 5 * s); g.fillStyle = sp ? "#bff3ff" : "#efc437"; g.fill();
    g.fillStyle = "rgba(0,0,0,.08)"; for (let i = 0; i < 26; i++) g.fillRect(bx + 10 * s, by + 10 * s + i * 2 * s, bw - 20 * s, 1 * s);
    g.fillStyle = "#17120c"; g.textAlign = "right"; g.textBaseline = "middle"; g.font = `400 ${34 * s}px "Alfa Slab One", Georgia, serif`;
    g.fillText(Math.round(this.shownScore).toLocaleString("en-US"), bx + bw - 18 * s, by + 38 * s);
    this.rr(bx + 10 * s, by + 70 * s, bw - 20 * s, bh - 80 * s, 5 * s); g.fillStyle = "#2a2420"; g.fill(); g.save(); g.clip();
    g.strokeStyle = "rgba(232,182,44,.12)"; g.lineWidth = 1;
    for (let i = -10; i < 40; i++) { g.beginPath(); g.moveTo(bx + i * 9 * s, by + 70 * s); g.lineTo(bx + i * 9 * s + 80 * s, by + bh); g.moveTo(bx + i * 9 * s + 80 * s, by + 70 * s); g.lineTo(bx + i * 9 * s, by + bh); g.stroke(); }
    g.restore();
    const mx = bx + 50 * s, my = by + 106 * s, mr = 30 * s;
    const mcol = sp ? SPC : ["#e9e3d2", "#f2c81f", "#27c35d", "#c56bff"][Math.max(0, Math.min(3, base - 1))];
    const lit0 = base >= (stats.maxMultiplier || 4) ? 10 : combo % 10;
    g.save(); g.translate(mx, my); g.rotate(-0.08);
    if (m > 1) this.burst(mr * 1.5, mr * 1.4, 14, sp ? "#0b3f58" : "#d8401c", "#120c08", 2 * s);
    g.restore();
    g.beginPath(); g.arc(mx, my, mr, 0, 7); g.fillStyle = "#0d0b0a"; g.fill(); g.lineWidth = 5 * s; g.strokeStyle = "#3a342e"; g.stroke();
    g.beginPath(); g.arc(mx, my, mr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (lit0 / 10)); g.strokeStyle = mcol; g.stroke();
    g.fillStyle = mcol; g.textAlign = "center"; g.font = `400 ${30 * s}px "Alfa Slab One", Georgia, serif`; g.fillText(m + "x", mx, my + 2 * s);
    const lit = base >= (stats.maxMultiplier || 4) ? 10 : combo % 10; // ten lamps to the next multiplier
    for (let i = 0; i < 10; i++) {
      const lx = bx + 100 * s + (i % 5) * 17 * s, ly = by + 96 * s + Math.floor(i / 5) * 18 * s;
      g.beginPath(); g.arc(lx, ly, 6 * s, 0, 7); g.fillStyle = i < lit ? mcol : "#0d0b0a"; g.fill(); g.strokeStyle = "#5b544c"; g.lineWidth = 1.5; g.stroke();
    }
    g.fillStyle = PAPER; g.font = `700 ${11 * s}px Oswald, Arial`; g.textAlign = "left"; g.fillText("STREAK  " + combo, bx + 94 * s, by + 136 * s);

    /* ---- right: star power tubes + crowd needle ---- */
    const gw = 176 * s, gh = 150 * s, gx = small ? W - gw - 10 : cx + hw * 1.12 + 26 * u, gy = by;
    g.save(); g.shadowColor = "rgba(0,0,0,.6)"; g.shadowBlur = 20 * s; g.shadowOffsetY = 8 * s; this.rr(gx, gy, gw, gh, 10 * s); g.fillStyle = "#15110f"; g.fill(); g.restore();
    this.rr(gx + 1.5, gy + 1.5, gw - 3, gh - 3, 9 * s); g.strokeStyle = "#c9c4b8"; g.lineWidth = 3 * s; g.stroke();
    for (let i = 0; i < 6; i++) {
      const tx = gx + 23 * s + i * 26 * s, ty = gy + 14 * s, on = spAmount > i / 6 + 0.01, glow = ready || sp;
      this.rr(tx - 8 * s, ty, 16 * s, 34 * s, 8 * s); g.fillStyle = on ? (glow ? "#bff6ff" : "#3aa9c7") : "#262220"; g.fill(); g.strokeStyle = "#8b857b"; g.lineWidth = 1.5; g.stroke();
      if (on) {
        g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = glow ? 0.5 + 0.3 * Math.sin(performance.now() / 110 + i) : 0.3;
        const gl = g.createRadialGradient(tx, ty + 17 * s, 0, tx, ty + 17 * s, 30 * s); gl.addColorStop(0, SPC); gl.addColorStop(1, "transparent");
        g.fillStyle = gl; g.fillRect(tx - 30 * s, ty - 14 * s, 60 * s, 62 * s); g.restore();
      }
      g.fillStyle = "#5b544c"; g.fillRect(tx - 9 * s, ty + 32 * s, 18 * s, 6 * s);
    }
    const cgx = gx + gw / 2, cgy = gy + gh - 16 * s, R = 66 * s;
    g.beginPath(); g.arc(cgx, cgy, R, Math.PI, 0); g.closePath(); g.fillStyle = PAPER; g.fill();
    const seg = (a: number, b: number, c: string) => { g.beginPath(); g.arc(cgx, cgy, R - 6 * s, Math.PI * (1 + a), Math.PI * (1 + b)); g.lineWidth = 11 * s; g.strokeStyle = c; g.stroke(); };
    seg(0.04, 0.34, "#e2472a"); seg(0.35, 0.65, "#e8b62c"); seg(0.66, 0.96, "#27a651");
    g.fillStyle = "#17120c"; g.textAlign = "center"; g.font = `400 ${15 * s}px Rye, Georgia, serif`; g.fillText("ROCK", cgx, cgy - 22 * s);
    const ang = Math.PI * (1 + 0.06 + this.crowdShown * 0.88 + Math.sin(performance.now() / 90) * 0.012);
    g.strokeStyle = "#17120c"; g.lineWidth = 3.5 * s; g.lineCap = "round"; g.beginPath(); g.moveTo(cgx, cgy); g.lineTo(cgx + Math.cos(ang) * (R - 10 * s), cgy + Math.sin(ang) * (R - 10 * s)); g.stroke(); g.lineCap = "butt";
    g.beginPath(); g.arc(cgx, cgy, 8 * s, 0, 7); g.fillStyle = "#17120c"; g.fill();
    if (ready && now > 0) {
      g.fillStyle = SPC; g.font = `700 ${12 * s}px Oswald, Arial`; g.textAlign = "center"; g.globalAlpha = 0.6 + 0.4 * Math.sin(performance.now() / 160);
      g.fillText(this.info.starKey, gx + gw / 2, small ? gy + gh + 12 * s : gy - 10 * s); g.globalAlpha = 1;
    }

    /* ---- top left: the song on a paper strip, with how far in we are ---- */
    const pxl = small ? 10 : 22 * u, pyl = small ? 10 : 18 * u;
    const pw = small ? W - 74 : 300 * u, ph = small ? 34 : 62 * u;
    g.save(); g.translate(pxl, pyl); if (!small) g.rotate(-0.012);
    g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 12 * u; g.shadowOffsetY = 4 * u;
    g.fillStyle = PAPER; g.fillRect(0, 0, pw, ph); g.shadowColor = "transparent";
    g.fillStyle = "#1a1410"; g.textAlign = "left"; g.textBaseline = "alphabetic";
    const title = this.info.artist ? `${this.info.title} / ${this.info.artist}` : this.info.title;
    g.font = `400 ${(small ? 15 : 19 * u)}px "Alfa Slab One", Georgia, serif`;
    let shown = title;
    while (shown.length > 4 && g.measureText(shown).width > pw - 20 * u) shown = shown.slice(0, -2);
    if (shown !== title) shown = shown.trimEnd() + "…";
    g.fillText(shown, 10 * u, small ? 18 : 27 * u);
    const prog = this.info.duration > 0 ? Math.max(0, Math.min(1, now / this.info.duration)) : 0;
    const barY = small ? 24 : 40 * u, barW = pw - 20 * u, barH = small ? 5 : 8 * u;
    this.rr(10 * u, barY, barW, barH, barH / 2); g.fillStyle = "rgba(26,20,16,.2)"; g.fill();
    this.rr(10 * u, barY, Math.max(barH, barW * prog), barH, barH / 2); g.fillStyle = "#e2472a"; g.fill();
    g.restore();

    /* ---- callouts: hand-lettered on a starburst ---- */
    const call = this.call;
    if (call) {
      const age = (performance.now() - call.at) / 1000;
      if (age < 1.9) {
        const pop = Math.min(1, age * 7), a = age > 1.5 ? 1 - (age - 1.5) / 0.4 : 1;
        const words = call.text.split(" ");
        const lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [call.text];
        const size = (portrait ? 34 : 54) * u * (0.6 + 0.4 * pop + Math.max(0, 0.25 - age) * 0.8);
        g.save(); g.globalAlpha = a;
        g.translate(portrait ? cx : cx - hw * 0.62, vanY + (strikeY - vanY) * (portrait ? 0.3 : 0.36)); g.rotate(-0.09 + Math.sin(age * 9) * 0.012);
        g.font = `400 ${size}px Rye, "Alfa Slab One", Georgia, serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
        let tw = 0; for (const l of lines) tw = Math.max(tw, g.measureText(l).width);
        const rx = tw * 0.68 + size * 0.5, ry = size * (lines.length * 0.62 + 0.75);
        this.burst(rx, ry, 22, call.color === SPC ? "#0b3f58" : "#d8401c", "#120c08", size * 0.1);
        this.burst(rx * 0.86, ry * 0.84, 22, call.color === SPC ? "#1489b3" : "#f08a1e", "", 0);
        lines.forEach((l, i) => {
          const ly = (i - (lines.length - 1) / 2) * size * 1.02;
          g.strokeStyle = "#120c08"; g.lineWidth = size * 0.26; g.strokeText(l, 0, ly);
          g.fillStyle = "rgba(0,0,0,.9)"; g.fillText(l, size * 0.05, ly + size * 0.07);
          g.fillStyle = call.color; g.fillText(l, 0, ly);
        });
        g.restore();
      } else this.call = null;
    }
    if (this.count > 0) { // count-in after a pause
      const age = (performance.now() - this.countAt) / 1000, size = (portrait ? 110 : 170) * u * (1.25 - Math.min(0.25, age * 1.6));
      g.save(); g.fillStyle = "rgba(8,4,3,.35)"; g.fillRect(0, 0, W, H);
      g.translate(cx, H * 0.45); g.rotate(-0.06);
      this.burst(size * 0.95, size * 0.8, 20, "#d8401c", "#120c08", size * 0.05);
      this.burst(size * 0.8, size * 0.66, 20, "#f08a1e", "", 0);
      g.font = `400 ${size}px Rye, "Alfa Slab One", Georgia, serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
      g.strokeStyle = "#120c08"; g.lineWidth = size * 0.16; g.strokeText(String(this.count), 0, size * 0.04);
      g.fillStyle = "#f6d037"; g.fillText(String(this.count), 0, size * 0.04);
      g.restore();
    }
    // red edge flash when a streak breaks
    const ms = (performance.now() - this.missAt) / 1000;
    if (ms < 0.35) {
      const v = g.createRadialGradient(cx, H / 2, H * 0.3, cx, H / 2, H * 0.9); v.addColorStop(0, "transparent"); v.addColorStop(1, `rgba(226,50,30,${0.45 * (1 - ms / 0.35)})`);
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
  }
}
