import test, { mock } from 'node:test'
import assert from 'node:assert/strict'

// shifter-calib.js (through input.js and mapping.js) reads localStorage, addEventListener and
// navigator.getGamepads, so minimal browser stubs go in first and the modules are imported afterwards.
const FRAME = 1 / 60
const STORE_KEY_V2 = 'setengah-kopling.mapping.v2'
const G29_ID = 'G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)'
const A7_ID = 'A7 Gear Shift (Vendor: 11ff Product: b772)'
const GRID_ID = 'Analog H Shifter (fake)'
const HB_ID = 'Handbrake Lever (fake)'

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
const { ShifterCalibrator } = await import('../src/shifter-calib.js')
const { LeverReader } = await import('../src/shifter.js')
const { defaultMapping } = await import('../src/mapping.js')

const TEXT = {
  neutral: 'Biarkan tuas di NETRAL, lalu klik Lanjut.',
  gear: g => `Masukkan tuas ke GIGI ${g}.`,
  reverse: 'Masukkan tuas ke R.',
  handbrake: 'Opsional: pasang REM TANGAN (posisi P di shifter), atau klik Lewati.',
}

/** G29: 10 axes (throttle on 2 and brake on 5 released at 1), 25 buttons. */
function g29Pad() {
  return {
    id: G29_ID,
    axes: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0],
    buttons: Array.from({ length: 25 }, () => ({ pressed: false })),
  }
}

/** A7 shifter: two idle axes at 0, 10 buttons (0-5 = gears 1-6, 7 = R, 8 = P, 9 = Low/Hi). */
function a7Pad() {
  return {
    id: A7_ID,
    axes: [0, 0],
    buttons: Array.from({ length: 10 }, () => ({ pressed: false })),
  }
}

/** Analog H shifter: axis 0 is an idle extra, axes 1 and 2 are the lever (x, y), no buttons. */
function gridPad() {
  return { id: GRID_ID, axes: [0.1, 0, 0], buttons: [] }
}

/** Separate analog handbrake: one axis at -1 when released. */
function handbrakePad() {
  return { id: HB_ID, axes: [-1], buttons: [{ pressed: false }] }
}

const press = (pad, idx, pressed = true) => { pad.buttons[idx].pressed = pressed }

const role = (extra) => ({ device: G29_ID, ...extra })
const V2_BASE = {
  v: 2,
  steer: role({ axis: 0, invert: false, deadzone: 0 }),
  throttle: role({ axis: 2, released: 1, pressed: -1 }),
  brake: role({ axis: 5, released: 1, pressed: -1 }),
  clutch: role({ axis: null, released: 0, pressed: 1 }),
  buttons: { indLeft: role({ index: 5 }), indRight: role({ index: 4 }), reset: role({ index: 9 }) },
  shifter: null,
}

/** Records every ui call; `log` keeps steps (as numbers) and messages in call order. */
function wizardUi() {
  const ui = { steps: [], msgs: [], done: null, log: [] }
  ui.calibStep = (n, total, text, optional) => { ui.steps.push({ n, total, text, optional }); ui.log.push(n) }
  ui.calibMsg = (m) => { ui.msgs.push(m); ui.log.push(m) }
  ui.calibDone = (map) => { ui.done = map }
  return ui
}

/**
 * Fresh Input with a saved v2 mapping, the given pads and a started wizard.
 * `frame()` is one game frame: poll, then the wizard tick. `pause()` runs out the 350 ms pause.
 */
function setup({ padList = [], shifter = null, map = V2_BASE } = {}) {
  store.clear()
  store.set(STORE_KEY_V2, JSON.stringify({ ...map, shifter }))
  pads = padList
  const input = new Input()
  const ui = wizardUi()
  const cal = new ShifterCalibrator(input, ui)
  const frame = () => { input.poll(FRAME); cal.tick() }
  const pause = () => mock.timers.tick(350)
  return { input, ui, cal, frame, pause }
}

/** Confirms the neutral step and runs out the pause, so the wizard waits on gear 1. */
function passNeutral(w) {
  w.frame()
  w.cal.confirm()
  w.pause()
}

/** A7 button for each gear key. */
const A7_GEARS = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 }

/** Presses and releases the A7 button of each gear in `keys`, one step each, after an idle frame. */
function shiftA7(w, a7, keys) {
  for (const k of keys) {
    w.frame()
    press(a7, A7_GEARS[k]); w.frame()
    press(a7, A7_GEARS[k], false); w.pause()
  }
}

