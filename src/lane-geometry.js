// Geometri lajur dan lintasan belok mobil AI di jalan OSM (peta nyata 3, Task 4). Logika murni, tanpa three.js.
// Dipakai MapTraffic (pose per frame, lintasan belok saat memilih lanjutan) dan stop-line.js (garis berhenti R23),
// supaya keduanya membangun lintasan yang sama persis.
// - Lajur: seperempat lebar jalan ke kiri arah tempuh di jalan dua arah, garis tengah di jalan oneway.
// - Lintasan belok: dari lajur masuk rIn m sebelum simpul ke lajur keluar rOut m sesudahnya (turn-path.js).
//   R25: rOut tidak melewati setengah jarak ke simpul berikutnya di jalan keluar, supaya belokan simpul itu masih
//   punya ruang dan tidak pernah dimulai sebelum belokan ini selesai.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h).
import { CAR } from './car.js'
import { turnPath } from './turn-path.js'

/** Kelonggaran kotak mobil (m) saat membandingkan lintasan belok dan kotak mobil yang menunggu. */
export const CONFLICT_MARGIN_M = 0.3
/** Setengah panjang dan setengah lebar kotak mobil untuk cek konflik di simpang (m). */
export const CONFLICT_HL = CAR.length / 2 + CONFLICT_MARGIN_M
export const CONFLICT_HW = CAR.width / 2 + CONFLICT_MARGIN_M
/** Lintasan belok yang lebih pendek dari ini (m, garis masuk + keluar) tidak dibuat. */
const MIN_CORNER_M = 0.1
/** R27: arah pose lajur = tali busur garis tengah sepanjang satu mobil, setengahnya di tiap sisi s (m). */
const CHORD_HALF_M = CAR.length / 2
/** Tali busur yang lebih pendek dari ini (m, jalan nyaris tanpa panjang) memakai arah segmen. */
const MIN_CHORD_M = 1e-6

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)

/** Geser lajur dari garis tengah (m): seperempat lebar di jalan dua arah, 0 di jalan oneway. */
export const laneOffset = (rec) => (rec.info.oneway === true ? 0 : rec.width / 4)

/** Titik garis tengah DriveRoad (salinan DriveGraph.pointAt, tanpa indeks petak). */
export function pointOn(rec, s) {
  const { xz, cum, length } = rec
  if (cum.length < 2) return { x: xz[0] ?? 0, z: xz[1] ?? 0, h: 0 }
  const t = clamp(s, 0, length)
  let k = 0
  let hi = cum.length - 2
  while (k < hi) {
    const mid = (k + hi + 1) >> 1
    if (cum[mid] <= t) k = mid
    else hi = mid - 1
  }
  const span = cum[k + 1] - cum[k]
  const f = span > 0 ? (t - cum[k]) / span : 0
  const dx = xz[2 * k + 2] - xz[2 * k]
  const dz = xz[2 * k + 3] - xz[2 * k + 1]
  return { x: xz[2 * k] + f * dx, z: xz[2 * k + 1] + f * dz, h: Math.atan2(dx, dz) }
}

/**
 * Garis tengah yang dihaluskan (R27) di s, dari tiga titik polyline a = s − w, c = s, b = s + w; w = CHORD_HALF_M
 * dipersempit simetris di dekat ujung jalan. Arahnya arah tali busur a→b. Titiknya rata-rata berbobot ¼-½-¼,
 * yaitu setengah jalan antara c dan tengah tali busur. Di ruas lurus sama persis dengan pointOn; di titik patah
 * keduanya berubah kontinu.
 * Kenapa setengah jalan (terukur di patahan 30°, jalan 4,5 m, celah lajur 0,225 m per sisi): dengan titik c ujung
 * mobil di sisi dalam patahan melewati garis tengah ±0,35 m; dengan tengah tali busur badan mobil di sisi luar yang
 * melewatinya. Keduanya menyentuh mobil lawan arah; titik tengah di antaranya tidak, sampai patahan ±45°.
 */
function smoothedCentre(rec, s) {
  const t = clamp(s, 0, rec.length)
  const w = Math.min(CHORD_HALF_M, t, rec.length - t)
  const a = pointOn(rec, t - w)
  const b = pointOn(rec, t + w)
  const c = pointOn(rec, t)
  if (Math.hypot(b.x - a.x, b.z - a.z) <= MIN_CHORD_M) return c
  return { x: (a.x + 2 * c.x + b.x) / 4, z: (a.z + 2 * c.z + b.z) / 4, h: Math.atan2(b.x - a.x, b.z - a.z) }
}

/**
 * Pose lajur (kiri arah tempuh, lihat laneOffset) di jalan rec pada s, untuk arah tempuh dir. R27: diukur dari
 * garis tengah yang dihaluskan sepanjang satu mobil (smoothedCentre), geser lajurnya tegak lurus arah tali busur,
 * jadi pose tidak melompat di titik patah polyline. Tiga pencarian biner per panggilan: murah tiap mobil tiap frame.
 */
export function lanePoint(rec, s, dir) {
  const c = smoothedCentre(rec, s)
  const h = wrapAngle(c.h + (dir === -1 ? Math.PI : 0))
  const off = laneOffset(rec)
  return { x: c.x + Math.cos(h) * off, z: c.z - Math.sin(h) * off, h }
}

/** R25: ruang di jalan keluar opsi o: setengah jarak ke simpul berikutnya, paling jauh sampai ujung jalan (m). */
function exitRoom(graph, o, exit) {
  const end = o.dir === 1 ? exit.length - o.s : o.s
  const next = graph.nextNode(o)
  return next ? Math.min(end, Math.abs(next.s - o.s) / 2) : end
}

/**
 * Lintasan belok dari lajur masuk rIn m sebelum simpul ke lajur keluar rOut m sesudahnya, rOut = rOutWanted
 * dijepit ke ruang jalan keluar (R25). null kalau jalan keluar tak terindeks atau lintasannya terlalu pendek.
 * @param {import('./drive-graph.js').DriveGraph} graph
 * @param {{rec: object, dir: 1|-1}} entry jalan masuk yang dipegang mobil dan arah tempuhnya
 * @param {{tileKey: string, road: number, dir: 1|-1, s: number, at: number}} o opsi; at = s simpul di jalan masuk
 * @param {number} rIn @param {number} rOutWanted
 * @returns {import('./map-traffic.js').Corner|null}
 */
export function buildCorner(graph, entry, o, rIn, rOutWanted) {
  const exit = graph.road(o.tileKey, o.road)
  if (!exit) return null
  const rOut = Math.max(0, Math.min(rOutWanted, exitRoom(graph, o, exit)))
  if (rIn + rOut < MIN_CORNER_M) return null
  const from = lanePoint(entry.rec, o.at - entry.dir * rIn, entry.dir)
  const to = lanePoint(exit, o.s + o.dir * rOut, o.dir)
  return { path: turnPath(from, to), rIn, rOut, exitStart: lanePoint(exit, o.s, o.dir) }
}
