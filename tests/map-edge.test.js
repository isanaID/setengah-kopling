// Ujung peta (Task 11, ruling T11-soft, fix round 2 tanpa lantai 2 m/s): di depan petak yang belum
// siap kecepatan ke arah tepi dibatasi √(2·4·max(0, d − 2)) dengan d jarak ke petak itu, jadi mobil
// mengerem paling keras 4 m/s² dan diam dengan mulus di garis 2 m; drag 3,0 dalam 8 m; di dalam 2 m
// kecepatan ke arah tepi 0 (jaring pengaman); HUD memberi pesan menurut status petak. Arah lihat mengikuti arah gerak: mundur melihat ke belakang (h + π).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  edgeGuard, EDGE_TEXT, LOADING_TEXT, EDGE_DRAG, EDGE_DECEL, EDGE_STOP_M,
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
/** Batas kecepatan ruling T11-soft pada jarak d (m) ke petak yang belum siap. */
const capAt = (d) => Math.sqrt(2 * EDGE_DECEL * Math.max(0, d - EDGE_STOP_M))
const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

test('open road far from any edge: no drag, no limit, no message', () => {
  const world = worldA()
  const p = fromEastBorder(world, -100)
  assert.deepEqual(edgeGuard(world, missing, { ...p, h: EAST, v: 15 }), OPEN)
})

test('within 8 m of a missing tile ahead: drag 3.0, speed toward it capped by the stopping distance, edge message', () => {
  const world = worldA()
  const p = fromEastBorder(world, -7)
  const g = edgeGuard(world, missing, { ...p, h: EAST, v: 10 })
  assert.equal(g.drag, EDGE_DRAG)
  assert.equal(EDGE_DRAG, 3)
  assert.equal(EDGE_DECEL, 4)
  assert.equal(EDGE_STOP_M, 2)
  near(g.maxV, Math.sqrt(2 * 4 * 5), 0.05, 'maxV = √(2·4·(7 − 2))')
  assert.ok(g.maxV <= capAt(7) + 1e-9, 'jarak dibulatkan ke bawah (sisi aman)')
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
  near(g.minV, -capAt(7), 0.05, 'minV = −√(2·4·(7 − 2))')
  assert.equal(g.maxV, Infinity)
  assert.equal(g.message, EDGE_TEXT)
  const away = edgeGuard(world, missing, { ...p, h: WEST, v: 3 })
  assert.equal(away.drag, 0, 'maju menjauh dari tepi: tanpa drag')
  assert.equal(away.message, null)
})

test('the cap follows √(2·4·max(0, d − 2)) with no floor: it falls toward 0 at the 2 m line', () => {
  const world = worldA()
  for (const d of [2.05, 2.2, 2.5, 3, 5, 12, 30, 60]) {
    const p = fromEastBorder(world, -d)
    const g = edgeGuard(world, missing, { ...p, h: EAST, v: Math.sqrt(2 * EDGE_DECEL * d) + 1 })
    near(g.maxV, capAt(d), 0.02, `maxV pada ${d} m`)
  }
  const atLine = edgeGuard(world, missing, { ...fromEastBorder(world, -2.05), h: EAST, v: 1 })
  assert.ok(atLine.maxV < 1, `5 cm dari garis 2 m tidak ada lantai 2 m/s: ${atLine.maxV}`)
})

test('the look range grows with speed so braking from 100 km/h starts in time', () => {
  const world = worldA()
  const v = 100 / 3.6
  const brakeFrom = v * v / (2 * EDGE_DECEL) + EDGE_STOP_M   // ~98 m
  const p = fromEastBorder(world, -(brakeFrom + 2))
  const fast = edgeGuard(world, missing, { ...p, h: EAST, v })
  assert.ok(fast.maxV >= v, `tepi sudah terlihat, batasnya belum memotong: ${fast.maxV} ≥ ${v}`)
  assert.ok(Number.isFinite(fast.maxV), `tepi ${brakeFrom + 2} m di depan terlihat pada 100 km/j`)
  assert.equal(fast.drag, 0, 'drag hanya dalam 8 m')
  assert.equal(fast.message, EDGE_TEXT, 'pengemudi diberi tahu sejak mulai mengerem')
  const slow = edgeGuard(world, missing, { ...p, h: EAST, v: 5 })
  assert.deepEqual(slow, OPEN, 'pelan: tepi sejauh itu belum dilihat')
})

