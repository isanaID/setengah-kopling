// Player car: right-hand-drive cockpit + kinematic bicycle model with a grip limit.
import * as THREE from 'three';
import { Drivetrain } from './drivetrain.js';
import { heightAt, pitchAt } from './hills.js';

export const CAR = {
  wheelbase: 2.65,
  steerRatio: 15,         // steering-wheel degrees per road-wheel degree
  maxGripLat: 7.5,        // m/s^2 lateral before the model saturates (understeer)
  length: 4.3, width: 1.8,
};

export function makeCarMesh(color = 0x2b5fae) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(CAR.width, 0.7, CAR.length), new THREE.MeshLambertMaterial({ color }));
  body.position.y = 0.6; g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(CAR.width * 0.86, 0.55, CAR.length * 0.5), new THREE.MeshLambertMaterial({ color: 0x1d2630 }));
  cabin.position.set(0, 1.2, -0.2); g.add(cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.25, 12);
  const wheelMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
  for (const [x, z] of [[0.85, 1.35], [-0.85, 1.35], [0.85, -1.35], [-0.85, -1.35]]) {
    const w = new THREE.Mesh(wheelGeo, wheelMat); w.rotation.z = Math.PI / 2; w.position.set(x, 0.33, z); g.add(w);
  }
  // Lights: front white, rear red, indicators (orange) at the four corners
  const lamp = (c, x, z, w = 0.35) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.15, 0.05), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, 0.75, z); g.add(m); return m; };
  lamp(0xfff8dd, 0.55, CAR.length / 2); lamp(0xfff8dd, -0.55, CAR.length / 2);
  g.userData.brake = [lamp(0x550000, 0.6, -CAR.length / 2), lamp(0x550000, -0.6, -CAR.length / 2)];
  const indMat = () => new THREE.MeshBasicMaterial({ color: 0x553300 });
  const ind = (x, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.06), indMat()); m.position.set(x, 0.75, z); g.add(m); return m; };
  // Car-local left is +x (front is +z)
  g.userData.indL = [ind(0.85, CAR.length / 2), ind(0.85, -CAR.length / 2)];
  g.userData.indR = [ind(-0.85, CAR.length / 2), ind(-0.85, -CAR.length / 2)];
  return g;
}

export function setLamps(mesh, { braking, left, right }) {
  const u = mesh.userData;
  u.brake?.forEach(m => m.material.color.setHex(braking ? 0xff2020 : 0x550000));
  u.indL?.forEach(m => m.material.color.setHex(left ? 0xffa000 : 0x553300));
  u.indR?.forEach(m => m.material.color.setHex(right ? 0xffa000 : 0x553300));
}

// Cockpit for the player: driver sits on the RIGHT (car-local -x).
export function makeCockpit(camera) {
  const g = new THREE.Group();
  const seatX = -0.38;
  camera.position.set(seatX, 1.22, -0.1);
  camera.rotation.set(0, Math.PI, 0);   // look toward +z (car front)
  g.add(camera);

  const dashMat = new THREE.MeshLambertMaterial({ color: 0x23272d });
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.2, 0.55), dashMat);
  dash.position.set(0, 0.86, 1.0); g.add(dash);
  const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.2), dashMat);
  binnacle.position.set(seatX, 0.98, 0.85); g.add(binnacle);
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 1.4), new THREE.MeshLambertMaterial({ color: 0x2b5fae }));
  hood.position.set(0, 0.84, 1.95); hood.rotation.x = 0.05; g.add(hood);
  // A-pillars and roof edge
  const pillarMat = new THREE.MeshLambertMaterial({ color: 0x15181c });
  for (const x of [0.82, -0.82]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.75, 0.08), pillarMat);
    p.position.set(x, 1.38, 0.95); p.rotation.x = -0.55; g.add(p);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 0.15), pillarMat);
  roof.position.set(0, 1.76, 0.55); g.add(roof);
  // Rear-view mirror housing (visual only)
  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.03), pillarMat);
  mirror.position.set(0, 1.6, 0.75); g.add(mirror);

  // Steering wheel in front of the right-hand seat
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(seatX, 0.9, 0.5);
  wheelPivot.rotation.x = -0.45;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 8, 32), new THREE.MeshLambertMaterial({ color: 0x0d0d0d }));
  const wheelSpin = new THREE.Group();
  wheelSpin.add(rim);
  const spokeMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
  for (const ang of [0, Math.PI * 2 / 3, Math.PI * 4 / 3]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.02), spokeMat);
    s.position.set(Math.sin(ang) * 0.09, -Math.cos(ang) * 0.09, 0); s.rotation.z = ang; wheelSpin.add(s);
  }
  const marker = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.03), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  marker.position.set(0, 0.18, 0); wheelSpin.add(marker);
  wheelPivot.add(wheelSpin);
  g.add(wheelPivot);
  g.userData.wheelSpin = wheelSpin;
  return g;
}

