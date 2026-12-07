import test from 'node:test'
import assert from 'node:assert/strict'
import { Drivetrain, stallCreepSpeed } from '../src/drivetrain.js'

// Perilaku Drivetrain.step() di kemiringan 8/12/18% (spec tanjakan §10), ditambah penahan
// mesin mati di gigi (spec tanjakan §9, diperbaiki 2026-12-02).

const FRAME = 1 / 60
const GRADES = [0.08, 0.12, 0.18]
const MIN_WINDOW_VALUES = 4 // 4 nilai p per 0,01 = lebar 0,03 (spec §10.7; terukur 6/5/4 di 8/12/18%)
const HOLD_MIN_V = -0.05
const STALL_SETTLE_S = 3 // sentakan mati mesin sudah reda di 8/12/18%
const STALL_HOLD_S = 27 // sisa jendela 30 s tempat cacat lama diukur (spec tanjakan §9)
const STALL_DRIFT_M = 0.01 // selisih maksimum dari geser rayapan yang diharapkan (m)
const CREEP_MAX_MS = 0.06 // rayapan mesin mati tidak boleh lebih cepat dari ini (m/s)
const SLIPPING_PEDAL = 0.51 // engage ~0,03: kapasitas ~7 Nm, di bawah torsi tahan 8% (~18 Nm)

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

  const stalledInp = (clutch, slope = up) => () => ({
    throttle: 0, brake: 0, clutch, handbrake: false, slope,
  })

  /** Mesin mati di `gear` dengan kopling dilepas, lalu tunggu sentakannya reda. */
  function stalledOnSlope(gear = 1, slope = up) {
    const car = new Drivetrain()
    assert.equal(car.requestGear(gear, 1), true)
    run(car, STALL_SETTLE_S, stalledInp(0, slope))
    assert.equal(car.engineOn, false, 'mesin harus sudah mati')
    return car
  }

  const distance = (speeds) => speeds.reduce((sum, v) => sum + v * FRAME, 0)

  // Kompresi menahan mobil, tapi bocor: di tanjakan curam mobil merayap mundur pelan dan rata.
  const creep = stallCreepSpeed(up)

  test(`${pct}%: stalled in gear with clutch out holds the car or creeps back slowly`, () => {
    const car = stalledOnSlope()
    const drift = distance(run(car, STALL_HOLD_S, stalledInp(0)))
    const want = -creep * STALL_HOLD_S
    assert.ok(
      Math.abs(drift - want) <= STALL_DRIFT_M,
      `geser ${drift.toFixed(4)} m dalam ${STALL_HOLD_S} s, harus ${want.toFixed(4)} m`,
    )
    assert.ok(Math.abs(car.v + creep) < 1e-3, `v akhir harus ${-creep}, dapat ${car.v}`)
    assert.ok(creep <= CREEP_MAX_MS, `rayapan ${creep} m/s terlalu cepat`)
  })

  test(`${pct}%: stalled in gear, the brake or the handbrake stops the creep`, () => {
    for (const extra of [{ brake: 0.2 }, { handbrake: true }]) {
      const car = stalledOnSlope()
      run(car, 2, stalledInp(0))
      const speeds = run(car, 3, () => ({ ...stalledInp(0)(), ...extra }))
      assert.ok(Math.abs(speeds.at(-1)) < 1e-3, `${JSON.stringify(extra)}: v harus 0, dapat ${speeds.at(-1)}`)
      assert.equal(car.engineOn, false)
    }
  })

  test(`${pct}%: stalled in gear rolls back once the clutch is pressed`, () => {
    const car = stalledOnSlope()
    const speeds = run(car, 1, stalledInp(1))
    assert.ok(speeds.at(-1) < 0, `v harus < 0, dapat ${speeds.at(-1)}`)
  })

  test(`${pct}%: stalled in gear rolls back on a slipping clutch`, () => {
    const car = stalledOnSlope()
    const speeds = run(car, 1, stalledInp(SLIPPING_PEDAL))
    assert.ok(car.engage > 0, `kopling harus masih menggigit di pedal ${SLIPPING_PEDAL}`)
    assert.ok(speeds.at(-1) < 0, `v harus < 0, dapat ${speeds.at(-1)}`)
  })

  test(`${pct}%: stalled in reverse facing downhill holds the car or creeps forward slowly`, () => {
    const car = stalledOnSlope('R', -up)
    const drift = distance(run(car, STALL_HOLD_S, stalledInp(0, -up)))
    const want = creep * STALL_HOLD_S
    assert.ok(
      Math.abs(drift - want) <= STALL_DRIFT_M,
      `geser ${drift.toFixed(4)} m dalam ${STALL_HOLD_S} s, harus ${want.toFixed(4)} m`,
    )
  })
}

