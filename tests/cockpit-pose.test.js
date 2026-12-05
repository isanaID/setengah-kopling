import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIAL_SWEEP, SPEEDO_MAX_KMH, RPM_MAX, LEVER_SIDE, LEVER_FORE, LEVER_TAU,
  PEDAL_TRAVEL, GLANCE_PITCH, GLANCE_LEAN,
  speedoAngle, rpmAngle, leverTilt, leverStep, pedalAngle, clutchPedalLevel,
  glancePose, validateLayout,
} from '../src/cockpit-pose.js';

const near = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);

const deg = (d) => (d * Math.PI) / 180;

test('constants carry the values the brief fixes', () => {
  near(DIAL_SWEEP, deg(240));
  assert.equal(SPEEDO_MAX_KMH, 200);
  assert.equal(RPM_MAX, 8000);
  assert.equal(LEVER_SIDE, 0.16);
  assert.equal(LEVER_FORE, 0.22);
  assert.equal(LEVER_TAU, 0.04);
  assert.equal(PEDAL_TRAVEL, 0.35);
  near(GLANCE_PITCH, deg(35));
  assert.equal(GLANCE_LEAN, 0.1);
});

// --- dials ---------------------------------------------------------------

test('speedoAngle maps m/s onto the 0..200 km/h dial sweep', () => {
  assert.equal(speedoAngle(0), 0);
  near(speedoAngle(200 / 3.6), DIAL_SWEEP);
  near(speedoAngle(100 / 3.6), DIAL_SWEEP / 2);
});

test('speedoAngle pins the needle at full scale past 200 km/h and at zero for NaN', () => {
  assert.equal(speedoAngle(300 / 3.6), DIAL_SWEEP);
  assert.equal(speedoAngle(NaN), 0);
});

test('rpmAngle maps rev/min onto 0..RPM_MAX and clamps both ends', () => {
  assert.equal(rpmAngle(0), 0);
  assert.equal(rpmAngle(4000), DIAL_SWEEP / 2);
  assert.equal(rpmAngle(9000), DIAL_SWEEP);
  assert.equal(rpmAngle(-50), 0);
});

// --- gear lever ----------------------------------------------------------

test('leverTilt matches the gate table for every gear and N', () => {
  const S = LEVER_SIDE;
  const F = LEVER_FORE;
  assert.deepEqual(leverTilt(1), { side: S, fore: F });
  assert.deepEqual(leverTilt(2), { side: S, fore: -F });
  assert.deepEqual(leverTilt(3), { side: 0, fore: F });
  assert.deepEqual(leverTilt(4), { side: 0, fore: -F });
  assert.deepEqual(leverTilt(5), { side: -S, fore: F });
  assert.deepEqual(leverTilt(6), { side: -S, fore: -F });
  assert.deepEqual(leverTilt('R'), { side: -2 * S, fore: -F });
  assert.deepEqual(leverTilt('N'), { side: 0, fore: 0 });
});

test('leverTilt treats anything it does not know as neutral', () => {
  const neutral = { side: 0, fore: 0 };
  assert.deepEqual(leverTilt('X'), neutral);
  assert.deepEqual(leverTilt(undefined), neutral);
  assert.deepEqual(leverTilt(null), neutral);
  assert.deepEqual(leverTilt(7), neutral);
  assert.deepEqual(leverTilt('1'), neutral); // gears are numbers; a string must not match
  assert.deepEqual(leverTilt('constructor'), neutral);
});

test('leverTilt hands out a fresh object each call', () => {
  const a = leverTilt(1);
  a.side = 99;
  assert.equal(leverTilt(1).side, LEVER_SIDE);
});

test('leverStep with dt 0 returns an equal but new object', () => {
  const a = { side: 0.05, fore: -0.1 };
  const out = leverStep(a, { side: LEVER_SIDE, fore: LEVER_FORE }, 0);
  assert.deepEqual(out, a);
  assert.notEqual(out, a);
});

