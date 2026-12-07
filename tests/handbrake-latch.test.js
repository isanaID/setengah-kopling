import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandbrakeLatch } from '../src/handbrake-latch.js'

// Kunci rem tangan di A (plan peta-nyata-2, Task 7).

test('button: released by the first press after engage', () => {
  const latch = createHandbrakeLatch()
  latch.engage()
  assert.equal(latch.update(false, 'button'), true)
  assert.equal(latch.latched, true)
  assert.equal(latch.update(true, 'button'), true)
  assert.equal(latch.latched, false)
  assert.equal(latch.update(false, 'button'), false)
})

test('button held at engage keeps the latch until let go and pressed again (Review Focus 5)', () => {
  const latch = createHandbrakeLatch()
  latch.engage()
  assert.equal(latch.update(true, 'button'), true)
  assert.equal(latch.latched, true)
  assert.equal(latch.update(false, 'button'), true)
  assert.equal(latch.latched, true)
  assert.equal(latch.update(true, 'button'), true)
  assert.equal(latch.latched, false)
  assert.equal(latch.update(false, 'button'), false)
})

test('reset while the button is held mid-drive: latch stays until the next press', () => {
  const latch = createHandbrakeLatch()
  assert.equal(latch.update(true, 'button'), true) // driver holds the handbrake, not latched
  assert.equal(latch.latched, false)
  latch.engage() // reset to A with the button still down
  assert.equal(latch.update(true, 'button'), true)
  assert.equal(latch.latched, true)
  assert.equal(latch.update(false, 'button'), true)
  assert.equal(latch.update(true, 'button'), true)
  assert.equal(latch.latched, false)
})

test('axis: released as soon as the lever is down', () => {
  const latch = createHandbrakeLatch()
  latch.engage()
  assert.equal(latch.update(true, 'axis'), true)
  assert.equal(latch.latched, true)
  assert.equal(latch.update(false, 'axis'), false)
  assert.equal(latch.latched, false)
})

test('a fresh latch is not latched and passes raw through', () => {
  const latch = createHandbrakeLatch()
  assert.equal(latch.latched, false)
  assert.equal(latch.update(false, 'button'), false)
  assert.equal(latch.update(true, 'button'), true)
})

test('engage again after a release latches again', () => {
  const latch = createHandbrakeLatch()
  latch.engage()
  latch.update(false, 'button'); latch.update(true, 'button'); latch.update(false, 'button')
  assert.equal(latch.latched, false)
  latch.engage()
  assert.equal(latch.latched, true)
  assert.equal(latch.update(false, 'button'), true)
})

test('reset while held after an earlier release: latch stays until let go and pressed again (Review Focus 5)', () => {
  const latch = createHandbrakeLatch()
  latch.engage() // map start
  assert.equal(latch.update(false, 'button'), true)
  assert.equal(latch.update(true, 'button'), true) // the driver releases the latch
  assert.equal(latch.latched, false)
  for (let i = 0; i < 3; i++) assert.equal(latch.update(true, 'button'), true) // Space held while driving
  assert.equal(latch.latched, false)
  latch.engage() // reset to A with Space still held
  assert.equal(latch.update(true, 'button'), true)
  assert.equal(latch.latched, true)
  assert.equal(latch.update(false, 'button'), true) // let go: still latched
  assert.equal(latch.latched, true)
  assert.equal(latch.update(true, 'button'), true) // next press releases
  assert.equal(latch.latched, false)
  assert.equal(latch.update(false, 'button'), false)
})
