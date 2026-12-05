// Geometri satu petak peta nyata, dalam meter sesi: tanah dari kisi tinggi, pita aspal per jalan,
// garis tepi, dan garis tengah putus-putus. Hasilnya larik posisi/indeks polos; tile-mesh.js yang
// membungkusnya ke three.js. Murni: tanpa DOM dan three.js, dimuat di Node.
// Tiap verteks dibuat di meter lokal petak lalu dibawa ke frame sesi lewat toSession (lon/lat,
// ruling R6), dan tingginya dari gridHeight yang sama dengan RealWorld.heightAt dikurangi baseHeight.
// Jalan dipotong ke batas petak sendiri: margin 20 m sudah digambar oleh petak tetangga, dan di
// margin kisi petak ini hanya punya tinggi tepi, bukan tinggi tanah tetangga yang sebenarnya.
import { tileFrame, gridHeight, clipSegment } from '../vendor/peta-inti/index.js'

/** Sub-sel tanah per sel kisi tinggi: segitiga kisi 19 m menyimpang sampai 0.5 m dari bilinear
 *  di Dago (diukur dari paket Task 4); dibagi 4, simpangannya ≤ 0.03 m, di bawah lift aspal. */
export const GROUND_SUB = 4
/** Lift aspal di atas tanah (m), ditambah WIDTH_LIFT per meter lebar: di persilangan jalan yang
 *  lebih lebar ada di atas. Selisih lebar > LINE_LIFT / WIDTH_LIFT (1.5 m) juga menutup garis
 *  jalan yang lebih sempit. */
export const ASPHALT_LIFT = 0.05
export const WIDTH_LIFT = 0.01
/** Garis putih di atas aspalnya sendiri (m). */
export const LINE_LIFT = 0.015
export const EDGE_LINE_W = 0.12
/** Jarak tengah garis tepi dari tepi aspal (m), seperti garis tepi bundaran. */
export const EDGE_LINE_INSET = 0.2
export const CENTRE_LINE_W = 0.15
export const DASH_ON = 3
export const DASH_OFF = 6
/** Batas pengali miter di tikungan tajam, supaya pita tidak memanjang tanpa batas. */
const MITER_LIMIT = 2
const SAME_POINT_M2 = 1e-6

export const asphaltLift = (width) => ASPHALT_LIFT + WIDTH_LIFT * width
export const lineLift = (width) => asphaltLift(width) + LINE_LIFT

/**
 * @param {{toLonLat: (p: number[]) => number[]}} frame frame lokal petak (tileFrame)
 * @param {(lonLat: number[]) => number[]} lonLatToSession misalnya RealWorld.toSession
 * @returns {(x: number, z: number) => number[]} meter lokal petak → [x, z] meter sesi
 */
export function tileToSession(frame, lonLatToSession) {
  return (x, z) => lonLatToSession(frame.toLonLat([x, z]))
}

function checkInputs(tile, toSession, baseHeight) {
  const n = tile?.heights?.cells
  const data = tile?.heights?.data
  if (!Number.isInteger(n) || n < 1 || !Array.isArray(data) || data.length !== (n + 1) ** 2) {
    throw new TypeError(`tileGeometry(${tile?.key}): heights harus kisi (cells+1)² titik`)
  }
  if (!Array.isArray(tile.roads)) throw new TypeError(`tileGeometry(${tile.key}): roads harus larik`)
  if (typeof toSession !== 'function') throw new TypeError('tileGeometry: toSession harus fungsi (x, z) → [x, z]')
  if (!Number.isFinite(baseHeight)) throw new TypeError(`tileGeometry: baseHeight harus angka hingga, dapat ${baseHeight}`)
}

function context(tile, toSession, baseHeight) {
  checkInputs(tile, toSession, baseHeight)
  const frame = tileFrame(tile.key)
  return { frame, toSession, height: (lx, lz) => gridHeight(tile.heights, frame, lx, lz) - baseHeight }
}

// ---------------------------------------------------------------- penyangga verteks
const makeBuf = () => ({ pos: [], idx: [] })
const finishBuf = ({ pos, idx }) => ({ pos: Float32Array.from(pos), idx: Uint32Array.from(idx) })