test('leverStep reaches 95% of the way to gear 1 in 0.12 s', () => {
  const neutral = leverTilt('N');
  const out = leverStep(neutral, leverTilt(1), 0.12);
  assert.ok(out.side >= 0.95 * LEVER_SIDE, `side ${out.side}`);
  assert.ok(out.fore >= 0.95 * LEVER_FORE, `fore ${out.fore}`);
  assert.ok(out.side < LEVER_SIDE, 'exponential approach never overshoots');
});

test('leverStep moves by exactly 1 - exp(-dt/tau) of the gap', () => {
  const out = leverStep({ side: 0, fore: 0 }, { side: 1, fore: -1 }, LEVER_TAU);
  const k = 1 - Math.exp(-1);
  near(out.side, k);
  near(out.fore, -k);
});

test('leverStep does not mutate its inputs', () => {
  const cur = { side: 0, fore: 0 };
  const target = { side: LEVER_SIDE, fore: LEVER_FORE };
  leverStep(cur, target, 0.1);
  assert.deepEqual(cur, { side: 0, fore: 0 });
  assert.deepEqual(target, { side: LEVER_SIDE, fore: LEVER_FORE });
});

test('leverStep ignores a negative or NaN dt instead of running backwards', () => {
  const cur = { side: 0.05, fore: 0.05 };
  const target = { side: LEVER_SIDE, fore: LEVER_FORE };
  assert.deepEqual(leverStep(cur, target, -0.1), cur);
  assert.deepEqual(leverStep(cur, target, NaN), cur);
});

// --- pedals --------------------------------------------------------------

test('pedalAngle scales 0..1 onto the pedal travel and clamps', () => {
  assert.equal(pedalAngle(0), 0);
  assert.equal(pedalAngle(1), PEDAL_TRAVEL);
  assert.equal(pedalAngle(1.3), PEDAL_TRAVEL);
  assert.equal(pedalAngle(-0.2), 0);
  assert.equal(pedalAngle(NaN), 0);
  assert.equal(pedalAngle(undefined), 0);
  near(pedalAngle(0.5), PEDAL_TRAVEL / 2);
});

test('clutchPedalLevel uses the clutch input, else the inverse of engage', () => {
  assert.equal(clutchPedalLevel(0.4, 0), 0.4);
  assert.equal(clutchPedalLevel(null, 0.25), 0.75);
  assert.equal(clutchPedalLevel(undefined, 1), 0);
  assert.equal(clutchPedalLevel(1.2, 0), 1);
});

test('clutchPedalLevel prefers a real 0 clutch over engage', () => {
  assert.equal(clutchPedalLevel(0, 0), 0); // 0 is a value, not "missing"
});

// --- glance --------------------------------------------------------------

test('glancePose is level at 0 and pitched down by GLANCE_PITCH at 1', () => {
  assert.deepEqual(glancePose(0), { pitch: 0, lean: 0 });
  near(glancePose(1).pitch, -GLANCE_PITCH);
  near(glancePose(1).lean, GLANCE_LEAN);
});

test('glancePose clamps the amount to 0..1', () => {
  assert.deepEqual(glancePose(2), glancePose(1));
  assert.deepEqual(glancePose(-1), glancePose(0));
  assert.deepEqual(glancePose(NaN), glancePose(0));
});

// --- layout validation ---------------------------------------------------

const part = (file, pivot = [0, 0, 0], axis = [1, 0, 0]) => ({ file, pivot, axis });
const dial = () => ({ center: [0, 1, 0], normal: [0, 0, 1], radius: 0.04 });
const makeValid = () => ({
  eye: [-0.38, 1.1, 0.2],
  parts: {
    wheel: part('wheel.glb'),
    pedalClutch: part('pedal-clutch.glb'),
    pedalBrake: part('pedal-brake.glb'),
    pedalGas: part('pedal-gas.glb'),
    lever: { file: 'lever.glb', pivot: [0, 0.3, 0.1] },
  },
  dials: { speedo: dial(), rpm: dial() },
});

