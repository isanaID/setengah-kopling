import test from 'node:test'
import assert from 'node:assert/strict'
import { createFpsMeter, formatFps } from '../src/fps-meter.js'

const feed = (meter, dtMs, n) => { for (let i = 0; i < n; i++) meter.frame(dtMs) }

test('300 frames of 16.7 ms plus one of 40 ms: avg about 59 fps, longest 40 ms, one frame over 33 ms', () => {
  const meter = createFpsMeter()
  feed(meter, 16.7, 300)
  meter.frame(40)
  const s = meter.stats()
  assert.ok(s.avgFps >= 59 && s.avgFps < 60, `avgFps ${s.avgFps}`)
  assert.equal(s.maxFrameMs, 40)
  assert.equal(s.over33, 1)
})

test('frames older than the window drop out of every figure', () => {
  const meter = createFpsMeter(1)
  meter.frame(50)            // slow frame, then 1.2 s of smooth frames pushes it out
  feed(meter, 10, 120)
  const s = meter.stats()
  assert.equal(s.maxFrameMs, 10)
  assert.equal(s.over33, 0)
  assert.ok(Math.abs(s.avgFps - 100) < 1e-9, `avgFps ${s.avgFps}`)
})

test('a frame of exactly 33 ms is not counted as over 33 ms', () => {
  const meter = createFpsMeter()
  meter.frame(33)
  meter.frame(33.5)
  assert.equal(meter.stats().over33, 1)
})

test('a single frame longer than the window is still reported', () => {
  const meter = createFpsMeter(1)
  meter.frame(2000)
  const s = meter.stats()
  assert.equal(s.maxFrameMs, 2000)
  assert.equal(s.over33, 1)
  assert.equal(s.avgFps, 0.5)
})

test('no frames yet gives zeros', () => {
  assert.deepEqual(createFpsMeter().stats(), { avgFps: 0, maxFrameMs: 0, over33: 0 })
})

test('zero, negative and non-finite frame times are ignored', () => {
  const meter = createFpsMeter()
  for (const dt of [0, -5, NaN, Infinity, undefined]) meter.frame(dt)
  assert.deepEqual(meter.stats(), { avgFps: 0, maxFrameMs: 0, over33: 0 })
})

test('stats returns a fresh object each call', () => {
  const meter = createFpsMeter()
  meter.frame(20)
  const a = meter.stats()
  a.over33 = 99
  assert.equal(meter.stats().over33, 0)
})

test('a window that is not a positive number throws', () => {
  for (const w of [0, -1, NaN, '5']) assert.throws(() => createFpsMeter(w), RangeError)
})

test('formatFps writes the overlay line in Indonesian with rounded figures', () => {
  assert.equal(formatFps({ avgFps: 59.4, maxFrameMs: 40.2, over33: 1 }), 'FPS 59 · terlama 40 ms · >33 ms: 1')
  assert.equal(formatFps({ avgFps: 0, maxFrameMs: 0, over33: 0 }), 'FPS 0 · terlama 0 ms · >33 ms: 0')
})
