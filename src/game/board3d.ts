// The highway in WebGL2: the neck, rails, strings, fret bars, the five fret rings, gems, sustains and kick bars.
// Geometry, camera and shading are a real-time port of the offline concept renderer (design/concepts-v3/renderer):
// the same lathe profiles, the same materials (colour, roughness, metalness, emission, wear, finish), the same
// three lights and environment reflection, the same tone curve. Only the ray-traced shadows and bloom are left out.

// ---- the concept's camera and board, in its own units (one unit = one lane) -----------------------------------
export const STRIKE = 960, VANISH = 202, FAR_Y = 465, FOCAL = 1950, PX_PER_LANE = 153;
export const CONTACT = FOCAL / PX_PER_LANE; // z of the strike line
export const EYE_Y = (STRIKE - VANISH) / PX_PER_LANE;
export const FAR_Z = (CONTACT * (STRIKE - VANISH)) / (FAR_Y - VANISH);
export const HALF_WIDTH = 2.54;

type Stop = [number, number, number]; // radius, height, material of the face leading into it
const SOCKET: Stop[] = [
  [0.482, 0.009, 0], [0.487, 0.035, 0], [0.471, 0.055, 1], [0.46, 0.086, 2],
  [0.44, 0.11, 2], [0.388, 0.119, 1], [0.378, 0.129, 0], [0.348, 0.131, 2],
  [0.336, 0.11, 0], [0.33, 0.078, 0], [0.314, 0.076, 2], [0.3, 0.082, 0],
  [0.29, 0.096, 1], [0.276, 0.101, 0], [0.266, 0.12, 3], [0.24, 0.129, 3], [0.206, 0.132, 3], [0, 0.135, 3]];
const NOTE: Stop[] = [
  [0.433, 0.024, 0], [0.487, 0.041, 1], [0.489, 0.117, 5], [0.483, 0.131, 1],
  [0.462, 0.136, 0], [0.456, 0.145, 2], [0.432, 0.177, 2], [0.308, 0.273, 2],
  [0.26, 0.287, 2], [0.249, 0.301, 0], [0.226, 0.326, 4], [0.206, 0.338, 4], [0, 0.34, 4]];

/** The concept's rgb(): hex to linear (squared) colour. */
export function lin(hex: string | number): [number, number, number] {
  const n = typeof hex === "number" ? hex : parseInt(hex.replace("#", ""), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255) ** 2);
  return c as [number, number, number];
}

// Material ids shared by the mesh and the shader.
const M = { IRON: 0, STEEL: 1, GLASS: 2, CAP: 3, LAMPW: 4, GREY: 5, WIRE: 6, GOLD: 7, LAMP: 8, TAIL: 9, FRET: 10 } as const;

interface Mesh { vao: WebGLVertexArrayObject; count: number }

