// Pure cockpit rig helpers (src/cockpit-rig.js): boot-bend maths, the layout boot-block check,
// load error messages and the hood constant. The module must not import 'three' (Node has no
// node_modules here), so expected numbers are worked out by hand from the three.js r187 formulas
// (Matrix4.makeRotationFromEuler order 'XYZ', MathUtils.smoothstep).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOOD_MATERIAL, HOOD_ENV_INTENSITY, BEND_EPS,
  smoothstep, eulerXYZ, bendBoot, poseMoved, checkBoot, loadError, nodeNotFound,
} from '../src/cockpit-rig.js';

const near = (actual, expected, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);
const nearVec = (actual, expected, eps = 1e-9) => expected.forEach((e, i) => near(actual[i], e, eps));

/** Apply a row-major 3x3 to a vector. */
const apply = (m, [x, y, z]) => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
];

const BOOT = { node: 'GearBoot', baseY: 0.5, topY: 0.7 };
const PIVOT = [0, 0.6, 0];

// --- hood -----------------------------------------------------------------------

test('hood env intensity stays inside the band QA measured within ΔE00 8 (Ruling 23, task-7-qa.md)', () => {
  assert.equal(HOOD_MATERIAL, 'HoodPaint');
  assert.ok(HOOD_ENV_INTENSITY >= 0.1 && HOOD_ENV_INTENSITY <= 0.35, `HOOD_ENV_INTENSITY ${HOOD_ENV_INTENSITY}`);
});

// --- smoothstep -----------------------------------------------------------------

test('smoothstep is 0 at or below min, 1 at or above max, and x²(3 − 2x) between', () => {
  assert.equal(smoothstep(0.4, 0.5, 0.7), 0);
  assert.equal(smoothstep(0.5, 0.5, 0.7), 0);
  assert.equal(smoothstep(0.7, 0.5, 0.7), 1);
  assert.equal(smoothstep(0.9, 0.5, 0.7), 1);
  near(smoothstep(0.6, 0.5, 0.7), 0.5);
  near(smoothstep(0.55, 0.5, 0.7), 0.15625);   // x = 0.25 → 0.0625 · 2.5
});

// --- eulerXYZ -------------------------------------------------------------------

test('eulerXYZ of zero angles is the identity', () => {
  assert.deepEqual(eulerXYZ(0, 0, 0).map((v) => v + 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
});

test('eulerXYZ is right-handed about each axis', () => {
  nearVec(apply(eulerXYZ(Math.PI / 2, 0, 0), [0, 1, 0]), [0, 0, 1]);   // x turns +y to +z
  nearVec(apply(eulerXYZ(0, Math.PI / 2, 0), [0, 0, 1]), [1, 0, 0]);   // y turns +z to +x
  nearVec(apply(eulerXYZ(0, 0, Math.PI / 2), [1, 0, 0]), [0, 1, 0]);   // z turns +x to +y
});

test('eulerXYZ composes as Rx · Ry · Rz like three.js order XYZ (z applied first)', () => {
  // Rz(90°) takes +x to +y, then Rx(90°) takes +y to +z.
  nearVec(apply(eulerXYZ(Math.PI / 2, 0, Math.PI / 2), [1, 0, 0]), [0, 0, 1]);
  // Rx · Ry · Rz with all three non-zero, against the r187 element formulas.
  const [x, y, z] = [0.3, -0.2, 0.5];
  const [a, b, c, d, e, f] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
  nearVec(eulerXYZ(x, y, z), [
    c * e, -c * f, d,
    a * f + b * e * d, a * e - b * f * d, -b * c,
    b * f - a * e * d, b * e + a * f * d, a * c,
  ]);
});

// --- bendBoot -------------------------------------------------------------------

/** Three rest vertices: below the base, at the middle, above the top; all normals +y. */
const restBoot = () => ({
  P: Float32Array.from([0.1, 0.4, 0.05, 0, 0.6, 0, 0, 0.8, 0]),
  N: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]),
});

