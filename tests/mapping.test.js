import test from 'node:test'
import assert from 'node:assert/strict'

// mapping.js moves the old LeftLane key when it is imported, so the localStorage stub (with an
// old-name value already in it) goes in first and the module is imported afterwards.
const V1 = 'setengah-kopling.mapping.v1'
const V2 = 'setengah-kopling.mapping.v2'
const OLD_NAME = 'leftlane-g29.mapping.v1'

const store = new Map()
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)) },
  removeItem: k => { store.delete(k) },
}
const OLD_NAME_VALUE = JSON.stringify({ steer: { axis: 3 } })
store.set(OLD_NAME, OLD_NAME_VALUE)

const {
  STORE_KEY, STORE_KEY_V1, migrateKey, defaultMapping, migrateV1,
  loadMapping, saveMapping, resetMapping, needsGearButtonsHint,
} = await import('../src/mapping.js')

const read = k => JSON.parse(store.get(k))

/** v1 mapping as the steering wizard saved it on the G29. */
const G29_V1 = {
  steer: { axis: 0, invert: false, deadzone: 0 },
  throttle: { axis: 2, released: 1, pressed: -1 },
  brake: { axis: 5, released: 1, pressed: -1 },
  clutch: { axis: 1, released: 1, pressed: -1 },
  buttons: { indLeft: 5, indRight: 4, reset: 9, gearUp: 12, gearDown: 13, start: 14 },
}

test('importing the module moves the LeftLane-era key to the .v1 key', () => {
  assert.equal(store.get(V1), OLD_NAME_VALUE)
  assert.equal(store.has(OLD_NAME), false)
})

test('store keys', () => {
  assert.equal(STORE_KEY, V2)
  assert.equal(STORE_KEY_V1, V1)
})

test('migrateKey keeps an existing value under the new key', () => {
  store.clear()
  store.set('a', '1')
  store.set('b', '2')
  migrateKey('a', 'b')
  assert.equal(store.get('b'), '2')
  assert.equal(store.has('a'), false)
})

test('defaultMapping is the v2 default with no device anywhere and no shifter', () => {
  const m = defaultMapping()
  assert.equal(m.v, 2)
  assert.equal(m.shifter, null)
  assert.deepEqual(m.steer, { device: null, axis: 0, invert: false, deadzone: 0 })
  assert.deepEqual(m.throttle, { device: null, axis: 2, released: 1, pressed: -1 })
  assert.deepEqual(m.brake, { device: null, axis: 5, released: 1, pressed: -1 })
  assert.deepEqual(m.clutch, { device: null, axis: 1, released: 1, pressed: -1 })
  assert.deepEqual(m.buttons, {
    indLeft: { device: null, index: 5 },
    indRight: { device: null, index: 4 },
    reset: { device: null, index: 9 },
  })
})

test('defaultMapping returns a new object each call', () => {
  const a = defaultMapping()
  a.steer.axis = 99
  assert.equal(defaultMapping().steer.axis, 0)
})

test('migrateV1 turns a full G29 v1 mapping into v2', () => {
  const m = migrateV1(G29_V1)
  assert.equal(m.v, 2)
  assert.equal(m.shifter, null)
  assert.equal(m.steer.device, null)
  assert.equal(m.steer.axis, 0)
  assert.equal(m.clutch.device, null)
  assert.equal(m.clutch.axis, 1)
  assert.equal(m.throttle.device, null)
  assert.equal(m.brake.device, null)
  assert.deepEqual(m.buttons.gearUp, { device: null, index: 12 })
  assert.deepEqual(m.buttons.start, { device: null, index: 14 })
  assert.deepEqual(m.buttons.indLeft, { device: null, index: 5 })
})

test('migrateV1 keeps the auto clutch (axis null)', () => {
  const m = migrateV1({ ...G29_V1, clutch: { axis: null, released: 0, pressed: 1 } })
  assert.equal(m.clutch.axis, null)
  assert.equal(m.clutch.device, null)
})

test('migrateV1 on an incomplete v1 mapping fills roles from the default and adds no buttons', () => {
  const m = migrateV1({ steer: { axis: 0 } })
  assert.equal(m.throttle.axis, 2)
  assert.equal(m.brake.axis, 5)
  assert.equal(m.steer.invert, false)
  assert.equal('gearUp' in m.buttons, false)
  assert.equal('gearDown' in m.buttons, false)
  assert.equal('start' in m.buttons, false)
})

test('migrateV1 does not fill buttons from the default when v1 had none', () => {
  assert.deepEqual(migrateV1({ steer: { axis: 0 } }).buttons, {})
})

test('migrateV1 keeps a skipped (null) button as null', () => {
  const m = migrateV1({ ...G29_V1, buttons: { indLeft: 5, gearUp: null } })
  assert.equal(m.buttons.gearUp, null)
  assert.equal('gearDown' in m.buttons, false)
})

test('migrateV1 does not change its input', () => {
  const old = structuredClone(G29_V1)
  migrateV1(old)
  assert.deepEqual(old, G29_V1)
})

test('migrateV1 does not touch localStorage', () => {
  store.clear()
  migrateV1(G29_V1)
  assert.equal(store.size, 0)
})

test('loadMapping with only .v1 saved migrates it, writes .v2 and leaves .v1', () => {
  store.clear()
  store.set(V1, JSON.stringify(G29_V1))
  const m = loadMapping()
  assert.equal(m.v, 2)
  assert.deepEqual(m.buttons.gearUp, { device: null, index: 12 })
  assert.deepEqual(read(V2), m)
  assert.deepEqual(read(V1), G29_V1)
})