const VS = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; layout(location=2) in float aMat;
layout(location=3) in vec3 iOff; layout(location=4) in vec3 iScl; layout(location=5) in vec3 iCol;
layout(location=6) in vec4 iPar; layout(location=7) in vec3 iK;
uniform vec3 uEye; uniform vec4 uCam; // focal, horizon, centerX, pitch
uniform vec4 uView; // sx, sy, ox, oy (frame units to css px)
uniform vec2 uVp;
out vec3 vP; out vec3 vN; flat out float vMat; flat out vec3 vCol; flat out vec4 vPar; flat out vec3 vK; out vec3 vL;
void main(){
  vec3 p = iOff + aPos * iScl;
  vec3 n = normalize(aNor / iScl);
  float m = iPar.z >= 0.0 ? iPar.z : aMat;
  vP = p; vN = n; vMat = m; vCol = iCol; vPar = iPar; vK = iK; vL = aPos;
  vec3 q = p - uEye; float cp = cos(uCam.w), sp = sin(uCam.w);
  float y = q.y * cp + q.z * sp, z = -q.y * sp + q.z * cp;
  float X = uCam.z * z + q.x * uCam.x, Y = uCam.y * z - y * uCam.x;
  float xv = X * uView.x + uView.z * z, yv = Y * uView.y + uView.w * z;
  float nr = 0.5, fr = 90.0;
  gl_Position = vec4(xv / uVp.x * 2.0 - z, z - yv / uVp.y * 2.0, z * (fr + nr) / (fr - nr) - 2.0 * fr * nr / (fr - nr), z);
}`;

const COMMON = `
precision highp float; precision highp int;
const float PI = 3.141592654;
uniform vec3 uEye; uniform vec4 uCam;
uniform vec3 uLightP[4]; uniform vec3 uLightC[4];
uniform float uStar; uniform float uContact; uniform float uTime;
float sq(float x){ return x*x; }
float sat(float x){ return clamp(x, 0.0, 1.0); }
float sm(float x){ return smoothstep(0.0, 1.0, x); }
uint hash32(uint n){ n ^= n >> 16; n *= 0x7feb352du; n ^= n >> 15; n *= 0x846ca68bu; return n ^ (n >> 16); }
float rand01(int i, int j){ return float(hash32(uint(i) * 123491u + uint(j)) & 65535u) / 65535.0; }
float noise(float x, float y){
  int i = int(floor(x)), j = int(floor(y)); float u = sm(x - float(i)), v = sm(y - float(j));
  return (1.0-v)*((1.0-u)*rand01(i,j) + u*rand01(i+1,j)) + v*((1.0-u)*rand01(i,j+1) + u*rand01(i+1,j+1));
}
vec3 env(vec3 d){
  vec3 c = vec3(.15,.18,.24) * (.48 + .41 * d.y);
  float band = abs(d.y + .15 * d.x - .34);
  c += vec3(1,.94,.87) * (sm((.135 - band) * 22.0) * 1.65);
  c += vec3(.76,.85,1) * (sm((.132 - abs(abs(d.x) - .7)) * 24.0) * 1.88);
  if (d.y < -.2) c *= .13;
  return c;
}
vec3 mapLight(vec3 x){
  vec3 a = max(vec3(0), x - .002);
  return sqrt(clamp(a * (1.63 * a + .43) / (a * (1.57 * a + .75) + .48), 0.0, 1.0));
}
// The tracer's direct lighting: GGX speculars and a soft diffuse from each light (no shadows here).
vec3 lights(vec3 p, vec3 n, vec3 d, vec3 albedo, float rough, float metal, float facing, vec3 spec, float glassK){
  vec3 lit = vec3(0);
  for (int i = 0; i < 4; i++){
    vec3 dir = uLightP[i] - p; float dist = length(dir); dir /= dist;
    float cosine = dot(n, dir); if (cosine < .001) continue;
    vec3 h = normalize(dir - d);
    float a2 = sq(max(.053, rough * rough));
    float distribution = a2 / (PI * sq(1.0 + (a2 - 1.0) * sq(sat(dot(n, h)))));
    float k = sq(rough + 1.0) * .125;
    float ggx = distribution / (4.0 * (cosine * (1.0 - k) + k) * (facing * (1.0 - k) + k));
    vec3 energy = uLightC[i] * (cosine / (.9 + dist * dist)) * glassK;
    lit += energy * (albedo * ((1.0 - metal) * .64) + spec * ggx);
  }
  return lit;
}
vec3 boardEnd(vec3 lit, vec3 p){
  float end = sm((p.z - 28.0) / 10.0);
  lit = mix(lit, uStar > .5 ? vec3(.003,.042,.05) : vec3(.005,.004,.007), end * .91);
  if (uStar > .5) lit += vec3(.192,.918,1.0) * vec3(.192,.918,1.0) * (.15 * exp(-abs(abs(p.x) - 2.55) * 6.0));
  return lit;
}
`;

const FS_MESH = `#version 300 es
${COMMON}
in vec3 vP; in vec3 vN; flat in float vMat; flat in vec3 vCol; flat in vec4 vPar; flat in vec3 vK; in vec3 vL;
out vec4 o;
uniform float uHold; uniform float uRipple;
void main(){
  int m = int(vMat + .5);
  vec3 p = vP, n = normalize(vN);
  vec3 d = normalize(p - uEye);
  if (dot(n, d) > 0.0) n = -n;
  vec3 c = vCol; float held = vPar.x, flash = vPar.y, alpha = vPar.w;
  vec3 albedo; float rough, metal, emit = 0.0, wear = 0.0; int fin = 0; // 1 glass 2 cap 3 wire 4 tail
  if (m == 0) { albedo = vec3(.0657,.0692,.0846); rough = .32; metal = .8; wear = .14; }
  else if (m == 1) { albedo = vec3(.6177,.6965,.7533); rough = .16; metal = .92; wear = .09; }
  else if (m == 2) {
    albedo = c * c * .59 + c * .41; rough = .185; metal = .29; emit = (vK.x < -.5 ? .92 : .88) + flash; wear = .09; fin = 1;
    if (vK.x > .5 && vK.x < 1.5) { albedo = mix(albedo, vec3(1), .3); emit += .35; }       // hammer-on: paler, brighter shell
    else if (vK.x > 1.5) { albedo *= .18; emit = .25 + flash; }                          // tap: a dark shell, lit cap
  }
  else if (m == 3) { albedo = held > .5 ? c : vec3(.0246,.0234,.0369); rough = .44; metal = .23; emit = held > .5 ? 3.0 : .01; wear = .24; fin = 2; }
  else if (m == 4) {
    albedo = vec3(.9605,1,1); rough = .23; metal = .18; emit = 1.32;
    if (vK.y > .5) { albedo = vec3(.45,.9,1); emit = 2.4; }                                // star phrase: an ice-white crown
    if (vK.x > 1.5) { albedo = c; emit = 2.2; }                                           // tap: coloured crown
  }
  else if (m == 5) { albedo = vec3(.7262,.7629,.7744); rough = .31; metal = .56; emit = .47; wear = .1; }
  else if (m == 6) { albedo = vec3(.4683,.3739,.2909); rough = .32; metal = .74; emit = .115; fin = 3; }
  else if (m == 7) { albedo = vec3(.8178,.4126,.1281); rough = .25; metal = .86; wear = .13; }
  else if (m == 8) { albedo = c; rough = .23; metal = .18; emit = flash; }
  else if (m == 9) { albedo = c; rough = .26; metal = .14; emit = .58; fin = 4; }
  else { albedo = c; rough = .31; metal = .77; emit = flash; }
  if (wear > 0.0) {
    float patina = noise(p.x * 77.0 + p.z * 19.0, p.y * 67.0 + p.z * 11.0);
    albedo *= 1.0 + wear * (patina - .62); rough *= 1.0 + wear * (patina - .5);
  }
  if (fin == 2) {
    vec2 r2 = vec2(p.x - vK.y, p.z - vK.z); float r = length(r2);
    albedo *= .83 + .14 * cos(r * 276.0);
    n = normalize(n + vec3(r2.x, 0, r2.y) * .71);
  } else if (fin == 3) albedo *= .75 + .37 * cos(p.z * 83.0);
  vec3 lit;
  if (fin == 4) {
    // A sustain: the bright core ripples while it is held; a heat glow where it meets the fret.
    float z = p.z - uContact;
    float ripple = held * .045 * exp(-.35 * z) * sin(2.0 * PI * z / .29 + uRipple + vK.x);
    float x = clamp(vL.x, -1.0, 1.0);
    float stripe = exp(-sq((x - ripple) * 8.0));
    lit = albedo * (.44 + 1.1 * (1.0 - x * x) + 1.2 * stripe) + vec3(.53 * stripe);
    lit *= held > .5 ? 1.0 : .62;
    lit += held * (albedo + .5) * (3.2 * exp(-sq(z / .56)));
    if (flash < 0.0) lit = albedo * (.3 + .3 * (1.0 - x * x));                            // dropped: dull
  } else {
    float facing = sat(-dot(d, n));
    vec3 spec = mix(vec3(.044), albedo, metal);
    vec3 fres = mix(spec, vec3(1), pow(1.0 - facing, 5.0));
    lit = albedo * (emit + (.155 + .068 * n.y));
    if (emit <= 1.85) {
      lit += lights(p, n, d, albedo, rough, metal, facing, spec, fin == 1 ? .51 : 1.0);
      if (rough < .54) {
        vec3 ref = d + n * (2.0 * facing);
        float strength = fin == 1 ? .26 : 1.0 - .81 * rough;
        lit += min(env(ref), vec3(5)) * fres * strength;
      }
      if (fin == 1) {
        float sheen = exp(-sq((n.x + .09) * 4.9));
        lit = lit * (.49 + .55 * facing) + albedo * (.05 + sheen * .48) + vec3(.058 * sheen);
      }
    }
  }
  lit = boardEnd(min(lit, vec3(14)), p);
  vec3 col = mapLight(lit);
  o = vec4(col * alpha, alpha);
}`;

const VS_DECK = `#version 300 es
layout(location=0) in vec3 aPos;
uniform vec3 uEye; uniform vec4 uCam; uniform vec4 uView; uniform vec2 uVp;
out vec3 vP;
void main(){
  vec3 p = aPos; vP = p;
  vec3 q = p - uEye; float cp = cos(uCam.w), sp = sin(uCam.w);
  float y = q.y * cp + q.z * sp, z = -q.y * sp + q.z * cp;
  float X = uCam.z * z + q.x * uCam.x, Y = uCam.y * z - y * uCam.x;
  float xv = X * uView.x + uView.z * z, yv = Y * uView.y + uView.w * z;
  float nr = 0.5, fr = 90.0;
  gl_Position = vec4(xv / uVp.x * 2.0 - z, z - yv / uVp.y * 2.0, z * (fr + nr) / (fr - nr) - 2.0 * fr * nr / (fr - nr), z);
}`;

const FS_DECK = `#version 300 es
${COMMON}
in vec3 vP; out vec4 o;
uniform float uScroll; uniform float uLaneX[5]; uniform int uLanes;
// Inlaid winged plectrum. Folded feather lines become broader at the crown.
float engraving(float x, float z){
  x = abs(x); float y = fract((z - 9.0) / 8.0) * 2.0 - 1.0;
  float r = sqrt(sq(x / .75) + sq(y / .51));
  float f = ((r < 1.0 && r > .94) || (r < .84 && r > .81)) ? .8 : 0.0;
  float band = y - .17 * x * x;
  if (x < 2.32 && x > .33 && band < .28 && band > -.54 && r > 1.08) {
    float u = fract((band + .54) / .205);
    if (u > .16 && x < 2.4 + .87 * band - .4 * (1.0 - u)) f = u < .29 ? 1.2 : .57;
  }
  if (x < .43 * (1.0 - abs(y) * 1.8) && abs(y) < .45 && x > .16 - .38 * abs(y)) f = .87;
  if (abs(y) > .64 && x < (.32 - abs(abs(y) - .82) * 1.85)) f = 1.0;
  return f;
}
void main(){
  vec3 p = vP; float x = p.x, z = p.z + uScroll;
  bool star = uStar > .5;
  vec3 albedo = star ? vec3(.0108,.0753,.1384) : vec3(.0168,.0128,.0157);
  float grain = noise(36.0 * x + 1.5 * sin(z * 2.0 + x * 5.0), z * 1.3);
  float curl = sin(12.0 * z + 5.0 * noise(x * 2.0, z * 2.0));
  albedo *= .44 + .55 * grain + .08 * curl;
  // four taps over the pixel so the inlay holds still in the distance
  vec2 dx = dFdx(vec2(x, z)) * .35, dy = dFdy(vec2(x, z)) * .35;
  float inlay = .25 * (engraving(x + dx.x + dy.x, z + dx.y + dy.y) + engraving(x - dx.x + dy.x, z - dx.y + dy.y)
    + engraving(x + dx.x - dy.x, z + dx.y - dy.y) + engraving(x - dx.x - dy.x, z - dx.y - dy.y));
  float pearl = noise(x * 6.0 + curl, z * 7.0) * .35 + .75;
  albedo += (star ? vec3(.04,.4637,.5398) : vec3(.1004,.0731,.0631)) * inlay * pearl;
  if (abs(x) > 2.394) albedo += vec3(.1983,.1220,.0841) * .35;
  float rough = .58 - .07 * inlay;
  float patina = noise(p.x * 77.0 + z * 19.0, z * 11.0);
  albedo *= 1.0 + .16 * (patina - .62); rough *= 1.0 + .16 * (patina - .5);
  float lw = max(fwidth(x) * .7, 1.0 / 20.0);
  for (int i = 0; i < 5; i++) {
    if (i >= uLanes) break;
    float d = x - uLaneX[i];
    albedo *= (1.0 - .55 * exp(-sq(d / lw))) * (1.0 - .56 * exp(-d * d * 2.4 - sq((p.z - uContact) * 2.1)));
  }
  vec3 n = vec3(0, 1, 0);
  vec3 d = normalize(p - uEye);
  float facing = sat(-dot(d, n));
  vec3 spec = mix(vec3(.044), albedo, .32);
  vec3 lit = albedo * (.155 + .068) + lights(p, n, d, albedo, rough, .32, facing, spec, 1.0);
  lit = boardEnd(min(lit, vec3(14)), p);
  o = vec4(mapLight(lit), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const make = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("program: " + gl.getProgramInfoLog(p));
  return p;
}

// ---- meshes ----------------------------------------------------------------------------------------------------
type Verts = number[]; // x y z nx ny nz mat
function lathe(curve: Stop[], seg: number): Verts {
  const v: Verts = [];
  const ring = (r: number, h: number, nr: number, nh: number, m: number, a: number) => {
    const c = Math.cos(a), s = Math.sin(a);
    return [r * c, h, r * s, nr * c, nh, nr * s, m];
  };
  for (let i = 1; i < curve.length; i++) {
    const [ra, ha] = curve[i - 1], [rb, hb, m] = curve[i];
    if (!rb) { // a rod to the axis: the side, then a flat top
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
        const p = [ring(ra, ha, 1, 0, m, a0), ring(ra, ha, 1, 0, m, a1), ring(ra, hb, 1, 0, m, a1), ring(ra, hb, 1, 0, m, a0)];
        v.push(...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3]);
        v.push(0, hb, 0, 0, 1, 0, m, ...ring(ra, hb, 0, 1, m, a0), ...ring(ra, hb, 0, 1, m, a1));
      }
      continue;
    }
    let nr = hb - ha, nh = -(rb - ra);
    const l = Math.hypot(nr, nh) || 1; nr /= l; nh /= l;
    if (nr < 0 || (nr === 0 && nh < 0)) { /* inward faces stay as they are; the shader turns normals to the eye */ }
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const p = [ring(ra, ha, nr, nh, m, a0), ring(ra, ha, nr, nh, m, a1), ring(rb, hb, nr, nh, m, a1), ring(rb, hb, nr, nh, m, a0)];
      v.push(...p[0], ...p[1], ...p[2], ...p[0], ...p[2], ...p[3]);
    }
  }
  return v;
}
/** A unit rod with caps along one axis ("z": 0..1, "x": -0.5..0.5), radius 1. */
function rod(axis: "x" | "z", seg: number): Verts {
  const v: Verts = [];
  const P = (r: number, a: number, t: number, nx: number, ny: number, nt: number) => {
    const c = Math.cos(a) * r, s = Math.sin(a) * r, nc = Math.cos(a) * nx, ns = Math.sin(a) * nx;
    return axis === "z" ? [c, s, t, nc, ns, nt, 0] : [t, s, c, nt, ns, nc, 0];
  };
  const t0 = axis === "z" ? 0 : -0.5, t1 = axis === "z" ? 1 : 0.5;
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
    const q = [P(1, a0, t0, 1, 0, 0), P(1, a1, t0, 1, 0, 0), P(1, a1, t1, 1, 0, 0), P(1, a0, t1, 1, 0, 0)];
    v.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]);
    for (const [t, nt] of [[t0, -1], [t1, 1]]) v.push(...P(0, a0, t, 0, 0, nt), ...P(1, a0, t, 0, 0, nt), ...P(1, a1, t, 0, 0, nt));
  }
  return v;
}

