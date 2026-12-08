// Memberi jalan di simpang (peta nyata 3, Task 4; spec §5.3). Logika murni, tanpa three.js: MapTraffic
// mengumpulkan pesaing di sekitar simpul (≥ 3 lengan) dan bertanya apakah mobilnya harus menunggu.
// Urutan aturan:
// 1. Yang sudah di dalam zona simpang tidak menunggu siapa pun; yang di luar menunggu yang di dalam kalau
//    lintasannya memotong lintasan kita (crosses; tanpa crosses dianggap memotong). Yang di dalam tanpa potongan
//    tidak dihitung sama sekali, jadi arus yang tidak bersilangan jalan bersamaan.
// 2. Pemain yang dihitung (di dalam, atau bergerak > playerMoveMs di lengan) selalu didahulukan (R12);
//    pemain tidak punya kelas dan tidak pernah dianggap menunggu, jadi pemecah deadlock tidak berlaku.
// 3. Anti-deadlock: kalau mobil ini dan semua pesaingnya sudah menunggu > deadlockS, mobil menunggu hanya pesaing
//    ber-id lebih kecil yang lintasannya memotong; yang tidak bersilangan jalan bersamaan.
// 4. Jalan berkelas lebih besar didahulukan (R11: ROAD_WIDTH kelas OSM); sesama kelas, yang datang dari kanan.
// 5. R17 (sesama kelas, lalu lintas kiri): yang belok kanan memotong lajur lawan dari depan, jadi ia menunggu
//    lawan yang lurus atau belok kiri; dua yang sama-sama belok kanan: id terkecil jalan.
// R30 (late): mobil yang sudah berkomitmen (tidak bisa berhenti sebelum garis) tanpa pernah bertanya di simpul ini
// tetap bertanya. Pesaingnya menganggapnya di dalam zona, jadi ia hanya menunggu yang di dalam zona (AI yang
// lintasannya memotong, pemain di dalam); dari dua mobil late yang saling di dalam, id terkecil jalan.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h). Lawan dari kanan: sin(lawan.h − kita.h) > sin 30°.
// turn: beda arah keluar − arah datang, + = kiri (drive-graph.js); tanpa turn dianggap lurus.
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
/** Berpapasan = arah datang berbeda lebih dari 150° (ambang R6). */
const ONCOMING_MIN_RAD = (5 * Math.PI) / 6
/** Belok kanan = turn di bawah −30°. */
const RIGHT_TURN_RAD = -Math.PI / 6

/** R11: kelas jalan untuk memberi jalan = ROAD_WIDTH kelas OSM, bukan lebar tag jalan. */
export const yieldRank = (kind) => (Object.hasOwn(ROAD_WIDTH, kind) ? ROAD_WIDTH[kind] : FALLBACK_RANK)

const counts = (r) => !r.isPlayer || r.inside || r.speed > YIELD.playerMoveMs
/** crosses false = lintasan pesaing tidak menyentuh lintasan kita; tanpa nilai dianggap memotong. */
const crosses = (r) => r.crosses !== false
const relevant = (r) => counts(r) && !(r.inside && !crosses(r))
const fromRight = (me, r) => Math.sin(r.approachH - me.approachH) > FROM_RIGHT_MIN_SIN
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const oncoming = (me, r) => Math.abs(wrapAngle(r.approachH - me.approachH)) > ONCOMING_MIN_RAD
const turnsRight = (c) => (c.turn ?? 0) < RIGHT_TURN_RAD
/** R17: me belok kanan memotong lajur r yang datang dari depan; sesama belok kanan, id terkecil jalan. */
const crossesOncoming = (me, r) =>
  turnsRight(me) && oncoming(me, r) && (!turnsRight(r) || r.id < me.id)
const outranks = (me, r) =>
  r.rank > me.rank || (r.rank === me.rank && (fromRight(me, r) || crossesOncoming(me, r)))
const isDeadlock = (me, rivals) =>
  me.waitedS > YIELD.deadlockS && rivals.every((r) => r.waitedS > YIELD.deadlockS)

/**
 * @typedef {{id: number, rank: number, approachH: number, inside: boolean, waitedS: number, turn?: number,
 *   late?: boolean}} YieldCar late: berkomitmen tanpa pernah bertanya di simpul ini (R30)
 * @typedef {YieldCar & {isPlayer: boolean, speed: number, crosses?: boolean}} YieldRival
 * @param {YieldCar} me mobil AI yang mendekati simpul
 * @param {YieldRival[]} rivals semua yang ada di zona simpang atau ≤ nearM di lengan lain (tanpa me)
 * @returns {boolean} true kalau me harus menunggu di garis berhenti
 */
export function mustYield(me, rivals) {
  if (me.inside) return false
  const counted = rivals.filter(relevant)
  if (me.late) return counted.some((r) => r.inside && !(r.late && r.id > me.id))
  if (counted.some((r) => r.inside || r.isPlayer)) return true
  if (counted.length === 0) return false
  if (isDeadlock(me, counted)) return counted.some((r) => r.id < me.id && crosses(r))
  return counted.some((r) => outranks(me, r))
}
