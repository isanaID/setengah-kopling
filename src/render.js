// Three.js view: renderer, scene, camera, the built scene, and the car views. main.js hands it the
// physics state once per frame through render(); nothing here changes that state.
import * as THREE from 'three';
import { buildScene } from './world-scene.js';
import { PlayerCarView, TrafficView } from './car-mesh.js';
import { makeSkyEnvironment } from './sky-env.js';
import { LOOK, SUN_DIR, toneChoiceFromSearch, sunPlacement } from './render-look.js';
import { loadCockpit } from './cockpit-model.js';
import { glancePose } from './cockpit-pose.js';

const TONE_MAPPING = { aces: THREE.ACESFilmicToneMapping, neutral: THREE.NeutralToneMapping };

/** Tone mapping candidate from `?tm=aces|neutral` (default aces until the owner picks, Task 9). */
const TONE = toneChoiceFromSearch(location.search);
/** Exposure tuned for TONE; LOOK in render-look.js holds the value per candidate. */
const EXPOSURE = LOOK[TONE].exposure;
/** Folder of the textured cockpit (layout.json and its glb files). */
const COCKPIT_URL = 'assets/cockpit/';
/** Head yaw (rad) at full look left or right (keyboard Z / C). */
const LOOK_YAW = 1.1;

/**
 * @typedef {{ look?: number, down?: number, pedals?: {clutch: number, brake: number, throttle: number},
 *   dt?: number }} RenderOpts look -1..1 (+ = left), down 0..1 glance at the dials, dt in seconds
 */

/**
 * Build the renderer, scene, camera and car views for `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {number} fov vertical field of view in degrees
 * @returns {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
 *   player: PlayerCarView, traffic: TrafficView, env: THREE.Texture, sun: THREE.DirectionalLight,
 *   tone: 'aces' | 'neutral', setFov: (f: number) => void, ready: Promise<void>,
 *   render: (car: object, trafficState: object, opts: RenderOpts) => void }}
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
  const { sun, hemi } = buildScene(scene);
  sun.intensity = LOOK[TONE].sun;
  hemi.intensity = LOOK[TONE].hemi;
  const env = makeSkyEnvironment(renderer, new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z));
  const player = new PlayerCarView(scene, camera);   // player mesh joins the scene before any AI car
  const traffic = new TrafficView(scene);
  const ready = loadCockpit(COCKPIT_URL, { envMap: env }).then((model) => { player.attach(model); });

  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  return {
    renderer, scene, camera, player, traffic, env, sun, tone: TONE, ready,
    setFov(f) { camera.fov = f; camera.updateProjectionMatrix(); },
    /** Copy car and traffic state onto the meshes, keep the shadow light on the car, place the head, then draw. */
    render(car, trafficState, { look = 0, down = 0, pedals = {}, dt = 0 } = {}) {
      player.sync(car, pedals, dt);
      traffic.sync(trafficState);
      const { position, target } = sunPlacement(car);
      sun.position.set(position.x, position.y, position.z);
      sun.target.position.set(target.x, target.y, target.z);
      // The camera is a child of the cockpit group, whose +z is the car front: a positive lean moves
      // the eye forward toward the dials. Order 'YXZ' so a negative pitch looks down at any yaw.
      const glance = glancePose(down);
      const { eye } = player;
      camera.position.set(eye.x, eye.y, eye.z + glance.lean);
      camera.rotation.set(glance.pitch, Math.PI + look * LOOK_YAW, 0, 'YXZ');
      renderer.render(scene, camera);
    },
  };
}
