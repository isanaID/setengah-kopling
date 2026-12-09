// Jaga jarak mobil AI di jalan OSM (peta nyata 3; dipindah dari map-traffic.js di Task 10 supaya berkas itu tetap di
// bawah 800 baris). Logika murni: batas kecepatan dari penghalang di depan (pemain dan AI lain).
// - Lajur lurus (followLimit): kerucut traffic.js (FOLLOW); AI di potongan rute diukur sepanjang jalan (R28); pemain
//   juga sepanjang garis lajur rute (T10, final QA F1), jadi pemain sesudah tikungan terlihat sejak jauh.
// - Lintasan belok (cornerFollowLimit): sepanjang lintasan, lalu kerucut lurus dari ujungnya; pemain juga sepanjang
//   lajur jalan keluar (T10).
// - AI yang berpapasan di lajur seberang bukan penghalang (R6); pemain selalu penghalang, juga saat melawan arah.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h).
import { CAR } from './car.js'
import { lanePoint } from './lane-geometry.js'
import { SEGMENTS, poseAlong, sampleIndex } from './turn-path.js'

/** Kerucut jaga jarak, salinan nilai traffic.js:89: sejauh aheadM ke depan, |lateral| < halfWidthM. */
export const FOLLOW = Object.freeze({ aheadM: 25, halfWidthM: 2.2, stopGapM: 6.5 })
/** Gain jaga jarak, salinan traffic.js:93: batas = (jarak − stopGapM) · gain (m/s). */
const FOLLOW_GAIN = 0.7
/** R6: AI yang arahnya berbeda lebih dari π − ini (rad, 30°) dan ada di kanan dianggap berpapasan. */
const ONCOMING_RAD = Math.PI / 6
/** T10: langkah sapuan garis lajur saat mencari pemain di rute (m garis tengah). */
const SWEEP_STEP_M = 1

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/**
 * R6: AI yang berpapasan di lajur seberang: menghadap kira-kira berlawanan (lebih dari 150° beda arah)
 * dan berada di kanan mobil (lalu lintas kiri). Di jalan dua arah yang setengah lebarnya < halfWidthM ia
 * masuk kerucut, padahal tidak menghalangi. AI lain (juga yang melintas 90–150°) tetap penghalang.
 */
export function isOncomingOnRight(car, o, rx, rz) {
  const left = rx * Math.cos(car.h) - rz * Math.sin(car.h)
  return o.isAi && Math.cos(o.h - car.h) < -Math.cos(ONCOMING_RAD) && left < 0
}

/**
 * R6 diukur dari garis lajur kita di s-nya (R28): AI yang berpapasan dan pusatnya lebih dari setengah lebar mobil
 * di kanan garis itu. Di lajur seberang ia 2·laneOffset ≥ CAR.width di kanan (R21: jalan dua arah ≥ 2 lebar mobil);
 * yang pusatnya di garis lajur kita berhadapan di lajur kita. Tanpa ambang ini tandanya ditentukan pembulatan.
 */
function isOncomingInOtherLane(lane, o, rx, rz) {
  const left = rx * Math.cos(lane.h) - rz * Math.sin(lane.h)
  return o.isAi && Math.cos(o.h - lane.h) < -Math.cos(ONCOMING_RAD) && left < -CAR.width / 2
}

/** Kerucut lurus traffic.js:84-90: jarak ke o sepanjang moncong; Infinity kalau di luar kerucut atau R6. */
function coneAhead(car, o) {
  const rx = o.x - car.x
  const rz = o.z - car.z
  const along = rx * Math.sin(car.h) + rz * Math.cos(car.h)
  const lat = Math.abs(rx * Math.cos(car.h) - rz * Math.sin(car.h))
  return along <= 0 || lat >= FOLLOW.halfWidthM || isOncomingOnRight(car, o, rx, rz) ? Infinity : along
}

