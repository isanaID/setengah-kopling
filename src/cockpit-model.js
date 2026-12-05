// Textured cockpit (three.js): loads assets/cockpit/ (layout.json and six glb files, all in the car
// frame with no node transforms), hangs the wheel, lever and pedals on hinges, and poses them from the
// car state each frame. The maths without three.js lives in cockpit-pose.js and cockpit-rig.js.
//
// Spec §7.6: the env map goes on every cockpit material (never scene.environment), and every cockpit
// mesh casts and receives the cabin shadow. Spec §7.8: on any load failure the promise rejects and
// there is no box fallback.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { validateLayout, leverTilt, leverStep, pedalAngle, speedoAngle, rpmAngle } from './cockpit-pose.js';
import { HOOD_MATERIAL, HOOD_ENV_INTENSITY, bendBoot, poseMoved, checkBoot, loadError, nodeNotFound } from './cockpit-rig.js';
import { makeDial } from './cockpit-dials.js';
import { ODO_START_KM, odoStep } from './dial-face.js';
import { PARAMS } from './drivetrain.js';

const COCKPIT_FILE = 'cockpit.glb';
/** Input pedal key → layout part. */
const PEDALS = [['clutch', 'pedalClutch'], ['brake', 'pedalBrake'], ['throttle', 'pedalGas']];
/** Layout parts that hang on a hinge, in load order after cockpit.glb. */
const HINGED = ['wheel', 'lever', 'pedalClutch', 'pedalBrake', 'pedalGas'];

/**
 * @typedef {{ wheelDeg: number, speedMs: number, rpm: number, gear: 'N'|1|2|3|4|5|6|'R',
 *   pedals: { clutch: number, brake: number, throttle: number },
 *   movedM?: number }} CockpitState movedM is the distance the car moved since the last frame (m), for the odometer
 * @typedef {{ group: THREE.Group, layout: object, hinges: Record<string, THREE.Group>,
 *   dialAngles: { speedo: number, rpm: number }, odometerKm: number,
 *   setPose: (state: CockpitState, dt: number) => void }} CockpitModel odometerKm can be set (QA) and read
 */

/** Fetch layout.json and check it, including the boot block validateLayout leaves out. */
async function fetchLayout(baseUrl) {
  try {
    const res = await fetch(baseUrl + 'layout.json');
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
    const layout = validateLayout(await res.json());
    checkBoot(layout);
    return layout;
  } catch (e) {
    throw loadError('layout.json', e);
  }
}

/** Load the glb files in parallel; resolves to their scenes in the same order. */
function loadScenes(baseUrl, files) {
  const loader = new GLTFLoader();
  return Promise.all(files.map((file) =>
    loader.loadAsync(baseUrl + file).then((gltf) => gltf.scene, (e) => { throw loadError(file, e); })));
}

/** Shadows and env map on every mesh; the hood alone gets a lower env intensity (Ruling 23). */
function prepareMeshes(root, envMap) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    for (const m of [].concat(o.material)) {
      m.envMap = envMap;
      if (m.name === HOOD_MATERIAL) m.envMapIntensity = HOOD_ENV_INTENSITY;
      m.needsUpdate = true;
    }
  });
}

/** Hinge at `pivot` holding `scene` at −pivot, so the geometry stays where it was modelled. */
function makeHinge(scene, pivot, name) {
  const hinge = new THREE.Group();
  hinge.name = name;
  hinge.position.fromArray(pivot);
  const inner = new THREE.Group();
  inner.position.fromArray(pivot).negate();
  inner.add(scene);
  hinge.add(inner);
  return hinge;
}

/** Copy xyz of a buffer attribute (plain or interleaved) into a new Float32Array. */
function readXYZ(attr) {
  const out = new Float32Array(attr.count * 3);
  for (let i = 0; i < attr.count; i++) {
    out[i * 3] = attr.getX(i); out[i * 3 + 1] = attr.getY(i); out[i * 3 + 2] = attr.getZ(i);
  }
  return out;
}

/** Write xyz from a Float32Array back into a buffer attribute. */
function writeXYZ(attr, xyz) {
  for (let i = 0; i < attr.count; i++) attr.setXYZ(i, xyz[i * 3], xyz[i * 3 + 1], xyz[i * 3 + 2]);
  attr.needsUpdate = true;
}

/**
 * Rest positions and normals of every mesh under the boot node, kept once. Geometry space is the
 * cockpit frame because cockpit.glb has no node transforms (Task 7 verdict KLAIM 6).
 */
function makeBootRig(cockpitScene, nodeName) {
  const node = cockpitScene.getObjectByName(nodeName);
  if (!node) throw nodeNotFound(nodeName);
  const rig = [];
  node.traverse((o) => {
    if (!o.isMesh) return;
    const { position, normal } = o.geometry.attributes;
    rig.push({ mesh: o, P: readXYZ(position), N: normal ? readXYZ(normal) : null });
  });
  return rig;
}

