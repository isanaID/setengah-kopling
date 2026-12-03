import test, { mock } from 'node:test'
import assert from 'node:assert/strict'

// Shifter wizard tests for inputs owned by wheel, pedal and button roles (defaultMapping).
// The browser stubs and pad helpers are copied from shifter-calib.test.js: shifter-calib.js
// (through input.js and mapping.js) reads localStorage, addEventListener and
// navigator.getGamepads, so the stubs go in first and the modules are imported afterwards.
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

const HANDBRAKE_TEXT = 'Opsional: pasang REM TANGAN (posisi P di shifter), atau klik Lewati.'

/** G29: 10 axes (throttle on 2 and brake on 5 released at 1), 25 buttons. */
function g29Pad() {
  return {
    id: G29_ID,
    axes: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0],
    buttons: Array.from({ length: 25 }, () => ({ pressed: false })),
  }
}

/** G29 at rest under defaultMapping(): clutch axis 1 released at 1. */
function restingG29() {
  const g29 = g29Pad()
  g29.axes[1] = 1
  return g29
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

/** Records every ui call. */
function wizardUi() {
  const ui = { steps: [], msgs: [], done: null }
  ui.calibStep = (n, total, text, optional) => { ui.steps.push({ n, total, text, optional }) }
  ui.calibMsg = (m) => { ui.msgs.push(m) }
  ui.calibDone = (map) => { ui.done = map }
  return ui
}

/**
 * Fresh Input with the default mapping saved, the given pads and a wizard (not started).
 * `frame()` is one game frame: poll, then the wizard tick. `pause()` runs out the 350 ms pause.
 */
function setup({ padList = [] } = {}) {
  store.clear()
  store.set(STORE_KEY_V2, JSON.stringify(defaultMapping()))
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

/** Moves the grid lever (axes 1 and 2) to a point and confirms it. */
function gridPoint(w, pad, [x, y]) {
  pad.axes[1] = x; pad.axes[2] = y
  w.frame()
  w.cal.confirm()
  w.pause()
}

/** Runs `n` Lewati clicks, each followed by its pause. */
function skipSteps(w, n) { for (let k = 0; k < n; k++) { w.cal.skip(); w.pause() } }

function withTimers(fn) {
  return () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    try { fn() } finally { mock.timers.reset() }
  }
}

// ---- Fix round 1, item 3: inputs owned by wheel, pedal and button roles

test('default mapping: the G29 clutch (axis 1) pressed in the handbrake step is not recorded', withTimers(() => {
  const a7 = a7Pad()
  const g29 = restingG29()
  const w = setup({ padList: [g29, a7] })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1'])
  skipSteps(w, 6)   // gears 2-6, R
  g29.axes[1] = -1; w.frame()
  w.cal.confirm()
  assert.equal(w.ui.done, null, 'the clutch is not the handbrake')
  assert.ok(w.ui.msgs.includes('Axis #1 dipakai kopling, menunggu yang lain'))
  w.cal.skip()
  assert.equal(w.ui.done.shifter.handbrake, null)
}))

test('default mapping: G29 button 5 (indLeft) is not recorded as the handbrake', withTimers(() => {
  const a7 = a7Pad()
  const g29 = restingG29()
  const w = setup({ padList: [g29, a7] })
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
  const w = setup({ padList: [g29, grid] })
  w.cal.start(); passNeutral(w)
  g29.axes[0] = 0.9; w.frame()
  w.cal.confirm(); w.pause()
  assert.deepEqual(w.cal.gears, {}, 'no gear from the steering axis')
  assert.equal(w.cal.mode, null, 'not locked to the wheel')
  assert.ok(w.ui.msgs.includes('Axis #0 dipakai setir, menunggu yang lain'))
  g29.axes[0] = 0
  gridPoint(w, grid, [0, -1])
  assert.equal(w.cal.device, GRID_ID)
}))

test('default mapping: a grid pad (not a wheel id) connected alone calibrates to the end', withTimers(() => {
  const grid = gridPad()
  const w = setup({ padList: [grid] })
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
  const w = setup({ padList: [a7] })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1', '2', '3', '4', '5', '6', 'R'])
  press(a7, 8); w.frame()
  assert.deepEqual(w.ui.done.shifter.gears, { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 })
}))

test('default mapping: G29 button 4 (indRight) pressed on gear 1 is refused, not a gear', withTimers(() => {
  const a7 = a7Pad()
  const g29 = restingG29()
  const w = setup({ padList: [g29, a7] })
  w.cal.start(); passNeutral(w)
  press(g29, 4); w.frame(); press(g29, 4, false); w.pause()
  assert.deepEqual(w.cal.gears, {})
  assert.ok(w.ui.msgs.includes('Tombol #4 dipakai sein kanan, menunggu yang lain'))
}))

test('grid lever on the wheel pad (axes 6, 7): the clutch pressed while shifting is never x or y', withTimers(() => {
  const g29 = restingG29()
  const w = setup({ padList: [g29] })
  w.cal.start(); passNeutral(w)
  for (const [x, y, clutch] of [[-1, -1, -1], [-1, 1, 1], [1, -1, -1], [1, 1, 1]]) {
    g29.axes[6] = x; g29.axes[7] = y; g29.axes[1] = clutch
    w.frame(); w.cal.confirm(); w.pause()
  }
  skipSteps(w, 4)   // gears 5, 6, R, handbrake
  assert.deepEqual([w.ui.done.shifter.axes.x, w.ui.done.shifter.axes.y], [6, 7])
}))

// ---- Fix round 2, item 1: a wheel pad that shows up after start() still has its roles

/** Clutch pressed in the handbrake step after the G29 rested one frame; Lanjut clicked. */
function pressClutchInHandbrakeStep(w, g29) {
  assert.equal(w.ui.steps.at(-1).text, HANDBRAKE_TEXT)
  w.frame()   // the G29 rests one frame first, so its released clutch is the base
  g29.axes[1] = -1; w.frame()
  w.cal.confirm()
}

test('G29 connected after gear 1 is recorded: its clutch in the handbrake step is not recorded', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1'])
  const g29 = restingG29()
  pads = [a7, g29]
  skipSteps(w, 6)   // gears 2-6, R
  pressClutchInHandbrakeStep(w, g29)
  assert.equal(w.ui.done, null, 'the clutch is not the handbrake')
  assert.ok(w.ui.msgs.includes('Axis #1 dipakai kopling, menunggu yang lain'))
}))

