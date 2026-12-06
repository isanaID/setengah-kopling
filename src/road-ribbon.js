// Primitif pita jalan, dipakai bersama oleh pita jalan (tile-geometry.js) dan garis kerb simpang
// (junction-geometry.js): normal per titik dengan miter, pita selebar 2·halfW di offset tertentu
// yang ditempel di tanah lewat drape, dan jarak busur sepanjang polyline. Dipindah apa adanya dari
// tile-geometry.js (Task 4) supaya junction-geometry.js tidak mengimpor balik modul yang memanggilnya.
// Murni: tanpa DOM dan three.js.
import { ribbonFolds, sidePoint } from './ribbon-folds.js'

/** Lift aspal di atas mesh tanah (m), sama untuk semua lebar: roda tidak terbenam di jalan lebar. */
export const ASPHALT_LIFT = 0.05
/** Lift garis putih di atas mesh tanah (m): 5 mm di atas aspal. */
export const LINE_LIFT = 0.055
export const EDGE_LINE_W = 0.12
/** Jarak tengah garis tepi dari tepi aspal (m), seperti garis tepi bundaran. */
export const EDGE_LINE_INSET = 0.2
/** Batas pengali miter di tikungan tajam, supaya pita tidak memanjang tanpa batas. */
export const MITER_LIMIT = 2
export const SAME_POINT_M2 = 1e-6

/** Tambah titik ke potongan datar [x0, z0, …], kecuali sama dengan titik terakhir; true kalau ditambah. */
export function appendPoint(run, [x, z]) {
  const n = run.length
  if (n >= 2 && (run[n - 2] - x) ** 2 + (run[n - 1] - z) ** 2 < SAME_POINT_M2) return false
  run.push(x, z)
  return true
}

export function unitDir(run, k) {
  const dx = run[2 * k + 2] - run[2 * k]
  const dz = run[2 * k + 3] - run[2 * k + 1]
  const len = Math.hypot(dx, dz)
  return [dx / len, dz / len]
}

/** Per titik: normal satuan (−dz, dx) arah rata-rata kedua segmennya, dan pengali miter. Run
 *  tertutup (titik terakhir = titik pertama) mendapat miter juga di titik tutupnya (R22). */
export function pointNormals(run, closed = false) {
  const n = run.length / 2
  const wrap = closed && n >= 4
  const out = new Float64Array(n * 3)
  for (let k = 0; k < n; k++) {
    const prev = k > 0 ? unitDir(run, k - 1) : wrap ? unitDir(run, n - 2) : null
    const next = k < n - 1 ? unitDir(run, k) : wrap ? unitDir(run, 0) : null
    const ref = next ?? prev
    let [dx, dz] = prev && next ? [prev[0] + next[0], prev[1] + next[1]] : ref
    const len = Math.hypot(dx, dz)
    ;[dx, dz] = len > 1e-9 ? [dx / len, dz / len] : ref   // putar balik penuh: pakai segmen berikutnya
    out[3 * k] = -dz
    out[3 * k + 1] = dx
    out[3 * k + 2] = 1 / Math.max(dx * ref[0] + dz * ref[1], 1 / MITER_LIMIT)
  }
  return out
}

/** Kuad a, c, d, b cembung? Semua sudutnya berbelok ke arah yang sama (z silang bertanda sama). */
function isConvex(q) {
  let sign = 0
  for (let k = 0; k < 8; k += 2) {
    const ex = q[(k + 2) % 8] - q[k]
    const ez = q[(k + 3) % 8] - q[k + 1]
    const fx = q[(k + 4) % 8] - q[(k + 2) % 8]
    const fz = q[(k + 5) % 8] - q[(k + 3) % 8]
    const turn = ex * fz - ez * fx
    if (turn * sign < 0) return false
    if (turn !== 0) sign = turn
  }
  return sign !== 0
}

/** Satu ruas pita dari pasangan sisi prev ke pair. Sisi a → b lalu c → d: segi empat (a, c, d, b)
 *  menghadap ke atas seperti segitiga (a, c, b) dan (b, c, d); kuad yang tidak cembung dikirim sebagai
 *  dua segitiga, dan sisi yang tinggal di pivot lipatan (ribbon-folds.js) menyisakan satu segitiga. */
function drapeSegment(target, prev, pair) {
  const plusHeld = pair[0] === prev[0] && pair[1] === prev[1]
  const minusHeld = pair[2] === prev[2] && pair[3] === prev[3]
  if (plusHeld && minusHeld) return
  if (plusHeld || minusHeld) {
    const moved = plusHeld ? [pair[2], pair[3]] : [pair[0], pair[1]]
    target.drape(target.buf, [prev[0], prev[1], ...moved, prev[2], prev[3]], target.lift)
    return
  }
  const quad = [prev[0], prev[1], pair[0], pair[1], pair[2], pair[3], prev[2], prev[3]]
  if (isConvex(quad)) {
    target.drape(target.buf, quad, target.lift)
  } else {
    target.drape(target.buf, [prev[0], prev[1], pair[0], pair[1], prev[2], prev[3]], target.lift)
    target.drape(target.buf, [prev[2], prev[3], pair[0], pair[1], pair[2], pair[3]], target.lift)
  }
}

/** Pita selebar 2·halfW yang tengahnya `lateral` m dari garis jalan (+ = sisi normal), titik from
 *  sampai to, ditempel di tanah + lift. folds: keputusan lipatan run (ribbonFolds), dipakai bersama
 *  oleh semua pita run itu. target: {drape, buf, lift}. */
export function pushRibbon(target, run, folds, lateral, halfW, from = 0, to = run.length / 2 - 1) {
  let prev = null
  for (let k = from; k <= to; k++) {
    const pair = [...sidePoint(folds, k, lateral + halfW), ...sidePoint(folds, k, lateral - halfW)]
    if (prev) drapeSegment(target, prev, pair)
    prev = pair
  }
}

/** Pita selebar 2·halfW tepat di sepanjang polyline itu sendiri (garis tengah, garis rute). */
export function pushLine(target, run, halfW) {
  pushRibbon(target, run, ribbonFolds(run, pointNormals(run), halfW), 0, halfW)
}

export function arcLengths(run) {
  const cum = new Float64Array(run.length / 2)
  for (let k = 1; k < cum.length; k++) {
    cum[k] = cum[k - 1] + Math.hypot(run[2 * k] - run[2 * k - 2], run[2 * k + 1] - run[2 * k - 1])
  }
  return cum
}

/** Titik di jarak s sepanjang segmen k (cum[k] ≤ s ≤ cum[k + 1]). */
export function pointAt(run, cum, s, k) {
  const len = cum[k + 1] - cum[k]
  const t = len > 0 ? (s - cum[k]) / len : 0
  return [run[2 * k] + (run[2 * k + 2] - run[2 * k]) * t, run[2 * k + 1] + (run[2 * k + 3] - run[2 * k + 1]) * t]
}
