// Muncul dan hilang mobil AI peta (peta nyata 3, Task 5; spec §5.5). Fixture di tests/map-traffic-fixture.js:
// pemain 200 m dari CROSS (simpul 4 lengan) ke arah +z, sehingga jalan A dan sebagian jalan B ada di 150–300 m.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SPAWN, inView, scatter, shouldDespawn, spawnPoint } from '../src/traffic-spawner.js'
import { BRAKE_MS2, aiForbidden, cruiseFor } from '../src/map-traffic.js'
import { closedStopM } from '../src/stop-line.js'
import { YIELD } from '../src/junction-yield.js'
import { lanePoint } from '../src/lane-geometry.js'
import { CROSS, ID_A, ID_B, KEY_A, NARROW_A, ONE_WAY_A, TWO_WAY_A, indexedGraph, roadIndex, seeded } from './map-traffic-fixture.js'

const TRIES = 200
/** Titik sejauh d di depan view menurut vektor maju repo (sin h, cos h). */
const ahead = (view, h, d) => ({ x: view.x + Math.sin(h) * d, z: view.z + Math.cos(h) * d })
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const centre = (graph, pos) => graph.pointAt(pos.tileKey, pos.road, pos.s)
/** Titik lajur tempat MapTraffic meletakkan mobil di pos (map-traffic.js #place). */
const placed = (graph, pos) => lanePoint(graph.road(pos.tileKey, pos.road), pos.s, pos.dir)
/** Sudut antara arah pandang view.h dan arah ke titik p (rad), dari vektor maju (sin h, cos h). */
const offAxis = (view, p) => {
  const dx = p.x - view.x
  const dz = p.z - view.z
  const cos = (dx * Math.sin(view.h) + dz * Math.cos(view.h)) / Math.hypot(dx, dz)
  return Math.acos(Math.min(1, Math.max(-1, cos)))
}
/** Pemain 200 m dari CROSS ke arah +z; h = 0 menghadap +z, menjauhi semua jalan fixture. */
const playerNearCross = (world, h = 0) => {
  const [x, z] = world.toSession(CROSS)
  return { x, z: z + 200, h, speed: 0 }
}
const spawnMany = (graph, player, view, cars, seed) => {
  const rng = seeded(seed)
  return Array.from({ length: TRIES }, () => spawnPoint(graph, player, view, cars, rng)).filter(Boolean)
}
const carAt = (pt, extra = {}) => ({
  x: pt.x, z: pt.z, v: 0, stillS: 0, deadEnd: false, pos: { tileKey: KEY_A, road: 0, dir: 1, s: 0 }, ...extra,
})

// --- Konstanta dan kerucut pandang ------------------------------------------------------

test('SPAWN holds the plan values', () => {
  assert.deepEqual(SPAWN, { minM: 150, maxM: 300, dropM: 350, hiddenM: 250, coneRad: Math.PI / 3, clearM: 15, stuckS: 20, startClearM: 40 })
})

test('inView: dead ahead at 100 m is in view, at 260 m not, 70° off the heading at 100 m not', () => {
  // h = 2 dan −2,5: menukar sin/cos atau membalik tanda menggeser titik "di depan" lebih dari 60°.
  for (const h of [2, -2.5]) {
    const view = { x: 37, z: -12, h }
    const near = ahead(view, h, 100)
    assert.equal(inView(view, near.x, near.z), true, `di depan 100 m, h ${h}`)
    const far = ahead(view, h, 260)
    assert.equal(inView(view, far.x, far.z), false, `di depan 260 m, h ${h}`)
    for (const off of [70, -70]) {
      const side = ahead(view, h + (off * Math.PI) / 180, 100)
      assert.equal(inView(view, side.x, side.z), false, `${off}° dari arah pandang, h ${h}`)
    }
    const edge = ahead(view, h + (50 * Math.PI) / 180, 100)
    assert.equal(inView(view, edge.x, edge.z), true, `50° dari arah pandang, h ${h}`)
    const behind = ahead(view, h + Math.PI, 100)
    assert.equal(inView(view, behind.x, behind.z), false, `di belakang, h ${h}`)
  }
})

// --- spawnPoint ---------------------------------------------------------------------------

