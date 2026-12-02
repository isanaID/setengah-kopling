import test from 'node:test'
import assert from 'node:assert/strict'

// input.js reads localStorage, addEventListener and navigator.getGamepads when imported and
// constructed, so minimal browser stubs go in first and the module is imported afterwards.
const STORE_KEY = 'setengah-kopling.mapping.v1'
const FRAME = 1 / 60

const store = new Map()
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)) },
  removeItem: k => { store.delete(k) },
}

const handlers = { keydown: [], keyup: [] }
globalThis.addEventListener = (type, fn) => { (handlers[type] ??= []).push(fn) }
/** Sends a keyboard event to every registered listener (old Input instances ignore it harmlessly). */
const send = (type, code) => { for (const fn of handlers[type]) fn({ code, repeat: false }) }

let pads = []
Object.defineProperty(globalThis, 'navigator', {
  value: { getGamepads: () => pads },
  configurable: true,
  writable: true,
})

const { Input } = await import('../src/input.js')

/** Fake wheel: steering centred, throttle (axis 2) and brake (axis 5) released, no buttons pressed (16 by default, so indices 12-14 exist). */
function fakePad(buttonCount = 16) {
  return {
    id: 'Logitech G29 (fake)',
    axes: [0, 0, 1, 0, 0, 1],
    buttons: Array.from({ length: buttonCount }, () => ({ pressed: false })),
  }
}

/** Mapping with throttle/brake on the fake pad and the clutch step skipped (auto clutch). */
const AUTO_MAP = {
  steer: { axis: 0, invert: false, deadzone: 0 },
  throttle: { axis: 2, released: 1, pressed: -1 },
  brake: { axis: 5, released: 1, pressed: -1 },
  clutch: { axis: null, released: 0, pressed: 1 },
  buttons: { indLeft: 5, indRight: 4, reset: 9 },
}

/** Fresh Input with the given saved mapping (or none) and pad list. */
function freshInput({ saved = null, padList = [] } = {}) {
  store.clear()
  if (saved) store.set(STORE_KEY, JSON.stringify(saved))
  pads = padList
  return new Input()
}

/** Polls `seconds` worth of 1/60 s frames; returns the last state. */
function pollFor(input, seconds) {
  let s
  for (let t = 0; t < seconds - 1e-9; t += FRAME) s = input.poll(FRAME)
  return s
}

test('needsGearButtonsHint: true for a saved mapping without gearUp, gearDown and start', () => {
  const input = freshInput({ saved: { steer: { axis: 0 }, buttons: { indLeft: 5, indRight: 4, reverse: 1 } } })
  assert.equal(input.needsGearButtonsHint(), true)
})

test('needsGearButtonsHint: false when no mapping is saved', () => {
  const input = freshInput()
  assert.equal(input.needsGearButtonsHint(), false)
})

test('auto clutch mode: pressing Shift gives clutch 1 on the first frame, releasing returns to null', () => {
  const input = freshInput({ saved: AUTO_MAP, padList: [fakePad()] })
  assert.equal(input.poll(FRAME).clutch, null, 'auto clutch before Shift')
  send('keydown', 'ShiftLeft')
  assert.equal(input.poll(FRAME).clutch, 1, 'first frame with Shift held')
  assert.equal(input.poll(FRAME).clutch, 1, 'second frame with Shift held')
  send('keyup', 'ShiftLeft')
  assert.equal(input.poll(FRAME).clutch, null, 'first frame after release')
})

test('keyboard mode: Shift ramps up within 0.3 s and falls about half way 1 s after release', () => {
  const input = freshInput()
  send('keydown', 'ShiftLeft')
  const held = pollFor(input, 0.3).clutch
  assert.ok(held > 0.9, `held 0.3 s → ${held}`)
  send('keyup', 'ShiftLeft')
  const released = pollFor(input, 1).clutch
  assert.ok(released > 0.3 && released < 0.7, `released 1 s → ${released}`)
})

test('keyboard Digit6 gives actions.gear 6', () => {
  const input = freshInput()
  send('keydown', 'Digit6')
  assert.equal(input.poll(FRAME).actions.gear, 6)
  send('keyup', 'Digit6')
})

