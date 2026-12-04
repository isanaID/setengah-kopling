import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LeverReader, LeverGate, ReconnectSync, SHIFTER_RESYNC_S } from '../src/shifter.js';

// Spec §10 no. 4 and Task 5 brief no. 7: when the shifter comes back mid-scenario, the gate is
// synced (not updated) for SHIFTER_RESYNC_S of simulation time, counted with dt, not frames.

const FRAME = 1 / 60;

/** Number of frames step() asks for a sync, starting with the reconnect frame. */
function syncFrames(win, dt, frames = 60) {
  let n = 0;
  for (let f = 0; f < frames; f++) if (win.step(true, dt)) n++;
  return n;
}

test('the resync window is 0.25 s', () => {
  assert.equal(SHIFTER_RESYNC_S, 0.25);
});

test('no sync while the shifter stays connected', () => {
  const win = new ReconnectSync();
  assert.equal(syncFrames(win, FRAME), 0);
});

test('the first frame seen is not a reconnect', () => {
  const win = new ReconnectSync();
  assert.equal(win.step(true, FRAME), false);
});

test('no sync while the shifter stays unplugged', () => {
  const win = new ReconnectSync();
  for (let f = 0; f < 30; f++) assert.equal(win.step(false, FRAME), false);
});

test('unplugged then connected: sync for 0.25 s at 60 Hz (15 frames), then update', () => {
  const win = new ReconnectSync();
  win.step(true, FRAME);
  win.step(false, FRAME);
  assert.equal(syncFrames(win, FRAME), 15);
});

test('the window is time, not frames: 5 frames at dt 0.05, 30 frames at 120 Hz', () => {
  const slow = new ReconnectSync();
  slow.step(false, 0.05);
  assert.equal(syncFrames(slow, 0.05), 5);
  const fast = new ReconnectSync();
  fast.step(false, 1 / 120);
  assert.equal(syncFrames(fast, 1 / 120, 120), 30);
});

test('a new unplug and reconnect restarts the window', () => {
  const win = new ReconnectSync();
  win.step(false, FRAME);
  for (let f = 0; f < 10; f++) win.step(true, FRAME);
  win.step(false, FRAME);
  assert.equal(syncFrames(win, FRAME), 15);
});

test('an unplug inside the window ends it', () => {
  const win = new ReconnectSync();
  win.step(false, FRAME);
  win.step(true, FRAME);
  assert.equal(win.step(false, FRAME), false);
});

test('reset() forgets the previous state, so the next connected frame is not a reconnect', () => {
  const win = new ReconnectSync();
  win.step(false, FRAME);
  win.reset();
  assert.equal(win.step(true, FRAME), false);
});

test('reset() closes a window that is still open', () => {
  const win = new ReconnectSync();
  win.step(false, FRAME);
  assert.equal(win.step(true, FRAME), true);
  win.reset();
  assert.equal(win.step(true, FRAME), false);
});

// ---------------------------------------------------------------- with the real reader and gate

const CFG = { mode: 'buttons', device: 'mock', gears: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 }, handbrake: null };
const sample = on => ({ buttons: Array.from({ length: 10 }, (_, k) => on.includes(k)) });

/**
 * Lever in R, shifter unplugged, then plugged back with buttons 5 and 7 lit for `litFrames`
 * frames before button 5 goes out. Clutch up: every gear request is refused.
 */
function reconnectInR(litFrames) {
  const reader = new LeverReader(CFG), gate = new LeverGate(), win = new ReconnectSync();
  const calls = [];
  const request = g => { calls.push(g); return g === 'N'; };
  gate.sync(reader.read(sample([7])));   // scenario started with the lever already in R
  win.step(true, FRAME);
  const frames = [[null, false], ...Array(litFrames).fill([[5, 7], true]), ...Array(30).fill([[7], true])];
  for (const [on, connected] of frames) {
    const lever = reader.read(on && sample(on));
    if (win.step(connected, FRAME)) gate.sync(lever);
    else gate.update(lever, request);
  }
  return { calls, blocked: gate.blocked };
}

for (const lit of [1, 2, 3]) {
  test(`reconnect in R with button 5 lit ${lit} frame(s): no R request and no grind, R stays blocked`, () => {
    const { calls, blocked } = reconnectInR(lit);
    assert.ok(!calls.includes('R'), `requests: ${calls.join(',')}`);
    assert.equal(blocked, 'R');
  });
}
