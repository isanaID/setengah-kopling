import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LeverReader, LeverGate, gearValue, shifterKeyCodes } from '../src/shifter.js';

// Mock layout: buttons 0-5 are gears 1-6, button 7 is R, button 8 is the handbrake,
// button 9 is not mapped (like a Low/Hi range selector that stays latched).
const BUTTON_CFG = {
  mode: 'buttons',
  device: 'mock shifter',
  gears: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 },
  handbrake: { kind: 'button', device: 'mock shifter', index: 8 },
};

const KEY_CFG = {
  mode: 'keys',
  device: null,
  momentary: false,
  gears: { 1: 'Digit1', 2: 'Digit2', 3: 'Digit3', 4: 'Digit4', 5: 'Digit5', 6: 'Digit6', R: 'KeyR' },
  handbrake: { kind: 'key', code: 'KeyP' },
};

const GRID_CFG = {
  mode: 'axes',
  device: 'mock grid',
  gears: { 1: [-1, -1], 2: [-1, 1] },
  axes: { x: 0, y: 1, neutral: [0, 0], radius: 0.3 },
  handbrake: null,
};

/** Builds a buttons array with the given indices pressed. */
const pressed = (...indices) => {
  const buttons = new Array(10).fill(false);
  for (const i of indices) buttons[i] = true;
  return { buttons };
};

test('gearValue turns mapping keys into drivetrain gears', () => {
  assert.equal(gearValue('R'), 'R');
  assert.equal(gearValue('3'), 3);
});

// --- LeverReader: buttons mode ---

test('reads the lever position from the single active gear button', () => {
  const reader = new LeverReader(BUTTON_CFG);
  assert.equal(reader.read(pressed(2)), 3);
});

test('reads neutral when no gear button is active', () => {
  const reader = new LeverReader(BUTTON_CFG);
  assert.equal(reader.read(pressed()), null);
});

test('ignores an active button that is not mapped to any gear', () => {
  const reader = new LeverReader(BUTTON_CFG);
  assert.equal(reader.read(pressed(9)), null);
});

test('reads neutral when the shifter sample is null or undefined (unplugged)', () => {
  const reader = new LeverReader(BUTTON_CFG);
  reader.read(pressed(2));
  assert.equal(reader.read(null), null);
  reader.read(pressed(2));
  assert.equal(reader.read(undefined), null);
});

test('reads neutral when two gear buttons are lit in the first frame after an unplug', () => {
  const reader = new LeverReader(BUTTON_CFG);
  assert.equal(reader.read(pressed(5)), 6);
  assert.equal(reader.read(null), null);
  assert.equal(reader.read(pressed(5, 7)), null);
});

test('momentary mode forgets the last tapped gear after an unplug', () => {
  const reader = new LeverReader({ ...KEY_CFG, momentary: true });
  assert.equal(reader.read({ keyDowns: new Set(['Digit3']) }), 3);
  assert.equal(reader.read(null), null);
  assert.equal(reader.read({ keyDowns: new Set() }), null);
});

test('picks the newly active gear when a second button joins (6 then R)', () => {
  const reader = new LeverReader(BUTTON_CFG);
  assert.equal(reader.read(pressed(5)), 6);
  assert.equal(reader.read(pressed(5, 7)), 'R');
});

test('keeps the previous position when two gears are active from the first frame', () => {
  const reader = new LeverReader(BUTTON_CFG);
  assert.equal(reader.read(pressed(5, 7)), null);
});

test('keeps gear 3 when buttons 5 and 7 both appear in one frame and button 2 is released', () => {
  const reader = new LeverReader(BUTTON_CFG);
  assert.equal(reader.read(pressed(2)), 3);
  assert.equal(reader.read(pressed(5, 7)), 3);
});

test('keeps the previous position while several gears stay active and none is new', () => {
  const reader = new LeverReader(BUTTON_CFG);
  reader.read(pressed(5));
  assert.equal(reader.read(pressed(5, 7)), 'R');
  assert.equal(reader.read(pressed(5, 7)), 'R');
});

