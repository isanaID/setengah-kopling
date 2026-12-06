// Panduan rute di peta nyata: titik rute terdekat dari mobil, sisa jarak sepanjang rute ke B (ujung
// garis rute, verdict KLAIM 5), arah ke rute saat mobil di luar rute, dan finis di dekat B. Juga teks
// HUD-nya dalam bahasa Indonesia dan sudut panah di layar. Murni: tanpa DOM dan three.js, dimuat di
// Node (tests/route-guide.test.js). Arah mengikuti konvensi repo: maju = (sin h, cos h), x timur, z selatan.

/** Lebih jauh dari ini dari garis rute = di luar rute (m). */
export const OFF_ROUTE_M = 15
/** Sedekat ini dengan B = sampai (m). */
export const FINISH_M = 12

/** Nama Indonesia per kelas jalan OSM (vendor/peta-inti/roads.js ROAD_KINDS); link ikut induknya. */
const KIND_LABEL = Object.freeze({
  motorway: 'Jalan tol', motorway_link: 'Jalan tol',
  trunk: 'Jalan arteri', trunk_link: 'Jalan arteri',
  primary: 'Jalan utama', primary_link: 'Jalan utama',
  secondary: 'Jalan sekunder', secondary_link: 'Jalan sekunder',
  tertiary: 'Jalan penghubung', tertiary_link: 'Jalan penghubung',
  unclassified: 'Jalan lokal',
  residential: 'Jalan permukiman',
  living_street: 'Jalan lingkungan',
  service: 'Jalan akses',
  track: 'Jalan tanah',
})
const UNKNOWN_KIND_LABEL = 'Jalan'

/** Rute datar [x0, z0, …] dari Float64Array datar (session.route) atau larik pasangan [x, z]. */
function flatRoute(route) {
  const flat = Array.isArray(route) && Array.isArray(route[0]) ? route.flat() : route
  const ok = flat != null && typeof flat.length === 'number' && flat.length >= 4 && flat.length % 2 === 0
    && Array.prototype.every.call(flat, Number.isFinite)
  if (!ok) throw new Error('Garis rute tidak bisa dipakai: perlu sedikitnya dua titik [x, z] berupa angka.')
  return Float64Array.from(flat)
}

function checkThreshold(name, value) {
  if (!Number.isFinite(value) || value < 0) throw new TypeError(`createRouteGuide: ${name} harus angka ≥ 0, dapat ${value}`)
}

/** Jarak kumulatif sepanjang rute di tiap titik. */
function arcLengths(pts) {
  const cum = new Float64Array(pts.length / 2)
  for (let k = 1; k < cum.length; k++) {
    cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1])
  }
  return cum
}

/** Titik terdekat tiap segmen rute: [{ x, z, d, s }] dengan s = jarak dari A sepanjang rute. */
function segmentPoints(pts, cum, x, z) {
  const out = []
  for (let k = 0; k + 1 < cum.length; k++) {
    const ax = pts[2 * k], az = pts[2 * k + 1]
    const dx = pts[2 * k + 2] - ax, dz = pts[2 * k + 3] - az
    const len2 = dx * dx + dz * dz
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0
    const px = ax + dx * t, pz = az + dz * t
    out.push({ x: px, z: pz, d: Math.hypot(x - px, z - pz), s: cum[k] + (cum[k + 1] - cum[k]) * t })
  }
  return out
}

/** Bagian rute sejauh ini (m) sepanjang rute dari titik terdekat dihitung sebagai lintasan lain. */
const OTHER_PASS_M = 50

/**
 * Titik terdekat (jarak dan panah), dan titik progres (sisa jarak). Di rute yang lewat dekat dirinya
 * sendiri, misalnya putaran dengan A = B, titik terdekat bisa ada di lintasan lain; titik progres
 * memilih yang terdekat di lintasan yang hampir sama dekat (selisih ≤ tieM) dan paling dekat ke
 * progres sebelumnya, supaya progres tidak melompat dari awal putaran ke ujungnya.
 */
function routePoints(points, prevS, tieM) {
  let nearest = points[0]
  for (const p of points) if (p.d < nearest.d) nearest = p
  let other = null
  for (const p of points) {
    if (Math.abs(p.s - nearest.s) > OTHER_PASS_M && p.d <= nearest.d + tieM && (!other || p.d < other.d)) other = p
  }
  const progress = other && Math.abs(other.s - prevS) < Math.abs(nearest.s - prevS) ? other : nearest
  return { nearest, progress }
}

/** Arah garis rute di jarak s (untuk panah saat mobil tepat di garis). */
function routeHeadingAt(pts, cum, s) {
  let k = 0
  while (k + 2 < cum.length && (cum[k + 1] <= s || cum[k + 1] === cum[k])) k++
  return Math.atan2(pts[2 * k + 2] - pts[2 * k], pts[2 * k + 3] - pts[2 * k + 1])
}

