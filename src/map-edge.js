// Ujung peta (Task 11): penjaga supaya mobil tidak masuk ke petak yang belum siap (sedang dimuat,
// gagal, atau offline). Dalam EDGE_LOOK_M ke arah gerak mobil diperlambat (drag EDGE_DRAG, kecepatan
// ke arah tepi paling EDGE_CREEP_MS); dalam EDGE_STOP_M kecepatan ke arah tepi jadi 0 tiap langkah,
// jadi gas penuh pun tidak menembus tepi. Mobil tetap bisa bergerak menjauh. Mundur melihat ke
// belakang (h + π). Pesan HUD menurut status petak di depan, bukan navigator.onLine.
// main.js menghitung penjaga ini dari pose sebelum langkah, lalu memberi drag dan batasnya ke
// PlayerCar.update. Murni: tanpa DOM dan three.js, dimuat di Node (tests/map-edge.test.js).

/** Jarak lihat untuk memperlambat (m). */
export const EDGE_LOOK_M = 8
/** Jarak lihat untuk berhenti (m). */
export const EDGE_STOP_M = 2
/** Drag permukaan saat mendekati tepi (satuan SURFACE_DRAG main.js). */
export const EDGE_DRAG = 3.0
/** Kecepatan paling tinggi ke arah tepi dalam EDGE_LOOK_M (m/s). */
export const EDGE_CREEP_MS = 2
export const EDGE_TEXT = 'Ujung peta. Sambungkan internet untuk menjelajah lebih jauh.'
export const LOADING_TEXT = 'Memuat jalan…'

/**
 * Tepi di satu arah: batas kecepatan ke arah itu dan kunci petak tepinya, atau null kalau bebas.
 * @param {import('./real-world.js').RealWorld} world
 */
function probe(world, x, z, h) {
  const stop = world.edgeAhead(x, z, h, EDGE_STOP_M)
  if (!stop && !world.edgeAhead(x, z, h, EDGE_LOOK_M)) return null
  const lookM = stop ? EDGE_STOP_M : EDGE_LOOK_M
  return { limit: stop ? 0 : EDGE_CREEP_MS, key: world.keyAhead(x, z, h, lookM) }
}

/** @param {'ready'|'loading'|'missing'} status */
const messageFor = (status) => (status === 'loading' ? LOADING_TEXT : EDGE_TEXT)

/**
 * @param {import('./real-world.js').RealWorld} world dunia peta sesi
 * @param {(key: string) => 'ready'|'loading'|'missing'} statusOf status petak (TileStreamer.status)
 * @param {{x: number, z: number, h: number, v: number}} car pose dan kecepatan sebelum langkah
 * @returns {{drag: number, minV: number, maxV: number, message: string|null}}
 *   drag: drag permukaan paling kecil untuk langkah ini; minV/maxV: batas v sesudah drivetrain
 *   (maju positif); message: teks warn() HUD, null kalau tidak ada tepi di arah gerak.
 */
export function edgeGuard(world, statusOf, { x, z, h, v }) {
  const ahead = probe(world, x, z, h)
  const behind = probe(world, x, z, h + Math.PI)
  // Diam: pesan dari tepi depan dulu, lalu belakang, supaya mobil yang berhenti di tepi tetap diberi tahu.
  const moving = v > 0 ? ahead : v < 0 ? behind : (ahead ?? behind)
  return {
    drag: v !== 0 && moving ? EDGE_DRAG : 0,
    maxV: ahead ? ahead.limit : Infinity,
    minV: behind ? 0 - behind.limit : -Infinity,
    message: moving ? messageFor(statusOf(moving.key)) : null,
  }
}
