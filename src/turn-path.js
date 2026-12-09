// Lintasan belok di simpang (peta nyata 3, Task 4 fix 1, C1). Logika murni, tanpa three.js.
// Kurva Bézier kubik dari pose lajur masuk (di garis berhenti) ke pose lajur keluar, dengan pegangan searah
// kedua lajur. Untuk belokan, panjang pegangan dibuat seperti busur lingkaran yang menyinggung kedua garis lajur,
// sehingga belokan pendek (kiri, lalu lintas kiri) tidak pernah melewati garis tengah jalan keluar. Kalau jarak
// singgung masuk dan keluar tidak sama (fix 2, R25), selisihnya jadi ruas lurus sebelum atau sesudah busur.
// Arah: maju = (sin h, cos h).

/** Jumlah ruas sampel kurva; cukup halus untuk pose per frame (galat busur 90° beberapa mm). */
export const SEGMENTS = 24
/** Di bawah beda arah ini (rad, 10°) kurva dianggap lurus: pegangan sepertiga tali busur. */
const STRAIGHT_RAD = Math.PI / 18
/** Selisih jarak singgung di bawah ini (m) tidak dipisah jadi ruas lurus: pegangan Bézier menyerapnya. */
const MIN_RUN_M = 0.01
/** Ruas sampel untuk busur kalau ada ruas lurus (R25); sisanya dibagi ke ruas lurus menurut panjangnya. */
const ARC_SEGMENTS = 16

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const fwd = (h) => [Math.sin(h), Math.cos(h)]

/**
 * Bentuk lintasan: ruas lurus lead di awal dan tail di akhir, lalu pegangan k0, k3 busur di antaranya.
 * Belokan: perpotongan kedua garis lajur memberi jarak singgung t dan u. Busur memakai jarak singgung yang sama
 * di kedua sisi, m = min(t, u): sudut θ berjari-jari m / tan(θ/2), pegangan (4/3)·tan(θ/4)·jari-jari. Selisihnya
 * jadi ruas lurus di sisi yang lebih panjang, jadi belokan tidak pernah lebih tajam dari yang dibolehkan sisi
 * pendeknya (R25: simpul berikutnya dekat). Tanpa perpotongan di depan (lajur sejajar atau bergeser): sepertiga
 * tali busur, tanpa ruas lurus.
 */
function shape(from, to) {
  const chord = Math.hypot(to.x - from.x, to.z - from.z)
  const theta = Math.abs(wrapAngle(to.h - from.h))
  const plain = { lead: 0, tail: 0, k0: chord / 3, k3: chord / 3 }
  if (theta < STRAIGHT_RAD) return plain
  const [ax, az] = fwd(from.h)
  const [bx, bz] = fwd(to.h)
  const det = ax * bz - bx * az
  const dx = to.x - from.x
  const dz = to.z - from.z
  const t = (dx * bz - bx * dz) / det
  const u = (ax * dz - dx * az) / det
  if (!(t > 0 && u > 0)) return plain
  const m = Math.min(t, u)
  const lead = t - m >= MIN_RUN_M ? t - m : 0
  const tail = u - m >= MIN_RUN_M ? u - m : 0
  const arcChord = Math.hypot(dx - ax * lead - bx * tail, dz - az * lead - bz * tail)
  const k = ((4 / 3) * Math.tan(theta / 4)) / Math.tan(theta / 2)
  return { lead, tail, k0: Math.min(k * (t - lead), arcChord), k3: Math.min(k * (u - tail), arcChord) }
}

/** Jumlah ruas sampel lurus awal dan akhir; busur mendapat sisanya. */
function runSegments({ lead, tail }) {
  if (lead === 0 && tail === 0) return [0, 0]
  const spare = SEGMENTS - ARC_SEGMENTS
  if (tail === 0) return [spare, 0]
  if (lead === 0) return [0, spare]
  const nLead = Math.min(spare - 1, Math.max(1, Math.round((spare * lead) / (lead + tail))))
  return [nLead, spare - nLead]
}

/**
 * @typedef {{x: number, z: number, h: number}} Pose
 * @typedef {{xz: Float64Array, hs: Float64Array, cum: Float64Array, length: number}} TurnPath
 * @param {Pose} from pose lajur masuk
 * @param {Pose} to pose lajur keluar
 * @returns {TurnPath} sampel titik, arah singgung, dan panjang busur kumulatif
 */
export function turnPath(from, to) {
  const sh = shape(from, to)
  const [nLead, nTail] = runSegments(sh)
  const nArc = SEGMENTS - nLead - nTail
  const [ax, az] = fwd(from.h)
  const [bx, bz] = fwd(to.h)
  const a0 = [from.x + ax * sh.lead, from.z + az * sh.lead]
  const a3 = [to.x - bx * sh.tail, to.z - bz * sh.tail]
  const p = [a0[0], a0[1], a0[0] + ax * sh.k0, a0[1] + az * sh.k0, a3[0] - bx * sh.k3, a3[1] - bz * sh.k3, a3[0], a3[1]]
  const xz = new Float64Array(2 * (SEGMENTS + 1))
  const hs = new Float64Array(SEGMENTS + 1)
  const cum = new Float64Array(SEGMENTS + 1)
  const put = (i, x, z, h) => {
    xz[2 * i] = x
    xz[2 * i + 1] = z
    hs[i] = h
    if (i > 0) cum[i] = cum[i - 1] + Math.hypot(x - xz[2 * i - 2], z - xz[2 * i - 1])
  }
  for (let i = 0; i < nLead; i++) put(i, from.x + ((a0[0] - from.x) * i) / nLead, from.z + ((a0[1] - from.z) * i) / nLead, from.h)
  for (let i = 0; i <= nArc; i++) {
    const t = i / nArc
    const s = 1 - t
    const w = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t]
    const d = [-3 * s * s, 3 * s * s - 6 * s * t, 6 * s * t - 3 * t * t, 3 * t * t]
    const vx = d[0] * p[0] + d[1] * p[2] + d[2] * p[4] + d[3] * p[6]
    const vz = d[0] * p[1] + d[1] * p[3] + d[2] * p[5] + d[3] * p[7]
    const h = Math.hypot(vx, vz) > 1e-12 ? Math.atan2(vx, vz) : i === 0 ? from.h : to.h
    put(nLead + i, w[0] * p[0] + w[1] * p[2] + w[2] * p[4] + w[3] * p[6], w[0] * p[1] + w[1] * p[3] + w[2] * p[5] + w[3] * p[7], h)
  }
  for (let i = 1; i <= nTail; i++) put(nLead + nArc + i, a3[0] + ((to.x - a3[0]) * i) / nTail, a3[1] + ((to.z - a3[1]) * i) / nTail, to.h)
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

/**
 * Satu kotak diam (pose) bertumpuk dengan kotak di salah satu sampel lintasan path; ukuran kotak sama untuk
 * keduanya. Dipakai garis berhenti memberi jalan (R23): mobil yang menunggu tidak boleh tersentuh belokan lain.
 * @param {Pose} pose @param {TurnPath} path @param {number} hl @param {number} hw
 * @returns {boolean}
 */
export function poseTouchesPath(pose, path, hl, hw) {
  const one = { xz: [pose.x, pose.z], hs: [pose.h] }
  for (let j = 0; j <= SEGMENTS; j++) if (samplesTouch(one, 0, path, j, hl, hw)) return true
  return false
}
