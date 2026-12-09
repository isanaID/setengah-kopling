// Fixture bersama uji MapTraffic (peta nyata 3, Task 3 dan Task 4), salinan tests/drive-graph.test.js (lokal di
// sana, tidak diekspor): jalan A (way 1001) timur-barat dari petak A melintas ke petak B; jalan B (way 1002)
// utara-selatan memotong A di fx 0.7 petak A. Ujung barat A (fx 0.1) dan kedua ujung B ada di dalam petak A:
// ujung buntu. Ujung timur A di petak A adalah ujung potong margin.
// Tanah palsu miring, supaya y, pitch, dan roll terbukti datang dari ground.
// Bukan berkas *.test.js: hanya diimpor oleh tests/map-traffic*.test.js.
import assert from 'node:assert/strict'
import { MapTraffic } from '../src/map-traffic.js'
import { aiOptions } from '../src/ai-roads.js'
import { DriveGraph } from '../src/drive-graph.js'
import { RealWorld } from '../src/real-world.js'
import { CAR } from '../src/car.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'
// --- Fixture (salinan tests/drive-graph.test.js) ---------------------------------------

export const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
export const TX = Math.floor(BANDUNG.x)
export const TY = Math.floor(BANDUNG.y)
export const KEY_A = tileKey(16, TX, TY)
export const KEY_B = tileKey(16, TX + 1, TY)

export const lonLatIn = (key, fx, fz) => {
  const f = tileFrame(key)
  return f.toLonLat([f.w * fx, f.h * fz])
}

export const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
export const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)

export const CROSS = lonLatIn(KEY_A, 0.7, 0.5)
export const ROAD_A = [lonLatIn(KEY_A, 0.1, 0.5), lonLatIn(KEY_A, 0.5, 0.5), CROSS, lonLatIn(KEY_B, 0.9, 0.5)]
export const ROAD_B = [lonLatIn(KEY_A, 0.7, 0.2), CROSS, lonLatIn(KEY_A, 0.7, 0.8)]
export const ID_A = 1001
export const ID_B = 1002

export const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: pts.map(([lon, lat]) => ({ lon, lat })) })
export const wayA = (tags = {}) => way(ID_A, { highway: 'residential', name: 'Jalan A', ...tags }, ROAD_A)
export const wayB = (tags = {}) => way(ID_B, { highway: 'residential', name: 'Jalan B', ...tags }, ROAD_B)
export const tileOf = (key, elements) => buildTile(key, { roadsJson: { elements }, sampleAt })

export const TWO_WAY_A = tileOf(KEY_A, [wayA(), wayB()])
export const ONE_WAY_A = tileOf(KEY_A, [wayA(), wayB({ oneway: 'yes' })])
export const TWO_WAY_B = tileOf(KEY_B, [wayA(), wayB()])
/** Jalan A sebagai primary (13 m/s): tanpa tahu lanjutan di petak B, mobil sudah mengerem sebelum batas petak. */
export const PRIMARY_A = tileOf(KEY_A, [wayA({ highway: 'primary' }), wayB()])
export const PRIMARY_B = tileOf(KEY_B, [wayA({ highway: 'primary' }), wayB()])
/** Jalan A selebar 3 m: dua lajurnya hanya 1,5 m terpisah, lebih sempit dari kerucut jaga jarak. */
export const NARROW_A = tileOf(KEY_A, [wayA({ width: '3' }), wayB()])
/**
 * R23: jalan B memotong A di CROSS pada 63,4° (arah petak fx 0,2 : fz 0,4), seperti two-car.mjs reviewer
 * (task-4-rereview-1.md RR-I1). TWO_WAY_A (90°) adalah kontrolnya.
 */
export const SKEW_A = tileOf(KEY_A, [wayA(), way(ID_B, { highway: 'residential' }, [lonLatIn(KEY_A, 0.6, 0.3), CROSS, lonLatIn(KEY_A, 0.8, 0.7)])])

export const INDEX = makeIndex({
  name: 'Uji lalu lintas', route: ROAD_A, a: ROAD_A[0], b: ROAD_A.at(-1), lengthM: 900,
  tiles: [KEY_A, KEY_B], baseHeight: 700,
})