test('keyboard Digit3 gives actions.gear 3', () => {
  const input = freshInput()
  send('keydown', 'Digit3')
  assert.equal(input.poll(FRAME).actions.gear, 3)
  send('keyup', 'Digit3')
  assert.equal(input.poll(FRAME).actions.gear, null, 'edge only, not held')
})

test('keyboard KeyI gives actions.start', () => {
  const input = freshInput()
  send('keydown', 'KeyI')
  assert.equal(input.poll(FRAME).actions.start, true)
  send('keyup', 'KeyI')
})

test('override clutch 0.5 replaces state.clutch', () => {
  const input = freshInput()
  input.override = { clutch: 0.5 }
  assert.equal(input.poll(FRAME).clutch, 0.5)
  assert.equal(input.state.clutch, 0.5)
})

// ---- G29 path: calibrated clutch pedal and gear / start buttons

/** Saved mapping with the clutch pedal on axis 1 (released 1, pressed -1) and gear/start buttons 12-14. */
const G29_MAP = {
  ...AUTO_MAP,
  clutch: { axis: 1, released: 1, pressed: -1 },
  buttons: { indLeft: 5, indRight: 4, reset: 9, gearUp: 12, gearDown: 13, start: 14 },
}

/** Fresh Input on a fake pad; returns both so tests can move axes and buttons between polls. */
function padInput(map) {
  const pad = fakePad()
  const input = freshInput({ saved: map, padList: [pad] })
  return { input, pad }
}

test('G29 clutch pedal: raw 1, -1, 0 give clutch 0, 1, 0.5 once the pedal has been touched', () => {
  const { input, pad } = padInput(G29_MAP)
  pad.axes[1] = 1
  assert.equal(input.poll(FRAME).clutch, 0)
  pad.axes[1] = -1
  assert.equal(input.poll(FRAME).clutch, 1)
  pad.axes[1] = 0
  assert.equal(input.poll(FRAME).clutch, 0.5)
})

test('G29 clutch pedal: raw 0 before the pedal is touched reads as clutch 0', () => {
  const { input, pad } = padInput(G29_MAP)
  pad.axes[1] = 0
  assert.equal(input.poll(FRAME).clutch, 0)
})

test('G29 gearUp, gearDown and start buttons act only on the rising edge', () => {
  const { input, pad } = padInput(G29_MAP)
  const press = (idx, pressed) => { pad.buttons[idx].pressed = pressed }

  press(12, true)
  assert.equal(input.poll(FRAME).actions.gear, 'up')
  assert.equal(input.poll(FRAME).actions.gear, null)
  assert.equal(input.poll(FRAME).actions.gear, null)
  press(12, false)
  input.poll(FRAME)

  press(13, true)
  assert.equal(input.poll(FRAME).actions.gear, 'down')
  assert.equal(input.poll(FRAME).actions.gear, null)
  press(13, false)
  input.poll(FRAME)

  press(14, true)
  assert.equal(input.poll(FRAME).actions.start, true)
  assert.equal(input.poll(FRAME).actions.start, false)
  assert.equal(input.poll(FRAME).actions.start, false)
})

test('G29 old buttons.reverse in a saved mapping gives no action', () => {
  const { input, pad } = padInput({ ...G29_MAP, buttons: { ...G29_MAP.buttons, reverse: 1 } })
  pad.buttons[1].pressed = true
  const { actions } = input.poll(FRAME)
  assert.equal(actions.reverse, undefined)
  assert.equal(actions.gear, null)
})

test('G29 mapping without a clutch key gives clutch null (auto clutch) without error', () => {
  const { throttle, brake } = G29_MAP
  const { input } = padInput({ steer: { axis: 0 }, throttle, brake, buttons: {} })
  assert.equal(input.poll(FRAME).clutch, null)
})

test('G29 mapping with only steer does not throw and polls a valid state', () => {
  const { input } = padInput({ steer: { axis: 0 } })
  let state
  assert.doesNotThrow(() => { state = input.poll(FRAME) })
  assert.equal(state.throttle, 0)
  assert.equal(state.brake, 0)
})
