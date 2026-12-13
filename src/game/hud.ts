// The play screen's instruments and effects on a 2D canvas over the WebGL board: the score box with its streak
// lamps and multiplier, the Crowd gauge with its star power cells, the song card, hit flames, star power lightning,
// sparks and callouts. The artwork is a port of design/concepts-v3/renderer/instruments.py and effects.py.

const INK = "#1c191b", CREAM = "#fff1cc", GOLD = "#ffbd38", CYAN = "#77f5ff";
export const FONT = { impact: "Anton, Impact, 'Arial Narrow', sans-serif", bold: "'Libre Franklin', 'Franklin Gothic', Arial, sans-serif", script: "'Kaushan Script', 'Brush Script MT', cursive" };
type Stops = Array<[number, string]>;
const CHROME: Stops = [[0, "#fffbdb"], [0.18, "#938b82"], [0.41, "#413e42"], [0.49, "#fafafa"], [0.56, "#343038"], [0.78, "#676467"], [1, "#e2d9c4"]];
const BRASS: Stops = [[0, "#ffe8a0"], [0.22, "#bd8334"], [0.5, "#4d2d16"], [0.82, "#7c522a"], [1, "#ffc963"]];
const GLASS: Stops = [[0, "#3b3533"], [0.45, "#1b1617"], [0.51, "#110f11"], [1, "#2a1e17"]];
const DIAL: Stops = [[0, "#a99060"], [0.21, "#ffe6a4"], [0.64, "#fff0cb"], [1, "#b19261"]];
const rad = (d: number) => (d * Math.PI) / 180;

