// Potongan jalan yang tidak boleh dilalui mobil AI (peta nyata 3, Task 4 fix 2; keputusan owner R21 dan R22).
// Logika murni di atas DriveGraph, dipakai MapTraffic#choose dan spawner Task 5.
// - R21 sempit: jalan dua arah yang lebarnya < dua lebar mobil (pusat kedua lajur kurang dari satu lebar mobil
//   terpisah). Jalan oneway tidak kena. Lebarnya rec.width, nilai yang sama dengan laneOffset di map-traffic.js.
// - R22 tajam: lengan yang arah keluarnya dari simpul kurang dari SHARP_RAD dari lengan lain di simpul yang sama.
//   Potongan jalan (di antara dua simpul berurutan) terlarang kalau ia lengan tajam di salah satu simpul ujungnya.
// - R22a (owner): dari pasangan lengan tajam hanya lengan berkelas lebih kecil (yieldRank, R11) yang terlarang;
//   kelas sama: keduanya. Jalan utama di pertemuan ramp tetap boleh.
import { CAR } from './car.js'
import { yieldRank } from './junction-yield.js'

/** Jalan dua arah yang lebih sempit dari ini (m) terlarang (R21). */
export const NARROW_TWO_WAY_M = 2 * CAR.width
/** Lengan yang arahnya lebih dekat dari ini (rad, 30°) ke lengan lain di simpul yang sama tajam (R22). */
export const SHARP_RAD = Math.PI / 6

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))

/** R21: jalan dua arah yang terlalu sempit untuk dua lajur. */
const isNarrow = (rec) => rec.info.oneway !== true && rec.width < NARROW_TWO_WAY_M

/**
 * R22: lengan (road, dir) yang meninggalkan simpul end (s = end.s di road) arahnya < SHARP_RAD dari lengan lain.
 * Lengan yang tidak ditemukan di simpul (data tidak cocok) tidak dianggap tajam.
 */
function isSharpArm(graph, tileKey, road, dir, end) {
  if (!end) return false
  const arms = graph.nodeArms(tileKey, end.nodeId)
  const mine = arms.find((a) => a.road === road && a.dir === dir && a.s === end.s)
  if (!mine) return false
  const rankOf = (a) => yieldRank(graph.road(tileKey, a.road)?.info.kind)
  const myRank = rankOf(mine)
  // R22a: hanya lengan yang kelasnya tidak lebih besar dari lengan tajam pasangannya yang terlarang.
  return arms.some((a) => a !== mine && Math.abs(wrapAngle(a.h - mine.h)) < SHARP_RAD && rankOf(a) >= myRank)
}

/**
 * Mobil AI tidak boleh berada di potongan jalan pos (R21, R22). Berlaku untuk DrivePos mana pun, juga posisi opsi
 * tepat di simpul (yang dinilai potongan di depannya). Jalan yang tidak terindeks: false.
 * @param {import('./drive-graph.js').DriveGraph} graph
 * @param {{tileKey: string, road: number, dir: 1|-1, s: number}} pos
 * @returns {boolean}
 */
export function aiForbidden(graph, pos) {
  const rec = graph.road(pos.tileKey, pos.road)
  if (!rec) return false
  if (isNarrow(rec)) return true
  const { behind, ahead } = graph.pieceEnds(pos)
  return isSharpArm(graph, pos.tileKey, pos.road, pos.dir, behind) || isSharpArm(graph, pos.tileKey, pos.road, -pos.dir, ahead)
}

/** R5: lengan yang membalik ke jalan asal (jalan sama, arah dibalik). */
export const isReversal = (pos, o) => o.tileKey === pos.tileKey && o.road === pos.road && o.dir === -pos.dir

/**
 * Lanjutan yang boleh diambil mobil AI yang tiba lewat pos di simpul nodeId: graph.options tanpa lengan balik
 * (R5) dan tanpa potongan terlarang (R21, R22). Kosong = buntu: mobil berhenti sebelum simpul.
 * @param {import('./drive-graph.js').DriveGraph} graph
 * @param {{tileKey: string, road: number, dir: 1|-1, s: number}} pos
 * @param {string} nodeId
 */
export function aiOptions(graph, pos, nodeId) {
  return graph.options(pos, nodeId).filter((o) => !isReversal(pos, o) && !aiForbidden(graph, o))
}
