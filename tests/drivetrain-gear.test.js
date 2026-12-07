import test from 'node:test'
import assert from 'node:assert/strict'
import { DT_SUB, PARAMS, clutchEngage, Drivetrain } from '../src/drivetrain.js'

const EPS = 1e-9

/** Drivetrain baru di gigi `gear` dengan antrean event kosong. */
function carIn(gear = 'N', v = 0) {
  const dt = new Drivetrain()
  dt.gear = gear
  dt.v = v
  dt.drainEvents()
  return dt
}

// --- konstanta ---------------------------------------------------------

test('DT_SUB adalah 1/240 detik', () => {
  assert.equal(DT_SUB, 1 / 240)
})

test('PARAMS memuat nilai awal dari rencana', () => {
  assert.equal(PARAMS.mass, 1100)
  assert.equal(PARAMS.wheelRadius, 0.3)
  assert.equal(PARAMS.finalDrive, 4.1)
  assert.deepEqual(
    { ...PARAMS.ratios },
    { 1: 3.5, 2: 1.9, 3: 1.3, 4: 1.0, 5: 0.8, 6: 0.68, R: 3.3 },
  )
  assert.equal(PARAMS.idleRpm, 800)
  assert.equal(PARAMS.stallRpm, 450)
  assert.equal(PARAMS.redlineRpm, 6500)
  assert.equal(PARAMS.biteStart, 0.45)
  assert.equal(PARAMS.biteEnd, 0.85)
  assert.equal(PARAMS.clutchMaxTorque, 250)
  assert.equal(PARAMS.brakeDecel, 8.5)
  assert.equal(PARAMS.handbrakeDecel, 6)
  assert.equal(PARAMS.engineInertia, 0.27)
})

test('PARAMS tidak bisa diubah dari luar', () => {
  assert.throws(() => {
    PARAMS.mass = 1
  }, TypeError)
  assert.throws(() => {
    PARAMS.ratios[1] = 9
  }, TypeError)
})

// --- clutchEngage ------------------------------------------------------

test('clutchEngage: pedal injak penuh melepas kopling sepenuhnya', () => {
  assert.equal(clutchEngage(1), 0)
})

test('clutchEngage: pedal dilepas penuh menggigit sepenuhnya', () => {
  assert.equal(clutchEngage(0), 1)
})

test('clutchEngage: batas bawah titik gigit (travel 45%) = 0', () => {
  assert.ok(Math.abs(clutchEngage(0.55) - 0) < EPS)
})

test('clutchEngage: batas atas titik gigit (travel 85%) = 1', () => {
  assert.ok(Math.abs(clutchEngage(0.15) - 1) < EPS)
})

test('clutchEngage: di dalam titik gigit hasilnya antara 0 dan 1', () => {
  const e = clutchEngage(0.35)
  assert.ok(e > 0 && e < 1, `engage ${e}`)
})

test('clutchEngage: naik monoton saat pedal dilepas', () => {
  let prev = -1
  for (let pedal = 1; pedal >= 0; pedal -= 0.05) {
    const e = clutchEngage(pedal)
    assert.ok(e >= prev, `pedal ${pedal}: ${e} < ${prev}`)
    prev = e
  }
})

test('clutchEngage: pedal di luar 0..1 dijepit, bukan meledak', () => {
  assert.equal(clutchEngage(-3), 1)
  assert.equal(clutchEngage(5), 0)
})

test('clutchEngage: bukan angka hingga melempar TypeError', () => {
  assert.throws(() => clutchEngage(NaN), TypeError)
  assert.throws(() => clutchEngage(undefined), TypeError)
  assert.throws(() => clutchEngage(null), TypeError)
  assert.throws(() => clutchEngage('0.5'), TypeError)
})

// --- reset / rpm / events ---------------------------------------------

test('reset: mesin hidup di idle, gigi N, diam, tanpa event', () => {
  const dt = new Drivetrain()
  assert.equal(dt.engineOn, true)
  assert.equal(dt.gear, 'N')
  assert.equal(dt.v, 0)
  assert.equal(dt.locked, false)
  assert.deepEqual(dt.events, [])
  assert.ok(Math.abs(dt.rpm - 800) <= 50, `rpm ${dt.rpm}`)
})

