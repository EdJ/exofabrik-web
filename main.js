/* one clock for every layer: a single requestAnimationFrame, capped near 60 fps so 120 Hz screens don't do double the work,
   and paused while the tab is hidden. Each layer registers a tick that receives the elapsed seconds.
   With reduce motion on, the layers draw one still frame (and again after a resize) and nothing moves. */
{
const ticks = [], RM = matchMedia('(prefers-reduced-motion: reduce)'); let last = 0, running = false, st, played = false, paused = false, windAt = 0, windMs = 0, rampAt = 0, rampMs = 0;
/* the page holds still when paused, or with reduce motion on until a visitor presses play */
const calm = () => paused || (RM.matches && !played);
window.__anim = f => ticks.push(f);
function loop(now) {
  if (calm()) { running = false; return; }
  requestAnimationFrame(loop);
  if (document.visibilityState !== 'visible') { last = 0; return; }
  if (last && now - last < 12) return;
  let dt = last ? Math.min(.05, (now - last) / 1000) : 0; last = now;
  /* winding down after a pause: time slows from full speed to a stop, then the page holds still */
  if (windMs) {
    const k = (now - windAt) / windMs;
    if (k >= 1) { windMs = 0; paused = true; return; } /* the frame already queued sees the pause and ends the loop */
    dt *= (1 - k) * (1 - k);
  } else if (rampMs) {
    /* and the reverse after play: time picks up from a stop to full speed */
    const k = (now - rampAt) / rampMs;
    if (k >= 1) rampMs = 0; else dt *= k * k;
  }
  for (const f of ticks) f(dt);
}
function still() { requestAnimationFrame(() => { for (const f of ticks) f(0); }); }
function start() { if (calm()) { still(); return; } if (!running) { running = true; last = 0; requestAnimationFrame(loop); } }
RM.addEventListener('change', start);
addEventListener('resize', () => { if (calm()) { clearTimeout(st); st = setTimeout(still, 250); } });
window.__still = still;
/* the speed the page is running at, 0 to 1, while winding down or picking up */
const speed = now => windMs ? (1 - Math.min(1, (now - windAt) / windMs)) ** 2 : rampMs ? Math.min(1, (now - rampAt) / rampMs) ** 2 : running ? 1 : 0;
/* play at once, or over ms milliseconds, easing up to full speed from whatever speed the page is at */
window.__play = ms => {
  const now = performance.now(), s = speed(now);
  played = true; paused = false; windMs = 0;
  if (ms > 0 && s < 1) { rampMs = ms; rampAt = now - Math.sqrt(s) * ms; } else rampMs = 0;
  start();
};
/* pause at once, or over ms milliseconds, easing to a stop from whatever speed the page is at */
window.__pause = ms => {
  const now = performance.now(), s = speed(now);
  rampMs = 0;
  if (ms > 0 && running) { windMs = ms; windAt = now - (1 - Math.sqrt(s)) * ms; } else paused = true;
};
window.__calm = calm;
/* start once every layer's script has run and registered its tick */
if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();
/* the 8×8 Bayer thresholds every dither layer shares */
window.__TH = (() => { let m = [[0]]; for (let k = 0; k < 3; k++) { const n = m.length, o = []; for (let y = 0; y < n * 2; y++) { o[y] = []; for (let x = 0; x < n * 2; x++) o[y][x] = m[y % n][x % n] * 4 + [[0, 2], [3, 1]][y / n | 0][x / n | 0]; } m = o; } const t = new Float32Array(64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) t[y * 8 + x] = (m[y][x] + .5) / 64; return t; })();
/* an opaque colour packed for a Uint32 view of ImageData (little-endian RGBA) */
window.__px = hex => { const v = parseInt(hex.slice(1), 16); return (255 << 24 | (v & 255) << 16 | (v >> 8 & 255) << 8 | v >> 16) >>> 0; };
}
/* sky: stars, a faint nebula glow and a dithered planet turning in the bottom-right corner, as on the 6a homepage.
   The ground, the glow and the planet's disk are drawn once per resize into a cached layer. The planet turns very slowly, so its
   dither is recomputed ten times a second; the stars twinkle at 15 fps. The sky is only redrawn when one of those has changed.
   Each star eases from one random brightness to another over a random time, holds for a random while, then picks a new one,
   so the stars flicker independently instead of breathing in waves. */
{
const sky = document.getElementById('sky'), g = sky.getContext('2d'), TH = window.__TH;
const COL = ['#E7E4DB', '#8A877E', '#3A3D4A'].map(window.__px), CELL = 2;
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
let W, H, d, PX, PY, PR, GX, GY, OY, A0, A1, N = 0, IDX, LON, LIT, EX, THC, LA2, LA7, LA11, LA13, pc, pg, img, px32, base, stars, T = 0, acc = 0, sacc = 0;
function setup() {
  d = Math.min(1.5, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  sky.width = Math.round(W * d); sky.height = Math.round(H * d);
  /* low orbit: a sphere much wider than the screen; its horizon rises from the lower left to the right edge */
  PR = Math.max(W, H * 1.3) * 1.3; PX = W * .96; PY = H * .9 + PR; window.__planet = { PX, PY, PR };
  const ca = Math.cos(1.25), sa = Math.sin(1.25);
  const yTop = Math.max(0, Math.floor((PY - PR) / CELL) * CELL);
  GX = Math.ceil(W / CELL); GY = Math.ceil((H - yTop) / CELL); OY = yTop;
  /* per cell, everything that doesn't change as the planet turns is worked out once */
  const cap = GX * GY; IDX = new Int32Array(cap); LON = new Float32Array(cap); LIT = new Float32Array(cap); EX = new Float32Array(cap); THC = new Float32Array(cap);
  LA2 = new Float32Array(cap); LA7 = new Float32Array(cap); LA11 = new Float32Array(cap); LA13 = new Float32Array(cap); N = 0;
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
    const x = (i + .5) * CELL, y = OY + (j + .5) * CELL, nx = (x - PX) / PR, ny = (y - PY) / PR, r2 = nx * nx + ny * ny;
    if (r2 > 1) continue;
    const nz = Math.sqrt(1 - r2), ny2 = ny * ca - nz * sa, nz2 = ny * sa + nz * ca, lat = Math.asin(Math.max(-1, Math.min(1, ny2))) * 4.2;
    IDX[N] = j * GX + i; LON[N] = Math.atan2(nx, nz2); LIT[N] = Math.max(0, -.5 * nx - .58 * ny + .64 * nz);
    EX[N] = .04 * Math.sin(ny * 90 + nx * 7) + .02; THC[N] = TH[(j & 7) * 8 + (i & 7)];
    LA2[N] = lat * 2; LA7[N] = lat * 7; LA11[N] = lat * 11; LA13[N] = lat * 13; N++;
  }
  pc = document.createElement('canvas'); pc.width = GX; pc.height = GY; pg = pc.getContext('2d');
  img = pg.createImageData(GX, GY); px32 = new Uint32Array(img.data.buffer);
  /* the cached layer: ground, the glow round the planet and its unlit disk */
  base = document.createElement('canvas'); base.width = sky.width; base.height = sky.height;
  const b = base.getContext('2d'); b.setTransform(d, 0, 0, d, 0, 0);
  b.fillStyle = '#06070B'; b.fillRect(0, 0, W, H);
  const gr = b.createRadialGradient(PX, PY, PR * .97, PX, PY, PR * 1.22); gr.addColorStop(0, 'rgba(40,48,78,.62)'); gr.addColorStop(1, 'rgba(6,7,11,0)');
  b.fillStyle = gr; b.fillRect(0, 0, W, H);
  b.fillStyle = '#07080D'; b.beginPath(); b.arc(PX, PY, PR, 0, 7); b.fill();
  A0 = Math.PI + Math.acos(Math.min(1, (PX - W * .58) / PR)); A1 = Math.PI + Math.acos(Math.min(1, (PX - W * .84) / PR));
  const r = rng(7); stars = [];
  for (let i = 0; i < Math.round(W * H / 6500); i++) {
    const x = r() * W, y = r() * H; if (Math.hypot(x - PX, y - PY) < PR + 10) continue;
    const m = r() ** 3; r(); r();
    const st = { x, y, z: .8 + m * 1.4, peak: .18 + m * .55, a: 0, b: lvl(), t0: 0, dur: 0, hold: 0 };
    st.a = lvl(); st.dur = .6 + Math.random() * 2.4; st.t0 = T - Math.random() * st.dur; stars.push(st);
  }
  planet(T);
}
function lvl() { return .3 + Math.random() * .7; }
function twinkle(st) {
  let u = (T - st.t0) / st.dur;
  if (u >= 1 && T - st.t0 - st.dur > st.hold) { st.a = st.b; st.b = lvl(); st.t0 = T; st.dur = .4 + Math.random() * 2.6; st.hold = Math.random() * 3; u = 0; }
  u = Math.min(1, u);
  return st.a + (st.b - st.a) * u * u * (3 - 2 * u);
}
function planet(t) {
  const rot = t * .006;
  for (let q = 0; q < N; q++) {
    const lon = (LON[q] - rot) * 6;
    const s = .55 * Math.sin(LA11[q] + .8 * Math.sin(lon * 3 - LA2[q])) + .25 * Math.sin(lon * 5 + LA7[q]) + .12 * Math.sin(lon * 9 - LA13[q]);
    const v = Math.min(1, LIT[q] * (.6 + .36 * s) + EX[q]);
    px32[IDX[q]] = v > THC[q] ? COL[v > .78 ? 0 : v > .45 ? 1 : 2] : 0;
  }
  pg.putImageData(img, 0, 0);
}
function draw() {
  g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(base, 0, 0);
  g.setTransform(d, 0, 0, d, 0, 0);
  g.fillStyle = '#E7E4DB';
  for (const st of stars) { g.globalAlpha = st.peak * twinkle(st); g.fillRect(st.x, st.y, st.z, st.z); }
  g.globalAlpha = 1;
  g.imageSmoothingEnabled = false; g.drawImage(pc, 0, OY, GX * CELL, GY * CELL);
  g.strokeStyle = '#D4421A'; g.lineWidth = 1.6; g.beginPath(); g.arc(PX, PY, PR + 7, A0, A1); g.stroke();
}
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { setup(); draw(); }, 120); });
setup(); draw();
window.__anim(dt => {
  T += dt; acc += dt; sacc += dt;
  let dirty = dt === 0;
  if (acc >= .1) { acc = 0; planet(T); dirty = true; }
  if (sacc >= 1 / 15) { sacc = 0; dirty = true; }
  if (dirty) draw();
});
}
/* the wordmark: EXO as matter, FABRIK solid.
   Agents fill EXO's letters and shift in place, each orbiting its own spot at its own speed (about 1 in 8 the other way)
   while a slow wave breathes out from each letter's centre; some stream in from a ring around the word.
   Each frame they are binned on the 3 px grid, dithered in three tones and written straight into a pixel buffer
   at device resolution, which goes onto the canvas in one call. */
{
let W = 1600, H = 620, stacked = false;
const CAP = 150, CELL = 3, MQ = matchMedia('(max-width:600px)'), TH = window.__TH;
const TONE = ['#3A3D4A', '#8A877E', '#E7E4DB'].map(window.__px), SIGPX = window.__px('#D4421A');
const cv = document.getElementById('cv'), c = cv.getContext('2d');
const rngOf = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const seed = 412, INFLOW = .3;
let T = 0, k = 1, L, exo, buf, bctx, bimg, b32, BW, BH, CS, RS;

function font(ctx) { ctx.font = `900 ${CAP}px 'Archivo Expanded', sans-serif`; if ('fontStretch' in ctx) ctx.fontStretch = 'expanded'; if ('letterSpacing' in ctx) ctx.letterSpacing = (CAP * .02) + 'px'; }

function layoutMark() {
  const m = document.createElement('canvas').getContext('2d'); font(m);
  const e = m.measureText('EXO'), f = m.measureText('FABRIK'), asc = e.actualBoundingBoxAscent, gap = CAP * .02;
  stacked = MQ.matches;
  if (stacked) {
    /* two lines: room on the left and top for EXO's halo, which hangs outside the text column */
    const padL = CAP * .5, padT = CAP * .55, base = padT + asc, fbase = base + asc * 1.3;
    W = Math.ceil(padL + f.width + CAP * .2); H = Math.ceil(fbase + CAP * .3);
    return { ex: padL, ew: e.width, fx: padL, base, fbase, asc, top: base - asc, padL, tw: f.width - CAP * .02 };
  }
  W = 1600; H = 620;
  const x0 = (W - (e.width + gap + f.width)) / 2, base = (H + asc) / 2;
  return { ex: x0, ew: e.width, fx: x0 + e.width + gap, base, fbase: base, asc, top: base - asc };
}

function buildExo() {
  const r = rngOf(seed + 99);
  const px0 = Math.floor(L.ex - CAP * .6), py0 = Math.floor(L.top - CAP * .55), pw = Math.ceil(L.ew + CAP * 1.0), ph = Math.ceil(L.asc + CAP * 1.1);
  const m = document.createElement('canvas'); m.width = pw; m.height = ph;
  const mc = m.getContext('2d', { willReadFrequently: true }); font(mc); mc.fillStyle = '#fff'; mc.fillText('EXO', L.ex - px0, L.base - py0);
  const a = mc.getImageData(0, 0, pw, ph).data, inside = [];
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (a[(y * pw + x) * 4 + 3] > 140) inside.push(x + px0, y + py0);
  const area = inside.length / 2, N = Math.round(area / (CELL * CELL) * 1.7), lw = L.ew / 3, cy = L.top + L.asc / 2, wave = CAP * .28;
  const centres = [0, 1, 2].map(k => [L.ex + lw * (k + .5), cy]), pts = [];
  const ecx = L.ex + L.ew / 2, RX = L.ew * .62, RY = L.asc * .95, gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += r(); return (u - 2) / .58; };
  for (let i = 0, NT = Math.round(N / (1 - INFLOW)); i < NT; i++) {
    const q = Math.floor(r() * area) * 2, hx = inside[q] + r(), hy = inside[q + 1] + r(), k = Math.min(2, Math.max(0, Math.floor((hx - L.ex) / lw)));
    const esc = r() < .05, sp = (.35 + r() * 1.1) * (r() < .12 ? -1 : 1);
    /* the direction and phase of the breathing wave depend only on the home spot, so they are fixed here */
    const cc = centres[k], dx = hx - cc[0], dy = hy - cc[1], dd = Math.hypot(dx, dy) || 1;
    const pt = { hx, hy, ux: dx / dd, uy: dy / dd, bp: -dd / wave + k * 2.1, ph: r() * 6.283, sp: sp * (esc ? .35 : 1), rad: esc ? CAP * (.06 + r() * .22) : CELL * (.4 + r() * 2.6), wt: esc ? .55 : 1, hot: r() < 1 / 40, stream: false };
    if (r() < INFLOW) {
      const ea = r() * 6.283, ca = ea + .9;
      Object.assign(pt, { stream: true, s: r(), v: .06 + r() * .08, lane: gauss(), f: .15 + r() * .35,
        ex: ecx + Math.cos(ea) * RX * 1.25, ey: cy + Math.sin(ea) * RY * 1.25, qx: ecx + Math.cos(ca) * RX * .95, qy: cy + Math.sin(ca) * RY * .95 });
    }
    pts.push(pt);
  }
  /* packed into flat typed arrays for the per-frame loop: the points that orbit in place, then the ones streaming in */
  const still = pts.filter(p => !p.stream), str = pts.filter(p => p.stream), n = still.length, ns2 = str.length;
  const F = (a, f) => Float32Array.from(a, f);
  const GW = Math.ceil(pw / CELL), GH = Math.ceil(ph / CELL);
  return { n, m: ns2, GW, GH, x: px0, y: py0, G: new Float32Array(GW * GH), sig: new Int32Array(pts.length * 2),
    hx: F(still, p => p.hx), hy: F(still, p => p.hy), ux: F(still, p => p.ux), uy: F(still, p => p.uy), bc: F(still, p => Math.cos(p.bp)), bs: F(still, p => Math.sin(p.bp)),
    ph: F(still, p => p.ph), sp: F(still, p => p.sp), rad: F(still, p => p.rad), wt: F(still, p => p.wt), hot: Uint8Array.from(still, p => p.hot),
    shx: F(str, p => p.hx), shy: F(str, p => p.hy), sux: F(str, p => p.ux), suy: F(str, p => p.uy), sbc: F(str, p => Math.cos(p.bp)), sbs: F(str, p => Math.sin(p.bp)),
    s: Float64Array.from(str, p => p.s), v: F(str, p => p.v), lane: F(str, p => p.lane), f: F(str, p => p.f), sph: F(str, p => p.ph), shot: Uint8Array.from(str, p => p.hot),
    ex: F(str, p => p.ex), ey: F(str, p => p.ey), qx: F(str, p => p.qx), qy: F(str, p => p.qy) };
}
function stepExo(dt) { const e = exo; for (let q = 0; q < e.m; q++) { const s = e.s[q] - e.v[q] * dt; e.s[q] = s - Math.floor(s); } }
/* a sine table: the orbits are a few pixels wide, so 4096 steps a turn is far finer than the 3 px grid */
const LN = 4096, LM = LN - 1, LK = LN / 6.283185307179586, SIN = Float32Array.from({ length: LN }, (_, i) => Math.sin(i / LK));