const INST = 16; // floats per instance: off3 scl3 col3 par4 k3

export interface Lane { x: number; color: [number, number, number] }

/** What one frame of the board shows. Built by the stage each frame, then drawn in one go. */
export class Batch {
  data = new Float32Array(INST * 64);
  n = 0;
  push(off: number[], scl: number[], col: number[], held: number, flash: number, mat: number, alpha: number, k0 = 0, k1 = 0, k2 = 0) {
    if ((this.n + 1) * INST > this.data.length) { const d = new Float32Array(this.data.length * 2); d.set(this.data); this.data = d; }
    const o = this.n++ * INST, a = this.data;
    a[o] = off[0]; a[o + 1] = off[1]; a[o + 2] = off[2];
    a[o + 3] = scl[0]; a[o + 4] = scl[1]; a[o + 5] = scl[2];
    a[o + 6] = col[0]; a[o + 7] = col[1]; a[o + 8] = col[2];
    a[o + 9] = held; a[o + 10] = flash; a[o + 11] = mat; a[o + 12] = alpha;
    a[o + 13] = k0; a[o + 14] = k1; a[o + 15] = k2;
  }
}

export interface View {
  W: number; H: number; dpr: number;
  focal: number; horizon: number; centerX: number; pitch: number; eyeY: number;
  sx: number; sy: number; ox: number; oy: number;
}

