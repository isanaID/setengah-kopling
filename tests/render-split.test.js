// Fisika mobil, jalan, dan lalu lintas dimuat di Node tanpa three.js (kontrak M7). Berkas ini
// mengimpor src/car.js, src/world.js, src/traffic.js, src/active-world.js, src/real-world.js,
// dan inti peta di vendor/peta-inti/ langsung; kalau salah satunya mengimpor
// 'three' lagi, seluruh berkas gagal dimuat karena repo tidak punya node_modules.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAR, PlayerCar } from '../src/car.js'
import { GEO, ARMS, armLanePoint, roadQuery } from '../src/world.js'
import { Traffic } from '../src/traffic.js'
import { HILL, HILL_START, heightAt, pitchAt } from '../src/hills.js'
import { getWorld } from '../src/active-world.js'
import { RealWorld } from '../src/real-world.js'
import * as petaInti from '../vendor/peta-inti/index.js'

const EPS = 1e-12
const DT = 1 / 60
/** z di tengah tanjakan konstan (s = lengkung bawah + setengah tanjakan dari awal lajur). */
const Z_RAMP_MID = HILL.startZ - (HILL.curveLen + HILL.rampLen / 2)

/** Input lengkap untuk PlayerCar.update(): Drivetrain.step memvalidasi throttle, brake, clutch. */
const inputWith = (over = {}) => ({
  steer: 0, wheelRangeDeg: 900, throttle: 0, brake: 0, clutch: 1, handbrake: false, ...over,
})

/** Rata-rata tinggi di as depan dan belakang, as = (x, z) ± (wheelbase/2)·(sin h, cos h). */
const meanAxleHeight = (x, z, h) => {
  const half = CAR.wheelbase / 2
  const fx = Math.sin(h) * half
  const fz = Math.cos(h) * half
  return (heightAt(x + fx, z + fz) + heightAt(x - fx, z - fz)) / 2
}

/** PRNG deterministik (LCG Numerical Recipes) supaya test lalu lintas tidak bergantung keberuntungan. */
const seededRandom = (seed) => {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v)

// --- PlayerCar ----------------------------------------------------------------

test('PlayerCar dibuat tanpa argumen dan tanpa mesh', () => {
  const car = new PlayerCar()
  assert.equal(car.x, 0)
  assert.equal(car.z, 0)
  assert.equal(car.h, 0)
  assert.equal(car.v, 0)
  assert.equal(car.y, 0)
  assert.equal(car.pitch, 0)
  assert.equal(car.gear, 'N')
  assert.equal(car.mesh, undefined)
  assert.equal(car.cockpit, undefined)
})

test('reset di lereng 12% mengisi y dari rata-rata as dan pitch dari pitchAt', () => {
  const car = new PlayerCar()
  const { x, h } = HILL_START
  car.reset(x, Z_RAMP_MID, h)
  assert.equal(car.y, meanAxleHeight(x, Z_RAMP_MID, h))
  assert.equal(car.pitch, pitchAt(x, Z_RAMP_MID, h, CAR.wheelbase))
  assert.ok(car.y > 1, `mobil terangkat di tengah tanjakan, y = ${car.y}`)
  assert.ok(car.pitch > 0.1, `hidung naik menghadap utara di tanjakan 12%, pitch = ${car.pitch}`)
})

test('reset di HILL_START (apron datar) memberi y dan pitch 0', () => {
  const car = new PlayerCar()
  car.reset(HILL_START.x, HILL_START.z, HILL_START.h)
  assert.equal(car.y, 0)
  assert.equal(car.pitch, 0)
})

test('sync() menghitung ulang y dan pitch sesudah posisi diubah langsung', () => {
  const car = new PlayerCar()
  car.reset(HILL_START.x, HILL_START.z, HILL_START.h)
  car.z = Z_RAMP_MID
  car.sync()
  assert.equal(car.y, meanAxleHeight(HILL_START.x, Z_RAMP_MID, HILL_START.h))
  assert.equal(car.pitch, pitchAt(HILL_START.x, Z_RAMP_MID, HILL_START.h, CAR.wheelbase))
})

test('update() dengan setir ke kanan mengisi wheelDeg dan roadWheel sesuai steerRatio', () => {
  const car = new PlayerCar()
  car.reset(0, -100, 0)
  const input = inputWith({ steer: 0.5 })
  car.update(DT, input)
  const wheelDeg = input.steer * input.wheelRangeDeg / 2
  assert.equal(car.wheelDeg, wheelDeg)
  assert.equal(car.wheelDeg, 225)
  const expectedRoadWheel = (wheelDeg / CAR.steerRatio) * (Math.PI / 180)
  assert.ok(Math.abs(car.roadWheel - expectedRoadWheel) < EPS, `roadWheel = ${car.roadWheel}`)
  assert.ok(car.roadWheel > 0, 'setir kanan memberi sudut roda positif')
})

test('wheelDeg 0 sejak konstruktor, dan reset() tidak mengubahnya', () => {
  const car = new PlayerCar()
  assert.equal(car.wheelDeg, 0)
  car.update(DT, inputWith({ steer: -0.25 }))
  assert.equal(car.wheelDeg, -112.5)
  car.reset(10, -100, 1)
  assert.equal(car.wheelDeg, -112.5)
})

test('mobil yang melaju di gigi N dengan kopling diinjak bergerak searah forward', () => {
  const car = new PlayerCar()
  car.reset(0, -100, 0.3)
  car.v = 5
  const x0 = car.x
  const z0 = car.z
  for (let k = 0; k < 30; k++) car.update(DT, inputWith())
  const dx = car.x - x0
  const dz = car.z - z0
  const { x: fx, z: fz } = car.forward
  const along = dx * fx + dz * fz
  const across = Math.abs(dx * fz - dz * fx)
  assert.equal(car.gear, 'N')
  assert.ok(car.v > 0, `masih melaju, v = ${car.v}`)
  assert.ok(along > 2, `maju sepanjang heading, along = ${along}`)
  assert.ok(across < 1e-9, `tidak bergeser ke samping, across = ${across}`)
  assert.ok(isFiniteNumber(car.x) && isFiniteNumber(car.z), 'posisi tetap angka hingga')
})