test('rpm = omegaE * 60 / 2pi', () => {
  const dt = new Drivetrain()
  dt.omegaE = 100
  assert.ok(Math.abs(dt.rpm - (100 * 60) / (2 * Math.PI)) < EPS)
})

test('reset: memulihkan state setelah dipakai', () => {
  const dt = carIn(3, 12)
  dt.engineOn = false
  dt.omegaE = 0
  dt.locked = true
  dt.events.push('stall')
  dt.reset()
  assert.equal(dt.engineOn, true)
  assert.equal(dt.gear, 'N')
  assert.equal(dt.v, 0)
  assert.equal(dt.locked, false)
  assert.deepEqual(dt.events, [])
  assert.ok(Math.abs(dt.rpm - 800) <= 50)
})

test('drainEvents: mengembalikan lalu mengosongkan antrean', () => {
  const dt = carIn()
  dt.events.push('stall', 'grind')
  assert.deepEqual(dt.drainEvents(), ['stall', 'grind'])
  assert.deepEqual(dt.events, [])
  assert.deepEqual(dt.drainEvents(), [])
})

test('drainEvents: hasil yang dikembalikan tidak ikut berubah oleh event baru', () => {
  const dt = carIn()
  dt.events.push('grind')
  const drained = dt.drainEvents()
  dt.events.push('stall')
  assert.deepEqual(drained, ['grind'])
})

// --- requestGear -------------------------------------------------------

test('requestGear: gigi 1 tanpa kopling ditolak dan grind', () => {
  const dt = carIn('N')
  assert.equal(dt.requestGear(1, 0), false)
  assert.equal(dt.gear, 'N')
  assert.ok(dt.drainEvents().includes('grind'))
})

test('requestGear: gigi 1 dengan kopling terinjak penuh diterima tanpa event', () => {
  const dt = carIn('N')
  assert.equal(dt.requestGear(1, 1), true)
  assert.equal(dt.gear, 1)
  assert.deepEqual(dt.drainEvents(), [])
})

test('requestGear: kopling setengah (masih menggigit) ditolak', () => {
  const dt = carIn('N')
  assert.equal(dt.requestGear(2, 0.35), false)
  assert.equal(dt.gear, 'N')
  assert.ok(dt.drainEvents().includes('grind'))
})

test('requestGear: tepat di ambang engage 0.1 ditolak, di bawahnya diterima', () => {
  // cari pedal yang menghasilkan engage tepat di bawah dan di atas 0.1
  let lowPedal = 1
  while (clutchEngage(lowPedal) < 0.1) lowPedal -= 0.001
  const justAbove = lowPedal // engage >= 0.1
  const justBelow = lowPedal + 0.001 // engage < 0.1
  assert.ok(clutchEngage(justAbove) >= 0.1)
  assert.ok(clutchEngage(justBelow) < 0.1)

  const a = carIn('N')
  assert.equal(a.requestGear(1, justAbove), false)
  const b = carIn('N')
  assert.equal(b.requestGear(1, justBelow), true)
})

test('requestGear: N selalu boleh, tanpa kopling, dari gigi 3', () => {
  const dt = carIn(3, 8)
  assert.equal(dt.requestGear('N', 0), true)
  assert.equal(dt.gear, 'N')
  assert.deepEqual(dt.drainEvents(), [])
})

test('requestGear: R saat v = 2 ditolak dan grind', () => {
  const dt = carIn('N', 2)
  assert.equal(dt.requestGear('R', 1), false)
  assert.equal(dt.gear, 'N')
  assert.ok(dt.drainEvents().includes('grind'))
})

test('requestGear: R saat v = 0.3 diterima', () => {
  const dt = carIn('N', 0.3)
  assert.equal(dt.requestGear('R', 1), true)
  assert.equal(dt.gear, 'R')
})

