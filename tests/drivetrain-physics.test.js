import test from 'node:test'
import assert from 'node:assert/strict'
import { DT_SUB, PARAMS, Drivetrain } from '../src/drivetrain.js'
import { torqueAt } from '../src/engine-curve.js'

const FRAME = 1 / 60
const RPM_PER_RAD_S = 60 / (2 * Math.PI)

/** Perbandingan gigi bertanda (mesin per roda), R negatif. */
function signedRatio(gear) {
  const k = PARAMS.ratios[gear] * PARAMS.finalDrive
  return gear === 'R' ? -k : k
}

/** rpm mesin kalau kopling terkunci di gigi `gear` pada kecepatan `v`. */
function syncRpm(gear, v) {
  return (v / PARAMS.wheelRadius) * signedRatio(gear) * RPM_PER_RAD_S
}

/** Kecepatan mobil (m/s) saat mesin di `rpm` dengan kopling terkunci di gigi `gear`. */
function syncSpeed(gear, rpm) {
  return ((rpm / RPM_PER_RAD_S) * PARAMS.wheelRadius) / signedRatio(gear)
}

/** Drivetrain baru: mesin hidup di idle, gigi `gear`, kecepatan `v`, kopling bebas. */
function carIn(gear = 'N', v = 0) {
  const car = new Drivetrain()
  car.gear = gear
  car.v = v
  car.drainEvents()
  return car
}

/** Drivetrain dengan kopling terkunci di gigi `gear` pada kecepatan `v`. */
function lockedIn(gear, v) {
  const car = carIn(gear, v)
  car.omegaE = (v / PARAMS.wheelRadius) * signedRatio(gear)
  car.locked = true
  return car
}

/** Input lengkap dengan nilai default (semua pedal lepas, gas 0). */
function input(over = {}) {
  return { throttle: 0, brake: 0, clutch: 0, handbrake: false, ...over }
}

/** Pedal kopling turun linear dari `from` ke `to` dalam `seconds`, lalu ditahan. */
function pedalRamp(from, to, seconds) {
  return (t) => (t >= seconds ? to : from + ((to - from) * t) / seconds)
}

/**
 * Jalankan `seconds` detik dengan frame 1/60 s.
 * @param {Drivetrain} car
 * @param {number} seconds
 * @param {(t: number) => object} inpFn input pada waktu t (tanpa v; v diambil dari car)
 * @returns {{ t: number, v: number, rpm: number, engineOn: boolean, locked: boolean }[]}
 */
function sim(car, seconds, inpFn) {
  const frames = []
  const n = Math.round(seconds / FRAME)
  for (let i = 0; i < n; i++) {
    const t = i * FRAME
    car.step(FRAME, { ...inpFn(t), v: car.v })
    frames.push({ t: t + FRAME, v: car.v, rpm: car.rpm, engineOn: car.engineOn, locked: car.locked })
  }
  return frames
}

function assertFiniteState(car) {
  for (const key of ['v', 'omegaE', 'rpm', 'engage']) {
    assert.ok(Number.isFinite(car[key]), `${key} harus finite, dapat ${car[key]}`)
  }
}

/** Banyaknya pergantian tanda selisih antar frame, abaikan |selisih| <= minDelta. */
function signChanges(values, minDelta) {
  let changes = 0
  let lastSign = 0
  for (let i = 1; i < values.length; i++) {
    const d = values[i] - values[i - 1]
    if (Math.abs(d) <= minDelta) continue
    const s = Math.sign(d)
    if (lastSign !== 0 && s !== lastSign) changes++
    lastSign = s
  }
  return changes
}

// --- tujuan produk (spec §9.1) -----------------------------------------

test('stall dari diam: kopling dilepas cepat di gigi 1 tanpa gas mematikan mesin', () => {
  const car = carIn(1, 0)
  const clutch = pedalRamp(1, 0, 0.3)
  sim(car, 2, (t) => input({ clutch: clutch(t) }))
  assert.equal(car.engineOn, false)
  assert.ok(car.events.includes('stall'), `event: ${car.events}`)
})