test('falls back to the remaining gear when the newer one is released', () => {
  const reader = new LeverReader(BUTTON_CFG);
  reader.read(pressed(5));
  reader.read(pressed(5, 7));
  assert.equal(reader.read(pressed(5)), 6);
});

test('buttons mode never reports a tap', () => {
  const reader = new LeverReader(BUTTON_CFG);
  reader.read(pressed(2));
  assert.equal(reader.tapped, false);
});

// --- LeverReader: keyboard held ---

test('keyboard held mode reads the held gear key', () => {
  const reader = new LeverReader(KEY_CFG);
  assert.equal(reader.read({ heldKeys: new Set(['Digit2']) }), 2);
});

test('keyboard held mode reads neutral when nothing is held', () => {
  const reader = new LeverReader(KEY_CFG);
  assert.equal(reader.read({ heldKeys: new Set() }), null);
});

test('keyboard held mode ignores keys that are not gears', () => {
  const reader = new LeverReader(KEY_CFG);
  assert.equal(reader.read({ heldKeys: new Set(['KeyP']) }), null);
});

// --- LeverReader: keyboard momentary ---

test('momentary mode reads the tapped gear and flags the tap for one frame only', () => {
  const reader = new LeverReader({ ...KEY_CFG, momentary: true });
  assert.equal(reader.read({ keyDowns: new Set(['Digit3']) }), 3);
  assert.equal(reader.tapped, true);
  assert.equal(reader.read({ keyDowns: new Set() }), 3);
  assert.equal(reader.tapped, false);
});

test('momentary mode uses the last gear tapped when several arrive in one frame', () => {
  const reader = new LeverReader({ ...KEY_CFG, momentary: true });
  assert.equal(reader.read({ keyDowns: new Set(['Digit2', 'Digit4']) }), 4);
});

test('momentary mode ignores taps on keys that are not gears', () => {
  const reader = new LeverReader({ ...KEY_CFG, momentary: true });
  assert.equal(reader.read({ keyDowns: new Set(['KeyP']) }), null);
  assert.equal(reader.tapped, false);
});

test('momentary mode does not read neutral from held keys', () => {
  const reader = new LeverReader({ ...KEY_CFG, momentary: true });
  reader.read({ keyDowns: new Set(['Digit3']) });
  assert.equal(reader.read({ heldKeys: new Set(), keyDowns: new Set() }), 3);
});

test('momentary mode reads neutral when the sample is null', () => {
  const reader = new LeverReader({ ...KEY_CFG, momentary: true });
  reader.read({ keyDowns: new Set(['Digit3']) });
  assert.equal(reader.read(null), null);
  assert.equal(reader.tapped, false);
});

// --- LeverReader: analog grid ---

test('grid mode reads the nearest gear point inside the radius', () => {
  const reader = new LeverReader(GRID_CFG);
  assert.equal(reader.read({ axes: [-0.9, -0.95] }), 1);
});

test('grid mode reads neutral at the neutral point', () => {
  const reader = new LeverReader(GRID_CFG);
  assert.equal(reader.read({ axes: [0, 0] }), null);
});

test('grid mode reads neutral when the stick is outside every radius', () => {
  const reader = new LeverReader(GRID_CFG);
  assert.equal(reader.read({ axes: [-0.5, 0] }), null);
});

test('grid mode picks the closer of two gear points', () => {
  const reader = new LeverReader(GRID_CFG);
  assert.equal(reader.read({ axes: [-0.9, 0.9] }), 2);
});

test('grid mode needs a distance strictly below the radius', () => {
  const reader = new LeverReader({ ...GRID_CFG, axes: { ...GRID_CFG.axes, radius: 0.5 } });
  assert.equal(reader.read({ axes: [-0.5, -1] }), null);
});