test('requestGear: R memakai |v|, jadi mundur pelan juga diterima', () => {
  const dt = carIn('N', -0.3)
  assert.equal(dt.requestGear('R', 1), true)
  assert.equal(dt.gear, 'R')
})

test('requestGear: R tepat di |v| = 0.5 ditolak (batasnya < 0.5)', () => {
  const dt = carIn('N', 0.5)
  assert.equal(dt.requestGear('R', 1), false)
  assert.ok(dt.drainEvents().includes('grind'))
})

test('requestGear: kopling otomatis (null) tidak pernah grind', () => {
  const dt = carIn('N')
  assert.equal(dt.requestGear(2, null), true)
  assert.equal(dt.gear, 2)
  assert.deepEqual(dt.drainEvents(), [])
})

test('requestGear: kopling otomatis tetap menolak R saat melaju, tanpa grind', () => {
  const dt = carIn(2, 10)
  assert.equal(dt.requestGear('R', null), false)
  assert.equal(dt.gear, 2)
  assert.deepEqual(dt.drainEvents(), [])
})

test('requestGear: gigi tidak dikenal melempar error', () => {
  const dt = carIn('N')
  assert.throws(() => dt.requestGear(7, 1), RangeError)
  assert.throws(() => dt.requestGear(0, 1), RangeError)
  assert.throws(() => dt.requestGear('X', 1), RangeError)
  assert.throws(() => dt.requestGear(undefined, 1), RangeError)
  assert.equal(dt.gear, 'N')
})

test('requestGear: pedal bukan angka dan bukan null melempar TypeError', () => {
  const dt = carIn('N')
  assert.throws(() => dt.requestGear(1, undefined), TypeError)
  assert.throws(() => dt.requestGear(1, NaN), TypeError)
  assert.equal(dt.gear, 'N')
})

// --- shiftUp / shiftDown ----------------------------------------------

test('shiftUp: N -> 1 -> 2 dengan kopling terinjak', () => {
  const dt = carIn('N')
  assert.equal(dt.shiftUp(1), true)
  assert.equal(dt.gear, 1)
  assert.equal(dt.shiftUp(1), true)
  assert.equal(dt.gear, 2)
})

test('shiftUp: 5 -> 6 dengan kopling terinjak', () => {
  const dt = carIn(5)
  assert.equal(dt.shiftUp(1), true)
  assert.equal(dt.gear, 6)
})

test('shiftUp: dari 6 tetap 6 dan false', () => {
  const dt = carIn(6)
  assert.equal(dt.shiftUp(1), false)
  assert.equal(dt.gear, 6)
})

test('shiftDown: 6 -> 5 dengan kopling terinjak', () => {
  const dt = carIn(6)
  assert.equal(dt.shiftDown(1), true)
  assert.equal(dt.gear, 5)
})

test('requestGear: gigi 6 masuk dengan kopling terinjak, gigi 7 ditolak', () => {
  const dt = carIn('N')
  assert.equal(dt.requestGear(6, 1), true)
  assert.equal(dt.gear, 6)
  assert.throws(() => dt.requestGear(7, 1), RangeError)
  assert.equal(dt.gear, 6)
})

test('rasio gigi 6 di bawah rasio gigi 5 (overdrive)', () => {
  const k5 = PARAMS.ratios[5], k6 = PARAMS.ratios[6]
  assert.ok(k6 < k5, `rasio 6 (${k6}) harus di bawah rasio 5 (${k5})`)
})

test('shiftUp: dari R ke N selalu boleh, tanpa kopling', () => {
  const dt = carIn('R')
  assert.equal(dt.shiftUp(0), true)
  assert.equal(dt.gear, 'N')
  assert.deepEqual(dt.drainEvents(), [])
})

test('shiftUp: N -> 1 tanpa kopling grind', () => {
  const dt = carIn('N')
  assert.equal(dt.shiftUp(0), false)
  assert.equal(dt.gear, 'N')
  assert.ok(dt.drainEvents().includes('grind'))
})

