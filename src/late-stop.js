// Titik berhenti mobil late yang disuruh memberi jalan (peta nyata 3, Task 4 fix 4, R35). Logika murni, tanpa three.js.
// Mobil yang berkomitmen tanpa pernah bertanya (late, R30) tidak bisa berhenti di garisnya. Ia berhenti di titik
// terakhir di rutenya sendiri tempat kotaknya tidak menyentuh lintasan belok pesaing di dalam zona yang ia tunggu
// (diuji seperti pathsTouch: kotak konflik di kedua sisi), dikurangi LATE_STOP_MARGIN_M.
import { CONFLICT_HL, CONFLICT_HW, lanePoint } from './lane-geometry.js'
import { poseAlong, poseTouchesPath } from './turn-path.js'

/** Jarak antar-sampel rute (m jalan), lalu bagi dua sebanyak REFINE_STEPS kali (±1,6 cm). */
const STEP_M = 0.25
const REFINE_STEPS = 4
/** Jarak titik berhenti sebelum titik bebas terakhir (m). */
export const LATE_STOP_MARGIN_M = 0.3

/**
 * Pose mobil u m jalan di depan di rutenya: lajur sampai rIn sebelum simpul, lalu lintasan belok sampai rOut
 * sesudahnya (bagian f seperti cornerF di map-traffic.js).
 */
function routePose(rec, pos, d, corner, u) {
  const left = d - u
  if (!corner || left > corner.rIn) return lanePoint(rec, pos.s + pos.dir * u, pos.dir)
  return poseAlong(corner.path, (corner.rIn - left) / (corner.rIn + corner.rOut))
}

/**
 * Jarak (m jalan) dari mobil ke titik berhentinya; ≤ 0 kalau titik itu sudah di posisinya atau di belakangnya.
 * @param {{length: number}} rec jalan yang ditempuh (DriveRoad)
 * @param {{s: number, dir: 1|-1}} pos posisi mobil
 * @param {number} d jarak ke pusat simpul (m)
 * @param {{rIn: number, rOut: number, path: object}|null} corner lintasan belok mobil di simpul itu
 * @param {object[]} paths lintasan belok pesaing di dalam zona yang ia tunggu
 * @returns {number}
 */
export function lateStopM(rec, pos, d, corner, paths) {
  const end = d + (corner ? corner.rOut : 0)
  const touches = (u) => {
    const pose = routePose(rec, pos, d, corner, u)
    return paths.some((p) => poseTouchesPath(pose, p, CONFLICT_HL, CONFLICT_HW))
  }
  if (touches(0)) return -LATE_STOP_MARGIN_M
  let free = 0
  let hit = null
  for (let u = STEP_M; u <= end; u += STEP_M) {
    if (touches(u)) {
      hit = u
      break
    }
    free = u
  }
  // Titik bebas terakhir dihaluskan di antara sampel kasar, supaya targetnya tidak melompat STEP_M saat mobil maju.
  for (let i = 0; hit !== null && i < REFINE_STEPS; i++) {
    const mid = (free + hit) / 2
    if (touches(mid)) hit = mid
    else free = mid
  }
  return free - LATE_STOP_MARGIN_M
}