/* the pixel buffer behind EXO, on the design's own grid: one buffer pixel per canvas unit, each cell 2 px with a 1 px gap.
   It is scaled onto the canvas with smoothing, which gives the same soft-edged squares as drawing each cell as a rectangle. */
function geom() {
  const e = exo; BW = e.GW * CELL; BH = e.GH * CELL;
  buf = document.createElement('canvas'); buf.width = BW; buf.height = BH; bctx = buf.getContext('2d');
  bimg = bctx.createImageData(BW, BH); b32 = new Uint32Array(bimg.data.buffer);
  CS = new Float32Array(e.GW); RS = new Float32Array(e.GH);
}
function cell(i, j, col) { const o = j * CELL * BW + i * CELL; b32[o] = b32[o + 1] = b32[o + BW] = b32[o + BW + 1] = col; }

function ditherExo(t) {
  const e = exo, G = e.G, GW = e.GW, GH = e.GH, sig = e.sig, ox = e.x, oy = e.y, ic = 1 / CELL;
  /* the breathing wave is sin(t·0.85 + phase); with the phase's sine and cosine stored, that is two multiplies a point */
  const st = CAP * .014 * Math.sin(t * .85), ct = CAP * .014 * Math.cos(t * .85);
  G.fill(0); let ns = 0;
  const { hx, hy, ux, uy, bc, bs, ph, sp, rad, wt, hot } = e;
  for (let q = 0; q < e.n; q++) {
    const br = st * bc[q] + ct * bs[q], a = ((ph[q] + t * sp[q]) * LK) | 0, r = rad[q];
    const x = hx[q] + SIN[(a + 1024) & LM] * r + ux[q] * br, y = hy[q] + SIN[a & LM] * r * .85 + uy[q] * br;
    const i = Math.floor((x - ox) * ic), j = Math.floor((y - oy) * ic);
    if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
    G[j * GW + i] += wt[q];
    if (hot[q]) { sig[ns++] = i; sig[ns++] = j; }
  }
  for (let q = 0; q < e.m; q++) {
    const br = st * e.sbc[q] + ct * e.sbs[q], v = e.s[q], u = 1 - v;
    const off = e.lane[q] * CAP * .05 * v + 2.5 * SIN[(((t * e.f[q] * 2 + e.sph[q]) * LK) | 0) & LM] * v;
    const x = v * v * e.ex[q] + 2 * v * u * e.qx[q] + u * u * (e.shx[q] + e.sux[q] * br) + off * .6;
    const y = v * v * e.ey[q] + 2 * v * u * e.qy[q] + u * u * (e.shy[q] + e.suy[q] * br) + off;
    const i = Math.floor((x - ox) * ic), j = Math.floor((y - oy) * ic);
    if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
    G[j * GW + i] += .3 + .7 * u * u;
    if (e.shot[q]) { sig[ns++] = i; sig[ns++] = j; }
  }
  /* the shimmer is a product of a column wave and a row wave, so each is worked out once per column and once per row */
  for (let i = 0; i < GW; i++) CS[i] = .08 * Math.sin(i * .37 + t * 1.3);
  for (let j = 0; j < GH; j++) RS[j] = Math.sin(j * .29 - t * .9);
  b32.fill(0);
  for (let j = 0; j < GH; j++) {
    const row = j * GW, rs = RS[j], tr = (j & 7) * 8;
    for (let i = 0; i < GW; i++) {
      const g0 = G[row + i]; if (g0 <= 0) continue;
      const l = Math.min(1, g0 / 1.7 * .78 + CS[i] * rs); if (l <= 0) continue;
      const n = l * 3, fl = Math.floor(n), tone = fl + (n - fl > TH[tr + (i & 7)] ? 1 : 0);
      if (tone > 0) cell(i, j, TONE[Math.min(3, tone) - 1]);
    }
  }
  for (let q = 0; q < ns; q += 2) cell(sig[q], sig[q + 1], SIGPX);
  bctx.putImageData(bimg, 0, 0);
}
function frame() {
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height);
  c.setTransform(k, 0, 0, k, 0, 0); c.drawImage(buf, exo.x, exo.y); c.fillText('FABRIK', L.fx, L.fbase);
}