/**
 * @param {Float64Array|number[]|Array<[number, number]>} route garis rute dalam meter sesi:
 *   datar [x0, z0, …] (session.route) atau pasangan [[x, z], …]; titik terakhir = B
 * @param {{offRouteM?: number, finishM?: number}} [options]
 * @returns {{update: (x: number, z: number) => {onRoute: boolean, remainingM: number,
 *   nearest: {x: number, z: number, dist: number}, arrowH: number, finished: boolean, arrived: boolean}}}
 *   arrowH: arah mutlak dari mobil ke titik rute terdekat. finished: mobil pernah ≤ finishM dari B
 *   sesudah progres terjauhnya di rute melewati separuh rute (atau tinggal ≤ finishM), jadi rute
 *   putaran tidak selesai di titik awal; di rute putaran lompatan progres lebih dari separuh rute
 *   dalam satu update (melintasi sambungan A = B) diabaikan, jadi mundur melewati A juga tidak.
 *   Tetap true sesudahnya. arrived true hanya di update yang
 *   pertama kali mencapainya.
 */
export function createRouteGuide(route, { offRouteM = OFF_ROUTE_M, finishM = FINISH_M } = {}) {
  const pts = flatRoute(route)
  checkThreshold('offRouteM', offRouteM)
  checkThreshold('finishM', finishM)
  const cum = arcLengths(pts)
  const total = cum[cum.length - 1]
  const bx = pts[pts.length - 2], bz = pts[pts.length - 1]
  let finished = false
  let prevS = 0     // progres update sebelumnya (m dari A)
  let furthest = 0  // progres terjauh selama di rute
  // Rute putaran (A dan B ≤ finishM): lompatan progres lebih dari separuh putaran dalam satu update
  // hanya terjadi saat melintasi sambungan A = B (mundur melewati A), jadi tidak dihitung sebagai
  // sampai. Jalan pintas atau jalan sejajar yang melewatkan kurang dari separuh rute tetap dihitung.
  const isLoop = Math.hypot(pts[0] - bx, pts[1] - bz) <= finishM
  const advance = (s) => (!isLoop || s - furthest <= total / 2 ? Math.max(furthest, s) : furthest)
  const progressed = () => furthest >= total / 2 || total - furthest <= finishM
  return {
    update(x, z) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw new TypeError(`routeGuide.update: posisi harus angka hingga, dapat ${x}, ${z}`)
      const { nearest: p, progress } = routePoints(segmentPoints(pts, cum, x, z), prevS, offRouteM)
      const onRoute = p.d <= offRouteM
      prevS = progress.s
      if (onRoute) furthest = advance(progress.s)
      const arrived = !finished && progressed() && Math.hypot(x - bx, z - bz) <= finishM
      if (arrived) finished = true
      return {
        onRoute,
        remainingM: total - progress.s,
        nearest: { x: p.x, z: p.z, dist: p.d },
        arrowH: p.d > 1e-9 ? Math.atan2(p.x - x, p.z - z) : routeHeadingAt(pts, cum, p.s),
        finished,
        arrived,
      }
    },
  }
}

// ---------------------------------------------------------------- teks HUD

/** "850 m" di bawah 1 km, "3,2 km" (satu desimal, koma) dari 1 km. */
export function distanceText(m) {
  const metres = Math.round(m)
  if (metres < 1000) return `${metres} m`
  return `${(m / 1000).toFixed(1).replace('.', ',')} km`
}

/** Baris kedua HUD rute dari hasil update(). */
export function routeStatusText({ onRoute, remainingM, nearest, finished }) {
  if (finished) return 'Sampai di B'
  if (onRoute) return `Sisa ${distanceText(remainingM)} ke B`
  return `Di luar rute · ${distanceText(nearest.dist)}`
}

/**
 * Nama jalan untuk HUD: nama OSM, atau kelas jalannya dalam bahasa Indonesia kalau nama kosong
 * (paket menyimpan null, verdict KLAIM 2). '' kalau tidak ada jalan.
 * @param {{name?: string|null, kind?: string}|null|undefined} road objek road dari roadQuery
 */
export function roadLabel(road) {
  if (!road) return ''
  const name = typeof road.name === 'string' ? road.name.trim() : ''
  return name || KIND_LABEL[road.kind] || UNKNOWN_KIND_LABEL
}

/**
 * Sudut panah di layar, derajat searah jarum jam dari atas (heading-up seperti minimap). Sudut
 * kemudi positif berarti ke kiri, jadi layar memakai −(arrowH − carH), dibungkus ke (−180, 180].
 */
export function arrowScreenDeg(arrowH, carH) {
  let d = carH - arrowH
  d -= 2 * Math.PI * Math.floor((d + Math.PI) / (2 * Math.PI))   // ke [−π, π)
  if (d <= -Math.PI) d += 2 * Math.PI
  return (d * 180) / Math.PI
}
