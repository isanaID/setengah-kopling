// MapTraffic (peta nyata 3, Task 3): mobil AI di jalan OSM. Fixture disalin dari tests/drive-graph.test.js
// (lokal di sana, tidak diekspor): jalan A (way 1001) timur-barat dari petak A melintas ke petak B; jalan B
// (way 1002) utara-selatan memotong A di fx 0.7 petak A. Ujung barat A (fx 0.1) dan kedua ujung B ada di
// dalam petak A: ujung buntu. Ujung timur A di petak A adalah ujung potong margin.
// Tanah palsu miring, supaya y, pitch, dan roll terbukti datang dari ground.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MapTraffic, CRUISE_MS, FOLLOW } from '../src/map-traffic.js'
import { DriveGraph } from '../src/drive-graph.js'
import { RealWorld } from '../src/real-world.js'
import { CAR } from '../src/car.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'

// --- Fixture (salinan tests/drive-graph.test.js) ---------------------------------------

const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(BANDUNG.x)
const TY = Math.floor(BANDUNG.y)
const KEY_A = tileKey(16, TX, TY)
const KEY_B = tileKey(16, TX + 1, TY)

const lonLatIn = (key, fx, fz) => {
  const f = tileFrame(key)
  return f.toLonLat([f.w * fx, f.h * fz])
}

const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)

const CROSS = lonLatIn(KEY_A, 0.7, 0.5)
const ROAD_A = [lonLatIn(KEY_A, 0.1, 0.5), lonLatIn(KEY_A, 0.5, 0.5), CROSS, lonLatIn(KEY_B, 0.9, 0.5)]
const ROAD_B = [lonLatIn(KEY_A, 0.7, 0.2), CROSS, lonLatIn(KEY_A, 0.7, 0.8)]
const ID_A = 1001
const ID_B = 1002

const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: pts.map(([lon, lat]) => ({ lon, lat })) })
const wayA = (tags = {}) => way(ID_A, { highway: 'residential', name: 'Jalan A', ...tags }, ROAD_A)
const wayB = (tags = {}) => way(ID_B, { highway: 'residential', name: 'Jalan B', ...tags }, ROAD_B)
const tileOf = (key, elements) => buildTile(key, { roadsJson: { elements }, sampleAt })

const TWO_WAY_A = tileOf(KEY_A, [wayA(), wayB()])
const ONE_WAY_A = tileOf(KEY_A, [wayA(), wayB({ oneway: 'yes' })])
const TWO_WAY_B = tileOf(KEY_B, [wayA(), wayB()])
/** Jalan A sebagai primary (13 m/s): tanpa tahu lanjutan di petak B, mobil sudah mengerem sebelum batas petak. */
const PRIMARY_A = tileOf(KEY_A, [wayA({ highway: 'primary' }), wayB()])
const PRIMARY_B = tileOf(KEY_B, [wayA({ highway: 'primary' }), wayB()])
/** Jalan A selebar 3 m: dua lajurnya hanya 1,5 m terpisah, lebih sempit dari kerucut jaga jarak. */
const NARROW_A = tileOf(KEY_A, [wayA({ width: '3' }), wayB()])

const INDEX = makeIndex({
  name: 'Uji lalu lintas', route: ROAD_A, a: ROAD_A[0], b: ROAD_A.at(-1), lengthM: 900,
  tiles: [KEY_A, KEY_B], baseHeight: 700,
})

const runSteps = (steps) => {
  while (!steps.next().done) { /* indeks sampai selesai */ }
}

const indexedGraph = (...tiles) => {
  const world = new RealWorld(INDEX)
  for (const t of tiles) world.addTile(t)
  const graph = new DriveGraph(world)
  for (const t of tiles) runSteps(graph.indexSteps(t.key))
  return { world, graph }
}

const roadIndex = (tile, id) => tile.roads.findIndex((r) => r.id === id)
/** Lebar jalan A di petak itu sesudah diindeks. */
const graph0Width = (tile) => indexedGraph(tile).graph.road(KEY_A, roadIndex(tile, ID_A)).width

