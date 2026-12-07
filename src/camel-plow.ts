/**
 * A camel driving a snow plow down a New York street at night, as a scene for engine.ts.
 * The plow stays at the origin facing +x; the street scrolls past it.
 */
import {
  type Camera, type Scene, type Vec3,
  sdBox, sdRoundBox, sdEllipsoid, sdCapsule, sdCylX, sdSphere, smin, len2, len3,
} from "./engine";

// Material ids.
const ROAD = 0, SNOW = 1, TRUCK = 2, BLADE = 3, WHEEL = 4, CAMEL = 5, BUILDING = 6,
  WIN_WARM = 7, TAXI = 8, HAT = 9, WIN_BLUE = 10, WIN_DARK = 11, NEON_PINK = 12,
  NEON_CYAN = 13, LAMP = 14, POLE = 15, LIT_SNOW = 16, BEACON = 17, HEADLIGHT = 18,
  STAR = 19, MOON = 20, SKYLINE = 21, TRIM = 22, SIG_RED = 23, SIG_GREEN = 24, GLINT = 25, CHASSIS = 26;

export interface CamelPlow extends Scene {
  speed: number; // street units per second
  honk: number; // seconds since the last honk (for the bounce)
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const hash2 = (a: number, b: number) => hash(a * 57.3 + b * 113.1);

const BLOCK = 7; // street units per building
const LAMP_Z = -4.4; // street lamps stand on the far kerb
const moon = (() => { const v: Vec3 = [-1, 0.2, -0.42]; const l = len3(...v); return v.map((x) => x / l) as Vec3; })();

/** Distance to the snow plow, in plow space. */
function plow(x: number, y: number, z: number, h: { m: number }, bob: number, flash: boolean) {
  y -= bob;
  // Chassis and salt hopper.
  let d = sdRoundBox(x, y - 0.8, z, 2.0, 0.3, 0.85, 0.08);
  let m = CHASSIS;
  const hopper = sdRoundBox(x + 1.2, y - 1.55, z, 0.7, 0.5, 0.8, 0.06);
  if (hopper < d) { d = hopper; m = TRUCK; }
  // Open cab: a tub with the inside carved out, and a windscreen frame.
  const tub = Math.max(sdBox(x - 0.45, y - 1.35, z, 0.7, 0.3, 0.8), -sdBox(x - 0.45, y - 1.6, z, 0.6, 0.4, 0.7));
  if (tub < d) { d = tub; m = TRUCK; }
  const screen = Math.max(sdBox(x - 1.1, y - 1.95, z, 0.03, 0.32, 0.78), -sdBox(x - 1.1, y - 1.95, z, 0.1, 0.24, 0.68));
  if (screen < d) { d = screen; m = CHASSIS; }
  // Beacon on the hopper, flashing.
  const beacon = sdSphere(x + 1.2, y - 2.15, z, 0.14);
  if (beacon < d) { d = beacon; m = flash ? BEACON : TRUCK; }
  // Headlights on the front of the chassis.
  for (const hz of [-0.6, 0.6]) {
    const hl = sdSphere(x - 2.02, y - 0.95, z - hz, 0.13);
    if (hl < d) { d = hl; m = HEADLIGHT; }
  }

  // Wheels: cylinders along z.
  for (const wx of [-1.3, 1.3]) for (const wz of [-0.85, 0.85]) {
    const w = sdCylX(z - wz, y - 0.5, x - wx, 0.5, 0.18);
    if (w < d) { d = w; m = WHEEL; }
  }

  // Blade: a plate angled 25 degrees, plus two arms.
  const ca = Math.cos(0.44), sa = Math.sin(0.44);
  const bx = x - 2.55, bz = z;
  const rx = ca * bx - sa * bz, rz = sa * bx + ca * bz;
  let blade = sdBox(rx, y - 0.55, rz, 0.06, 0.42, 1.35);
  blade = Math.min(blade, sdCapsule(x, y, z, 2.0, 0.6, 0.45, 2.45, 0.6, 0.45, 0.06));
  blade = Math.min(blade, sdCapsule(x, y, z, 2.0, 0.6, -0.45, 2.6, 0.6, -0.45, 0.06));
  if (blade < d) { d = blade; m = BLADE; }

  // The camel, sitting in the cab: body, two humps, neck, head, snout, ears, front legs.
  let c = sdEllipsoid(x - 0.05, y - 1.8, z, 0.7, 0.42, 0.45);
  c = smin(c, sdSphere(x + 0.05, y - 2.25, z, 0.3), 0.3);
  c = smin(c, sdSphere(x + 0.62, y - 2.2, z, 0.28), 0.3);
  c = smin(c, sdCapsule(x, y, z, 0.55, 2.0, 0, 1.0, 3.05, 0, 0.16), 0.2);
  c = smin(c, sdEllipsoid(x - 1.22, y - 3.15, z, 0.36, 0.19, 0.17), 0.12);
  c = smin(c, sdEllipsoid(x - 1.55, y - 3.05, z, 0.2, 0.14, 0.13), 0.08);
  c = Math.min(c, sdCapsule(x, y, z, 1.0, 3.3, 0.1, 0.92, 3.45, 0.15, 0.045));
  c = Math.min(c, sdCapsule(x, y, z, 1.0, 3.3, -0.1, 0.92, 3.45, -0.15, 0.045));
  c = Math.min(c, sdCapsule(x, y, z, 0.5, 1.75, 0.25, 0.92, 1.9, 0.27, 0.08));
  c = Math.min(c, sdCapsule(x, y, z, 0.5, 1.75, -0.25, 0.92, 1.9, -0.27, 0.08));
  if (c < d) { d = c; m = CAMEL; }
  // Steering wheel, and a red bobble hat with a white bobble.
  const wheel = len2(len2(y - 1.9, z) - 0.25, x - 0.98) - 0.03;
  if (wheel < d) { d = wheel; m = TRUCK; }
  const hat = Math.max(sdSphere(x - 1.12, y - 3.28, z, 0.19), -(y - 3.28));
  if (hat < d) { d = hat; m = HAT; }
  const bobble = sdSphere(x - 1.12, y - 3.52, z, 0.08);
  if (bobble < d) { d = bobble; m = SNOW; }

  h.m = m;
  return d;
}

/** A far-side building's height, or 0 for a cross street. */
function height(n: number, side: number) {
  if (side === 0 && ((n % 4) + 4) % 4 === 0) return 0;
  return side === 0 ? 4 + 6 * hash(n * 2) : 6 + 8 * hash(n * 2 + 1);
}

export function camelPlow(): CamelPlow {
  let scroll = 0, bob = 0, flash = true, time = 0;
  const flakes: Vec3[] = Array.from({ length: 260 }, (_, i) => [
    (hash(i) - 0.5) * 30, hash(i + 99) * 10, (hash(i + 7) - 0.5) * 22,
  ]);
  const spray: { p: Vec3; v: Vec3; age: number }[] = [];
  let seed = 7;
  const rnd = () => hash(seed++); // repeatable, so two runs draw the same frames

  const scene: CamelPlow = {
    speed: 3,
    honk: 9,
    dark: true,
    background: "#0b1530",
    light: [0.45, 0.75, 0.6], // moonlight, from behind the camera
    far: 45,
    ceiling: 14.5,
    materials: {
      [ROAD]: { ramp: "   ...::-=", color: "#6f80a3", noEdge: true },
      [SNOW]: { ramp: "   .....:-", color: "#eef4ff", noEdge: true },
      [LIT_SNOW]: { ramp: "   ..::--=", color: "#ffd27a", noEdge: true, glow: 0.4 },
      [TRUCK]: { ramp: " ..:-=+*#%", color: "#ff8a1f" },
      [CHASSIS]: { ramp: " ..:-=+*#%", color: "#9aa6c0" },
      [BLADE]: { ramp: " .:-=+*#%@", color: "#ffd23f" },
      [WHEEL]: { ramp: " .:-=+*##%", color: "#8d98b0" },
      [CAMEL]: { ramp: " .,:;ox%#@", color: "#e6ad6c" },
      [HAT]: { ramp: " .:oO0@@@@", color: "#ff4d4d" },
      [BUILDING]: { ramp: "     ...::", color: "#dfe6f3", noShadow: true },
      [TRIM]: { ramp: " .:-==+**#", color: "#dfe6f3", noShadow: true, noEdge: true },
      [WIN_WARM]: { ramp: " .:-=+*#%@", color: "#ffc857", noEdge: true, noShadow: true, glow: 0.8 },
      [WIN_BLUE]: { ramp: " .:-=+*#%@", color: "#7fd3ff", noEdge: true, noShadow: true, glow: 0.7 },
      [WIN_DARK]: { ramp: " ..::::::", color: "#3d4b6b", noEdge: true, noShadow: true },
      [NEON_PINK]: { ramp: " .:-=+*#%@", color: "#ff5fb0", glow: 0.95, noShadow: true },
      [NEON_CYAN]: { ramp: " .:-=+*#%@", color: "#4ff0e0", glow: 0.95, noShadow: true },
      [LAMP]: { ramp: " .:-=+*#@@", color: "#fff1b8", glow: 1, noShadow: true },
      [POLE]: { ramp: " .:-=+*#%@", color: "#7d8aa8", noShadow: true },
      [BEACON]: { ramp: " .:-=+*#@@", color: "#ffb000", glow: 1 },
      [HEADLIGHT]: { ramp: " .:-=+*#@@", color: "#fff6d0", glow: 1 },
      [SIG_RED]: { ramp: " .:-=+*#@@", color: "#ff3b3b", glow: 1, noShadow: true },
      [SIG_GREEN]: { ramp: " .:-=+*#@@", color: "#3dff8a", glow: 1, noShadow: true },
      [GLINT]: { ramp: "   ..::**+", color: "#ffffff", noEdge: true, glow: 0.7 },
      [TAXI]: { ramp: " .:-=+*#%@", color: "#ffd400" },
      // Not surfaces: colours for the sky.
      [STAR]: { ramp: "", color: "#ffffff" },
      [MOON]: { ramp: "", color: "#fff3c4" },
      [SKYLINE]: { ramp: "", color: "#3a4c78" },
    },

    sky(dx, dy, dz) {
      // The moon, with a faint halo.
      const a = dx * moon[0] + dy * moon[1] + dz * moon[2];
      if (a > 0.9999) return ["@", `m${MOON}s5`];
      if (a > 0.99975) return ["O", `m${MOON}s4`];
      if (a > 0.9995) return [".", `m${MOON}s1`];
      // A far skyline: a step profile by direction, with a few lit windows.
      const az = Math.atan2(dz, dx);
      const col = Math.floor(az * 45);
      const top = 0.02 + 0.13 * hash(col) * hash(col + 0.5);
      if (dy < top) {
        // Dark towers: no stars, a few lit windows, a roof line.
        if (dy > top - 0.006) return ["_", `m${SKYLINE}s5`];
        if (hash2(Math.floor(az * 220), Math.floor(dy * 160)) > 0.93) return [".", `m${WIN_WARM}s2`];
        return;
      }
      // Stars, thinning toward the glow of the city.
      const sh = hash2(Math.floor(az * 260), Math.floor(dy * 130));
      if (sh > 0.995 - dy * 0.02) return [sh > 0.998 ? "*" : sh > 0.997 ? "+" : ".", `m${STAR}s${sh > 0.998 ? 5 : 3}`];
    },

    map(x, y, z, h) {
      const wx = x + scroll; // street-space x

      // Street, with snowbanks along both kerbs and a raised pavement.
      const bankZ = Math.abs(z) - 3.6;
      const bankH = bankZ * bankZ > 5 ? 0 : 0.55 * Math.exp(-bankZ * bankZ * 1.6) * (0.8 + 0.3 * Math.sin(wx * 1.3) * Math.sin(wx * 0.37));
      // Away from the banks the street is flat and its distance is exact; over the
      // banks it is only roughly right, so step more carefully there.
      const kerb = Math.max(y - 0.15, 4.2 - Math.abs(z)); // the pavement, 0.15 high
      let d = Math.min(y - bankH, kerb) * (bankH ? 0.8 : 1);
      let m = SNOW;
      if (bankH < 0.08) {
        // The plow has cleared a track behind it; the snow ahead is untouched.
        if (Math.abs(z) < 1.45 && x < 2.6) m = ROAD;
        // Headlights throw a pool ahead of the blade; lamps throw pools on the far side.
        const ahead = x - 2.8;
        if (ahead > 0 && ahead < 5 && Math.abs(z) < 0.7 + ahead * 0.35) m = LIT_SNOW;
        const lx = wx - Math.round((wx - BLOCK / 2) / BLOCK) * BLOCK - BLOCK / 2;
        if (lx * lx + (z - LAMP_Z - 0.9) ** 2 < 3.2) m = LIT_SNOW;
        // A few crystals catch the light.
        else if (m === SNOW && hash2(Math.floor(wx * 4), Math.floor(z * 4)) > 0.985) m = GLINT;
      }

      // Buildings: one block every 7 units on each side, heights from a hash.
      // Check this block and both neighbours, on both sides of the street: a taller
      // building next door, or across the street, can be nearer than the one in front,
      // and missing it would let a step pass through it. Skip a side when nothing on it
      // can be nearer than what we already have: the fronts stand 7.5 from the middle of
      // the street, the far side's neon signs stick out to 6.95, and nothing is taller than 14.
      const c0 = Math.floor(wx / BLOCK + 0.5);
      let b = Infinity, cell = c0, lx = 0, top = 0, side = 0, bz = 0;
      let sign = Infinity, signCell = 0;
      for (const sd of [0, 1]) {
        const zz = sd ? z : -z; // how far toward this side's buildings
        if (Math.max((sd ? 7.5 : 6.95) - zz, y - 14) >= d) continue;
        for (let n = c0 - 1; n <= c0 + 1; n++) {
          const nh = height(n, sd);
          if (!nh) continue;
          const nx = wx - n * BLOCK;
          const nb = sdBox(nx, y - nh / 2, zz - 11, 3.3, nh / 2, 3.5);
          if (nb < b) { b = nb; cell = n; lx = nx; top = nh; side = sd; bz = zz - 11; }
          // A neon sign hangs off every other far-side building.
          if (!sd && hash(n * 5 + 1) > 0.45) {
            const sg = sdBox(nx - 2.3, y - 3.6, z + 7.25, 0.12, 1.1, 0.3);
            if (sg < sign) { sign = sg; signCell = n; }
          }
        }
      }
      if (sign < d && sign < b) {
        d = sign;
        // It flickers off now and then.
        m = hash(Math.floor(time * 8) + signCell) > 0.06 ? (hash(signCell) > 0.5 ? NEON_PINK : NEON_CYAN) : POLE;
      } else if (b < d) {
        d = b; m = BUILDING;
        // Windows on the street face: lit warm, lit blue (a television) or dark.
        if (bz < -3.4 && y > 0.8 && y < top - 0.4) {
          const fx = lx - Math.round(lx / 1.6) * 1.6, fy = ((y - 0.8) % 1.8) - 0.9;
          if (Math.abs(fy) > 0.8) m = TRIM; // a ledge between floors
          else if (Math.abs(fx) < 0.38 && Math.abs(fy) < 0.5) {
            const w = hash(Math.round(lx / 1.6) + cell * 13 + Math.floor(y / 1.8) * 7 + side * 3);
            m = w > 0.55 ? WIN_WARM : w > 0.42 ? WIN_BLUE : WIN_DARK;
          }
        }
      }

      // Street lamps on the far kerb, between buildings: pole, arm, glowing head.
      const lampX = wx - Math.round((wx - BLOCK / 2) / BLOCK) * BLOCK - BLOCK / 2;
      const lampBox = sdBox(lampX, y - 1.8, z - LAMP_Z - 0.4, 0.4, 1.9, 0.8); // cheap bound first
      if (lampBox < d) {
        let pole = sdCapsule(lampX, y, z, 0, 0, LAMP_Z, 0, 3.3, LAMP_Z, 0.08);
        pole = Math.min(pole, sdCapsule(lampX, y, z, 0, 3.3, LAMP_Z, 0, 3.4, LAMP_Z + 0.8, 0.06));
        if (pole < d) { d = pole; m = POLE; }
        const head = sdEllipsoid(lampX, y - 3.3, z - LAMP_Z - 0.9, 0.18, 0.1, 0.25);
        if (head < d) { d = head; m = LAMP; }
        // At a cross street the pole also carries a traffic light, red or green.
        const corner = Math.round((wx - BLOCK / 2) / BLOCK);
        if (height(corner + 1, 0) === 0 || height(corner, 0) === 0) {
          const box = sdBox(lampX, y - 2.5, z - LAMP_Z - 0.18, 0.16, 0.42, 0.1);
          if (box < d) { d = box; m = POLE; }
          const red = (time + corner * 3) % 8 < 4;
          for (const [ly, lit] of [[2.75, red], [2.25, !red]] as [number, boolean][]) {
            const bulb = sdSphere(lampX, y - ly, z - LAMP_Z - 0.3, 0.12);
            if (bulb < d) { d = bulb; m = lit ? (ly > 2.5 ? SIG_RED : SIG_GREEN) : POLE; }
          }
        }
      }

      // A taxi parked under the snow every 21 units, on the near side.
      const tc = Math.floor(wx / 21 + 0.5);
      const tx = wx - tc * 21 - 3, tz = z + 2.6;
      const taxiBox = sdBox(tx, y - 0.7, tz, 1.3, 0.7, 0.8); // cheap bound first
      if (taxiBox < d) {
        let taxi = sdRoundBox(tx, y - 0.55, tz, 1.1, 0.3, 0.55, 0.12);
        taxi = Math.min(taxi, sdRoundBox(tx + 0.1, y - 0.95, tz, 0.6, 0.22, 0.5, 0.1));
        if (taxi < d) { d = taxi; m = TAXI; }
        const lid = sdEllipsoid(tx + 0.1, y - 1.2, tz, 0.75, 0.16, 0.55);
        if (lid < d) { d = lid; m = SNOW; }
      }

      // The pile the blade pushes ahead of it.
      const pile = sdEllipsoid(x - 3.05, y - 0.1, z + 0.5, 0.45, 0.4, 1.2);
      if (pile < d) { d = pile; m = SNOW; }

      // Bounding sphere: only evaluate the plow and camel when the point is near them.
      const near = sdSphere(x - 0.6, y - 1.7, z, 3.5);
      h.m = m; // the street's material, unless the plow turns out nearer
      if (near < d) {
        const p = near > 0.3 ? near : plow(x, y, z, h, bob, flash);
        if (p < d) return p;
        h.m = m; // plow() wrote its own material; put the street's back
      }
      return d;
    },

    update(t, dt) {
      time = t;
      scroll += scene.speed * dt;
      scene.honk += dt;
      flash = (t * 2) % 1 < 0.5;
      bob = 0.03 * Math.sin(t * 9 * Math.max(0.3, scene.speed / 3)) + (scene.honk < 0.5 ? 0.15 * Math.sin(scene.honk * Math.PI * 2) ** 2 : 0);
      for (const f of flakes) {
        f[1] -= dt * (1 + hash(f[0]) * 0.5);
        f[0] -= scene.speed * dt;
        if (f[1] < 0) f[1] += 10;
        if (f[0] < -15) f[0] += 30;
      }
      // Snow thrown off the blade's trailing end.
      if (scene.speed > 0.2 && rnd() < scene.speed * dt * 6) {
        spray.push({ p: [2.9, 0.6, -1.4], v: [scene.speed * 0.2, 2 + rnd() * 2, -2 - rnd() * 2], age: 0 });
      }
      for (const s of spray) {
        s.age += dt;
        s.v[1] -= 9 * dt;
        s.p[0] += (s.v[0] - scene.speed) * dt; s.p[1] += s.v[1] * dt; s.p[2] += s.v[2] * dt;
      }
      while (spray.length && (spray[0].p[1] < 0 || spray[0].age > 2)) spray.shift();
    },

    overlays(put) {
      for (const f of flakes) put(f, Math.abs(f[2]) < 6 ? "*" : ".", `m${STAR}s${Math.abs(f[2]) < 6 ? 5 : 2}`);
      for (const s of spray) put(s.p, s.age < 0.3 ? "o" : ".", `m${SNOW}s5`);
    },
  };
  return scene;
}

export const camelCamera = (): Camera => ({
  target: [0.9, 1.8, 0],
  yaw: 0.8,
  pitch: 0.14,
  dist: 6.8,
  fov: 0.75,
});
