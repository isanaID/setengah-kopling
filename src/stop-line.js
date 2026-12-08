// Garis berhenti memberi jalan per lengan simpang (peta nyata 3, Task 4 fix 2, R23). Logika murni, tanpa three.js.
// Rumus tertutup (yieldStopM: moncong di luar badan jalan terlebar) cukup di simpang siku, tetapi di simpang
// miring moncong mobil yang menunggu masuk ke lintasan mobil lengan lain. Garis per lengan = nilai terkecil
// ≥ rumus tertutup tempat kotak mobil yang menunggu (sampel 0 lintasan beloknya sendiri, kotak konflik
// lane-geometry.js) tidak menyentuh lintasan belok mana pun dari lengan lain. Dicari mundur per STOP_STEP_M
// sampai MAX_STOP_M atau ruang jalan masuk. Lintasan lengan lain bergantung pada garisnya sendiri, jadi dihitung
// berulang: tiap putaran mencari lagi dari rumus tertutup terhadap lintasan putaran sebelumnya sampai tidak berubah
// (garis terkecil). Kalau tidak tetap, pencarian hanya maju dari garis terakhir sampai tetap: aman, mungkin bukan
// yang terkecil. Hasilnya disimpan per simpul dan lengan, di peta yang dikunci DriveRoad: indeks petak yang
// dibangun ulang memberi DriveRoad baru dan menghitungnya ulang.
import { aiOptions, isReversal } from './ai-roads.js'
import { CAR } from './car.js'
import { CONFLICT_HL, CONFLICT_HW, buildCorner, lanePoint } from './lane-geometry.js'
import { poseTouchesPath } from './turn-path.js'

/** Mobil tanpa lanjutan berhenti sejauh ini sebelum simpul atau ujung jalan (m); juga garis terdekat. */
export const END_STOP_M = 3
/** Jarak bebas antara moncong mobil yang menunggu dan tepi jalan yang dipotongnya (m). */
const YIELD_CLEAR_M = 0.5
/** Batas garis berhenti (m sebelum pusat simpul). */
const MAX_STOP_M = 25
/** Langkah pencarian garis berhenti (m). */
const STOP_STEP_M = 0.25
/** Putaran terbanyak pencarian dari rumus tertutup, lalu pencarian maju, sampai garis semua lengan tetap. */
const MAX_ROUNDS = 6
const MAX_FORWARD_ROUNDS = 100

/** Rumus tertutup: pusat mobil sejauh ini sebelum simpul membuat moncongnya di luar jalan terlebar (m). */
export const yieldStopM = (widestM) => Math.max(END_STOP_M, widestM / 2 + CAR.length / 2 + YIELD_CLEAR_M)

const keyOf = (nodeId, dir, s) => `${nodeId}:${dir}:${s}`
/** DriveRoad → (simpul + arah + s → garis berhenti). */
const cache = new WeakMap()

/** Lengan tempat mobil bisa tiba di simpul (tidak melawan oneway), dengan rumus tertutupnya. */
function arrivals(graph, tileKey, nodeId) {
  const out = []
  for (const arm of graph.nodeArms(tileKey, nodeId)) {
    const rec = graph.road(tileKey, arm.road)
    const dir = -arm.dir
    if (!rec || (rec.info.oneway === true && dir !== 1)) continue
    const pos = { tileKey, road: arm.road, dir, s: arm.s }
    const widths = graph.options(pos, nodeId).filter((o) => !isReversal(pos, o)).map((o) => graph.road(o.tileKey, o.road)?.width ?? 0)
    out.push({ rec, pos, base: yieldStopM(Math.max(0, ...widths)), room: roomBefore(graph, pos, rec) })
  }
  return out
}

/** Panjang jalan masuk sebelum simpul sampai simpul sebelumnya atau awal jalan (m). */
function roomBefore(graph, pos, rec) {
  const { behind } = graph.pieceEnds({ ...pos, s: pos.s - pos.dir * STOP_STEP_M })
  if (behind) return Math.abs(pos.s - behind.s)
  return pos.dir === 1 ? pos.s : rec.length - pos.s
}