/** s di jalan r petak key yang titik garis tengahnya punya x sesi itu (jalan menuju timur). */
const sAtX = (graph, key, r, x) => {
  let lo = 0
  let hi = graph.road(key, r).length
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (graph.pointAt(key, r, mid).x < x) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}
const sOnA = (world, graph, fx) => {
  const [x] = world.toSession(lonLatIn(KEY_A, fx, 0.5))
  return sAtX(graph, KEY_A, roadIndex(TWO_WAY_A, ID_A), x)
}

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

// --- Alat uji lalu lintas ----------------------------------------------------------------

const ground = {
  heightAt: (x, z) => 700 + 0.05 * x - 0.02 * z,
  pitchAt: (x, z, h, wheelbase) => 0.001 * wheelbase + 0.0001 * x + 0.01 * Math.cos(h),
  rollAt: (x, z, h, track) => 0.002 * track - 0.0001 * z + 0.01 * Math.sin(h),
  contactLift: () => 0.07,
}

const FAR = { x: 1e6, z: 1e6, h: 0, speed: 0 }
const DT = 1 / 60
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

const trafficOn = (graph, opts = {}) => new MapTraffic({ graph, ground, rng: () => 0.5, ...opts })

/** Menjalankan update sampai `until` benar atau `seconds` habis; onFrame dipanggil tiap frame. */
const run = (traffic, seconds, { player = FAR, until = () => false, onFrame = () => {} } = {}) => {
  for (let t = 0; t < seconds; t += DT) {
    traffic.update(DT, player, player)
    onFrame()
    if (until()) return true
  }
  return false
}

const posOnA = (world, graph, fx, dir) => ({ tileKey: KEY_A, road: roadIndex(TWO_WAY_A, ID_A), dir, s: sOnA(world, graph, fx) })

/** Arah tempuh di garis tengah: h jalan, dibalik π untuk dir −1. */
const travelH = (graph, pos) => wrap(graph.pointAt(pos.tileKey, pos.road, pos.s).h + (pos.dir === -1 ? Math.PI : 0))

/** Titik lajur kiri yang diharapkan: garis tengah + offset ke kiri = (cos h, −sin h). */
const laneXZ = (graph, pos, offset) => {
  const c = graph.pointAt(pos.tileKey, pos.road, pos.s)
  const h = travelH(graph, pos)
  return { x: c.x + Math.cos(h) * offset, z: c.z - Math.sin(h) * offset }
}

/** rng yang memilih opsi pertama yang lolos `pick` di simpang depan jalan A menuju timur. */
const rngPicking = (world, graph, pick) => {
  const pos = posOnA(world, graph, 0.65, 1)
  const node = graph.nextNode(pos)
  const opts = graph.options(pos, node.nodeId)
  const i = opts.findIndex(pick)
  assert.ok(i >= 0, 'opsi yang dicari ada')
  return () => (i + 0.5) / opts.length
}

// --- Lajur ---------------------------------------------------------------------------

test('a car keeps left of the centre line on a two-way road', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  const width = graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_A)).width
  for (const dir of [1, -1]) {
    const car = traffic.addCar(posOnA(world, graph, 0.3, dir))
    run(traffic, 1)
    const want = laneXZ(graph, car.pos, width / 4)
    near(car.x, want.x, 0.01, `x lajur kiri, dir ${dir}`)
    near(car.z, want.z, 0.01, `z lajur kiri, dir ${dir}`)
    near(wrap(car.h - travelH(graph, car.pos)), 0, 1e-9, `h searah tempuh, dir ${dir}`)
  }
})

test('a car on a one-way road drives on the centre line', () => {
  const { graph } = indexedGraph(ONE_WAY_A)
  const traffic = trafficOn(graph)
  const car = traffic.addCar({ tileKey: KEY_A, road: roadIndex(ONE_WAY_A, ID_B), dir: 1, s: 20 })
  run(traffic, 1)
  const c = graph.pointAt(KEY_A, car.pos.road, car.pos.s)
  assert.ok(car.pos.s > 20, 'mobil bergerak')
  near(car.x, c.x, 1e-9, 'x di garis tengah')
  near(car.z, c.z, 1e-9, 'z di garis tengah')
})

// --- Simpul --------------------------------------------------------------------------

