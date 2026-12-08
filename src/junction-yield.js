// Memberi jalan di simpang (peta nyata 3, Task 4; spec §5.3). Logika murni, tanpa three.js: MapTraffic
// mengumpulkan pesaing di sekitar simpul (≥ 3 lengan) dan bertanya apakah mobilnya harus menunggu.
// Urutan aturan:
// 1. Yang sudah di dalam zona simpang tidak menunggu siapa pun; yang di luar menunggu yang di dalam.
// 2. Pemain yang dihitung (di dalam, atau bergerak > playerMoveMs di lengan) selalu didahulukan (R12);
//    pemain tidak punya kelas dan tidak pernah dianggap menunggu, jadi pemecah deadlock tidak berlaku.
// 3. Anti-deadlock: kalau mobil ini dan semua pesaingnya sudah menunggu > deadlockS, hanya id terkecil jalan.
// 4. Jalan berkelas lebih besar didahulukan (R11: ROAD_WIDTH kelas OSM); sesama kelas, yang datang dari kanan.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h). Lawan dari kanan: sin(lawan.h − kita.h) > 0.
import { ROAD_WIDTH } from '../vendor/peta-inti/roads.js'

/**
 * nearM: pesaing dihitung sejauh ini dari simpul (m); deadlockS: tunggu sebelum pemecah seri (s);
 * playerMoveMs: pemain di lengan dihitung di atas kecepatan ini (m/s); insideM: pemain sedekat ini ke
 * pusat simpul ada di dalam zona (m, R12).
 */
export const YIELD = Object.freeze({ nearM: 15, deadlockS: 4, playerMoveMs: 0.5, insideM: 8 })

/** Lebar cadangan kelas tak dikenal, sama dengan FALLBACK_WIDTH_M roads.js (tidak diekspor di sana). */
const FALLBACK_RANK = 5
/**
 * "Dari kanan" = arah datang lawan 30°–150° ke kanan dari arah kita. Di luar rentang itu lawan searah
 * atau berpapasan (sama dengan ambang R6 di map-traffic.js) dan tidak memotong jalan kita dari kanan.
 */
const FROM_RIGHT_MIN_SIN = Math.sin(Math.PI / 6)

/** R11: kelas jalan untuk memberi jalan = ROAD_WIDTH kelas OSM, bukan lebar tag jalan. */
export const yieldRank = (kind) => (Object.hasOwn(ROAD_WIDTH, kind) ? ROAD_WIDTH[kind] : FALLBACK_RANK)

const counts = (r) => !r.isPlayer || r.inside || r.speed > YIELD.playerMoveMs
const fromRight = (me, r) => Math.sin(r.approachH - me.approachH) > FROM_RIGHT_MIN_SIN
const outranks = (me, r) => r.rank > me.rank || (r.rank === me.rank && fromRight(me, r))
const isDeadlock = (me, rivals) =>
  me.waitedS > YIELD.deadlockS && rivals.every((r) => r.waitedS > YIELD.deadlockS)

/**
 * @typedef {{id: number, rank: number, approachH: number, inside: boolean, waitedS: number}} YieldCar
 * @typedef {YieldCar & {isPlayer: boolean, speed: number}} YieldRival
 * @param {YieldCar} me mobil AI yang mendekati simpul
 * @param {YieldRival[]} rivals semua yang ada di zona simpang atau ≤ nearM di lengan lain (tanpa me)
 * @returns {boolean} true kalau me harus menunggu di garis berhenti
 */
export function mustYield(me, rivals) {
  if (me.inside) return false
  const counted = rivals.filter(counts)
  if (counted.some((r) => r.inside || r.isPlayer)) return true
  if (counted.length === 0) return false
  if (isDeadlock(me, counted)) return counted.some((r) => r.id < me.id)
  return counted.some((r) => outranks(me, r))
}
