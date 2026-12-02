import test from 'node:test'
import assert from 'node:assert/strict'
import { Drivetrain } from '../src/drivetrain.js'

const FRAME = 1 / 60

/** Satu frame dengan pedal kopling null (mode otomatis); mengembalikan v baru. */
function autoFrame(car, v, { throttle = 0, brake = 0, handbrake = false } = {}) {
  return car.step(FRAME, { throttle, brake, clutch: null, handbrake, v })
}

/** Jalankan `seconds` detik mode otomatis; mengembalikan v akhir dan rpm minimum. */
function runAuto(car, v0, seconds, controls) {
  let v = v0
  let minRpm = Infinity
  for (let t = 0; t < seconds; t += FRAME) {
    v = autoFrame(car, v, controls)
    minRpm = Math.min(minRpm, car.rpm)
  }
  return { v, minRpm }
}

/** Mobil hidup di gigi `gear`, kecepatan `v`, tanpa event. */
function carIn(gear, v = 0) {
  const car = new Drivetrain()
  if (gear !== 'N') assert.equal(car.requestGear(gear, null), true)
  car.v = v
  car.drainEvents()
  return car
}

test('auto start tanpa mati: gigi 1, gas 0.3, 5 s', () => {
  const car = carIn(1)
  const { v } = runAuto(car, 0, 5, { throttle: 0.3 })
  assert.equal(car.engineOn, true)
  assert.ok(v > 2, `v harus > 2, dapat ${v}`)
  assert.deepEqual(car.drainEvents(), [])
})

test('auto idle tanpa gas: gigi 1, gas 0, 5 s, mesin tetap hidup', () => {
  const car = carIn(1)
  runAuto(car, 0, 5, { throttle: 0 })
  assert.equal(car.engineOn, true)
  assert.deepEqual(car.drainEvents(), [])
})

test('auto ganti gigi: shiftUp(null) di ~6 m/s berujung gigi 2, hidup, tanpa grind', () => {
  const car = carIn(1)
  let v = 0
  for (let t = 0; v <= 6 && t < 10; t += FRAME) v = autoFrame(car, v, { throttle: 0.6 })
  assert.ok(v > 6, `harus mencapai v > 6 sebelum ganti gigi, dapat ${v}`)
  assert.equal(car.shiftUp(null), true)
  runAuto(car, v, 3, { throttle: 0.6 })
  assert.equal(car.gear, 2)
  assert.equal(car.engineOn, true)
  assert.equal(car.drainEvents().includes('grind'), false)
})

test('auto rem sampai berhenti: gigi 2, v 8, kopling sudah menyambung, rem 1, gas 0, 5 s', () => {
  const car = carIn(2, 8)
  const { v: vCruise } = runAuto(car, 8, 2, { throttle: 0.4 }) // sambung dulu sebelum mengerem
  assert.ok(car.engage > 0.9, `kopling harus menyambung sebelum rem, engage ${car.engage}`)
  const { v } = runAuto(car, vCruise, 5, { brake: 1 })
  assert.equal(car.engineOn, true)
  assert.equal(v, 0)
  assert.deepEqual(car.drainEvents(), [])
})

test('auto jeda ganti gigi: engage 0 sekitar 0.3 s lalu naik lagi', () => {
  const car = carIn(1)
  let v = 0
  for (let t = 0; v <= 6 && t < 10; t += FRAME) v = autoFrame(car, v, { throttle: 0.6 })
  assert.ok(car.engage > 0.5, 'sebelum ganti gigi kopling sudah menggigit')
  car.shiftUp(null)
  v = autoFrame(car, v, { throttle: 0.6 })
  assert.equal(car.engage, 0, 'frame pertama sesudah ganti gigi: terlepas')
  for (let i = 0; i < 12; i++) v = autoFrame(car, v, { throttle: 0.6 }) // 0.2 s
  assert.equal(car.engage, 0, 'masih dalam jeda 0.3 s')
  for (let i = 0; i < 30; i++) v = autoFrame(car, v, { throttle: 0.6 }) // total ~0.72 s
  assert.ok(car.engage > 0, 'jeda sudah lewat, kopling menyambung lagi')
})

