import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TONE_CHOICES, toneChoiceFromSearch, LOOK, SUN_DIR, SUN_DISTANCE, CABIN_LIFT, sunPlacement } from '../src/render-look.js';

const near = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);

test('the two tone mapping candidates are aces and neutral, aces first', () => {
  assert.deepEqual(TONE_CHOICES, ['aces', 'neutral']);
});

test('no tm parameter picks aces', () => {
  assert.equal(toneChoiceFromSearch(''), 'aces');
  assert.equal(toneChoiceFromSearch('?foo=1'), 'aces');
  assert.equal(toneChoiceFromSearch(undefined), 'aces');
});

test('tm=neutral and tm=aces pick that candidate', () => {
  assert.equal(toneChoiceFromSearch('?tm=neutral'), 'neutral');
  assert.equal(toneChoiceFromSearch('?tm=aces'), 'aces');
  assert.equal(toneChoiceFromSearch('?x=2&tm=neutral'), 'neutral');
  assert.equal(toneChoiceFromSearch('tm=neutral'), 'neutral');
});

test('an unknown or differently cased tm value falls back to aces', () => {
  assert.equal(toneChoiceFromSearch('?tm=linear'), 'aces');
  assert.equal(toneChoiceFromSearch('?tm=NEUTRAL'), 'aces');
  assert.equal(toneChoiceFromSearch('?tm='), 'aces');
});

test('every candidate has a positive finite exposure, hemisphere and sun intensity', () => {
  for (const choice of TONE_CHOICES) {
    const look = LOOK[choice];
    assert.ok(look, `LOOK.${choice} exists`);
    for (const key of ['exposure', 'hemi', 'sun']) {
      assert.ok(Number.isFinite(look[key]) && look[key] > 0, `LOOK.${choice}.${key} = ${look[key]}`);
    }
  }
});

test('LOOK and its entries are frozen', () => {
  assert.ok(Object.isFrozen(LOOK));
  for (const choice of TONE_CHOICES) assert.ok(Object.isFrozen(LOOK[choice]));
});

test('SUN_DIR is the old sun position (-80, 120, -40) normalised', () => {
  const len = Math.hypot(-80, 120, -40);
  near(SUN_DIR.x, -80 / len);
  near(SUN_DIR.y, 120 / len);
  near(SUN_DIR.z, -40 / len);
  near(Math.hypot(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z), 1);
  assert.ok(Object.isFrozen(SUN_DIR));
});

test('sunPlacement puts the target CABIN_LIFT above the car and the light SUN_DISTANCE along SUN_DIR', () => {
  const car = { x: 150, y: 1.5, z: 202 };
  const { position, target } = sunPlacement(car);
  assert.deepEqual(target, { x: 150, y: 1.5 + CABIN_LIFT, z: 202 });
  near(position.x, 150 + SUN_DIR.x * SUN_DISTANCE);
  near(position.y, 1.5 + CABIN_LIFT + SUN_DIR.y * SUN_DISTANCE);
  near(position.z, 202 + SUN_DIR.z * SUN_DISTANCE);
});

test('CABIN_LIFT centres the shadow frustum inside the cabin (roof 0.3 to 1.8 m above the road)', () => {
  assert.ok(CABIN_LIFT >= 0.5 && CABIN_LIFT <= 1.3, `CABIN_LIFT = ${CABIN_LIFT}`);
});

test('sunPlacement treats a missing car y as 0 and does not change the car', () => {
  const car = Object.freeze({ x: -1.8, z: 150 });
  const { position, target } = sunPlacement(car);
  assert.deepEqual(target, { x: -1.8, y: CABIN_LIFT, z: 150 });
  near(position.y, CABIN_LIFT + SUN_DIR.y * SUN_DISTANCE);
});

test('SUN_DISTANCE is between 4 m (outside a ±2 m frustum) and 100 m', () => {
  assert.ok(SUN_DISTANCE > 4 && SUN_DISTANCE < 100, `SUN_DISTANCE = ${SUN_DISTANCE}`);
});