test('grid mode reads neutral when the sample is null', () => {
  const reader = new LeverReader(GRID_CFG);
  assert.equal(reader.read(null), null);
});

test('a null shifter config always reads neutral', () => {
  const reader = new LeverReader(null);
  assert.equal(reader.read(pressed(2)), null);
});

test('rejects an unknown shifter mode', () => {
  assert.throws(() => new LeverReader({ mode: 'pedals', gears: {} }), /mode/);
});

test('rejects an unknown shifter mode with a RangeError', () => {
  assert.throws(() => new LeverReader({ mode: 'pedals', gears: {} }), RangeError);
});

test('rejects a missing, null or array gears field in every mode', () => {
  for (const base of [BUTTON_CFG, KEY_CFG, GRID_CFG]) {
    for (const gears of [undefined, null, [], 'x']) {
      assert.throws(
        () => new LeverReader({ ...base, gears }),
        (err) => err instanceof TypeError && /shifter\.gears must be an object/.test(err.message),
      );
    }
  }
});

test('axes mode rejects a missing or non-object axes field', () => {
  for (const axes of [undefined, null, [], 3]) {
    assert.throws(
      () => new LeverReader({ ...GRID_CFG, axes }),
      (err) => err instanceof TypeError && /shifter\.axes must be an object/.test(err.message),
    );
  }
});

test('axes mode rejects axes.x and axes.y that are not non-negative integers', () => {
  for (const field of ['x', 'y']) {
    for (const bad of [undefined, -1, 1.5, '0', NaN, null]) {
      assert.throws(
        () => new LeverReader({ ...GRID_CFG, axes: { ...GRID_CFG.axes, [field]: bad } }),
        (err) => err instanceof TypeError && err.message.includes(`shifter.axes.${field} must be a non-negative integer`),
      );
    }
  }
});

test('axes mode rejects an axes.radius that is not a positive number', () => {
  for (const bad of [undefined, 0, -0.3, NaN, Infinity, '0.3', null]) {
    assert.throws(
      () => new LeverReader({ ...GRID_CFG, axes: { ...GRID_CFG.axes, radius: bad } }),
      (err) => err instanceof TypeError && /shifter\.axes\.radius must be a positive number/.test(err.message),
    );
  }
});

test('buttons and keys modes do not require an axes field', () => {
  assert.doesNotThrow(() => new LeverReader(BUTTON_CFG));
  assert.doesNotThrow(() => new LeverReader(KEY_CFG));
});

test('axes mode accepts axis index 0 and a small positive radius', () => {
  assert.doesNotThrow(
    () => new LeverReader({ ...GRID_CFG, axes: { x: 0, y: 0, neutral: [0, 0], radius: 0.01 } }),
  );
});

// --- LeverGate ---

/**
 * Fake drivetrain request: accepts a gear only when the clutch is down, or for N.
 * `refuse` names one gear that is refused even with the clutch down (like R while moving).
 */
function makeRequest(state, { refuse = null } = {}) {
  const calls = [];
  const request = (g) => {
    calls.push(g);
    if (g === 'N') return true;
    if (g === refuse) return false;
    return state.clutchDown;
  };
  return { request, calls };
}

test('neutral to gear with the clutch down requests the gear and is not blocked', () => {
  const state = { clutchDown: true };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(1, request);
  assert.deepEqual(calls, [1]);
  assert.equal(gate.isBlocked, false);
});

test('neutral to gear without the clutch requests N and blocks that position', () => {
  const state = { clutchDown: false };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(3, request);
  assert.deepEqual(calls, [3, 'N']);
  assert.equal(gate.blocked, 3);
  assert.equal(gate.isBlocked, true);
});

test('pressing the clutch with the lever parked in a blocked gear makes no new request', () => {
  const state = { clutchDown: false };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(3, request);
  calls.length = 0;
  state.clutchDown = true;
  gate.update(3, request);
  assert.deepEqual(calls, []);
  assert.equal(gate.blocked, 3);
});