test('spawnPoint is never inside the view cone within 250 m', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const player = playerNearCross(world)
  const view = { x: player.x, z: player.z, h: Math.PI } // menghadap CROSS
  const [cx, cz] = world.toSession(CROSS)
  assert.equal(inView(view, cx, cz), true, 'premis: CROSS (200 m dari pemain) ada di kerucut')
  const got = spawnMany(graph, player, view, [], 11)
  assert.ok(got.length > TRIES / 4, `cukup banyak titik muncul (${got.length})`)
  for (const pos of got) {
    const p = placed(graph, pos)
    const hidden = dist(view, p) > 250 || offAxis(view, p) > Math.PI / 3
    assert.ok(hidden, `titik ${p.x.toFixed(1)}, ${p.z.toFixed(1)} terlihat: ${dist(view, p).toFixed(1)} m, ${offAxis(view, p).toFixed(3)} rad`)
  }
})

test('spawnPoint respects 150–300 m and 15 m from other cars', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const player = playerNearCross(world)
  const roadA = roadIndex(TWO_WAY_A, ID_A)
  const lengthA = graph.road(KEY_A, roadA).length
  // Mobil tiap 45 m di jalan A: tiap 15 m di sekitarnya tertutup, sela 15 m di antaranya terbuka.
  const cars = []
  for (let s = 10; s < lengthA; s += 45) cars.push(carAt(graph.pointAt(KEY_A, roadA, s)))
  const got = spawnMany(graph, player, player, cars, 12)
  assert.ok(got.length > TRIES / 4, `cukup banyak titik muncul (${got.length})`)
  assert.ok(got.some((pos) => pos.road === roadA), 'premis: ada yang muncul di jalan A, di antara mobil')
  for (const pos of got) {
    const p = placed(graph, pos)
    const d = dist(player, p)
    assert.ok(d >= 150 && d <= 300, `jarak ke pemain ${d}`)
    for (const c of cars) assert.ok(dist(c, p) >= 15, `${dist(c, p)} m dari mobil lain`)
    assert.ok(pos.dir === 1 || pos.dir === -1, 'dir 1 atau −1')
    assert.ok(pos.s >= 0 && pos.s <= graph.road(pos.tileKey, pos.road).length, 's di jalan')
  }
  assert.deepEqual(new Set(got.map((p) => p.dir)), new Set([1, -1]), 'kedua arah dipakai di jalan dua arah')
})

test('spawnPoint is null when no tile is indexed', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const player = playerNearCross(world)
  graph.dropTile(KEY_A)
  assert.equal(spawnPoint(graph, player, player, [], seeded(1)), null)
  assert.deepEqual(scatter(graph, player, 8, seeded(1)), [])
})

// --- shouldDespawn ------------------------------------------------------------------------

test('a car farther than 350 m is despawned even in view', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const player = { x: 0, z: 0, h: 0.4, speed: 0 }
  const moving = { v: 8, pos: { tileKey: KEY_A, road: 0, dir: 1, s: 0 } }
  assert.equal(shouldDespawn(carAt(ahead(player, player.h, 351), moving), player, player, graph), true, 'dead ahead, 351 m')
  assert.equal(shouldDespawn(carAt(ahead(player, player.h, 340), moving), player, player, graph), false, 'dead ahead, 340 m')
  assert.equal(shouldDespawn(carAt(ahead(player, player.h + Math.PI, 340), moving), player, player, graph), false, 'di belakang, 340 m')
})

test('a car still for 21 s is despawned only out of view', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const player = { x: 0, z: 0, h: -1.1, speed: 0 }
  const front = ahead(player, player.h, 100)
  const back = ahead(player, player.h + Math.PI, 100)
  const far = ahead(player, player.h, 260)
  assert.equal(shouldDespawn(carAt(back, { stillS: 21 }), player, player, graph), true, 'di belakang, diam 21 s')
  assert.equal(shouldDespawn(carAt(far, { stillS: 21 }), player, player, graph), true, 'di kerucut tapi > 250 m, diam 21 s')
  assert.equal(shouldDespawn(carAt(front, { stillS: 21 }), player, player, graph), false, 'terlihat, diam 21 s')
  assert.equal(shouldDespawn(carAt(back, { stillS: 19 }), player, player, graph), false, 'di belakang, diam 19 s')
})

