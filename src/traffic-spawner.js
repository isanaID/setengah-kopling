// Muncul dan hilang mobil AI peta (peta nyata 3, Task 5; spec §5.5). Logika murni di atas DriveGraph; MapTraffic
// memakainya sebagai rules bawaan (spawnPoint, shouldDespawn, scatter).
// - Titik muncul: garis tengah jalan petak terindeks, 150–300 m dari pemain, ≥ 15 m dari mobil lain, tidak terlihat
//   (inView: ±max(60°, setengah sudut horizontal kamera) dari arah kamera dan ≤ 250 m), bukan potongan terlarang (R21, R22, ai-roads.js), tidak di dalam
//   simpang ≥ 3 lengan (≤ YIELD.insideM dari pusatnya) dan tidak kurang dari clearBeforeM sebelum simpang itu, supaya
//   mobil tidak muncul di tengah negosiasi memberi jalan (koreksi 2 brief Task 5).
// - Dibuang: > 350 m dari pemain; petaknya tidak terindeks lagi (juga saat terlihat, spec §5.5 butir keempat); diam
//   > 20 s, atau buntu (car.deadEnd, map-traffic.js) dan diam, hanya saat tidak terlihat.
// - Sebaran awal: ≤ 300 m dari pemain, ≥ 40 m darinya, ≥ 15 m satu sama lain, aturan jalan yang sama.
// Titik dicoba acak (rng suntikan) sepanjang total panjang jalan, dengan jumlah percobaan terbatas: kalau tidak ada
// yang lolos, hasilnya null atau sebaran yang lebih sedikit, tidak pernah loop tanpa batas.
// Arah: maju = (sin h, cos h) (drive-graph.js). Jalan oneway hanya dir 1 (drive-graph.js options: legal).
// Impor melingkar dengan map-traffic.js (DEFAULT_RULES-nya memakai fungsi di sini): fungsi diekspor sebagai deklarasi
// (terangkat saat modul ditautkan), dan konstanta map-traffic.js hanya dibaca di dalam fungsi.
import { aiForbidden } from './ai-roads.js'
import { YIELD } from './junction-yield.js'
import { BRAKE_MS2, STOP_MS, cruiseFor } from './map-traffic.js'
import { lanePoint } from './lane-geometry.js'
import { closedStopM } from './stop-line.js'

/**
 * minM–maxM: jarak titik muncul dari pemain; dropM: dibuang di luar ini; hiddenM, coneRad: kerucut pandang;
 * clearM: jarak bebas dari mobil lain; stuckS: diam selama ini lalu dibuang; startClearM: sebaran awal dari pemain (m, s, rad).
 */
export const SPAWN = Object.freeze({
  minM: 150, maxM: 300, dropM: 350, hiddenM: 250, coneRad: Math.PI / 3, clearM: 15, stuckS: 20, startClearM: 40,
})
/** Percobaan titik acak per panggilan spawnPoint (satu panggilan per frame paling banyak). */
const SPAWN_TRIES = 48
/** Percobaan per mobil untuk sebaran awal. */
const SCATTER_TRIES_PER_CAR = 40
/** Simpang ≥ 3 lengan dicari sejauh ini di depan titik muncul (m); clearBeforeM terbesar ±46 m. */
const LOOK_AHEAD_M = 60
/** nextNode melewati simpul < 0,5 m di depan s, jadi pencarian simpul di sekitar titik mulai sejauh ini di belakangnya (m). */
const NODE_BACKOFF_M = 1

const dist = (a, x, z) => Math.hypot(a.x - x, a.z - z)

/**
 * Titik (x, z) terlihat dari view: ≤ hiddenM darinya dan ≤ max(coneRad, view.halfRad) dari arah pandang view.h.
 * @param {{x: number, z: number, h: number, halfRad?: number}} view
 */
export function inView(view, x, z) {
  const dx = x - view.x
  const dz = z - view.z
  const d = Math.hypot(dx, dz)
  if (d > SPAWN.hiddenM) return false
  if (d === 0) return true
  // Kerucut paling sempit coneRad; kamera dengan FOV tinggi atau layar lebar memberi halfRad lebih lebar (QA T6 W1).
  const cone = Math.max(SPAWN.coneRad, view.halfRad ?? 0)
  return (dx * Math.sin(view.h) + dz * Math.cos(view.h)) / d >= Math.cos(cone)
}

/**
 * Jarak bebas sebelum simpang ≥ 3 lengan nodeId bagi mobil di pos (m): garis tertutup + jarak rem penuh dari
 * kecepatan jelajah jalannya + YIELD.nearM, jadi mobil yang muncul di luarnya belum masuk jendela tanya memberi jalan.
 */
export function clearBeforeM(graph, pos, nodeId) {
  const cruise = cruiseFor(graph.road(pos.tileKey, pos.road))
  return closedStopM(graph, pos, nodeId) + (cruise * cruise) / (2 * Math.abs(BRAKE_MS2)) + YIELD.nearM
}

/** Simpang ≥ 3 lengan di jalan pos yang pusatnya ≤ YIELD.insideM di depan atau di belakang pos. */
function insideJunction(graph, pos) {
  for (const dir of [1, -1]) {
    let at = { ...pos, dir, s: pos.s - dir * NODE_BACKOFF_M }
    for (;;) {
      const n = graph.nextNode(at)
      if (!n || Math.abs(n.s - pos.s) > YIELD.insideM) break
      if (n.arms >= 3) return true
      at = { ...at, s: n.s }
    }
  }
  return false
}