/** Holds a key for one step: keydown, a frame, the pause (still held), then keyup. */
function holdKey(w, code) {
  send('keydown', code); w.frame()
  w.pause()
  send('keyup', code); w.frame()
}

/** Moves the grid lever (axes 1 and 2) to a point and confirms it. */
function gridPoint(w, pad, [x, y]) {
  pad.axes[1] = x; pad.axes[2] = y
  w.frame()
  w.cal.confirm()
  w.pause()
}

function withTimers(fn) {
  return () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    try { fn() } finally { mock.timers.reset() }
  }
}

// ---- Step 1 of the plan

test('start shows the neutral step (1 of 9, required) and returns true without any gamepad', withTimers(() => {
  const w = setup()
  assert.equal(w.cal.start(), true)
  assert.equal(w.cal.active, true)
  assert.deepEqual(w.ui.steps, [{ n: 1, total: 9, text: TEXT.neutral, optional: false }])
}))

test('buttons mode, A7 with Low/Hi (button 9) locked on at neutral: gears 0-5 and 7, handbrake 8', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7, g29Pad()] })
  press(a7, 9)
  w.cal.start()
  passNeutral(w)
  shiftA7(w, a7, ['1', '2', '3', '4', '5', '6', 'R'])
  w.frame()
  assert.equal(w.ui.done, null, 'Low/Hi is not a handbrake either')
  press(a7, 8); w.frame()

  const map = w.ui.done
  assert.ok(map, 'calibDone was called')
  assert.equal(w.cal.active, false)
  assert.equal(map.shifter.mode, 'buttons')
  assert.equal(map.shifter.device, A7_ID)
  assert.deepEqual(map.shifter.gears, { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 })
  assert.deepEqual(map.shifter.handbrake, { kind: 'button', device: A7_ID, index: 8 })
  assert.ok(!Object.values(map.shifter.gears).includes(9), 'Low/Hi is never a gear')
  assert.equal('momentary' in map.shifter, false, 'momentary only exists in keys mode')
  assert.equal('axes' in map.shifter, false, 'axes only exists in axes mode')
  assert.deepEqual(w.ui.steps.map(s => s.text), [
    TEXT.neutral, ...[1, 2, 3, 4, 5, 6].map(TEXT.gear), TEXT.reverse, TEXT.handbrake,
  ])
  assert.deepEqual(w.ui.steps.map(s => s.optional), [false, false, true, true, true, true, true, true, true])
}))

test('finishing goes through input.setMap with a new shifter object, saves, and keeps the wheel roles', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7, g29Pad()] })
  const before = w.input.map
  w.cal.start()
  passNeutral(w)
  shiftA7(w, a7, ['1'])
  for (let n = 0; n < 7; n++) { w.cal.skip(); w.pause() }   // gears 2-6, R, handbrake

  const map = w.ui.done
  assert.equal(w.input.map, map, 'calibDone gets input.map')
  assert.notEqual(map, before, 'a new mapping object')
  assert.equal(before.shifter, null, 'the old mapping object is not edited')
  for (const k of ['v', 'steer', 'throttle', 'brake', 'clutch', 'buttons']) assert.deepEqual(map[k], V2_BASE[k], k)
  assert.deepEqual(map.shifter, { mode: 'buttons', device: A7_ID, gears: { 1: 0 }, handbrake: null })
  assert.deepEqual(JSON.parse(store.get(STORE_KEY_V2)), map, 'saved to the v2 key')
  assert.ok(w.input.lever, 'the input built a lever reader from the new shifter')
}))

test('R step: button 5 (gear 6) lighting first is refused with a message, then button 7 is R', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7, g29Pad()] })
  w.cal.start()
  passNeutral(w)
  shiftA7(w, a7, ['1', '2', '3', '4', '5', '6'])
  press(a7, 5); w.frame()
  assert.ok(w.ui.msgs.includes('Tombol #5 sudah dipakai gigi 6, menunggu yang lain'))
  assert.equal(w.ui.steps.at(-1).text, TEXT.reverse, 'still on the R step')
  press(a7, 5, false); press(a7, 7); w.frame()
  press(a7, 7, false); w.pause()
  w.cal.skip(); w.pause()   // handbrake
  assert.equal(w.ui.done.shifter.gears.R, 7)
  assert.equal(w.ui.done.shifter.gears['6'], 5)
}))

