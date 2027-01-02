// Bakes the ASCII koi pond from my portfolio (Portfolio_V1/src/components/AsciiPond.tsx)
// into a looping animated SVG, because GitHub READMEs can't run JavaScript.
//
// Same ideas as the portfolio version: a damped 2D wave simulation drawn by slope,
// and koi drawn from a body/fin silhouette that undulates as they swim.
// The difference: every motion here repeats exactly every LOOP seconds, so the
// recorded frames play back as a seamless loop.
//
// Run: node scripts/koi-pond-banner.mjs   →   writes assets/koi-pond-light.svg and koi-pond-dark.svg

import { mkdirSync, writeFileSync } from "node:fs";

// ---- Layout ---------------------------------------------------------------
const COLS = 180;
const ROWS = 30;
const CHAR_W = 1200 / COLS; // px per character column
const LINE_H = 11; // px per text row
const W = COLS * CHAR_W; // 1200
const H = ROWS * LINE_H; // 330
const FONT_SIZE = 10;

// ---- Timing ---------------------------------------------------------------
const LOOP = 16; // seconds before the animation repeats
const FPS = 20; // 8 looked choppy
const FRAMES = LOOP * FPS;
const SIM_HZ = 45; // wave steps per second (same as the portfolio)
const SIM_STEPS = LOOP * SIM_HZ; // steps per loop

// ---- Look (copied from the portfolio) -------------------------------------
const FISH_RAMP = " .:;ox*%#@";
const WATER_RAMP = " .·:;+*";
const DAMPING = 0.986;
const JOINTS = 18;
const SPAN = 1.08;

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Seeded random numbers, so the banner comes out the same every run.
function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(1234);

function bodyProfile(t) {
  if (t < 0.12) return Math.sqrt(t / 0.12) * 0.92;
  if (t < 0.4) return 0.92 + ((t - 0.12) / 0.28) * 0.08;
  if (t < 0.78) {
    const k = (t - 0.4) / 0.38;
    return 1 - k * k * 0.82;
  }
  return 0;
}

// ---- Water ----------------------------------------------------------------
const cell = CHAR_W;
const simW = Math.ceil(W / cell) + 2;
const simH = Math.ceil(H / cell) + 2;
let cur = new Float32Array(simW * simH);
let prev = new Float32Array(simW * simH);

function disturb(px, py, radius, amount) {
  const cx = px / cell, cy = py / cell, r = radius / cell;
  const x0 = Math.max(1, Math.floor(cx - r)), x1 = Math.min(simW - 2, Math.ceil(cx + r));
  const y0 = Math.max(1, Math.floor(cy - r)), y1 = Math.min(simH - 2, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d < 1) cur[y * simW + x] -= amount * (0.5 + 0.5 * Math.cos(d * Math.PI));
    }
  }
}

function simulate() {
  for (let y = 1; y < simH - 1; y++) {
    const row = y * simW;
    for (let x = 1; x < simW - 1; x++) {
      const i = row + x;
      const next = (cur[i - 1] + cur[i + 1] + cur[i - simW] + cur[i + simW]) * 0.5 - prev[i];
      prev[i] = next * DAMPING;
    }
  }
  const tmp = cur; cur = prev; prev = tmp;
}

// Raindrops land at the same moments and spots every loop. Damping wipes out
// older ripples within a loop, so after a warm-up the water repeats too.
const drops = Array.from({ length: 7 }, () => ({
  step: Math.floor(rand() * SIM_STEPS),
  x: W * (0.35 + rand() * 0.65),
  y: rand() * H,
}));

// ---- Koi ------------------------------------------------------------------
// Each koi swims a wavy lane across the banner and wraps around off-screen.
// Position, tail beat and kick-and-glide are all functions of time that repeat
// every LOOP seconds, instead of the portfolio's free steering.
const BASE_LEN = 190; // px, koi length before random variation
const Lmax = BASE_LEN * 1.15;
const MARGIN = Lmax * 1.3; // fully off-screen before wrapping
const TRACK = W + 2 * MARGIN;