// --- roadQuery ------------------------------------------------------------------

test('roadQuery: pulau di pusat, cincin di antara pulau dan tepi luar', () => {
  assert.equal(roadQuery(0, 0).zone, 'island')
  const rRing = (GEO.islandR + GEO.ringOuterR) / 2
  for (const a of [0, 1, 2.5, 4]) {
    assert.equal(roadQuery(Math.cos(a) * rRing, Math.sin(a) * rRing).zone, 'ring', `a = ${a}`)
  }
})

test('roadQuery: titik tengah lajur keluar dan masuk tiap lengan ada di zona arm', () => {
  const sMid = (GEO.armStart + GEO.armLen) / 2
  for (const arm of ARMS) {
    for (const inbound of [false, true]) {
      const p = armLanePoint(arm, sMid, inbound)
      const q = roadQuery(p.x, p.z)
      assert.equal(q.zone, 'arm', `${arm.name} inbound=${inbound}`)
      assert.equal(q.arm.id, arm.id)
    }
  }
})

test('roadQuery: area tanjakan menjawab dengan zona hill*', () => {
  assert.equal(roadQuery(HILL_START.x, HILL_START.z).zone, 'hill')
  for (const lane of HILL.lanes) {
    assert.match(roadQuery(lane.x, Z_RAMP_MID).zone, /^hill/, `lajur ${lane.grade}`)
  }
})

// --- Traffic --------------------------------------------------------------------

const FAR_PLAYER = Object.freeze({ x: 500, z: 500, speed: 0 })

test('Traffic dibuat tanpa scene; setDensity(8) membuat 8 mobil dengan posisi dan lampu mati', (t) => {
  t.mock.method(Math, 'random', seededRandom(7))
  const traffic = new Traffic()
  traffic.setDensity(8)
  assert.equal(traffic.cars.length, 8)
  for (const c of traffic.cars) {
    assert.ok(isFiniteNumber(c.x) && isFiniteNumber(c.z) && isFiniteNumber(c.h), 'x, z, h hingga')
    assert.deepEqual(c.lamps, { braking: false, left: false, right: false })
    assert.equal(c.mesh, undefined)
  }
})

test('setDensity() kedua mengganti seluruh mobil', (t) => {
  t.mock.method(Math, 'random', seededRandom(11))
  const traffic = new Traffic()
  traffic.setDensity(8)
  const before = new Set(traffic.cars)
  traffic.setDensity(3, 0)
  assert.equal(traffic.cars.length, 3)
  assert.ok(traffic.cars.every((c) => !before.has(c)), 'tidak ada mobil lama yang tersisa')
})

test('update() memajukan s, mengisi lampu, dan mengganti mobil yang sampai ujung jalur', (t) => {
  t.mock.method(Math, 'random', seededRandom(42))
  const traffic = new Traffic()
  traffic.setDensity(8)
  const initial = new Set(traffic.cars)
  const s0 = new Map(traffic.cars.map((c) => [c, c.s]))

  traffic.update(1 / 30, FAR_PLAYER)
  assert.ok(traffic.cars.some((c) => s0.has(c) && c.s > s0.get(c)), 's maju sesudah satu update')

  const seen = new Set(traffic.cars)
  let removed = 0
  let maxCount = traffic.cars.length
  let anyBraking = false
  let anySignal = false
  for (let k = 0; k < 3600; k++) {
    const prev = new Set(traffic.cars)
    traffic.update(1 / 30, FAR_PLAYER)
    const now = new Set(traffic.cars)
    for (const c of prev) if (!now.has(c)) removed++
    maxCount = Math.max(maxCount, traffic.cars.length)
    for (const c of traffic.cars) {
      seen.add(c)
      assert.ok(isFiniteNumber(c.x) && isFiniteNumber(c.z) && isFiniteNumber(c.h), 'x, z, h hingga')
      assert.equal(typeof c.lamps.braking, 'boolean')
      assert.equal(typeof c.lamps.left, 'boolean')
      assert.equal(typeof c.lamps.right, 'boolean')
      if (c.exitNo === 1) assert.equal(c.lamps.right, false, 'exit pertama tidak pernah sein kanan')
      if ((traffic.time * 2.5) % 1 >= 0.5) assert.ok(!c.lamps.left && !c.lamps.right, 'fase kedip mati')
      anyBraking ||= c.lamps.braking
      anySignal ||= c.lamps.left || c.lamps.right
    }
  }
  assert.ok(maxCount <= traffic.density, `jumlah mobil tidak pernah melebihi density, max = ${maxCount}`)
  assert.ok(removed > 0, 'ada mobil yang sampai ujung jalur dan hilang')
  assert.ok([...seen].some((c) => !initial.has(c)), 'mobil yang hilang diganti spawn baru')
  assert.ok(anyBraking, 'lampu rem pernah menyala')
  assert.ok(anySignal, 'sein pernah menyala')
})

// --- Dunia aktif dan inti peta ------------------------------------------------

test('active-world.js, real-world.js, dan vendor/peta-inti dimuat di Node tanpa three.js', () => {
  assert.equal(getWorld().id, 'roundabout')
  assert.equal(typeof RealWorld, 'function')
  assert.equal(typeof petaInti.parseKey, 'function')
  assert.equal(typeof petaInti.createSources, 'function')
})