test('gear 6 and R skipped: no keys for them; skip on gear 1 does nothing', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7, g29Pad()] })
  w.cal.start()
  w.frame()
  w.cal.skip(); w.pause()
  assert.equal(w.ui.steps.length, 1, 'skip on the neutral step does nothing')
  w.cal.confirm(); w.pause()
  const shown = w.ui.steps.length
  w.cal.skip(); w.pause()
  assert.equal(w.ui.steps.length, shown, 'skip on gear 1 does nothing')
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(1))
  shiftA7(w, a7, ['1', '2', '3', '4', '5'])
  w.cal.skip(); w.pause()   // gear 6
  w.cal.skip(); w.pause()   // R
  press(a7, 8); w.frame()
  const { gears } = w.ui.done.shifter
  assert.deepEqual(gears, { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4 })
  assert.equal('6' in gears, false)
  assert.equal('R' in gears, false)
}))

test('keys mode, held keys: Digit1-6 and KeyR held past the pause give momentary false; KeyP handbrake', withTimers(() => {
  const w = setup({ padList: [g29Pad()] })
  w.cal.start()
  passNeutral(w)
  for (const code of ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'KeyR']) holdKey(w, code)
  send('keydown', 'KeyP'); w.frame(); send('keyup', 'KeyP')
  const { shifter } = w.ui.done
  assert.equal(shifter.mode, 'keys')
  assert.equal(shifter.device, null)
  assert.equal(shifter.momentary, false)
  assert.deepEqual(shifter.gears, { 1: 'Digit1', 2: 'Digit2', 3: 'Digit3', 4: 'Digit4', 5: 'Digit5', 6: 'Digit6', R: 'KeyR' })
  assert.deepEqual(shifter.handbrake, { kind: 'key', code: 'KeyP' })
}))

test('keys mode, momentary: a key released before the pause ends gives momentary true', withTimers(() => {
  const w = setup()
  w.cal.start()
  passNeutral(w)
  send('keydown', 'KeyU'); w.frame()
  send('keyup', 'KeyU'); w.frame()
  w.pause()
  send('keydown', 'KeyI'); w.frame(); send('keyup', 'KeyI'); w.pause()
  for (let n = 0; n < 6; n++) { w.cal.skip(); w.pause() }   // gears 3-6, R, handbrake
  const { shifter } = w.ui.done
  assert.equal(shifter.mode, 'keys')
  assert.equal(shifter.momentary, true)
  assert.deepEqual(shifter.gears, { 1: 'KeyU', 2: 'KeyI' })
}))

test('Escape, Tab and Enter are never a gear; a key held at neutral is not one either', withTimers(() => {
  const w = setup()
  send('keydown', 'KeyG')   // held since before the neutral step
  w.cal.start()
  passNeutral(w)
  for (const code of ['Escape', 'Tab', 'Enter']) { send('keydown', code); w.frame(); send('keyup', code); w.pause() }
  send('keyup', 'KeyG'); send('keydown', 'KeyG'); w.frame(); send('keyup', 'KeyG'); w.pause()
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(1), 'still waiting on gear 1')
  assert.deepEqual(w.cal.gears, {})
  holdKey(w, 'Digit1')
  assert.deepEqual(w.cal.gears, { 1: 'Digit1' })
}))

test('keys mode: a key already used by another gear is refused with its code in the message', withTimers(() => {
  const w = setup()
  w.cal.start()
  passNeutral(w)
  holdKey(w, 'Digit1')
  send('keydown', 'Digit1'); w.frame(); send('keyup', 'Digit1')
  assert.ok(w.ui.msgs.includes('Tombol Digit1 sudah dipakai gigi 1, menunggu yang lain'))
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(2))
  assert.equal('2' in w.cal.gears, false)
}))

test('grid mode: corner points on axes 1 and 2 give mode axes, x 1, y 2, neutral and radius', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid, g29Pad()] })
  w.cal.start()
  passNeutral(w)
  gridPoint(w, grid, [-1, -1])
  gridPoint(w, grid, [-1, 1])
  gridPoint(w, grid, [1, -1])
  gridPoint(w, grid, [1, 1])
  grid.axes[1] = 0; grid.axes[2] = 0
  for (let n = 0; n < 4; n++) { w.cal.skip(); w.pause() }   // gears 5, 6, R, handbrake
  const { shifter } = w.ui.done
  assert.equal(shifter.mode, 'axes')
  assert.equal(shifter.device, GRID_ID)
  assert.equal(shifter.axes.x, 1)
  assert.equal(shifter.axes.y, 2)
  assert.deepEqual(shifter.axes.neutral, [0, 0])
  assert.ok(shifter.axes.radius > 0)
  assert.ok(Math.abs(shifter.axes.radius - 0.8) < 1e-9, `radius 0.4 x 2, got ${shifter.axes.radius}`)
  assert.deepEqual(shifter.gears, { 1: [-1, -1], 2: [-1, 1], 3: [1, -1], 4: [1, 1] })
  assert.equal(shifter.handbrake, null)
}))