test('bendBoot with the lever upright returns the rest pose in new arrays', () => {
  const rest = restBoot();
  const out = bendBoot(rest.P, rest.N, PIVOT, { side: 0, fore: 0 }, BOOT);
  assert.notEqual(out.P, rest.P);
  assert.notEqual(out.N, rest.N);
  nearVec(out.P, rest.P, 1e-7);
  nearVec(out.N, rest.N, 1e-7);
});

test('bendBoot leaves vertices at or below baseY where they are and does not touch the rest arrays', () => {
  const rest = restBoot();
  const before = Array.from(rest.P);
  const out = bendBoot(rest.P, rest.N, PIVOT, { side: 0.16, fore: 0.22 }, BOOT);
  nearVec(out.P.slice(0, 3), [0.1, 0.4, 0.05], 1e-7);
  nearVec(out.N.slice(0, 3), [0, 1, 0], 1e-7);
  assert.deepEqual(Array.from(rest.P), before);
});

test('bendBoot turns vertices at or above topY fully with the lever about its pivot', () => {
  const rest = restBoot();
  const tilt = { side: 0.16, fore: 0.22 };
  const out = bendBoot(rest.P, rest.N, PIVOT, tilt, BOOT);
  const R = eulerXYZ(tilt.fore, 0, -tilt.side);
  const top = apply(R, [0, 0.8 - 0.6, 0]).map((v, i) => v + PIVOT[i]);
  nearVec(out.P.slice(6, 9), top, 1e-6);
  nearVec(out.N.slice(6, 9), apply(R, [0, 1, 0]), 1e-6);
});

test('bendBoot moves a mid-height vertex by the smoothstep weight (0.5 at the middle)', () => {
  // Put the middle vertex 0.1 m above the pivot so it actually moves when turned.
  const P = Float32Array.from([0, 0.6, 0.1]);
  const N = Float32Array.from([0, 0, 1]);
  const boot = { node: 'GearBoot', baseY: 0.5, topY: 0.7 };
  const tilt = { side: 0, fore: 0.3 };
  const out = bendBoot(P, N, PIVOT, tilt, boot);
  const R = eulerXYZ(0.3, 0, 0);
  const turned = apply(R, [0, 0, 0.1]).map((v, i) => v + PIVOT[i]);
  nearVec(out.P, [0, 0.6 + (turned[1] - 0.6) * 0.5, 0.1 + (turned[2] - 0.1) * 0.5], 1e-6);
  // Normal: lerp halfway toward the turned normal, then normalise.
  const rn = apply(R, [0, 0, 1]);
  const mix = [0, rn[1] * 0.5, 0.5 + rn[2] * 0.5];
  const len = Math.hypot(...mix);
  nearVec(out.N, mix.map((v) => v / len), 1e-6);
});

test('bendBoot follows the knob: side > 0 moves the boot top to +x, fore > 0 moves it to +z', () => {
  const rest = restBoot();
  const left = bendBoot(rest.P, rest.N, PIVOT, { side: 0.16, fore: 0 }, BOOT);
  const ahead = bendBoot(rest.P, rest.N, PIVOT, { side: 0, fore: 0.22 }, BOOT);
  assert.ok(left.P[6] > 0.01, `top x ${left.P[6]} should be > 0`);
  near(left.P[8], 0, 1e-7);
  assert.ok(ahead.P[8] > 0.01, `top z ${ahead.P[8]} should be > 0`);
  near(ahead.P[6], 0, 1e-7);
});

test('bendBoot works without normals and returns N as null', () => {
  const rest = restBoot();
  const out = bendBoot(rest.P, null, PIVOT, { side: 0.16, fore: 0 }, BOOT);
  assert.equal(out.N, null);
  assert.equal(out.P.length, 9);
});

// --- poseMoved ------------------------------------------------------------------