// Penahan mesin mati hanya untuk mobil yang berhenti sendiri. Mobil yang sudah bergerak
// melawan arah gigi sejak awal sub-step (diubah dari luar) tidak boleh dihentikan mendadak.

const LAUNCH_S = 4
const LAUNCH_RAMP_S = 1.5 // pedal kopling 1 -> 0 dalam waktu ini, gas 0,4: tidak mati mesin

/** Berangkat di jalan datar dengan gigi `gear` sampai kopling terkunci. */
function launched(gear) {
  const car = new Drivetrain()
  assert.equal(car.requestGear(gear, 1), true)
  run(car, LAUNCH_S, (t) => ({
    throttle: 0.4, brake: 0, clutch: Math.max(0, 1 - t / LAUNCH_RAMP_S), handbrake: false, slope: 0,
  }))
  assert.ok(car.engineOn && car.locked, 'harus berjalan dengan kopling terkunci')
  return car
}

const DRIVE_FLAT = () => ({ throttle: 0.4, brake: 0, clutch: 0, handbrake: false, slope: 0 })

test('collision bounce in 1st gear does not stop the car or stall the engine', () => {
  const car = launched(1)
  car.v *= -0.2 // pantulan tabrakan, sama dengan src/main.js
  const speeds = run(car, 1, DRIVE_FLAT)
  assert.equal(car.engineOn, true, 'mesin harus tetap hidup')
  assert.ok(speeds.at(-1) > 0, `mobil harus maju lagi, dapat v ${speeds.at(-1)}`)
})

// Di R mesin juga mati dalam 1 s sesudah pantulan, sama seperti kode lama, jadi yang diperiksa
// hanya frame pertama: penahan tidak boleh menghentikan mobil dan mematikan mesin seketika.
test('collision bounce in reverse does not stop the car at the bounce', () => {
  const car = launched('R')
  car.v *= -0.2 // pantulan tabrakan, sama dengan src/main.js
  const speeds = run(car, FRAME, DRIVE_FLAT)
  assert.equal(car.engineOn, true, 'mesin harus masih hidup di frame pertama')
  assert.ok(speeds.at(-1) > 0.1, `mobil harus masih terpantul maju, dapat v ${speeds.at(-1)}`)
})

test('selecting 1st while reversing does not stop the car in one step', () => {
  const car = launched('R')
  assert.ok(car.v < -1, `harus mundur lebih dari 1 m/s, dapat ${car.v}`)
  assert.equal(car.requestGear(1, SLIPPING_PEDAL), true)
  const speeds = run(car, FRAME, () => ({
    throttle: 0, brake: 0, clutch: SLIPPING_PEDAL, handbrake: false, slope: 0,
  }))
  assert.ok(speeds.at(-1) < -1, `mobil tidak boleh berhenti seketika, dapat v ${speeds.at(-1)}`)
  assert.equal(car.engineOn, true, 'mesin harus tetap hidup')
})

// Rem tangan terkunci di A (plan peta-nyata-2, Task 7): drivetrain menahan mobil tanpa perubahan.
test('handbrake in N on a 12% slope: car stays put for 10 s', () => {
  const car = neutralCar()
  let x = 0
  const n = Math.round(10 / FRAME)
  for (let i = 0; i < n; i++) {
    car.step(FRAME, { ...idleN(Math.atan(0.12), { handbrake: true })(), v: car.v })
    x += car.v * FRAME
    assert.equal(Math.abs(car.v), 0, `frame ${i}: |v| harus 0, dapat ${car.v}`)
  }
  assert.ok(Math.abs(x) < 0.01, `geser harus < 0,01 m, dapat ${x}`)
})

test('handbrake in 1st, clutch out, no throttle, flat: moves less than 0.3 m in 5 s', () => {
  const car = firstGearCar()
  let x = 0
  const n = Math.round(5 / FRAME)
  for (let i = 0; i < n; i++) {
    car.step(FRAME, { throttle: 0, brake: 0, clutch: 0, handbrake: true, slope: 0, v: car.v })
    x += car.v * FRAME
  }
  assert.ok(Math.abs(x) < 0.3, `geser harus < 0,3 m, dapat ${x}`)
})

test('stallCreepSpeed: 0 at 8%, about 1.7 cm/s at 12% and 5 cm/s at 18%, same both ways', () => {
  assert.equal(stallCreepSpeed(Math.atan(0.08)), 0)
  assert.ok(Math.abs(stallCreepSpeed(Math.atan(0.12)) - 0.017) < 0.003)
  assert.ok(Math.abs(stallCreepSpeed(Math.atan(0.18)) - 0.05) < 0.003)
  assert.equal(stallCreepSpeed(-Math.atan(0.18)), stallCreepSpeed(Math.atan(0.18)))
  assert.equal(stallCreepSpeed(0), 0)
})
