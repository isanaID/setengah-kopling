// Garis berhenti memberi jalan per lengan simpang (peta nyata 3, Task 4 fix 2, R23). Logika murni, tanpa three.js.
// Rumus tertutup (yieldStopM: moncong di luar badan jalan terlebar) cukup di simpang siku, tetapi di simpang
// miring moncong mobil yang menunggu masuk ke lintasan mobil lengan lain. Garis per lengan = nilai terkecil
// ≥ rumus tertutup tempat kotak mobil yang menunggu (kotak konflik lane-geometry.js) tidak menyentuh lintasan belok
// mana pun dari lengan lain. Dicari mundur per STOP_STEP_M sampai MAX_STOP_M atau ruang jalan masuk.
// Fix 3: R29: lintasan belok dibangun dengan rIn = rOut = rumus tertutup lengannya, bukan dengan garisnya, jadi
// lintasan tidak bergantung pada garis dan satu putaran cukup (tanpa titik tetap). R31: terhadap lintasan di lajur
// seberang jalan lengan itu sendiri (mobil yang belok masuk dan menjauhi simpul) kotaknya ukuran mobil, tanpa
// kelonggaran; clearStop memeriksa batasnya dan menandai garis yang tidak bebas. Hasilnya disimpan per simpul dan
// lengan, di peta yang dikunci DriveRoad: indeks petak yang dibangun ulang memberi DriveRoad baru dan menghitung ulang.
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

/** Rumus tertutup: pusat mobil sejauh ini sebelum simpul membuat moncongnya di luar jalan terlebar (m). */
export const yieldStopM = (widestM) => Math.max(END_STOP_M, widestM / 2 + CAR.length / 2 + YIELD_CLEAR_M)

/**
 * Rumus tertutup bagi mobil yang tiba lewat pos di simpul nodeId: jalan keluar terlebar tanpa putar balik (m).
 * Juga panjang terjauh lintasan belok di simpul itu (R29).
 * @param {import('./drive-graph.js').DriveGraph} graph
 * @param {{tileKey: string, road: number, dir: 1|-1, s: number}} pos
 * @param {string} nodeId
 * @returns {number}
 */
export function closedStopM(graph, pos, nodeId) {
  const widths = graph.options(pos, nodeId).filter((o) => !isReversal(pos, o)).map((o) => graph.road(o.tileKey, o.road)?.width ?? 0)
  return yieldStopM(Math.max(0, ...widths))
}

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
    out.push({ rec, pos, base: closedStopM(graph, pos, nodeId), room: roomBefore(graph, pos, rec) })
  }
  return out
}

/** Panjang jalan masuk sebelum simpul sampai simpul sebelumnya atau awal jalan (m). */
function roomBefore(graph, pos, rec) {
  const { behind } = graph.pieceEnds({ ...pos, s: pos.s - pos.dir * STOP_STEP_M })
  if (behind) return Math.abs(pos.s - behind.s)
  return pos.dir === 1 ? pos.s : rec.length - pos.s
}

/** R29: lintasan belok semua lanjutan AI lengan a, sepanjang rumus tertutupnya di kedua sisi; exit = opsinya. */
function armPaths(graph, a, nodeId) {
  const entry = { rec: a.rec, dir: a.pos.dir }
  return aiOptions(graph, a.pos, nodeId).flatMap((o) => {
    const c = buildCorner(graph, entry, { ...o, at: a.pos.s }, a.base, a.base)
    return c ? [{ path: c.path, exit: o }] : []
  })
}

/** R31: opsi o masuk ke lajur seberang jalan lengan a, menjauhi simpul. */
const intoOppositeLane = (o, a) => o.tileKey === a.pos.tileKey && o.road === a.pos.road && o.dir === -a.pos.dir

/**
 * Garis lengan a: yang terkecil ≥ rumus tertutup tempat kotak mobil yang menunggu tidak menyentuh lintasan mana pun.
 * Kotak konflik (kelonggaran CONFLICT_MARGIN_M) terhadap lintasan biasa, kotak mobil terhadap lintasan di lajur
 * seberang jalan sendiri (R31). R31: tanpa garis bebas sampai MAX_STOP_M atau ruang jalan masuk, hasilnya garis
 * terjauh yang muat di ruang itu (bisa lebih dekat dari rumus tertutup kalau ruangnya pendek), dengan clear = apakah
 * kotak di garis itu bebas.
 * @param {{rec: object, pos: {tileKey: string, road: number, dir: 1|-1, s: number}, base: number, room: number}} a
 *   lengan; pos.s = s simpul di jalan lengan
 * @param {Array<{path: import('./turn-path.js').TurnPath, oppositeLane: boolean}>} paths lintasan lengan lain
 * @returns {{stop: number, clear: boolean}}
 */
export function clearStop(a, paths) {
  const fit = Math.max(0, Math.min(MAX_STOP_M, a.room))
  const touches = (m) => {
    const box = lanePoint(a.rec, a.pos.s - a.pos.dir * m, a.pos.dir)
    return paths.some(({ path, oppositeLane }) => (oppositeLane
      ? poseTouchesPath(box, path, CAR.length / 2, CAR.width / 2)
      : poseTouchesPath(box, path, CONFLICT_HL, CONFLICT_HW)))
  }
  for (let m = a.base; m < fit; m += STOP_STEP_M) if (!touches(m)) return { stop: m, clear: true }
  return { stop: fit, clear: !touches(fit) }
}

/** Garis berhenti semua lengan simpul, masing-masing terhadap lintasan lengan lain (satu putaran, R29). */
function solveNode(graph, tileKey, nodeId) {
  const arms = arrivals(graph, tileKey, nodeId)
  const paths = arms.map((a) => armPaths(graph, a, nodeId))
  return arms.map((a, i) => {
    const others = paths.filter((_, j) => j !== i).flat().map(({ path, exit }) => ({ path, oppositeLane: intoOppositeLane(exit, a) }))
    return { a, stop: clearStop(a, others).stop }
  })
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
  return closedStopM(graph, pos, node.nodeId)
}
