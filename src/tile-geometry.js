// Geometri satu petak peta nyata, dalam meter sesi: tanah dari kisi tinggi, pita aspal per jalan,
// garis tepi, dan garis tengah putus-putus. Hasilnya larik posisi/indeks polos; tile-mesh.js yang
// membungkusnya ke three.js. Murni: tanpa DOM dan three.js, dimuat di Node.
// Tiap verteks dibuat di meter lokal petak lalu dibawa ke frame sesi lewat toSession (lon/lat,
// ruling R6), dan tingginya dari gridHeight yang sama dengan RealWorld.heightAt dikurangi baseHeight.
// Jalan menempel di tanah yang digambar (tile-drape.js) dengan lift yang sama untuk semua lebar, dan
// hanya di dalam petak sendiri: margin 20 m digambar oleh petak tetangga di tanahnya sendiri.
// Di persilangan, jalan yang lebih lebar menang lewat urutan gambar (roadDrawBuffer), bukan tinggi.
import { tileFrame, gridHeight, clipSegment } from '../vendor/peta-inti/index.js'
import { createDraper, drapeBuffer } from './tile-drape.js'
import { tileJunctions, joinedRuns } from './tile-junctions.js'
import { ribbonFolds, sidePoint } from './ribbon-folds.js'

/** Sub-sel tanah per sel kisi tinggi: segitiga kisi 19 m menyimpang sampai 0.5 m dari bilinear
 *  di Dago (diukur dari paket Task 4); dibagi 4, simpangannya ≤ 0.03 m, di bawah lift aspal. */
export const GROUND_SUB = 4
/** Lift aspal di atas mesh tanah (m), sama untuk semua lebar: roda tidak terbenam di jalan lebar. */
export const ASPHALT_LIFT = 0.05
/** Lift garis putih di atas mesh tanah (m): 5 mm di atas aspal. */
export const LINE_LIFT = 0.055
export const EDGE_LINE_W = 0.12
/** Jarak tengah garis tepi dari tepi aspal (m), seperti garis tepi bundaran. */
export const EDGE_LINE_INSET = 0.2
export const CENTRE_LINE_W = 0.15
export const DASH_ON = 3
export const DASH_OFF = 6
/** Garis rute kuning di atas jalan (Task 10): lebar, dan lift 1.5 mm di atas garis putih. */
export const ROUTE_LINE_W = 0.25
export const ROUTE_LIFT = LINE_LIFT + 0.0015
/** Garis tengah putus-putus yang berjalan di sepanjang rute digambar ulang di atas garis rute, 0.5 mm
 *  di atasnya (fix round 1), supaya marka lajur tetap terlihat. */
export const ROUTE_DASH_LIFT = ROUTE_LIFT + 0.0005
/** Garis tengah dianggap di sepanjang rute kalau semua titiknya sedekat ini ke garis rute (m). Garis
 *  tengah jalan yang memotong rute (3 m, tegak lurus) punya ujung 1.5 m dari rute, jadi tidak ikut. */
const DASH_ON_ROUTE_M = 0.5
/** Garis tengah per potong antrean saat mencari yang di sepanjang rute. */
const DASH_CHUNK = 20
/** Panjang pita rute paling banyak per potong antrean berbatas waktu (m). */
export const ROUTE_CHUNK_M = 100
/** Jarak titik pita rute paling jauh (m): rute OSRM bisa berjarak ratusan meter antar titik. */
const ROUTE_POINT_STEP_M = 4
/** Batas pengali miter di tikungan tajam, supaya pita tidak memanjang tanpa batas. */
const MITER_LIMIT = 2
const SAME_POINT_M2 = 1e-6
/** Pita jalan dipotong ke petak yang diperlebar sebanyak lebar jalan + ini (m), supaya ujung pita
 *  tidak meninggalkan baji kosong di tepi petak; bagian di luar petak dibuang saat menempel. */
const RUN_PAD_M = 1

