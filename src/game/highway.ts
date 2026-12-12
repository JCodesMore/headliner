// The gameplay picture: stage, fretboard highway, gems, strike line, sustains, star power and the amp-box
// HUD, drawn on one 2D canvas in the Headliner look (ported from design/concepts/prototype).
// It only draws: the notes, held frets and stats it shows come from the play session (the YARG rules).

import { LANE } from "./colors";
export { LANE };
const LANE_HI = ["#9dffbf", "#ffa39c", "#fff1a3", "#a8d0ff", "#ffd09c"];
const SPC = "#58e6ff"; // star power
const OPEN = "#b46bff";
const BG = "#0b0b0e", MUTED = "#a0a3ad", GOLD = "#ffd23f";
const F = (px: number, wt = 800) => `${wt} ${px}px Inter, "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;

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
  private ring = [0, 0, 0, 0, 0];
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
  /** Show the star power look regardless of the session (test scripts). */
  forceStar = false;
  /** Seconds of highway visible. */
  ahead = 1.6;
  info: HighwayInfo = { title: "", artist: "", duration: 0, keycaps: [], starKey: "SPACE" };

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext("2d", { alpha: false })!;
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
    this.flash.fill(0); this.lift.fill(0); this.missLane.fill(0); this.ring.fill(0); this.wasReady = false; this.count = 0; this.parts = []; this.call = null; this.missAt = -9e9; this.spAt = -9e9;
    this.shownScore = 0; this.crowd = 0.6; this.crowdShown = 0.6; this.first = 0; this.beatAt = 0;
  }

  // ---- what the run tells the picture ----------------------------------------------------------------------
  hit(note: any) {
    const sp = this.session?.stats.starPower.active;
    for (const lane of note.open ? [0, 1, 2, 3, 4] : note.frets) {
      this.flash[lane] = 1; this.ring[lane] = 1;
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
  callout(text: string, color = GOLD) { this.call = { text, color, at: performance.now() }; }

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
      this.ring[i] = Math.max(0, this.ring[i] - dt * 4.5);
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

    const sp = Boolean(stats.starPower.active) || this.forceStar;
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
    const crowd = this.crowdShown, pulse = Math.max(0, 1 - beatPhase * 2.4);
    g.fillStyle = sp ? "#06101a" : BG; g.fillRect(0, 0, W, H);
    const hy = this.py(1);
    // light beams in the fret colours, fanning out from behind the highway
    g.save(); g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 5; i++) {
      const tx = cx + (i - 2) * W * 0.3 + Math.sin(t * 0.5 + i * 1.3) * W * 0.03, w0 = 1.5 * U, w1 = (10 + 22 * crowd) * U;
      const gr = g.createLinearGradient(cx, hy, tx, 0); gr.addColorStop(0, "transparent"); gr.addColorStop(0.25, sp ? SPC : LANE[i]); gr.addColorStop(1, "transparent");
      g.globalAlpha = (0.1 + 0.3 * pulse) * (0.35 + crowd); g.fillStyle = gr;
      g.beginPath(); g.moveTo(cx - w0, hy); g.lineTo(cx + w0, hy); g.lineTo(tx + w1, 0); g.lineTo(tx - w1, 0); g.fill();
    }
    g.globalAlpha = 1;
    const glow = g.createRadialGradient(cx, hy, 0, cx, hy, H * 0.6);
    glow.addColorStop(0, `rgba(${sp ? "90,220,255" : "255,255,255"},${(0.05 + 0.1 * crowd + 0.05 * pulse).toFixed(3)})`); glow.addColorStop(1, "transparent");
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    g.restore();
    // the crowd: plain silhouettes against a low haze, bobbing on the beat
    const haze = g.createLinearGradient(0, H * 0.62, 0, H);
    haze.addColorStop(0, "transparent"); haze.addColorStop(1, `rgba(${sp ? "70,190,235" : "150,156,175"},${(0.07 + 0.13 * crowd).toFixed(3)})`);
    g.fillStyle = haze; g.fillRect(0, H * 0.62, W, H * 0.38);
    g.fillStyle = "#050507"; g.strokeStyle = "#050507"; g.lineCap = "round";
    const step = 30 * U, count = Math.ceil(W / step) + 1;
    for (let i = 0; i < count; i++) {
      const r1 = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1, r2 = Math.abs(Math.sin(i * 78.233) * 12345.678) % 1;
      const x = i * step + (r1 - 0.5) * step * 0.6, r = (11 + r2 * 5) * U;
      const y = H * (0.84 + r1 * 0.07) - pulse * (3 + 7 * crowd) * U * (0.4 + r2);
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.beginPath(); g.ellipse(x, y + r * 2.9, r * 1.9, r * 2.1, 0, 0, 7); g.fill(); g.fillRect(x - r * 1.9, y + r * 2.9, r * 3.8, H - y);
      if (r2 < 0.25 + crowd * 0.5) { g.lineWidth = r * 0.55; g.beginPath(); g.moveTo(x + r * 1.2, y + r * 1.4); g.lineTo(x + r * 1.7, y - r * (1.6 + pulse * 0.6)); g.stroke(); }
    }
    g.lineCap = "butt";
    if (crowd > 0.7) { // camera flashes
      g.save(); g.globalCompositeOperation = "lighter";
      for (let i = 0; i < 3; i++) {
        const seed = Math.floor(t * 9) * 7 + i * 13, r1 = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1, r2 = Math.abs(Math.sin(seed * 78.233) * 12345.678) % 1;
        if (r1 > crowd - 0.55) continue;
        const fx = W * (0.04 + r2 * 0.92), fy = H * (0.82 + r1 * 0.2), fr = 18 * U;
        const fg = g.createRadialGradient(fx, fy, 0, fx, fy, fr); fg.addColorStop(0, "#fff"); fg.addColorStop(1, "transparent");
        g.fillStyle = fg; g.fillRect(fx - fr, fy - fr, fr * 2, fr * 2);
      }
      g.restore();
    }
  }

  private quad(a: number, b: number, d0: number, d1: number) {
    const g = this.g;
    g.beginPath(); g.moveTo(this.px(a, d0), this.py(d0)); g.lineTo(this.px(b, d0), this.py(d0)); g.lineTo(this.px(b, d1), this.py(d1)); g.lineTo(this.px(a, d1), this.py(d1)); g.closePath();
  }

  private board(now: number, sp: boolean) {
    const { g, W, U } = this;
    this.quad(-1, 1, -0.09, 1);
    const base = g.createLinearGradient(0, this.py(1), 0, this.py(-0.09));
    if (sp) { base.addColorStop(0, "#041824"); base.addColorStop(1, "#0b3f58"); } else { base.addColorStop(0, "#0c0d11"); base.addColorStop(1, "#191a20"); }
    g.fillStyle = base; g.fill();
    g.save(); g.clip();
    // fret lines on the song's own beats (bar lines heavier), with a faint line on each half beat
    const beats = this.beats;
    let i = this.beatAt;
    while (i > 0 && beats[i] > now - 0.15) i--;
    const line = (time: number, kind: number) => {
      const d = (time - now) / this.ahead;
      if (d < -0.085 || d > 1) return;
      const y = this.py(d);
      g.strokeStyle = kind === 2 ? (sp ? "rgba(210,248,255,.85)" : "rgba(255,255,255,.6)") : kind === 1 ? (sp ? "rgba(160,240,255,.4)" : "rgba(255,255,255,.2)") : "rgba(255,255,255,.07)";
      g.lineWidth = Math.max(1, (kind === 2 ? 3.2 : 1.6) * this.sc(d) * U);
      g.beginPath(); g.moveTo(this.px(-1, d), y); g.lineTo(this.px(1, d), y); g.stroke();
    };
    for (; i < beats.length && beats[i] < now + this.ahead; i++) {
      line(beats[i], this.bars.has(i) ? 2 : 1);
      if (i + 1 < beats.length) line((beats[i] + beats[i + 1]) / 2, 0);
    }
    // lane lines
    for (let l = 0; l < 5; l++) {
      const x = this.laneX(l);
      const xa = this.px(x, -0.09), ya = this.py(-0.09), xb = this.px(x, 1), yb = this.py(1), wa = 2.4 * U, wb = 0.7 * U;
      g.fillStyle = sp ? "#8fe9ff" : LANE[l]; g.globalAlpha = 0.9;
      g.beginPath(); g.moveTo(xa - wa, ya); g.lineTo(xa + wa, ya); g.lineTo(xb + wb, yb); g.lineTo(xb - wb, yb); g.fill();
    }
    g.globalAlpha = 1;
    const fog = g.createLinearGradient(0, this.py(1), 0, this.py(0.62));
    fog.addColorStop(0, sp ? "#06101a" : BG); fog.addColorStop(0.25, sp ? "rgba(6,16,26,.8)" : "rgba(11,11,14,.8)"); fog.addColorStop(1, "transparent");
    g.fillStyle = fog; g.fillRect(0, this.py(1) - 2, W, this.py(0.6) - this.py(1) + 2);
    g.restore();
    // slim polished rails
    for (const s of [-1, 1]) {
      this.quad(s * 1.035, s * 1.06, -0.09, 1); g.fillStyle = sp ? "rgba(88,230,255,.22)" : "rgba(255,255,255,.1)"; g.fill();
      this.quad(s * 1.0, s * 1.035, -0.09, 1); g.fillStyle = sp ? "#9ff1ff" : "#eceef3"; g.fill();
    }
    // star power lightning along the rails
    if (sp || performance.now() - this.spAt < 500) {
      g.save(); g.globalCompositeOperation = "lighter"; g.strokeStyle = "#9ff1ff"; g.shadowColor = "#3fd7ff"; g.shadowBlur = 18 * U; g.lineWidth = 2 * U;
      for (const s of [-1, 1]) {
        g.beginPath(); let d = -0.06; g.moveTo(this.px(s * 1.04, d), this.py(d));
        while (d < 0.95) { d += 0.02 + Math.random() * 0.06; g.lineTo(this.px(s * (1.04 + (Math.random() - 0.35) * 0.16), d), this.py(d)); }
        g.stroke();
      }
      g.restore();
    }
  }

  private ell(x: number, y: number, rx: number, ry: number) { this.g.beginPath(); this.g.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, 7); }

  private gem(x: number, y: number, s: number, col: string, hi: string, alpha: number, star: boolean, kind: number, phrase = false) {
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
    if (kind === 2) { // a tap: a dark glass lid with a bright rim, no cap
      this.ell(x, top, r * 0.6, ry * 0.6); g.fillStyle = "#0c0d11"; g.fill();
      g.strokeStyle = hi; g.lineWidth = Math.max(1, r * 0.09); g.stroke();
      this.ell(x, top, r * 0.16, ry * 0.16); g.fillStyle = hi; g.fill();
    } else if (kind === 1) {
      this.ell(x, top, r * 0.6, ry * 0.6); g.fillStyle = "#ffffff"; g.fill();
    } else {
      this.ell(x, top, r * 0.44, ry * 0.44); g.fillStyle = "rgba(0,0,0,.45)"; g.fill();
      const cap = g.createLinearGradient(0, top - ry * 0.4, 0, top + ry * 0.4); cap.addColorStop(0, "#ffffff"); cap.addColorStop(1, star ? "#bdf6ff" : "#d2cfc8");
      this.ell(x, top - r * 0.03, r * 0.36, ry * 0.36); g.fillStyle = cap; g.fill();
    }
    if (phrase && r > 4) { // a star power phrase note carries a star on its cap
      const sr = r * 0.5;
      g.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? sr * 0.48 : sr, px = x + Math.cos(a) * q, py = top - r * 0.03 + Math.sin(a) * q * 0.56; if (k) g.lineTo(px, py); else g.moveTo(px, py); }
      g.closePath(); g.fillStyle = "#ffffff"; g.fill(); g.strokeStyle = "#0b6f8f"; g.lineWidth = Math.max(0.8, r * 0.05); g.stroke();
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
        this.gem(this.px(this.laneX(lane), d), this.py(d), this.sc(d), missed ? "#555" : star ? SPC : LANE[lane], missed ? "#888" : star ? "#eaffff" : LANE_HI[lane], fade, star, n.tap ? 2 : n.hopo ? 1 : 0, Boolean(n.star) && !missed);
      }
    }
  }

  private targets(sp: boolean) {
    const { g, hw, strikeY, U } = this;
    // the chunky strike bar
    this.quad(-1, 1, -0.011, 0.012);
    const bar = g.createLinearGradient(0, this.py(0.012), 0, this.py(-0.011));
    bar.addColorStop(0, "#ffffff"); bar.addColorStop(0.4, sp ? "#9ff1ff" : "#dfe2ea"); bar.addColorStop(1, sp ? "#1489b3" : "#6f727c");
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
      const rg = this.ring[i];
      if (rg > 0) {
        const k = 1 + (1 - rg) * 1.1;
        g.save(); g.globalAlpha = rg * rg; g.strokeStyle = hi; g.lineWidth = Math.max(1, 4 * U * rg);
        g.beginPath(); g.ellipse(x, y, r * k, ry * k, 0, 0, 7); g.stroke(); g.restore();
      }
      if (fl > 0) {
        g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.min(1, fl * 1.2);
        const fg = g.createRadialGradient(x, y - r * 0.4, 0, x, y - r * 0.4, r * 2.2); fg.addColorStop(0, "#fff"); fg.addColorStop(0.3, col); fg.addColorStop(1, "transparent");
        g.fillStyle = fg; g.fillRect(x - r * 2.5, y - r * 3, r * 5, r * 5);
        // flame tongues
        const tNow = performance.now() / 1000, fh = r * (1.2 + 1.7 * fl);
        const fgr = g.createLinearGradient(0, y, 0, y - fh);
        fgr.addColorStop(0, "#ffffff"); fgr.addColorStop(0.3, hi); fgr.addColorStop(0.65, col); fgr.addColorStop(1, "transparent");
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
        g.globalAlpha = Math.min(1, p.life * 1.4); g.strokeStyle = p.sp ? "#c9f7ff" : p.life > 0.5 ? "#ffffff" : LANE_HI[p.lane]; g.lineWidth = 2.2 * U; g.lineCap = "round";
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - p.vx * hw * 0.006, y - p.vy * hw * 0.0066); g.stroke(); continue;
      }
      const fg = g.createRadialGradient(x, y, 0, x, y, r);
      fg.addColorStop(0, p.sp ? "#c9f7ff" : LANE_HI[p.lane]); fg.addColorStop(0.35, p.sp ? "#3fd7ff" : LANE[p.lane]); fg.addColorStop(1, "transparent");
      g.globalAlpha = Math.min(0.5, p.life * 0.6); g.fillStyle = fg; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
    const caps = this.info.keycaps;
    if (caps.length === 5) {
      g.font = F(15 * U); g.textAlign = "center"; g.textBaseline = "middle";
      for (let i = 0; i < 5; i++) {
        const x = this.px(this.laneX(i), 0), y = strikeY + hw * 0.2, w = Math.max(22 * U, g.measureText(caps[i]).width + 10 * U);
        void w; g.fillStyle = "rgba(255,255,255,.85)"; g.fillText(caps[i], x, y + 3 * U);
      }
    }
  }

  private rr(x: number, y: number, w: number, h: number, r: number) { this.g.beginPath(); this.g.roundRect(x, y, w, h, r); }

  private hud(now: number, stats: any, sp: boolean) {
    const { g, W, H, cx, hw, strikeY, vanY, portrait } = this;
    const u = this.U, m = stats.multiplier as number, base = sp ? m / 2 : m, tNow = performance.now();
    const combo = stats.combo as number, spAmount = Math.max(0, Math.min(1, stats.starPower.amount as number)), ready = Boolean(stats.starPower.ready) && !sp;
    const lit = base >= (stats.maxMultiplier || 4) ? 10 : combo % 10;
    const mcol = sp ? SPC : ["#ffffff", GOLD, "#22e06b", "#b46bff"][Math.max(0, Math.min(3, base - 1))];
    const s = portrait ? 0.7 : Math.max(0.75, Math.min(1.15, (cx - hw * 1.12 - 40 * u) / (200 * u))) * u;
    g.textBaseline = "alphabetic";

    /* ---- left: score, streak, multiplier ring ---- */
    const lx = portrait ? 12 : cx - hw * 1.12 - 28 * u, yb = portrait ? 64 + 150 * s : strikeY + 6 * u;
    const al = portrait ? 1 : -1; // which way the column grows from its anchor
    g.textAlign = portrait ? "left" : "right";
    g.fillStyle = "#fff"; g.font = F(46 * s);
    g.fillText(Math.round(this.shownScore).toLocaleString("en-US"), lx, yb - 112 * s);
    g.fillStyle = MUTED; g.font = F(13 * s, 700);
    g.fillText("STREAK", lx + al * 84 * s, yb - 52 * s);
    g.fillStyle = "#fff"; g.font = F(28 * s);
    g.fillText(String(combo), lx + al * 84 * s, yb - 22 * s);
    const mr = 34 * s, mx = lx + al * mr, my = yb - mr - 12 * s;
    g.lineWidth = 6 * s; g.lineCap = "round";
    g.beginPath(); g.arc(mx, my, mr - 3 * s, 0, 7); g.strokeStyle = "rgba(255,255,255,.14)"; g.stroke();
    if (lit > 0) { g.beginPath(); g.arc(mx, my, mr - 3 * s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (lit / 10)); g.strokeStyle = mcol; g.stroke(); }
    g.lineCap = "butt";
    g.fillStyle = mcol; g.textAlign = "center"; g.textBaseline = "middle"; g.font = F(26 * s); g.fillText(m + "x", mx, my + 1.5 * s);
    g.textBaseline = "alphabetic";

    /* ---- right: star power bar, rock meter ---- */
    const cw = portrait ? 132 * 0.9 : Math.min(190 * s, W - (cx + hw * 1.12 + 28 * u) - 12);
    const rx = portrait ? W - cw - 12 : cx + hw * 1.12 + 28 * u;
    const top = yb - 150 * s;
    g.textAlign = "left"; g.fillStyle = ready || sp ? SPC : MUTED; g.font = F(12 * s, 700);
    g.globalAlpha = ready ? 0.65 + 0.35 * Math.sin(tNow / 160) : 1;
    g.fillText(ready ? "STAR POWER  " + this.info.starKey : "STAR POWER", rx, top + 4 * s); g.globalAlpha = 1;
    const bh = 10 * s;
    this.rr(rx, top + 14 * s, cw, bh, bh / 2); g.fillStyle = "rgba(255,255,255,.14)"; g.fill();
    if (spAmount > 0.01) {
      g.save(); if (ready || sp) { g.shadowColor = SPC; g.shadowBlur = 14 * s; }
      this.rr(rx, top + 14 * s, Math.max(bh, cw * spAmount), bh, bh / 2); g.fillStyle = ready || sp ? SPC : "#3aa9c7"; g.fill(); g.restore();
    }
    g.fillStyle = "rgba(11,11,14,.9)"; g.fillRect(rx + cw / 2 - 1, top + 14 * s, 2, bh); // half full fires
    const R = Math.min(cw * 0.42, 66 * s), gx = rx + cw / 2, gy = yb - 30 * s;
    const seg = (a: number, b: number, c: string) => { g.beginPath(); g.arc(gx, gy, R, Math.PI * (1 + a), Math.PI * (1 + b)); g.lineWidth = 6 * s; g.strokeStyle = c; g.stroke(); };
    const low = this.crowdShown < 0.22 && Math.sin(tNow / 110) > 0;
    seg(0.06, 0.33, low ? "#ff8a80" : "#ff4b3a"); seg(0.36, 0.64, GOLD); seg(0.67, 0.94, "#22e06b");
    const ang = Math.PI * (1 + 0.08 + this.crowdShown * 0.84 + Math.sin(tNow / 90) * 0.008);
    g.strokeStyle = "#fff"; g.lineWidth = 3 * s; g.lineCap = "round"; g.beginPath(); g.moveTo(gx, gy); g.lineTo(gx + Math.cos(ang) * (R - 9 * s), gy + Math.sin(ang) * (R - 9 * s)); g.stroke(); g.lineCap = "butt";
    g.beginPath(); g.arc(gx, gy, 5 * s, 0, 7); g.fillStyle = "#fff"; g.fill();
    g.fillStyle = MUTED; g.textAlign = "center"; g.font = F(12 * s, 700); g.fillText("ROCK METER", gx, gy + 24 * s);

    /* ---- top left: the song and how far in we are ---- */
    const px0 = portrait ? 12 : 24 * u, tw0 = portrait ? W - 86 : 300 * u, fs = portrait ? 15 : 19 * u;
    g.textAlign = "left"; g.fillStyle = "#fff"; g.font = F(fs);
    const title = this.info.artist ? `${this.info.title} / ${this.info.artist}` : this.info.title;
    let shown = title;
    while (shown.length > 4 && g.measureText(shown).width > tw0) shown = shown.slice(0, -2);
    if (shown !== title) shown = shown.trimEnd() + "…";
    g.fillText(shown, px0, portrait ? 26 : 38 * u);
    const prog = this.info.duration > 0 ? Math.max(0, Math.min(1, now / this.info.duration)) : 0;
    const py0 = portrait ? 36 : 52 * u;
    this.rr(px0, py0, tw0, 3, 1.5); g.fillStyle = "rgba(255,255,255,.14)"; g.fill();
    this.rr(px0, py0, Math.max(3, tw0 * prog), 3, 1.5); g.fillStyle = "#fff"; g.fill();

    const got = Math.max(0, Math.min(5, Number(stats.stars) || 0)), sr = (portrait ? 6 : 8 * u), sy = py0 + (portrait ? 13 : 18 * u);
    for (let i = 0; i < 5; i++) {
      const sx = px0 + sr + i * sr * 2.5;
      g.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? sr * 0.45 : sr; if (k) g.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); else g.moveTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
      g.closePath(); g.fillStyle = i < Math.floor(got) ? GOLD : "rgba(255,255,255,.14)"; g.fill();
    }

    /* ---- callouts: heavy white type with one colour rule ---- */
    const call = this.call;
    if (call) {
      const age = (tNow - call.at) / 1000;
      if (age < 1.9) {
        const pop = Math.min(1, age * 8), a = age > 1.5 ? 1 - (age - 1.5) / 0.4 : 1;
        const words = call.text.split(" ");
        const lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [call.text];
        const size = (portrait ? 30 : 46) * u * (0.7 + 0.3 * pop + Math.max(0, 0.2 - age) * 0.7);
        g.save(); g.globalAlpha = a;
        g.translate(portrait ? cx : cx - hw * 0.66, vanY + (strikeY - vanY) * (portrait ? 0.3 : 0.38));
        g.transform(1, 0, -0.14, 1, 0, 0);
        g.font = F(size, 900); g.textAlign = "center"; g.textBaseline = "middle";
        let tw = 0; for (const l of lines) tw = Math.max(tw, g.measureText(l).width);
        g.shadowColor = "rgba(0,0,0,.85)"; g.shadowBlur = size * 0.5; g.fillStyle = "#fff";
        lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * size * 1.02));
        g.shadowColor = "transparent";
        const uy = lines.length * size * 0.51 + size * 0.22, uw = tw * Math.min(1, age * 5);
        g.fillStyle = call.color; g.fillRect(-tw / 2, uy, uw, Math.max(3, size * 0.1));
        g.restore();
      } else this.call = null;
    }
    if (this.count > 0) { // count-in after a pause
      const age = Math.min(0.6, (tNow - this.countAt) / 1000), size = (portrait ? 110 : 160) * u * (1.15 - Math.min(0.15, age * 1.2));
      g.fillStyle = "rgba(11,11,14,.55)"; g.fillRect(0, 0, W, H);
      const cy = H * 0.45, cr = size * 0.72;
      g.lineWidth = 5 * u; g.beginPath(); g.arc(cx, cy, cr, 0, 7); g.strokeStyle = "rgba(255,255,255,.14)"; g.stroke();
      g.lineCap = "round"; g.beginPath(); g.arc(cx, cy, cr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - age / 0.6)); g.strokeStyle = "#fff"; g.stroke(); g.lineCap = "butt";
      g.font = F(size, 900); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff"; g.fillText(String(this.count), cx, cy + size * 0.04);
    }
    // red edge flash when a streak breaks
    const ms = (tNow - this.missAt) / 1000;
    if (ms < 0.35) {
      const v = g.createRadialGradient(cx, H / 2, H * 0.3, cx, H / 2, H * 0.9); v.addColorStop(0, "transparent"); v.addColorStop(1, `rgba(255,60,45,${0.4 * (1 - ms / 0.35)})`);
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
  }
}