function place() {
  /* on a phone the canvas is scaled so FABRIK spans the column, and shifted left so the letters, not the halo, sit on the gutter */
  if (!L || !stacked) { cv.style.width = cv.style.marginLeft = ''; cv.style.aspectRatio = W + '/' + H; return; }
  const s = cv.parentElement.clientWidth / L.tw;
  cv.style.width = (W * s) + 'px'; cv.style.marginLeft = (-L.padL * s) + 'px'; cv.style.aspectRatio = W + '/' + H;
}
function fit() {
  place();
  const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth || W, cw = Math.round(w * d), ch = Math.round(w * d * H / W);
  if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  k = cv.width / W; font(c); c.fillStyle = '#E7E4DB';
  if (exo) frame();
}
function build() { L = layoutMark(); exo = null; place(); fit(); cv.parentElement.style.setProperty('--top', L.top / H); exo = buildExo(); stepExo(4); T = 4; geom(); ditherExo(T); frame(); }

/* a random home spot inside EXO's letters, in viewport pixels: where the play button's agents fly to */
window.__exoHome = () => {
  if (!exo || !exo.n) return null;
  const q = Math.random() * exo.n | 0, rc = cv.getBoundingClientRect(), s = rc.width / W;
  return { x: rc.left + exo.hx[q] * s, y: rc.top + exo.hy[q] * s };
};
const ro = new ResizeObserver(() => { if (L) fit(); }); ro.observe(cv.parentElement);
MQ.addEventListener('change', build);
(document.fonts ? document.fonts.load(`900 ${CAP}px 'Archivo Expanded'`, 'EXOFABRIK') : Promise.resolve()).then(build, build);
window.__anim(dt => { if (!exo) return; T += dt; stepExo(dt); ditherExo(T); frame(); });
}
document.body.dataset.v = 'e3';
/* the EXOFABRIK mark (direction 2): three star-chart nodes, each a swarm with pointed rays, solid links and bone cores */
{
const TH = window.__TH, BONE = '#E7E4DB', SIG = '#D4421A', SIGT = ['#3D140A', '#8C2C12', '#D4421A'].map(window.__px), BONEPX = window.__px(BONE);
const rngOf = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function fit(cv, S) { const d = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(S * d); cv.height = Math.round(S * d); cv.style.width = S + 'px'; cv.style.height = S + 'px'; const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); return c; }