const fish = [
  { dir: 1, lane: 0.34, amp: 30, waves: 1, kicks: 3, beats: 14 },
  { dir: -1, lane: 0.6, amp: 34, waves: 2, kicks: 2, beats: 12 },
  { dir: 1, lane: 0.8, amp: 20, waves: 1, kicks: 4, beats: 16 },
  { dir: -1, lane: 0.24, amp: 16, waves: 1, kicks: 3, beats: 14 },
  { dir: 1, lane: 0.5, amp: 40, waves: 2, kicks: 2, beats: 12 },
].map((f, i) => {
  const length = BASE_LEN * (0.8 + rand() * 0.35);
  return {
    ...f,
    length,
    width: length * 0.22,
    start: (i / 5) * TRACK + rand() * 80, // spread the fish along their tracks
    tilt: rand() * TAU,
    seed: i * 13.7 + rand() * 5,
    kickPhase: rand() * TAU,
  };
});

/** Lane height at distance s along the track. */
const laneY = (f, s) => f.lane * H + f.amp * Math.sin((TAU * f.waves * s) / TRACK + f.tilt);

function fishAt(f, t) {
  const u = t / LOOP; // 0..1 through the loop
  const kick = TAU * f.kicks * u + f.kickPhase;
  // Moves one full track per loop, surging on each kick and coasting between.
  const s = f.start + f.dir * (TRACK * u + (TRACK / (TAU * f.kicks)) * 0.45 * Math.sin(kick));
  const thrust = 0.5 + 0.5 * Math.cos(kick);
  const phase = TAU * f.beats * u + 1.2 * Math.sin(kick);

  // Head on screen coordinates; the body trails back along the same wavy lane.
  const wrapped = ((s % TRACK) + TRACK) % TRACK;
  const headX = wrapped - MARGIN;
  const seg = (f.length * SPAN) / (JOINTS - 1);
  const spine = [];
  let sj = s;
  for (let j = 0; j < JOINTS; j++) {
    if (j > 0) {
      const slope = (laneY(f, sj + 1) - laneY(f, sj - 1)) / 2;
      sj -= (f.dir * seg) / Math.sqrt(1 + slope * slope);
    }
    spine.push({ x: headX - (s - sj), y: laneY(f, sj) });
  }
  return { f, spine, thrust, phase };
}

// ---- Rasterize koi (from the portfolio's drawFishField) --------------------
const fishBuf = new Float32Array(COLS * ROWS);

function drawFishField(states) {
  fishBuf.fill(0);
  const pts = Array.from({ length: JOINTS }, () => ({ x: 0, y: 0 }));
  for (const { f, spine, thrust, phase } of states) {
    const L = f.length, Wd = f.width;
    const segLen = (L * SPAN) / (JOINTS - 1);
    const amp = Wd * (0.12 + thrust * 0.3);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let j = 0; j < JOINTS; j++) {
      const a = spine[Math.max(0, j - 1)], b = spine[Math.min(JOINTS - 1, j + 1)];
      const tx = b.x - a.x, ty = b.y - a.y;
      const tl = Math.hypot(tx, ty) || 1;
      const u = (j / (JOINTS - 1)) * SPAN;
      const off = amp * (0.08 + u * u) * Math.sin(phase - u * 6);
      pts[j].x = spine[j].x + (-ty / tl) * off;
      pts[j].y = spine[j].y + (tx / tl) * off;
      minX = Math.min(minX, pts[j].x); maxX = Math.max(maxX, pts[j].x);
      minY = Math.min(minY, pts[j].y); maxY = Math.max(maxY, pts[j].y);
    }
    const pad = Wd * 1.6;
    const c0 = Math.max(0, Math.floor((minX - pad) / CHAR_W)), c1 = Math.min(COLS - 1, Math.ceil((maxX + pad) / CHAR_W));
    const r0 = Math.max(0, Math.floor((minY - pad) / LINE_H)), r1 = Math.min(ROWS - 1, Math.ceil((maxY + pad) / LINE_H));
    if (c0 > c1 || r0 > r1) continue;
    const finFlap = Math.sin(phase * 0.5) * 0.2 + (1 - thrust) * 0.25;

    for (let r = r0; r <= r1; r++) {
      const py = r * LINE_H + LINE_H / 2;
      for (let c = c0; c <= c1; c++) {
        const px = c * CHAR_W + CHAR_W / 2;
        let best = Infinity, t = 0, v = 0;
        for (let j = 0; j < JOINTS - 1; j++) {
          const a = pts[j], b = pts[j + 1];
          const ex = b.x - a.x, ey = b.y - a.y;
          const el2 = ex * ex + ey * ey || 1;
          const raw = ((px - a.x) * ex + (py - a.y) * ey) / el2;
          const k = j === 0 && raw < 0 ? raw : clamp(raw, 0, 1);
          const qx = a.x + ex * k, qy = a.y + ey * k;
          const d2 = (px - qx) ** 2 + (py - qy) ** 2;
          if (d2 < best) {
            best = d2;
            t = j === JOINTS - 2 && raw > 1 ? Infinity : ((j + k) * segLen) / L;
            const side = ex * (py - a.y) - ey * (px - a.x);
            v = side < 0 ? -Math.sqrt(d2) : Math.sqrt(d2);
          }
        }
        if (!(t >= -0.02 && t <= SPAN)) continue;

        let d = 0;
        const half = bodyProfile(t) * Wd;
        if (t >= 0 && t < 0.78 && Math.abs(v) < half) {
          const edge = 1 - Math.abs(v) / half;
          d = 0.62 + Math.sqrt(edge) * 0.38;
          const spot = Math.sin(t * 19 + f.seed) * Math.sin(v * 0.21 + f.seed * 0.7 + t * 7);
          if (spot > 0.4 && t > 0.1) d = 0.55;
        } else if (t >= 0.74) {
          const k = (t - 0.74) / (SPAN - 0.74);
          const spread = Wd * (0.2 + k * 1.25);
          const notch = Wd * Math.max(0, (k - 0.45) * 1.1);
          if (Math.abs(v) < spread && Math.abs(v) > notch) d = 0.22 + (1 - k) * 0.12;
        }
        if (d === 0 && t > 0.14 && t < 0.45) {
          for (const side of [-1, 1]) {
            const fu = (t - 0.24) * L, fv = v - side * Wd * 1.1;
            const a = 0.55 + finFlap;
            const ru = fu * Math.cos(a) + side * fv * Math.sin(a);
            const rv = -fu * Math.sin(a) * side + fv * Math.cos(a);
            if ((ru / Wd) ** 2 + (rv / (Wd * 0.38)) ** 2 < 1) d = 0.22;
          }
        }
        const idx = r * COLS + c;
        if (d > fishBuf[idx]) fishBuf[idx] = d;
      }
    }
  }
}