test('grid mode: a point closer than 0.2 to a recorded gear is refused with "Titik ini sudah dipakai"', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid] })
  w.cal.start()
  passNeutral(w)
  gridPoint(w, grid, [-1, -1])
  grid.axes[1] = -0.9; grid.axes[2] = -0.95
  w.frame()
  w.cal.confirm()
  w.pause()
  assert.ok(w.ui.msgs.includes('Titik ini sudah dipakai gigi 1, menunggu yang lain'))
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(2), 'still waiting on gear 2')
  assert.equal('2' in w.cal.gears, false)
}))

test('grid mode with only gear 1: radius is 0.4 x the distance from gear 1 to neutral', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid] })
  w.cal.start()
  passNeutral(w)
  gridPoint(w, grid, [0, -1])
  grid.axes[1] = 0; grid.axes[2] = 0
  for (let n = 0; n < 7; n++) { w.cal.skip(); w.pause() }   // gears 2-6, R, handbrake
  const { shifter } = w.ui.done
  assert.equal(shifter.mode, 'axes')
  assert.ok(Number.isFinite(shifter.axes.radius))
  assert.ok(Math.abs(shifter.axes.radius - 0.4) < 1e-9, `got ${shifter.axes.radius}`)
  assert.equal(shifter.axes.y, 2, 'the moved axis is one of the two')
}))

test('handbrake on an axis of another pad: released at its neutral value, pressed at the far end', withTimers(() => {
  const a7 = a7Pad()
  const hb = handbrakePad()
  const w = setup({ padList: [a7, hb] })
  w.cal.start()
  passNeutral(w)
  shiftA7(w, a7, ['1'])
  for (let n = 0; n < 6; n++) { w.cal.skip(); w.pause() }   // gears 2-6, R
  hb.axes[0] = 1; w.frame()
  hb.axes[0] = -1; w.frame()
  w.cal.confirm()
  assert.deepEqual(w.ui.done.shifter.handbrake, { kind: 'axis', device: HB_ID, axis: 0, released: -1, pressed: 1 })
}))

test('handbrake step in grid mode ignores the lever axes and accepts a button from any pad', withTimers(() => {
  const grid = gridPad()
  const g29 = g29Pad()
  const w = setup({ padList: [grid, g29] })
  w.cal.start()
  passNeutral(w)
  gridPoint(w, grid, [-1, -1])
  gridPoint(w, grid, [-1, 1])
  for (let n = 0; n < 5; n++) { w.cal.skip(); w.pause() }   // gears 3-6, R
  grid.axes[1] = 1; grid.axes[2] = 1; w.frame()
  w.cal.confirm()
  assert.equal(w.ui.done, null, 'a lever axis is not a handbrake')
  press(g29, 20); w.frame()
  assert.deepEqual(w.ui.done.shifter.handbrake, { kind: 'button', device: G29_ID, index: 20 })
}))

test('once buttons mode is locked on the A7, keys and other pads are ignored for gears', withTimers(() => {
  const a7 = a7Pad()
  const g29 = g29Pad()
  const w = setup({ padList: [a7, g29] })
  w.cal.start()
  passNeutral(w)
  shiftA7(w, a7, ['1'])
  send('keydown', 'Digit2'); w.frame(); send('keyup', 'Digit2'); w.pause()
  press(g29, 3); w.frame(); press(g29, 3, false); w.pause()
  g29.axes[0] = 1; w.frame(); w.cal.confirm(); w.pause(); g29.axes[0] = 0
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(2), 'still waiting on gear 2')
  assert.deepEqual(w.cal.gears, { 1: 0 })
  shiftA7(w, a7, ['2'])
  assert.deepEqual(w.cal.gears, { 1: 0, 2: 1 })
}))