test('a car turns onto an option at the node and its heading follows the new road', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const b = roadIndex(TWO_WAY_A, ID_B)
  const rng = rngPicking(world, graph, (o) => o.road === b && o.dir === -1)
  const traffic = trafficOn(graph, { rng })
  const car = traffic.addCar(posOnA(world, graph, 0.6, 1))
  let jump = 0
  let last = { x: car.x, z: car.z }
  let slowest = Infinity
  let cruising = false
  const trackJump = () => {
    jump = Math.max(jump, Math.hypot(car.x - last.x, car.z - last.z))
    last = { x: car.x, z: car.z }
    cruising ||= car.v === car.cruise
    if (cruising && car.pos.road !== b) slowest = Math.min(slowest, car.v)
  }
  const turned = run(traffic, 30, { until: () => car.pos.road === b, onFrame: trackJump })
  assert.ok(turned, 'mobil berbelok ke jalan B')
  assert.equal(car.pos.dir, -1, 'ke utara: B melawan urutan titiknya')
  // Kecepatan di simpul: max(3, cruise·(1 − |turn|/π)) = 4 m/s untuk belok 90° di residential.
  near(slowest, Math.max(3, CRUISE_MS.residential * (1 - (Math.PI / 2) / Math.PI)), 0.3, 'melambat untuk belokan')
  run(traffic, 3, { onFrame: trackJump })
  near(wrap(car.h - travelH(graph, car.pos)), 0, 0.01, 'arah mengikuti jalan B')
  near(wrap(car.h - Math.PI), 0, 0.02, 'menuju utara')
  const width = graph.road(KEY_A, b).width
  const want = laneXZ(graph, car.pos, width / 4)
  near(Math.hypot(car.x - want.x, car.z - want.z), 0, 0.01, 'lajur kiri jalan B')
  assert.ok(jump < 0.5, `posisi tidak melompat di simpul (langkah terbesar ${jump} m)`)
})

test('the blinker is on before a sharp turn and off on a straight run', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const b = roadIndex(TWO_WAY_A, ID_B)
  const a = roadIndex(TWO_WAY_A, ID_A)
  const watch = (pick) => {
    const traffic = trafficOn(graph, { rng: rngPicking(world, graph, pick) })
    const car = traffic.addCar(posOnA(world, graph, 0.5, 1))
    const seen = { left: false, right: false, farLeft: false }
    const node = graph.nextNode(car.pos)
    run(traffic, 40, {
      until: () => car.pos.road !== a || car.pos.s > node.s + 5,
      onFrame: () => {
        seen.left ||= car.lamps.left
        seen.right ||= car.lamps.right
        if (car.pos.road === a && node.s - car.pos.s > 31) seen.farLeft ||= car.lamps.left || car.lamps.right
      },
    })
    return seen
  }
  const left = watch((o) => o.road === b && o.dir === -1)
  assert.equal(left.left, true, 'sein kiri sebelum belok kiri')
  assert.equal(left.right, false, 'tidak ada sein kanan')
  assert.equal(left.farLeft, false, 'sein belum menyala lebih dari 30 m sebelum simpul')
  const right = watch((o) => o.road === b && o.dir === 1)
  assert.equal(right.right, true, 'sein kanan sebelum belok kanan')
  assert.equal(right.left, false)
  const straight = watch((o) => o.road === a)
  assert.equal(straight.left || straight.right, false, 'lurus: tanpa sein')
})

test('a car stops before a dead end with no options', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  const west = traffic.addCar(posOnA(world, graph, 0.15, -1))
  const road = west.pos.road
  let minS = Infinity
  run(traffic, 60, { onFrame: () => { minS = Math.min(minS, west.pos.s) } })
  assert.ok(minS > 0, `tidak pernah lewat ujung s = 0 (s terkecil ${minS})`)
  assert.equal(west.v, 0, 'berhenti')
  assert.deepEqual([west.pos.road, west.pos.dir], [road, -1], 'tidak putar balik (R5)')
  assert.equal(west.next, null)

  // Ujung potong margin tanpa petak tetangga: berhenti sebelum road.length.
  const t2 = trafficOn(graph)
  const car = t2.addCar(posOnA(world, graph, 0.85, 1))
  const length = graph.road(KEY_A, car.pos.road).length
  let maxS = -Infinity
  run(t2, 60, { onFrame: () => { maxS = Math.max(maxS, car.pos.s) } })
  assert.ok(maxS < length, `tidak pernah lewat road.length (${maxS} vs ${length})`)
  assert.equal(car.v, 0, 'berhenti di ujung')
  assert.equal(car.pos.tileKey, KEY_A)
})