/**
 * Simpang ≥ 3 lengan berikutnya di arah tempuh pos, di jalan yang sama (simpul 2 lengan dilewati, tanpa handover,
 * sampai LOOK_AHEAD_M), lebih dekat dari clearBeforeM.
 */
function tooCloseAhead(graph, pos) {
  let at = pos
  for (;;) {
    const n = graph.nextNode(at)
    if (!n) return false
    const gap = (n.s - pos.s) * pos.dir
    if (gap > LOOK_AHEAD_M) return false
    if (n.arms >= 3) return gap < clearBeforeM(graph, pos, n.nodeId)
    at = { ...pos, s: n.s }
  }
}

/** Mobil AI boleh muncul di pos: bukan potongan terlarang, tidak di dalam atau tepat sebelum simpang. */
const roadAllows = (graph, pos) => !aiForbidden(graph, pos) && !insideJunction(graph, pos) && !tooCloseAhead(graph, pos)

/** Semua jalan petak terindeks dengan panjang kumulatifnya, untuk memilih titik merata per meter jalan. */
function roadPieces(graph) {
  const list = []
  let total = 0
  for (const tileKey of graph.indexedTiles()) {
    for (let road = 0, rec = graph.road(tileKey, 0); rec; rec = graph.road(tileKey, ++road)) {
      if (rec.length <= 0) continue
      total += rec.length
      list.push({ tileKey, road, rec, end: total })
    }
  }
  return { list, total }
}

/** Titik acak merata di sepanjang semua jalan; dir acak di jalan dua arah, 1 di jalan oneway. */
function randomPos(pieces, rng) {
  const at = rng() * pieces.total
  const p = pieces.list.find((q) => at < q.end) ?? pieces.list.at(-1)
  const s = Math.min(Math.max(at - (p.end - p.rec.length), 0), p.rec.length)
  const dir = p.rec.info.oneway === true || rng() < 0.5 ? 1 : -1
  return { tileKey: p.tileKey, road: p.road, dir, s }
}

/**
 * Titik muncul satu mobil baru, atau null kalau tidak ada petak terindeks atau tidak ada yang lolos dalam
 * SPAWN_TRIES percobaan.
 * @param {import('./drive-graph.js').DriveGraph} graph
 * @param {{x: number, z: number}} player
 * @param {{x: number, z: number, h: number, halfRad?: number}} view
 * @param {Array<{x: number, z: number}>} cars
 * @param {() => number} rng
 * @returns {import('./drive-graph.js').DrivePos|null}
 */
export function spawnPoint(graph, player, view, cars, rng) {
  if (!player) return null
  const pieces = roadPieces(graph)
  if (pieces.list.length === 0) return null
  for (let i = 0; i < SPAWN_TRIES; i++) {
    const pos = randomPos(pieces, rng)
    // Diperiksa di titik lajur tempat mobil benar-benar diletakkan (map-traffic.js #place), bukan di garis tengah.
    const { x, z } = lanePoint(graph.road(pos.tileKey, pos.road), pos.s, pos.dir)
    const d = dist(player, x, z)
    if (d < SPAWN.minM || d > SPAWN.maxM || inView(view, x, z)) continue
    if (cars.some((c) => dist(c, x, z) < SPAWN.clearM)) continue
    if (roadAllows(graph, pos)) return pos
  }
  return null
}

/**
 * Mobil dibuang: terlalu jauh, atau petaknya tidak terindeks lagi (keduanya juga saat terlihat), atau diam terlalu
 * lama atau buntu dan diam, saat tidak terlihat.
 * @param {{x: number, z: number, v: number, stillS: number, deadEnd: boolean, pos: {tileKey: string}}} car
 */
export function shouldDespawn(car, player, view, graph) {
  if (dist(player, car.x, car.z) > SPAWN.dropM) return true
  if (!graph.isIndexed(car.pos.tileKey)) return true
  const stuck = car.stillS > SPAWN.stuckS || (car.deadEnd === true && car.v < STOP_MS)
  return stuck && !inView(view, car.x, car.z)
}

/**
 * Sebaran awal sesi: sampai n titik ≤ maxM dari pemain, ≥ startClearM darinya dan ≥ clearM satu sama lain; lebih
 * sedikit kalau tidak cukup yang lolos dalam n · SCATTER_TRIES_PER_CAR percobaan. [] tanpa pemain.
 * @returns {import('./drive-graph.js').DrivePos[]}
 */
export function scatter(graph, player, n, rng) {
  if (!player || !(n > 0)) return []
  if (!Number.isFinite(n)) throw new TypeError(`scatter: jumlah mobil harus berhingga, dapat ${n}`)
  const pieces = roadPieces(graph)
  if (pieces.list.length === 0) return []
  const placed = []
  for (let i = 0; i < n * SCATTER_TRIES_PER_CAR && placed.length < n; i++) {
    const pos = randomPos(pieces, rng)
    const { x, z } = graph.pointAt(pos.tileKey, pos.road, pos.s)
    const d = dist(player, x, z)
    if (d < SPAWN.startClearM || d > SPAWN.maxM) continue
    if (placed.some((q) => dist(q.at, x, z) < SPAWN.clearM) || !roadAllows(graph, pos)) continue
    placed.push({ pos, at: { x, z } })
  }
  return placed.map((q) => q.pos)
}
