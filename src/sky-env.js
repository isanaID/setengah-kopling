// Procedural sky environment map for cockpit materials (spec §7.6). A sphere with vertex colours
// (sky gradient down to the ground, plus a bright patch toward the sun) is prefiltered once with
// PMREMGenerator.fromScene. The temporary scene is disposed. The texture goes on cockpit
// material.envMap only, never on scene.environment, because scene.environment would also light
// the world's Lambert materials (vendor/three.module.js:18051).
import * as THREE from 'three';

const ZENITH = 0x7fa8d6;        // sky overhead
const HORIZON = 0xa9c9e8;       // same as scene.background and fog
const GROUND = 0x4a5a3a;        // same as the HemisphereLight ground colour
const SUN_COLOR = 0xfff3df;     // same as the sun light
const SUN_PEAK = 8;             // linear brightness added at the sun's centre
const SUN_COS_EDGE = 0.97;      // cos of the patch radius (~14°)
const SPHERE_SEGMENTS = 64;

/**
 * Build the sky environment texture once.
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Vector3} sunDir unit vector toward the sun
 * @returns {THREE.Texture} PMREM texture for material.envMap
 */
export function makeSkyEnvironment(renderer, sunDir) {
  const geometry = new THREE.SphereGeometry(1, SPHERE_SEGMENTS, SPHERE_SEGMENTS / 2);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(skyColors(geometry, sunDir), 3));
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geometry, material));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0, 0.1, 10);
  pmrem.dispose();
  geometry.dispose();
  material.dispose();
  return target.texture;
}

// Linear RGB per vertex: zenith → horizon above, horizon → ground below, plus the sun patch.
function skyColors(geometry, sunDir) {
  const zenith = new THREE.Color(ZENITH), horizon = new THREE.Color(HORIZON);
  const ground = new THREE.Color(GROUND), sun = new THREE.Color(SUN_COLOR);
  const pos = geometry.getAttribute('position');
  const dir = new THREE.Vector3(), c = new THREE.Color();
  const out = [];
  for (let i = 0; i < pos.count; i++) {
    dir.fromBufferAttribute(pos, i).normalize();
    if (dir.y >= 0) c.copy(horizon).lerp(zenith, Math.sqrt(dir.y));
    else c.copy(horizon).lerp(ground, Math.min(1, -dir.y * 4));
    const glow = THREE.MathUtils.smoothstep(dir.dot(sunDir), SUN_COS_EDGE, 1) * SUN_PEAK;
    out.push(c.r + sun.r * glow, c.g + sun.g * glow, c.b + sun.b * glow);
  }
  return out;
}