/** Kelas lebar jalan (m, dibulatkan): satu lapisan gambar per kelas, yang lebih lebar di atas. */
export const widthClass = (width) => Math.round(width)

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
  const n = tile.heights.cells * GROUND_SUB
  const height = (lx, lz) => gridHeight(tile.heights, frame, lx, lz) - baseHeight
  return { frame, n, nodes: groundNodes(frame, n, toSession, height) }
}

/** Posisi sesi [x, y, z] simpul tanah: (n + 1)² simpul dari pojok barat-laut, baris ke selatan. */
function groundNodes(frame, n, toSession, height) {
  const nodes = new Float64Array((n + 1) ** 2 * 3)
  let k = 0
  for (let j = 0; j <= n; j++) {
    const lz = (j / n) * frame.h
    for (let i = 0; i <= n; i++) {
      const lx = (i / n) * frame.w
      const [x, z] = toSession(lx, lz)
      nodes[k++] = x
      nodes[k++] = height(lx, lz)
      nodes[k++] = z
    }
  }
  return nodes
}

/** Tambah titik ke potongan datar [x0, z0, …], kecuali sama dengan titik terakhir; true kalau ditambah. */
function appendPoint(run, [x, z]) {
  const n = run.length
  if (n >= 2 && (run[n - 2] - x) ** 2 + (run[n - 1] - z) ** 2 < SAME_POINT_M2) return false
  run.push(x, z)
  return true
}

// ---------------------------------------------------------------- tanah
/** Mesh tanah: simpul kisi, dua segitiga per sub-sel dengan diagonal (i + 1, j)–(i, j + 1). */
function groundBuf({ n, nodes }) {
  const side = n + 1
  const idx = new Uint32Array(n * n * 6)
  let k = 0
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * side + i
      idx[k++] = a
      idx[k++] = a + side
      idx[k++] = a + 1
      idx[k++] = a + 1
      idx[k++] = a + side
      idx[k++] = a + side + 1
    }
  }
  return { pos: Float32Array.from(nodes), nrm: vertexNormals(nodes, idx), idx }
}

/** Normal halus per simpul: jumlah normal segitiga di sekitarnya (berbobot luas), dinormalkan.
 *  Rumusnya sama dengan BufferGeometry.computeVertexNormals, tetapi di larik polos: sekitar
 *  0.5 ms per petak, bukan 2 ms, supaya muat di satu potong antrean berbatas waktu. */
function vertexNormals(nodes, idx) {
  const sum = new Float64Array(nodes.length)
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3
    const b = idx[t + 1] * 3
    const c = idx[t + 2] * 3
    const cbx = nodes[c] - nodes[b], cby = nodes[c + 1] - nodes[b + 1], cbz = nodes[c + 2] - nodes[b + 2]
    const abx = nodes[a] - nodes[b], aby = nodes[a + 1] - nodes[b + 1], abz = nodes[a + 2] - nodes[b + 2]
    const nx = cby * abz - cbz * aby
    const ny = cbz * abx - cbx * abz
    const nz = cbx * aby - cby * abx
    for (const v of [a, b, c]) {
      sum[v] += nx
      sum[v + 1] += ny
      sum[v + 2] += nz
    }
  }
  const nrm = new Float32Array(nodes.length)
  for (let v = 0; v < sum.length; v += 3) {
    const len = Math.hypot(sum[v], sum[v + 1], sum[v + 2])
    nrm[v] = sum[v] / len
    nrm[v + 1] = sum[v + 1] / len
    nrm[v + 2] = sum[v + 2] / len
  }
  return nrm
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

/** Seperti clipRun, untuk run sambungan: tiap potongan membawa keterangan tiap segmennya (segs), dan
 *  whole = tidak ada segmen yang terpotong kotak (jalan tertutup tetap tertutup). */