/* an in-place swarm: homes sampled from a field, each point orbiting its own spot */
function makeSwarm(S, cell, field, density, seed, o) {
  /* the field is evaluated once per dither cell; the area and the random sampling below both read that grid */
  const r = rngOf(seed), homes = [], n = Math.ceil(S / cell), FG = new Float32Array(n * n);
  let area = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) area += FG[j * n + i] = Math.max(0, Math.min(1, field((i + .5) * cell, (j + .5) * cell)));
  const N = Math.round(area * density);
  let tries = 0;
  while (homes.length < N && tries++ < N * 40) {
    const x = r() * S, y = r() * S, f = FG[Math.min(n - 1, x / cell | 0) + n * Math.min(n - 1, y / cell | 0)];
    if (r() < f) { const esc = r() < o.esc; homes.push({ x, y, ph: r() * 6.283, sp: (.35 + r() * 1.1) * (r() < .12 ? -1 : 1) * (esc ? .35 : 1), rad: esc ? S * (.04 + r() * .1) : cell * (.4 + r() * 2.2) * o.rad, wt: esc ? .55 : 1, hot: r() < 1 / 40 }); }
  }
  const buf = document.createElement('canvas'); buf.width = buf.height = S;
  const bx = buf.getContext('2d'), img = bx.createImageData(S, S);
  return { S, cell, homes, n, G: new Float32Array(n * n), norm: 1 / density, sig: [], buf, bx, img, b32: new Uint32Array(img.data.buffer) };
}
/* bin the swarm on its grid, dither it in three tones into a pixel buffer, and draw that buffer once, unsmoothed */
function drawSwarm(c, sw, t, tones, hot, gain) {
  const { cell, n, G, sig, S, b32 } = sw, s = cell > 2 ? cell - 1 : cell, k = sw.norm * gain;
  const put = (i, j, col) => { for (let y = j * cell, ye = Math.min(S, y + s); y < ye; y++) for (let x = i * cell, xe = Math.min(S, x + s), o = y * S; x < xe; x++) b32[o + x] = col; };
  G.fill(0); sig.length = 0; b32.fill(0);
  for (const h of sw.homes) {
    const a = h.ph + t * h.sp, i = Math.floor((h.x + Math.cos(a) * h.rad) / cell), j = Math.floor((h.y + Math.sin(a) * h.rad * .85) / cell);
    if (i < 0 || j < 0 || i >= n || j >= n) continue;
    G[j * n + i] += h.wt; if (h.hot) sig.push(i, j);
  }
  for (let j = 0; j < n; j++) {
    const tr = (j & 7) * 8;
    for (let i = 0; i < n; i++) {
      const g0 = G[j * n + i]; if (!(g0 > 0)) continue;
      const q = Math.min(1, g0 * k) * 3, fl = Math.floor(q), tn = fl + (q - fl > TH[tr + (i & 7)] ? 1 : 0);
      if (tn > 0) put(i, j, tones[Math.min(3, tn) - 1]);
    }
  }
  for (let q = 0; q < sig.length; q += 2) put(sig[q], sig[q + 1], hot);
  sw.bx.putImageData(sw.img, 0, 0);
  c.imageSmoothingEnabled = false; c.drawImage(sw.buf, 0, 0, S, S);
}

