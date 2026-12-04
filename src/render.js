// Three.js view: renderer, scene, camera, the built scene, and the car views. main.js hands it the
// physics state once per frame through render(); nothing here changes that state.
import * as THREE from 'three';
import { buildScene } from './world-scene.js';
import { PlayerCarView, TrafficView } from './car-mesh.js';
import { makeSkyEnvironment } from './sky-env.js';
import { LOOK, SUN_DIR, toneChoiceFromSearch, sunPlacement } from './render-look.js';

const TONE_MAPPING = { aces: THREE.ACESFilmicToneMapping, neutral: THREE.NeutralToneMapping };

/** Tone mapping candidate from `?tm=aces|neutral` (default aces until the owner picks, Task 9). */
const TONE = toneChoiceFromSearch(location.search);
/** Exposure tuned for TONE; LOOK in render-look.js holds the value per candidate. */
const EXPOSURE = LOOK[TONE].exposure;

/**
 * Build the renderer, scene, camera and car views for `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {number} fov vertical field of view in degrees
 * @returns {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera,
 *   player: PlayerCarView, traffic: TrafficView, env: THREE.Texture, sun: THREE.DirectionalLight,
 *   tone: 'aces' | 'neutral', setFov: (f: number) => void,
 *   render: (car: object, trafficState: object, look: number) => void }}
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

  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  return {
    renderer, scene, camera, player, traffic, env, sun, tone: TONE,
    setFov(f) { camera.fov = f; camera.updateProjectionMatrix(); },
    /** Copy car and traffic state onto the meshes, keep the shadow light on the car, turn the head by `look`, then draw. */
    render(car, trafficState, look) {
      player.sync(car);
      traffic.sync(trafficState);
      const { position, target } = sunPlacement(car);
      sun.position.set(position.x, position.y, position.z);
      sun.target.position.set(target.x, target.y, target.z);
      camera.rotation.y = Math.PI + look * 1.1;
      renderer.render(scene, camera);
    },
  };
}
