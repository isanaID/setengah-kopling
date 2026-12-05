// Pure helpers for the cockpit model (cockpit-model.js): the Ruling 16 gear-boot bend, the check of
// the layout's boot block, load error messages and the hood constant. No imports, no three.js, no
// DOM, so Node can test it (tests/cockpit-rig.test.js). The maths copies three.js r187:
// Matrix4.makeRotationFromEuler for order 'XYZ' and MathUtils.smoothstep.
//
// Car-local axes as in cockpit-pose.js: +x is the driver's left, +y up, +z forward.

/**
 * Name of the hood paint material in cockpit.glb. Ruling 23 (N/progress.md): with the env map at
 * full strength the hood reads pale sky blue (ΔE00 22.9 from 0x2b5fae); with no env map it reads
 * too dark (ΔE00 8.2, L* 31.1). Only this material gets HOOD_ENV_INTENSITY.
 */
export const HOOD_MATERIAL = 'HoodPaint';
/**
 * envMapIntensity for HOOD_MATERIAL only. Tuned in the game by Task 7 QA (task-7-qa.md, rb-left
 * default eye, ACES): 0.2 gives ΔE00 0.79 from 0x2b5fae; 0.1 to 0.35 all stay within the target 8.
 * Every other cockpit material keeps intensity 1, because the headliner tint baked into the asset
 * assumes 1.
 */
export const HOOD_ENV_INTENSITY = 0.2;
/** Lever change (rad) below which the boot is not bent again. */
export const BEND_EPS = 1e-5;

/**
 * three.js MathUtils.smoothstep: 0 at or below min, 1 at or above max, x²(3 − 2x) between.
 * @param {number} x
 * @param {number} min
 * @param {number} max must be above min
 * @returns {number}
 */
export function smoothstep(x, min, max) {
  if (x <= min) return 0;
  if (x >= max) return 1;
  const t = (x - min) / (max - min);
  return t * t * (3 - 2 * t);
}

/**
 * Rotation matrix of Euler(x, y, z, 'XYZ'), the same as three.js makeRotationFromEuler.
 * @param {number} x rad
 * @param {number} y rad
 * @param {number} z rad
 * @returns {number[]} 3x3, row-major
 */
export function eulerXYZ(x, y, z) {
  const a = Math.cos(x), b = Math.sin(x);
  const c = Math.cos(y), d = Math.sin(y);
  const e = Math.cos(z), f = Math.sin(z);
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  return [
    c * e, -c * f, d,
    af + be * d, ae - bf * d, -b * c,
    bf - ae * d, be + af * d, a * c,
  ];
}

/** Write m · (x, y, z) into out[i..i+2]. */
function mulInto(m, x, y, z, out, i) {
  out[i] = m[0] * x + m[1] * y + m[2] * z;
  out[i + 1] = m[3] * x + m[4] * y + m[5] * z;
  out[i + 2] = m[6] * x + m[7] * y + m[8] * z;
}

/** Blend vertex i of rest positions P toward the turned position, writing into out. */
function bendPosition(P, i, R, pivot, w, out) {
  const [px, py, pz] = pivot;
  mulInto(R, P[i] - px, P[i + 1] - py, P[i + 2] - pz, out, i);
  for (let k = 0; k < 3; k++) out[i + k] = P[i + k] + (out[i + k] + pivot[k] - P[i + k]) * w;
}

/** Blend normal i of N toward the turned normal by w, then normalise, writing into out. */
function bendNormal(N, i, R, w, out) {
  mulInto(R, N[i], N[i + 1], N[i + 2], out, i);
  const rl = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
  for (let k = 0; k < 3; k++) out[i + k] = N[i + k] + (out[i + k] / rl - N[i + k]) * w;
  const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
  for (let k = 0; k < 3; k++) out[i + k] /= l;
}

/**
 * Ruling 16 gear-boot bend. Each vertex turns with the lever about `pivot` by
 * Euler(fore, 0, −side, 'XYZ'), weighted by smoothstep(rest y, baseY, topY): the base stays on the
 * console, the top follows the knob. Normals blend the same way and are normalised. Positions are in
 * the cockpit frame (cockpit.glb has no node transforms). Inputs are not changed.
 * @param {Float32Array} restP rest positions, xyz per vertex
 * @param {Float32Array|null} restN rest normals, or null
 * @param {number[]} pivot lever pivot [x, y, z]
 * @param {{side: number, fore: number}} tilt lever tilt from leverTilt/leverStep (rad)
 * @param {{baseY: number, topY: number}} boot
 * @returns {{P: Float32Array, N: Float32Array|null}} new arrays
 */
export function bendBoot(restP, restN, pivot, tilt, boot) {
  const R = eulerXYZ(tilt.fore, 0, -tilt.side);
  const P = new Float32Array(restP.length);
  const N = restN ? new Float32Array(restN.length) : null;
  for (let i = 0; i < restP.length; i += 3) {
    const w = smoothstep(restP[i + 1], boot.baseY, boot.topY);
    bendPosition(restP, i, R, pivot, w, P);
    if (N) bendNormal(restN, i, R, w, N);
  }
  return { P, N };
}

/**
 * Whether the lever moved enough since the last bend to bend the boot again.
 * @param {{side: number, fore: number}|null} prev pose of the last bend, null before the first
 * @param {{side: number, fore: number}} cur
 * @returns {boolean}
 */
export function poseMoved(prev, cur) {
  if (!prev) return true;
  return Math.abs(cur.side - prev.side) > BEND_EPS || Math.abs(cur.fore - prev.fore) > BEND_EPS;
}

const BOOT_PATH = 'layout.json: parts.lever.boot';
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Throw an Error for a bad boot field. */
function badBoot(key, expected) {
  throw new Error(`${BOOT_PATH}${key ? '.' + key : ''}: expected ${expected}`);
}

/**
 * Check the boot block that validateLayout (cockpit-pose.js) leaves out (correction C5).
 * @param {object} layout a layout that already passed validateLayout
 * @returns {{node: string, baseY: number, topY: number}}
 * @throws {Error} 'layout.json: parts.lever.boot…: expected …'
 */
export function checkBoot(layout) {
  const boot = layout?.parts?.lever?.boot;
  if (!isObject(boot)) badBoot('', 'an object');
  if (typeof boot.node !== 'string' || boot.node === '') badBoot('node', 'a non-empty string');
  if (!Number.isFinite(boot.baseY)) badBoot('baseY', 'a finite number');
  if (!Number.isFinite(boot.topY)) badBoot('topY', 'a finite number');
  if (boot.topY <= boot.baseY) badBoot('topY', 'a number above baseY');
  return { node: boot.node, baseY: boot.baseY, topY: boot.topY };
}

/**
 * Load failure as Error('<file>: <reason>'). A reason that already starts with '<file>: ' is
 * kept as it is.
 * @param {string} file e.g. 'wheel.glb' or 'layout.json'
 * @param {unknown} reason an Error, a string or anything else
 * @returns {Error}
 */
export function loadError(file, reason) {
  const text = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'unknown error';
  return new Error(text.startsWith(`${file}: `) ? text : `${file}: ${text}`);
}

/**
 * Error for a node named in layout.json that cockpit.glb does not have.
 * @param {string} name
 * @returns {Error}
 */
export function nodeNotFound(name) {
  return new Error(`cockpit.glb: node ${name} not found`);
}
