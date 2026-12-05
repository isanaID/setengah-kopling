// Pure dial-face layout and odometer maths (src/dial-face.js): tick and label data for the
// speedometer and tachometer faces, the red arc, the odometer step and its six-digit text.
// No three.js and no canvas here, so everything runs in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIAL_SWEEP, speedoAngle, rpmAngle } from '../src/cockpit-pose.js';
import {
  ODO_START_KM, ODO_MAX_STEP_M, ODO_WRAP_KM,
  dialTicks, dialUnitText, redArc, odoStep, odoText,
} from '../src/dial-face.js';

const near = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);

const labels = (ticks) => ticks.filter((t) => t.label !== null).map((t) => t.label);
const kinds = (ticks, size) => ticks.filter((t) => t.size === size).map((t) => t.value);

// --- speedometer ticks ---------------------------------------------------------------

test('speedo ticks run 0..200 km/h in steps of 10, a major tick with a label every 20', () => {
  const ticks = dialTicks('speedo');
  assert.equal(ticks.length, 21);
  assert.deepEqual(ticks.map((t) => t.value), Array.from({ length: 21 }, (_, i) => i * 10));
  assert.deepEqual(kinds(ticks, 'major'), [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200]);
  assert.deepEqual(kinds(ticks, 'minor'), [10, 30, 50, 70, 90, 110, 130, 150, 170, 190]);
});

test('speedo labels are the km/h values every 20, as text, and minor ticks carry none', () => {
  const ticks = dialTicks('speedo');
  assert.deepEqual(labels(ticks), ['0', '20', '40', '60', '80', '100', '120', '140', '160', '180', '200']);
  assert.ok(ticks.filter((t) => t.size === 'minor').every((t) => t.label === null));
});

test('speedo tick angles: zero at 0, the middle at half the sweep, the end at DIAL_SWEEP', () => {
  const ticks = dialTicks('speedo');
  assert.equal(ticks[0].angle, 0);
  near(ticks.find((t) => t.value === 100).angle, DIAL_SWEEP / 2);
  near(ticks.at(-1).angle, DIAL_SWEEP);
});

test('a speedo tick and the needle at the same speed share one angle', () => {
  for (const t of dialTicks('speedo')) near(t.angle, speedoAngle(t.value / 3.6));
});

// --- tachometer ticks ----------------------------------------------------------------