test('merayap: kopling dilepas pelan ke 0.3 dalam 2 s tanpa gas, mesin hidup dan mobil maju', () => {
  const car = carIn(1, 0)
  const clutch = pedalRamp(1, 0.3, 2)
  sim(car, 5, (t) => input({ clutch: clutch(t) }))
  assert.equal(car.engineOn, true)
  assert.ok(!car.events.includes('stall'), `event: ${car.events}`)
  assert.ok(car.v > 0.5, `v = ${car.v}`)
})

for (const kmh of [9, 10, 11]) {
  test(`gigi 3 di ${kmh} km/j: lepas kopling mematikan mesin, atau ngempos tanpa melaju`, () => {
    const v0 = kmh / 3.6
    const car = carIn(3, v0)
    const clutch = pedalRamp(1, 0, 0.5)
    sim(car, 0.5, (t) => input({ clutch: clutch(t) }))
    const frames = sim(car, 3, () => input({ clutch: 0 }))
    const stalled = car.events.includes('stall') || frames.some((f) => !f.engineOn)
    if (stalled) return
    for (const f of frames) {
      assert.ok(f.rpm < 700, `rpm ${f.rpm} di t=${f.t}`)
      assert.ok(f.v <= v0 + 0.3, `v naik ke ${f.v} dari ${v0} di t=${f.t}`)
    }
  })
}

test('start normal dengan gas: gigi 1, gas 0.3, kopling dilepas dalam 1.5 s, mobil jalan', () => {
  const car = carIn(1, 0)
  const clutch = pedalRamp(1, 0, 1.5)
  sim(car, 5, (t) => input({ throttle: 0.3, clutch: clutch(t) }))
  assert.equal(car.engineOn, true)
  assert.ok(!car.events.includes('stall'), `event: ${car.events}`)
  assert.ok(car.v > 2, `v = ${car.v}`)
})

test('gas menambah kecepatan: gigi 1 terkunci di idle, gas 0.3, 5 s', () => {
  const car = lockedIn(1, syncSpeed(1, PARAMS.idleRpm))
  sim(car, 5, () => input({ throttle: 0.3 }))
  assert.equal(car.engineOn, true)
  assert.ok(car.v > 3, `v = ${car.v}`)
})

// --- kapasitas kopling (spec §7.3) -------------------------------------

/** Perubahan kecepatan gigi 2 terkunci di 10 m/s, gas penuh, 2 s, pada pedal tertentu. */
function gear2FullThrottle(clutch) {
  const car = lockedIn(2, 10)
  sim(car, 2, () => input({ throttle: 1, clutch }))
  return { car, dv: car.v - 10 }
}

test('kapasitas kopling membatasi torsi: pedal 0.7275 slip, percepatan jauh di bawah pedal 0', () => {
  const full = gear2FullThrottle(0)
  const partial = gear2FullThrottle(0.7275)
  assert.ok(full.dv > 1, `pedal 0: dv = ${full.dv}`)
  assert.ok(partial.dv < 0.25 * full.dv, `pedal 0.7275: dv ${partial.dv}, pedal 0: dv ${full.dv}`)
  assert.equal(partial.car.locked, false)
  assert.ok(partial.car.rpm > syncRpm(2, partial.car.v) + 100, 'mesin harus berputar di atas rpm sinkron')
})

test('merayap lalu kopling diinjak ke 0.9: mobil melambat', () => {
  const car = lockedIn(1, syncSpeed(1, PARAMS.idleRpm))
  sim(car, 5, () => input({ clutch: 0.9 }))
  assert.ok(car.v < 1.0, `v = ${car.v}`)
})

test('merayap lalu kopling hampir diinjak (0.7275, kapasitas <= 1.8 Nm): kunci lepas, mobil melambat', () => {
  const v0 = syncSpeed(1, PARAMS.idleRpm)
  const car = lockedIn(1, v0)
  sim(car, 5, () => input({ clutch: 0.7275 }))
  assert.equal(car.locked, false)
  assert.ok(car.v < v0 - 0.3, `v ${car.v} dari ${v0}`)
})

