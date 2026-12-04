import test from 'node:test'
import assert from 'node:assert/strict'

// devices.js reads navigator.getGamepads on every call, so the stub only has to exist before
// the first call. `slots` is swapped per test.
let slots = []
Object.defineProperty(globalThis, 'navigator', {
  value: { getGamepads: () => slots },
  configurable: true,
  writable: true,
})

const { listPads, padById, findWheel } = await import('../src/devices.js')

const g29 = { id: 'Logitech G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)', index: 1 }
const a7 = { id: 'A7 Gear Shift (Vendor: 11ff Product: b772)', index: 3 }

test('listPads skips empty slots', () => {
  slots = [null, g29, null, a7]
  const pads = listPads()
  assert.equal(pads.length, 2)
  assert.deepEqual(pads, [g29, a7])
})

test('listPads returns [] when the Gamepad API is missing', () => {
  const saved = globalThis.navigator
  globalThis.navigator = {}
  try {
    assert.deepEqual(listPads(), [])
  } finally {
    globalThis.navigator = saved
  }
})

test('padById finds the pad with exactly that id', () => {
  slots = [null, g29, null, a7]
  assert.equal(padById('A7 Gear Shift (Vendor: 11ff Product: b772)'), a7)
})

test('padById returns null for null, empty or unknown ids', () => {
  slots = [null, g29, null, a7]
  assert.equal(padById(null), null)
  assert.equal(padById(undefined), null)
  assert.equal(padById(''), null)
  assert.equal(padById('x'), null)
})

test('findWheel prefers a Logitech wheel over an earlier pad', () => {
  slots = [a7, g29]
  assert.equal(findWheel(), g29)
})

test('findWheel returns the G29 when both are connected', () => {
  slots = [null, g29, null, a7]
  assert.equal(findWheel(), g29)
})

test('findWheel returns null when the only pad is excluded (shifter never read as wheel)', () => {
  slots = [null, null, null, a7]
  assert.equal(findWheel(new Set([a7.id])), null)
})

test('findWheel falls back to the first pad when no wheel matches and nothing is excluded', () => {
  slots = [null, null, null, a7]
  assert.equal(findWheel(), a7)
})

test('findWheel skips an excluded wheel', () => {
  slots = [g29, a7]
  assert.equal(findWheel(new Set([g29.id])), a7)
})

test('findWheel returns null with no pads', () => {
  slots = []
  assert.equal(findWheel(), null)
})
