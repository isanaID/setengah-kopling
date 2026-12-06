// Ujung peta (Task 11): di depan petak yang belum siap mobil diperlambat (drag 3,0, kecepatan ke
// arah tepi paling 2 m/s dalam 8 m), dihentikan (0 m/s ke arah tepi dalam 2 m), dan HUD memberi
// pesan menurut status petak. Arah lihat mengikuti arah gerak: mundur melihat ke belakang (h + π).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  edgeGuard, EDGE_TEXT, LOADING_TEXT, EDGE_DRAG, EDGE_CREEP_MS,
} from '../src/map-edge.js'
import { RealWorld } from '../src/real-world.js'
import { PlayerCar } from '../src/car.js'
import { setWorld, ROUNDABOUT_WORLD } from '../src/active-world.js'
import { buildTile, makeIndex, lonLatToTile, tileKey, tileFrame } from '../vendor/peta-inti/index.js'

const C = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(C.x)
const TY = Math.floor(C.y)
const KEY_A = tileKey(16, TX, TY)
const KEY_B = tileKey(16, TX + 1, TY)   // tetangga timur, tidak dimuat
const FRAME = tileFrame(KEY_A)
const lonLatIn = (fx, fz) => FRAME.toLonLat([FRAME.w * fx, FRAME.h * fz])
const MID = lonLatIn(0.5, 0.5)
const INDEX = makeIndex({ name: 'Uji tepi', route: [MID], a: MID, b: MID, lengthM: 0, tiles: [KEY_A], baseHeight: 700 })
const TILE_A = buildTile(KEY_A, { roadsJson: { elements: [] }, sampleAt: () => 700 })

const EAST = Math.PI / 2
const WEST = -Math.PI / 2
const OPEN = { drag: 0, minV: -Infinity, maxV: Infinity, message: null }

function worldA() {
  const world = new RealWorld(INDEX)
  world.addTile(TILE_A)
  return world
}
/** Titik sesi dx meter dari batas timur petak A, di tengah tingginya. */
const fromEastBorder = (world, dx) => {
  const [x, z] = world.toSession(lonLatIn(1, 0.5))
  return { x: x + dx, z }
}
const missing = () => 'missing'

test('open road far from any edge: no drag, no limit, no message', () => {
  const world = worldA()
  const p = fromEastBorder(world, -100)
  assert.deepEqual(edgeGuard(world, missing, { ...p, h: EAST, v: 15 }), OPEN)
})

test('within 8 m of a missing tile ahead: drag 3.0, speed toward it capped at 2 m/s, edge message', () => {
  const world = worldA()
  const p = fromEastBorder(world, -7)
  const g = edgeGuard(world, missing, { ...p, h: EAST, v: 10 })
  assert.equal(g.drag, EDGE_DRAG)
  assert.equal(EDGE_DRAG, 3)
  assert.equal(g.maxV, EDGE_CREEP_MS)
  assert.equal(EDGE_CREEP_MS, 2)
  assert.equal(g.minV, -Infinity, 'mundur menjauh tidak dibatasi')
  assert.equal(g.message, EDGE_TEXT)
  assert.equal(EDGE_TEXT, 'Ujung peta. Sambungkan internet untuk menjelajah lebih jauh.')
})

test('the message says the road is loading while the tile ahead is loading', () => {
  const world = worldA()
  const p = fromEastBorder(world, -7)
  const asked = []
  const statusOf = (key) => { asked.push(key); return 'loading' }
  const g = edgeGuard(world, statusOf, { ...p, h: EAST, v: 5 })
  assert.equal(g.message, LOADING_TEXT)
  assert.equal(LOADING_TEXT, 'Memuat jalan…')
  assert.deepEqual(asked, [KEY_B], 'status petak di depan yang ditanya')
})

test('within 2 m of the edge the speed toward it is 0', () => {
  const world = worldA()
  const p = fromEastBorder(world, -1.5)
  const g = edgeGuard(world, missing, { ...p, h: EAST, v: 0 })
  assert.equal(g.maxV, 0)
  assert.equal(g.minV, -Infinity)
  assert.equal(g.message, EDGE_TEXT, 'berhenti menghadap tepi: pesan tetap tampil')
})