// --- anti-tujuan (spec §4) ---------------------------------------------

test('netral tidak merayap: N, gas 0, 10 s', () => {
  const car = carIn('N', 0)
  sim(car, 10, () => input())
  assert.ok(Math.abs(car.v) < 0.01, `v = ${car.v}`)
})

test('rem menahan di N: mesin hidup, gas 0.5, rem penuh, mobil tidak bergeser', () => {
  const car = carIn('N', 0)
  const frames = sim(car, 5, () => input({ brake: 1, throttle: 0.5 }))
  for (const f of frames) assert.equal(f.v, 0)
  assert.equal(car.v, 0)
})

test('rem menahan di gigi 1: terkunci di v=3, kopling diinjak, rem penuh, tanpa merayap balik', () => {
  const car = lockedIn(1, 3)
  const frames = sim(car, 5, () => input({ brake: 1, clutch: 1 }))
  for (const f of frames) assert.ok(f.v >= 0, `v negatif ${f.v} di t=${f.t}`)
  for (const f of frames.filter((x) => x.t > 4)) assert.equal(f.v, 0)
  assert.equal(car.v, 0)
})

test('terkunci stabil: gigi 4 di 20 m/s, gas 0.5, 10 s, rpm tidak berayun', () => {
  const car = lockedIn(4, 20)
  const frames = sim(car, 10, () => input({ throttle: 0.5 }))
  assert.equal(car.locked, true)
  const changes = signChanges(frames.map((f) => f.rpm), 0.01)
  assert.ok(changes <= 3, `selisih rpm berganti tanda ${changes} kali`)
})

test('redline: N, gas penuh, 5 s, rpm tidak lewat 6600', () => {
  const car = carIn('N', 0)
  const frames = sim(car, 5, () => input({ throttle: 1 }))
  for (const f of frames) assert.ok(f.rpm <= 6600, `rpm ${f.rpm} di t=${f.t}`)
  const peak = Math.max(...frames.map((f) => f.rpm))
  assert.ok(peak > PARAMS.redlineRpm - 500, `mesin harus mencapai dekat redline, puncak ${peak}`)
})

test('RPM nyata: gigi 2 terkunci di 10 m/s mengikuti rasio gigi', () => {
  const car = lockedIn(2, 10)
  sim(car, 0.1, () => input())
  const expected = (10 / 0.3) * 1.9 * 4.1 * RPM_PER_RAD_S
  assert.equal(car.locked, true)
  assert.ok(Math.abs(car.rpm - expected) <= expected * 0.03, `rpm ${car.rpm}, harap ${expected}`)
})

// --- ketahanan numerik -------------------------------------------------

test('dt besar: step(0.05) x20 di gigi 2, v=10, kopling lepas, semua finite', () => {
  const car = carIn(2, 10)
  for (let i = 0; i < 20; i++) {
    const v = car.step(0.05, input({ v: car.v }))
    assert.ok(Number.isFinite(v), `v kembali ${v}`)
    assertFiniteState(car)
  }
})

test('v diubah dari luar: gigi 3 terkunci di 15 m/s lalu v=-3, rpm tetap 0..6600', () => {
  const car = lockedIn(3, 15)
  const v = car.step(FRAME, input({ v: -3 }))
  assert.ok(Number.isFinite(v))
  assertFiniteState(car)
  assert.ok(car.rpm >= 0 && car.rpm <= 6600, `rpm ${car.rpm}`)
  const frames = sim(car, 2, () => input())
  for (const f of frames) {
    assert.ok(Number.isFinite(f.v) && Number.isFinite(f.rpm))
    assert.ok(f.rpm >= 0 && f.rpm <= 6600, `rpm ${f.rpm} di t=${f.t}`)
  }
})