/* 2 · clustered nodes: the three-node star chart, each node a tight signal swarm with a bone core,
   square end-dots on its rays, and solid links */
const geoCache = {};
const D2 = {
  geo(S) {
    if (geoCache[S]) return geoCache[S];
    const sc = S * 1.04 / 860, X = v => S / 2 + (v - 212) * sc, Y = v => S / 2 + (v + 21) * sc;
    const rays = [[180, -90, 90, -45, 135], [0, -90, 90, -135, 45], [0, -90, 90, 135, -45]];
    const nodes = [[0, 0, 1], [424, -212, .86], [424, 212, .72]].map(([x, y, k], i) => ({ x: X(x), y: Y(y), k, r: 52 * k * sc, a: rays[i].map(d => d * Math.PI / 180) }));
    const links = [[[60, 0], [128.7, 0], [340.7, -212], [370, -212]], [[60, 0], [128.7, 0], [340.7, 212], [376, 212]]].map(L => L.map(([x, y]) => [X(x), Y(y)]));
    return geoCache[S] = { sc, nodes, links };
  },
  field(S) {
    const { nodes, sc } = this.geo(S);
    const R = nodes.map(n => ({ n, L: 150 * n.k * sc, rays: n.a.map(a => [Math.cos(a), Math.sin(a)]) }));
    return (x, y) => {
      let v = 0;
      for (const { n, L, rays } of R) {
        const dx = x - n.x, dy = y - n.y;
        if (dx * dx + dy * dy > (L + n.r) * (L + n.r)) continue;
        const d = Math.hypot(dx, dy) / n.r;
        if (d < 1.1) v = Math.max(v, Math.min(1, (1.1 - d) / .4));
        /* a thinning stream of the swarm runs out along each ray to its end-dot */
        for (const [ca, sa] of rays) {
          const t = dx * ca + dy * sa, q = Math.abs(-dx * sa + dy * ca);
          if (t < 0 || t > L) continue;
          const u = t / L, w = n.r * .78 * Math.pow(1 - u, 2.1) + .7;
          if (q < w) v = Math.max(v, Math.pow(1 - q / w, .45) * (1 - .12 * u));
        }
      }
      return v;
    };
  },
  solid(c, S) {
    const { sc, nodes, links } = this.geo(S);
    c.strokeStyle = SIG; c.lineWidth = Math.max(1, S / 130); c.lineJoin = 'round';
    for (const L of links) { c.beginPath(); L.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); }
    for (const n of nodes) {
      const q = Math.max(1, 22 * n.k * sc);
      c.fillStyle = SIG; for (const a of n.a) { const d = 150 * n.k * sc; c.fillRect(Math.round(n.x + Math.cos(a) * d - q / 2), Math.round(n.y + Math.sin(a) * d - q / 2), q, q); }
      c.fillStyle = BONE; c.beginPath(); c.arc(n.x, n.y, Math.max(.8, 22 * n.k * sc), 0, 7); c.fill();
    }
  },
  live(S, cell, seed) { const sw = makeSwarm(S, cell, this.field(S), 2.2, seed, { rad: .5, esc: .01 }); return (c, t) => { drawSwarm(c, sw, t, SIGT, BONEPX, .9); this.solid(c, S); }; }
};