// --- Jaga jarak ----------------------------------------------------------------------

test('a car stops behind the player, also when the player faces it', () => {
  for (const flip of [0, Math.PI]) {
    const { world, graph } = indexedGraph(TWO_WAY_A)
    const traffic = trafficOn(graph)
    const car = traffic.addCar(posOnA(world, graph, 0.2, 1))
    const width = graph.road(KEY_A, car.pos.road).width
    const ahead = { ...car.pos, s: car.pos.s + 40 }
    const spot = laneXZ(graph, ahead, width / 4)
    const player = { ...spot, h: travelH(graph, ahead) + flip, speed: 0 }
    run(traffic, 30, { player })
    const gap = Math.hypot(player.x - car.x, player.z - car.z)
    assert.equal(car.v, 0, `berhenti (pemain menghadap ${flip ? 'mobil' : 'searah'})`)
    assert.ok(gap > FOLLOW.stopGapM - 0.5 && gap < FOLLOW.stopGapM + 1.5, `jarak ${gap} m`)
  }
})

test('a car stops behind another AI car', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  const front = traffic.addCar(posOnA(world, graph, 0.15, -1))
  const back = traffic.addCar(posOnA(world, graph, 0.25, -1))
  run(traffic, 90)
  assert.equal(front.v, 0)
  assert.equal(back.v, 0)
  const gap = Math.hypot(front.x - back.x, front.z - back.z)
  assert.ok(gap > FOLLOW.stopGapM - 0.5 && gap < FOLLOW.stopGapM + 1.5, `jarak ${gap} m`)
})

test('an oncoming AI car in the other lane does not stop a car, even on a narrow road', () => {
  const { world, graph } = indexedGraph(NARROW_A)
  const width = graph.road(KEY_A, roadIndex(NARROW_A, ID_A)).width
  assert.ok(width / 2 < FOLLOW.halfWidthM, `lajur berjarak ${width / 2} m, masuk kerucut`)
  const traffic = trafficOn(graph)
  const east = traffic.addCar(posOnA(world, graph, 0.3, 1))
  const west = traffic.addCar(posOnA(world, graph, 0.45, -1))
  let armed = false
  let slowest = Infinity
  const passed = run(traffic, 30, {
    until: () => east.x > west.x + 10,
    onFrame: () => {
      armed ||= east.v > 5 && west.v > 5
      if (armed) slowest = Math.min(slowest, east.v, west.v)
    },
  })
  assert.ok(passed, 'kedua mobil berpapasan')
  assert.ok(armed && slowest > 5, `keduanya terus berjalan (kecepatan terkecil ${slowest})`)
})

/**
 * Menaruh mobil o di depan mobil car dengan tangan (frame mobil car): along ke depan, left ke kiri
 * (kiri = (cos h, −sin h)), arah car.h + dh. update memotret pose penghalang di awal frame, jadi satu
 * frame sesudahnya cukup untuk melihat apakah car tertahan (v tetap 0) atau berangkat (v > 0).
 */
const placeRelative = (car, o, along, left, dh) => {
  o.x = car.x + Math.sin(car.h) * along + Math.cos(car.h) * left
  o.z = car.z + Math.cos(car.h) * along - Math.sin(car.h) * left
  o.h = car.h + dh
}
const deg = (d) => (d * Math.PI) / 180

/** Satu frame: apakah mobil di fx 0.3 menuju timur tertahan oleh AI yang ditaruh di depannya. */
const heldBy = (tile, along, left, dh) => {
  const { world, graph } = indexedGraph(tile)
  const traffic = trafficOn(graph)
  const car = traffic.addCar(posOnA(world, graph, 0.3, 1))
  const other = traffic.addCar(posOnA(world, graph, 0.6, 1))
  placeRelative(car, other, along, left, dh)
  traffic.update(DT, FAR, FAR)
  return car.v === 0
}