function pushVertex(buf, ctx, lx, lz, lift) {
  const [x, z] = ctx.toSession(lx, lz)
  buf.pos.push(x, ctx.height(lx, lz) + lift, z)
}

/** a → b dan c → d satu sisi, a → c sepanjang jalan: (a, c, b) dan (b, c, d) menghadap ke atas. */
function pushQuad(idx, a, b, c, d) {
  idx.push(a, c, b, b, c, d)
}

/** Tambah titik ke potongan datar [x0, z0, …], kecuali sama dengan titik terakhir. */
function appendPoint(run, [x, z]) {
  const n = run.length
  if (n >= 2 && (run[n - 2] - x) ** 2 + (run[n - 1] - z) ** 2 < SAME_POINT_M2) return
  run.push(x, z)
}

// ---------------------------------------------------------------- tanah
/** Kisi (cells·GROUND_SUB + 1)² verteks dari pojok barat-laut, baris ke selatan. */
function groundBuf(ctx, cells) {
  const n = cells * GROUND_SUB
  const side = n + 1
  const pos = new Float32Array(side * side * 3)
  let k = 0
  for (let j = 0; j <= n; j++) {
    const lz = (j / n) * ctx.frame.h
    for (let i = 0; i <= n; i++) {
      const lx = (i / n) * ctx.frame.w
      const [x, z] = ctx.toSession(lx, lz)
      pos[k++] = x
      pos[k++] = ctx.height(lx, lz)
      pos[k++] = z
    }
  }
  const idx = new Uint32Array(n * n * 6)
  k = 0
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * side + i
      idx.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], k)
      k += 6
    }
  }
  return { pos, idx }
}

/** Tanah petak: {pos, idx} dalam meter sesi. */
export function groundGeometry(tile, toSession, baseHeight) {
  return groundBuf(context(tile, toSession, baseHeight), tile.heights.cells)
}

// ---------------------------------------------------------------- jalan
/** Potongan polyline datar di dalam kotak; tiap kali jalan keluar kotak, potongan baru. */
function clipRun(pts, box) {
  const runs = []
  let run = null
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const cut = clipSegment([pts[k], pts[k + 1]], [pts[k + 2], pts[k + 3]], box)
    if (!cut) {
      run = null
      continue
    }
    if (!run || cut.t0 > 0) {
      run = [...cut.a]
      runs.push(run)
    }
    appendPoint(run, cut.b)
    if (cut.t1 < 1) run = null
  }
  return runs.filter((r) => r.length >= 4)
}

/** Jalan petak dipotong ke [0, w] × [0, h] petak itu: [{road, runs: [[x0, z0, …] meter lokal]}]. */
export function roadRuns(tile, frame) {
  const box = { minX: 0, minZ: 0, maxX: frame.w, maxZ: frame.h }
  return tile.roads
    .map((road) => ({ road, runs: clipRun(road.pts, box) }))
    .filter(({ runs }) => runs.length > 0)
}

function unitDir(run, k) {
  const dx = run[2 * k + 2] - run[2 * k]
  const dz = run[2 * k + 3] - run[2 * k + 1]
  const len = Math.hypot(dx, dz)
  return [dx / len, dz / len]
}

