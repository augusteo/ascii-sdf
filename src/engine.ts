/**
 * ascii-sdf: a tiny engine that draws a 3D signed-distance scene as text.
 *
 * One ray per character cell, sphere-traced through the scene's distance function,
 * lit, turned into a character from a ramp, outlined with slope characters, and
 * written into a <pre> as runs of coloured <span>s. The technique follows
 * ChetasLua's pelican.ride (MIT, https://github.com/ChetasLua/pelican-ride).
 *
 * The engine knows nothing about any scene. A scene supplies:
 *   - map(x, y, z): distance to the nearest surface; set `hit.m` to its material id
 *   - materials: per id, a ramp (light to dark ink) and an optional colour class
 *   - light: direction towards the light
 *   - optional update(t, dt) for animation and overlays() for particles/lines
 * Parts are adapted from pelican.ride (the per-cell march, the slope-glyph outline,
 * the span output), which carries this notice:
 *
 *   MIT License
 *   Copyright (c) 2026 ChetasLua
 *   Permission is hereby granted, free of charge, to any person obtaining a copy of
 *   this software and associated documentation files (the "Software"), to deal in the
 *   Software without restriction, including without limitation the rights to use, copy,
 *   modify, merge, publish, distribute, sublicense, and/or sell copies of the Software,
 *   and to permit persons to whom the Software is furnished to do so, subject to the
 *   following conditions: The above copyright notice and this permission notice shall
 *   be included in all copies or substantial portions of the Software.
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
 *   INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
 *   PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
 *   HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
 *   CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE
 *   OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

export type Vec3 = [number, number, number];

export interface Material {
  /** Characters from least to most ink, e.g. " .:-=+*#%@". */
  ramp: string;
  /** A colour such as "#ff8a1f": the cell gets one of six shades of it, by brightness
   *  (see palette()). */
  color?: string;
  /** A fixed CSS class for the run instead, e.g. "y" for highlighter yellow. */
  cls?: string;
  /** Emits light: brightness never drops below this (0 to 1). Windows, lamps. */
  glow?: number;
  /** Skip the outline pass for this material (snow, glow, ground). */
  noEdge?: boolean;
  /** Skip the shadow ray for this material (cheap backgrounds). */
  noShadow?: boolean;
}

export interface Scene {
  map(x: number, y: number, z: number, hit: { m: number }): number;
  materials: Record<number, Material>;
  light: Vec3;
  /** Distance where rays give up. */
  far?: number;
  /** Nothing is taller than this: a ray above it, heading up, has missed. */
  ceiling?: number;
  /** Light characters on a dark background: more light, more ink. Default false (paper). */
  dark?: boolean;
  /** The pre's background colour, for palette() and fog. Default white, or navy when dark. */
  background?: string;
  /** What a ray that hits nothing shows: sky, stars, a moon. Return a character and an
   *  optional class, or nothing for blank. Gets the ray's direction. */
  sky?(dx: number, dy: number, dz: number): [string, string?] | void;
  update?(t: number, dt: number): void;
  /** Draw extra glyphs (particles, thin lines) with a depth test. */
  overlays?(put: (p: Vec3, ch: string, cls?: string) => void, t: number): void;
}

export interface Camera {
  target: Vec3;
  yaw: number; // radians around the y axis
  pitch: number; // radians, positive looks down
  dist: number;
  fov: number; // vertical, radians
}

/**
 * How far down the pipeline to go, for showing the stages one at a time:
 * steps (how many march steps each cell took), normals, light (brightness on one
 * ramp), chars (each material's ramp), edges (plus outlines and overlays), full.
 */
export type Stage = "steps" | "normals" | "light" | "chars" | "edges" | "full";
const PLAIN = " .:-=+*#%@";
const ARROWS = ">/^\\</v\\"; // right, up-right, up, up-left, left, down-left, down, down-right

export interface Frame {
  cols: number;
  rows: number;
  ch: string[];
  cls: (string | undefined)[];
  depth: Float32Array;
  /** What happened to the probed cell, if one was asked for. */
  probe?: Probe;
}

export interface RenderOptions {
  /** Scene time, passed to overlays. */
  t?: number;
  stage?: Stage;
  /** Draw overlays (particles, thin lines). Default true. */
  overlays?: boolean;
  /** Record every decision made for one cell (column, row). */
  probe?: { c: number; r: number };
}

/** A record of one cell's trip through the pipeline, for explaining it. */
export interface Probe {
  c: number; r: number;
  /** The distance returned at each march step. */
  distances: number[];
  hit: boolean;
  t?: number; point?: Vec3; material?: number;
  /** Hit tolerance at the hit, and the height of one cell at that distance. */
  tolerance?: number; cellSize?: number;
  normal?: Vec3;
  diffuse?: number; shadow?: number; sky?: number; fog?: number; light?: number;
  rampIndex?: number; glyph?: string;
  /** Depths of the four neighbours (left, right, up, down) and the outline decision. */
  neighbours?: number[]; edge?: boolean;
  /** The character finally written, after outlines and overlays, and its class. */
  final?: string; cls?: string;
}