/**
 * R28: jarak sepanjang jalan ke AI o yang berada di potongan rute kita: jalan sekarang di depan kita sampai simpul
 * lanjutan (span), lalu jalan lanjutan dari simpul. Lateral diukur dari pose lajur kita di s-nya, jadi tikungan dan
 * titik patah tidak membelokkan ukurannya. Jaraknya tidak lebih dari jarak lurus antar pusat mobil: di lajur sisi
 * dalam tikungan 78° jalan 6,5 m jarak s garis tengah 6,7 m hanya ±4 m di lajur, dan kotaknya bersentuhan; pusat
 * yang ≥ stopGapM terpisah tidak bisa bersentuhan (jumlah jari-jari luar kedua kotak 4,66 m).
 * Infinity kalau o di belakang kita di jalan ini, di luar lajur kita, atau berpapasan (R6); undefined kalau o
 * tidak di potongan rute (kerucut lurus yang menilai).
 * @param {Array<{own: boolean, rec: object, tileKey: string, road: number, dir: 1|-1, s: number, from: number,
 *   span: number}>} legs jalan sekarang (own, dari s mobil) lalu jalan lanjutan (dari s simpul, from m di depan)
 */
function laneRouteAhead(car, legs, o) {
  const p = o.pos
  for (const leg of legs) {
    if (p.tileKey !== leg.tileKey || p.road !== leg.road) continue
    const past = (p.s - leg.s) * leg.dir
    if (past > leg.span) continue
    if (past <= 0) {
      if (leg.own) return Infinity
      continue
    }
    const lp = lanePoint(leg.rec, p.s, leg.dir)
    const rx = o.x - lp.x
    const rz = o.z - lp.z
    const lat = Math.abs(rx * Math.cos(lp.h) - rz * Math.sin(lp.h))
    if (lat >= FOLLOW.halfWidthM || isOncomingInOtherLane(lp, o, rx, rz)) return Infinity
    return Math.min(leg.from + past, Math.hypot(o.x - car.x, o.z - car.z))
  }
  return undefined
}

/**
 * T10 (final QA F1): jarak sepanjang lajur rute kita (legs R28) ke titik (x, z) pemain, yang tidak punya pos. Garis
 * lajur tiap leg disapu tiap SWEEP_STEP_M; jaraknya d0 ditambah jumlah tali busur antar titik lajur, mulai dari
 * start (pusat mobil, atau ujung lintasan belok yang d0 m di depan). Pemain dihitung di titik lajur p kalau
 * |lateral| < halfWidthM dari p (aturan lateral R28) dan sepanjang arah p tidak lebih dari satu langkah. Infinity
 * kalau tidak ketemu dalam FOLLOW.aheadM atau di belakang start. Pemain yang lebih jauh dari itu + halfWidthM + satu
 * langkah lurus dari start tidak mungkin ketemu (tali busur ≤ busur), jadi hanya mobil di dekat pemain yang menyapu
 * (≤ ~26 titik lajur).
 * @param {{x: number, z: number}} start
 * @param {Array<{rec: object, dir: 1|-1, s: number, span: number}>} legs
 */
export function playerLaneAhead(start, legs, x, z, d0 = 0) {
  if (Math.hypot(x - start.x, z - start.z) >= FOLLOW.aheadM - d0 + FOLLOW.halfWidthM + SWEEP_STEP_M) return Infinity
  let prev = start
  let d = d0
  for (const leg of legs) {
    const s0 = clamp(leg.s, 0, leg.rec.length)
    const end = clamp(s0 + leg.dir * leg.span, 0, leg.rec.length)
    const n = Math.ceil(Math.abs(end - s0) / SWEEP_STEP_M)
    for (let i = 0; i <= n; i++) {
      const p = lanePoint(leg.rec, i === n ? end : s0 + leg.dir * i * SWEEP_STEP_M, leg.dir)
      d += Math.hypot(p.x - prev.x, p.z - prev.z)
      if (d >= FOLLOW.aheadM) return Infinity
      prev = p
      const rx = x - p.x
      const rz = z - p.z
      const along = rx * Math.sin(p.h) + rz * Math.cos(p.h)
      const lat = Math.abs(rx * Math.cos(p.h) - rz * Math.sin(p.h))
      if (lat < FOLLOW.halfWidthM && Math.abs(along) <= SWEEP_STEP_M && d + along > d0) return d + along
    }
  }
  return Infinity
}

