// Pure pose mapping for the cockpit: steering wheel, needles, gear lever, pedals and the
// glance-down camera. No imports, no three.js, no DOM: it turns game numbers into angles
// (radians) and offsets so the renderer can pose meshes without any logic of its own.
//
// Car-local axes: +x is the driver's left, +z is forward (see car-mesh.js, driver sits at -x).

const DEG = Math.PI / 180;

/** Sweep of both dial needles from the zero mark, clockwise (rad). */
export const DIAL_SWEEP = 240 * DEG;
/** Speed at the end of the speedometer dial (km/h). */
export const SPEEDO_MAX_KMH = 200;
/** Engine speed at the end of the tachometer dial (rev/min). */
export const RPM_MAX = 8000;
/** Sideways lever tilt of one gate column (rad). */
export const LEVER_SIDE = 0.16;
/** Fore/aft lever tilt of one gate row (rad). */
export const LEVER_FORE = 0.22;
/** Time constant of the lever easing toward its gate position (s). */
export const LEVER_TAU = 0.04;
/** Pedal rotation at full press (rad). */
export const PEDAL_TRAVEL = 0.35;
/** Camera pitch at full glance-down (rad). */
export const GLANCE_PITCH = 35 * DEG;
/** Camera lean toward the dials at full glance-down (m). */
export const GLANCE_LEAN = 0.1;

const MS_TO_KMH = 3.6;

/**
 * Clamp to 0..1. NaN, undefined, null and non-numbers become 0.
 * @param {unknown} v
 * @returns {number}
 */
function clamp01(v) {
  return typeof v === 'number' && v > 0 ? Math.min(v, 1) : 0;
}

/**
 * Speedometer needle angle, clockwise from the zero mark.
 * @param {number} speedMs car speed in m/s
 * @returns {number} radians in [0, DIAL_SWEEP]
 */
export function speedoAngle(speedMs) {
  return clamp01((speedMs * MS_TO_KMH) / SPEEDO_MAX_KMH) * DIAL_SWEEP;
}

/**
 * Tachometer needle angle, clockwise from the zero mark.
 * @param {number} rpm engine speed in rev/min
 * @returns {number} radians in [0, DIAL_SWEEP]
 */
export function rpmAngle(rpm) {
  return clamp01(rpm / RPM_MAX) * DIAL_SWEEP;
}

// Gate positions as [column, row]. Column: +1 is +x (driver's left). Row: +1 is +z (forward).
// Only numbers 1..6 and the strings 'N' and 'R' are keys; a Map keeps '1' or 'constructor' out.
const GATE = new Map([
  [1, [1, 1]], [2, [1, -1]],
  [3, [0, 1]], [4, [0, -1]],
  ['N', [0, 0]],
  [5, [-1, 1]], [6, [-1, -1]],
  ['R', [-2, -1]],
]);

/**
 * Where the lever knob tilts for a gear. Anything unknown counts as neutral.
 * @param {'N'|1|2|3|4|5|6|'R'|unknown} gear
 * @returns {{side: number, fore: number}} side > 0 tilts to +x, fore > 0 tilts to +z (rad)
 */
export function leverTilt(gear) {
  const [col, row] = GATE.get(gear) ?? [0, 0];
  // 0 + ... keeps a zero column or row at +0 instead of -0.
  return { side: 0 + col * LEVER_SIDE, fore: 0 + row * LEVER_FORE };
}

/**
 * Ease the lever toward a target tilt. Returns a new object; inputs are untouched.
 * A zero, negative or NaN dt leaves the lever where it is.
 * @param {{side: number, fore: number}} cur
 * @param {{side: number, fore: number}} target
 * @param {number} dt seconds
 * @returns {{side: number, fore: number}}
 */
export function leverStep(cur, target, dt) {
  const k = dt > 0 ? 1 - Math.exp(-dt / LEVER_TAU) : 0;
  return {
    side: cur.side + (target.side - cur.side) * k,
    fore: cur.fore + (target.fore - cur.fore) * k,
  };
}