test('G29 connected after start() but before neutral is confirmed: its clutch is not the handbrake', withTimers(() => {
  const a7 = a7Pad()
  const w = setup({ padList: [a7] })
  w.cal.start()
  const g29 = restingG29()
  pads = [a7, g29]
  passNeutral(w)
  shiftA7(w, a7, ['1'])
  skipSteps(w, 6)   // gears 2-6, R
  pressClutchInHandbrakeStep(w, g29)
  assert.equal(w.ui.done, null, 'the clutch is not the handbrake')
  assert.ok(w.ui.msgs.includes('Axis #1 dipakai kopling, menunggu yang lain'))
}))

// ---- Fix round 2, item 3: role refusals in the handbrake step

test('handbrake step: a farther-moving clutch does not block a shorter handbrake axis on another pad', withTimers(() => {
  const a7 = a7Pad()
  const g29 = restingG29()
  const hb = handbrakePad()
  const w = setup({ padList: [g29, a7, hb] })
  w.cal.start(); passNeutral(w)
  shiftA7(w, a7, ['1'])
  skipSteps(w, 6)   // gears 2-6, R
  g29.axes[1] = -1; w.frame()     // clutch travel 2
  hb.axes[0] = -0.4; w.frame()    // handbrake travel 0.6
  w.cal.confirm()
  assert.deepEqual(w.ui.done.shifter.handbrake,
    { kind: 'axis', device: HB_ID, axis: 0, released: -1, pressed: -0.4 })
}))

test('buttons shifter on the G29: its clutch in the handbrake step is refused on the same pad', withTimers(() => {
  const g29 = restingG29()
  const w = setup({ padList: [g29] })
  w.cal.start(); passNeutral(w)
  for (const b of [12, 13]) { w.frame(); press(g29, b); w.frame(); press(g29, b, false); w.pause() }
  skipSteps(w, 5)   // gears 3-6, R
  assert.deepEqual([w.cal.mode, w.cal.device], ['buttons', G29_ID])
  g29.axes[1] = -1; w.frame()
  w.cal.confirm()
  assert.equal(w.ui.done, null, 'the clutch is not the handbrake')
  assert.equal(w.ui.msgs.at(-1), 'Axis #1 dipakai kopling, menunggu yang lain')
  w.cal.skip()
  assert.equal(w.ui.done.shifter.handbrake, null)
}))

// ---- Fix round 2, item 4: the same lever point is one gear whatever the role axes do

test('grid lever on the G29 (axes 6, 7): the same point with the clutch moved is refused as gear 2', withTimers(() => {
  const g29 = restingG29()
  const w = setup({ padList: [g29] })
  w.cal.start(); passNeutral(w)
  g29.axes[6] = -1; g29.axes[7] = -1; g29.axes[1] = -1
  w.frame(); w.cal.confirm(); w.pause()
  g29.axes[1] = 1
  w.frame(); w.cal.confirm(); w.pause()
  assert.deepEqual(Object.keys(w.cal.gears), ['1'], 'no gear 2 at the gear 1 point')
  assert.equal(w.ui.msgs.at(-1), 'Titik ini sudah dipakai gigi 1, menunggu yang lain')
}))

test('grid lever on the G29: the same point with the steering turned 0.3 is refused as gear 2', withTimers(() => {
  const g29 = restingG29()
  const w = setup({ padList: [g29] })
  w.cal.start(); passNeutral(w)
  g29.axes[6] = -1; g29.axes[7] = -1
  w.frame(); w.cal.confirm(); w.pause()
  g29.axes[0] = 0.3
  w.frame(); w.cal.confirm(); w.pause()
  assert.deepEqual(Object.keys(w.cal.gears), ['1'], 'no gear 2 at the gear 1 point')
  assert.equal(w.ui.msgs.at(-1), 'Titik ini sudah dipakai gigi 1, menunggu yang lain')
}))