test('validateLayout returns the very object it was given when it is valid', () => {
  const valid = makeValid();
  assert.equal(validateLayout(valid), valid);
});

test('validateLayout names the key path of each broken field', () => {
  const cases = [
    ['eye missing', (l) => { delete l.eye; }, /eye/],
    ['wheel axis not unit', (l) => { l.parts.wheel.axis = [0, 0, 2]; }, /parts\.wheel\.axis/],
    ['lever file escapes', (l) => { l.parts.lever.file = '../x.glb'; }, /parts\.lever\.file/],
    ['rpm radius zero', (l) => { l.dials.rpm.radius = 0; }, /dials\.rpm\.radius/],
    ['pedalGas missing', (l) => { delete l.parts.pedalGas; }, /parts\.pedalGas/],
  ];
  for (const [name, mutate, pattern] of cases) {
    const layout = makeValid();
    mutate(layout);
    assert.throws(() => validateLayout(layout), pattern, name);
  }
});

test('validateLayout rejects null and non-objects, naming the layout', () => {
  assert.throws(() => validateLayout(null), /layout/);
  assert.throws(() => validateLayout(undefined), /layout/);
  assert.throws(() => validateLayout('x'), /layout/);
  assert.throws(() => validateLayout([]), /layout/);
});

test('validateLayout rejects bad vec3 values', () => {
  const bad = [[0, 0], [0, 0, 0, 0], [0, NaN, 0], [0, Infinity, 0], ['0', 0, 0], 'abc', null];
  for (const v of bad) {
    const layout = makeValid();
    layout.eye = v;
    assert.throws(() => validateLayout(layout), /eye/, JSON.stringify(v));
  }
});

test('validateLayout rejects file names that are not a plain *.glb', () => {
  for (const file of ['a/b.glb', 'a\\b.glb', '..glb', 'wheel.png', 'wheel', '', 42, undefined]) {
    const layout = makeValid();
    layout.parts.wheel.file = file;
    assert.throws(() => validateLayout(layout), /parts\.wheel\.file/, String(file));
  }
});

test('validateLayout accepts an axis within 1e-3 of unit length and rejects beyond', () => {
  const ok = makeValid();
  ok.parts.pedalBrake.axis = [1.0005, 0, 0];
  assert.doesNotThrow(() => validateLayout(ok));
  const tooLong = makeValid();
  tooLong.parts.pedalBrake.axis = [1.002, 0, 0];
  assert.throws(() => validateLayout(tooLong), /parts\.pedalBrake\.axis/);
  const zero = makeValid();
  zero.parts.pedalBrake.axis = [0, 0, 0];
  assert.throws(() => validateLayout(zero), /parts\.pedalBrake\.axis/);
});

test('validateLayout checks every dial field on both dials', () => {
  for (const name of ['speedo', 'rpm']) {
    for (const [field, value] of [['center', [0, 1]], ['normal', [0, 0, 3]], ['radius', -1], ['radius', NaN], ['radius', '0.04']]) {
      const layout = makeValid();
      layout.dials[name][field] = value;
      assert.throws(() => validateLayout(layout), new RegExp(`dials\\.${name}\\.${field}`), `${name}.${field}=${value}`);
    }
  }
});

test('validateLayout requires pivot on every part and on the lever', () => {
  for (const name of ['wheel', 'pedalClutch', 'pedalBrake', 'pedalGas', 'lever']) {
    const layout = makeValid();
    delete layout.parts[name].pivot;
    assert.throws(() => validateLayout(layout), new RegExp(`parts\\.${name}\\.pivot`), name);
  }
});

test('validateLayout reports a missing parts or dials block by its own path', () => {
  const noParts = makeValid();
  delete noParts.parts;
  assert.throws(() => validateLayout(noParts), /parts/);
  const noDials = makeValid();
  delete noDials.dials;
  assert.throws(() => validateLayout(noDials), /dials/);
});