test('a crossing AI car ahead stops a car (R6)', () => {
  assert.equal(heldBy(TWO_WAY_A, 4, 0, 0), true, 'kontrol: searah 4 m di depan menahan')
  assert.equal(heldBy(TWO_WAY_A, 30, 0, 0), false, 'kontrol: di luar kerucut tidak menahan')
  assert.equal(heldBy(TWO_WAY_A, 4, 0, deg(100)), true, 'melintas 100° di lajur kita')
  assert.equal(heldBy(TWO_WAY_A, 4, 0, deg(-100)), true, 'melintas −100° di lajur kita')
  assert.equal(heldBy(TWO_WAY_A, 4, -1, deg(140)), true, '140° sedikit di kanan: masih melintas, bukan berpapasan')
})

test('an oncoming AI car on our right does not stop a car; one in our own lane does (R6)', () => {
  const width = graph0Width(NARROW_A)
  assert.ok(width / 2 < FOLLOW.halfWidthM, `lajur seberang ${width / 2} m, masuk kerucut`)
  assert.equal(heldBy(NARROW_A, 4, -width / 2, Math.PI), false, 'berpapasan di lajur seberang (kanan)')
  assert.equal(heldBy(NARROW_A, 4, -width / 2, deg(160)), false, '160° di kanan: berpapasan')
  assert.equal(heldBy(NARROW_A, 4, 0, Math.PI), true, 'berhadapan tepat di depan')
  assert.equal(heldBy(NARROW_A, 4, 0.5, Math.PI), true, 'berhadapan di lajur kita, sedikit ke kiri')
})

test('a primary car going straight through a node keeps cruise and never brakes; a turning one does', () => {
  const { world, graph } = indexedGraph(PRIMARY_A)
  const a = roadIndex(PRIMARY_A, ID_A)
  const b = roadIndex(PRIMARY_A, ID_B)
  const watch = (pick) => {
    const traffic = trafficOn(graph, { rng: rngPicking(world, graph, pick) })
    const car = traffic.addCar(posOnA(world, graph, 0.3, 1))
    const node = graph.nextNode(car.pos)
    const seen = { cruising: false, slowest: Infinity, braked: false }
    run(traffic, 60, {
      until: () => car.pos.road !== a || car.pos.s > node.s,
      onFrame: () => {
        seen.cruising ||= car.v === CRUISE_MS.primary
        if (!seen.cruising) return
        seen.slowest = Math.min(seen.slowest, car.v)
        seen.braked ||= car.lamps.braking
      },
    })
    return seen
  }
  const straight = watch((o) => o.road === a)
  assert.equal(straight.cruising, true, 'mencapai 13 m/s')
  assert.equal(straight.slowest, CRUISE_MS.primary, 'tidak pernah di bawah kecepatan jelajah')
  assert.equal(straight.braked, false, 'lampu rem tidak menyala sebelum simpul')
  const turning = watch((o) => o.road === b && o.dir === -1)
  assert.equal(turning.braked, true, 'yang berbelok mengerem')
  assert.ok(turning.slowest < CRUISE_MS.primary, 'dan melambat')
})

// --- Pose dari tanah -----------------------------------------------------------------

test('y, pitch and roll come from the ground', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  const car = traffic.addCar(posOnA(world, graph, 0.3, 1))
  run(traffic, 2)
  assert.ok(car.v > 0)
  near(car.y, ground.heightAt(car.x, car.z) + ground.contactLift(), 1e-9, 'y = heightAt + contactLift')
  near(car.pitch, ground.pitchAt(car.x, car.z, car.h, CAR.wheelbase), 1e-12, 'pitch')
  near(car.roll, ground.rollAt(car.x, car.z, car.h, CAR.track), 1e-12, 'roll')
})

test('a car cruises at its road class speed', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  const car = traffic.addCar(posOnA(world, graph, 0.2, 1))
  assert.equal(car.cruise, CRUISE_MS.residential)
  run(traffic, 8)
  near(car.v, CRUISE_MS.residential, 1e-9, 'kecepatan jelajah residential')
  assert.equal(car.lamps.braking, false)
})