export const runSteps = (steps) => {
  while (!steps.next().done) { /* indeks sampai selesai */ }
}

export const indexedGraph = (...tiles) => {
  const world = new RealWorld(INDEX)
  for (const t of tiles) world.addTile(t)
  const graph = new DriveGraph(world)
  for (const t of tiles) runSteps(graph.indexSteps(t.key))
  return { world, graph }
}

export const roadIndex = (tile, id) => tile.roads.findIndex((r) => r.id === id)
/** Lebar jalan A di petak itu sesudah diindeks. */
export const graph0Width = (tile) => indexedGraph(tile).graph.road(KEY_A, roadIndex(tile, ID_A)).width

/** s di jalan r petak key yang titik garis tengahnya punya x sesi itu (jalan menuju timur). */
export const sAtX = (graph, key, r, x) => {
  let lo = 0
  let hi = graph.road(key, r).length
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (graph.pointAt(key, r, mid).x < x) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}
export const sOnA = (world, graph, fx) => {
  const [x] = world.toSession(lonLatIn(KEY_A, fx, 0.5))
  return sAtX(graph, KEY_A, roadIndex(TWO_WAY_A, ID_A), x)
}

export const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

// --- Alat uji lalu lintas ----------------------------------------------------------------

export const ground = {
  heightAt: (x, z) => 700 + 0.05 * x - 0.02 * z,
  pitchAt: (x, z, h, wheelbase) => 0.001 * wheelbase + 0.0001 * x + 0.01 * Math.cos(h),
  rollAt: (x, z, h, track) => 0.002 * track - 0.0001 * z + 0.01 * Math.sin(h),
  contactLift: () => 0.07,
}

export const FAR = { x: 1e6, z: 1e6, h: 0, speed: 0 }
export const DT = 1 / 60
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * Aturan muncul/hilang mati: uji Task 3/4 memakai pemain FAR (1e6 m), dan aturan bawaan Task 5 (traffic-spawner.js)
 * membuang mobil yang lebih dari 350 m dari pemain. Aturan suntikan di opts.rules tetap menang.
 */
export const NO_SPAWN_RULES = Object.freeze({ spawnPoint: () => null, shouldDespawn: () => false, scatter: () => [] })
export const trafficOn = (graph, opts = {}) =>
  new MapTraffic({ graph, ground, rng: () => 0.5, ...opts, rules: { ...NO_SPAWN_RULES, ...opts.rules } })

/** Menjalankan update sampai `until` benar atau `seconds` habis; onFrame dipanggil tiap frame. */
export const run = (traffic, seconds, { player = FAR, until = () => false, onFrame = () => {} } = {}) => {
  for (let t = 0; t < seconds; t += DT) {
    traffic.update(DT, player, player)
    onFrame()
    if (until()) return true
  }
  return false
}

export const posOnA = (world, graph, fx, dir) => ({ tileKey: KEY_A, road: roadIndex(TWO_WAY_A, ID_A), dir, s: sOnA(world, graph, fx) })

/** Arah tempuh di garis tengah: h jalan, dibalik π untuk dir −1. */
export const travelH = (graph, pos) => wrap(graph.pointAt(pos.tileKey, pos.road, pos.s).h + (pos.dir === -1 ? Math.PI : 0))

/** Titik lajur kiri yang diharapkan: garis tengah + offset ke kiri = (cos h, −sin h). */
export const laneXZ = (graph, pos, offset) => {
  const c = graph.pointAt(pos.tileKey, pos.road, pos.s)
  const h = travelH(graph, pos)
  return { x: c.x + Math.cos(h) * offset, z: c.z - Math.sin(h) * offset }
}

/** rng yang memilih opsi pertama yang lolos `pick` di simpang depan jalan A menuju timur. */
export const rngPicking = (world, graph, pick) => {
  const pos = posOnA(world, graph, 0.65, 1)
  const node = graph.nextNode(pos)
  const opts = graph.options(pos, node.nodeId)
  const i = opts.findIndex(pick)
  assert.ok(i >= 0, 'opsi yang dicari ada')
  return () => (i + 0.5) / opts.length
}