test('cancel mid-wizard keeps input.map and the saved mapping, and the wizard stops', withTimers(() => {
  const a7 = a7Pad()
  const old = { mode: 'keys', device: null, gears: { 1: 'KeyZ' }, momentary: false, handbrake: null }
  const w = setup({ padList: [a7, g29Pad()], shifter: old })
  const mapBefore = w.input.map
  const saved = store.get(STORE_KEY_V2)
  w.cal.start()
  passNeutral(w)
  shiftA7(w, a7, ['1', '2'])
  w.cal.cancel()
  assert.equal(w.cal.active, false)
  press(a7, 2); w.frame(); w.cal.confirm(); w.cal.skip(); w.pause()
  assert.equal(w.input.map, mapBefore)
  assert.deepEqual(w.input.map.shifter, old)
  assert.equal(store.get(STORE_KEY_V2), saved)
  assert.equal(w.ui.done, null)
}))

// ---- Wajib ditangani no. 1 and 2: every result builds a LeverReader that reads a gear

test('LeverReader reads the buttons result: button 3 is gear 4', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1', '2', '3', '4', '5', '6', 'R'])
  w.cal.skip(); w.pause()
  const reader = new LeverReader(w.ui.done.shifter)
  const buttons = Array(10).fill(false)
  buttons[3] = true
  assert.equal(reader.read({ buttons }), 4)
}))

test('LeverReader reads the held-keys result: Digit2 held is gear 2', withTimers(() => {
  const w = setup()
  w.cal.start(); passNeutral(w)
  holdKey(w, 'Digit1'); holdKey(w, 'Digit2')
  for (let n = 0; n < 6; n++) { w.cal.skip(); w.pause() }
  const reader = new LeverReader(w.ui.done.shifter)
  assert.equal(reader.read({ heldKeys: new Set(['Digit2']), keyDowns: new Set() }), 2)
}))

test('LeverReader reads the momentary-keys result: a KeyI tap is gear 2', withTimers(() => {
  const w = setup()
  w.cal.start(); passNeutral(w)
  send('keydown', 'KeyU'); w.frame(); send('keyup', 'KeyU'); w.pause()
  send('keydown', 'KeyI'); w.frame(); send('keyup', 'KeyI'); w.pause()
  for (let n = 0; n < 6; n++) { w.cal.skip(); w.pause() }
  assert.equal(w.ui.done.shifter.momentary, true)
  const reader = new LeverReader(w.ui.done.shifter)
  assert.equal(reader.read({ heldKeys: new Set(), keyDowns: new Set(['KeyI']) }), 2)
}))

test('LeverReader reads the grid result with several points: near [1, 1] is gear 4', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid] })
  w.cal.start(); passNeutral(w)
  for (const p of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) gridPoint(w, grid, p)
  for (let n = 0; n < 4; n++) { w.cal.skip(); w.pause() }
  const reader = new LeverReader(w.ui.done.shifter)
  assert.equal(reader.read({ axes: [0.1, 0.95, 0.9] }), 4)
  assert.equal(reader.read({ axes: [0.1, 0, 0] }), null, 'neutral')
}))

test('LeverReader reads the grid result with one point: near gear 1 is 1, neutral is null', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid] })
  w.cal.start(); passNeutral(w)
  gridPoint(w, grid, [0, -1])
  for (let n = 0; n < 7; n++) { w.cal.skip(); w.pause() }
  const reader = new LeverReader(w.ui.done.shifter)
  assert.equal(reader.read({ axes: [0.1, 0, -0.95] }), 1)
  assert.equal(reader.read({ axes: [0.1, 0, 0] }), null)
}))

// ---- Wajib ditangani no. 3: cancel during the pause

test('cancel during the 350 ms pause after a button: the timer never advances, calls ui or saves', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  const saved = store.get(STORE_KEY_V2)
  w.cal.start()
  passNeutral(w)
  press(a7, 0); w.frame()
  const steps = w.ui.steps.length
  const msgs = w.ui.msgs.length
  w.cal.cancel()
  w.pause()
  mock.timers.tick(1000)
  assert.equal(w.ui.steps.length, steps, 'no calibStep after cancel')
  assert.equal(w.ui.msgs.length, msgs, 'no calibMsg after cancel')
  assert.equal(w.ui.done, null)
  assert.equal(w.cal.active, false)
  assert.equal(store.get(STORE_KEY_V2), saved)
  assert.equal(w.input.map.shifter, null)
}))

test('cancel during the pause after the first key: the momentary check never runs', withTimers(() => {
  const w = setup()
  w.cal.start()
  passNeutral(w)
  send('keydown', 'Digit1'); w.frame()
  const steps = w.ui.steps.length
  w.cal.cancel()
  send('keyup', 'Digit1')
  w.pause()
  assert.equal(w.ui.steps.length, steps)
  assert.equal(w.cal.momentary, null, 'not decided')
}))