window.__D2 = D2;
const marks = [];
document.querySelectorAll('canvas.m2').forEach((cv, k) => {
  const S = +cv.dataset.s, cell = +cv.dataset.cell || 1, c = fit(cv, S);
  marks.push({ c, S, f: D2.live(S, cell, 41 + k) });
});
let mT = 4;
window.__anim(dt => { mT += dt; for (const m of marks) { m.c.clearRect(0, 0, m.S, m.S); m.f(m.c, mT); } });
}
/* launch: as in the brand pack's 6b Ascent, hairline routes arc up from points spread along the planet's horizon to the mark's
   three nodes, and the fleet rises along them in loose clouds. The node positions are read from the page only on load and resize. */
{
const cv = document.getElementById('launch'), c = cv.getContext('2d');
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const r = rng(808), gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += r(); return (u - 2) / .58; };
const A = []; for (let k = 0; k < 3; k++) for (let i = 0; i < 420; i++) A.push({ k, u: r(), v: .035 + r() * .045, lane: gauss(), ph: r() * 7, hot: r() < 1 / 30, sx: r() });
const FILLS = ['#B8B4AA', '#E7E4DB', '#D4421A'];
let W, H, d, T = 6, N = null, routes = [], px = 0, py = 0, OX = 0, OY = 0, CW = 0, CH = 0;
/* 3 colours × 8 brightness steps; each batch is one path and one fill */
const BK = Array.from({ length: 24 }, () => []);
function horizon(x) { const P = window.__planet; return P.PY - Math.sqrt(Math.max(0, P.PR * P.PR - (x - P.PX) ** 2)); }
function size() {
  d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  const mk = document.querySelector('.mk-e');
  if (!mk || !window.__D2 || !window.__planet) { N = null; return; }
  const rc = mk.getBoundingClientRect(), S = +mk.dataset.s, sc = rc.width / S;
  N = window.__D2.geo(S).nodes.map(n => [rc.left + n.x * sc, rc.top + n.y * sc]);
  /* each route's start, control point and target are fixed until the next resize */
  const rr = rng(46); routes = [];
  for (let k = 0; k < 9; k++) {
    rr(); const sx = W * (.58 + rr() * .4), bend = -40 - rr() * 120, lift = .25 + rr() * .3, tg = N[k % 3], sy = horizon(sx) + 1;
    routes.push({ sx, sy, qx: (sx + tg[0]) / 2 + bend, qy: tg[1] + (sy - tg[1]) * lift, tx: tg[0], ty: tg[1] });
  }
  /* the canvas only covers the routes plus the widest the clouds billow either side of them, not the whole screen */
  const M = 130, xs = routes.flatMap(r => [r.sx, r.qx, r.tx]), ys = routes.flatMap(r => [r.sy, r.qy, r.ty]);
  OX = Math.max(0, Math.floor(Math.min(...xs) - M)); OY = Math.max(0, Math.floor(Math.min(...ys) - M));
  CW = Math.max(1, Math.min(W, Math.ceil(Math.max(...xs) + M)) - OX); CH = Math.max(1, Math.min(H, Math.ceil(Math.max(...ys) + M)) - OY);
  Object.assign(cv.style, { left: OX + 'px', top: OY + 'px', width: CW + 'px', height: CH + 'px', right: 'auto', bottom: 'auto' });
  cv.width = Math.round(CW * d); cv.height = Math.round(CH * d);
}
function at(rt, u) { const w = 1 - u; px = w * w * rt.sx + 2 * w * u * rt.qx + u * u * rt.tx; py = w * w * rt.sy + 2 * w * u * rt.qy + u * u * rt.ty; }
function frame() {
  c.setTransform(d, 0, 0, d, -OX * d, -OY * d); c.clearRect(OX, OY, CW, CH);
  if (!N) return;
  c.strokeStyle = 'rgba(184,180,170,.07)'; c.lineWidth = 1;
  for (const rt of routes) { c.beginPath(); c.moveTo(rt.sx, rt.sy); c.quadraticCurveTo(rt.qx, rt.qy, rt.tx, rt.ty); c.stroke(); }
  for (const b of BK) b.length = 0;
  for (const a of A) {
    const rt = routes[(a.k * 3 + Math.floor(a.sx * 3)) % 9], u = (a.u + T * a.v * .6) % 1;
    const al = Math.min(1, u / .06) * Math.min(1, (1 - u) / .1); if (al <= .02) continue;
    at(rt, Math.min(1, u + .01)); const x2 = px, y2 = py; at(rt, u);
    const tl = Math.hypot(x2 - px, y2 - py) || 1, tx = (x2 - px) / tl, ty = (y2 - py) / tl;
    /* fluffy: wide billow mid-flight, softer at the surface, pinched to a point at the node */
    const sp = 2 + 26 * Math.pow(Math.sin(Math.PI * u), .7) * (1 - .45 * u) + 7 * (1 - u) * (1 - u);
    const off = (a.lane + .35 * Math.sin(T * .45 + a.ph)) * sp, drift = Math.sin(T * .7 + a.ph * 1.7) * sp * .35;
    const x = px - ty * off + tx * drift, y = py + tx * off + ty * drift, sz = 1.1 + u * .9;
    const f = a.hot ? 2 : u > .6 ? 1 : 0, ga = al * (.3 + .5 * u) * (1 - .35 * Math.min(1, Math.abs(a.lane) / 2));
    BK[f * 8 + Math.min(7, ga * 10 | 0)].push(x - sz / 2, y - sz / 2, sz);
  }
  for (let q = 0; q < 24; q++) {
    const B = BK[q]; if (!B.length) continue;
    c.fillStyle = FILLS[q >> 3]; c.globalAlpha = ((q & 7) + .5) / 10; c.beginPath();
    for (let i = 0; i < B.length; i += 3) c.rect(B[i], B[i + 1], B[i + 2], B[i + 2]);
    c.fill();
  }
  c.globalAlpha = 1;
}
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { size(); frame(); }, 120); });
size();
window.__anim(dt => { T += dt; if (!N) size(); frame(); });
}
/* motion controls. Two buttons share one icon made of agents: a play sign in a ring.
   - #play sits just above the wordmark and is shown only with reduce motion on, while the page holds still.
   - #motion sits top right while the page moves: a plain pause sign. Pausing stops everything at once, and agents fly up
     out of EXO and gather into the play icon there. Playing sends them back into EXO, as #play does.
   Flights cross the page, so they are drawn on a temporary full-screen layer. */
{
const RM = matchMedia('(prefers-reduced-motion: reduce)'), d = Math.min(3, devicePixelRatio || 1);
const TONES = ['#E7E4DB', '#8A877E', '#D4421A'], IN_MS = 5600, OUT_MS = 2800;
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* the play icon's agents, centred on 0,0: a ring one or two cells deep at radius 23 and a triangle pointing right.
   Each also carries its own departure time, flight time, curve and flicker for the flights */
function iconPoints(seed) {
  const r = rng(seed), P = [];
  for (let i = 0; i < 360; i++) { const a = r() * 6.283, rad = 23 + (r() + r() - 1) * 1.1; P.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad, tone: r() < .78 ? 0 : 1 }); }
  for (let i = 0; i < 280; i++) {
    let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    P.push({ x: -7 + v * 20, y: -12 + u * 24 + v * 12, tone: r() < .85 ? 0 : 1 });
  }
  for (const p of P) { if (r() < 1 / 30) p.tone = 2; p.dl = r() * .55; p.dur = .3 + r() * .15; p.bend = (r() - .5) * .7; p.ph = r() * 6.283; p.fr = 2 + r() * 6; p.lo = .3 + r() * .4; }
  return P;
}
const snap = v => Math.round(v / 2) * 2;
function drawIcon(c, P, cx, cy) { for (let t = 0; t < 3; t++) { c.fillStyle = TONES[t]; for (const p of P) if (p.tone === t) c.fillRect(snap(cx + p.x), snap(cy + p.y), 1.5, 1.5); } }

