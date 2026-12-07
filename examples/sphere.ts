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
