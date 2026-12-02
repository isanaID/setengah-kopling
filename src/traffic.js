// AI traffic: path followers that keep left, give way to the right at roundabout entries, and follow at a gap.
import { buildPath, samplePath, ARMS, GEO, angDiff, wrapAngle, exitNumber } from './world.js';
import { makeCarMesh, setLamps } from './car.js';

const COLORS = [0xc0392b, 0xecf0f1, 0x2c3e50, 0x7f8c8d, 0x16a085, 0xd35400, 0x8e44ad, 0xf1c40f, 0x1b1b1b];
const PATHS = {};
const pathFor = (i, j) => (PATHS[`${i}-${j}`] ||= buildPath(i, j));

export class Traffic {
  constructor(scene) {
    this.scene = scene;
    this.cars = [];
    this.density = 0;
    this.time = 0;
  }

  setDensity(n, avoidArm = -1) {
    this.cars.forEach(c => this.scene.remove(c.mesh));
    this.cars = [];
    this.density = n;
    this.avoidArm = avoidArm;
    for (let k = 0; k < n; k++) this.spawn(true);
  }

  spawn(scatter) {
    let i = (Math.random() * 4) | 0;
    let j = (i + 1 + ((Math.random() * 3) | 0)) % 4;
    const path = pathFor(i, j);
    if (!scatter) {
      // Entry point at the far end of the arm must be clear
      const p0 = samplePath(path, 0);
      if (this.cars.some(o => Math.hypot(o.x - p0.x, o.z - p0.z) < 14)) return null;
    }
    const mesh = makeCarMesh(COLORS[(Math.random() * COLORS.length) | 0]);
    this.scene.add(mesh);
    let s = scatter ? Math.random() * path.length * 0.85 : 0;
    // Don't drop a car on top of the player's start lane
    if (scatter && i === this.avoidArm && s < path.giveWayDist) s = Math.random() * 60;
    const car = { mesh, path, s, v: 9, cruise: 11 + Math.random() * 3, id: Math.random(), exitNo: exitNumber(i, j) };
    // Spacing: avoid spawning inside another car
    for (const o of this.cars) {
      const p = samplePath(path, s), q = samplePath(o.path, o.s);
      if (Math.hypot(p.x - q.x, p.z - q.z) < 9) { car.s = Math.max(0, car.s - 15); }
    }
    this.cars.push(car);
    this.place(car);
    return car;
  }

  place(c) {
    const p = samplePath(c.path, c.s);
    c.x = p.x; c.z = p.z; c.h = p.h;
    c.mesh.position.set(p.x, 0, p.z);
    c.mesh.rotation.y = p.h;
  }

  onRing(c) { return c.s >= c.path.entryDist && c.s <= c.path.exitDist; }

  // Positions on the ring used for give-way decisions: other AI and the player
  ringOccupants(player) {
    const occ = [];
    for (const c of this.cars) if (this.onRing(c) || (c.s > c.path.giveWayDist + 2 && c.s < c.path.exitDist)) occ.push({ a: wrapAngle(Math.atan2(c.z, c.x)), v: c.v, ref: c });
    if (player) {
      const r = Math.hypot(player.x, player.z);
      if (r > GEO.islandR - 0.5 && r < GEO.ringOuterR + 0.5 && player.speed > 0.5) occ.push({ a: wrapAngle(Math.atan2(player.z, player.x)), v: player.speed, ref: player });
    }
    return occ;
  }

  update(dt, player) {
    this.time += dt;
    const occ = this.ringOccupants(player);
    const all = [...this.cars.map(c => ({ x: c.x, z: c.z, ref: c })), { x: player.x, z: player.z, ref: player }];

    for (const c of this.cars) {
      const ring = this.onRing(c);
      let target = ring ? 7.5 : c.cruise;
      // Slow on approach to the ring
      const toGW = c.path.giveWayDist - c.s;
      if (toGW > 0 && toGW < 40) target = Math.min(target, 4 + toGW * 0.25);

      // Give way to traffic from the right (already circulating, coming from smaller angles)
      if (toGW > -1 && toGW < 14) {
        const aE = c.path.aEnter;
        const blocked = occ.some(o => o.ref !== c && o.v > 0.5 && (() => { const d = angDiff(aE, o.a); return d > -0.25 && d < 1.25; })());
        if (blocked) target = Math.min(target, Math.max(0, (toGW - 1.5) * 0.9));
      }

      // Car following: anything in a narrow cone ahead
      const fx = Math.sin(c.h), fz = Math.cos(c.h);
      for (const o of all) {
        if (o.ref === c) continue;
        const rx = o.x - c.x, rz = o.z - c.z;
        const along = rx * fx + rz * fz;
        const lat = Math.abs(rx * fz - rz * fx);
        if (along > 0 && along < 25 && lat < 2.2) target = Math.min(target, Math.max(0, (along - 6.5) * 0.7));
      }

      const acc = target > c.v ? 2.2 : -6.5;
      c.v = Math.max(0, c.v + acc * dt);
      if (Math.abs(target - c.v) < 0.1) c.v = target;
      c.braking = acc < 0 && c.v > 0.2 || c.v < 0.05;
      c.s += c.v * dt;
      this.place(c);

      // UK signalling: left for 1st exit on approach; right for 3rd exit on approach; left after passing the exit before yours
      const blink = (this.time * 2.5) % 1 < 0.5;
      let left = false, right = false;
      const approaching = toGW > 0 && toGW < 50;
      if (approaching) { left = c.exitNo === 1; right = c.exitNo >= 3; }
      if (ring) {
        const remaining = c.path.exitDist - c.s;
        if (remaining < 16) left = true; else right = c.exitNo >= 3;
      }
      setLamps(c.mesh, { braking: c.braking, left: left && blink, right: right && blink });

      if (c.s >= c.path.length - 1) { this.scene.remove(c.mesh); c.dead = true; }
    }
    if (this.cars.some(c => c.dead)) this.cars = this.cars.filter(c => !c.dead);
    if (this.cars.length < this.density) this.spawn(false); // at most one per frame; retries if blocked
  }
}
