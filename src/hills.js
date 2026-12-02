// Area latihan tanjakan: model ketinggian analitik tiga lajur (8%, 12%, 18%).
// Modul murni tanpa import (tanpa DOM, tanpa THREE), supaya jalan di Node (test) dan browser.
// Koordinat: x = timur, z = selatan, y = atas. Arah maju (sin h, cos h). Tanjakan naik ke −z
// (utara). Mesh, fisika, dan pitch mobil memakai fungsi yang sama dari sini (spec §7.1).

const CX = 150
const CZ = 150
const LANE_SPACING = 15 // m antarsumbu lajur
const LANE_W = 4
const SHOULDER = 1
const CURVE_LEN = 6 // lengkung peralihan bawah dan atas
const RAMP_LEN = 30 // tanjakan konstan, sama untuk ketiga lajur
const TOP_LEN = 20 // landasan atas datar
const BANK_RATIO = 1.5 // tanggul 1:1,5 (turun 1 m per 1,5 m mendatar)
const GRADES = [0.08, 0.12, 0.18] // barat ke timur
const APRON_W = 50 // m arah x
const APRON_D = 40 // m arah z
const BOX_MARGIN = 2 // m rumput di sekeliling kaki tanggul terluar

/** Panjang lajur dari awal lengkung bawah sampai ujung landasan atas. */
const LANE_LEN = 2 * CURVE_LEN + RAMP_LEN + TOP_LEN
/** Setengah lebar badan jalan + bahu; di luar ini mulai tanggul. */
const ROAD_HALF = LANE_W / 2 + SHOULDER
/** Tinggi landasan atas per grade: ∫ kemiringan = grade·(RAMP_LEN + CURVE_LEN). */
const topHeight = (grade) => grade * (RAMP_LEN + CURVE_LEN)
const MAX_BANK = topHeight(Math.max(...GRADES)) * BANK_RATIO

// z awal lengkung bawah (s = 0), dipilih bulat supaya seluruh area (apron sampai kaki tanggul
// ujung lajur tertinggi) berpusat sekitar CZ: CZ + (LANE_LEN + MAX_BANK − APRON_D) / 2 ≈ 165,9.
const START_Z = 166

const LANES = Object.freeze(GRADES.map((grade, i) => Object.freeze({
  grade,
  x: CX + (i - 1) * LANE_SPACING,
  top: topHeight(grade), // m, tinggi landasan atas
})))

const APRON = Object.freeze({
  x0: CX - APRON_W / 2,
  x1: CX + APRON_W / 2,
  z0: START_Z,
  z1: START_Z + APRON_D,
})

/** Kotak yang memuat apron, ketiga lajur, dan semua kaki tanggul, plus sedikit rumput. */
function computeBox() {
  const west = Math.min(APRON.x0, ...LANES.map((l) => l.x - ROAD_HALF - l.top * BANK_RATIO))
  const east = Math.max(APRON.x1, ...LANES.map((l) => l.x + ROAD_HALF + l.top * BANK_RATIO))
  return Object.freeze({
    x0: west - BOX_MARGIN,
    x1: east + BOX_MARGIN,
    z0: START_Z - LANE_LEN - MAX_BANK - BOX_MARGIN,
    z1: APRON.z1 + BOX_MARGIN,
  })
}

/** Tata letak area latihan tanjakan. Beku: ubah konstanta di atas, bukan dari luar. */
export const HILL = Object.freeze({
  cx: CX,
  cz: CZ,
  lanes: LANES,
  laneSpacing: LANE_SPACING,
  laneW: LANE_W,
  shoulder: SHOULDER,
  rampLen: RAMP_LEN,
  curveLen: CURVE_LEN,
  topLen: TOP_LEN,
  laneLen: LANE_LEN,
  bankRatio: BANK_RATIO,
  startZ: START_Z, // z awal lengkung bawah; s sepanjang lajur = startZ − z
  apron: APRON,
  box: computeBox(),
})

/**
 * Pose start: tengah belakang apron, di sumbu lajur 12%, menghadap utara, 4 m dari tepi
 * belakang apron (badan mobil 4,3 m tetap di apron). Dari sini ketiga tanjakan dan ketiga
 * rambu masuk pandangan kokpit; z 191–201 membuat pilar A kanan menutup rambu 18%.
 */
export const HILL_START = Object.freeze({ x: LANES[1].x, z: APRON.z1 - 4, h: Math.PI })