test('a car stopped at a dead end is despawned only out of view and only when stopped', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const player = { x: 0, z: 0, h: 2.2, speed: 0 }
  const front = ahead(player, player.h, 80)
  const back = ahead(player, player.h + Math.PI, 80)
  assert.equal(shouldDespawn(carAt(back, { deadEnd: true }), player, player, graph), true, 'buntu, diam, di belakang')
  assert.equal(shouldDespawn(carAt(front, { deadEnd: true }), player, player, graph), false, 'buntu, diam, terlihat')
  assert.equal(shouldDespawn(carAt(back, { deadEnd: true, v: 4 }), player, player, graph), false, 'buntu tapi masih bergerak')
  assert.equal(shouldDespawn(carAt(back, { deadEnd: false }), player, player, graph), false, 'diam tanpa buntu')
})

test('a car whose tile is gone is despawned (even in view)', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const player = { x: 0, z: 0, h: 0.9, speed: 0 }
  const car = carAt(ahead(player, player.h, 40), { v: 8 })
  assert.equal(shouldDespawn(car, player, player, graph), false, 'petak terindeks: tetap')
  graph.dropTile(KEY_A)
  assert.equal(shouldDespawn(car, player, player, graph), true, 'petak dibuang: dibuang walau terlihat')
})

// --- scatter ------------------------------------------------------------------------------

test('scatter keeps 40 m from the player and 15 m apart', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const player = playerNearCross(world)
  // Beberapa benih: satu benih bisa kebetulan bersih walau penjaga 40 m dihapus (review T5 #1).
  for (let seed = 20; seed < 30; seed++) {
    const got = scatter(graph, player, 20, seeded(seed))
    assert.ok(got.length >= 10 && got.length <= 20, `benih ${seed}: jumlah sebaran ${got.length}`)
    const pts = got.map((pos) => centre(graph, pos))
    for (const [i, p] of pts.entries()) {
      const d = dist(player, p)
      assert.ok(d >= 40 && d <= 300, `benih ${seed}: jarak ke pemain ${d}`)
      for (const q of pts.slice(i + 1)) assert.ok(dist(p, q) >= 15, `benih ${seed}: dua mobil ${dist(p, q)} m terpisah`)
    }
  }
  assert.deepEqual(scatter(graph, null, 8, seeded(21)), [], 'tanpa pemain: tidak ada sebaran')
})

// --- Potongan terlarang (R21, R22) ------------------------------------------------------------

test('spawnPoint and scatter never land on a 3 m two-way road next to a normal road', () => {
  const { world, graph } = indexedGraph(NARROW_A)
  const player = playerNearCross(world)
  const narrow = roadIndex(NARROW_A, ID_A)
  assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: narrow, dir: 1, s: 100 }), true, 'premis: jalan A 3 m terlarang')
  const spawned = spawnMany(graph, player, player, [], 31)
  assert.ok(spawned.length > 0, 'premis: ada titik muncul di jalan B')
  for (const pos of spawned) assert.notEqual(pos.road, narrow, `muncul di jalan sempit s ${pos.s}`)
  const spread = scatter(graph, player, 20, seeded(32))
  assert.ok(spread.length > 0, 'premis: ada sebaran di jalan B')
  for (const pos of spread) assert.notEqual(pos.road, narrow, `disebar di jalan sempit s ${pos.s}`)
})

// --- Tidak muncul tepat sebelum simpang -------------------------------------------------------

/** Simpul ≥ 3 lengan di jalan pos (di fixture hanya CROSS), dicari dari awal jalan; null kalau tidak ada. */
const bigNodeOn = (graph, pos) => {
  let at = { tileKey: pos.tileKey, road: pos.road, dir: 1, s: 0 }
  for (;;) {
    const n = graph.nextNode(at)
    if (!n || n.arms >= 3) return n
    at = { ...at, s: n.s }
  }
}
/** clearBeforeM dari potongan yang diekspor: garis tertutup + jarak rem jelajah + YIELD.nearM. */
const clearBeforeM = (graph, pos, node) => {
  const cruise = cruiseFor(graph.road(pos.tileKey, pos.road))
  return closedStopM(graph, pos, node.nodeId) + (cruise * cruise) / (2 * Math.abs(BRAKE_MS2)) + YIELD.nearM
}
const assertClearOfJunction = (graph, pos, msg) => {
  const node = bigNodeOn(graph, pos)
  assert.ok(node, 'premis: jalan fixture memotong CROSS')
  const gap = (node.s - pos.s) * pos.dir
  assert.ok(Math.abs(gap) > YIELD.insideM, `${msg}: ${gap.toFixed(2)} m dari pusat simpul`)
  if (gap > 0) {
    const clear = clearBeforeM(graph, pos, node)
    assert.ok(gap >= clear, `${msg}: ${gap.toFixed(2)} m sebelum simpul, perlu ${clear.toFixed(2)} m`)
  }
}