/** One frame as two layers of text rows: water and fish. */
function renderFrame() {
  const fishTop = FISH_RAMP.length - 1;
  const waterTop = WATER_RAMP.length - 1;
  const water = [], koi = [];
  for (let r = 0; r < ROWS; r++) {
    let wl = "", fl = "";
    const sy = Math.floor((r * LINE_H + LINE_H / 2) / cell);
    for (let c = 0; c < COLS; c++) {
      const fd = fishBuf[r * COLS + c];
      if (fd > 0) {
        fl += FISH_RAMP[Math.max(1, Math.round(fd * fishTop))];
        wl += " ";
        continue;
      }
      fl += " ";
      const sx = Math.floor((c * CHAR_W + CHAR_W / 2) / cell);
      let ch = " ";
      if (sx > 0 && sx < simW - 1 && sy > 0 && sy < simH - 1) {
        const i = sy * simW + sx;
        const slope = cur[i - 1] - cur[i + 1] + (cur[i - simW] - cur[i + simW]);
        const mag = Math.abs(slope) - 0.16;
        const lvl = mag <= 0 ? 0 : Math.ceil(clamp(mag * 0.8, 0, 1) * waterTop);
        ch = WATER_RAMP[lvl];
      }
      wl += ch;
    }
    water.push(wl);
    koi.push(fl);
  }
  return { water, koi };
}

// ---- Run the simulation ---------------------------------------------------
let step = 0;
const advanceTo = (target) => {
  while (step < target) {
    for (const d of drops) if (step % SIM_STEPS === d.step) disturb(d.x, d.y, 22, 5);
    simulate();
    step++;
  }
};
advanceTo(SIM_STEPS * 2); // warm-up: two full loops so the water settles into its cycle

const frames = [];
for (let i = 0; i < FRAMES; i++) {
  const t = i / FPS;
  advanceTo(SIM_STEPS * 2 + Math.round(t * SIM_HZ));
  drawFishField(fish.map((f) => fishAt(f, t)));
  frames.push(renderFrame());
}

