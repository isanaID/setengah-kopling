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

// ---- Task 3: every connected gamepad is read per role, matched by id (never by slot)

const { mock } = await import('node:test')
const { Calibrator } = await import('../src/input.js')
const inputModule = await import('../src/input.js')

const STORE_KEY_V2 = 'setengah-kopling.mapping.v2'
const G29_ID = 'G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)'
const A7_ID = 'A7 Gear Shift (Vendor: 11ff Product: b772)'

/** G29: 10 axes (throttle on 2 and brake on 5 released at 1), 25 buttons. */
function g29Pad() {
  return {
    id: G29_ID,
    axes: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0],
    buttons: Array.from({ length: 25 }, () => ({ pressed: false })),
  }
}

/** A7 shifter: two idle axes at 0, 10 buttons. */
function a7Pad() {
  return {
    id: A7_ID,
    axes: [0, 0],
    buttons: Array.from({ length: 10 }, () => ({ pressed: false })),
  }
}

const g29Role = (extra) => ({ device: G29_ID, ...extra })

const V2_BASE = {
  v: 2,
  steer: g29Role({ axis: 0, invert: false, deadzone: 0 }),
  throttle: g29Role({ axis: 2, released: 1, pressed: -1 }),
  brake: g29Role({ axis: 5, released: 1, pressed: -1 }),
  clutch: g29Role({ axis: null, released: 0, pressed: 1 }),
  buttons: { indLeft: g29Role({ index: 5 }), indRight: g29Role({ index: 4 }), reset: g29Role({ index: 9 }) },
  shifter: null,
}

const BUTTON_SHIFTER = {
  mode: 'buttons',
  device: A7_ID,
  gears: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 },
  handbrake: { kind: 'button', device: A7_ID, index: 8 },
}

/** Fresh Input with a saved v2 mapping (shifter given) and the given pad list. */
function v2Input({ shifter = BUTTON_SHIFTER, over = {}, padList }) {
  store.clear()
  store.set(STORE_KEY_V2, JSON.stringify({ ...V2_BASE, ...over, shifter }))
  pads = padList
  return new Input()
}

const press = (pad, idx, pressed = true) => { pad.buttons[idx].pressed = pressed }

test('lever: A7 button 2 reads as gear 3, no button as neutral, button 9 alone as neutral', () => {
  const a7 = a7Pad()
  const input = v2Input({ padList: [a7, g29Pad()] })
  assert.equal(input.poll(FRAME).lever, null)
  press(a7, 9)
  assert.equal(input.poll(FRAME).lever, null, 'button 9 is not a gear')
  press(a7, 9, false)
  press(a7, 2)
  assert.equal(input.poll(FRAME).lever, 3)
})

test('lever: shifter handbrake button 8 sets state.handbrake and releasing clears it (no Space)', () => {
  const a7 = a7Pad()
  const input = v2Input({ padList: [a7, g29Pad()] })
  assert.equal(input.poll(FRAME).handbrake, false)
  press(a7, 8)
  assert.equal(input.poll(FRAME).handbrake, true)
  press(a7, 8, false)
  assert.equal(input.poll(FRAME).handbrake, false)
})

test('steering is read from the G29 by id with the A7 in slot 0 and the G29 in slot 1', () => {
  const g29 = g29Pad()
  g29.axes[0] = 0.5
  const input = v2Input({ padList: [a7Pad(), g29] })
  const s = input.poll(FRAME)
  assert.equal(s.steer, 0.5)
  assert.equal(s.source, 'pad')
})

test('G29 unplugged, shifter still there: a G29 role falls back to the keyboard without error', () => {
  const input = v2Input({ padList: [a7Pad()] })
  let s
  assert.doesNotThrow(() => { s = input.poll(FRAME) })
  assert.equal(s.source, 'keyboard')
  assert.equal(s.steer, 0)
})