test('spawnPoint never lands within clearBeforeM before a 3-arm node or within 8 m of one', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const player = playerNearCross(world)
  const got = spawnMany(graph, player, player, [], 41)
  assert.ok(got.length > TRIES / 4, `cukup banyak titik muncul (${got.length})`)
  for (const pos of got) assertClearOfJunction(graph, pos, `muncul di jalan ${pos.road} s ${pos.s.toFixed(1)} dir ${pos.dir}`)
})

test('scatter never lands within clearBeforeM before a 3-arm node', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const player = playerNearCross(world)
  // Lima sebaran 20: tanpa penjaga satu sebaran 20 bisa kebetulan bersih (benih 42 di mutan task-5-report.md).
  for (let seed = 40; seed < 45; seed++) {
    const got = scatter(graph, player, 20, seeded(seed))
    assert.ok(got.length > 0, 'premis: ada sebaran')
    for (const pos of got) assertClearOfJunction(graph, pos, `benih ${seed}: disebar di jalan ${pos.road} s ${pos.s.toFixed(1)} dir ${pos.dir}`)
  }
})

test('spawnPoint and scatter face the legal direction on a oneway road', () => {
  const { world, graph } = indexedGraph(ONE_WAY_A)
  const player = playerNearCross(world)
  const oneway = roadIndex(ONE_WAY_A, ID_B)
  const spread = []
  for (let seed = 50; seed < 55; seed++) spread.push(...scatter(graph, player, 20, seeded(seed)))
  const onIt = [...spawnMany(graph, player, player, [], 7), ...spread].filter((pos) => pos.road === oneway)
  assert.ok(onIt.length >= 10, `titik di jalan oneway ${onIt.length}`)
  for (const pos of onIt) assert.equal(pos.dir, 1, `muncul melawan oneway di s ${pos.s.toFixed(1)}`)
})

test('scatter refuses a non-finite count instead of looping', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  assert.throws(() => scatter(graph, playerNearCross(world), Infinity, seeded(1)), TypeError)
})

test('spawnPoint checks the view at the lane point where the car is placed, not the centre line', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const player = playerNearCross(world)
  let n = 0
  // Pemain menghadap simpang dari beberapa arah dan jarak: tepi kerucut (sudut dan 250 m) memotong jalan fixture.
  for (const [dz, h] of [[0, Math.PI], [50, Math.PI], [-50, Math.PI], [0, Math.PI * 0.75], [0, Math.PI * 1.25], [30, Math.PI * 0.8]]) {
    const view = { x: player.x, z: player.z + dz, h }
    for (const pos of spawnMany(graph, view, view, [], 60 + dz)) {
      const lane = placed(graph, pos)
      n++
      assert.equal(inView(view, lane.x, lane.z), false, `lajur di dalam pandang: jalan ${pos.road} s ${pos.s.toFixed(1)} dir ${pos.dir}`)
    }
  }
  assert.ok(n > 50, `titik muncul ${n}`)
})

test('inView widens the cone to the camera half-angle when the view carries one (high FOV, wide screens)', () => {
  const view = { x: 0, z: 0, h: 0.4 }
  const at = (deg) => ahead(view, view.h + (deg * Math.PI) / 180, 100)
  const p = at(65)
  assert.equal(inView(view, p.x, p.z), false, 'zonder halfRad: 65° di luar ±60°')
  assert.equal(inView({ ...view, halfRad: (70 * Math.PI) / 180 }, p.x, p.z), true, 'halfRad 70°: 65° terlihat')
  const q = at(40)
  assert.equal(inView({ ...view, halfRad: (30 * Math.PI) / 180 }, q.x, q.z), true, 'halfRad kecil tidak mempersempit ±60°')
})