/** Where the camera sits for a viewport: the concept's own framing on wide screens, a steeper one on tall ones. */
export function frameFor(W: number, H: number, dpr: number): View {
  if (W >= H * 1.05) {
    let s = H / 1080;
    if (780 * s > W * 0.64) s = (W * 0.64) / 780;
    return { W, H, dpr, focal: FOCAL, horizon: VANISH, centerX: 960, pitch: 0, eyeY: EYE_Y, sx: s, sy: s, ox: W / 2 - 960 * s, oy: H * 0.889 - STRIKE * s };
  }
  // Tall screens: tilt the camera down until the board fills the width and still runs to near the top.
  const strikeY = H * 0.83, farY = H * 0.24, width = W * 0.98;
  const want = (strikeY - farY) / width;
  const eyeY = EYE_Y * 1.25;
  const shape = (a: number) => {
    const cp = Math.cos(a), sp = Math.sin(a);
    const zc = eyeY * sp + CONTACT * cp, yc = -eyeY * cp + CONTACT * sp;
    const zf = eyeY * sp + FAR_Z * cp, yf = -eyeY * cp + FAR_Z * sp;
    return { ratio: (-yc / zc + yf / zf) / (5.1 / zc), zc, yc };
  };
  let lo = 0, hi = 1.3;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (shape(mid).ratio < want) lo = mid; else hi = mid; }
  const a = (lo + hi) / 2, { zc, yc } = shape(a);
  const focal = (width * zc) / 5.1;
  return { W, H, dpr, focal, horizon: strikeY + (yc * focal) / zc, centerX: W / 2, pitch: a, eyeY, sx: 1, sy: 1, ox: 0, oy: 0 };
}