test('G29 unplugged: roles saved with device null never use the A7 as the wheel', () => {
  const a7 = a7Pad()
  a7.axes[0] = 0.8
  const nullRole = (extra) => ({ device: null, ...extra })
  const over = {
    steer: nullRole({ axis: 0, invert: false, deadzone: 0 }),
    throttle: nullRole({ axis: 1, released: 0, pressed: 1 }),
    brake: nullRole({ axis: 1, released: 0, pressed: 1 }),
  }
  const input = v2Input({ over, padList: [a7] })
  const s = input.poll(FRAME)
  assert.equal(s.source, 'keyboard')
  assert.equal(s.steer, 0)
})

test('a button shifter on the G29 itself keeps the G29 as the wheel for device null roles', () => {
  store.clear()
  pads = [g29Pad()]
  const input = new Input()
  input.setMap({ ...input.map, shifter: { mode: 'buttons', device: G29_ID, gears: { 1: 12 }, handbrake: null } })
  assert.equal(input.padFor(input.map.steer)?.id, G29_ID)
  pads[0].axes[0] = 0.5
  const s = input.poll(FRAME)
  assert.equal(s.steer, 0.5)
  assert.equal(s.source, 'pad')
  assert.equal(s.padId, G29_ID)
})

test('A7 unplugged: lever is null and shifterConnected is false; plugged in it is true', () => {
  const a7 = a7Pad()
  const input = v2Input({ padList: [g29Pad()] })
  const gone = input.poll(FRAME)
  assert.equal(gone.lever, null)
  assert.equal(gone.shifterConnected, false)
  pads = [a7, g29Pad()]
  assert.equal(input.poll(FRAME).shifterConnected, true)
})

test('no shifter in the mapping: lever is undefined, shifterConnected true, keyboard Digit3 still gears', () => {
  const input = v2Input({ shifter: null, padList: [g29Pad()] })
  assert.equal(input.poll(FRAME).lever, undefined)
  assert.equal(input.state.shifterConnected, true)
  send('keydown', 'Digit3')
  assert.equal(input.poll(FRAME).actions.gear, 3)
  send('keyup', 'Digit3')
})

test('keys-mode shifter: holding Q is lever 1 and no longer fires the left indicator', () => {
  const shifter = { mode: 'keys', device: null, gears: { 1: 'KeyQ', 2: 'KeyW' }, handbrake: null }
  const input = v2Input({ shifter, padList: [] })
  send('keydown', 'KeyQ')
  const s = input.poll(FRAME)
  assert.equal(s.lever, 1)
  assert.equal(s.actions.indLeft, false)
  assert.ok(input.keys.has('KeyQ'), 'input.keys still lists every held key')
  assert.equal(s.shifterConnected, true, 'keys mode is always connected')
  send('keyup', 'KeyQ')
})

test('keys-mode shifter: a gear key is removed from throttle, and the unused A key still steers', () => {
  const shifter = { mode: 'keys', device: null, gears: { 2: 'KeyW' }, handbrake: null }
  const input = v2Input({ shifter, padList: [] })
  send('keydown', 'KeyW')
  assert.equal(input.poll(FRAME).throttle, 0)
  assert.equal(input.state.lever, 2)
  send('keyup', 'KeyW')
  send('keydown', 'KeyS')
  assert.equal(input.poll(FRAME).brake, 1)
  send('keyup', 'KeyS')
})

test('keys-mode shifter: a gear key on Digit1 is removed from keyboard gearing', () => {
  const shifter = { mode: 'keys', device: null, gears: { 1: 'Digit1' }, handbrake: null }
  const input = v2Input({ shifter, padList: [] })
  send('keydown', 'Digit1')
  assert.equal(input.poll(FRAME).actions.gear, null)
  send('keyup', 'Digit1')
})

test('keys-mode shifter: handbrake key is removed from keyboard roles and sets state.handbrake', () => {
  const shifter = { mode: 'keys', device: null, gears: { 1: 'KeyZ' }, handbrake: { kind: 'key', code: 'KeyE' } }
  const input = v2Input({ shifter, padList: [] })
  send('keydown', 'KeyE')
  const s = input.poll(FRAME)
  assert.equal(s.handbrake, true)
  assert.equal(s.actions.indRight, false)
  send('keyup', 'KeyE')
  assert.equal(input.poll(FRAME).handbrake, false)
})