test('start after cancel during a pause: the old timer does not advance the new run', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start()
  passNeutral(w)
  press(a7, 0); w.frame(); press(a7, 0, false)
  w.cal.cancel()
  w.cal.start()
  w.pause()
  assert.deepEqual(w.ui.steps.map(s => s.n), [1, 2, 1], 'the old timer shows no step in the new run')
  assert.equal(w.ui.steps.at(-1).text, TEXT.neutral, 'the restarted wizard is still on neutral')
  assert.deepEqual(w.cal.gears, {})
}))

// ---- Wajib ditangani no. 4: held input does not leak into the next step

test('A7 button 0 held for ten ticks on gear 1, through the pause: gear 1 = 0, gear 2 refuses it', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start()
  passNeutral(w)
  press(a7, 0)
  for (let n = 0; n < 10; n++) { w.frame(); mock.timers.tick(50) }
  assert.deepEqual(w.cal.gears, { 1: 0 })
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(2))
  assert.equal(w.ui.steps.filter(s => s.text === TEXT.gear(2)).length, 1, 'gear 2 shown once')
  const taken = w.ui.log.indexOf('Tombol #0 sudah dipakai gigi 1, menunggu yang lain')
  assert.ok(taken >= 0, 'the refusal is shown')
  assert.ok(taken > w.ui.log.indexOf(3), 'the refusal comes only after the gear 2 step is shown')
  assert.equal(w.ui.msgs.filter(m => m === 'Tombol #0 dipilih.').length, 1, 'recorded once')
}))

test('double Lewati on gear 6: only gear 6 is skipped, the R step is shown and R is not set', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start()
  passNeutral(w)
  shiftA7(w, a7, ['1', '2', '3', '4', '5'])
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(6))
  w.cal.skip()
  w.cal.skip()
  w.pause()
  assert.deepEqual(w.ui.steps.at(-1), { n: 8, total: 9, text: TEXT.reverse, optional: true })
  assert.equal('R' in w.cal.gears, false)
  assert.equal('6' in w.cal.gears, false)
  assert.equal(w.ui.done, null)
}))

test('a button pressed during the pause is not taken until the next step is shown', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start()
  passNeutral(w)
  press(a7, 0); w.frame(); press(a7, 0, false)
  press(a7, 1); w.frame()
  assert.deepEqual(w.cal.gears, { 1: 0 }, 'gear 2 is not shown yet')
  w.pause()
  w.frame()
  assert.deepEqual(w.cal.gears, { 1: 0, 2: 1 })
  w.pause()
  assert.deepEqual(w.ui.steps.map(s => s.n), [1, 2, 3, 4], 'each step shown once, in order')
}))

test('active set to false during the pause (as main.js closes the wheel wizard): the timer stays quiet', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start()
  passNeutral(w)
  press(a7, 0); w.frame()
  const steps = w.ui.steps.length
  w.cal.active = false
  w.pause()
  assert.equal(w.ui.steps.length, steps)
}))

test('double Lanjut on a grid gear: the second click falls in the pause and records nothing', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid] })
  w.cal.start()
  passNeutral(w)
  grid.axes[1] = -1; grid.axes[2] = -1; w.frame()
  w.cal.confirm()
  grid.axes[1] = 1; grid.axes[2] = 1; w.frame()
  w.cal.confirm()
  w.pause()
  assert.deepEqual(w.cal.gears, { 1: [0.1, -1, -1] })
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(2))
}))

test('double Lanjut on the neutral step shows gear 1 and does not skip it', withTimers(() => {
  const w = setup()
  w.cal.start()
  w.cal.confirm()
  w.cal.confirm()
  w.pause()
  assert.deepEqual(w.ui.steps.map(s => s.n), [1, 2])
}))

// ---- Fix round 1, item 1: refusals in the handbrake step and the grid device lock

/** Runs `n` Lewati clicks, each followed by its pause. */
function skipSteps(w, n) { for (let k = 0; k < n; k++) { w.cal.skip(); w.pause() } }

test('A7 lever left in R when the handbrake step shows: button 7 is refused, not the handbrake', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1', '2', '3', '4', '5', '6'])
  w.frame(); press(a7, 7); w.frame(); w.pause()   // R recorded, lever stays in R
  assert.equal(w.ui.steps.at(-1).text, TEXT.handbrake)
  w.frame()
  assert.ok(w.ui.msgs.includes('Tombol #7 sudah dipakai gigi R, menunggu yang lain'))
  assert.equal(w.ui.done, null, 'button 7 did not finish the wizard as the handbrake')
  press(a7, 8); w.frame()
  assert.deepEqual(w.ui.done.shifter.handbrake, { kind: 'button', device: A7_ID, index: 8 })
}))

