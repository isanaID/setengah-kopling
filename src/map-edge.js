// Ujung peta (Task 11): penjaga supaya mobil tidak masuk ke petak yang belum siap (sedang dimuat,
// gagal, atau offline). Ruling T11-soft: kecepatan ke arah tepi dibatasi
// max(EDGE_CREEP_MS, √(2·EDGE_DECEL·(d − EDGE_STOP_M))), d = jarak ke petak tepi di arah itu, jadi
// mobil mengerem paling keras EDGE_DECEL sampai merayap 2 m/s; jarak lihat tumbuh dengan kecepatan
// supaya pengereman dari ~100 km/j mulai tepat waktu. Dalam EDGE_LOOK_M ditambah drag EDGE_DRAG;
// dalam EDGE_STOP_M kecepatan ke arah tepi jadi 0 tiap langkah, jadi gas penuh pun tidak menembus
// tepi. Menjauh tidak dibatasi. Mundur melihat ke belakang (h + π). Pesan HUD menurut status petak
// di depan, bukan navigator.onLine. main.js menghitung penjaga ini dari pose sebelum langkah, lalu
// memberi drag dan batasnya ke PlayerCar.update.
// Murni: tanpa DOM dan three.js, dimuat di Node (tests/map-edge.test.js).

/** Jarak (m) dalam mana drag tepi dipakai; juga jarak lihat paling pendek. */
export const EDGE_LOOK_M = 8
/** Jarak lihat untuk berhenti (m). */
export const EDGE_STOP_M = 2
/** Drag permukaan saat mendekati tepi (satuan SURFACE_DRAG main.js). */
export const EDGE_DRAG = 3.0
/** Kecepatan rayap ke arah tepi di luar garis berhenti (m/s). */
export const EDGE_CREEP_MS = 2
/** Perlambatan rencana saat mendekati tepi (m/s²). */
export const EDGE_DECEL = 4
export const EDGE_TEXT = 'Ujung peta. Sambungkan internet untuk menjelajah lebih jauh.'
export const LOADING_TEXT = 'Memuat jalan…'

/** Jarak antar-titik periksa saat mencari tepi (m), dan ketelitian akhir jaraknya (m). */
const PROBE_STEP_M = 2
const PROBE_TOL_M = 0.01

/** Jarak lihat untuk kecepatan `speed` ke arah itu: cukup untuk mengerem sebelum garis berhenti, plus cadangan. */
const lookRange = (speed) => Math.max(EDGE_LOOK_M, (speed * speed) / (2 * EDGE_DECEL) + EDGE_STOP_M + EDGE_LOOK_M)

/** Batas kecepatan ke arah tepi yang berjarak d (m). */
const capAt = (d) => (d < EDGE_STOP_M ? 0 : Math.max(EDGE_CREEP_MS, Math.sqrt(2 * EDGE_DECEL * (d - EDGE_STOP_M))))

/**
 * Tepi pertama di arah h dalam rangeM: {d, key}, d dibulatkan ke bawah (titik terakhir yang masih
 * siap, sisi aman); null kalau tidak ada. Titik periksa mulai di EDGE_STOP_M, tiap PROBE_STEP_M,
 * lalu dibagi dua sampai PROBE_TOL_M.
 * @param {import('./real-world.js').RealWorld} world
 */
function findEdge(world, x, z, h, rangeM) {
  let ready = 0
  for (let d = EDGE_STOP_M; ; d = Math.min(d + PROBE_STEP_M, rangeM)) {
    if (world.edgeAhead(x, z, h, d)) return refine(world, x, z, h, ready, d)
    ready = d
    if (d >= rangeM) return null
  }
}

function refine(world, x, z, h, ready, missing) {
  while (missing - ready > PROBE_TOL_M) {
    const mid = (ready + missing) / 2
    if (world.edgeAhead(x, z, h, mid)) missing = mid
    else ready = mid
  }
  return { d: ready, key: world.keyAhead(x, z, h, missing) }
}

/** Tepi di satu arah, dengan batas kecepatan ke arah itu; null kalau bebas. */
function probe(world, x, z, h, speed) {
  const edge = findEdge(world, x, z, h, lookRange(speed))
  return edge && { ...edge, limit: capAt(edge.d) }
}

/** @param {'ready'|'loading'|'missing'} status */
const messageFor = (status) => (status === 'loading' ? LOADING_TEXT : EDGE_TEXT)

/**
 * @param {import('./real-world.js').RealWorld} world dunia peta sesi
 * @param {(key: string) => 'ready'|'loading'|'missing'} statusOf status petak untuk pesan HUD
 *   (TileStreamer.hudStatus)
 * @param {{x: number, z: number, h: number, v: number}} car pose dan kecepatan sebelum langkah
 * @returns {{drag: number, minV: number, maxV: number, message: string|null}}
 *   drag: drag permukaan paling kecil untuk langkah ini; minV/maxV: batas v sesudah drivetrain
 *   (maju positif); message: teks warn() HUD, null kalau tidak ada tepi di arah gerak.
 */
export function edgeGuard(world, statusOf, { x, z, h, v }) {
  const ahead = probe(world, x, z, h, Math.max(v, 0))
  const behind = probe(world, x, z, h + Math.PI, Math.max(-v, 0))
  // Diam: pesan dari tepi depan dulu, lalu belakang, supaya mobil yang berhenti di tepi tetap diberi tahu.
  const moving = v > 0 ? ahead : v < 0 ? behind : (ahead ?? behind)
  return {
    drag: v !== 0 && moving && moving.d <= EDGE_LOOK_M ? EDGE_DRAG : 0,
    maxV: ahead ? ahead.limit : Infinity,
    minV: behind ? 0 - behind.limit : -Infinity,
    message: moving ? messageFor(statusOf(moving.key)) : null,
  }
}