test('shiftDown: dari N ke R saat v = 0 dengan kopling', () => {
  const dt = carIn('N', 0)
  assert.equal(dt.shiftDown(1), true)
  assert.equal(dt.gear, 'R')
})

test('shiftDown: dari N ke R saat melaju grind', () => {
  const dt = carIn('N', 3)
  assert.equal(dt.shiftDown(1), false)
  assert.equal(dt.gear, 'N')
  assert.ok(dt.drainEvents().includes('grind'))
})

test('shiftDown: dari 1 ke N selalu boleh, tanpa kopling', () => {
  const dt = carIn(1, 4)
  assert.equal(dt.shiftDown(0), true)
  assert.equal(dt.gear, 'N')
  assert.deepEqual(dt.drainEvents(), [])
})

test('shiftDown: 5 -> 4 -> 3 dengan kopling', () => {
  const dt = carIn(5, 20)
  assert.equal(dt.shiftDown(1), true)
  assert.equal(dt.gear, 4)
  assert.equal(dt.shiftDown(1), true)
  assert.equal(dt.gear, 3)
})

test('shiftDown: dari R tetap R dan false, tanpa event', () => {
  const dt = carIn('R')
  assert.equal(dt.shiftDown(1), false)
  assert.equal(dt.gear, 'R')
  assert.deepEqual(dt.drainEvents(), [])
})

test('shiftUp/shiftDown: kopling otomatis (null) tidak pernah grind', () => {
  const dt = carIn('N')
  assert.equal(dt.shiftUp(null), true)
  assert.equal(dt.gear, 1)
  assert.equal(dt.shiftUp(null), true)
  assert.equal(dt.gear, 2)
  assert.equal(dt.shiftDown(null), true)
  assert.equal(dt.gear, 1)
  assert.deepEqual(dt.drainEvents(), [])
})

// --- start -------------------------------------------------------------

function stalledCar(gear) {
  const dt = carIn(gear)
  dt.engineOn = false
  dt.omegaE = 0
  return dt
}

test('start: gigi 1, kopling dilepas, ditolak dengan startRefused', () => {
  const dt = stalledCar(1)
  assert.equal(dt.start(0), false)
  assert.equal(dt.engineOn, false)
  assert.deepEqual(dt.drainEvents(), ['startRefused'])
})

test('start: gigi 1, kopling terinjak penuh, mesin hidup di sekitar idle', () => {
  const dt = stalledCar(1)
  assert.equal(dt.start(1), true)
  assert.equal(dt.engineOn, true)
  assert.ok(Math.abs(dt.rpm - 800) <= 50, `rpm ${dt.rpm}`)
  assert.deepEqual(dt.drainEvents(), ['started'])
})

test('start: gigi 1, kopling setengah terinjak (< 0.9) ditolak', () => {
  const dt = stalledCar(1)
  assert.equal(dt.start(0.8), false)
  assert.equal(dt.engineOn, false)
  assert.deepEqual(dt.drainEvents(), ['startRefused'])
})

test('start: gigi N tanpa kopling diterima', () => {
  const dt = stalledCar('N')
  assert.equal(dt.start(0), true)
  assert.equal(dt.engineOn, true)
  assert.deepEqual(dt.drainEvents(), ['started'])
})

test('start: kopling otomatis (null) selalu diterima', () => {
  const dt = stalledCar(2)
  assert.equal(dt.start(null), true)
  assert.equal(dt.engineOn, true)
  assert.deepEqual(dt.drainEvents(), ['started'])
})

test('start: mesin sudah hidup tidak melakukan apa-apa', () => {
  const dt = carIn('N')
  dt.omegaE = 300
  assert.equal(dt.start(1), false)
  assert.equal(dt.omegaE, 300)
  assert.deepEqual(dt.drainEvents(), [])
})

test('start: pedal bukan angka dan bukan null melempar TypeError', () => {
  const dt = stalledCar('N')
  assert.throws(() => dt.start(undefined), TypeError)
  assert.throws(() => dt.start(NaN), TypeError)
  assert.equal(dt.engineOn, false)
})