/* a button's own canvas: 240 px square centred on it, so a drawn icon is never clipped */
function face(btn) {
  const cv = btn.querySelector('canvas'), c = cv.getContext('2d'), S = 240;
  const N = Math.round(S * d), clear = () => { if (cv.width !== N) { cv.width = cv.height = N; } c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, S, S); };
  return { icon(P) { clear(); drawIcon(c, P, S / 2, S / 2); }, none() { clear(); } };
}
function centre(btn) { const b = btn.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }

/* one flight on a full-screen layer. dir 'in': from the icon into EXO, fading as each agent settles.
   dir 'out': from EXO to the icon, appearing as each leaves EXO and staying once it lands. Returns a cancel function. */
function fly(P, at, dir, ms, done, morph) {
  const ov = document.createElement('canvas'), o = ov.getContext('2d'), VW = innerWidth, VH = innerHeight;
  Object.assign(ov.style, { position: 'fixed', left: 0, top: 0, width: VW + 'px', height: VH + 'px', pointerEvents: 'none', zIndex: 4 });
  ov.setAttribute('aria-hidden', 'true'); ov.width = Math.round(VW * d); ov.height = Math.round(VH * d); document.body.appendChild(ov);
  const R = P.map(p => {
    const home = { x: at.x + p.x, y: at.y + p.y }, ex = window.__exoHome() || { x: at.x, y: at.y + 160 };
    const a = dir === 'in' ? home : ex, b = dir === 'in' ? ex : home, dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    /* each path bows to one side and lifts a little first, so the agents peel away rather than drop straight */
    return { p, ax: a.x, ay: a.y, bx: b.x, by: b.y, qx: (a.x + b.x) / 2 - dy / len * p.bend * len, qy: (a.y + b.y) / 2 + dx / len * p.bend * len - len * .18 };
  });
  let t0 = 0, raf = 0, live = true;
  /* the agents that stay: each slides from its place in one shape to its place in the other, on its own slight delay,
     finishing within the first 2.8 s whichever way the flight goes */
  const M = morph || [], mk = ms / OUT_MS;
  const frame = k => {
    o.setTransform(d, 0, 0, d, 0, 0); o.clearRect(0, 0, VW, VH);
    for (let t = 0; t < 3; t++) {
      o.fillStyle = TONES[t]; o.globalAlpha = 1;
      for (const m of M) {
        if (m.p.tone !== t) continue;
        /* agents crossing the page to the corner take the whole flight and travel dimmer than those headed into EXO,
           brightening only as they land */
        const u = Math.max(0, Math.min(1, ((m.far ? k : Math.min(1, k * mk)) - m.p.mdl) / m.p.mdur)), e = u * u * (3 - 2 * u), w = 1 - e;
        o.globalAlpha = !m.far || u <= 0 || u >= 1 ? 1 : (.22 + .18 * (.5 + .5 * Math.sin(u * m.p.fr * 6.283 + m.p.ph))) + Math.max(0, 1 - u / .1) * .6 + Math.max(0, (u - .85) / .15) * .6;
        /* each bows a little to one side as it moves, so the shape seems to flow rather than tween */
        /* the pause end of the slide follows its agent's resting orbit, so the bars are already shimmering as they form
           and still shimmering as they break up */
        const ob = m.wf || m.wt ? orbit(m.p) : null;
        const fx = m.fx + (m.wf ? ob.x : 0), fy = m.fy + (m.wf ? ob.y : 0), tx = m.tx + (m.wt ? ob.x : 0), ty = m.ty + (m.wt ? ob.y : 0);
        const dx = tx - fx, dy = ty - fy, len = Math.hypot(dx, dy) || 1, off = m.p.bend * Math.max(16, len * .4);
        const qx = (fx + tx) / 2 - dy / len * off, qy = (fy + ty) / 2 + dx / len * off;
        o.fillRect(snap(w * w * fx + 2 * w * e * qx + e * e * tx), snap(w * w * fy + 2 * w * e * qy + e * e * ty), 1.5, 1.5);
      }
      for (const f of R) {
        const p = f.p; if (p.tone !== t) continue;
        let x, y, al = 1;
        const u = Math.max(0, Math.min(1, (k - p.dl) / p.dur));
        if (k < p.dl) { if (dir === 'out') continue; x = f.ax; y = f.ay; }
        else if (u >= 1) { if (dir === 'in') continue; x = f.bx; y = f.by; }
        else {
          const e = u * u * (3 - 2 * u), w = 1 - e;
          x = w * w * f.ax + 2 * w * e * f.qx + e * e * f.bx; y = w * w * f.ay + 2 * w * e * f.qy + e * e * f.by;
          /* in flight each agent's brightness wanders at its own rate */
          al = (p.lo + (1 - p.lo) * (.5 + .5 * Math.sin(u * p.fr * 6.283 + p.ph))) * (dir === 'in' ? Math.min(1, (1 - u) / .3) : Math.min(1, u / .3) * .6 + (u > .85 ? .4 * (u - .85) / .15 : 0));
        }
        o.globalAlpha = al; o.fillRect(snap(x), snap(y), 1.5, 1.5);
      }
    }
    o.globalAlpha = 1;
  };
  const go = now => { if (!live) return; t0 = t0 || now; const k = Math.min(1, (now - t0) / ms); window.__pk = k; frame(k); if (k < 1) raf = requestAnimationFrame(go); else { ov.remove(); live = false; done && done(); } };
  raf = requestAnimationFrame(go);
  return () => { if (!live) return; live = false; cancelAnimationFrame(raf); ov.remove(); };
}

