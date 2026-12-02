import test from 'node:test'
import assert from 'node:assert/strict'
import { Drivetrain } from '../src/drivetrain.js'

// Karakterisasi perilaku Drivetrain.step() di kemiringan 8/12/18% (spec tanjakan §10).
// Tidak ada kode baru: test ini mengunci perilaku yang sudah ada.

const FRAME = 1 / 60
const GRADES = [0.08, 0.12, 0.18]
const MIN_WINDOW_VALUES = 4 // 4 nilai p per 0,01 = lebar 0,03 (spec §10.7; terukur 6/5/4 di 8/12/18%)
const HOLD_MIN_V = -0.05

/** Drivetrain baru di gigi N, mesin hidup di idle. */
function neutralCar() {
  return new Drivetrain()
}

/** Drivetrain baru di gigi 1 (masuk dengan pedal 1), mesin hidup, v = 0. */
function firstGearCar() {
  const car = new Drivetrain()
  assert.equal(car.requestGear(1, 1), true)
  car.v = 0
  car.drainEvents()
  return car
}

/** Jalankan `seconds` detik; `inpFn(t)` memberi input tanpa v. Kembalikan v tiap frame. */
function run(car, seconds, inpFn) {
  const speeds = []
  const n = Math.round(seconds / FRAME)
  for (let i = 0; i < n; i++) {
    car.step(FRAME, { ...inpFn(i * FRAME), v: car.v })
    speeds.push(car.v)
  }
  return speeds
}

const idleN = (slope, extra = {}) => () => ({
  throttle: 0, brake: 0, clutch: 0, handbrake: false, slope, ...extra,
})

/** Satu percobaan p: rem tangan + gas 0,3 sambil pedal turun ke p (1 s), lepas rem tangan (5 s). */
function holdTrial(slope, p) {
  const car = firstGearCar()
  run(car, 1, (t) => ({
    throttle: 0.3, brake: 0, handbrake: true, slope, clutch: 1 + (p - 1) * Math.min(t / 1, 1),
  }))
  const speeds = run(car, 5, () => ({
    throttle: 0.3, brake: 0, handbrake: false, slope, clutch: p,
  }))
  return { minV: Math.min(...speeds), engineOn: car.engineOn }
}

/** Panjang run terpanjang dari nilai p (per 0,01) yang lulus. */
function longestWindow(passes) {
  let best = { len: 0, from: null }
  let cur = { len: 0, from: null }
  passes.forEach((ok, i) => {
    if (!ok) { cur = { len: 0, from: null }; return }
    cur = { len: cur.len + 1, from: cur.from ?? i }
    if (cur.len > best.len) best = cur
  })
  return best
}

for (const g of GRADES) {
  const pct = Math.round(g * 100)
  const up = Math.atan(g)

  test(`${pct}%: rolls back in neutral without brakes`, () => {
    const car = neutralCar()
    const speeds = run(car, 1, idleN(up))
    assert.ok(speeds.at(-1) < 0, `v harus < 0, dapat ${speeds.at(-1)}`)
  })

  test(`${pct}%: rolls forward when facing downhill in neutral`, () => {
    const car = neutralCar()
    const speeds = run(car, 1, idleN(-up))
    assert.ok(speeds.at(-1) > 0, `v harus > 0, dapat ${speeds.at(-1)}`)
  })

  test(`${pct}%: handbrake holds still`, () => {
    const car = neutralCar()
    const speeds = run(car, 5, idleN(up, { handbrake: true }))
    speeds.forEach((v, i) => assert.equal(v, 0, `frame ${i}: v harus 0, dapat ${v}`))
  })

  test(`${pct}%: half clutch with throttle holds the car`, () => {
    const passes = []
    for (let k = 0; k <= 100; k++) {
      const { minV, engineOn } = holdTrial(up, k / 100)
      passes.push(minV >= HOLD_MIN_V && engineOn)
    }
    const { len, from } = longestWindow(passes)
    const label = from === null ? 'kosong' : `p ${from / 100}..${(from + len - 1) / 100}`
    assert.ok(
      len >= MIN_WINDOW_VALUES,
      `${pct}%: jendela ${len} nilai (${label}), perlu >= ${MIN_WINDOW_VALUES}`,
    )
    console.info(`# jendela kopling ${pct}%: ${len} nilai, ${label}`)
  })

  test(`${pct}%: stall in gear on slope stays finite`, () => {
    const car = firstGearCar()
    const speeds = run(car, 3, () => ({
      throttle: 0, brake: 0, clutch: 0, handbrake: false, slope: up,
    }))
    assert.equal(car.engineOn, false)
    assert.ok(speeds.every(Number.isFinite), 'v harus finite di setiap frame')
    assert.ok(Number.isFinite(car.v), 'v akhir harus finite')
    assert.ok(Number.isFinite(car.rpm), 'rpm akhir harus finite')
  })
}
