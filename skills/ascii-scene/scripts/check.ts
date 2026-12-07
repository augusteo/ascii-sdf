// Check an ascii-sdf scene: step safety, a frame as text, and the render time.
// Usage (from the project that holds engine.ts):
//   bun <skill>/scripts/check.ts <scene.ts> [--scene name] [--camera name] [--engine src/engine.ts]
//     [--cols 95] [--rows 40] [--aspect 1.67] [--box x0,x1,y0,y1,z0,z1] [--samples 200000] [--html out.html]
//     [--t 1,3,6]  (also print the frame at these scene times, to see motion)
// Exits 1 if any step lands inside a surface (map() overestimates somewhere).
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const flag = (k: string, d: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const file = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!file) { console.error("usage: check.ts <scene.ts> [--scene name] [--camera name] ..."); process.exit(2); }

const E = await import(resolve(flag("engine", "src/engine.ts")));
const mod = await import(resolve(file));
const make = mod[flag("scene", "scene")], cam = mod[flag("camera", "camera")];
if (typeof make !== "function") throw new Error(`no exported scene factory "${flag("scene", "scene")}" in ${file}`);
const camera = typeof cam === "function" ? cam() : cam;
if (!camera) throw new Error(`no exported camera "${flag("camera", "camera")}" in ${file}`);
const cols = +flag("cols", "95"), rows = +flag("rows", "40"), aspect = +flag("aspect", "1.67");
const box = flag("box", "-10,10,0,10,-10,10").split(",").map(Number);
if (box.length !== 6 || box.some((v) => !Number.isFinite(v)) || box[0] >= box[1] || box[2] >= box[3] || box[4] >= box[5])
  throw new Error("--box needs six numbers x0,x1,y0,y1,z0,z1 with each min below its max");
const [x0, x1, y0, y1, z0, z1] = box;
const samples = +flag("samples", "200000");
if (!(samples > 0)) throw new Error("--samples must be a positive number");
if (![cols, rows, aspect].every((v) => v > 0)) throw new Error("--cols, --rows and --aspect must be positive");
const T = 1; // every check below looks at the scene at this time

// 1. Step safety: from random points outside every surface, step 0.9 of map() in a
// random direction. If map() never overestimates, no step can end inside a surface.
const scene = make();
// Step the scene to time T at 30 frames a second, as the page would.
for (let now = 0; now < T - 1e-9; ) { now += 1 / 30; scene.update?.(now, 1 / 30); }
const h = { m: 0 };
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
let tried = 0, bad = 0, worst = 0, where = "", nonFinite = 0;
for (let i = 0; i < samples; i++) {
  const p = [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), z0 + rnd() * (z1 - z0)];
  const d = scene.map(p[0], p[1], p[2], h);
  const startMat = h.m;
  if (!Number.isFinite(d)) { nonFinite++; continue; }
  const th = rnd() * 2 * Math.PI, ph = Math.acos(2 * rnd() - 1);
  if (d <= 0.01) continue;
  tried++;
  const q = [p[0] + Math.sin(ph) * Math.cos(th) * d * 0.9, p[1] + Math.cos(ph) * d * 0.9, p[2] + Math.sin(ph) * Math.sin(th) * d * 0.9];
  const dq = scene.map(q[0], q[1], q[2], h);
  if (!Number.isFinite(dq)) { nonFinite++; continue; }
  if (dq < -0.02) {
    bad++;
    if (dq < worst) { worst = dq; where = `from (${p.map((v) => v.toFixed(2))}) d=${d.toFixed(2)} (material ${startMat}) into (${q.map((v) => v.toFixed(2))}) (material ${h.m})`; }
  }
}
console.log(`step safety: ${bad} of ${tried} steps landed inside a surface${bad ? `; worst ${worst.toFixed(3)} ${where}` : ""}`);
if (nonFinite) console.log(`map() returned a non-number ${nonFinite} times (NaN or Infinity): fix that first`);
if (tried < samples / 10) console.log(`only ${tried} of ${samples} points were outside every surface: is --box around the scene?`);

// 2. One frame as text, with the share of cells per material, and the render time.
const f = E.render(scene, camera, cols, rows, aspect, { t: T });
console.log(E.toText(f));
const counts: Record<string, number> = {};
// Statistics come from the surfaces alone (no overlays), so particles don't hide misses.
const solid = E.render(scene, camera, cols, rows, aspect, { t: T, overlays: false });
let misses = 0;
for (let k = 0; k < cols * rows; k++) if (!isFinite(solid.depth[k])) misses++;
for (let r = 0; r < rows; r += 2) for (let c = 0; c < cols; c += 2) {
  const p = E.render(scene, camera, cols, rows, aspect, { t: T, stage: "light", probe: { c, r } }).probe;
  if (p.hit) counts[p.material] = (counts[p.material] ?? 0) + 1;
}
const pct = (n: number) => { const v = (100 * n) / sampled; return v < 1 ? "<1%" : `${Math.round(v)}%`; };
const sampled = Math.ceil(rows / 2) * Math.ceil(cols / 2);
console.log(`cells hitting nothing: ${Math.round((100 * misses) / (cols * rows))}%; by material (sampled): ` +
  Object.entries(counts).map(([m, n]) => `${m}: ${pct(n)}`).join(", ") + " (material ids; a visible material can still be missed by the sampling)");
const ts: number[] = [];
for (let i = 0; i < 9; i++) { const t0 = performance.now(); E.render(scene, camera, cols, rows, aspect, { t: T }); ts.push(performance.now() - t0); }
ts.sort((a, b) => a - b);
console.log(`render ${cols}x${rows}: median ${ts[4].toFixed(1)} ms`);

// Optional: the frame at other scene times, to check animation. A fresh scene is
// stepped forward at 30 frames a second up to each time.
const times = flag("t", "");
if (times) {
  const sc = make();
  let now = 0;
  for (const target of times.split(",").map(Number).sort((a, b) => a - b)) {
    while (now < target - 1e-9) { now += 1 / 30; sc.update?.(now, 1 / 30); }
    console.log(`t = ${now.toFixed(2)}:`);
    console.log(E.toText(E.render(sc, camera, cols, rows, aspect, { t: now })));
  }
}

// 3. Optional: a coloured HTML page of the frame, to open in a browser.
const out = flag("html", "");
if (out) {
  const bg = scene.background ?? (scene.dark ? "#0b1530" : "#ffffff");
  writeFileSync(out, `<!doctype html><meta charset=utf-8><style>body{margin:0;background:${bg}}pre{font:12px/1 ui-monospace,Menlo,monospace;color:${scene.dark ? "#dfe8f5" : "#000"};margin:16px}\n${E.palette(scene, "pre")}</style><pre>${E.toHTML(f)}</pre>`);
  console.log(`wrote ${out}`);
}
process.exit(bad ? 1 : 0);