const play = document.getElementById('play'), motion = document.getElementById('motion');
const P = iconPoints(77), playFace = face(play), motionFace = face(motion);
/* the top-right control is one set of agents throughout. While the page plays it shows the pause sign: two bars made of
   160 of the play sign's 280 agents, with no ring. The other 480 (the whole ring and the rest of the triangle) live in
   EXO; on pause they fly up to form the ring and fill the triangle while the bars' agents slide into it. Play reverses it. */
const RING = P.slice(0, 360), GLYPH = P.slice(360);
const STAY = GLYPH.slice(0, 160), FLYERS = [...RING, ...GLYPH.slice(160)], STAY_SET = new Set(STAY);
{ const r = rng(91); STAY.forEach((p, i) => { p.px = (i % 2 ? 5 : -10) + r() * 5; p.py = -10 + r() * 20; p.mdl = r() * .35; p.mdur = .35 + r() * .25; }); }
const PAUSE_SHAPE = STAY.map(p => ({ x: p.px, y: p.py, tone: p.tone }));
let restT = 0;
/* at rest the pause sign's agents shift in place like EXO's, each orbiting its own spot at its own speed (about 1 in 8
   the other way), but in tighter orbits, so the bars shimmer rather than swarm */
{ const r = rng(57); STAY.forEach(p => { p.orad = .5 + r() * 1.3; p.osp = (.3 + r() * .8) * (r() < .12 ? -1 : 1); p.oph = r() * 6.283; }); }
/* the orbits run on the page's clock throughout, so they slow and stop with the page and pick up with it */
const ORB = { x: 0, y: 0 };
function orbit(p) { const a = p.oph + restT * p.osp; ORB.x = Math.cos(a) * p.orad; ORB.y = Math.sin(a) * p.orad * .85; return ORB; }
window.__anim(dt => {
  if (!dt) return;
  restT += dt;
  if (state !== 'pause' || motion.hidden) return;
  STAY.forEach((p, i) => { const o = orbit(p), q = PAUSE_SHAPE[i]; q.x = p.px + o.x; q.y = p.py + o.y; });
  motionFace.icon(PAUSE_SHAPE);
});
const toPlay = c => STAY.map(p => ({ p, wf: true, fx: c.x + p.px, fy: c.y + p.py, tx: c.x + p.x, ty: c.y + p.y }));
const toPause = (from, c, far) => STAY.map(p => ({ p, far, wt: true, fx: from.x + p.x, fy: from.y + p.y, tx: c.x + p.px, ty: c.y + p.py }));
let cancel = null, state = 'pause';
function setMotion(s) {
  state = s;
  motion.setAttribute('aria-label', s === 'pause' ? 'Pause the animation' : 'Play the animation');
  if (s === 'pause') motionFace.icon(PAUSE_SHAPE); else if (s === 'play') motionFace.icon(P); else motionFace.none();
}

/* the top-right control */
motion.addEventListener('click', () => {
  if (cancel) { cancel(); cancel = null; }
  if (state === 'pause' || state === 'flying-in') {
    /* pause: the agents leave EXO and gather into the play icon while everything else slows to a stop over the
       same time. This runs with reduce motion on too: those visitors only see motion after pressing play themselves */
    window.__pause(OUT_MS);
    setMotion('gathering'); motion.setAttribute('aria-label', 'Play the animation');
    const c = centre(motion);
    cancel = fly(FLYERS, c, 'out', OUT_MS, () => { cancel = null; setMotion('play'); }, toPlay(c));
  } else {
    /* play: everything moves again; the extra agents fly back into EXO and the play sign slides into the bars */
    window.__play(OUT_MS);
    setMotion('flying-in'); motion.setAttribute('aria-label', 'Pause the animation');
    const c = centre(motion);
    cancel = fly(FLYERS, c, 'in', IN_MS, () => { cancel = null; setMotion('pause'); }, toPause(c, c));
  }
});

/* the reduce-motion play button above the wordmark */
function show() {
  const calm = window.__calm();
  play.hidden = !calm || play.dataset.used === '1';
  motion.hidden = !play.hidden;
  if (!play.hidden) playFace.icon(P);
  if (!motion.hidden && state === 'pause') setMotion('pause');
}
play.addEventListener('click', () => {
  const hadFocus = document.activeElement === play;
  play.dataset.used = '1'; window.__play();
  const at = centre(play); play.hidden = true;
  /* the top-right control takes over, and takes the focus with it */
  motion.hidden = false; setMotion('flying-in'); motion.setAttribute('aria-label', 'Pause the animation');
  if (hadFocus) motion.focus();
  /* most of its agents fly into EXO; the 160 that make the pause bars fly up to the top right and form the sign there */
  cancel = fly(P.filter(p => !STAY_SET.has(p)), at, 'in', IN_MS, () => { cancel = null; setMotion('pause'); }, toPause(at, centre(motion), true));
});
RM.addEventListener('change', show);
show();
}
/* favicon: the mark, live and small, on a dark tile. It runs on the shared clock, so it moves only while this tab
   is the one being looked at, and with reduce motion on it stays as the static /favicon.png. About 8 frames a second. */
{
const link = document.getElementById('favicon'), S = 64, cv = document.createElement('canvas'); cv.width = cv.height = S;
const c = cv.getContext('2d'), mark = window.__D2 && window.__D2.live(S, 2, 41);
let acc = 0, t = 4, live = false;
if (link && mark) window.__anim(dt => {
  if (!dt) return;
  t += dt; acc += dt; if (acc < .125) return; acc = 0;
  /* the .ico is only a fallback for browsers that ignore PNG icons; drop it so the live icon is the one shown */
  if (!live) { live = true; document.querySelectorAll('link[rel=icon][href$=".ico"]').forEach(l => l.remove()); }
  c.clearRect(0, 0, S, S); c.fillStyle = '#141518'; c.beginPath(); c.roundRect ? c.roundRect(0, 0, S, S, 14) : c.rect(0, 0, S, S); c.fill();
  mark(c, t); link.href = cv.toDataURL('image/png');
});
}