// --- Alat uji simpang (Task 4) --------------------------------------------------------

export const STEP = 0.05

/**
 * Mobil yang memberi jalan berhenti dengan moncong di luar badan jalan terlebar yang dipotongnya (selebar
 * crossW), tetapi tidak lebih dari 1 m lebih jauh dari itu.
 */
export const atYieldLine = (car, node, crossW, msg) => {
  const nose = (node.s - car.pos.s) * car.pos.dir - CAR.length / 2
  assert.ok(nose >= crossW / 2 && nose <= crossW / 2 + 1, `${msg}: moncong ${nose} m dari pusat, jalan lebar ${crossW} m`)
}

/** Posisi d meter sebelum simpul pertama di depan, di jalan `id` petak itu, arah dir. */
export const beforeNode = (graph, tile, id, dir, d) => {
  const road = roadIndex(tile, id)
  const probe = { tileKey: KEY_A, road, dir, s: dir === 1 ? 0 : graph.road(KEY_A, road).length }
  const node = graph.nextNode(probe)
  return { pos: { ...probe, s: node.s - dir * d }, node }
}

/** Sudut persegi panjang mobil (CAR.length × CAR.width) berpusat di x, z, panjang searah h. */
export const carCorners = ({ x, z, h }) => {
  const f = [Math.sin(h), Math.cos(h)]
  const l = [Math.cos(h), -Math.sin(h)]
  const hl = CAR.length / 2
  const hw = CAR.width / 2
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [x + f[0] * hl * a + l[0] * hw * b, z + f[1] * hl * a + l[1] * hw * b])
}
/** Uji sumbu pemisah untuk dua persegi panjang berarah. */
export const boxesOverlap = (p, q) => {
  const cp = carCorners(p)
  const cq = carCorners(q)
  const axes = [p.h, q.h].flatMap((h) => [[Math.sin(h), Math.cos(h)], [Math.cos(h), -Math.sin(h)]])
  return axes.every(([ax, az]) => {
    const span = (cs) => cs.map(([x, z]) => x * ax + z * az)
    const a = span(cp)
    const b = span(cq)
    return Math.max(...a) > Math.min(...b) && Math.max(...b) > Math.min(...a)
  })
}

// Dipindah dari tests/map-traffic-junction.test.js (fix round 1) supaya bisa dipakai bersama (fix round 2).
const LEFT_MIN = Math.PI / 6
export const isLeft = (o) => o.turn > LEFT_MIN
export const isRight = (o) => o.turn < -LEFT_MIN
export const isStraight = (o) => Math.abs(o.turn) <= LEFT_MIN

/** rng untuk satu pilihan: indeks opsi pertama di simpul depan pos yang lolos `want`, di antara aiOptions (yang dipilih #choose). */
export const draw = (graph, pos, want) => {
  const node = graph.nextNode(pos)
  const opts = aiOptions(graph, pos, node.nodeId)
  const i = opts.findIndex(want)
  assert.ok(i >= 0, 'opsi yang dicari ada')
  return (i + 0.5) / opts.length
}

/** Menjalankan traffic dengan langkah STEP; gagal begitu dua kotak (AI–AI atau AI–pemain) bertumpuk. */
export const runChecked = (traffic, seconds, { player = FAR, until = () => false, onFrame = () => {} } = {}) => {
  for (let t = 0; t < seconds; t += STEP) {
    traffic.update(STEP, player, player)
    const boxes = player === FAR ? traffic.cars : [...traffic.cars, player]
    for (const [i, c] of boxes.entries()) {
      for (const o of boxes.slice(i + 1)) assert.equal(boxesOverlap(c, o), false, `${c.id ?? 'pemain'} dan ${o.id ?? 'pemain'} bertumpuk pada t = ${t.toFixed(2)} s`)
    }
    onFrame(t)
    if (until()) return t
  }
  return null
}

// --- Alat uji muncul/hilang (Task 5) ---------------------------------------------------

/** rng berbenih (mulberry32), salinan tests/map-traffic-junction.test.js, untuk pilihan acak yang bisa diulang. */
export const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