test('keys mode: the R key released and pressed again in the handbrake step is refused', withTimers(() => {
  const w = setup()
  w.cal.start(); passNeutral(w)
  holdKey(w, 'Digit1')
  skipSteps(w, 5)   // gears 2-6
  holdKey(w, 'KeyR')
  assert.equal(w.ui.steps.at(-1).text, TEXT.handbrake)
  send('keydown', 'KeyR'); w.frame(); send('keyup', 'KeyR')
  assert.ok(w.ui.msgs.includes('Tombol KeyR sudah dipakai gigi R, menunggu yang lain'))
  assert.equal(w.ui.done, null, 'KeyR did not finish the wizard as the handbrake')
  send('keydown', 'KeyP'); w.frame(); send('keyup', 'KeyP')
  assert.deepEqual(w.ui.done.shifter.handbrake, { kind: 'key', code: 'KeyP' })
}))

test('grid mode locked on pad A: an axis moved on pad B (no role on it) is not the next gear', withTimers(() => {
  const gridA = gridPad()
  const gridB = { id: 'Second Grid Shifter (fake)', axes: [0, 0, 0], buttons: [] }
  const w = setup({ padList: [gridB, gridA] })
  w.cal.start(); passNeutral(w)
  gridPoint(w, gridA, [-1, -1])
  gridA.axes[1] = 0; gridA.axes[2] = 0
  gridB.axes[1] = 1; gridB.axes[2] = 1
  w.frame(); w.cal.confirm(); w.pause()
  assert.deepEqual(Object.keys(w.cal.gears), ['1'], 'pad B gave no gear 2')
  assert.equal(w.ui.steps.at(-1).text, TEXT.gear(2))
  gridB.axes[1] = 0; gridB.axes[2] = 0
  gridPoint(w, gridA, [-1, 1])
  assert.deepEqual(w.cal.gears['2'], [0.1, -1, 1])
}))

// ---- Fix round 1, item 2: the wizard checks its result before saving

test('grid pad with a NaN axis: the NaN axis is never x or y and the result builds a LeverReader', withTimers(() => {
  const grid = { id: GRID_ID, axes: [NaN, 0, 0], buttons: [] }
  const w = setup({ padList: [grid] })
  w.cal.start(); passNeutral(w)
  gridPoint(w, grid, [0, -1])
  grid.axes[1] = 0; grid.axes[2] = 0
  skipSteps(w, 7)   // gears 2-6, R, handbrake
  assert.ok(w.ui.done, 'calibDone was called')
  const { shifter } = w.ui.done
  assert.deepEqual([shifter.axes.x, shifter.axes.y], [1, 2])
  assert.ok(Math.abs(shifter.axes.radius - 0.4) < 1e-9, `got ${shifter.axes.radius}`)
  assert.ok(w.input.lever, 'input built the lever reader')
  assert.equal(new LeverReader(shifter).read({ axes: [NaN, 0, -0.95] }), 1)
}))

test('a result LeverReader refuses: nothing saved, map kept, no calibDone, a failure message', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  const saved = store.get(STORE_KEY_V2)
  const mapBefore = w.input.map
  w.cal.start(); passNeutral(w)
  w.cal.buildShifter = () => ({
    mode: 'axes', device: GRID_ID, gears: { 1: [0, -1] },
    axes: { x: 1, y: 2, neutral: [0, 0], radius: Infinity }, handbrake: null,
  })
  shiftA7(w, a7, ['1'])
  skipSteps(w, 7)   // gears 2-6, R, handbrake
  assert.equal(w.ui.done, null, 'calibDone not called')
  assert.equal(w.cal.active, false, 'the wizard stopped')
  assert.equal(store.get(STORE_KEY_V2), saved, 'nothing saved')
  assert.equal(w.input.map, mapBefore, 'input.map not replaced')
  assert.equal(w.ui.msgs.at(-1),
    'Kalibrasi shifter gagal: shifter.axes.radius must be a positive number. Klik Batal lalu coba lagi.')
}))

// ---- Fix round 1, item 3: inputs owned by wheel, pedal and button roles (defaultMapping)

/** G29 at rest under defaultMapping(): clutch axis 1 released at 1. */
function restingG29() {
  const g29 = g29Pad()
  g29.axes[1] = 1
  return g29
}