test('buttons-mode shifter with an axis handbrake (kind axis) is on above 50 percent travel', () => {
  const a7 = a7Pad()
  const shifter = { ...BUTTON_SHIFTER, handbrake: { kind: 'axis', device: A7_ID, axis: 1, released: -1, pressed: 1 } }
  const input = v2Input({ shifter, padList: [a7] })
  assert.equal(input.poll(FRAME).handbrake, false, 'axis still at 0 before first movement')
  a7.axes[1] = 1
  assert.equal(input.poll(FRAME).handbrake, true)
  a7.axes[1] = -1
  assert.equal(input.poll(FRAME).handbrake, false)
  a7.axes[1] = 0.2   // 60 percent of the travel from -1 to 1
  assert.equal(input.poll(FRAME).handbrake, true, '60 percent is on')
  a7.axes[1] = -0.2  // 40 percent
  assert.equal(input.poll(FRAME).handbrake, false, '40 percent is off')
})

test('axes-mode shifter reads [...pad.axes] and reports the grid position', () => {
  const a7 = a7Pad()
  const shifter = {
    mode: 'axes', device: A7_ID, gears: { 1: [-1, -1], 2: [-1, 1] },
    axes: { x: 0, y: 1, neutral: [0, 0], radius: 0.3 }, handbrake: null,
  }
  const input = v2Input({ shifter, padList: [a7] })
  assert.equal(input.poll(FRAME).lever, null)
  a7.axes[0] = -1; a7.axes[1] = 1
  assert.equal(input.poll(FRAME).lever, 2)
  pads = []
  const s = input.poll(FRAME)
  assert.equal(s.lever, null)
  assert.equal(s.shifterConnected, false)
})

test('frameKeyDowns holds Digit4 in the poll after the keydown and is empty in the next', () => {
  const input = v2Input({ shifter: null, padList: [] })
  send('keydown', 'Digit4')
  input.poll(FRAME)
  assert.deepEqual([...input.frameKeyDowns], ['Digit4'])
  const first = input.frameKeyDowns
  input.poll(FRAME)
  assert.equal(input.frameKeyDowns.size, 0)
  assert.deepEqual([...first], ['Digit4'], 'the earlier set is not mutated')
  send('keyup', 'Digit4')
})

test('button edges are tracked per device: a held G29 button fires once while the A7 is polled too', () => {
  const g29 = g29Pad()
  const a7 = a7Pad()
  const input = v2Input({ padList: [a7, g29] })
  press(g29, 5)
  press(a7, 5)   // same index on the other device: not the left indicator
  assert.equal(input.poll(FRAME).actions.indLeft, true)
  assert.equal(input.poll(FRAME).actions.indLeft, false)
  assert.equal(input.poll(FRAME).actions.indLeft, false)
})

test('a button role whose device is not connected stays dead', () => {
  const a7 = a7Pad()
  press(a7, 5)
  const input = v2Input({ padList: [a7] })
  assert.equal(input.poll(FRAME).actions.indLeft, false)
})

test('a broken shifter object (no gears) warns once and polls as no shifter', () => {
  const warn = mock.method(console, 'warn', () => {})
  try {
    let input
    assert.doesNotThrow(() => { input = v2Input({ shifter: { mode: 'buttons', device: A7_ID }, padList: [a7Pad(), g29Pad()] }) })
    assert.equal(input.poll(FRAME).lever, undefined)
    assert.equal(input.poll(FRAME).lever, undefined)
    assert.equal(warn.mock.callCount(), 1)
    assert.match(String(warn.mock.calls[0].arguments[0]), /gears/)
  } finally { warn.mock.restore() }
})

