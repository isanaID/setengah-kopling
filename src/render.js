// Three.js view: renderer, scene, camera, the built scene, and the car views. main.js hands it the
// physics state once per frame through render(); nothing here changes that state.
import * as THREE from 'three';
import { buildScene } from './world-scene.js';
import { PlayerCarView, TrafficView } from './car-mesh.js';
import { makeSkyEnvironment } from './sky-env.js';
import { LOOK, SUN_DIR, TONE_CHOICES, sunPlacement } from './render-look.js';
import { loadCockpit } from './cockpit-model.js';
import { glancePose } from './cockpit-pose.js';
import { createTileLayer } from './tile-mesh.js';

const TONE_MAPPING = { aces: THREE.ACESFilmicToneMapping };

/** Tone mapping settled by the owner at gate M14 (Ruling 29): ACES. */
const TONE = TONE_CHOICES[0];
/** Exposure tuned for TONE, from LOOK in render-look.js. */
const EXPOSURE = LOOK[TONE].exposure;
/** Folder of the textured cockpit (layout.json and its glb files). */
const COCKPIT_URL = 'assets/cockpit/';
/** Head yaw (rad) at full look left or right (keyboard Z / C). */
const LOOK_YAW = 1.1;
/** Vertical field of view (deg) of the top-down debug camera that QA uses for screenshots. */
const TOP_VIEW_FOV = 50;

/**
 * @typedef {{ look?: number, down?: number, pedals?: {clutch: number, brake: number, throttle: number},
 *   dt?: number }} RenderOpts look -1..1 (+ = left), down 0..1 glance at the dials, dt in seconds
 */

/** Keep the shadow light on the car. */
function placeSun(sun, car) {
  const { position, target } = sunPlacement(car);
  sun.position.set(position.x, position.y, position.z);
  sun.target.position.set(target.x, target.y, target.z);
}

/**
 * Put the camera at the driver's eye. The camera is a child of the cockpit group, whose +z is the
 * car front: a positive lean moves the eye forward toward the dials. Order 'YXZ' so a negative
 * pitch looks down at any yaw.
 */
function placeHead(camera, eye, look, down) {
  const glance = glancePose(down);
  camera.position.set(eye.x, eye.y, eye.z + glance.lean);
  camera.rotation.set(glance.pitch, Math.PI + look * LOOK_YAW, 0, 'YXZ');
}

/** Put the debug camera h metres above the ground at (x, z), looking straight down with north (-z) up. */
function placeTopCamera(camera, { x, z, h, heightAt }) {
  const ground = heightAt(x, z);
  camera.up.set(0, 0, -1);
  camera.position.set(x, ground + h, z);
  camera.lookAt(x, ground, z);
  return camera;
}

/**
 * Which world to draw. 'real' hides the roundabout and follows `streamer` (a TileStreamer): attach
 * before its first update, or the first tiles' meshes are missed. `route` (index.route.lonlat) is
 * painted on the tile roads. 'roundabout' drops every tile mesh and shows the roundabout again.
 * Sky, fog and lights stay the same.
 */
function showWorld(tiles, roundabout, kind, streamer, route) {
  if (kind === 'roundabout') { tiles.detach(); roundabout.visible = true; return; }
  if (kind !== 'real' || !streamer) throw new TypeError(`view.setWorld: expected 'roundabout' or 'real' with a streamer, got ${kind}`);
  tiles.attach(streamer, route ?? null);
  roundabout.visible = false;
}

/**
 * Build the renderer, scene, camera and car views for `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {number} fov vertical field of view in degrees
 * @returns {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
 *   player: PlayerCarView, traffic: TrafficView, env: THREE.Texture, sun: THREE.DirectionalLight,
 *   tone: 'aces', setFov: (f: number) => void, ready: Promise<void>,
 *   setWorld: (kind: 'roundabout'|'real', opts?: {streamer?: object, route?: number[][]}) => void,
 *   render: (car: object, trafficState: object, opts: RenderOpts) => void,
 *   setTopView: (spot: {x: number, z: number, h: number}|null, heightAt: (x: number, z: number) => number) => void }}
 *   `ready` resolves once the textured cockpit is attached and rejects with the loader's
 *   Error('<file>: <reason>'); the game keeps running without a cockpit.
 */
export function createView(canvas, fov) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = TONE_MAPPING[TONE];
  renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;   // PCFSoftShadowMap is removed in r187
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 900);
  const topCamera = new THREE.PerspectiveCamera(TOP_VIEW_FOV, 1, 0.05, 900);   // not in the cockpit group
  let top = null;   // { x, z, h, heightAt } while the debug camera is on
  const { sun, hemi, roundabout } = buildScene(scene);
  const tiles = createTileLayer(scene);   // real-map tile meshes, built across frames in a time budget
  sun.intensity = LOOK[TONE].sun;
  hemi.intensity = LOOK[TONE].hemi;
  const env = makeSkyEnvironment(renderer, new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z));
  const player = new PlayerCarView(scene, camera);   // player mesh joins the scene before any AI car
  const traffic = new TrafficView(scene);
  const ready = loadCockpit(COCKPIT_URL, { envMap: env }).then((model) => { player.attach(model); });

  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = topCamera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); topCamera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  return {
    renderer, scene, camera, player, traffic, env, sun, tone: TONE, ready, tiles,
    setFov(f) { camera.fov = f; camera.updateProjectionMatrix(); },
    /** Which world to draw: 'roundabout', or 'real' with its TileStreamer and route (see showWorld). */
    setWorld(kind, { streamer, route } = {}) { showWorld(tiles, roundabout, kind, streamer, route); },
    /** Debug hook for QA: look straight down at session point (x, z) from h metres above the ground
     *  there (heightAt is read every frame, so tiles that load later still seat the camera). North is
     *  up on screen. `null` goes back to the cockpit camera. */
    setTopView(spot, heightAt) { top = spot ? { x: spot.x, z: spot.z, h: spot.h, heightAt } : null; },
    /** Build tiles within the frame budget, copy car and traffic state onto the meshes, keep the
     *  shadow light on the car, place the head, then draw. */
    render(car, trafficState, { look = 0, down = 0, pedals = {}, dt = 0 } = {}) {
      tiles.buildStep();
      player.sync(car, pedals, dt);
      traffic.sync(trafficState);
      placeSun(sun, car);
      placeHead(camera, player.eye, look, down);
      renderer.render(scene, top ? placeTopCamera(topCamera, top) : camera);
    },
  };
}