test('with dt the cap is the step form √((a·dt/2)² + 2a·x) − a·dt/2: within a·dt/2 of the formula', () => {
  const world = worldA()
  const half = EDGE_DECEL * DT / 2
  for (const d of [2.05, 3, 12]) {
    const p = fromEastBorder(world, -d)
    const g = edgeGuard(world, missing, { ...p, h: EAST, v: capAt(d) + 1 }, DT)
    const x = d - EDGE_STOP_M
    near(g.maxV, Math.sqrt(half * half + 2 * EDGE_DECEL * x) - half, 0.01, `maxV pada ${d} m`)
    assert.ok(g.maxV <= capAt(d) && g.maxV >= capAt(d) - half - 0.01)
  }
  assert.throws(() => edgeGuard(world, missing, { ...fromEastBorder(world, -3), h: EAST, v: 1 }, -1), /dt/)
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
    const v0 = car.v
    const g = edgeGuard(world, missing, car, DT)
    car.update(DT, inp, g.drag, g)
    onStep(car, v0 - car.v, g)
  }
}

/** Perlambatan paling besar yang boleh dalam satu langkah (m/s): 4 m/s² · dt · 1,5. */
const MAX_DROP = EDGE_DECEL * DT * 1.5 + 1e-6

/**
 * Gas penuh menuju tepi timur: mobil tidak pernah masuk petak yang hilang, dan perlambatan tiap
 * langkah, termasuk langkah terakhir sampai diam, ≤ MAX_DROP. Mobil diam dekat garis 2 m.
 * @returns {{maxV: number, maxDrop: number}}
 */
function driveToEdge(world, car, seconds) {
  let maxV = 0
  let maxDrop = 0
  drive(car, world, FULL_THROTTLE, seconds, (c, drop) => {
    maxV = Math.max(maxV, c.v)
    assert.equal(world.hasTile(world.tileKeyAt(c.x, c.z)), true, `mobil masuk petak yang tidak ada (x=${c.x})`)
    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.v))
    maxDrop = Math.max(maxDrop, drop)
  })
  assert.ok(maxDrop <= MAX_DROP, `perlambatan satu langkah ${maxDrop} m/s > ${MAX_DROP} m/s`)
  const gap = fromEastBorder(world, 0).x - car.x
  assert.ok(gap > EDGE_STOP_M - 0.05 && gap < EDGE_STOP_M + 0.1, `diam di garis 2 m: ${gap} m`)
  assert.ok(Math.abs(car.v) < 1e-9, `diam di tepi, v = ${car.v}`)
  return { maxV, maxDrop }
}

test('full throttle in gear 1 toward an edge: the car never enters the missing tile', () => {
  const world = worldA()
  setWorld(world)
  try {
    const car = new PlayerCar()
    const p = fromEastBorder(world, -120)
    car.reset(p.x, p.z, EAST)
    car.drivetrain.gear = 1
    const { maxV } = driveToEdge(world, car, 30)
    assert.ok(maxV > 5, `mobil benar-benar melaju dulu (${maxV} m/s)`)

    car.drivetrain.gear = 'R'
    const before = car.x
    drive(car, world, FULL_THROTTLE, 2)
    assert.ok(car.x < before - 1, 'mundur menjauh dari tepi tetap bisa')
  } finally {
    setWorld(ROUNDABOUT_WORLD)
  }
})

test('the last step is soft from any start distance (the stop lands at a different phase each time)', () => {
  const world = worldA()
  setWorld(world)
  try {
    for (let k = 0; k < 12; k++) {
      const car = new PlayerCar()
      const p = fromEastBorder(world, -(60 + k * 0.137))
      car.reset(p.x, p.z, EAST)
      car.drivetrain.gear = 2
      car.v = 8
      driveToEdge(world, car, 30)
    }
  } finally {
    setWorld(ROUNDABOUT_WORLD)
  }
})

test('3rd gear from 50 km/h at full throttle: gradual braking, never enters the missing tile', () => {
  const world = worldA()
  setWorld(world)
  try {
    const car = new PlayerCar()
    const p = fromEastBorder(world, -150)
    car.reset(p.x, p.z, EAST)
    car.drivetrain.gear = 3
    car.v = 50 / 3.6
    const { maxV } = driveToEdge(world, car, 40)
    assert.ok(maxV >= 50 / 3.6, `mobil mendekat dengan ≥ 50 km/j (${maxV * 3.6} km/j)`)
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