export class Board3D {
  readonly gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private deck: WebGLProgram;
  private ib: WebGLBuffer;
  private meshes: Record<"socket" | "note" | "rodZ" | "rodX", Mesh>;
  private deckVao: WebGLVertexArrayObject;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private ud: Record<string, WebGLUniformLocation | null> = {};
  view: View = frameFor(1280, 720, 1);
  readonly batch = new Batch();

  static supported(): boolean {
    try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
  }

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    this.prog = compile(gl, VS, FS_MESH);
    this.deck = compile(gl, VS_DECK, FS_DECK);
    for (const n of ["uEye", "uCam", "uView", "uVp", "uLightP", "uLightC", "uStar", "uContact", "uTime", "uHold", "uRipple"]) this.u[n] = gl.getUniformLocation(this.prog, n);
    for (const n of ["uEye", "uCam", "uView", "uVp", "uLightP", "uLightC", "uStar", "uContact", "uTime", "uScroll", "uLaneX", "uLanes"]) this.ud[n] = gl.getUniformLocation(this.deck, n);
    this.ib = gl.createBuffer()!;
    this.meshes = { socket: this.mesh(lathe(SOCKET, 48)), note: this.mesh(lathe(NOTE, 40)), rodZ: this.mesh(rod("z", 18)), rodX: this.mesh(rod("x", 14)) };
    // the deck: one quad under everything
    const vao = this.deckVao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const b = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    const x = HALF_WIDTH, z0 = 3.5, z1 = FAR_Z;
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-x, 0, z0, x, 0, z0, x, 0, z1, -x, 0, z0, x, 0, z1, -x, 0, z1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
  }

  private mesh(v: Verts): Mesh {
    const gl = this.gl, vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const b = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
    const sizes = [3, 3, 3, 4, 3];
    let off = 0;
    sizes.forEach((sz, i) => {
      gl.enableVertexAttribArray(3 + i);
      gl.vertexAttribPointer(3 + i, sz, gl.FLOAT, false, INST * 4, off * 4);
      gl.vertexAttribDivisor(3 + i, 1);
      off += sz;
    });
    gl.bindVertexArray(null);
    return { vao, count: v.length / 7 };
  }

  resize(W: number, H: number, dpr: number) {
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);
    this.view = frameFor(W, H, dpr);
  }

  /** Screen position (css px) of a point on the board. */
  project(x: number, y: number, z: number, rise = 0): [number, number, number] {
    const v = this.view, cp = Math.cos(v.pitch), sp = Math.sin(v.pitch);
    const qy = y - v.eyeY, qz = z;
    const yy = qy * cp + qz * sp, zz = -qy * sp + qz * cp;
    const X = v.centerX + (x * v.focal) / zz, Y = v.horizon - (yy * v.focal) / zz;
    return [X * v.sx + v.ox, Y * v.sy + v.oy + rise * v.sy, v.focal / zz * v.sx];
  }

  private common(p: WebGLProgram, u: Record<string, WebGLUniformLocation | null>, f: FrameUniforms) {
    const gl = this.gl, v = this.view;
    gl.useProgram(p);
    gl.uniform3f(u.uEye, 0, v.eyeY, 0);
    gl.uniform4f(u.uCam, v.focal, v.horizon, v.centerX, v.pitch);
    gl.uniform4f(u.uView, v.sx, v.sy, v.ox, v.oy + f.rise * v.sy);
    gl.uniform2f(u.uVp, v.W, v.H);
    gl.uniform3fv(u.uLightP, f.lightP);
    gl.uniform3fv(u.uLightC, f.lightC);
    gl.uniform1f(u.uStar, f.star ? 1 : 0);
    gl.uniform1f(u.uContact, CONTACT);
    gl.uniform1f(u.uTime, f.time);
  }

  /** Draws the deck, then the batch's instances in their groups. */
  render(f: FrameUniforms, groups: Array<{ mesh: "socket" | "note" | "rodZ" | "rodX"; from: number; to: number }>) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // deck
    this.common(this.deck, this.ud, f);
    gl.uniform1f(this.ud.uScroll, f.scroll);
    gl.uniform1fv(this.ud.uLaneX, f.laneX);
    gl.uniform1i(this.ud.uLanes, f.lanes);
    gl.bindVertexArray(this.deckVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    // everything else
    this.common(this.prog, this.u, f);
    gl.uniform1f(this.u.uHold, 1);
    gl.uniform1f(this.u.uRipple, f.ripple);
    const b = this.batch;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
    gl.bufferData(gl.ARRAY_BUFFER, b.data.subarray(0, b.n * INST), gl.DYNAMIC_DRAW);
    for (const g of groups) {
      if (g.to <= g.from) continue;
      const m = this.meshes[g.mesh];
      gl.bindVertexArray(m.vao);
      // point the instance attributes at this group's first instance
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ib);
      let off = 0;
      [3, 3, 3, 4, 3].forEach((sz, i) => { gl.vertexAttribPointer(3 + i, sz, gl.FLOAT, false, INST * 4, (g.from * INST + off) * 4); off += sz; });
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.count, g.to - g.from);
    }
    gl.bindVertexArray(null);
  }
}

export interface FrameUniforms {
  rise: number; star: boolean; time: number; scroll: number; ripple: number;
  lightP: Float32Array; lightC: Float32Array; laneX: Float32Array; lanes: number;
}

export { M as MAT };
