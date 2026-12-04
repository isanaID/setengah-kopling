// Pure render settings: which tone mapping the URL asks for, the exposure and light intensities
// tuned for each candidate, and where the cabin shadow light sits relative to the player car.
// No three.js here, so Node tests can load it (render.js and world-scene.js cannot be loaded).

/** Tone mapping candidates for `?tm=`; the first is the default until the owner picks one. */
export const TONE_CHOICES = Object.freeze(['aces', 'neutral']);

/**
 * Exposure and light intensities per candidate, tuned against the pre-sprint screenshots
 * (no tone mapping, hemisphere 1.1, sun 1.6). The sky is scene.background, which tone mapping
 * does not touch. Grass and asphalt are both flat and lit alike, so light intensity cannot
 * separate them; each curve's toe darkens the dark asphalt more than the grass, and the exposure
 * here splits the difference (measured 2026-12-04: grass about +6 L*, asphalt about -6 L*).
 * @type {Readonly<Record<'aces'|'neutral', Readonly<{ exposure: number, hemi: number, sun: number }>>>}
 */
export const LOOK = Object.freeze({
  aces: Object.freeze({ exposure: 1.15, hemi: 1.1, sun: 1.6 }),
  neutral: Object.freeze({ exposure: 1.6, hemi: 1.1, sun: 1.6 }),
});

/**
 * Tone mapping candidate named by `tm` in a URL search string; anything else gives the default.
 * @param {string | undefined} search e.g. location.search, with or without the leading '?'
 * @returns {'aces' | 'neutral'}
 */
export function toneChoiceFromSearch(search) {
  const tm = new URLSearchParams(search ?? '').get('tm');
  return TONE_CHOICES.includes(tm) ? tm : TONE_CHOICES[0];
}

const SUN_RAW = { x: -80, y: 120, z: -40 };   // the sun position before this sprint
const SUN_LEN = Math.hypot(SUN_RAW.x, SUN_RAW.y, SUN_RAW.z);

/** Unit vector from the car toward the sun, the same direction the world was lit from before. */
export const SUN_DIR = Object.freeze({ x: SUN_RAW.x / SUN_LEN, y: SUN_RAW.y / SUN_LEN, z: SUN_RAW.z / SUN_LEN });

/** m from the car to the shadow light; outside the ±2 m frustum, small enough for depth precision. */
export const SUN_DISTANCE = 20;

/**
 * m above the car origin (road level) where the shadow frustum is centred. The cabin spans about
 * 0.3 to 1.8 m, so a frustum centred on the road leaves roof corners outside the ±2 m square at
 * some headings, and anything outside it is drawn fully lit (T2 review, minor finding 1).
 */
export const CABIN_LIFT = 1.0;

/**
 * Where the shadow light and its target go for a car at (x, y, z): the target CABIN_LIFT above
 * the car, the light SUN_DISTANCE metres from it along SUN_DIR. A missing y counts as 0.
 * @param {{ x: number, y?: number, z: number }} car
 * @returns {{ position: { x: number, y: number, z: number }, target: { x: number, y: number, z: number } }}
 */
export function sunPlacement(car) {
  const target = { x: car.x, y: (car.y ?? 0) + CABIN_LIFT, z: car.z };
  const position = {
    x: target.x + SUN_DIR.x * SUN_DISTANCE,
    y: target.y + SUN_DIR.y * SUN_DISTANCE,
    z: target.z + SUN_DIR.z * SUN_DISTANCE,
  };
  return { position, target };
}