/** The concept's PIL drawing calls, on a canvas, in layout units. */
class Art {
  g: CanvasRenderingContext2D;
  constructor(public c: HTMLCanvasElement | OffscreenCanvas, scale: number) {
    this.g = c.getContext("2d") as CanvasRenderingContext2D;
    this.g.setTransform(scale, 0, 0, scale, 0, 0);
  }
  grad(x: number, y: number, w: number, h: number, stops: Stops, r = 0) {
    const g = this.g, l = g.createLinearGradient(0, y, 0, y + h);
    for (const [k, c] of stops) l.addColorStop(k, c);
    g.fillStyle = l; g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); g.fill();
  }
  rim(x: number, y: number, r: number, stops: Stops) {
    const g = this.g, l = g.createLinearGradient(0, y - r, 0, y + r);
    for (const [k, c] of stops) l.addColorStop(k, c);
    g.fillStyle = l; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  box(x: number, y: number, w: number, h: number, fill: string, r = 0) { const g = this.g; g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }
  disc(x: number, y: number, r: number, fill: string) { const g = this.g; g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  /** PIL arc: the stroke sits inside the radius. */
  arc(x: number, y: number, r: number, a0: number, a1: number, c: string, w: number) {
    const g = this.g; g.strokeStyle = c; g.lineWidth = w; g.lineCap = "butt";
    g.beginPath(); g.arc(x, y, r - w / 2, rad(a0), rad(a1)); g.stroke();
  }
  line(pts: number[][], c: string, w: number) {
    const g = this.g; g.strokeStyle = c; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round";
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  }
  poly(pts: number[][], fill: string) { const g = this.g; g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }
  star(x: number, y: number, r: number, fill: string) {
    const p: number[][] = [];
    for (let i = 0; i < 10; i++) { const k = i % 2 ? 0.46 : 1; p.push([x + Math.sin((i * Math.PI) / 5) * r * k, y - Math.cos((i * Math.PI) / 5) * r * k]); }
    this.poly(p, fill);
  }
  text(x: number, y: number, s: string, size: number, fill: string, face = FONT.impact, align: "mm" | "lm" | "rm" = "mm", stroke = 0, maxW = 0) {
    const g = this.g;
    g.font = `${size}px ${face}`;
    g.textAlign = align === "mm" ? "center" : align === "lm" ? "left" : "right";
    g.textBaseline = "middle";
    let fs = size;
    if (maxW) while (fs > 8 && g.measureText(s).width > maxW) { fs -= 1; g.font = `${fs}px ${face}`; }
    if (stroke) { g.lineWidth = stroke * 2; g.strokeStyle = INK; g.lineJoin = "round"; g.strokeText(s, x, y); }
    g.fillStyle = fill; g.fillText(s, x, y);
  }
  screw(x: number, y: number) { this.disc(x, y, 4.6, "#050407"); this.rim(x, y, 3.7, CHROME); this.line([[x - 2, y + 1.5], [x + 2, y - 1.5]], INK, 1.3); }
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ---- the score box -----------------------------------------------------------------------------------------------
export const SCORE_W = 242, SCORE_H = 266, GAUGE_W = 280, GAUGE_H = 269;
function scoreStatic(k: number): HTMLCanvasElement {
  const c = canvas(SCORE_W * k, SCORE_H * k), a = new Art(c, k);
  a.box(64, 5, 114, 40, INK, 19);
  a.grad(69, 8, 104, 36, CHROME, 15);
  a.box(74, 13, 94, 30, INK, 11);
  for (const [m, paint] of [[0, GLASS], [3, CHROME], [6, GLASS], [9, BRASS], [11, GLASS]] as Array<[number, Stops]>) a.grad(7 + m, 21 + m, 228 - 2 * m, 232 - 2 * m, paint, 16 - m * 0.55);
  a.g.strokeStyle = "#49413b"; a.g.lineWidth = 0.68; a.g.beginPath();
  for (let j = 40; j < 226; j += 5) for (let i = 22; i < 225; i += 5) { a.g.moveTo(i, j); a.g.lineTo(i + 1.6, j + 1.6); }
  a.g.stroke();
  a.grad(27, 34, 188, 47, BRASS, 5);
  a.box(29, 36, 184, 43, "#140e0a", 4);
  a.disc(121, 145, 64, "#0b090d");
  a.rim(121, 145, 61, CHROME);
  a.disc(121, 145, 57, "#100f12");
  a.rim(121, 145, 45, BRASS);
  a.rim(121, 145, 42, GLASS);
  a.grad(47, 195, 148, 42, CHROME, 6);
  a.box(50, 198, 142, 36, INK, 4);
  a.text(60, 216, "Streak", 19, CREAM, FONT.bold, "lm");
  for (const i of [21, 221]) for (const j of [38, 236]) a.screw(i, j);
  return c;
}
function gaugeStatic(k: number): HTMLCanvasElement {
  const c = canvas(GAUGE_W * k, GAUGE_H * k), a = new Art(c, k), x = 140, y = 175;
  a.disc(x, y, 127, "#09070b");
  a.rim(x, y, 124, CHROME);
  a.disc(x, y, 120, INK);
  for (let i = 0; i < 8; i++) {
    const t = 205 + i * 16.5;
    a.arc(x, y, 151, t, t + 14, "#090911", 36);
    a.arc(x, y, 149, t + 0.7, t + 13.3, "#807773", 31);
    a.arc(x, y, 147, t + 1.3, t + 12.7, "#142228", 27);
  }
  a.rim(x, y, 116, BRASS);
  a.rim(x, y, 112, GLASS);
  a.rim(x, y, 100, CHROME);
  a.disc(x, y, 96, INK);
  a.rim(x, y, 91, DIAL);
  ["#da3624", "#ffb116", "#36ad50"].forEach((col, i) => a.arc(x, y, 85, 198 + 48 * i, 246 + 48 * i, col, 26));
  for (let i = 0; i < 37; i++) {
    const t = rad(198 + i * 4), at = (r: number) => [x + r * Math.cos(t), y + r * Math.sin(t)];
    a.line([at(86), at(i % 3 === 0 ? 66 : 76)], INK, i % 3 === 0 ? 2 : 1);
  }
  a.arc(x, y, 61, 198, 342, "#856640", 1.2);
  return c;
}
function gaugeSill(k: number): HTMLCanvasElement {
  const c = canvas(GAUGE_W * k, GAUGE_H * k), a = new Art(c, k);
  a.grad(24, 197, 232, 44, CHROME, 9);
  a.grad(27, 200, 226, 38, GLASS, 7);
  for (const i of [41, 239]) a.screw(i, 219);
  a.text(140, 216, "Crowd", 34, CREAM, FONT.script);
  return c;
}

// ---- flames, from effects.py: layered turbulence through a fire palette, then a two-step glow ------------------
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function turbulence(r: () => number, a: number, b: number, w: number, h: number): Float32Array {
  const grid = new Float32Array(a * b);
  for (let i = 0; i < grid.length; i++) grid[i] = r() * 2 - 1;
  const out = new Float32Array(w * h);
  const cub = (p0: number, p1: number, p2: number, p3: number, t: number) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  const at = (i: number, j: number) => grid[Math.max(0, Math.min(b - 1, j)) * a + Math.max(0, Math.min(a - 1, i))];
  for (let y = 0; y < h; y++) {
    const gy = ((y + 0.5) * b) / h - 0.5, j = Math.floor(gy), ty = gy - j;
    for (let x = 0; x < w; x++) {
      const gx = ((x + 0.5) * a) / w - 0.5, i = Math.floor(gx), tx = gx - i;
      const row = (jj: number) => cub(at(i - 1, jj), at(i, jj), at(i + 1, jj), at(i + 2, jj), tx);
      out[y * w + x] = cub(row(j - 1), row(j), row(j + 1), row(j + 2), ty);
    }
  }
  return out;
}
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  // three box passes approximate a Gaussian
  let a = src.slice(), b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + Math.max(0, Math.min(w - 1, x))]; for (let x = 0; x < w; x++) { b[y * w + x] = s / (2 * r + 1); s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.max(0, Math.min(h - 1, y)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / (2 * r + 1); s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}
const FIRE = ["#000000", "#8b1d01", "#ff7101", "#ffec65", "#fffde6"], ICE = ["#000000", "#023864", "#00caff", "#bcfcff", "#ffffff"];
const KNOTS = [0, 0.18, 0.44, 0.76, 1.15];
function hexRgb(h: string) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export const FIRE_W = 224, FIRE_H = 244, FIRE_BASE = 215;
function flame(seed: number, sp: boolean): HTMLCanvasElement {
  const w = FIRE_W, h = FIRE_H, r = rng(seed);
  const T = (a: number, b: number) => turbulence(r, a, b, w, h);
  const b1 = T(8, 5), b2 = T(19, 9), b3 = T(45, 20), b4 = T(89, 37), lean = T(4, 5);
  const tongues = Array.from({ length: 6 }, () => [0.38 + r() * 0.69, 0.15 + r() * 0.22]);
  const pal = (sp ? ICE : FIRE).map(hexRgb);
  const ch: Float32Array[] = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = (215 - y) / 162;
    const billow = b1[i] * 0.6 + b2[i] * 0.33 + b3[i] * 0.17 + b4[i] * 0.07;
    const t = (x - 112) / 57 + v * (lean[i] * 0.57 + 0.08);
    let heat = 0;
    tongues.forEach(([ht, wd], k) => { const dist = Math.abs(t - (k - 2.5) * 0.32 * (1 - 0.51 * v) + billow * 0.31); heat += Math.max(0, 1 - v / ht - dist / wd + billow * 0.53); });
    heat = (heat + Math.exp(-2 * t * t - 10 * Math.abs(v))) * Math.min(1, Math.max(0, (v + 0.008) * 27)) * 0.83;
    heat += Math.exp(-t * t * 2.45 - v * v * 127) * 0.75;
    heat *= 0.93 - 0.36 * Math.min(1, t * t);
    let s = 0; while (s < 3 && heat > KNOTS[s + 1]) s++;
    const f = s >= 4 ? 1 : Math.max(0, (heat - KNOTS[s]) / (KNOTS[s + 1] - KNOTS[s]));
    const p0 = pal[s], p1 = pal[Math.min(4, s + 1)];
    for (let c = 0; c < 3; c++) ch[c][i] = heat >= 1.15 ? pal[4][c] : p0[c] + (p1[c] - p0[c]) * f;
  }
  // embers
  for (let e = 0; e < 19; e++) {
    const ex = 39 + r() * 144, ey = 65 + r() * 140, col = pal[1 + Math.floor(r() * 3)], len = 1 + r() * 6;
    for (let k = 0; k <= len; k++) { const px = Math.round(ex + ((ex - 112) * 0.05 * k) / len), py = Math.round(ey - k); if (px >= 0 && px < w && py >= 0 && py < h) for (let c = 0; c < 3; c++) ch[c][py * w + px] = Math.max(ch[c][py * w + px], col[c]); }
  }
  // the glow: (a + blur(a,11)) / 1.08, then (b + blur(b,24)) / 1.13
  for (let c = 0; c < 3; c++) {
    let a = boxBlur(ch[c], w, h, 1);
    const g1 = boxBlur(a, w, h, 6); for (let i = 0; i < a.length; i++) a[i] = Math.min(255, (a[i] + g1[i]) / 1.08);
    const g2 = boxBlur(a, w, h, 13); for (let i = 0; i < a.length; i++) a[i] = Math.min(255, (a[i] + g2[i]) / 1.13);
    ch[c] = a;
  }
  const cv = canvas(w, h), g = cv.getContext("2d")!, img = g.createImageData(w, h);
  // A screen blend over black, stored as colour plus coverage so it can sit on a transparent layer.
  for (let i = 0; i < w * h; i++) {
    const m = Math.max(ch[0][i], ch[1][i], ch[2][i], 1), k = 255 / m;
    img.data[i * 4] = ch[0][i] * k; img.data[i * 4 + 1] = ch[1][i] * k; img.data[i * 4 + 2] = ch[2][i] * k; img.data[i * 4 + 3] = m;
  }
  g.putImageData(img, 0, 0);
  return cv;
}
const flames: Record<string, CanvasImageSource[]> = {};
/** Builds one set of flame sprites (about 0.4 s of work): only for scripts/bake-flames.mjs and as a fallback. */
export function buildFlames(sp: boolean): HTMLCanvasElement[] {
  return Array.from({ length: 5 }, (_, i) => flame(17 + i * 31 + (sp ? 7 : 0), sp));
}
/** Loads the baked sprites (public/fx, made by buildFlames) so no frame ever pays for building them. */
export function loadFlames() {
  for (const sp of [false, true]) {
    const key = sp ? "ice" : "fire";
    const ims = Array.from({ length: 5 }, (_, i) => { const im = new Image(); im.src = `fx/${key}-${i}.webp`; return im; });
    Promise.all(ims.map((im) => im.decode())).then(() => { flames[key] = ims; }, () => { flames[key] = buildFlames(sp); });
  }
}
/** The flame sprites, or none until they have loaded. */
export function flameFrames(sp: boolean): CanvasImageSource[] {
  return flames[sp ? "ice" : "fire"] || [];
}

// ---- the instruments ---------------------------------------------------------------------------------------------
export interface HudState {
  score: number; combo: number; multiplier: number; lamps: number; starActive: boolean; starAmount: number; starReady: boolean;
  crowd: number; title: string; artist: string; progress: number; stars: number; starKey: string;
}

export class Hud {
  private k = 0;
  private sStatic: HTMLCanvasElement | null = null;
  private gStatic: HTMLCanvasElement | null = null;
  private gSill: HTMLCanvasElement | null = null;
  private dyn = canvas(SCORE_W, SCORE_H);
  private gdyn = canvas(GAUGE_W, GAUGE_H);
  private songArt = canvas(550, 226);
  private songKey = "";

  /** Re-cuts the cached artwork for a new pixel scale (or once the fonts arrive). */
  prepare(k: number, force = false) {
    if (!force && Math.abs(k - this.k) < 0.01 && this.sStatic) return;
    this.k = k;
    this.sStatic = scoreStatic(k); this.gStatic = gaugeStatic(k); this.gSill = gaugeSill(k);
    this.dyn.width = Math.ceil(SCORE_W * k); this.dyn.height = Math.ceil(SCORE_H * k);
    this.gdyn.width = Math.ceil(GAUGE_W * k); this.gdyn.height = Math.ceil(GAUGE_H * k);
    this.songKey = "";
  }

  /** The score box, its top-left corner at (x, y) in css px, `s` css px per layout unit. */
  score(g: CanvasRenderingContext2D, x: number, y: number, s: number, st: HudState, dpr: number) {
    this.prepare(s * dpr);
    const c = this.dyn, k = this.k, a = new Art(c, k);
    a.g.setTransform(1, 0, 0, 1, 0, 0); a.g.clearRect(0, 0, c.width, c.height); a.g.drawImage(this.sStatic!, 0, 0); a.g.setTransform(k, 0, 0, k, 0, 0);
    const cx = 121, cy = 145, lit = st.starActive ? CYAN : GOLD;
    const lamps = st.lamps;
    for (let i = 0; i < 10; i++) a.arc(cx, cy, 54, 134 + i * 27.5, 157 + i * 27.5, i < lamps ? lit : "#504846", 6);
    a.text(121, 57, Math.round(st.score).toLocaleString("en-US"), 39, "#ffcf67", FONT.impact, "mm", 0, 176);
    a.text(cx, cy - 1, `${st.multiplier}×`, 48, st.multiplier > 1 ? lit : CREAM);
    a.text(181, 216, String(st.combo), 30, "#ffffff", FONT.impact, "rm", 0, 110);
    this.mount(g, c, x, y, SCORE_W * s, SCORE_H * s, s);
  }

  gauge(g: CanvasRenderingContext2D, x: number, y: number, s: number, st: HudState, dpr: number, t: number) {
    this.prepare(s * dpr);
    const c = this.gdyn, k = this.k, a = new Art(c, k), cx = 140, cy = 175;
    a.g.setTransform(1, 0, 0, 1, 0, 0); a.g.clearRect(0, 0, c.width, c.height); a.g.drawImage(this.gStatic!, 0, 0); a.g.setTransform(k, 0, 0, k, 0, 0);
    const cells = st.starActive ? Math.ceil(st.starAmount * 8 - 1e-6) : Math.floor(st.starAmount * 8 + 1e-6);
    const blink = st.starReady && Math.sin(t * 9) > 0;
    for (let i = 0; i < 8; i++) {
      const tt = 205 + i * 16.5;
      if (i < cells) { a.arc(cx, cy, 145, tt + 1.8, tt + 12.2, "#1794ba", 23); a.arc(cx, cy, 142, tt + 2, tt + 12, blink ? "#e8ffff" : CYAN, 15); }
      a.arc(cx, cy, 145, tt + 2, tt + 12, "#aeedfa", 1.1);
      const ang = rad(tt + 7);
      a.poly([[0, 10], [6, 10], [1, 2], [6, 2], [-5, -10], [-1, -2], [-6, -2]].map(([u, v]) => [cx + (133 + v) * Math.cos(ang) - u * Math.sin(ang), cy + (133 + v) * Math.sin(ang) + u * Math.cos(ang)]), i < cells ? "#e8ffff" : "#126083");
    }
    const tn = rad(200 + 140 * Math.max(0, Math.min(1, st.crowd)) + Math.sin(t * 40) * 0.6);
    a.line([[cx + 2, cy + 3], [cx + 2 + 83 * Math.cos(tn), cy + 3 + 83 * Math.sin(tn)]], "#59432c", 5);
    a.line([[cx, cy], [cx + 84 * Math.cos(tn), cy + 84 * Math.sin(tn)]], "#b82214", 3);
    a.rim(cx, cy, 15, CHROME);
    a.disc(cx, cy, 11, "#191619");
    a.g.setTransform(1, 0, 0, 1, 0, 0);
    a.g.clearRect(0, Math.floor(209 * k), c.width, c.height);
    a.g.drawImage(this.gSill!, 0, 0);
    this.mount(g, c, x, y, GAUGE_W * s, GAUGE_H * s, s);
  }

  song(g: CanvasRenderingContext2D, x: number, y: number, s: number, st: HudState, dpr: number) {
    const k = s * dpr, key = `${k.toFixed(3)}|${st.title}|${st.artist}|${Math.floor(st.progress * 236)}|${Math.floor(st.stars)}`;
    if (key !== this.songKey) {
      this.songKey = key;
      const c = this.songArt; c.width = Math.ceil(550 * k); c.height = Math.ceil(226 * k);
      const a = new Art(c, k);
      a.text(52, 66, st.title, 58, CREAM, FONT.impact, "lm", 2, 460);
      a.text(52, 119, st.artist, 33, "#ffbf57", FONT.bold, "lm", 1.5, 460);
      a.box(54, 149, 236, 5, "#695853", 2);
      a.box(54, 149, Math.max(5, 236 * st.progress), 5, CREAM, 2);
      for (let i = 0; i < 5; i++) { a.star(67 + 30 * i, 178, 14, INK); a.star(67 + 30 * i, 178, 12, i < Math.floor(st.stars) ? GOLD : "#877e72"); }
    }
    g.drawImage(this.songArt, x, y, 550 * s, 226 * s);
  }

  private mount(g: CanvasRenderingContext2D, c: HTMLCanvasElement, x: number, y: number, w: number, h: number, s: number) {
    g.save();
    g.shadowColor = "rgba(0,0,0,.85)"; g.shadowBlur = 14 * s; g.shadowOffsetX = 2 * s; g.shadowOffsetY = 5 * s;
    g.drawImage(c, x, y, w, h);
    g.restore();
  }
}

/** Star power lightning along the two rails: forks that bend out and come back, in a cyan bloom. */
export function lightning(g: CanvasRenderingContext2D, rails: Array<Array<[number, number]>>, seed: number, s: number, alpha: number) {
  const r = rng(seed);
  const gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += r(); return (u - 2) * 0.9; };
  const segs: Array<[number, number, number, number, number]> = [];
  const fork = (x1: number, y1: number, x2: number, y2: number, power: number, spread: number) => {
    if (Math.abs(y2 - y1) < 6 * s) { segs.push([x1, y1, x2, y2, power]); return; }
    const xx = (x1 + x2) / 2 + gauss() * Math.abs(y2 - y1) * spread, yy = (y1 + y2) / 2 + (r() * 0.32 - 0.16) * (y2 - y1);
    fork(x1, y1, xx, yy, power, spread); fork(xx, yy, x2, y2, power, spread);
  };
  for (const [side, rail] of rails.entries()) {
    const k = side ? 1 : -1;
    const at = (y: number): number => { // x of the rail at screen height y
      for (let i = 1; i < rail.length; i++) if (rail[i][1] >= y) { const [x0, y0] = rail[i - 1], [x1, y1] = rail[i]; return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0 || 1); }
      return rail[rail.length - 1][0];
    };
    let y = rail[0][1];
    const yEnd = rail[rail.length - 1][1];
    while (y < yEnd) {
      const h = (69 + r() * 110) * s, peak = y + h * (0.18 + r() * 0.61), xx = at(peak) + k * (16 + r() * 49) * s;
      fork(at(y), y, xx, peak, 3.2, 0.26);
      fork(xx, peak, at(Math.min(yEnd, y + h)), Math.min(yEnd, y + h), 2.5, 0.29);
      fork(xx, peak, xx + k * (29 + r() * 65) * s, peak - (33 + r() * 86) * s, 1.4, 0.29);
      y += h;
    }
  }
  g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = "round"; g.globalAlpha = alpha;
  for (const [w, a, col] of [[9, 0.07, "#17deff"], [4, 0.2, "#4fe6ff"], [1, 1, ""]] as Array<[number, number, string]>) {
    for (const [x1, y1, x2, y2, p] of segs) {
      g.strokeStyle = col || (p > 2 ? "#e8ffff" : "#8deeff"); g.globalAlpha = alpha * a;
      g.lineWidth = Math.max(0.8, p * w * s * 0.8);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
  }
  g.restore();
}