test('setMap swaps the mapping and rebuilds the shifter reader', () => {
  const a7 = a7Pad()
  const input = v2Input({ shifter: null, padList: [a7, g29Pad()] })
  press(a7, 0)
  assert.equal(input.poll(FRAME).lever, undefined)
  input.setMap({ ...V2_BASE, shifter: BUTTON_SHIFTER })
  assert.equal(input.poll(FRAME).lever, 1)
  input.setMap({ ...V2_BASE, shifter: null })
  assert.equal(input.poll(FRAME).lever, undefined)
})

test('input.js keeps the exports main.js imports', () => {
  for (const name of ['Input', 'Calibrator', 'resetMapping', 'saveMapping', 'migrateKey', 'loadMapping']) {
    assert.equal(typeof inputModule[name], 'function', name)
  }
})

// ---- wizard setir, multi-device

function wizardUi() {
  const ui = { done: null, msgs: [] }
  ui.calibStep = () => {}
  ui.calibMsg = (m) => { ui.msgs.push(m) }
  ui.calibDone = (map) => { ui.done = map }
  return ui
}

test('Calibrator.start fails with the same message only when no gamepad is connected', () => {
  const input = v2Input({ padList: [] })
  const ui = wizardUi()
  assert.equal(new Calibrator(input, ui).start(), false)
  assert.match(ui.msgs.at(-1), /Setir tidak terdeteksi/)
  pads = [a7Pad()]
  assert.equal(new Calibrator(input, wizardUi()).start(), true, 'any pad is enough to start')
})

test('Calibrator ignores an idle A7 axis that only wobbles under the 0.6 swing threshold', () => {
  const a7 = a7Pad()
  const input = v2Input({ padList: [a7, g29Pad()] })
  const cal = new Calibrator(input, wizardUi())
  cal.start()
  a7.axes[0] = 0.3; a7.axes[1] = -0.3
  cal.tick()
  assert.ok(!cal.candidate)
})

test('Calibrator records device ids, skips shifter buttons and keeps the shifter', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const a7 = a7Pad()
    const g29 = g29Pad()
    const input = v2Input({ padList: [a7, g29] })
    const ui = wizardUi()
    const cal = new Calibrator(input, ui)
    assert.equal(cal.start(), true)
    const nextStep = () => mock.timers.tick(350)

    // steer: left, right, back to centre on the G29
    for (const v of [-1, 1, 0]) { g29.axes[0] = v; cal.tick() }
    cal.confirm(); nextStep()
    // gas and brake: down, up
    for (const [axis] of [[2], [5]]) {
      g29.axes[axis] = -1; cal.tick()
      g29.axes[axis] = 1; cal.tick()
      cal.confirm(); nextStep()
    }
    cal.skip(); nextStep()   // clutch

    // indicator left: the A7 gear 1 button (0) is ignored, G29 button 4 is taken
    press(a7, 0); cal.tick()
    assert.equal(cal.i, 4, 'still waiting on indLeft')
    press(g29, 4); cal.tick()
    press(a7, 0, false); press(g29, 4, false); nextStep()
    press(g29, 6); cal.tick()   // indRight
    press(g29, 6, false); nextStep()
    for (let n = 0; n < 4; n++) { cal.skip(); nextStep() }   // gearUp, gearDown, start, reset

    const map = ui.done
    assert.ok(map, 'calibDone was called')
    assert.equal(map.v, 2)
    assert.equal(map.steer.device, G29_ID)
    assert.equal(map.steer.axis, 0)
    assert.equal(map.throttle.device, G29_ID)
    assert.equal(map.brake.device, G29_ID)
    assert.deepEqual(map.buttons.indLeft, { device: G29_ID, index: 4 })
    assert.deepEqual(map.buttons.indRight, { device: G29_ID, index: 6 })
    assert.deepEqual(map.shifter, BUTTON_SHIFTER)
    assert.equal(input.map, map, 'finished through input.setMap')
    assert.deepEqual(JSON.parse(store.get(STORE_KEY_V2)), map, 'saved to the v2 key')
  } finally { mock.timers.reset() }
})

