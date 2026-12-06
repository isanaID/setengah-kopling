import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BUTTON_ACTIONS, ButtonBinder, assignButton, bindingText, shifterButtonKeys, actionLabel,
} from '../src/button-map.js'

// "Tombol G29" screen (button-map.js). Ids as the owner's devices report them.
const G29_ID = 'G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)'
const A7_ID = 'A7 Gear Shift (Vendor: 11ff Product: b772)'
const pad = (id, n, pressed = []) => ({
  id, buttons: Array.from({ length: n }, (_, k) => ({ pressed: pressed.includes(k) })),
})
const g29 = (pressed = []) => pad(G29_ID, 25, pressed)
const a7 = (pressed = []) => pad(A7_ID, 10, pressed)
/** padFor stand-in: device null is the G29. */
const resolve = role => role.device ?? G29_ID

test('BUTTON_ACTIONS: unique keys, the old wizard buttons and every new action', () => {
  const keys = BUTTON_ACTIONS.map(a => a.key)
  assert.equal(new Set(keys).size, keys.length)
  for (const k of ['indLeft', 'indRight', 'gearUp', 'gearDown', 'start', 'reset',
    'lookLeft', 'lookRight', 'pause', 'handbrake', 'neutral']) assert.ok(keys.includes(k), k)
  assert.equal(BUTTON_ACTIONS.find(a => a.key === 'lookLeft').kind, 'held')
  assert.equal(BUTTON_ACTIONS.find(a => a.key === 'pause').kind, 'edge')
})

test('shifterButtonKeys: button gears and the handbrake button; keys mode and null give none', () => {
  const sh = { mode: 'buttons', device: A7_ID, gears: { 1: 0, R: 7 }, handbrake: { kind: 'button', device: A7_ID, index: 8 } }
  assert.deepEqual([...shifterButtonKeys(sh)].sort(), [`${A7_ID}#0`, `${A7_ID}#7`, `${A7_ID}#8`].sort())
  assert.equal(shifterButtonKeys({ mode: 'keys', device: null, gears: { 1: 'Digit1' }, handbrake: null }).size, 0)
  assert.equal(shifterButtonKeys(null).size, 0)
})

test('assignButton: sets the key and takes the button from another action on the same pad', () => {
  const before = { indLeft: { device: null, index: 5 }, reset: { device: G29_ID, index: 9 } }
  const { buttons, moved } = assignButton(before, 'lookLeft', { device: G29_ID, index: 5 }, resolve)
  assert.deepEqual(buttons.lookLeft, { device: G29_ID, index: 5 })
  assert.equal(buttons.indLeft, null, 'device null resolves to the G29, so it is the same button')
  assert.deepEqual(buttons.reset, { device: G29_ID, index: 9 })
  assert.deepEqual(moved, ['indLeft'])
  assert.deepEqual(before.indLeft, { device: null, index: 5 }, 'input not changed')
})

test('assignButton: the same index on another pad is a different button', () => {
  const { buttons, moved } = assignButton({ pause: { device: A7_ID, index: 5 } }, 'start', { device: G29_ID, index: 5 }, resolve)
  assert.deepEqual(buttons.pause, { device: A7_ID, index: 5 })
  assert.deepEqual(moved, [])
})

test('assignButton: re-assigning the same key to its own button moves nothing', () => {
  const { moved } = assignButton({ start: { device: G29_ID, index: 3 } }, 'start', { device: G29_ID, index: 3 }, resolve)
  assert.deepEqual(moved, [])
})

test('bindingText: unset, unplugged, wheel button, and another pad by its short name', () => {
  assert.equal(bindingText(null, null, false), 'belum diatur')
  assert.equal(bindingText(undefined, null, false), 'belum diatur')
  assert.equal(bindingText({ device: G29_ID, index: 4 }, null, false), 'Tombol #4 (perangkat tidak terhubung)')
  assert.equal(bindingText({ device: G29_ID, index: 4 }, g29(), true), 'Tombol #4')
  assert.equal(bindingText({ device: A7_ID, index: 9 }, a7(), false), 'Tombol #9 · A7 Gear Shift')
})

test('actionLabel: known key gives its label, unknown key itself', () => {
  assert.equal(actionLabel('pause'), 'Jeda / menu')
  assert.equal(actionLabel('xyz'), 'xyz')
})

test('ButtonBinder: records the next new press and goes idle', () => {
  const b = new ButtonBinder()
  assert.equal(b.tick([g29()]), null, 'idle binder records nothing')
  b.start('lookLeft', [g29()])
  assert.equal(b.active, true)
  assert.equal(b.tick([g29()]), null)
  assert.deepEqual(b.tick([g29([7])]), { key: 'lookLeft', binding: { device: G29_ID, index: 7 } })
  assert.equal(b.active, false)
  assert.equal(b.tick([g29([3])]), null)
})

test('ButtonBinder: a button held at start counts only after release and a new press', () => {
  const b = new ButtonBinder()
  b.start('pause', [g29([2])])
  assert.equal(b.tick([g29([2])]), null)
  assert.equal(b.tick([g29()]), null)
  assert.deepEqual(b.tick([g29([2])]).binding, { device: G29_ID, index: 2 })
})

test('ButtonBinder: a shifter button is reported once per press and not recorded', () => {
  const b = new ButtonBinder()
  const owned = new Set([`${A7_ID}#0`])
  b.start('start', [g29(), a7()])
  assert.deepEqual(b.tick([g29(), a7([0])], owned), { owned: { device: A7_ID, index: 0 } })
  assert.equal(b.tick([g29(), a7([0])], owned), null, 'still held: no second report')
  assert.equal(b.active, true)
  assert.deepEqual(b.tick([g29([1]), a7([0])], owned).binding, { device: G29_ID, index: 1 })
})

test('ButtonBinder: a pad first seen mid-recording is baselined, not recorded on that frame', () => {
  const b = new ButtonBinder()
  b.start('reset', [g29()])
  assert.equal(b.tick([g29(), a7([4])]), null)
  assert.equal(b.tick([g29(), a7()]), null)
  assert.deepEqual(b.tick([g29(), a7([4])]).binding, { device: A7_ID, index: 4 })
})

test('ButtonBinder.cancel stops the recording', () => {
  const b = new ButtonBinder()
  b.start('reset', [g29()])
  b.cancel()
  assert.equal(b.tick([g29([1])]), null)
})