/** Per titik: normal satuan (−dz, dx) arah rata-rata kedua segmennya, dan pengali miter. */
function pointNormals(run) {
  const n = run.length / 2
  const out = new Float64Array(n * 3)
  for (let k = 0; k < n; k++) {
    const prev = k > 0 ? unitDir(run, k - 1) : null
    const next = k < n - 1 ? unitDir(run, k) : null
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

/** Pita selebar 2·halfW yang tengahnya `lateral` m dari garis jalan (+ = sisi normal). */
function pushRibbon(buf, ctx, run, normals, lateral, halfW, lift) {
  const n = run.length / 2
  if (n < 2) return
  const base = buf.pos.length / 3
  for (let k = 0; k < n; k++) {
    const nx = normals[3 * k] * normals[3 * k + 2]
    const nz = normals[3 * k + 1] * normals[3 * k + 2]
    for (const off of [lateral + halfW, lateral - halfW]) {
      pushVertex(buf, ctx, run[2 * k] + nx * off, run[2 * k + 1] + nz * off, lift)
    }
  }
  for (let k = 0; k < n - 1; k++) pushQuad(buf.idx, base + 2 * k, base + 2 * k + 1, base + 2 * k + 2, base + 2 * k + 3)
}

function arcLengths(run) {
  const cum = new Float64Array(run.length / 2)
  for (let k = 1; k < cum.length; k++) {
    cum[k] = cum[k - 1] + Math.hypot(run[2 * k] - run[2 * k - 2], run[2 * k + 1] - run[2 * k - 1])
  }
  return cum
}

/** Titik di jarak s sepanjang segmen k (cum[k] ≤ s ≤ cum[k + 1]). */
function pointAt(run, cum, s, k) {
  const len = cum[k + 1] - cum[k]
  const t = len > 0 ? (s - cum[k]) / len : 0
  return [run[2 * k] + (run[2 * k + 2] - run[2 * k]) * t, run[2 * k + 1] + (run[2 * k + 3] - run[2 * k + 1]) * t]
}

/** Garis tengah putus-putus: potongan DASH_ON m tiap DASH_ON + DASH_OFF m, mulai dari awal potongan. */
export function dashRuns(run) {
  const cum = arcLengths(run)
  const total = cum[cum.length - 1]
  const lastSeg = cum.length - 2
  const dashes = []
  let k = 0
  for (let s0 = 0; s0 < total; s0 += DASH_ON + DASH_OFF) {
    const s1 = Math.min(s0 + DASH_ON, total)
    while (k < lastSeg && cum[k + 1] < s0) k++
    const dash = [...pointAt(run, cum, s0, k)]
    let j = k
    while (j < lastSeg && cum[j + 1] < s1) {
      j++
      appendPoint(dash, [run[2 * j], run[2 * j + 1]])
    }
    appendPoint(dash, pointAt(run, cum, s1, j))
    if (dash.length >= 4) dashes.push(dash)
  }
  return dashes
}

function addRoadRun(asphalt, lines, ctx, road, run) {
  const half = road.width / 2
  const normals = pointNormals(run)
  pushRibbon(asphalt, ctx, run, normals, 0, half, asphaltLift(road.width))
  const lift = lineLift(road.width)
  const edge = half - EDGE_LINE_INSET
  if (edge > EDGE_LINE_W / 2) {
    for (const side of [1, -1]) pushRibbon(lines, ctx, run, normals, side * edge, EDGE_LINE_W / 2, lift)
  }
  if (road.oneway || road.lanes < 2) return
  for (const dash of dashRuns(run)) pushRibbon(lines, ctx, dash, pointNormals(dash), 0, CENTRE_LINE_W / 2, lift)
}

/** Aspal dan garis putih semua jalan petak: {asphalt: {pos, idx}, lines: {pos, idx}} meter sesi. */
export function roadGeometry(tile, toSession, baseHeight) {
  const ctx = context(tile, toSession, baseHeight)
  const asphalt = makeBuf()
  const lines = makeBuf()
  for (const { road, runs } of roadRuns(tile, ctx.frame)) {
    for (const run of runs) addRoadRun(asphalt, lines, ctx, road, run)
  }
  return { asphalt: finishBuf(asphalt), lines: finishBuf(lines) }
}

/**
 * Semua geometri petak.
 * @param {object} tile petak format v1
 * @param {(x: number, z: number) => number[]} toSession meter lokal petak → meter sesi (tileToSession)
 * @param {number} baseHeight index.baseHeight paket
 */
export function tileGeometry(tile, toSession, baseHeight) {
  return { ground: groundGeometry(tile, toSession, baseHeight), ...roadGeometry(tile, toSession, baseHeight) }
}

/**
 * Polyline jalan untuk minimap, dalam meter sesi, dengan kotak pembatas untuk pemangkasan.
 * @returns {Array<{width: number, pts: Float64Array, minX: number, maxX: number, minZ: number, maxZ: number}>}
 */
export function minimapRoads(tile, toSession) {
  const frame = tileFrame(tile.key)
  return roadRuns(tile, frame).flatMap(({ road, runs }) => runs.map((run) => {
    const pts = new Float64Array(run.length)
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (let k = 0; k < run.length; k += 2) {
      const [x, z] = toSession(run[k], run[k + 1])
      pts[k] = x
      pts[k + 1] = z
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z)
    }
    return { width: road.width, pts, minX, maxX, minZ, maxZ }
  }))
}
