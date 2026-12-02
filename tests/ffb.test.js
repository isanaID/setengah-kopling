import test from 'node:test'
import assert from 'node:assert/strict'
import { computeForce } from '../src/ffb.js'

const KMH = 1 / 3.6
const RANGE = 900

/** Gaya untuk setir diputar `deg` derajat rim (positif = kanan) di kecepatan `kmh`. */
function force(deg, kmh, { range = RANGE, slip = 0, steerVel = 0 } = {}) {
  const car = { speed: kmh * KMH, slip }
  const input = { steer: deg / (range / 2), steerVel }
  const env = { rumble: false, kerb: false, jolt: 0, joltDir: 0, rangeDeg: range }
  return computeForce(car, input, env, 0)
}

test('setir lurus dan diam: tidak ada gaya', () => {
  assert.equal(force(0, 0), 0)
  assert.equal(force(0, 60), 0)
})

test('gaya selalu menarik ke tengah (berlawanan arah setir)', () => {
  for (const kmh of [0, 10, 60]) {
    assert.ok(force(30, kmh) < 0, `kanan 30° di ${kmh} km/j harus mendorong ke kiri`)
    assert.ok(force(-30, kmh) > 0, `kiri 30° di ${kmh} km/j harus mendorong ke kanan`)
  }
})

test('belok ringan 30° di 60 km/j sudah terasa jelas (>= 40% gaya maksimal)', () => {
  const f = Math.abs(force(30, 60))
  assert.ok(f >= 0.4, `30° di 60 km/j: ${f.toFixed(3)}`)
})

test('belok ringan 10° di 60 km/j tetap terasa (>= 15%, di atas gesekan G29)', () => {
  const f = Math.abs(force(10, 60))
  assert.ok(f >= 0.15, `10° di 60 km/j: ${f.toFixed(3)}`)
})

test('saat diam, 30° tetap ada tarikan ke tengah (>= 15%) tapi lebih ringan dari saat cepat', () => {
  const still = Math.abs(force(30, 0))
  const fast = Math.abs(force(30, 60))
  assert.ok(still >= 0.15, `30° diam: ${still.toFixed(3)}`)
  assert.ok(still < fast, `diam ${still.toFixed(3)} harus < 60 km/j ${fast.toFixed(3)}`)
})

test('tarikan naik dengan kecepatan', () => {
  const a = Math.abs(force(30, 5)), b = Math.abs(force(30, 25)), c = Math.abs(force(30, 60))
  assert.ok(a < b && b < c, `5→25→60 km/j: ${a.toFixed(3)} ${b.toFixed(3)} ${c.toFixed(3)}`)
})

test('tarikan naik dengan sudut lalu melandai (tidak linear)', () => {
  const f10 = Math.abs(force(10, 60)), f30 = Math.abs(force(30, 60))
  const f90 = Math.abs(force(90, 60)), f270 = Math.abs(force(270, 60))
  assert.ok(f10 < f30 && f30 < f90 && f90 <= f270, `${f10} ${f30} ${f90} ${f270}`)
  // 0→90° menambah jauh lebih banyak daripada 90→270°
  assert.ok(f90 - 0 > 3 * (f270 - f90), `kurva harus melandai: 90°=${f90.toFixed(3)} 270°=${f270.toFixed(3)}`)
})

test('gaya mengikuti derajat rim, bukan nilai steer: sama di rentang 900 dan 540', () => {
  const a = force(30, 60, { range: 900 }), b = force(30, 60, { range: 540 })
  assert.ok(Math.abs(a - b) < 1e-9, `900: ${a}, 540: ${b}`)
})

test('saat diam, gaya (termasuk gesekan ban) mengikuti derajat rim di rentang 900 dan 540', () => {
  for (const deg of [10, 30, 270]) {
    const a = force(deg, 0, { range: 900 }), b = force(deg, 0, { range: 540 })
    assert.ok(Math.abs(a - b) < 1e-9, `${deg}° diam — 900: ${a}, 540: ${b}`)
  }
})

test('tanpa rangeDeg di env, dianggap 900°', () => {
  const car = { speed: 60 * KMH, slip: 0 }
  const input = { steer: 30 / 450, steerVel: 0 }
  const f = computeForce(car, input, { rumble: false, kerb: false, jolt: 0, joltDir: 0 }, 0)
  assert.ok(Math.abs(f - force(30, 60)) < 1e-9)
})

test('ban kehilangan grip membuat setir lebih ringan', () => {
  const grip = Math.abs(force(90, 60)), slide = Math.abs(force(90, 60, { slip: 1 }))
  assert.ok(slide < grip * 0.6, `slip 1: ${slide.toFixed(3)} vs grip ${grip.toFixed(3)}`)
})

test('gaya tetap di rentang -1..1 walau setir mentok dan ada sentakan', () => {
  const car = { speed: 30, slip: 0 }
  const input = { steer: 1, steerVel: -50 }
  const f = computeForce(car, input, { rumble: true, kerb: true, jolt: 5, joltDir: -1, rangeDeg: 900 }, 0.3)
  assert.ok(f >= -1 && f <= 1, `f = ${f}`)
})
