// Car meshes (three.js): the shared car body with its lamps, the player view that carries the cockpit
// group and camera, and the views that copy physics state (car.js, traffic.js) onto meshes each frame.
// Views only read state.
import * as THREE from 'three';
import { CAR } from './car.js';
import { BODY_ORDER, bodyEuler } from './car-pose.js';

// AI car body colours; one is picked at random when a car's mesh is first made.
const COLORS = [0xc0392b, 0xecf0f1, 0x2c3e50, 0x7f8c8d, 0x16a085, 0xd35400, 0x8e44ad, 0xf1c40f, 0x1b1b1b];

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

// Camera eye before the cockpit model is attached (the box cockpit's seat; layout.json repeats it).
const DEFAULT_EYE = [-0.38, 1.22, -0.1];

/**
 * Player car seen from the driver's seat: the body mesh is hidden, the cockpit group (with the
 * camera) rides on it. The textured cockpit model (cockpit-model.js) joins through attach();
 * the driver sits on the RIGHT (car-local -x).
 */
export class PlayerCarView {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.PerspectiveCamera} camera put in the cockpit group at the default eye
   */
  constructor(scene, camera) {
    this.mesh = makeCarMesh();
    this.mesh.children.forEach(c => { c.visible = false; }); // body hidden in cockpit view
    this.cockpit = new THREE.Group();
    this.cockpit.name = 'cockpit';
    this.camera = camera;
    /** Eye in the cockpit frame; render.js adds the glance lean to it every frame. */
    this.eye = new THREE.Vector3().fromArray(DEFAULT_EYE);
    camera.position.copy(this.eye);
    camera.rotation.set(0, Math.PI, 0, 'YXZ');   // look toward +z (car front)
    this.cockpit.add(camera);
    this.model = null;
    /** Car position at the last sync, for the odometer's moved distance; null before the first frame. */
    this.lastXZ = null;
    this.mesh.add(this.cockpit);
    // Yaw first, then pitch about the car's own lateral axis, then roll about its long axis:
    // rotation.y stays the heading, rotation.x = -pitch raises the nose (verdict KLAIM 9, measured
    // with vendor three) and rotation.z = +roll raises the left side (car-pose.js).
    this.mesh.rotation.order = BODY_ORDER;
    scene.add(this.mesh);
  }

  /**
   * Add the loaded cockpit model and move the eye to its layout eye.
   * @param {import('./cockpit-model.js').CockpitModel} model
   */
  attach(model) {
    this.model = model;
    this.cockpit.add(model.group);
    this.eye.fromArray(model.layout.eye);
    this.camera.position.copy(this.eye);
  }

  /**
   * Copy the PlayerCar pose (x, y, z, h, pitch, roll) onto the meshes and pose the cockpit model, if any.
   * @param {object} car PlayerCar
   * @param {{clutch: number, brake: number, throttle: number}} pedals 0..1 each
   * @param {number} dt seconds since the last frame
   */
  sync(car, pedals, dt) {
    this.mesh.position.set(car.x, car.y, car.z);
    const e = bodyEuler(car);
    this.mesh.rotation.y = e.y;
    this.mesh.rotation.x = e.x;
    this.mesh.rotation.z = e.z;
    // Distance moved since the last sync: 0 on the first frame and on paused frames (the car stands still).
    const movedM = this.lastXZ ? Math.hypot(car.x - this.lastXZ.x, car.z - this.lastXZ.z) : 0;
    this.lastXZ = { x: car.x, z: car.z };
    this.model?.setPose({
      wheelDeg: car.wheelDeg || 0, speedMs: car.speed, rpm: car.drivetrain.rpm, gear: car.gear, pedals, movedM,
    }, dt);
  }
}

// One mesh per AI car, keyed by the car object in traffic.cars.
export class TrafficView {
  constructor(scene) {
    this.scene = scene;
    this.meshes = new Map();
  }

  /**
   * Add meshes for new cars, drop meshes of cars that left traffic.cars, copy pose and lamps. Map cars
   * (map-traffic.js) carry y, pitch and roll and are posed like the player body; roundabout cars
   * (traffic.js) have none and stay flat on y 0.
   */
  sync(traffic) {
    const alive = new Set(traffic.cars);
    for (const [c, mesh] of this.meshes) {
      if (!alive.has(c)) { this.scene.remove(mesh); this.meshes.delete(c); }
    }
    for (const c of traffic.cars) {
      let mesh = this.meshes.get(c);
      if (!mesh) {
        mesh = makeCarMesh(COLORS[(Math.random() * COLORS.length) | 0]);
        mesh.rotation.order = BODY_ORDER;
        this.scene.add(mesh);
        this.meshes.set(c, mesh);
      }
      mesh.position.set(c.x, c.y ?? 0, c.z);
      const e = bodyEuler({ h: c.h, pitch: c.pitch ?? 0, roll: c.roll ?? 0 });
      mesh.rotation.set(e.x, e.y, e.z);
      setLamps(mesh, c.lamps);
    }
  }
}