test('rpm ticks run 0..8 (x1000) in steps of 0.5, a major tick with a label every 1', () => {
  const ticks = dialTicks('rpm');
  assert.equal(ticks.length, 17);
  assert.deepEqual(ticks.map((t) => t.value), Array.from({ length: 17 }, (_, i) => i * 0.5));
  assert.deepEqual(kinds(ticks, 'major'), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(kinds(ticks, 'minor'), [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5]);
});

test('rpm labels are 0..8 as text, and minor ticks carry none', () => {
  const ticks = dialTicks('rpm');
  assert.deepEqual(labels(ticks), ['0', '1', '2', '3', '4', '5', '6', '7', '8']);
  assert.ok(ticks.filter((t) => t.size === 'minor').every((t) => t.label === null));
});

test('rpm tick angles: zero at 0, the middle at half the sweep, the end at DIAL_SWEEP', () => {
  const ticks = dialTicks('rpm');
  assert.equal(ticks[0].angle, 0);
  near(ticks.find((t) => t.value === 4).angle, DIAL_SWEEP / 2);
  near(ticks.at(-1).angle, DIAL_SWEEP);
});

test('an rpm tick and the needle at the same engine speed share one angle', () => {
  for (const t of dialTicks('rpm')) near(t.angle, rpmAngle(t.value * 1000));
});

test('an unknown dial kind throws, naming it', () => {
  assert.throws(() => dialTicks('fuel'), /fuel/);
  assert.throws(() => dialUnitText('fuel'), /fuel/);
});

test('unit text: km/h on the speedo, x1000 rpm on the tacho', () => {
  assert.equal(dialUnitText('speedo'), 'km/h');
  assert.equal(dialUnitText('rpm'), '×1000 rpm');
});

// --- red arc -------------------------------------------------------------------------

test('the red arc starts at the 6500 rpm angle and ends at the end of the sweep', () => {
  const arc = redArc(6500);
  near(arc.from, rpmAngle(6500));
  near(arc.from, (6500 / 8000) * DIAL_SWEEP);
  assert.equal(arc.to, DIAL_SWEEP);
});

test('a redline at or past full scale gives an empty arc; a bad redline throws', () => {
  const past = redArc(9000);
  assert.equal(past.from, DIAL_SWEEP);
  assert.equal(past.to, DIAL_SWEEP);
  assert.throws(() => redArc(NaN), /redline/);
  assert.throws(() => redArc(-1), /redline/);
});

// --- odometer step -------------------------------------------------------------------

test('constants: a named start value, a 5 m step cap, a wrap at one million km', () => {
  assert.ok(Number.isFinite(ODO_START_KM) && ODO_START_KM >= 0 && ODO_START_KM < ODO_WRAP_KM);
  assert.equal(ODO_MAX_STEP_M, 5);
  assert.equal(ODO_WRAP_KM, 1e6);
});

test('odoStep adds the metres moved, in km', () => {
  near(odoStep(100, 2), 100.002);
  near(odoStep(48213, 0.5), 48213.0005);
  assert.equal(odoStep(100, 0), 100);
});

test('odoStep adds a step of exactly ODO_MAX_STEP_M but ignores anything larger (teleport)', () => {
  near(odoStep(100, ODO_MAX_STEP_M), 100.005);
  assert.equal(odoStep(100, ODO_MAX_STEP_M + 0.001), 100);
  assert.equal(odoStep(100, 250), 100);
});

test('odoStep adds nothing for a negative, NaN, infinite or missing step', () => {
  for (const bad of [-1, -0.001, NaN, Infinity, -Infinity, undefined, null, '3']) {
    assert.equal(odoStep(100, bad), 100, `moved ${String(bad)}`);
  }
});

test('odoStep does not know about speed or time: a paused frame passes 0 m and the km stay put', () => {
  let km = ODO_START_KM;
  for (let frame = 0; frame < 5; frame++) km = odoStep(km, 0);
  assert.equal(km, ODO_START_KM);
});

test('100 m of steps advance the tenth digit by one', () => {
  let km = 48213.0;
  for (let i = 0; i < 50; i++) km = odoStep(km, 2);
  assert.equal(odoText(km).whole, '048213');
  assert.equal(odoText(km).tenth, '1');
});

test('odoStep wraps past 999999.9 back to the start of the counter', () => {
  const wrapped = odoStep(999999.9999, 0.2);
  assert.ok(wrapped >= 0 && wrapped < 0.001, `wrapped to ${wrapped}`);
  assert.deepEqual(odoText(wrapped), { whole: '000000', tenth: '0' });
});

// --- odometer text -------------------------------------------------------------------

test('odoText gives six zero-padded whole digits and one tenth digit', () => {
  assert.deepEqual(odoText(0), { whole: '000000', tenth: '0' });
  assert.deepEqual(odoText(7), { whole: '000007', tenth: '0' });
  assert.deepEqual(odoText(48213.0), { whole: '048213', tenth: '0' });
  assert.deepEqual(odoText(48213.7), { whole: '048213', tenth: '7' });
  assert.deepEqual(odoText(123456.4), { whole: '123456', tenth: '4' });
});

test('odoText floors the tenth (never rounds up) and survives float noise at x.7', () => {
  assert.deepEqual(odoText(48213.96), { whole: '048213', tenth: '9' });
  assert.deepEqual(odoText(48213.1 + 0.2), { whole: '048213', tenth: '3' });   // 48213.30000000000291...
  assert.deepEqual(odoText(0.3), { whole: '000000', tenth: '3' });
});

test('odoText tops out at 999999.9 and wraps to zero after it', () => {
  assert.deepEqual(odoText(999999.9), { whole: '999999', tenth: '9' });
  assert.deepEqual(odoText(1000000), { whole: '000000', tenth: '0' });
  assert.deepEqual(odoText(1000000.3), { whole: '000000', tenth: '3' });
});

test('odoText never prints a seventh digit for float noise just under the wrap', () => {
  assert.deepEqual(odoText(999999.9999999), { whole: '000000', tenth: '0' });
});

test('odoText shows zero for a negative or non-finite value instead of throwing in the render loop', () => {
  for (const bad of [-5, NaN, Infinity, undefined, null]) {
    assert.deepEqual(odoText(bad), { whole: '000000', tenth: '0' }, String(bad));
  }
});