test('loadMapping migrates .v1 again when it is written after a load (each call reads storage)', () => {
  store.clear()
  assert.deepEqual(loadMapping(), defaultMapping())
  store.set(V1, JSON.stringify({ ...G29_V1, steer: { axis: 7, invert: true, deadzone: 0 } }))
  assert.equal(loadMapping().steer.axis, 7)
})

test('loadMapping prefers .v2 over .v1', () => {
  store.clear()
  store.set(V1, JSON.stringify(G29_V1))
  const v2 = { ...defaultMapping(), steer: { device: 'wheel', axis: 4, invert: true, deadzone: 0 } }
  store.set(V2, JSON.stringify(v2))
  assert.deepEqual(loadMapping(), v2)
})

test('loadMapping ignores corrupt or shapeless values and falls back to the default', () => {
  store.clear()
  store.set(V2, '{not json')
  store.set(V1, JSON.stringify({ foo: 1 }))
  assert.deepEqual(loadMapping(), defaultMapping())
  store.set(V2, JSON.stringify({ steer: { axis: 0 } }))   // no v: 2, so not a v2 mapping
  assert.deepEqual(loadMapping(), defaultMapping())
})

test('loadMapping returns a new object each call', () => {
  store.clear()
  saveMapping(defaultMapping())
  const a = loadMapping()
  a.steer.axis = 42
  assert.equal(loadMapping().steer.axis, 0)
})

test('saveMapping writes to the .v2 key', () => {
  store.clear()
  const m = migrateV1(G29_V1)
  saveMapping(m)
  assert.deepEqual(read(V2), m)
  assert.equal(store.has(V1), false)
})

test('resetMapping removes both keys and loadMapping then returns the default', () => {
  store.clear()
  store.set(V1, JSON.stringify(G29_V1))
  saveMapping(migrateV1(G29_V1))
  const r = resetMapping()
  assert.deepEqual(r, defaultMapping())
  assert.equal(store.has(V1), false)
  assert.equal(store.has(V2), false)
  assert.deepEqual(loadMapping(), defaultMapping())
})

test('needsGearButtonsHint is true for a v1 mapping saved before the gear-button steps', () => {
  store.clear()
  store.set(V1, JSON.stringify({ steer: { axis: 0 }, buttons: { indLeft: 5, indRight: 4, reverse: 1 } }))
  assert.equal(needsGearButtonsHint(), true)
  assert.equal(store.has(V2), false, 'the hint check must not write the migrated mapping')
})

test('needsGearButtonsHint is false with nothing saved', () => {
  store.clear()
  assert.equal(needsGearButtonsHint(), false)
})

test('needsGearButtonsHint is false for a v2 mapping whose gearUp step was skipped', () => {
  store.clear()
  saveMapping({ ...defaultMapping(), buttons: { ...defaultMapping().buttons, gearUp: null } })
  assert.equal(needsGearButtonsHint(), false)
})

test('needsGearButtonsHint is true for a v2 mapping without any gear-button key', () => {
  store.clear()
  saveMapping(defaultMapping())
  assert.equal(needsGearButtonsHint(), true)
})

test('needsGearButtonsHint is false for corrupt storage', () => {
  store.clear()
  store.set(V2, '{not json')
  assert.equal(needsGearButtonsHint(), false)
})

// --- r1: hint and validity rules, failed write during migration ---

test('needsGearButtonsHint is true for a v1 mapping with only steer (no buttons object)', () => {
  store.clear()
  store.set(V1, JSON.stringify({ steer: { axis: 0 } }))
  assert.equal(needsGearButtonsHint(), true)
  assert.equal(store.has(V2), false)
})

test('needsGearButtonsHint ignores a .v2 value whose v is not 2 and reads .v1 instead', () => {
  store.clear()
  store.set(V2, JSON.stringify({ steer: { axis: 0 }, buttons: { gearUp: null } }))
  store.set(V1, JSON.stringify({ steer: { axis: 0 }, buttons: { indLeft: 5 } }))
  assert.equal(needsGearButtonsHint(), true)
})

test('needsGearButtonsHint ignores a .v2 value whose v is not 2 and is false with no .v1', () => {
  store.clear()
  store.set(V2, JSON.stringify({ v: 3, steer: { axis: 0 } }))
  assert.equal(needsGearButtonsHint(), false)
})

test('loadMapping ignores a .v2 value without steer', () => {
  store.clear()
  store.set(V2, JSON.stringify({ v: 2 }))
  assert.deepEqual(loadMapping(), defaultMapping())
})

test('loadMapping ignores a .v1 value without steer', () => {
  store.clear()
  store.set(V1, JSON.stringify({ buttons: { gearUp: 12 } }))
  assert.deepEqual(loadMapping(), defaultMapping())
  assert.equal(store.has(V2), false)
})

test('loadMapping still returns the migrated mapping when writing .v2 fails', (t) => {
  store.clear()
  store.set(V1, JSON.stringify(G29_V1))
  t.mock.method(globalThis.localStorage, 'setItem', () => {
    throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
  })
  const warn = t.mock.method(console, 'warn', () => {})
  let m
  assert.doesNotThrow(() => { m = loadMapping() })
  assert.deepEqual(m, migrateV1(G29_V1))
  assert.equal(store.has(V2), false)
  assert.equal(warn.mock.callCount(), 1)
  assert.match(String(warn.mock.calls[0].arguments[0]), /setengah-kopling\.mapping\.v2/)
})

test('migrateV1 without a clutch key gives the auto clutch (axis null), not the default pedal', () => {
  assert.equal(migrateV1({ steer: { axis: 0 } }).clutch.axis, null)
})