test('Calibrator marks a G29 axis already used as taken, keyed by device and axis', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const g29 = g29Pad()
    const input = v2Input({ padList: [g29] })
    const cal = new Calibrator(input, wizardUi())
    cal.start()
    for (const v of [-1, 1, 0]) { g29.axes[0] = v; cal.tick() }
    cal.confirm(); mock.timers.tick(350)
    // throttle step: axis 0 swings are old news (it is the steer axis), so only axis 2 may win
    g29.axes[0] = 1; g29.axes[2] = -1; cal.tick()
    g29.axes[0] = 0; g29.axes[2] = 1; cal.tick()
    assert.equal(cal.candidate.best, 2)
    assert.equal(cal.candidate.device, G29_ID)
  } finally { mock.timers.reset() }
})

// ---- Task 3 fix round 1

test('poll does not throw after main.js writes input.map = resetMapping(), and lever is undefined', () => {
  const input = v2Input({ padList: [a7Pad(), g29Pad()] })
  assert.equal(input.poll(FRAME).lever, null, 'button shifter read before the reset')
  input.map = inputModule.resetMapping()
  let s
  assert.doesNotThrow(() => { s = input.poll(FRAME) })
  assert.equal(s.lever, undefined)
})

test('S1: roles saved on an unplugged G29 read nothing from another connected pad', () => {
  const xbox = {
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
    axes: [0.8, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
  }
  const input = v2Input({ shifter: null, padList: [xbox] })
  const s = input.poll(FRAME)
  assert.equal(s.source, 'keyboard')
  assert.equal(s.steer, 0)
})

test('S2: a gearUp role on the shifter pad fires once while its button is held', () => {
  const a7 = a7Pad()
  const buttons = { ...V2_BASE.buttons, gearUp: { device: A7_ID, index: 9 } }
  const input = v2Input({ over: { buttons }, padList: [a7, g29Pad()] })
  press(a7, 9)
  const gears = [1, 2, 3].map(() => input.poll(FRAME).actions.gear)
  assert.deepEqual(gears, ['up', null, null])
})

test('setMap with the same momentary keys shifter keeps the lever position', () => {
  const shifter = { mode: 'keys', momentary: true, device: null, gears: { 1: 'Digit1', 2: 'Digit2' }, handbrake: null }
  const input = v2Input({ shifter, padList: [] })
  send('keydown', 'Digit1'); send('keyup', 'Digit1')
  assert.equal(input.poll(FRAME).lever, 1)
  input.setMap(structuredClone(input.map))   // the wizards hand over a clone, not the same object
  assert.equal(input.poll(FRAME).lever, 1)
})

test('setMap with a different shifter builds a new lever reader', () => {
  const shifter = { mode: 'keys', momentary: true, device: null, gears: { 1: 'Digit1', 2: 'Digit2' }, handbrake: null }
  const input = v2Input({ shifter, padList: [] })
  send('keydown', 'Digit1'); send('keyup', 'Digit1')
  assert.equal(input.poll(FRAME).lever, 1)
  input.setMap({ ...input.map, shifter: { ...shifter, gears: { 1: 'Digit1', 2: 'Digit3' } } })
  assert.equal(input.poll(FRAME).lever, null, 'a new momentary reader starts in neutral')
})

test('poll does not throw when the pad list changes between getGamepads() calls in one poll', () => {
  const g29 = g29Pad()
  const input = v2Input({ shifter: null, padList: [g29] })
  input.poll(FRAME)
  const original = navigator.getGamepads
  try {
    // Empty only at call k, so whichever call padButtonActions makes, one run misses the G29.
    for (let k = 1; k <= 30; k++) {
      let n = 0
      navigator.getGamepads = () => (++n === k ? [] : [g29])
      assert.doesNotThrow(() => input.poll(FRAME), `empty list at call ${k}`)
    }
  } finally { navigator.getGamepads = original }
})

test('a keyboard handbrake of a buttons-mode shifter sets handbrake and no longer fires the right indicator', () => {
  const shifter = { mode: 'buttons', device: A7_ID, gears: { 1: 0 }, handbrake: { kind: 'key', code: 'KeyE' } }
  const input = v2Input({ shifter, padList: [a7Pad(), g29Pad()] })
  send('keydown', 'KeyE')
  const s = input.poll(FRAME)
  assert.equal(s.handbrake, true)
  assert.equal(s.actions.indRight, false)
  send('keyup', 'KeyE')
})

test('setMap rethrows an error that is not a TypeError or RangeError', () => {
  const input = v2Input({ shifter: null, padList: [g29Pad()] })
  const shifter = { mode: 'buttons', device: A7_ID, get gears() { throw new Error('boom') }, handbrake: null }
  assert.throws(() => input.setMap({ ...V2_BASE, shifter }), { message: 'boom' })
})

/**
 * Calibrator brought to the indLeft step (steer, throttle, brake done, clutch skipped). mock.timers
 * must be on. The saved mapping has no buttons, so a role the wizard did not record is undefined.
 */
function wizardAtIndLeft() {
  const a7 = a7Pad()
  const g29 = g29Pad()
  const input = v2Input({ over: { buttons: {} }, padList: [a7, g29] })
  const ui = wizardUi()
  ui.steps = []
  ui.calibStep = (n) => { ui.steps.push(n) }
  const cal = new Calibrator(input, ui)
  cal.start()
  for (const v of [-1, 1, 0]) { g29.axes[0] = v; cal.tick() }
  cal.confirm(); mock.timers.tick(350)
  for (const axis of [2, 5]) {
    g29.axes[axis] = -1; cal.tick()
    g29.axes[axis] = 1; cal.tick()
    cal.confirm(); mock.timers.tick(350)
  }
  cal.skip(); mock.timers.tick(350)
  assert.equal(cal.steps[cal.i].key, 'indLeft')
  return { cal, ui, a7, g29 }
}

test('Calibrator: one button held over six ticks is recorded for indLeft only', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { cal, g29 } = wizardAtIndLeft()
    press(g29, 4)
    for (let f = 0; f < 6; f++) cal.tick()
    assert.deepEqual(cal.newMap.buttons.indLeft, { device: G29_ID, index: 4 })
    for (const key of ['indRight', 'gearUp', 'gearDown', 'start']) {
      assert.equal(cal.newMap.buttons[key], undefined, key)
    }
    assert.doesNotThrow(() => mock.timers.tick(350))
    assert.equal(cal.steps[cal.i].key, 'indRight')
    press(g29, 4, false)
    press(g29, 5)
    cal.tick()
    assert.deepEqual(cal.newMap.buttons.indRight, { device: G29_ID, index: 5 })
  } finally { mock.timers.reset() }
})