/**
 * Batas kecepatan jaga jarak (traffic.js:84-90). Pemain selalu penghalang, juga saat melawan arah (spec §5.2);
 * AI juga, kecuali yang berpapasan di lajur seberang (R6). AI di potongan rute diukur sepanjang jalan (R28),
 * sisanya (mobil melintas, AI di luar rute) dengan kerucut lurus. Pemain: yang lebih dekat dari kerucut lurus dan
 * jarak sepanjang lajur rute (T10), jadi pemain sesudah tikungan terlihat sejak jauh.
 */
export function followLimit(car, obstacles, legs) {
  let limit = Infinity
  for (const o of obstacles) {
    if (o.ref === car) continue
    const onRoute = o.isAi ? laneRouteAhead(car, legs, o) : undefined
    const cone = onRoute === undefined ? coneAhead(car, o) : onRoute
    const ahead = o.isAi ? cone : Math.min(cone, playerLaneAhead(car, legs, o.x, o.z))
    if (ahead >= FOLLOW.aheadM) continue
    limit = Math.min(limit, Math.max(0, (ahead - FOLLOW.stopGapM) * FOLLOW_GAIN))
  }
  return limit
}

/**
 * Jarak di rute depan (sisa lintasan belok dari panjang busur done, lalu lurus dari ujungnya) sampai penghalang o
 * berada ≤ halfWidthM dari rute; null kalau tidak di rute atau berpapasan di lajur seberang (R6).
 */
function routeAhead(path, done, end, o) {
  for (let j = sampleIndex(path, done / path.length) + 1; j <= SEGMENTS; j++) {
    const rx = o.x - path.xz[2 * j]
    const rz = o.z - path.xz[2 * j + 1]
    const near = Math.hypot(rx, rz) < FOLLOW.halfWidthM
    if (near) return isOncomingOnRight({ h: path.hs[j] }, o, rx, rz) ? null : path.cum[j] - done
  }
  const rx = o.x - end.x
  const rz = o.z - end.z
  const along = rx * Math.sin(end.h) + rz * Math.cos(end.h)
  const lat = Math.abs(rx * Math.cos(end.h) - rz * Math.sin(end.h))
  if (along < 0 || lat >= FOLLOW.halfWidthM || isOncomingOnRight(end, o, rx, rz)) return null
  return path.length - done + along
}

/**
 * Jaga jarak di lintasan belok: kerucut lurus menunjuk ke luar tikungan dan menangkap mobil yang menunggu di
 * garis lengan lain (C1), jadi jaraknya diukur sepanjang rute, bukan sepanjang arah moncong. Pemain juga diukur
 * sepanjang lajur jalan keluar dari ujung lintasan (exitLegs, T10), jadi jalan keluar yang melengkung tidak
 * menyembunyikannya.
 */
export function cornerFollowLimit(car, { corner, f }, obstacles, exitLegs) {
  const done = f * corner.path.length
  const end = poseAlong(corner.path, 1)
  let limit = Infinity
  for (const o of obstacles) {
    if (o.ref === car) continue
    const route = routeAhead(corner.path, done, end, o) ?? Infinity
    const ahead = o.isAi ? route : Math.min(route, playerLaneAhead(end, exitLegs, o.x, o.z, corner.path.length - done))
    if (ahead >= FOLLOW.aheadM) continue
    limit = Math.min(limit, Math.max(0, (ahead - FOLLOW.stopGapM) * FOLLOW_GAIN))
  }
  return limit
}
