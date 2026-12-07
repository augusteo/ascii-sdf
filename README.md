# ascii-sdf

A small engine that draws a 3D scene as text in a `<pre>`: one ray per character cell, sphere-traced through a signed distance function, lit, turned into a character, outlined, coloured, and written as runs of `<span>`s. No canvas, no WebGL, no dependencies.

It follows the technique in ChetasLua's [pelican.ride](https://github.com/ChetasLua/pelican-ride) (MIT). The write-up that walks one character through the whole pipeline is [Drawing 3D scenes with ASCII characters](https://www.augusteo.com/blog/ascii-raymarcher/).

## Files

- `src/engine.ts`: `render()` (scene and camera to a frame of characters), `toHTML()`, `toText()`, `palette()` (the colour CSS), distance functions (`sdSphere`, `sdBox`, `sdRoundBox`, `sdEllipsoid`, `sdCapsule`, `sdCylX`) and `smin`.
- `src/mount.ts`: runs a scene in a `<pre>`: sizes the grid from the font, animates at up to about 30 frames a second, slows down instead of freezing on slow machines, lets you drag to orbit, pauses offscreen.
- `src/camel-plow.ts`: an example scene, a camel driving a snow plow through New York at night.
- `skills/ascii-scene/`: a skill for Claude Code (or any agent that reads skills) that builds new scenes on the engine.
- `examples/`: the one-ball scene below and the camel, as pages.
- `tools/bench.ts`: `bun run bench` times `Math.sqrt` against `Math.hypot` on the camel frame.

## A scene

```ts
import { type Scene, sdSphere } from "../src/engine";
import { mount } from "../src/mount";

const scene: Scene = {
  light: [0.4, 0.8, 0.5],
  materials: {
    0: { ramp: "   ..::-=+", noEdge: true }, // the floor: light to dark ink
    1: { ramp: " .:-=+*#%@" },               // the ball
  },
  map(x, y, z, hit) {
    let d = y; hit.m = 0;                     // distance to the floor, y = 0
    const ball = sdSphere(x, y - 1, z, 1);    // a ball of radius 1, resting on it
    if (ball < d) { d = ball; hit.m = 1; }
    return d;
  },
};

const camera = { target: [0, 1, 0] as [number, number, number], yaw: 0.6, pitch: 0.3, dist: 6, fov: 0.8 };
mount(document.querySelector("pre")!, scene, camera, { rows: 30 });
```

with `<pre style="font: 10px/1 monospace; width: 600px"></pre>` on the page. That draws a lit ball and its shadow, and you can drag to turn it.

`map` returns the distance from a point to the nearest surface and sets `hit.m` to that surface's material. An underestimate is safe (the march just takes more steps); an overestimate can step through a surface. Ramps run from least to most ink. On white paper more light means less ink; set `dark: true` for a dark background, where more light means more ink.

Optional, on the scene: `dark` and `background` for night scenes, `sky(dx, dy, dz)` for what rays that hit nothing show, `update(t, dt)` to animate, `overlays(put, t)` for particles and thin lines (`put([x, y, z], "*")` writes a character where nothing nearer is), `far` and `ceiling` to end rays early. Per material: `color` (six shades by brightness), `glow` (emits light), `noShadow` (skip the shadow ray) and `noEdge` (skip the outline).

## Run the examples

```bash
bun build examples/sphere.ts --outfile examples/sphere.js
bun build examples/camel.ts --outfile examples/camel.js
open examples/sphere.html examples/camel.html
```

## Options

`mount(pre, scene, camera, { rows, cols, aspect, still, update, drag, overlays, stage, mark, onFrame })`. Omit `rows` to fill the `<pre>`'s height. Fix `cols`, `rows` and `aspect` to get the same frame on every screen. `view.setStage("normals")` switches between `steps`, `normals`, `light`, `chars`, `edges` and `full`, to show the pipeline one stage at a time.

Without the DOM: `render(scene, camera, cols, rows, aspect, { stage, overlays, probe })` returns the characters, and `toText()` or `toHTML()` turns them into a string. `probe: { c, r }` records the decisions made for one cell (march distances, hit, material, normal, light terms, glyph, outline).

## The skill

Copy `skills/ascii-scene` into your skills folder (`~/.claude/skills/` for Claude Code), then ask for a scene in a project that has this engine: "a lighthouse on a rocky island at night". It writes the scene, checks that the distance function never oversteps, renders a frame as text to look at, and tunes it. The check also works on its own:

```bash
bun skills/ascii-scene/scripts/check.ts src/camel-plow.ts --scene camelPlow --camera camelCamera --box -20,20,0,15,-15,15
```

## Speed

A frame is `cols × rows` rays. A 95 × 40 frame of the camel scene renders in about 10 ms in Bun on a laptop (`bun run bench`). What mattered most: `Math.sqrt` instead of `Math.hypot` in the length helpers (about three times faster), bounds so detailed shapes are only evaluated near them, a hit tolerance that grows with distance like a cell does, and skipping shadow rays on backdrops.

## License

MIT. Parts are adapted from pelican.ride, whose MIT notice is kept in `src/engine.ts` and in `LICENSE`. If you ship a bundle built from this code, keep `LICENSE` with it.