test('poseMoved is true only when side or fore changed by more than BEND_EPS', () => {
  assert.ok(BEND_EPS > 0 && BEND_EPS < 1e-3);
  const a = { side: 0.1, fore: 0.2 };
  assert.equal(poseMoved(a, { ...a }), false);
  assert.equal(poseMoved(a, { side: 0.1 + BEND_EPS / 2, fore: 0.2 }), false);
  assert.equal(poseMoved(a, { side: 0.1 + BEND_EPS * 2, fore: 0.2 }), true);
  assert.equal(poseMoved(a, { side: 0.1, fore: 0.2 - BEND_EPS * 2 }), true);
  assert.equal(poseMoved(null, a), true);
});

// --- checkBoot ------------------------------------------------------------------

const layoutWith = (boot) => ({ parts: { lever: { file: 'lever.glb', pivot: [0, 0, 0], ...(boot === undefined ? {} : { boot }) } } });

test('checkBoot returns the boot block of a good layout', () => {
  assert.deepEqual(checkBoot(layoutWith({ node: 'GearBoot', baseY: 0.535, topY: 0.7025 })),
    { node: 'GearBoot', baseY: 0.535, topY: 0.7025 });
});

test('checkBoot rejects a missing or non-object boot block with a layout.json path', () => {
  for (const boot of [undefined, null, 3, 'GearBoot', []]) {
    assert.throws(() => checkBoot(layoutWith(boot)), /^Error: layout\.json: parts\.lever\.boot: expected an object$/);
  }
  assert.throws(() => checkBoot({}), /^Error: layout\.json: parts\.lever\.boot: expected an object$/);
});

test('checkBoot rejects a missing or empty node name', () => {
  for (const node of [undefined, '', 7]) {
    assert.throws(() => checkBoot(layoutWith({ node, baseY: 0.5, topY: 0.7 })),
      /^Error: layout\.json: parts\.lever\.boot\.node: expected a non-empty string$/);
  }
});

test('checkBoot rejects a missing or non-finite baseY or topY', () => {
  for (const baseY of [undefined, NaN, '0.5', Infinity]) {
    assert.throws(() => checkBoot(layoutWith({ node: 'GearBoot', baseY, topY: 0.7 })),
      /^Error: layout\.json: parts\.lever\.boot\.baseY: expected a finite number$/);
  }
  for (const topY of [undefined, NaN, null]) {
    assert.throws(() => checkBoot(layoutWith({ node: 'GearBoot', baseY: 0.5, topY })),
      /^Error: layout\.json: parts\.lever\.boot\.topY: expected a finite number$/);
  }
});

test('checkBoot rejects topY at or below baseY', () => {
  for (const topY of [0.5, 0.4]) {
    assert.throws(() => checkBoot(layoutWith({ node: 'GearBoot', baseY: 0.5, topY })),
      /^Error: layout\.json: parts\.lever\.boot\.topY: expected a number above baseY$/);
  }
});

// --- error messages -------------------------------------------------------------

test('loadError builds "<file>: <reason>" from an Error, a string or anything else', () => {
  const e = loadError('wheel.glb', new Error('fetch for "/assets/cockpit/wheel.glb" responded with 404: Not Found'));
  assert.ok(e instanceof Error);
  assert.equal(e.message, 'wheel.glb: fetch for "/assets/cockpit/wheel.glb" responded with 404: Not Found');
  assert.equal(loadError('layout.json', 'bad JSON').message, 'layout.json: bad JSON');
  assert.equal(loadError('lever.glb', undefined).message, 'lever.glb: unknown error');
});

test('loadError keeps a message that already names the file instead of doubling the prefix', () => {
  const inner = new Error('layout.json: parts.lever.boot: expected an object');
  assert.equal(loadError('layout.json', inner).message, 'layout.json: parts.lever.boot: expected an object');
});

test('nodeNotFound names cockpit.glb and the missing node', () => {
  const e = nodeNotFound('GearBoot');
  assert.ok(e instanceof Error);
  assert.equal(e.message, 'cockpit.glb: node GearBoot not found');
});