test('mundur lalu lepas kopling di gigi 1: finite, mesin mati atau mobil berhenti dalam 3 s', () => {
  const car = carIn(1, -1)
  const clutch = pedalRamp(1, 0, 0.3)
  const frames = sim(car, 3, (t) => input({ clutch: clutch(t) }))
  for (const f of frames) assert.ok(Number.isFinite(f.v) && Number.isFinite(f.rpm))
  assertFiniteState(car)
  assert.ok(
    frames.some((f) => !f.engineOn || Math.abs(f.v) < 0.2),
    `v akhir ${car.v}, mesin ${car.engineOn}`,
  )
})

// --- antarmuka step ----------------------------------------------------

test('step mengembalikan v baru dan menyimpannya di car.v', () => {
  const car = carIn('N', 5)
  const v = car.step(FRAME, input({ v: 5 }))
  assert.equal(v, car.v)
  assert.ok(v < 5, `mobil meluncur di N harus melambat, v = ${v}`)
})

test('sisa dt dibawa ke panggilan berikut (akumulator sub-step)', () => {
  const car = carIn('N', 5)
  assert.equal(car.step(DT_SUB / 2, input({ v: 5 })), 5)
  assert.ok(car.step(DT_SUB / 2, input({ v: 5 })) < 5)
})

test('engage: pedal 1 = 0, pedal 0 = 1, clutch null diperlakukan sebagai pedal 0', () => {
  const car = carIn('N', 0)
  car.step(FRAME, input({ clutch: 1, v: 0 }))
  assert.equal(car.engage, 0)
  car.step(FRAME, input({ clutch: 0, v: 0 }))
  assert.equal(car.engage, 1)
  car.step(FRAME, input({ clutch: null, v: 0 }))
  assert.equal(car.engage, 1)
})

test('mesin mati di N: friksi menurunkan rpm ke 0, tidak negatif', () => {
  const car = carIn('N', 0)
  car.engineOn = false
  const frames = sim(car, 3, () => input({ throttle: 1 }))
  for (const f of frames) assert.ok(f.rpm >= 0, `rpm ${f.rpm}`)
  assert.ok(car.rpm < 1, `rpm ${car.rpm}`)
})

test('event stall hanya sekali per kejadian', () => {
  const car = carIn(1, 0)
  sim(car, 3, () => input({ clutch: 0 }))
  assert.equal(car.events.filter((e) => e === 'stall').length, 1)
})

test('step menolak dt atau v yang tidak valid', () => {
  const car = carIn('N', 0)
  assert.throws(() => car.step(Number.NaN, input({ v: 0 })), TypeError)
  assert.throws(() => car.step(-1, input({ v: 0 })), RangeError)
  assert.throws(() => car.step(FRAME, input({ v: Number.NaN })), TypeError)
  assert.throws(() => car.step(FRAME, input({ v: 0, throttle: 'x' })), TypeError)
})

test('kurva torsi: 85-100 Nm di 800-1000 rpm, <= 100 di 600-1000, curam di bawah, puncak ~130', () => {
  for (const rpm of [800, 900, 1000]) {
    assert.ok(torqueAt(rpm) >= 85 && torqueAt(rpm) <= 100, `torsi ${rpm} rpm = ${torqueAt(rpm)}`)
  }
  for (const rpm of [600, 700, 800, 900, 1000]) assert.ok(torqueAt(rpm) <= 100, `torsi ${rpm} rpm`)
  assert.ok(torqueAt(450) < torqueAt(800) / 3, `torsi 450 rpm = ${torqueAt(450)}`)
  assert.ok(Math.abs(torqueAt(4000) - 130) <= 5, `torsi 4000 rpm = ${torqueAt(4000)}`)
  for (const rpm of [1500, 3000, 5000, 6000]) assert.ok(torqueAt(rpm) <= torqueAt(4000))
  assert.equal(torqueAt(6600), 0)
  assert.equal(torqueAt(0), 0)
  assert.equal(torqueAt(-100), 0)
})