/** Ruling 16: bend every boot mesh toward the lever pose. */
function bendRig(rig, pivot, tilt, boot) {
  for (const r of rig) {
    const { P, N } = bendBoot(r.P, r.N, pivot, tilt, boot);
    const { position, normal } = r.mesh.geometry.attributes;
    writeXYZ(position, P);
    if (N && normal) writeXYZ(normal, N);
    r.mesh.geometry.computeBoundingBox();      // raycasts see the bent top
    r.mesh.geometry.computeBoundingSphere();   // frustum culling sees the bent top
  }
}

/** Unit hinge axes for the wheel and the three pedals. */
function hingeAxes(parts) {
  const axes = {};
  for (const name of ['wheel', ...PEDALS.map(([, p]) => p)]) axes[name] = new THREE.Vector3().fromArray(parts[name].axis).normalize();
  return axes;
}

/** Assemble the model from the loaded scenes: cockpit.glb as it is, the other parts on hinges. */
function buildModel(layout, [cockpitScene, ...partScenes]) {
  const parts = layout.parts;
  const boot = checkBoot(layout);
  const rig = makeBootRig(cockpitScene, boot.node);
  const group = new THREE.Group();
  group.name = 'cockpitModel';
  group.add(cockpitScene);
  const hinges = {};
  HINGED.forEach((name, i) => { hinges[name] = makeHinge(partScenes[i], parts[name].pivot, `${name}Hinge`); group.add(hinges[name]); });
  const axes = hingeAxes(parts);
  let lever = null;   // set to the gear's pose on the first setPose, so a late load does not swing in from N
  let bentAt = null;

  // Dials are built here, after loadCockpit ran prepareMeshes, so they get no env map and no shadows.
  const speedoDial = makeDial('speedo', layout.dials.speedo, { redlineRpm: PARAMS.redlineRpm });
  const rpmDial = makeDial('rpm', layout.dials.rpm, { redlineRpm: PARAMS.redlineRpm });
  group.add(speedoDial.group, rpmDial.group);
  let odoKm = ODO_START_KM;
  speedoDial.setOdometer(odoKm);

  const model = {
    group, layout, hinges, dialAngles: { speedo: 0, rpm: 0 }, setPose,
    get odometerKm() { return odoKm; },
    set odometerKm(km) { odoKm = km; speedoDial.setOdometer(odoKm); },
  };
  /** Pose the wheel, pedals, lever and boot from the car state; dt eases the lever (s). */
  function setPose(state, dt) {
    // +wheelDeg turns the rim clockwise as the driver sees it: the top moves to −x (verdict KLAIM 9).
    hinges.wheel.quaternion.setFromAxisAngle(axes.wheel, THREE.MathUtils.degToRad(state.wheelDeg || 0));
    for (const [key, part] of PEDALS) hinges[part].quaternion.setFromAxisAngle(axes[part], pedalAngle(state.pedals?.[key]));
    lever = lever ? leverStep(lever, leverTilt(state.gear), dt) : leverTilt(state.gear);
    hinges.lever.rotation.set(lever.fore, 0, -lever.side, 'XYZ');
    if (poseMoved(bentAt, lever)) { bendRig(rig, parts.lever.pivot, lever, boot); bentAt = lever; }
    // The faces are drawn on DIAL_SWEEP (240°); layout sweepDeg only describes the printed art they cover.
    model.dialAngles = { speedo: speedoAngle(state.speedMs), rpm: rpmAngle(state.rpm) };
    speedoDial.setAngle(model.dialAngles.speedo);
    rpmDial.setAngle(model.dialAngles.rpm);
    // Distance moved, not speed x dt: render keeps running while the game is paused (src/main.js).
    odoKm = odoStep(odoKm, state.movedM);
    speedoDial.setOdometer(odoKm);
  }
  return model;
}

/**
 * Load the textured cockpit from `baseUrl` (ending in '/').
 * @param {string} baseUrl e.g. 'assets/cockpit/'
 * @param {{ envMap: THREE.Texture }} options env map set on every cockpit material
 * @returns {Promise<CockpitModel>} rejects with Error('<file>: <reason>') on any failure
 */
export async function loadCockpit(baseUrl, { envMap }) {
  const layout = await fetchLayout(baseUrl);
  const files = [COCKPIT_FILE, ...HINGED.map((name) => layout.parts[name].file)];
  const scenes = await loadScenes(baseUrl, files);
  for (const scene of scenes) prepareMeshes(scene, envMap);
  return buildModel(layout, scenes);
}
