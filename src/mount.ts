/**
 * Run a scene inside a <pre>: size the grid to the box, animate while visible,
 * drag to orbit, and pause offscreen. Part of the ascii-sdf engine (MIT).
 */
import { type Camera, type Scene, type Stage, palette, render, toHTML } from "./engine";

let nextId = 0;

export interface MountOptions {
  /** Cell rows. Omit to fill the box's height (give the <pre> a height or aspect-ratio). */
  rows?: number;
  /** Fix the column count: the font is scaled so they fill the width. Use with rows
   *  and aspect to get the same frame on every screen. */
  cols?: number;
  /** Fix the cell aspect (height / width) instead of measuring the font. */
  aspect?: number;
  /** Draw overlays (default true). */
  overlays?: boolean;
  /** Wrap this cell in <span class="mark">. */
  mark?: { c: number; r: number };
  /** Render once and stop (reduced motion, screenshots, frozen figures). */
  still?: boolean;
  /** Call scene.update before the first still frame (default true). */
  update?: boolean;
  /** Drag to orbit (default true). */
  drag?: boolean;
  /** Pipeline stage to show (default: full). Change it later with setStage. */
  stage?: Stage;
  /** Called after each frame, e.g. to show the frame time. */
  onFrame?: (ms: number) => void;
}

export function mount(pre: HTMLPreElement, scene: Scene, cam: Camera, opts: MountOptions = {}) {
  const home = { ...cam };
  let cols = 80, rows = opts.rows ?? 40, aspect = 2;
  let raf = 0, last = 0, t = 0, visible = false, dragging = false, idle = 0;
  let cost = 0; // last frame's render time, ms
  let lastX = 0, lastY = 0, stage: Stage = opts.stage ?? "full";

  // Measure one character so the grid fills the box and circles stay round.
  function layout() {
    if (opts.cols) pre.style.fontSize = "100px"; // measure big, then scale to fit
    const probe = document.createElement("span");
    probe.textContent = "M".repeat(100);
    pre.textContent = "";
    pre.appendChild(probe);
    const r = probe.getBoundingClientRect();
    let cw = r.width / 100, chh = parseFloat(getComputedStyle(pre).lineHeight) || r.height;
    pre.removeChild(probe);
    if (opts.cols) {
      const fs = (100 * pre.clientWidth) / (opts.cols * cw) - 0.01;
      pre.style.fontSize = `${fs}px`;
      cw *= fs / 100; chh *= fs / 100;
    }
    cols = opts.cols ?? Math.max(20, Math.floor(pre.clientWidth / cw));
    if (!opts.rows) rows = Math.max(10, Math.floor(pre.clientHeight / chh));
    aspect = opts.aspect ?? chh / cw;
  }

  function draw() {
    const t0 = performance.now();
    const f = render(scene, cam, cols, rows, aspect, { t, stage, overlays: opts.overlays ?? true });
    pre.innerHTML = toHTML(f, opts.mark ? opts.mark.r * cols + opts.mark.c : -1);
    cost = performance.now() - t0;
    opts.onFrame?.(cost);
  }

  function frame(now: number) {
    // At most about 30 frames a second, and leave the page at least half of each frame:
    // a slow machine gets a slower animation instead of a frozen page.
    if (last && now - last < Math.max(30, cost * 2)) { raf = requestAnimationFrame(frame); return; }
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    t += dt;
    scene.update?.(t, dt);
    // Drift back to the home view after a few idle seconds.
    idle += dt;
    if (!dragging && idle > 3) {
      cam.yaw += (home.yaw - cam.yaw) * dt;
      cam.pitch += (home.pitch - cam.pitch) * dt;
    }
    draw();
    raf = visible ? requestAnimationFrame(frame) : 0;
  }

  function start() {
    if (!raf && !opts.still) { last = 0; raf = requestAnimationFrame(frame); }
  }

  const io = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) start();
  });
  io.observe(pre);

  const ro = new ResizeObserver(() => { layout(); draw(); });
  ro.observe(pre);

  pre.addEventListener("pointerdown", (e) => {
    if (opts.drag === false) return;
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    pre.setPointerCapture(e.pointerId);
  });
  pre.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    cam.yaw -= (e.clientX - lastX) * 0.008;
    cam.pitch = Math.min(1.2, Math.max(0.02, cam.pitch + (e.clientY - lastY) * 0.006));
    lastX = e.clientX; lastY = e.clientY; idle = 0;
    if (opts.still || !visible) draw();
  });
  const up = () => { dragging = false; idle = 0; };
  pre.addEventListener("pointerup", up);
  pre.addEventListener("pointercancel", up);

  // The colour classes, scoped to this <pre>.
  const style = document.createElement("style");
  pre.dataset.ascii = String(++nextId);
  style.textContent = palette(scene, `pre[data-ascii="${nextId}"]`);
  document.head.appendChild(style);

  layout();
  if (opts.still) { if (opts.update ?? true) scene.update?.(1, 1 / 30); draw(); }

  return {
    redraw: draw,
    setStage(s: Stage) { stage = s; draw(); },
    destroy() { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); style.remove(); },
  };
}