const MAX_STEPS = 64;
const hit = { m: 0 };

function basis(cam: Camera) {
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
  // Eye sits behind the target along the view direction.
  const fwd: Vec3 = [-sy * cp, -sp, -cy * cp];
  const eye: Vec3 = [cam.target[0] - fwd[0] * cam.dist, cam.target[1] - fwd[1] * cam.dist, cam.target[2] - fwd[2] * cam.dist];
  const right: Vec3 = [cy, 0, -sy];
  const up: Vec3 = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];
  return { eye, fwd, right, up };
}

/**
 * Render one frame. `aspect` is a cell's height divided by its width (about 1.7 to 2
 * for monospace fonts at line-height 1), so the picture isn't stretched tall.
 */
export function render(
  scene: Scene, cam: Camera, cols: number, rows: number, aspect: number, opts: RenderOptions = {},
): Frame {
  const { t = 0, stage = "full", overlays = true } = opts;
  const pk = opts.probe ? opts.probe.r * cols + opts.probe.c : -1;
  const probe: Probe | undefined = opts.probe ? { ...opts.probe, distances: [], hit: false } : undefined;
  const n = cols * rows;
  const ch: string[] = new Array(n).fill(" ");
  const cls: (string | undefined)[] = new Array(n).fill(undefined);
  const depth = new Float32Array(n).fill(Infinity);
  const nx = new Float32Array(n), ny = new Float32Array(n);
  const mat = new Int16Array(n).fill(-1);
  const { eye, fwd, right, up } = basis(cam);
  const tanF = Math.tan(cam.fov / 2);
  const screenAspect = cols / (rows * aspect);
  const far = scene.far ?? 80;
  const ceil = scene.ceiling ?? Infinity;
  const [lx, ly, lz] = norm(scene.light);
  const map = scene.map;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      // 1. A ray through the centre of this cell.
      const u = (2 * (c + 0.5) / cols - 1) * tanF * screenAspect;
      const v = (1 - 2 * (r + 0.5) / rows) * tanF;
      let dx = fwd[0] + right[0] * u + up[0] * v;
      let dy = fwd[1] + right[1] * u + up[1] * v;
      let dz = fwd[2] + right[2] * u + up[2] * v;
      const il = 1 / len3(dx, dy, dz);
      dx *= il; dy *= il; dz *= il;

      // 2. Sphere tracing: step by the distance to the nearest surface.
      // The hit tolerance grows with distance, like a cell's footprint does.
      let tt = 0, found = false, s = 0;
      for (; s < MAX_STEPS && tt < far; s++) {
        const d = map(eye[0] + dx * tt, eye[1] + dy * tt, eye[2] + dz * tt, hit);
        if (k === pk) probe!.distances.push(d);
        if (d < 0.004 * tt + 0.001) { found = true; break; }
        if (dy >= 0 && eye[1] + dy * tt > ceil) break;
        tt += d * 0.9;
      }
      if (stage === "steps") {
        // More samples, more ink: grazing rays and near misses show up.
        const samples = found ? s + 1 : s;
        ch[k] = PLAIN[Math.min(9, Math.floor(Math.sqrt(samples / MAX_STEPS) * 10))];
        if (found) depth[k] = tt;
        if (k === pk) Object.assign(probe!, { hit: found, t: found ? tt : undefined });
        continue;
      }
      if (!found) {
        if (scene.sky) { // the steps stage has already moved on
          const g = scene.sky(dx, dy, dz);
          if (g) { ch[k] = g[0]; if (stage === "full") cls[k] = g[1]; }
        }
        continue;
      }

      const px = eye[0] + dx * tt, py = eye[1] + dy * tt, pz = eye[2] + dz * tt;
      map(px, py, pz, hit);
      const m = hit.m; // save it now: every map() call below overwrites hit.m

      // 3. Normal from four samples at the corners of a tetrahedron.
      const e = 0.002 * (1 + tt * 0.05);
      const a1 = map(px + e, py - e, pz - e, hit), a2 = map(px - e, py - e, pz + e, hit);
      const a3 = map(px - e, py + e, pz - e, hit), a4 = map(px + e, py + e, pz + e, hit);
      let gx = a1 - a2 - a3 + a4, gy = -a1 - a2 + a3 + a4, gz = -a1 + a2 - a3 + a4;
      const gl = 1 / (len3(gx, gy, gz) || 1);
      gx *= gl; gy *= gl; gz *= gl;

      if (k === pk) Object.assign(probe!, { hit: true, t: tt, point: [px, py, pz], material: m });
      if (stage === "normals") {
        // Draw the normal as an arrow on screen; "o" means it points at you.
        const facing = -(gx * dx + gy * dy + gz * dz);
        const sx = gx * right[0] + gy * right[1] + gz * right[2], sy = gx * up[0] + gy * up[1] + gz * up[2];
        ch[k] = facing > 0.92 ? "o" : ARROWS[(Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) + 8) % 8];
        depth[k] = tt;
        continue;
      }

      // 4. Light: diffuse plus a soft shadow towards the light, plus a little sky.
      const mt = scene.materials[m] ?? scene.materials[0];
      const diff = Math.max(0, gx * lx + gy * ly + gz * lz);
      // Skipped shadow rays count as fully lit, so cheap materials still get direct light.
      const sh = diff <= 0 ? 0 : mt.noShadow || tt >= 25 ? 1 : softShadow(map, px + gx * 0.01, py + gy * 0.01, pz + gz * 0.01, lx, ly, lz);
      const sky = 0.5 + 0.5 * gy;
      const fog = Math.exp(-tt * 0.025);
      // Fog fades distant surfaces into the background: paper, or the night.
      const bgLevel = scene.dark ? 0 : 0.95;
      let light = (0.4 * sky + 0.65 * diff * sh) * fog + (1 - fog) * bgLevel;
      // At night a light stays bright through the fog (mostly).
      if (mt.glow) light = Math.max(light, mt.glow * (scene.dark ? 0.6 + 0.4 * fog : 1));
      light = Math.min(1, Math.max(0, light));

      // 5. Brightness to character. On paper, bright means less ink; on a dark
      // background, bright means more.
      const ink = scene.dark ? light : 1 - light;
      const ramp = stage === "light" ? PLAIN : mt.ramp;
      const ri = Math.min(ramp.length - 1, Math.floor(ink * ramp.length));
      ch[k] = ramp[ri];
      if (k === pk) Object.assign(probe!, {
        hit: true, t: tt, point: [px, py, pz], material: m,
        tolerance: 0.004 * tt + 0.001, cellSize: 2 * tt * tanF / rows,
        normal: [gx, gy, gz], diffuse: diff, shadow: sh, sky, fog, light, rampIndex: ri, glyph: ramp[ri],
      });
      if (stage === "full") cls[k] = mt.cls ?? (mt.color ? `m${m}s${Math.min(5, Math.floor(ink * 6))}` : undefined);
      depth[k] = tt;
      mat[k] = m;
      // Normal in screen space, for the outline pass.
      nx[k] = gx * right[0] + gy * right[1] + gz * right[2];
      ny[k] = gx * up[0] + gy * up[1] + gz * up[2];
    }
  }

  const done = () => {
    if (probe) { probe.final = ch[pk]; probe.cls = cls[pk]; }
    return { cols, rows, ch, cls, depth, probe };
  };
  if (stage !== "edges" && stage !== "full") return done();

  // 6. Outline: a cell next to empty space or something much farther gets a slope glyph.
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      if (mat[k] < 0 || scene.materials[mat[k]]?.noEdge) continue;
      const lim = depth[k] * 1.08 + 0.3;
      const edge =
        (c > 0 && depth[k - 1] > lim) || (c < cols - 1 && depth[k + 1] > lim) ||
        (r > 0 && depth[k - cols] > lim) || (r < rows - 1 && depth[k + cols] > lim);
      if (k === pk) Object.assign(probe!, {
        neighbours: [c > 0 ? depth[k - 1] : Infinity, c < cols - 1 ? depth[k + 1] : Infinity,
          r > 0 ? depth[k - cols] : Infinity, r < rows - 1 ? depth[k + cols] : Infinity],
        edge,
      });
      if (edge) ch[k] = slopeGlyph(nx[k], ny[k]);
    }
  }

  // 7. Overlays: project points and write them where nothing nearer is.
  if (scene.overlays && overlays) {
    const put = (p: Vec3, g: string, cl?: string) => {
      const qx = p[0] - eye[0], qy = p[1] - eye[1], qz = p[2] - eye[2];
      const z = qx * fwd[0] + qy * fwd[1] + qz * fwd[2];
      if (z < 0.1) return;
      const dist = len3(qx, qy, qz); // same measure as the march's depth
      const sx = (qx * right[0] + qy * right[1] + qz * right[2]) / (z * tanF * screenAspect);
      const sy = (qx * up[0] + qy * up[1] + qz * up[2]) / (z * tanF);
      const c = Math.floor((sx + 1) * 0.5 * cols), r = Math.floor((1 - sy) * 0.5 * rows);
      if (c < 0 || c >= cols || r < 0 || r >= rows) return;
      const k = r * cols + c;
      if (dist < depth[k]) { depth[k] = dist; ch[k] = g; cls[k] = stage === "full" ? cl : undefined; }
    };
    scene.overlays(put, t);
  }

  return done();
}