test('auto: engage 1 bila rpm jauh di atas ambang', () => {
  const car = carIn(2, 12)
  runAuto(car, 12, 1, { throttle: 0.4 })
  assert.equal(car.engage, 1)
})

test('auto: ganti gigi yang ditolak tidak memulai jeda', () => {
  const car = carIn(3, 10)
  const { v } = runAuto(car, 10, 2, { throttle: 0.4 }) // jeda awal habis, kopling menggigit
  assert.equal(car.engage, 1)
  assert.equal(car.requestGear('R', null), false) // R ditolak pada ~10 m/s
  autoFrame(car, v, { throttle: 0.4 })
  assert.equal(car.engage, 1, 'penolakan tidak boleh melepas kopling')
  assert.deepEqual(car.drainEvents(), [])
})

test('mode manual tidak terpengaruh: pedal angka tetap dipakai apa adanya', () => {
  const car = carIn(1)
  car.step(FRAME, { throttle: 0.3, brake: 0, clutch: 1, handbrake: false, v: 0 })
  assert.equal(car.engage, 0)
  car.step(FRAME, { throttle: 0.3, brake: 0, clutch: 0, handbrake: false, v: 0 })
  assert.equal(car.engage, 1)
})

test('jeda otomatis tidak bocor ke mode manual sesudahnya', () => {
  const car = carIn(1)
  autoFrame(car, 0, {})
  car.shiftUp(null)
  car.step(FRAME, { throttle: 0, brake: 0, clutch: 0, handbrake: false, v: 0 })
  assert.equal(car.engage, 1)
})

/** Start dari diam di gigi 1; rpm minimum sesudah engage > 0 pertama kali. */
function startMinRpmAfterBite(throttle) {
  const car = carIn(1)
  let v = 0
  let bitten = false
  let minRpm = Infinity
  for (let t = 0; t < 5; t += FRAME) {
    v = autoFrame(car, v, { throttle })
    bitten = bitten || car.engage > 0
    if (bitten) minRpm = Math.min(minRpm, car.rpm)
  }
  return { car, minRpm }
}

for (const throttle of [0.3, 0.4, 0.6]) {
  test(`auto start gas ${throttle}: rpm tidak jatuh di bawah 900 sesudah kopling menyambung`, () => {
    const { car, minRpm } = startMinRpmAfterBite(throttle)
    assert.equal(car.engineOn, true)
    assert.ok(minRpm >= 900, `rpm minimum ${minRpm.toFixed(0)} < 900`)
  })
}

/** Gigi `gear` melaju di `v0` dengan gas sampai kopling terkunci penuh, lalu rem 1 + rem tangan. */
function brakeHardFromLocked(gear, v0) {
  const car = carIn(gear, v0)
  const { v: vCruise } = runAuto(car, v0, 2, { throttle: 0.4 })
  assert.equal(car.engage, 1)
  assert.equal(car.locked, true, 'kopling harus terkunci sebelum rem')
  const { v, minRpm } = runAuto(car, vCruise, 5, { brake: 1, handbrake: true })
  return { car, v, minRpm }
}

for (const [gear, v0] of [[1, 5], [1, 8], [2, 8]]) {
  test(`auto rem penuh + rem tangan dari kopling terkunci: gigi ${gear} @${v0} m/s tidak mati`, () => {
    const { car, v, minRpm } = brakeHardFromLocked(gear, v0)
    assert.equal(car.drainEvents().includes('stall'), false)
    assert.equal(car.engineOn, true)
    assert.ok(minRpm >= 600, `rpm minimum ${minRpm.toFixed(0)} < 600`)
    assert.equal(v, 0)
  })
}