/** Lintasan belok semua lanjutan AI lengan a dengan garis berhentinya stop. */
function armPaths(graph, a, nodeId, stop) {
  const entry = { rec: a.rec, dir: a.pos.dir }
  return aiOptions(graph, a.pos, nodeId)
    .map((o) => buildCorner(graph, entry, { ...o, at: a.pos.s }, stop, stop))
    .filter(Boolean)
    .map((c) => c.path)
}

/** Garis terjauh lengan a: MAX_STOP_M atau ruang jalan masuk, tidak lebih dekat dari rumus tertutup. */
const limitOf = (a) => Math.max(a.base, Math.min(MAX_STOP_M, a.room))

/** Garis terkecil ≥ from untuk lengan a yang kotaknya tidak menyentuh lintasan mana pun di paths. */
function clearStop(a, paths, from) {
  const limit = Math.max(from, limitOf(a))
  for (let s = from; s < limit; s += STOP_STEP_M) {
    const box = lanePoint(a.rec, a.pos.s - a.pos.dir * s, a.pos.dir)
    if (!paths.some((p) => poseTouchesPath(box, p, CONFLICT_HL, CONFLICT_HW))) return s
  }
  return limit
}

/** Satu putaran: garis tiap lengan dari from[i], terhadap lintasan lengan lain dengan garis stops. */
function sweep(graph, arms, nodeId, stops, from) {
  const paths = arms.map((a, i) => armPaths(graph, a, nodeId, stops[i]))
  return arms.map((a, i) => clearStop(a, paths.filter((_, j) => j !== i).flat(), from[i]))
}

/** Putaran sampai garis tetap; null kalau tidak tetap dalam rounds putaran. */
function settle(graph, arms, nodeId, start, rounds, fromOf) {
  let stops = start
  for (let round = 0; round < rounds; round++) {
    const next = sweep(graph, arms, nodeId, stops, fromOf(stops))
    if (next.every((s, i) => s === stops[i])) return stops
    stops = next
  }
  return null
}

/** Garis berhenti semua lengan simpul: terkecil kalau pencarian dari rumus tertutup tetap, kalau tidak yang aman. */
function solveNode(graph, tileKey, nodeId) {
  const arms = arrivals(graph, tileKey, nodeId)
  const bases = arms.map((a) => a.base)
  const smallest = settle(graph, arms, nodeId, bases, MAX_ROUNDS, () => bases)
  const stops = smallest
    ?? settle(graph, arms, nodeId, bases, MAX_FORWARD_ROUNDS, (now) => now)
    ?? arms.map(limitOf)
  return arms.map((a, i) => ({ a, stop: stops[i] }))
}

/**
 * Garis berhenti (m sebelum pusat simpul, untuk pusat mobil) bagi mobil yang tiba lewat pos di simpul node.
 * Lengan yang tidak dikenal simpul (mis. melawan oneway) memakai rumus tertutup atas lanjutannya.
 * @param {import('./drive-graph.js').DriveGraph} graph
 * @param {{tileKey: string, road: number, dir: 1|-1, s: number}} pos
 * @param {{nodeId: string, s: number}} node
 * @returns {number}
 */
export function stopLine(graph, pos, node) {
  const rec = graph.road(pos.tileKey, pos.road)
  const key = keyOf(node.nodeId, pos.dir, node.s)
  const hit = rec && cache.get(rec)?.get(key)
  if (hit !== undefined) return hit
  for (const { a, stop } of solveNode(graph, pos.tileKey, node.nodeId)) {
    if (!cache.has(a.rec)) cache.set(a.rec, new Map())
    cache.get(a.rec).set(keyOf(node.nodeId, a.pos.dir, a.pos.s), stop)
  }
  const solved = rec && cache.get(rec)?.get(key)
  if (solved !== undefined) return solved
  const widths = graph.options(pos, node.nodeId).filter((o) => !isReversal(pos, o)).map((o) => graph.road(o.tileKey, o.road)?.width ?? 0)
  return yieldStopM(Math.max(0, ...widths))
}