function softShadow(map: Scene["map"], x: number, y: number, z: number, lx: number, ly: number, lz: number) {
  let res = 1, t = 0.05;
  for (let i = 0; i < 14 && t < 6; i++) {
    const h = map(x + lx * t, y + ly * t, z + lz * t, hit);
    if (h < 0.002) return 0;
    res = Math.min(res, 8 * h / t);
    t += Math.min(Math.max(h, 0.08), 1);
  }
  return Math.min(1, Math.max(0, res));
}

/** Pick an outline character from the edge's screen-space normal. */
export function slopeGlyph(sx: number, sy: number) {
  const ax = Math.abs(sx), ay = Math.abs(sy);
  if (ay < 0.4 * ax) return "|";
  if (ax < 0.4 * ay) return sy > 0 ? "-" : "_";
  return sx * sy > 0 ? "\\" : "/";
}

const ESC: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;" };

/**
 * Turn a frame into HTML: runs of one colour become one <span>. `mark` is a cell
 * index to wrap in its own <span class="mark"> (for pointing at one cell).
 */
export function toHTML(f: Frame, mark = -1) {
  let html = "";
  for (let r = 0; r < f.rows; r++) {
    let run = "", cur: string | undefined;
    for (let c = 0; c < f.cols; c++) {
      const k = r * f.cols + c;
      const g = f.ch[k];
      const cl = k === mark ? (f.cls[k] ? `${f.cls[k]} mark` : "mark") : g === " " ? undefined : f.cls[k];
      if (cl !== cur) {
        html += cur ? `<span class="${cur}">${run}</span>` : run;
        run = ""; cur = cl;
      }
      run += ESC[g] ?? g;
    }
    html += (cur ? `<span class="${cur}">${run}</span>` : run) + "\n";
  }
  return html;
}