export class PlayerCar {
  constructor(scene, camera) {
    this.mesh = makeCarMesh();
    this.mesh.children.forEach(c => { c.visible = false; }); // body hidden in cockpit view
    this.cockpit = makeCockpit(camera);
    this.mesh.add(this.cockpit);
    // Yaw first, then pitch about the car's own lateral axis: rotation.y stays the heading and
    // rotation.x = -pitch raises the nose (verdict KLAIM 9, measured with vendor three).
    this.mesh.rotation.order = 'YXZ';
    this.pitch = 0;          // rad, + = nose up; set in sync()
    scene.add(this.mesh);
    this.drivetrain = new Drivetrain();   // engine, clutch, gearbox, forward speed
    this.reset(0, 0, 0);
  }

  reset(x, z, h) {
    this.x = x; this.z = z; this.h = h;
    this.v = 0;              // signed m/s along heading
    this.yawRate = 0;
    this.latAccel = 0;
    this.slip = 0;           // 0..1 how far past grip
    this.roadWheel = 0;      // radians
    this.drivetrain.reset(); // engine running at idle, neutral
    this.sync();
  }

  /** Selected gear: 'N' | 1..6 | 'R' (owned by the drivetrain). */
  get gear() { return this.drivetrain.gear; }

  get forward() { return { x: Math.sin(this.h), z: Math.cos(this.h) }; }
  get speed() { return Math.abs(this.v); }

  // input: steer -1..1 (+ = right), throttle 0..1, brake 0..1, clutch 0..1|null (auto), handbrake, wheelRangeDeg
  update(dt, input, surfaceDrag = 0) {
    const wheelDeg = input.steer * input.wheelRangeDeg / 2;
    this.wheelDeg = wheelDeg;
    this.roadWheel = THREE.MathUtils.degToRad(wheelDeg / CAR.steerRatio);

    // Longitudinal speed comes from the drivetrain (engine, clutch, gears, brakes, drag, slope)
    const slope = pitchAt(this.x, this.z, this.h, CAR.wheelbase);
    this.v = this.drivetrain.step(dt, { ...input, v: this.v, surfaceDrag, slope });

    // Bicycle-model yaw rate, saturated by lateral grip
    let yaw = -(this.v / CAR.wheelbase) * Math.tan(this.roadWheel);
    const lat = Math.abs(this.v * yaw);
    this.slip = 0;
    if (lat > CAR.maxGripLat) { this.slip = Math.min(1, (lat - CAR.maxGripLat) / CAR.maxGripLat); yaw *= CAR.maxGripLat / lat; }
    this.yawRate = yaw;
    this.latAccel = this.v * yaw;
    this.h += yaw * dt;
    this.x += Math.sin(this.h) * this.v * dt;
    this.z += Math.cos(this.h) * this.v * dt;
    this.sync();
  }

  sync() {
    // Ride height = mean road height under the front and rear axles; pitch from the same pair.
    const half = CAR.wheelbase / 2;
    const fx = Math.sin(this.h) * half, fz = Math.cos(this.h) * half;
    const y = (heightAt(this.x + fx, this.z + fz) + heightAt(this.x - fx, this.z - fz)) / 2;
    this.pitch = pitchAt(this.x, this.z, this.h, CAR.wheelbase);
    this.mesh.position.set(this.x, y, this.z);
    this.mesh.rotation.y = this.h;
    this.mesh.rotation.x = -this.pitch;
    const w = this.cockpit.userData.wheelSpin;
    // Rotate the rim: +steer (right) turns the wheel clockwise as seen by the driver
    if (w) w.rotation.z = THREE.MathUtils.degToRad(this.wheelDeg || 0);
  }
}
