---
name: ascii-scene
description: Builds a new 3D scene drawn in ASCII characters with the ascii-sdf engine (one ray per text cell, sphere-traced through a signed distance function, lit, outlined and coloured in a pre). Writes the scene's distance function, materials, camera and optional animation, checks that the distance function never oversteps, renders frames as text to look at, and iterates until the scene reads. Use when someone asks for an ASCII scene, a text-mode 3D animation, "draw X in ASCII", "make a scene like the camel plow" or "a pelican.ride style scene", or wants to change an existing ascii-sdf scene.
---

# Build an ascii-sdf scene

The engine lives in the ascii-sdf repo (`src/engine.ts`, `src/mount.ts`); `src/camel-plow.ts` is a full example: read it before writing a scene. If the project has no copy of the engine, get it from https://github.com/augusteo/ascii-sdf (MIT, keep the license notices).

```
- [ ] 1. Plan the scene
- [ ] 2. Write the scene module
- [ ] 3. Check it (step safety, look at the frame)
- [ ] 4. Tune until it reads; check the speed
- [ ] 5. Mount it on a page
```

## 1. Plan

Ask only if the subject is unclear. Decide: the hero object (what the camera looks at), 3 to 6 supporting things, paper (black on white) or night (`dark: true`, coloured), and whether it moves. Keep the hero big in frame: about 30 to 40 cells tall in a 95 x 40 frame. Small things vanish at this resolution: anything thinner than about one cell at its distance needs to be an overlay (projected points or lines), not a surface.

## 2. Write the scene module

Export a factory and a camera, `export function scene(): Scene` and `export const camera = (): Camera => ({...})`, in one file next to the engine. The scene object:

- `map(x, y, z, hit)`: return the distance from the point to the nearest surface, and set `hit.m` to that surface's material id. Build it from the engine's primitives (`sdSphere`, `sdBox`, `sdRoundBox`, `sdEllipsoid`, `sdCapsule`, `sdCylX`; an upright cylinder is `sdCylX(y, x, z, r, halfHeight)`, a tapered tower is `(len2(x, z) - r(y)) / Math.sqrt(1 + k * k)` for a radius that changes by k per unit of height, cut to its height with `Math.max` against a slab), joined with `Math.min` (hard union) or `smin(a, b, k)` (blended, for organic shapes). Transform the point, not the shape: `sdSphere(x - 1, y - 2, z, 0.5)` is a sphere at (1, 2, 0).
- `materials`: per id, `ramp`. Parts that must read apart in the text need different ramps, not only different colours: colour doesn't show in the text frame, and two ramps that pick the same characters look like one surface. Other options per material: (characters from least to most ink, e.g. `" .:-=+*#%@"`), optional `color` (a hex, gives six shades by brightness), `glow` (0 to 1, for lights and windows), `noEdge` (no outline: ground, snow, glow), `noShadow` (skip the shadow ray: cheap backgrounds).
- `light`: direction toward the light. `dark: true` and `background` for a night scene; `sky(dx, dy, dz)` returns `[char, class]` for rays that hit nothing (stars, moon); classes for sky and overlay colours are a material's shades, `` `m${id}s${0..5}` ``, so add a colour-only material (`{ ramp: "", color: "#fff3c4" }`) for each sky or particle colour. A moon or sun drawn by `sky()` is only visible if its direction falls inside the camera's view (pitch plus or minus half the field of view); point `light` roughly the same way so the shading agrees with it.
- Optional `update(t, dt)` to animate (keep randomness seeded: no `Math.random`), `overlays(put, t)` for particles and thin lines, `far` and `ceiling` so rays end early.

Distance rules, because a wrong one makes rays step through surfaces:
- Never return more than the true distance. `sdEllipsoid` already returns a safe lower bound. If you scale the point (`sdSphere(2 * x, 2 * y, 2 * z, 1)`), divide the result by the scale (here 2). If you bend or twist it, multiply by a factor below 1 and let the check confirm it; a fixed factor is a guess, not a guarantee.
- When an object repeats (a row of buildings, `x mod spacing`), check the neighbours on both sides too: the nearest copy is not always the one the point is in front of.
- Before a costly group, test a cheap bound (a box or sphere around the group) and skip the group when the bound is already farther than the current best distance. A bound must contain the whole group.
- A height field (waves, terrain), `y - h(x, z)`, overestimates on slopes: divide it by `Math.sqrt(1 + s * s)`, where s is the steepest slope of h.
- Set `hit.m` for the nearest part only; save materials in local variables and assign `hit.m` once at the end.

## 3. Check

From the folder that holds `src/engine.ts`:

```bash
bun <this skill>/scripts/check.ts src/<scene>.ts --box x0,x1,y0,y1,z0,z1 --html /tmp/frame.html
```

`--box` should cover the scene's extent, including anything below y = 0 (wave troughs). The check only looks at where random steps end, so a thin object that a step crosses completely can still hide a bug: if something thin flickers or vanishes in the frame, test steps toward it yourself. Write the HTML to a scratch folder, not into the project. It prints the step-safety result (it exits 1 and prints the worst point and material when a step lands inside a surface), the frame as text, the share of cells per material and the render time. Add `--scene name --camera name` if the exports have other names (the example: `--scene camelPlow --camera camelCamera`).

Any overstep is a bug in `map()`. The check names the material where the step started and the one it landed in; the faulty distance belongs to whatever the step should have stopped at, usually the one it landed in. Fix it before going on. Then read the text frame like a picture: can you tell what the hero is? If there's a browser, open the `--html` file to see colour. If the scene moves, add `--t 1,3,6` to print it at other times and check the motion.

## 4. Tune

Common fixes, in the order to try them:
- Hero unreadable: move the camera closer, make the hero bigger, give its parts different materials or colours, and make sure each part's silhouette shows against something farther away (outlines only appear on depth jumps).
- Too noisy (every cell dense): sparser ramps (start them with two or three spaces) for big flat surfaces, and fewer lit details.
- A big material at `<1%` or missing from the share list: it's hidden or out of frame (small parts can be missed by the sampling; look at the frame).
- A band of blank cells just below the horizon over a large flat surface: grazing rays run out of steps (the engine stops at 64). Draw the distant surface in `sky()` for rays heading slightly down (`dy < 0`) instead of raising `far`.
- Slow (over about 15 ms for 95 x 40): add bounds around groups, lower `far`, set `ceiling`, `noShadow` on backgrounds. On the page, `mount` slows the animation rather than freezing when a frame is slow.

Run the check again after every change.

## 5. Mount

Only when a page is wanted (the user asked for one, or the project already has one to put it on).

```ts
import { mount } from "./mount";
import { scene, camera } from "./my-scene";
mount(document.querySelector("pre")!, scene(), camera());
```

The `<pre>` needs a monospace font at `line-height: 1`, a width, and a height or `aspect-ratio` (or pass `{ rows: 40 }`). For a night scene, give the `<pre>` the scene's `background` colour. `mount` measures the font, adds the colour classes, animates while visible and lets the reader drag to orbit; `{ still: true }` renders once.