test('Calibrator cancelled with active = false during the pause does not show the next step', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { cal, ui, g29 } = wizardAtIndLeft()
    press(g29, 4); cal.tick()
    const shown = ui.steps.length
    cal.active = false   // what main.js does on "Batal"
    mock.timers.tick(350)
    assert.equal(ui.steps.length, shown)
  } finally { mock.timers.reset() }
})

test('Calibrator.start again during the pause cancels the pending step', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { cal, ui, g29 } = wizardAtIndLeft()
    press(g29, 4); cal.tick()
    press(g29, 4, false)
    cal.start()
    const shown = ui.steps.length
    mock.timers.tick(350)
    assert.equal(cal.i, 0)
    assert.equal(ui.steps.length, shown, 'the old timer does not show a step again')
  } finally { mock.timers.reset() }
})

test('Calibrator: a double click on Lewati skips one optional step, and the next one is still shown', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { cal, ui, g29 } = wizardAtIndLeft()
    press(g29, 4); cal.tick(); mock.timers.tick(350)
    press(g29, 4, false)
    press(g29, 5); cal.tick(); mock.timers.tick(350)
    press(g29, 5, false)
    assert.equal(cal.steps[cal.i].key, 'gearUp')
    cal.skip(); cal.skip()   // the second click lands in the pause after gearUp is skipped
    mock.timers.tick(350)
    assert.equal(cal.steps[cal.i].key, 'gearDown')
    assert.equal(cal.newMap.buttons.gearDown, undefined, 'gearDown was not skipped')
    assert.equal(ui.steps.at(-1), 8, 'step 8 (gearDown) is shown')
  } finally { mock.timers.reset() }
})