test('moving the lever back to neutral requests N and clears the block', () => {
  const state = { clutchDown: false };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(3, request);
  calls.length = 0;
  gate.update(null, request);
  assert.deepEqual(calls, ['N']);
  assert.equal(gate.blocked, null);
  assert.equal(gate.isBlocked, false);
});

test('jumping straight from 2 to 3 without the clutch ends in N, blocked at 3', () => {
  const state = { clutchDown: true };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(2, request);
  calls.length = 0;
  state.clutchDown = false;
  gate.update(3, request);
  assert.deepEqual(calls, [3, 'N']);
  assert.equal(gate.blocked, 3);
});

test('a reverse refused with the clutch down requests N and blocks at R', () => {
  const state = { clutchDown: true };
  const { request, calls } = makeRequest(state, { refuse: 'R' });
  const gate = new LeverGate();
  gate.update('R', request);
  assert.deepEqual(calls, ['R', 'N']);
  assert.equal(gate.blocked, 'R');
});

test('a successful request after a blocked one clears the block', () => {
  const state = { clutchDown: false };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(3, request);
  assert.deepEqual(calls, [3, 'N']);
  calls.length = 0;
  state.clutchDown = true;
  gate.update(4, request);
  assert.deepEqual(calls, [4]);
  assert.equal(gate.blocked, null);
  assert.equal(gate.lever, 4);
});

test('sync with the lever in gear blocks it without any request', () => {
  const state = { clutchDown: true };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.sync(4);
  assert.equal(gate.blocked, 4);
  assert.equal(gate.lever, 4);
  gate.update(4, request);
  assert.deepEqual(calls, []);
});

test('sync with the lever in neutral leaves the gate unblocked', () => {
  const gate = new LeverGate();
  gate.sync(4);
  gate.sync(null);
  assert.equal(gate.blocked, null);
  assert.equal(gate.lever, null);
});

test('after sync in gear, moving the lever to neutral and back engages normally', () => {
  const state = { clutchDown: true };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.sync(4);
  gate.update(null, request);
  gate.update(4, request);
  assert.deepEqual(calls, ['N', 4]);
  assert.equal(gate.blocked, null);
});

test('a tap on the same lever position requests the gear again (momentary)', () => {
  const state = { clutchDown: false };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(3, request);
  calls.length = 0;
  state.clutchDown = true;
  gate.update(3, request, true);
  assert.deepEqual(calls, [3]);
  assert.equal(gate.blocked, null);
});

test('an unchanged neutral lever makes no request', () => {
  const state = { clutchDown: true };
  const { request, calls } = makeRequest(state);
  const gate = new LeverGate();
  gate.update(null, request);
  assert.deepEqual(calls, []);
});

// --- shifterKeyCodes ---

test('keyboard mode lists every gear key plus the handbrake key', () => {
  const codes = shifterKeyCodes(KEY_CFG);
  assert.ok(codes.has('Digit1'));
  assert.ok(codes.has('KeyR'));
  assert.ok(codes.has('KeyP'));
  assert.equal(codes.size, 8);
});

test('keyboard mode without a key handbrake lists only gear keys', () => {
  const codes = shifterKeyCodes({ ...KEY_CFG, handbrake: null });
  assert.equal(codes.size, 7);
});

test('buttons mode, axes mode and null config list no keyboard codes', () => {
  assert.equal(shifterKeyCodes(BUTTON_CFG).size, 0);
  assert.equal(shifterKeyCodes(GRID_CFG).size, 0);
  assert.equal(shifterKeyCodes(null).size, 0);
});

test('buttons mode with a keyboard handbrake lists only the handbrake key', () => {
  const codes = shifterKeyCodes({ ...BUTTON_CFG, handbrake: { kind: 'key', code: 'KeyE' } });
  assert.deepEqual([...codes], ['KeyE']);
});
