// Berhenti karena galat di dalam frame: main.js menangkap galat simulate(), menghentikan mobil, dan
// menampilkan toast. Teks toast hanya menyalahkan posisi peta kalau dunia aktifnya peta nyata, dan
// mobil yang posenya rusak (NaN, tak hingga) dikembalikan ke pose hingga terakhirnya, supaya kokpit
// tetap tampil. Murni: tanpa DOM, dimuat di Node (tests/sim-halt.test.js).

export const MAP_HALTED = 'Mobil dihentikan: posisi tidak terbaca di peta. Tekan Esc untuk kembali ke menu.'
export const SIM_HALTED = 'Mobil dihentikan karena kesalahan simulasi. Tekan Esc untuk kembali ke menu.'

/** @param {string|undefined} worldId id dunia aktif ('real' atau 'roundabout') @returns {string} */
export const haltMessage = (worldId) => (worldId === 'real' ? MAP_HALTED : SIM_HALTED)

const isFinitePose = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.z) && Number.isFinite(p?.h)

/**
 * Pose hingga terakhir mobil.
 * @returns {{ remember: (car: {x: number, z: number, h: number}) => void,
 *   restoreFor: (car: {x: number, z: number, h: number}) => ({x: number, z: number, h: number}|null) }}
 *   restoreFor: pose untuk mengembalikan mobil yang posenya rusak; null kalau posenya baik atau
 *   belum ada pose yang diingat.
 */
export function createPoseKeeper() {
  let last = null
  return {
    remember(car) {
      if (isFinitePose(car)) last = { x: car.x, z: car.z, h: car.h }
    },
    restoreFor(car) {
      return isFinitePose(car) || !last ? null : { ...last }
    },
  }
}

/**
 * Satu frame simulasi: jalan hanya saat berjalan dan tidak dijeda. Galat di dalamnya menghentikan
 * mobil (halt), lalu panel kecepatan digambar ulang sekali supaya menunjukkan mobil yang diam. Saat
 * jeda panel tidak disentuh, jadi skenario bundaran yang dijeda dengan Esc tetap diam di balik menu.
 * @param {{running: boolean, paused: boolean}} state
 * @param {{simulate: () => void, halt: (e: unknown) => void, renderDash: () => void}} deps
 */
export function simulateOrHalt({ running, paused }, { simulate, halt, renderDash }) {
  if (!running || paused) return
  try {
    simulate()
  } catch (e) {
    halt(e)
    renderDash()
  }
}