test('Calibrator ignores the shifter handbrake button (A7 button 8) on the indLeft step', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { cal, a7 } = wizardAtIndLeft()
    press(a7, 8); cal.tick()
    assert.equal(cal.steps[cal.i].key, 'indLeft')
    assert.equal(cal.newMap.buttons.indLeft, undefined)
  } finally { mock.timers.reset() }
})

// Buttons set on the "Tombol G29" screen (button-map.js)
const screenButtons = {
  ...V2_BASE.buttons,
  neutral: g29Role({ index: 10 }), pause: g29Role({ index: 11 }), handbrake: g29Role({ index: 12 }),
  lookLeft: g29Role({ index: 13 }), lookRight: g29Role({ index: 14 }),
}

test('Tombol G29: neutral gives actions.gear N and pause actions.pause, once per press', () => {
  const g = g29Pad()
  const input = v2Input({ shifter: null, over: { buttons: screenButtons }, padList: [g] })
  input.poll(FRAME)
  press(g, 10)
  assert.equal(input.poll(FRAME).actions.gear, 'N')
  assert.equal(input.poll(FRAME).actions.gear, null)
  press(g, 11)
  assert.equal(input.poll(FRAME).actions.pause, true)
  assert.equal(input.poll(FRAME).actions.pause, false)
})

test('Tombol G29: handbrake button holds state.handbrake while down', () => {
  const g = g29Pad()
  const input = v2Input({ shifter: null, over: { buttons: screenButtons }, padList: [g] })
  assert.equal(input.poll(FRAME).handbrake, false)
  press(g, 12)
  assert.equal(input.poll(FRAME).handbrake, true)
  assert.equal(input.poll(FRAME).handbrake, true)
  press(g, 12, false)
  assert.equal(input.poll(FRAME).handbrake, false)
})

test('Tombol G29: look buttons and Z/C set state.look 1 / -1, nothing gives 0', () => {
  const g = g29Pad()
  const input = v2Input({ shifter: null, over: { buttons: screenButtons }, padList: [g] })
  assert.equal(input.poll(FRAME).look, 0)
  press(g, 13)
  assert.equal(input.poll(FRAME).look, 1)
  press(g, 13, false)
  press(g, 14)
  assert.equal(input.poll(FRAME).look, -1)
  press(g, 14, false)
  send('keydown', 'KeyZ')
  assert.equal(input.poll(FRAME).look, 1)
  send('keyup', 'KeyZ')
  send('keydown', 'KeyC')
  assert.equal(input.poll(FRAME).look, -1)
  send('keyup', 'KeyC')
  assert.equal(input.poll(FRAME).look, 0)
})

test('Tombol G29: a look button on an unplugged pad stays 0', () => {
  const input = v2Input({ shifter: null, over: { buttons: screenButtons }, padList: [] })
  assert.equal(input.poll(FRAME).look, 0)
})

test('Calibrator: a button chosen in the wizard leaves an action from the Tombol G29 screen', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const { cal, g29 } = wizardAtIndLeft()
    cal.newMap.buttons.lookLeft = { device: G29_ID, index: 4 }
    cal.newMap.buttons.pause = { device: G29_ID, index: 6 }
    press(g29, 4)
    cal.tick()
    assert.deepEqual(cal.newMap.buttons.indLeft, { device: G29_ID, index: 4 })
    assert.equal(cal.newMap.buttons.lookLeft, null, 'the button moved to indLeft')
    assert.deepEqual(cal.newMap.buttons.pause, { device: G29_ID, index: 6 }, 'other buttons stay')
  } finally { mock.timers.reset() }
})