/**
 * CSS for the colour classes: six shades per coloured material, from dim (mixed
 * into the background) to full. `scope` is a selector for the <pre>.
 */
export function palette(scene: Scene, scope: string) {
  const bg = hex(scene.background ?? (scene.dark ? "#0b1530" : "#ffffff"));
  let css = "";
  for (const [id, mt] of Object.entries(scene.materials)) {
    if (!mt.color) continue;
    const c = hex(mt.color);
    for (let s = 0; s < 6; s++) {
      const f = 0.35 + 0.65 * (s / 5); // how much of the colour shows through
      const rgb = c.map((v, i) => Math.round(bg[i] + (v - bg[i]) * f));
      css += `${scope} .m${id}s${s}{color:rgb(${rgb.join(",")})}\n`;
    }
  }
  return css;
}

function hex(h: string) {
  const n = parseInt(h.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Plain text, for tests and terminals. */
export function toText(f: Frame) {
  let s = "";
  for (let r = 0; r < f.rows; r++) s += f.ch.slice(r * f.cols, (r + 1) * f.cols).join("") + "\n";
  return s;
}

function norm(v: Vec3): Vec3 {
  const l = len3(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Vector lengths. Math.hypot is correct but slow in hot loops. */
export const len2 = (x: number, y: number) => Math.sqrt(x * x + y * y);
export const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

// ---- Distance functions (Inigo Quilez, https://iquilezles.org/articles/distfunctions/) ----

export const sdSphere = (x: number, y: number, z: number, r: number) => len3(x, y, z) - r;

export function sdBox(x: number, y: number, z: number, bx: number, by: number, bz: number) {
  const qx = Math.abs(x) - bx, qy = Math.abs(y) - by, qz = Math.abs(z) - bz;
  return len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
}

export function sdRoundBox(x: number, y: number, z: number, bx: number, by: number, bz: number, r: number) {
  return sdBox(x, y, z, bx - r, by - r, bz - r) - r;
}

/** Ellipsoid. A lower bound on the distance, not exact (Quilez marks it so). */
export function sdEllipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const k0 = len3(x / rx, y / ry, z / rz);
  const k1 = len3(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  if (k1 < 1e-9) return -Math.min(rx, ry, rz); // the centre: inside, not on the surface
  return k0 * (k0 - 1) / k1;
}

/** Capsule from a to b with radius r. */
export function sdCapsule(x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return len3(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

/** Cylinder along the x axis (wheels), half-length h. */
export function sdCylX(x: number, y: number, z: number, r: number, h: number) {
  const dx = len2(y, z) - r, dy = Math.abs(x) - h;
  return Math.min(Math.max(dx, dy), 0) + len2(Math.max(dx, 0), Math.max(dy, 0));
}

/** Smooth union: blends two shapes like clay (https://iquilezles.org/articles/smin/). */
export function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