// ---- Write the SVG --------------------------------------------------------
// Performance notes (earlier versions stuttered):
// - Thousands of SVG <text> elements made every frame change slow. Each frame is
//   now ONE <pre> of HTML inside a <foreignObject>: browsers lay out a block of
//   monospace text far faster, the same way the portfolio's canvas draws whole rows.
// - Koi runs are wrapped in <b> (full ink); the rest of the block is water (dimmer).
// - Frames are shown one at a time by a CSS animation on `visibility`.
// - The left-side fade is a CSS mask on one static wrapper.
const fmt = (n) => +n.toFixed(2);

/** One frame: water and koi merged into a single block of text. */
function frameText({ water, koi }) {
  const lines = [];
  for (let r = 0; r < ROWS; r++) {
    let out = "", inKoi = false;
    for (let c = 0; c < COLS; c++) {
      const k = koi[r][c];
      const isKoi = k !== " ";
      if (isKoi !== inKoi) { out += isKoi ? "<b>" : "</b>"; inKoi = isKoi; }
      out += isKoi ? k : water[r][c];
    }
    if (inKoi) out += "</b>";
    lines.push(out.trimEnd());
  }
  return lines.join("\n");
}

const frameBlocks = frames
  .map((f, i) => `<pre style="animation-delay:${fmt(i / FPS - LOOP)}s">${frameText(f)}</pre>`)
  .join("\n");

const buildSvg = (theme) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Angie Samson, Full-stack Software Engineer, Bukidnon, Philippines, over an animated ASCII koi pond">
<style>
.pond{width:${W}px;height:${H}px;overflow:hidden;position:relative;
  -webkit-mask-image:linear-gradient(to right,transparent 5%,rgba(0,0,0,.45) 40%,#000 75%);
  mask-image:linear-gradient(to right,transparent 5%,rgba(0,0,0,.45) 40%,#000 75%)}
.pond pre{position:absolute;inset:0;margin:0;visibility:hidden;
  font:${FONT_SIZE}px/${LINE_H}px "JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,"DejaVu Sans Mono",monospace;
  letter-spacing:calc(${fmt(CHAR_W)}px - 1ch);font-variant-ligatures:none;
  color:${theme.ink};opacity:1;
  animation:show ${LOOP}s steps(1,end) infinite}
.pond pre{color:color-mix(in srgb,${theme.ink} ${Math.round(theme.water * 100)}%,transparent)}
.pond b{font-weight:400;color:${theme.ink}}
@keyframes show{0%{visibility:visible}${fmt(100 / FRAMES)}%{visibility:hidden}100%{visibility:hidden}}
.halo{stroke:${theme.paper};stroke-linejoin:round;paint-order:stroke}
.role{font-family:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;letter-spacing:1.2px;fill:${theme.muted}}
.name{font-family:"Inter Tight",Inter,system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;font-size:84px;font-weight:500;letter-spacing:-3.6px;fill:${theme.ink}}
.tag{font-family:"Inter Tight",Inter,system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;font-size:20px;fill:${theme.muted}}
</style>
<rect width="${W}" height="${H}" rx="12" fill="${theme.paper}"/>
<foreignObject width="${W}" height="${H}">
<div xmlns="http://www.w3.org/1999/xhtml" class="pond">
${frameBlocks}
</div>
</foreignObject>
<circle cx="52" cy="66" r="3" fill="${theme.ink}"/>
<text class="role halo" x="64" y="70" stroke-width="6">FULL-STACK SOFTWARE ENGINEER · BUKIDNON, PHILIPPINES</text>
<text class="name halo" x="44" y="196" stroke-width="14">Angie Samson.</text>
<text class="tag halo" x="48" y="244" stroke-width="8">Constantly learning.</text>
</svg>
`;

// Two files, one per GitHub theme. The README picks one with <picture>, which follows
// the viewer's GitHub theme setting (an SVG's own media query would follow the OS instead).
// Colours are the portfolio's --ink / --paper / --muted.
const themes = {
  light: { ink: "#0a0a0a", paper: "#fafafa", muted: "#6b6b6b", water: 0.9 },
  dark: { ink: "#f2f2f2", paper: "#0a0a0a", muted: "#8f8f8f", water: 0.55 },
};

mkdirSync(new URL("../assets/", import.meta.url), { recursive: true });
for (const [name, theme] of Object.entries(themes)) {
  const svg = buildSvg(theme);
  const out = new URL(`../assets/koi-pond-${name}.svg`, import.meta.url);
  writeFileSync(out, svg);
  console.log(`wrote ${out.pathname}: ${FRAMES} frames, ${(svg.length / 1024).toFixed(0)} KB`);
}