/** @param {number} x @param {number} z */
function inBox(x, z) {
  const { box } = HILL
  return x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1
}

/**
 * Tinggi sumbu lajur di jarak s (m) dari awal lengkung bawah, untuk 0 ≤ s ≤ LANE_LEN.
 * Kemiringan naik linear 0→grade di lengkung bawah, konstan di tanjakan, turun linear
 * grade→0 di lengkung atas, lalu datar. Tinggi = integral kemiringan (kontinu, C1).
 * @param {number} grade
 * @param {number} s
 */
function profile(grade, s) {
  if (s <= 0) return 0
  if (s <= CURVE_LEN) return (grade * s * s) / (2 * CURVE_LEN)
  const curveRise = (grade * CURVE_LEN) / 2
  if (s <= CURVE_LEN + RAMP_LEN) return curveRise + grade * (s - CURVE_LEN)
  const u = Math.min(s - CURVE_LEN - RAMP_LEN, CURVE_LEN)
  return curveRise + grade * RAMP_LEN + grade * (u - (u * u) / (2 * CURVE_LEN))
}

/**
 * Sumbangan tinggi satu lajur di (x, z): badan jalan + bahu setinggi profil, lalu tanggul
 * 1:1,5 ke samping dan ke ujung atas (jarak Euclid dari tapak jalan, sehingga sudutnya bulat).
 * @param {{ grade: number, x: number }} lane
 * @param {number} x
 * @param {number} z
 */
function laneHeight(lane, x, z) {
  const s = START_Z - z
  const lateralExcess = Math.max(0, Math.abs(x - lane.x) - ROAD_HALF)
  const endExcess = Math.max(0, s - LANE_LEN)
  const base = profile(lane.grade, Math.min(s, LANE_LEN))
  return Math.max(0, base - Math.hypot(lateralExcess, endExcess) / BANK_RATIO)
}

/**
 * Tinggi permukaan (m) di (x, z). 0 di luar HILL.box. Di dalamnya nilai maksimum sumbangan
 * ketiga lajur (spec §10.4), jadi tanggul yang bertumpuk membentuk punggungan.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function heightAt(x, z) {
  if (!inBox(x, z)) return 0
  let h = 0
  for (const lane of LANES) h = Math.max(h, laneHeight(lane, x, z))
  return h
}

/**
 * Zona di (x, z): null di luar HILL.box. 'hill' untuk apron, badan jalan, dan landasan atas;
 * 'hill-verge' untuk bahu; 'hill-grass' untuk tanggul dan rumput di dalam box.
 * `lane` (indeks ke HILL.lanes) dan `s` (m dari awal lengkung bawah) hanya ada di jalan dan
 * bahu lajur; di apron dan rumput keduanya null.
 * @param {number} x
 * @param {number} z
 * @returns {null | { zone: 'hill' | 'hill-verge' | 'hill-grass', lane: number | null, s: number | null }}
 */
export function hillQuery(x, z) {
  if (!inBox(x, z)) return null
  const s = START_Z - z
  if (s >= 0 && s <= LANE_LEN) {
    for (let i = 0; i < LANES.length; i++) {
      const d = Math.abs(x - LANES[i].x)
      if (d <= LANE_W / 2) return { zone: 'hill', lane: i, s }
      if (d <= ROAD_HALF) return { zone: 'hill-verge', lane: i, s }
    }
  }
  if (x >= APRON.x0 && x <= APRON.x1 && z >= APRON.z0 && z <= APRON.z1) {
    return { zone: 'hill', lane: null, s: null }
  }
  return { zone: 'hill-grass', lane: null, s: null }
}

/**
 * Sudut pitch mobil (rad, + = hidung naik) dari tinggi as depan dan as belakang:
 * atan2(heightAt(depan) − heightAt(belakang), wheelbase), depan/belakang = (x, z) ±
 * (wheelbase/2)·(sin h, cos h). Dipakai untuk slope drivetrain dan pitch mesh sekaligus.
 * @param {number} x
 * @param {number} z
 * @param {number} h heading (rad)
 * @param {number} wheelbase (m)
 * @returns {number}
 */
export function pitchAt(x, z, h, wheelbase) {
  const dx = (wheelbase / 2) * Math.sin(h)
  const dz = (wheelbase / 2) * Math.cos(h)
  return Math.atan2(heightAt(x + dx, z + dz) - heightAt(x - dx, z - dz), wheelbase)
}