/**
 * Rotation of the brake or gas pedal.
 * @param {number} value input in 0..1 (clamped)
 * @returns {number} radians in [0, PEDAL_TRAVEL]
 */
export function pedalAngle(value) {
  return clamp01(value) * PEDAL_TRAVEL;
}

/**
 * How far the clutch pedal is pressed. The real input wins; on auto clutch the input is
 * null and the pedal follows the inverse of how much the clutch has engaged.
 * @param {number|null|undefined} clutch input in 0..1, or null on auto clutch
 * @param {number} engage drivetrain engagement, 0 released to 1 fully engaged
 * @returns {number} 0 (up) to 1 (floored)
 */
export function clutchPedalLevel(clutch, engage) {
  return clamp01(clutch ?? 1 - engage);
}

/**
 * Camera offset for glancing down at the dials. The camera must use rotation order 'YXZ'
 * so a negative pitch looks down.
 * @param {number} down glance amount in 0..1 (clamped)
 * @returns {{pitch: number, lean: number}} pitch in rad (<= 0 looks down), lean in m
 */
export function glancePose(down) {
  const d = clamp01(down);
  // 0 - ... keeps pitch at +0 (not -0) when d is 0.
  return { pitch: 0 - GLANCE_PITCH * d, lean: GLANCE_LEAN * d };
}

// --- layout validation -------------------------------------------------------

const UNIT_TOLERANCE = 1e-3;
const GLB_NAME = /^[^/\\]+\.glb$/;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const isUnitVec3 = (v) => isVec3(v) && Math.abs(Math.hypot(...v) - 1) <= UNIT_TOLERANCE;
const isGlbName = (v) => typeof v === 'string' && GLB_NAME.test(v) && !v.includes('..');

/** Throw an Error that names the offending key path. */
function fail(path, expected) {
  throw new Error(`${path}: expected ${expected}`);
}

function requireBlock(parent, key, parentPath) {
  const path = `${parentPath}.${key}`;
  if (!isObject(parent[key])) fail(path, 'an object');
  return [parent[key], path];
}

function requireField(block, key, blockPath, ok, expected) {
  if (!ok(block[key])) fail(`${blockPath}.${key}`, expected);
}

function checkPart(parts, name, withAxis) {
  const [part, path] = requireBlock(parts, name, 'layout.parts');
  requireField(part, 'file', path, isGlbName, 'a plain *.glb file name');
  requireField(part, 'pivot', path, isVec3, 'three finite numbers');
  if (withAxis) requireField(part, 'axis', path, isUnitVec3, 'a unit vector (length 1 +/- 1e-3)');
}

function checkDial(dials, name) {
  const [dial, path] = requireBlock(dials, name, 'layout.dials');
  requireField(dial, 'center', path, isVec3, 'three finite numbers');
  requireField(dial, 'normal', path, isUnitVec3, 'a unit vector (length 1 +/- 1e-3)');
  requireField(dial, 'radius', path, (r) => Number.isFinite(r) && r > 0, 'a number > 0');
}

/**
 * Check a cockpit layout manifest and return it unchanged. Throws an Error whose message
 * holds the key path of the first bad field, for example `layout.parts.wheel.axis`.
 * @param {unknown} layout
 * @returns {object} the same object
 */
export function validateLayout(layout) {
  if (!isObject(layout)) fail('layout', 'an object');
  requireField(layout, 'eye', 'layout', isVec3, 'three finite numbers');
  const [parts] = requireBlock(layout, 'parts', 'layout');
  for (const name of ['wheel', 'pedalClutch', 'pedalBrake', 'pedalGas']) checkPart(parts, name, true);
  checkPart(parts, 'lever', false);
  const [dials] = requireBlock(layout, 'dials', 'layout');
  checkDial(dials, 'speedo');
  checkDial(dials, 'rpm');
  return layout;
}
