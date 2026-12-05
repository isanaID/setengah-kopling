// Pure layout and odometer maths for the two big cockpit dial faces: where the ticks and labels
// go, where the red arc starts, how the odometer counts and how it is written. No three.js and no
// DOM, so Node can test all of it; cockpit-dials.js draws what this file describes.
//
// Every angle is in radians, clockwise from the zero mark, on the same DIAL_SWEEP (240°) as the
// needle angles in cockpit-pose.js, so a tick for value v and a needle at v share one angle.
import { DIAL_SWEEP, SPEEDO_MAX_KMH, RPM_MAX } from './cockpit-pose.js';

/** Odometer reading at the start of a session (km). */
export const ODO_START_KM = 48213.0;
/** Largest distance one frame may add to the odometer (m); a bigger move is a scenario start or a teleport. */
export const ODO_MAX_STEP_M = 5;
/** The six-digit counter wraps back to zero here (km). */
export const ODO_WRAP_KM = 1e6;

const SPEEDO_STEP_KMH = 10;
const SPEEDO_MAJOR_EVERY_KMH = 20;
/** Fewer, larger speedo numerals so they read from the seat (owner, Ruling 29). */
const SPEEDO_LABEL_EVERY_KMH = 40;
const RPM_STEP_K = 0.5;
const RPM_MAJOR_EVERY_K = 1;
const RPM_LABEL_EVERY_K = 1;
/** Float noise allowance when a km value sits just under a tenth (48213.3 may be stored as ...2.9999). */
const TENTH_EPSILON = 1e-6;
const ZERO_ODO = Object.freeze({ whole: '000000', tenth: '0' });

const DIALS = Object.freeze({
  speedo: { max: SPEEDO_MAX_KMH, step: SPEEDO_STEP_KMH, majorEvery: SPEEDO_MAJOR_EVERY_KMH, labelEvery: SPEEDO_LABEL_EVERY_KMH, unit: 'km/h' },
  rpm: { max: RPM_MAX / 1000, step: RPM_STEP_K, majorEvery: RPM_MAJOR_EVERY_K, labelEvery: RPM_LABEL_EVERY_K, unit: '×1000 rpm' },
});

function dialSpec(kind) {
  const spec = Object.hasOwn(DIALS, kind) ? DIALS[kind] : null;
  if (!spec) throw new Error(`dial kind "${String(kind)}": expected 'speedo' or 'rpm'`);
  return spec;
}

/**
 * Tick marks of a dial, from zero to full scale.
 * @param {'speedo'|'rpm'} kind speedo is km/h, rpm is thousands of rev/min
 * @returns {{ value: number, angle: number, size: 'major'|'minor', label: string|null }[]}
 *   angle is clockwise from the zero mark; label is set on some major ticks only
 */
export function dialTicks(kind) {
  const { max, step, majorEvery, labelEvery } = dialSpec(kind);
  const count = Math.round(max / step);
  const perMajor = Math.round(majorEvery / step);
  const perLabel = Math.round(labelEvery / step);
  return Array.from({ length: count + 1 }, (_, i) => {
    const value = i * step;
    const major = i % perMajor === 0;
    const labelled = i % perLabel === 0;
    return { value, angle: (i / count) * DIAL_SWEEP, size: major ? 'major' : 'minor', label: labelled ? String(value) : null };
  });
}

/**
 * The unit text printed on a dial face.
 * @param {'speedo'|'rpm'} kind
 * @returns {string}
 */
export function dialUnitText(kind) {
  return dialSpec(kind).unit;
}

/**
 * Red arc of the tachometer, from the redline to the end of the scale.
 * @param {number} redlineRpm engine speed where the red zone starts (rev/min)
 * @returns {{ from: number, to: number }} angles clockwise from the zero mark; empty (from = to) at or past full scale
 */
export function redArc(redlineRpm) {
  if (!Number.isFinite(redlineRpm) || redlineRpm < 0) throw new Error(`redline ${redlineRpm}: expected a rev/min number >= 0`);
  return { from: Math.min(redlineRpm / RPM_MAX, 1) * DIAL_SWEEP, to: DIAL_SWEEP };
}

/**
 * Odometer after one frame. The caller passes the distance the car actually moved, not speed times
 * time, so a paused game (render keeps running) adds nothing.
 * @param {number} km odometer now (km)
 * @param {number} movedM distance moved since the last frame (m)
 * @returns {number} km, wrapped at ODO_WRAP_KM; unchanged if movedM is not a finite number in 0..ODO_MAX_STEP_M
 */
export function odoStep(km, movedM) {
  const valid = typeof movedM === 'number' && Number.isFinite(movedM) && movedM >= 0 && movedM <= ODO_MAX_STEP_M;
  return valid ? (km + movedM / 1000) % ODO_WRAP_KM : km;
}

/**
 * Odometer digits: six whole digits and one tenth, tenths floored like a mechanical counter.
 * A negative or non-finite value reads zero.
 * @param {number} km
 * @returns {{ whole: string, tenth: string }}
 */
export function odoText(km) {
  if (typeof km !== 'number' || !Number.isFinite(km) || km < 0) return ZERO_ODO;
  // The final % keeps 999999.9999999 (float noise past the last tenth) from printing a seventh digit.
  const tenths = Math.floor((km % ODO_WRAP_KM) * 10 + TENTH_EPSILON) % (ODO_WRAP_KM * 10);
  return { whole: String(Math.floor(tenths / 10)).padStart(6, '0'), tenth: String(tenths % 10) };
}