// --- Pindah petak dan petak hilang ---------------------------------------------------

test('a car crossing into an indexed neighbour tile continues there', () => {
  const { world, graph } = indexedGraph(PRIMARY_A, PRIMARY_B)
  const traffic = trafficOn(graph)
  const car = traffic.addCar(posOnA(world, graph, 0.8, 1))
  const crossed = run(traffic, 60, { until: () => car.pos.tileKey === KEY_B })
  assert.ok(crossed, 'mobil pindah ke petak B')
  assert.ok(car.v > CRUISE_MS.primary - 0.5, `tidak mengerem untuk ujung margin (v ${car.v})`)
  assert.equal(graph.road(KEY_B, car.pos.road).info.id, ID_A, 'way yang sama')
  const s0 = car.pos.s
  run(traffic, 2)
  assert.equal(car.pos.tileKey, KEY_B)
  assert.ok(car.pos.s > s0 + 10, 'terus berjalan di petak B')
})

test('a car whose tile loses its index keeps its road and stops before the end without throwing', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  const car = traffic.addCar(posOnA(world, graph, 0.75, 1))
  run(traffic, 3)
  const length = graph.road(KEY_A, car.pos.road).length
  graph.dropTile(KEY_A)
  const s0 = car.pos.s
  run(traffic, 1)
  assert.ok(car.pos.s > s0 + 3, 'tetap bergerak di data jalan yang dipegang')
  let maxS = -Infinity
  run(traffic, 60, { onFrame: () => { maxS = Math.max(maxS, car.pos.s) } })
  assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.y), 'pose tetap angka')
  assert.equal(car.v, 0, 'berhenti')
  assert.ok(maxS < length, `tidak lewat ujung jalan yang dipegang (${maxS} vs ${length})`)
  assert.equal(car.pos.tileKey, KEY_A)
})

// --- Kepadatan dan aturan suntikan ---------------------------------------------------

test('setDensity(0) empties the cars at once', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  traffic.addCar(posOnA(world, graph, 0.2, 1))
  traffic.addCar(posOnA(world, graph, 0.3, -1))
  traffic.setDensity(0)
  assert.equal(traffic.cars.length, 0)
  traffic.update(DT, FAR, FAR)
  assert.equal(traffic.cars.length, 0, 'tidak muncul lagi')
})

test('injected rules scatter, spawn at most one car per frame, and despawn', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const spot = posOnA(world, graph, 0.2, 1)
  const calls = []
  const rules = {
    scatter: (g, player, n, rng) => {
      calls.push({ g, n, rng })
      return [posOnA(world, graph, 0.3, 1)]
    },
    spawnPoint: () => ({ ...spot }),
    shouldDespawn: (car) => car.pos.s > spot.s + 1e6,
  }
  const rng = () => 0.5
  const traffic = new MapTraffic({ graph, ground, rules, rng })
  traffic.setDensity(3)
  assert.equal(traffic.cars.length, 1, 'sebar awal dari scatter')
  assert.deepEqual(calls.map((c) => [c.g === graph, c.n, c.rng === rng]), [[true, 3, true]])
  traffic.update(DT, FAR, FAR)
  assert.equal(traffic.cars.length, 2, 'satu kemunculan per frame')
  traffic.update(DT, FAR, FAR)
  traffic.update(DT, FAR, FAR)
  assert.equal(traffic.cars.length, 3, 'berhenti di target')
  assert.equal(new Set(traffic.cars.map((c) => c.id)).size, 3, 'id unik')
  const gone = new MapTraffic({ graph, ground, rules: { shouldDespawn: () => true }, rng })
  gone.addCar(spot)
  gone.update(DT, FAR, FAR)
  assert.equal(gone.cars.length, 0, 'shouldDespawn membuang mobil')
})

test('addCar refuses a road that is not indexed', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const traffic = trafficOn(graph)
  assert.throws(() => traffic.addCar({ tileKey: KEY_B, road: 0, dir: 1, s: 0 }), TypeError)
})