test('default mapping: the G29 clutch (axis 1) pressed in the handbrake step is not recorded', withTimers(() => {
  const a7 = a7Pad()
  const g29 = restingG29()
  const w = setup({ padList: [g29, a7], map: defaultMapping() })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1'])
  skipSteps(w, 6)   // gears 2-6, R
  g29.axes[1] = -1; w.frame()
  w.cal.confirm()
  assert.equal(w.ui.done, null, 'the clutch is not the handbrake')
  assert.ok(w.ui.msgs.includes('Axis 1 dipakai kopling, menunggu yang lain'))
  w.cal.skip()
  assert.equal(w.ui.done.shifter.handbrake, null)
}))

test('default mapping: G29 button 5 (indLeft) is not recorded as the handbrake', withTimers(() => {
  const a7 = a7Pad()
  const g29 = restingG29()
  const w = setup({ padList: [g29, a7], map: defaultMapping() })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1'])
  skipSteps(w, 6)   // gears 2-6, R
  press(g29, 5); w.frame()
  assert.equal(w.ui.done, null, 'the indicator button is not the handbrake')
  assert.ok(w.ui.msgs.includes('Tombol #5 dipakai sein kiri, menunggu yang lain'))
  press(g29, 5, false); press(g29, 20); w.frame()
  assert.deepEqual(w.ui.done.shifter.handbrake, { kind: 'button', device: G29_ID, index: 20 })
}))

test('default mapping: the G29 steering axis turned on gear 1 is not a grid candidate', withTimers(() => {
  const g29 = restingG29()
  const grid = gridPad()
  const w = setup({ padList: [g29, grid], map: defaultMapping() })
  w.cal.start(); passNeutral(w)
  g29.axes[0] = 0.9; w.frame()
  w.cal.confirm(); w.pause()
  assert.deepEqual(w.cal.gears, {}, 'no gear from the steering axis')
  assert.equal(w.cal.mode, null, 'not locked to the wheel')
  assert.ok(w.ui.msgs.includes('Axis 0 dipakai setir, menunggu yang lain'))
  g29.axes[0] = 0
  gridPoint(w, grid, [0, -1])
  assert.equal(w.cal.device, GRID_ID)
}))

test('default mapping: a grid pad (not a wheel id) connected alone calibrates to the end', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid], map: defaultMapping() })
  w.cal.start(); passNeutral(w)
  for (const p of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) gridPoint(w, grid, p)
  grid.axes[1] = 0; grid.axes[2] = 0
  skipSteps(w, 4)   // gears 5, 6, R, handbrake
  const { shifter } = w.ui.done
  assert.deepEqual([shifter.mode, shifter.device, shifter.axes.x, shifter.axes.y], ['axes', GRID_ID, 1, 2])
  assert.equal(new LeverReader(shifter).read({ axes: [0.1, 0.95, 0.9] }), 4)
}))

test('default mapping: an A7 connected alone records buttons 4 and 5 as gears 5 and 6', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7], map: defaultMapping() })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1', '2', '3', '4', '5', '6', 'R'])
  press(a7, 8); w.frame()
  assert.deepEqual(w.ui.done.shifter.gears, { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 })
}))

test('default mapping: G29 button 4 (indRight) pressed on gear 1 is refused, not a gear', withTimers(() => {
  const a7 = a7Pad()
  const g29 = restingG29()
  const w = setup({ padList: [g29, a7], map: defaultMapping() })
  w.cal.start(); passNeutral(w)
  press(g29, 4); w.frame(); press(g29, 4, false); w.pause()
  assert.deepEqual(w.cal.gears, {})
  assert.ok(w.ui.msgs.includes('Tombol #4 dipakai sein kanan, menunggu yang lain'))
}))

test('grid lever on the wheel pad (axes 6, 7): the clutch pressed while shifting is never x or y', withTimers(() => {
  const g29 = restingG29()
  const w = setup({ padList: [g29], map: defaultMapping() })
  w.cal.start(); passNeutral(w)
  for (const [x, y, clutch] of [[-1, -1, -1], [-1, 1, 1], [1, -1, -1], [1, 1, 1]]) {
    g29.axes[6] = x; g29.axes[7] = y; g29.axes[1] = clutch
    w.frame(); w.cal.confirm(); w.pause()
  }
  skipSteps(w, 4)   // gears 5, 6, R, handbrake
  assert.deepEqual([w.ui.done.shifter.axes.x, w.ui.done.shifter.axes.y], [6, 7])
}))