function clipJoinedRun(pts, segs, box) {
  const runs = []
  let run = null
  let whole = true
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const cut = clipSegment([pts[k], pts[k + 1]], [pts[k + 2], pts[k + 3]], box)
    if (!cut || cut.t0 > 0 || cut.t1 < 1) whole = false
    if (!cut) {
      run = null
      continue
    }
    if (!run || cut.t0 > 0) {
      run = { pts: [...cut.a], segs: [] }
      runs.push(run)
    }
    if (appendPoint(run.pts, cut.b)) run.segs.push(segs[k / 2])
    if (cut.t1 < 1) run = null
  }
  return { runs: runs.filter((r) => r.pts.length >= 4), whole }
}

const paddedBox = (frame, pad) => ({ minX: -pad, minZ: -pad, maxX: frame.w + pad, maxZ: frame.h + pad })

/** Jalan petak dipotong ke [0, w] × [0, h] petak itu: [{road, runs: [[x0, z0, …] meter lokal]}]. */
export function roadRuns(tile, frame) {
  const box = paddedBox(frame, 0)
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

/** Per titik: normal satuan (−dz, dx) arah rata-rata kedua segmennya, dan pengali miter. Run
 *  tertutup (titik terakhir = titik pertama) mendapat miter juga di titik tutupnya (R22). */
function pointNormals(run, closed = false) {
  const n = run.length / 2
  const wrap = closed && n >= 4
  const out = new Float64Array(n * 3)
  for (let k = 0; k < n; k++) {
    const prev = k > 0 ? unitDir(run, k - 1) : wrap ? unitDir(run, n - 2) : null
    const next = k < n - 1 ? unitDir(run, k) : wrap ? unitDir(run, 0) : null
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

/** Kuad a, c, d, b cembung? Semua sudutnya berbelok ke arah yang sama (z silang bertanda sama). */
function isConvex(q) {
  let sign = 0
  for (let k = 0; k < 8; k += 2) {
    const ex = q[(k + 2) % 8] - q[k]
    const ez = q[(k + 3) % 8] - q[k + 1]
    const fx = q[(k + 4) % 8] - q[(k + 2) % 8]
    const fz = q[(k + 5) % 8] - q[(k + 3) % 8]
    const turn = ex * fz - ez * fx
    if (turn * sign < 0) return false
    if (turn !== 0) sign = turn
  }
  return sign !== 0
}

/** Satu ruas pita dari pasangan sisi prev ke pair. Sisi a → b lalu c → d: segi empat (a, c, d, b)
 *  menghadap ke atas seperti segitiga (a, c, b) dan (b, c, d); kuad yang tidak cembung dikirim sebagai
 *  dua segitiga, dan sisi yang tinggal di pivot lipatan (ribbon-folds.js) menyisakan satu segitiga. */
function drapeSegment(target, prev, pair) {
  const plusHeld = pair[0] === prev[0] && pair[1] === prev[1]
  const minusHeld = pair[2] === prev[2] && pair[3] === prev[3]
  if (plusHeld && minusHeld) return
  if (plusHeld || minusHeld) {
    const moved = plusHeld ? [pair[2], pair[3]] : [pair[0], pair[1]]
    target.drape(target.buf, [prev[0], prev[1], ...moved, prev[2], prev[3]], target.lift)
    return
  }
  const quad = [prev[0], prev[1], pair[0], pair[1], pair[2], pair[3], prev[2], prev[3]]
  if (isConvex(quad)) {
    target.drape(target.buf, quad, target.lift)
  } else {
    target.drape(target.buf, [prev[0], prev[1], pair[0], pair[1], prev[2], prev[3]], target.lift)
    target.drape(target.buf, [prev[2], prev[3], pair[0], pair[1], pair[2], pair[3]], target.lift)
  }
}

/** Pita selebar 2·halfW yang tengahnya `lateral` m dari garis jalan (+ = sisi normal), titik from
 *  sampai to, ditempel di tanah + lift. folds: keputusan lipatan run (ribbonFolds), dipakai bersama
 *  oleh semua pita run itu. */
function pushRibbon(target, run, folds, lateral, halfW, from = 0, to = run.length / 2 - 1) {
  let prev = null
  for (let k = from; k <= to; k++) {
    const pair = [...sidePoint(folds, k, lateral + halfW), ...sidePoint(folds, k, lateral - halfW)]
    if (prev) drapeSegment(target, prev, pair)
    prev = pair
  }
}

/** Pita selebar 2·halfW tepat di sepanjang polyline itu sendiri (garis tengah, garis rute). */
function pushLine(target, run, halfW) {
  pushRibbon(target, run, ribbonFolds(run, pointNormals(run), halfW), 0, halfW)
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

/** Rentang titik [from, to] untuk segmen berurutan dengan nilai sama: [[from, to, value]]. */
function segmentSpans(values) {
  const spans = []
  for (let i = 0; i < values.length; i++) {
    const last = spans.at(-1)
    if (last && last[1] === i && last[2] === values[i]) last[1] = i + 1
    else spans.push([i, i + 1, values[i]])
  }
  return spans
}

const dashed = (road) => !road.oneway && road.lanes >= 2

/** Di titik k tempat run berganti lebar (halfIn → halfOut), ujung siku jalan yang lebih lebar dulu
 *  menonjol melewati garis miter di sisi dalam tikungan, lebih jauh dari tepi jalan yang sempit.
 *  Segitiga (titik k, sudut siku, titik miter) mengembalikan aspal itu, seperti sebelum disambung. */
function widthStepCorner(target, run, normals, k, halfIn, halfOut) {
  const wide = Math.max(halfIn, halfOut)
  const [ix, iz] = unitDir(run, k - 1)
  const [wx, wz] = halfOut > halfIn ? unitDir(run, k) : [ix, iz]
  const nx = normals[3 * k] * normals[3 * k + 2]
  const nz = normals[3 * k + 1] * normals[3 * k + 2]
  const back = nx * ix + nz * iz
  if (Math.abs(back) < 1e-9) return
  const side = back > 0 ? -1 : 1                      // sisi dalam: titik miter di belakang ujung siku masuk
  const x = run[2 * k]
  const z = run[2 * k + 1]
  const corner = [x - wz * side * wide, z + wx * side * wide]
  const miter = [x + nx * side * wide, z + nz * side * wide]
  const shoelace = (corner[0] - x) * (miter[1] - z) - (corner[1] - z) * (miter[0] - x)
  const tri = shoelace < 0 ? [x, z, ...corner, ...miter] : [x, z, ...miter, ...corner]   // menghadap ke atas
  target.drape(target.buf, tri, target.lift)
}

/** Aspal dan garis tepi satu potongan run, lebar per jalan sumber (miter bersama di sambungan), lalu
 *  garis tengah putus-putus di bagian yang jalannya dua arah dengan 2 lajur atau lebih. Perpanjangan
 *  ujung sempit (seg.ext) tidak diberi garis tengah: ia di bawah jalan lebar, dan garis tengah di atas
 *  rute digambar ulang di atas semuanya (review M1). Satu keputusan lipatan untuk semua pita (QA T1). */
function addRoadRun(layer, drape, roads, { pts: run, segs }, closed) {
  const widths = segmentSpans(segs.map((seg) => seg.road))
  const reach = Math.max(...widths.map(([, , r]) => roads[r].width / 2))
  const normals = pointNormals(run, closed)
  const folds = ribbonFolds(run, normals, reach, closed)
  const asphalt = { drape, buf: layer.asphalt, lift: ASPHALT_LIFT }
  const lines = { drape, buf: layer.lines, lift: LINE_LIFT }
  for (const [i, [from, to, r]] of widths.entries()) {
    const half = roads[r].width / 2
    pushRibbon(asphalt, run, folds, 0, half, from, to)
    const before = i > 0 ? roads[widths[i - 1][2]].width / 2 : half
    if (before !== half) widthStepCorner(asphalt, run, normals, from, before, half)
    const edge = half - EDGE_LINE_INSET
    if (edge > EDGE_LINE_W / 2) {
      for (const side of [1, -1]) pushRibbon(lines, run, folds, side * edge, EDGE_LINE_W / 2, from, to)
    }
  }
  for (const [from, to, on] of segmentSpans(segs.map((seg) => !seg.ext && dashed(roads[seg.road])))) {
    if (!on) continue
    for (const dash of dashRuns(run.slice(2 * from, 2 * to + 2))) {
      pushLine(lines, dash, CENTRE_LINE_W / 2)
      layer.dashes.push(dash)
    }
  }
}

/** Keterangan tiap segmen run: jalan sumbernya, dan apakah ia perpanjangan ujung sempit. */
function runSegments(run) {
  const last = run.segRoads.length - 1
  return run.segRoads.map((road, i) => ({ road, ext: (i === 0 && run.extend[0] > 0) || (i === last && run.extend[1] > 0) }))
}

/** Lapisan aspal dan garis per kelas lebar, diisi satu run (joinedRuns) per add(); finish() memberi
 *  lapisan urut dari yang sempit: [{width, asphalt, lines}] meter sesi. dashes() memberi semua garis
 *  tengah putus-putus petak dalam meter lokal, untuk digambar ulang di atas garis rute. */
function roadLayerBuilder(ctx, drape, roads) {
  const byClass = new Map()
  return {
    add(run) {
      const cls = widthClass(run.road.width)
      if (!byClass.has(cls)) byClass.set(cls, { width: cls, asphalt: drapeBuffer(), lines: drapeBuffer(), dashes: [] })
      const pad = Math.max(...run.pieces.map((p) => roads[p.road].width)) + RUN_PAD_M
      const { runs, whole } = clipJoinedRun(run.pts, runSegments(run), paddedBox(ctx.frame, pad))
      for (const part of runs) addRoadRun(byClass.get(cls), drape, roads, part, run.closed && whole)
    },
    dashes: () => [...byClass.values()].flatMap((l) => l.dashes),
    finish: () => [...byClass.values()]
      .filter((l) => l.asphalt.idx.length > 0 || l.lines.idx.length > 0)
      .sort((a, b) => a.width - b.width)
      .map((l) => ({ width: l.width, asphalt: l.asphalt.finish(), lines: l.lines.finish() })),
  }
}

// ---------------------------------------------------------------- garis rute
/** Potongan datar dengan titik sisipan, supaya jarak antar titik ≤ step m. */
function densify(run, step) {
  const out = [run[0], run[1]]
  for (let k = 2; k + 1 < run.length; k += 2) {
    const ax = run[k - 2], az = run[k - 1]
    const pieces = Math.ceil(Math.hypot(run[k] - ax, run[k + 1] - az) / step)
    for (let p = 1; p <= pieces; p++) out.push(ax + ((run[k] - ax) * p) / pieces, az + ((run[k + 1] - az) * p) / pieces)
  }
  return out
}

/**
 * Pita rute kuning petak ini, bertahap: satu potong per ROUTE_CHUNK_M m pita. Garis rute dipotong ke
 * petak seperti jalan, menempel di tanah + ROUTE_LIFT, dan bagian di luar petak dibuang saat menempel.
 * @returns {Generator<void, {pos: Float32Array, nrm: Float32Array, idx: Uint32Array}|null, void>}
 */
function* routeSteps(drape, runs) {
  const target = { drape, buf: drapeBuffer(), lift: ROUTE_LIFT }
  const chunk = Math.round(ROUTE_CHUNK_M / ROUTE_POINT_STEP_M)
  for (const run of runs) {
    const dense = densify(run, ROUTE_POINT_STEP_M)
    const folds = ribbonFolds(dense, pointNormals(dense), ROUTE_LINE_W / 2)
    const last = dense.length / 2 - 1
    for (let k = 0; k < last; k += chunk) {
      pushRibbon(target, dense, folds, 0, ROUTE_LINE_W / 2, k, Math.min(last, k + chunk))
      yield
    }
  }
  const route = target.buf.finish()
  return route.idx.length > 0 ? route : null
}

/** Garis rute petak ini dalam meter lokal, dipotong ke petak yang diperlebar. */
function routeRuns(ctx, routeLonLat) {
  const local = routeLonLat.flatMap((p) => ctx.frame.toXZ(p))
  return clipRun(local, paddedBox(ctx.frame, ROUTE_LINE_W + DASH_ON_ROUTE_M + RUN_PAD_M))
}

/** Jarak kuadrat titik (x, z) ke segmen (ax, az)–(bx, bz). */
function segmentDist2(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az
  const len2 = dx * dx + dz * dz
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0
  return (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2
}

function nearRoute(runs, x, z) {
  const limit2 = DASH_ON_ROUTE_M * DASH_ON_ROUTE_M
  for (const run of runs) {
    for (let k = 0; k + 3 < run.length; k += 2) {
      if (segmentDist2(x, z, run[k], run[k + 1], run[k + 2], run[k + 3]) <= limit2) return true
    }
  }
  return false
}

const alongRoute = (runs, dash) => {
  for (let k = 0; k < dash.length; k += 2) if (!nearRoute(runs, dash[k], dash[k + 1])) return false
  return true
}

/**
 * Garis tengah putus-putus yang berjalan di sepanjang rute, dipita lagi selebar CENTRE_LINE_W di
 * tanah + ROUTE_DASH_LIFT, supaya tampil di atas garis rute kuning. Bertahap, DASH_CHUNK per potong.
 * @returns {Generator<void, {pos: Float32Array, nrm: Float32Array, idx: Uint32Array}|null, void>}
 */
function* routeDashSteps(drape, runs, dashes) {
  if (runs.length === 0) return null
  const target = { drape, buf: drapeBuffer(), lift: ROUTE_DASH_LIFT }
  for (let k = 0; k < dashes.length; k += DASH_CHUNK) {
    for (const dash of dashes.slice(k, k + DASH_CHUNK)) {
      if (alongRoute(runs, dash)) pushLine(target, dash, CENTRE_LINE_W / 2)
    }
    yield
  }
  const out = target.buf.finish()
  return out.idx.length > 0 ? out : null
}

/**
 * Geometri petak yang dibangun bertahap untuk antrean berbatas waktu (time-boxed-queue.js): tiap
 * next() mengerjakan satu potong kecil (simpul tanah, penyangga tanah, graf simpang petak, satu run
 * jalan dari joinedRuns, lalu sepotong garis rute), dan potong terakhir mengembalikan hasil yang sama
 * dengan tileGeometry. Di Dago satu jalan ≤ 0.9 ms. Graf simpang masih satu potong sinkron; Task 4b
 * memecahnya ke antrean.
 * @returns {Generator<void, ReturnType<typeof tileGeometry>, void>}
 */
export function* tileGeometrySteps(tile, toSession, baseHeight, routeLonLat = null) {
  const ctx = context(tile, toSession, baseHeight)
  yield
  const ground = groundBuf(ctx)
  yield
  const drape = createDraper(ctx.frame, ctx.n, ctx.nodes)
  const { graph, shapes } = tileJunctions(tile)
  yield
  const roads = roadLayerBuilder(ctx, drape, tile.roads)
  for (const run of joinedRuns(tile, graph, shapes)) {
    roads.add(run)
    yield
  }
  const layers = roads.finish()
  if (!routeLonLat) return { ground, layers, route: null, routeDashes: null }
  const runs = routeRuns(ctx, routeLonLat)
  yield
  const route = yield* routeSteps(drape, runs)
  const routeDashes = yield* routeDashSteps(drape, runs, roads.dashes())
  return { ground, layers, route, routeDashes }
}

/**
 * Semua geometri petak sekaligus, dalam meter sesi.
 * @param {object} tile petak format v1
 * @param {(x: number, z: number) => number[]} toSession meter lokal petak → meter sesi (tileToSession)
 * @param {number} baseHeight index.baseHeight paket
 * @param {number[][]|null} [routeLonLat] index.route.lonlat paket, untuk garis rute di jalan
 * @returns {{ground: {pos: Float32Array, nrm: Float32Array, idx: Uint32Array},
 *   layers: Array<{width: number, asphalt: object, lines: object}>, route: object|null,
 *   routeDashes: object|null}}
 *   layers: satu per kelas lebar (widthClass), urut naik; asphalt dan lines masing-masing
 *   {pos, nrm, idx} dengan normal segitiga tanah di bawahnya. route: pita rute {pos, nrm, idx},
 *   atau null kalau tidak ada rute atau rute tidak lewat petak ini. routeDashes: garis tengah
 *   putus-putus di sepanjang rute untuk digambar di atas garis rute {pos, nrm, idx}, atau null.
 */
export function tileGeometry(tile, toSession, baseHeight, routeLonLat = null) {
  const steps = tileGeometrySteps(tile, toSession, baseHeight, routeLonLat)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

/** Warna [r, g, b] untuk `length / 3` verteks mulai dari col[start]; tulis langsung, bukan set()
 *  per verteks, supaya penggabungan 160 ribu verteks tetap di bawah 1 ms. */
function fillColor(col, start, length, [r, g, b]) {
  for (let o = start; o < start + length; o += 3) {
    col[o] = r
    col[o + 1] = g
    col[o + 2] = b
  }
}

/**
 * Semua jalan petak dalam satu penyangga untuk satu draw call: per kelas lebar dari yang sempit,
 * aspal lalu garisnya, lalu garis rute paling akhir. Digambar sesudah tanah tanpa menulis depth,
 * segitiga yang belakangan menimpa yang lebih dulu, jadi aspal jalan lebar menutup garis jalan
 * sempit di persilangan, dan garis rute tampil di atas semuanya, kecuali garis tengah putus-putus
 * di sepanjang rute yang digambar sekali lagi di atasnya (routeDashes, warna garis).
 * @param {Array<{width: number, asphalt: object, lines: object}>} layers dari tileGeometry, urut naik
 * @param {{asphalt: number[], lines: number[], route?: number[]}} colors RGB linear per jenis
 * @param {{pos: Float32Array, nrm: Float32Array, idx: Uint32Array}|null} [route] pita rute tileGeometry
 * @param {{pos: Float32Array, nrm: Float32Array, idx: Uint32Array}|null} [routeDashes] dari tileGeometry
 * @returns {{pos: Float32Array, nrm: Float32Array, idx: Uint32Array, col: Float32Array,
 *   parts: Array<{width: number|null, kind: string, start: number, count: number}>}} start/count di idx
 */
export function roadDrawBuffer(layers, colors, route = null, routeDashes = null) {
  const parts = layers.flatMap((l) => ['asphalt', 'lines'].map((kind) => ({ width: l.width, kind, buf: l[kind] })))
  if (route && route.idx.length > 0) parts.push({ width: null, kind: 'route', buf: route })
  if (routeDashes && routeDashes.idx.length > 0) parts.push({ width: null, kind: 'route-dashes', buf: routeDashes })
  const vertices = parts.reduce((sum, p) => sum + p.buf.pos.length / 3, 0)
  const out = { pos: new Float32Array(vertices * 3), nrm: new Float32Array(vertices * 3), col: new Float32Array(vertices * 3),
    idx: new Uint32Array(parts.reduce((sum, p) => sum + p.buf.idx.length, 0)), parts: [] }
  let v = 0
  let t = 0
  for (const { width, kind, buf } of parts) {
    out.pos.set(buf.pos, v * 3)
    out.nrm.set(buf.nrm, v * 3)
    fillColor(out.col, v * 3, buf.pos.length, kind === 'route-dashes' ? colors.lines : colors[kind])
    for (let k = 0; k < buf.idx.length; k++) out.idx[t + k] = buf.idx[k] + v
    out.parts.push({ width, kind, start: t, count: buf.idx.length })
    v += buf.pos.length / 3
    t += buf.idx.length
  }
  return out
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