test('reversing toward an edge looks behind (h + π)', () => {
  const world = worldA()
  const p = fromEastBorder(world, -7)
  const g = edgeGuard(world, missing, { ...p, h: WEST, v: -3 })
  assert.equal(g.drag, EDGE_DRAG)
  assert.equal(g.minV, -EDGE_CREEP_MS)
  assert.equal(g.maxV, Infinity)
  assert.equal(g.message, EDGE_TEXT)
  const away = edgeGuard(world, missing, { ...p, h: WEST, v: 3 })
  assert.equal(away.drag, 0, 'maju menjauh dari tepi: tanpa drag')
  assert.equal(away.message, null)
})

test('a car inside a non-ready tile cannot move either way and gets the edge message', () => {
  const world = worldA()
  const p = fromEastBorder(world, 50)
  const g = edgeGuard(world, missing, { ...p, h: EAST, v: 0 })
  assert.equal(g.maxV, 0)
  assert.equal(g.minV, 0)
  assert.equal(g.message, EDGE_TEXT)
})

// --- Dengan mobil sungguhan (drivetrain), seperti simulate() di main.js -------------------

const FULL_THROTTLE = { steer: 0, throttle: 1, brake: 0, clutch: null, handbrake: false, wheelRangeDeg: 900 }
const DT = 1 / 60

/** Satu langkah seperti main.js: penjaga tepi dihitung dari pose sebelum langkah. */
function drive(car, world, inp, seconds, onStep = () => {}) {
  for (let t = 0; t < seconds; t += DT) {
    const g = edgeGuard(world, missing, car)
    car.update(DT, inp, g.drag, g)
    onStep(car)
  }
}

test('full throttle in gear 1 toward an edge: the car never enters the missing tile', () => {
  const world = worldA()
  setWorld(world)
  try {
    const car = new PlayerCar()
    const p = fromEastBorder(world, -120)
    car.reset(p.x, p.z, EAST)
    car.drivetrain.gear = 1
    let maxV = 0
    drive(car, world, FULL_THROTTLE, 30, (c) => {
      maxV = Math.max(maxV, c.v)
      assert.equal(world.hasTile(world.tileKeyAt(c.x, c.z)), true, `mobil masuk petak yang tidak ada (x=${c.x})`)
      assert.ok(Number.isFinite(c.x) && Number.isFinite(c.v))
    })
    assert.ok(maxV > 5, `mobil benar-benar melaju dulu (${maxV} m/s)`)
    const gap = fromEastBorder(world, 0).x - car.x
    assert.ok(gap > 0 && gap < 3, `berhenti dekat tepi: ${gap} m`)
    assert.ok(Math.abs(car.v) < 1e-9, `diam di tepi, v = ${car.v}`)

    car.drivetrain.gear = 'R'
    const before = car.x
    drive(car, world, FULL_THROTTLE, 2)
    assert.ok(car.x < before - 1, 'mundur menjauh dari tepi tetap bisa')
  } finally {
    setWorld(ROUNDABOUT_WORLD)
  }
})

test('a car put inside a missing tile stays where it is', () => {
  const world = worldA()
  setWorld(world)
  try {
    const car = new PlayerCar()
    const p = fromEastBorder(world, 50)
    car.reset(p.x, p.z, EAST)
    car.drivetrain.gear = 1
    drive(car, world, FULL_THROTTLE, 2)
    assert.ok(Math.hypot(car.x - p.x, car.z - p.z) < 1e-12, `mobil bergeser ke (${car.x}, ${car.z})`)
  } finally {
    setWorld(ROUNDABOUT_WORLD)
  }
})

test('PlayerCar.update without limits behaves as before', () => {
  const a = new PlayerCar()
  const b = new PlayerCar()
  for (const c of [a, b]) { c.reset(0, -40, 0); c.drivetrain.gear = 1 }
  for (let k = 0; k < 120; k++) {
    a.update(DT, FULL_THROTTLE, 0)
    b.update(DT, FULL_THROTTLE, 0, { minV: -Infinity, maxV: Infinity })
  }
  assert.ok(a.v > 1)
  assert.equal(a.v, b.v)
  assert.equal(a.z, b.z)
})
