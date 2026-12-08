// Lintasan belok di simpang (peta nyata 3, Task 4 fix 1, C1). Logika murni, tanpa three.js.
// Kurva Bézier kubik dari pose lajur masuk (di garis berhenti) ke pose lajur keluar, dengan pegangan searah
// kedua lajur. Untuk belokan, panjang pegangan dibuat seperti busur lingkaran yang menyinggung kedua garis lajur,
// sehingga belokan pendek (kiri, lalu lintas kiri) tidak pernah melewati garis tengah jalan keluar.
// Arah: maju = (sin h, cos h).

/** Jumlah ruas sampel kurva; cukup halus untuk pose per frame (galat busur 90° beberapa mm). */
export const SEGMENTS = 24
/** Di bawah beda arah ini (rad, 10°) kurva dianggap lurus: pegangan sepertiga tali busur. */
const STRAIGHT_RAD = Math.PI / 18

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const fwd = (h) => [Math.sin(h), Math.cos(h)]

/**
 * Panjang pegangan kedua ujung. Belokan: perpotongan kedua garis lajur memberi jarak singgung t dan u; busur
 * sudut θ berjari-jari t / tan(θ/2) memakai pegangan (4/3)·tan(θ/4)·jari-jari. Tanpa perpotongan di depan
 * (lajur sejajar atau bergeser): sepertiga tali busur.
 */
function handles(from, to) {
  const chord = Math.hypot(to.x - from.x, to.z - from.z)
  const theta = Math.abs(wrapAngle(to.h - from.h))
  const third = [chord / 3, chord / 3]
  if (theta < STRAIGHT_RAD) return third
  const [ax, az] = fwd(from.h)
  const [bx, bz] = fwd(to.h)
  const det = ax * bz - bx * az
  const dx = to.x - from.x
  const dz = to.z - from.z
  const t = (dx * bz - bx * dz) / det
  const u = (ax * dz - dx * az) / det
  if (!(t > 0 && u > 0)) return third
  const k = ((4 / 3) * Math.tan(theta / 4)) / Math.tan(theta / 2)
  return [Math.min(k * t, chord), Math.min(k * u, chord)]
}

/**
 * @typedef {{x: number, z: number, h: number}} Pose
 * @typedef {{xz: Float64Array, hs: Float64Array, cum: Float64Array, length: number}} TurnPath
 * @param {Pose} from pose lajur masuk
 * @param {Pose} to pose lajur keluar
 * @returns {TurnPath} sampel titik, arah singgung, dan panjang busur kumulatif
 */
export function turnPath(from, to) {
  const [k0, k3] = handles(from, to)
  const [ax, az] = fwd(from.h)
  const [bx, bz] = fwd(to.h)
  const p = [from.x, from.z, from.x + ax * k0, from.z + az * k0, to.x - bx * k3, to.z - bz * k3, to.x, to.z]
  const xz = new Float64Array(2 * (SEGMENTS + 1))
  const hs = new Float64Array(SEGMENTS + 1)
  const cum = new Float64Array(SEGMENTS + 1)
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS
    const s = 1 - t
    const w = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
    const d = [-3 * s * s, 3 * s * s - 6 * s * t, 6 * s * t - 3 * t * t, 3 * t * t]
    xz[2 * i] = w[0] * p[0] + w[1] * p[2] + w[2] * p[4] + w[3] * p[6]
    xz[2 * i + 1] = w[0] * p[1] + w[1] * p[3] + w[2] * p[5] + w[3] * p[7]
    const vx = d[0] * p[0] + d[1] * p[2] + d[2] * p[4] + d[3] * p[6]
    const vz = d[0] * p[1] + d[1] * p[3] + d[2] * p[5] + d[3] * p[7]
    hs[i] = Math.hypot(vx, vz) > 1e-12 ? Math.atan2(vx, vz) : i === 0 ? from.h : to.h
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(xz[2 * i] - xz[2 * i - 2], xz[2 * i + 1] - xz[2 * i - 1])
  }
  return { xz, hs, cum, length: cum[SEGMENTS] }
}

/**
 * Indeks sampel terakhir yang panjang busurnya ≤ f·panjang (f dijepit ke 0..1).
 * @param {TurnPath} path
 * @param {number} f
 * @returns {number} 0..SEGMENTS
 */
export function sampleIndex(path, f) {
  const target = Math.min(Math.max(f, 0), 1) * path.length
  let k = 0
  while (k < SEGMENTS && path.cum[k + 1] <= target) k++
  return k
}

/**
 * Pose pada bagian f (0..1, dijepit) dari panjang busur kurva.
 * @param {TurnPath} path
 * @param {number} f
 * @returns {Pose}
 */
export function poseAlong(path, f) {
  const { xz, hs, cum, length } = path
  const target = Math.min(Math.max(f, 0), 1) * length
  let k = 0
  while (k < SEGMENTS - 1 && cum[k + 1] < target) k++
  const span = cum[k + 1] - cum[k]
  const g = span > 0 ? Math.min(Math.max((target - cum[k]) / span, 0), 1) : 0
  return {
    x: xz[2 * k] + g * (xz[2 * k + 2] - xz[2 * k]),
    z: xz[2 * k + 1] + g * (xz[2 * k + 3] - xz[2 * k + 1]),
    h: wrapAngle(hs[k] + g * wrapAngle(hs[k + 1] - hs[k])),
  }
}

/** Kotak sampel i lintasan a dan sampel j lintasan b (setengah panjang hl, setengah lebar hw) bertumpuk (SAT). */
function samplesTouch(a, i, b, j, hl, hw) {
  const dx = b.xz[2 * j] - a.xz[2 * i]
  const dz = b.xz[2 * j + 1] - a.xz[2 * i + 1]
  if (dx * dx + dz * dz > 4 * (hl * hl + hw * hw)) return false
  const reach = (h, ux, uz) =>
    hl * Math.abs(Math.sin(h) * ux + Math.cos(h) * uz) + hw * Math.abs(Math.cos(h) * ux - Math.sin(h) * uz)
  for (const h of [a.hs[i], b.hs[j]]) {
    for (const [ux, uz] of [[Math.sin(h), Math.cos(h)], [Math.cos(h), -Math.sin(h)]]) {
      if (Math.abs(dx * ux + dz * uz) > reach(a.hs[i], ux, uz) + reach(b.hs[j], ux, uz)) return false
    }
  }
  return true
}

/**
 * Dua lintasan bersentuhan: kotak mobil (setengah panjang hl, setengah lebar hw) di salah satu sampel a bertumpuk
 * dengan kotak di salah satu sampel b.
 * @param {TurnPath} a @param {TurnPath} b @param {number} hl @param {number} hw
 * @returns {boolean}
 */
export function pathsTouch(a, b, hl, hw) {
  for (let i = 0; i <= SEGMENTS; i++) {
    for (let j = 0; j <= SEGMENTS; j++) if (samplesTouch(a, i, b, j, hl, hw)) return true
  }
  return false
}
