// How much faster is Math.sqrt than Math.hypot in the length helpers?
// Renders the same 95 x 40 camel frame with each (render() only, no page), alternating,
// and prints the medians. Run: bun run bench
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const src = join(import.meta.dir, "../src");
const engine = readFileSync(join(src, "engine.ts"), "utf8");
const hypot = engine
  .replace("Math.sqrt(x * x + y * y);", "Math.hypot(x, y);")
  .replace("Math.sqrt(x * x + y * y + z * z);", "Math.hypot(x, y, z);");
if (hypot === engine) throw new Error("length helpers not found in engine.ts");
const load = async (name: string, code: string) => {
  const dir = mkdtempSync(join(tmpdir(), `ascii-sdf-${name}-`));
  writeFileSync(join(dir, "engine.ts"), code);
  copyFileSync(join(src, "camel-plow.ts"), join(dir, "camel-plow.ts"));
  const e = await import(join(dir, "engine.ts")), s = await import(join(dir, "camel-plow.ts"));
  const scene = s.camelPlow(), cam = s.camelCamera();
  return { text: () => e.toText(e.render(scene, cam, 95, 40, 5 / 3)), run: () => e.render(scene, cam, 95, 40, 5 / 3) };
};
const a = await load("sqrt", engine), b = await load("hypot", hypot);
if (a.text() !== b.text()) console.log("warning: the two outputs differ");
for (let i = 0; i < 6; i++) { a.run(); b.run(); }
const ta: number[] = [], tb: number[] = [];
for (let i = 0; i < 16; i++) {
  let t = performance.now(); a.run(); ta.push(performance.now() - t);
  t = performance.now(); b.run(); tb.push(performance.now() - t);
}
const med = (x: number[]) => x.sort((p, q) => p - q)[8].toFixed(1);
console.log(`95 x 40 camel frame, median of 16: Math.sqrt ${med(ta)} ms, Math.hypot ${med(tb)} ms`);
