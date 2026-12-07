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
import { ASPHALT_LIFT, LINE_LIFT, EDGE_LINE_W, EDGE_LINE_INSET, appendPoint, unitDir, pointNormals, pushRibbon,
  pushLine, arcLengths, pointAt } from './road-ribbon.js'
import { junctionCuts, trimmedRuns, junctionSteps, outsideSpans, raisedRoad } from './junction-geometry.js'

export { ASPHALT_LIFT, LINE_LIFT, EDGE_LINE_W, EDGE_LINE_INSET }
/** Sub-sel tanah per sel kisi tinggi: segitiga kisi 19 m menyimpang sampai 0.5 m dari bilinear
 *  di Dago (diukur dari paket Task 4); dibagi 4, simpangannya ≤ 0.03 m, di bawah lift aspal. */
export const GROUND_SUB = 4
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

/**
 * Tahap gambar (roadDrawBuffer): 'ground' sebelum aspal simpang, 'over' (garis saja) dan 'raised'
 * sesudah aspal dan garis kerb simpang. Aspal jalan layang di luar simpangnya sendiri: 'raised'.
 * Marka jalan layang: 'raised'; marka potongan yang melintas di atas cincin simpang lain (R29): 'over',
 * kecuali segmen di dalam cincin simpangnya sendiri (seg.own, R30, juga jalan layang): 'ground', di bawah aspal simpang itu.
 */
const asphaltStage = (road, seg) => (raisedRoad(road) && !seg.bare ? 'raised' : 'ground')
const markingStage = (road, over, own) => (own ? 'ground' : raisedRoad(road) ? 'raised' : over ? 'over' : 'ground')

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

/** Aspal satu potongan run, lebar per jalan sumber (miter bersama di sambungan), tiap bentangan ke
 *  lapisan tahapnya (asphaltStage). layerFor(stage): {asphalt, lines, dashes} kelas lebar run. */
function addAsphalt(layerFor, drape, roads, { pts: run, segs, folds, normals }) {
  const widths = segmentSpans(segs.map((seg) => seg.road))
  const target = (stage) => ({ drape, buf: layerFor(stage).asphalt, lift: ASPHALT_LIFT })
  for (const [i, [from, to, r]] of widths.entries()) {
    const half = roads[r].width / 2
    for (const [a, b, stage] of segmentSpans(segs.slice(from, to).map((seg) => asphaltStage(roads[r], seg)))) {
      pushRibbon(target(stage), run, folds, 0, half, from + a, from + b)
    }
    const before = i > 0 ? roads[widths[i - 1][2]].width / 2 : half
    if (before !== half) widthStepCorner(target(asphaltStage(roads[r], segs[from])), run, normals, from, before, half)
  }
}

/**
 * Garis tepi di segmen bare (aspal yang menyusup ke cincin): mengikuti tepi aspal (lipatan yang sama dengan
 * aspal, miter), dipotong di batas cincin, jadi hanya bagian di luar cincin yang digaris. Di mulut yang jatuh
 * di titik tikungan tepi aspal itu tidak punya garis kerb maupun garis marka, dan tanpa ini tersisa celah
 * (T4 round 2). Garis di dalam cincin tetap milik garis kerb.
 */
function addBareEdgeLines(target, roads, { segs, folds, rings }, stageOf, ends) {
  segs.forEach((seg, k) => {
    const edge = roads[seg.road].width / 2 - EDGE_LINE_INSET
    if (!seg.bare || edge <= EDGE_LINE_W / 2) return
    for (const [side, line] of [[1, 1], [-1, 2]]) {
      const [a, b] = [sidePoint(folds, k, side * edge), sidePoint(folds, k + 1, side * edge)]
      const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      for (const [t0, t1] of outsideSpans([...a, ...b], rings)) {
        pushLine(target(stageOf(seg, line)), [...at(t0), ...at(t1)], EDGE_LINE_W / 2)
        ends.push(at(t0), at(t1))
      }
    }
  })
}

/** Ujung garis tepi yang terlihat, dari titik k ke arah step sampai titik stop: titik k sendiri kalau di luar
 *  semua cincin, kalau tidak titik tempat garis itu keluar dari cincin (di dalamnya aspal simpang menutupnya). */
function visibleEnd(folds, k, step, stop, lateral, rings) {
  for (let j = k; j !== stop; j += step) {
    const [a, b] = [sidePoint(folds, j, lateral), sidePoint(folds, j + step, lateral)]
    const [first] = outsideSpans([...a, ...b], rings)
    if (first) return [a[0] + (b[0] - a[0]) * first[0], a[1] + (b[1] - a[1]) * first[0]]
  }
  return null
}

/** Ujung garis tepi yang terlihat di batas segmen bare (mulut simpang) bagian from..to, ke `ends`. */
function markedEdgeEnds(ends, { segs, folds, rings }, from, to, lateral) {
  const found = [from > 0 && segs[from - 1].bare && visibleEnd(folds, from, 1, to, lateral, rings),
    to < segs.length && segs[to].bare && visibleEnd(folds, to, -1, from, lateral, rings)]
  for (const p of found) if (p) ends.push(p)
}

/** Ujung bebas garis tepi petak (T4 round 3): titik dari `ends` yang tidak dipakai bersama oleh dua potong
 *  garis (titik sambung garis bermarka dengan garis tepi segmen bare, atau dua segmen bare), meter lokal. */
function freeEnds(ends) {
  const count = new Map()
  const key = ([x, z]) => `${Math.round(x * 1e4)}:${Math.round(z * 1e4)}`
  for (const p of ends) count.set(key(p), (count.get(key(p)) ?? 0) + 1)
  return ends.filter((p) => count.get(key(p)) === 1)
}

/** Garis tepi, lalu garis tengah putus-putus di bagian yang jalannya dua arah dengan 2 lajur atau
 *  lebih, tiap bentangan ke lapisan tahapnya (markingStage). Perpanjangan ujung sempit (seg.ext) tidak
 *  diberi garis tengah: ia di bawah jalan lebar, dan garis tengah di atas rute digambar ulang di atas
 *  semuanya (review M1). Segmen bare (aspal yang menyusup ke cincin simpang) tidak diberi marka apa pun. */
function addMarkings(layerFor, drape, roads, part, ends) {
  const { pts: run, segs, over } = part
  const target = (stage) => ({ drape, buf: layerFor(stage).lines, lift: LINE_LIFT })
  // seg.own[line]: garis itu (0 tengah, 1 tepi kiri, 2 tepi kanan) di dalam cincin simpangnya sendiri (R30)
  const stageOf = (seg, line) => markingStage(roads[seg.road], over, seg.own?.[line])
  for (const [from, to, r] of segmentSpans(segs.map((seg) => (seg.bare ? -1 : seg.road)))) {
    const edge = r < 0 ? 0 : roads[r].width / 2 - EDGE_LINE_INSET
    if (edge <= EDGE_LINE_W / 2) continue
    for (const [side, line] of [[1, 1], [-1, 2]]) {
      for (const [a, b, stage] of segmentSpans(segs.slice(from, to).map((seg) => stageOf(seg, line)))) {
        pushRibbon(target(stage), run, part.folds, side * edge, EDGE_LINE_W / 2, from + a, from + b)
      }
      markedEdgeEnds(ends, part, from, to, side * edge)
    }
  }
  addBareEdgeLines(target, roads, part, stageOf, ends)
  const dashStage = (seg) => (!seg.ext && !seg.bare && dashed(roads[seg.road]) ? stageOf(seg, 0) : null)
  for (const [from, to, stage] of segmentSpans(segs.map(dashStage))) {
    if (!stage) continue
    for (const dash of dashRuns(run.slice(2 * from, 2 * to + 2))) {
      pushLine(target(stage), dash, CENTRE_LINE_W / 2)
      layerFor(stage).dashes.push(dash)
    }
  }
}

/** Aspal dan marka satu potongan run, dengan satu keputusan lipatan untuk semua pita (QA T1).
 *  part.over: potongan melintas di atas cincin simpang yang tidak memotongnya (trimmedRuns, R29). */
function addRoadRun(layerFor, drape, roads, part, closed, ends) {
  const reach = Math.max(...part.segs.map((seg) => roads[seg.road].width / 2))
  const normals = pointNormals(part.pts, closed)
  const shaped = { ...part, normals, folds: ribbonFolds(part.pts, normals, reach, closed) }
  addAsphalt(layerFor, drape, roads, shaped)
  addMarkings(layerFor, drape, roads, shaped, ends)
}

/** Keterangan tiap segmen run: jalan sumbernya, dan apakah ia perpanjangan ujung sempit. */
function runSegments(run) {
  const last = run.segRoads.length - 1
  return run.segRoads.map((road, i) => ({ road, ext: (i === 0 && run.extend[0] > 0) || (i === last && run.extend[1] > 0) }))
}

/** Urutan tahap lapisan jalan di hasil tileGeometry dan di penyangga gambar. */
const STAGES = ['ground', 'over', 'raised']

/** Lapisan aspal dan garis per tahap dan kelas lebar, diisi satu run (joinedRuns) per add(); finish()
 *  memberi lapisan per tahap (STAGES), tiap tahap urut dari yang sempit: [{width, stage?, asphalt,
 *  lines}] meter sesi, stage hanya untuk 'over' dan 'raised'. dashes() memberi semua garis tengah
 *  putus-putus petak dalam meter lokal, untuk digambar ulang di atas garis rute. edgeEnds() memberi
 *  ujung bebas garis tepi di mulut simpang (meter lokal), tempat garis kerb berakhir. Tiap run dipotong di
 *  mulut simpang dulu (trimmedRuns, cuts dari junctionCuts), baru ke kotak petak. add() adalah
 *  generator yang jeda di antara potongan run, supaya run panjang yang terpotong di banyak simpang
 *  tidak menjadi satu langkah panjang. */
function roadLayerBuilder(ctx, drape, roads, cuts) {
  const byKey = new Map()
  const dashesOf = new Map()       // kelas lebar → garis tengah semua tahapnya, urut seperti digambar
  const ends = []                  // calon ujung garis tepi di mulut simpang (meter lokal), lihat freeEnds
  const layerOf = (width, stage) => {
    const key = `${stage}:${width}`
    if (!byKey.has(key)) byKey.set(key, { width, stage, asphalt: drapeBuffer(), lines: drapeBuffer(), dashes: dashesOf.get(width) })
    return byKey.get(key)
  }
  return {
    *add(run) {
      const width = widthClass(run.road.width)
      if (!dashesOf.has(width)) dashesOf.set(width, [])
      const layerFor = (stage) => layerOf(width, stage)
      const pad = Math.max(...run.pieces.map((p) => roads[p.road].width)) + RUN_PAD_M
      let first = true
      for (const trimmed of trimmedRuns(run, runSegments(run), cuts)) {
        const { runs, whole } = clipJoinedRun(trimmed.pts, trimmed.segs, paddedBox(ctx.frame, pad))
        for (const part of runs) {
          if (!first) yield
          first = false
          addRoadRun(layerFor, drape, roads, { ...part, over: trimmed.over, rings: cuts.rings }, trimmed.closed && whole, ends)
        }
      }
    },
    dashes: () => [...dashesOf.values()].flat(),
    edgeEnds: () => freeEnds(ends),
    finish: () => STAGES.flatMap((stage) => [...byKey.values()]
      .filter((l) => l.stage === stage && (l.asphalt.idx.length > 0 || l.lines.idx.length > 0))
      .sort((a, b) => a.width - b.width)
      .map((l) => ({ width: l.width, ...(stage === 'ground' ? {} : { stage }), asphalt: l.asphalt.finish(), lines: l.lines.finish() }))),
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
 * next() mengerjakan satu potong kecil (simpul tanah, penyangga tanah, graf simpang petak, run
 * joinedRuns, satu potongan run jalan, satu simpang, lalu sepotong garis rute), dan potong terakhir mengembalikan
 * hasil yang sama dengan tileGeometry. Graf simpang masih satu potong sinkron; Task 4b memecahnya
 * ke antrean (R25).
 * @returns {Generator<void, ReturnType<typeof tileGeometry>, void>}
 */
export function* tileGeometrySteps(tile, toSession, baseHeight, routeLonLat = null) {
  const ctx = context(tile, toSession, baseHeight)
  yield
  const ground = groundBuf(ctx)
  yield
  const drape = createDraper(ctx.frame, ctx.n, ctx.nodes)
  const junctions = tileJunctions(tile)
  const cuts = junctionCuts(tile.roads, junctions)
  yield
  const joined = joinedRuns(tile, junctions.graph, junctions.shapes)
  yield
  const roads = roadLayerBuilder(ctx, drape, tile.roads, cuts)
  for (const run of joined) {
    yield* roads.add(run)
    yield
  }
  const layers = roads.finish()
  const junctionBufs = yield* junctionSteps(drape, junctions, ctx.frame, roads.edgeEnds())
  if (!routeLonLat) return { ground, layers, junctions: junctionBufs, route: null, routeDashes: null }
  const runs = routeRuns(ctx, routeLonLat)
  yield
  const route = yield* routeSteps(drape, runs)
  const routeDashes = yield* routeDashSteps(drape, runs, roads.dashes())
  return { ground, layers, junctions: junctionBufs, route, routeDashes }
}

/**
 * Semua geometri petak sekaligus, dalam meter sesi.
 * @param {object} tile petak format v1
 * @param {(x: number, z: number) => number[]} toSession meter lokal petak → meter sesi (tileToSession)
 * @param {number} baseHeight index.baseHeight paket
 * @param {number[][]|null} [routeLonLat] index.route.lonlat paket, untuk garis rute di jalan
 * @returns {{ground: {pos: Float32Array, nrm: Float32Array, idx: Uint32Array},
 *   layers: Array<{width: number, stage?: 'over'|'raised', asphalt: object, lines: object}>,
 *   junctions: {asphalt: object, lines: object}, route: object|null, routeDashes: object|null}}
 *   layers: per tahap gambar (lapisan tanah tanpa stage, lalu 'over', lalu 'raised'), di tiap tahap
 *   satu per kelas lebar (widthClass), urut naik; asphalt dan lines masing-masing {pos, nrm, idx}
 *   dengan normal segitiga tanah di bawahnya. 'over': garis potongan yang melintas di atas cincin
 *   simpang yang tidak memotongnya (aspalnya tetap di tanah); 'raised': aspal dan garis jalan layang
 *   (bridge atau layer > 0) di luar simpangnya sendiri. Pita jalan berhenti di mulut simpang:
 *   aspal MOUTH_OVERLAP_M di dalam cincin, marka tepat di mulut. junctions: aspal cincin semua simpang
 *   petak dan garis kerbnya {pos, nrm, idx} (kosong tanpa simpang). route: pita rute {pos, nrm, idx},
 *   atau null kalau tidak ada rute atau rute tidak lewat petak ini. routeDashes: garis tengah
 *   putus-putus di sepanjang rute untuk digambar di atas garis rute {pos, nrm, idx}, atau null.
 */
export function tileGeometry(tile, toSession, baseHeight, routeLonLat = null) {
  const steps = tileGeometrySteps(tile, toSession, baseHeight, routeLonLat)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

/** Jenis bagian yang memakai warna jenis lain. */
const PART_COLOR = { 'route-dashes': 'lines', 'junction-asphalt': 'asphalt', 'junction-lines': 'lines' }

/** Warna [r, g, b] untuk `length / 3` verteks mulai dari col[start]; tulis langsung, bukan set()
 *  per verteks, supaya penggabungan 160 ribu verteks tetap di bawah 1 ms. */
function fillColor(col, start, length, [r, g, b]) {
  for (let o = start; o < start + length; o += 3) {
    col[o] = r
    col[o + 1] = g
    col[o + 2] = b
  }
}

/** Bagian gambar lapisan satu tahap: aspal lalu garis per kelas lebar. Lapisan tanah selalu memberi
 *  keduanya; tahap lain hanya penyangga yang berisi (lapisan 'over' tidak punya aspal). */
function stageParts(layers, stage) {
  return layers.filter((l) => (l.stage ?? 'ground') === stage).flatMap((l) => ['asphalt', 'lines']
    .filter((kind) => stage === 'ground' || l[kind].idx.length > 0)
    .map((kind) => ({ width: l.width, kind, ...(stage === 'ground' ? {} : { stage }), buf: l[kind] })))
}

/**
 * Semua jalan petak dalam satu penyangga untuk satu draw call: lapisan tanah per kelas lebar dari yang
 * sempit, aspal lalu garisnya; lalu aspal simpang dan garis kerbnya; lalu garis yang melintas di atas
 * cincin simpang lain (tahap 'over', R29) dan jalan layang (tahap 'raised'); lalu garis rute paling
 * akhir. Digambar sesudah tanah tanpa menulis depth, segitiga yang belakangan menimpa yang lebih dulu,
 * jadi aspal jalan lebar menutup garis jalan sempit di persilangan, aspal simpang menutup ujung pita
 * yang menyusup ke cincinnya, jalan layang tetap di atas simpang di bawahnya, dan garis rute tampil di
 * atas semuanya, kecuali garis tengah putus-putus di sepanjang rute yang digambar sekali lagi di
 * atasnya (routeDashes, warna garis).
 * @param {Array<{width: number, stage?: string, asphalt: object, lines: object}>} layers dari tileGeometry
 * @param {{asphalt: number[], lines: number[], route?: number[]}} colors RGB linear per jenis
 * @param {{pos: Float32Array, nrm: Float32Array, idx: Uint32Array}|null} [route] pita rute tileGeometry
 * @param {{pos: Float32Array, nrm: Float32Array, idx: Uint32Array}|null} [routeDashes] dari tileGeometry
 * @param {{asphalt: object, lines: object}|null} [junctions] aspal simpang dan garis kerb dari tileGeometry
 * @returns {{pos: Float32Array, nrm: Float32Array, idx: Uint32Array, col: Float32Array,
 *   parts: Array<{width: number|null, kind: string, stage?: string, start: number, count: number}>}}
 *   start/count di idx; stage seperti di layers
 */
export function roadDrawBuffer(layers, colors, route = null, routeDashes = null, junctions = null) {
  const parts = stageParts(layers, 'ground')
  for (const kind of ['asphalt', 'lines']) {
    const buf = junctions?.[kind]
    if (buf && buf.idx.length > 0) parts.push({ width: null, kind: `junction-${kind}`, buf })
  }
  parts.push(...stageParts(layers, 'over'), ...stageParts(layers, 'raised'))
  if (route && route.idx.length > 0) parts.push({ width: null, kind: 'route', buf: route })
  if (routeDashes && routeDashes.idx.length > 0) parts.push({ width: null, kind: 'route-dashes', buf: routeDashes })
  const vertices = parts.reduce((sum, p) => sum + p.buf.pos.length / 3, 0)
  const out = { pos: new Float32Array(vertices * 3), nrm: new Float32Array(vertices * 3), col: new Float32Array(vertices * 3),
    idx: new Uint32Array(parts.reduce((sum, p) => sum + p.buf.idx.length, 0)), parts: [] }
  let v = 0
  let t = 0
  for (const { buf, ...part } of parts) {
    out.pos.set(buf.pos, v * 3)
    out.nrm.set(buf.nrm, v * 3)
    fillColor(out.col, v * 3, buf.pos.length, colors[PART_COLOR[part.kind] ?? part.kind])
    for (let k = 0; k < buf.idx.length; k++) out.idx[t + k] = buf.idx[k] + v
    out.parts.push({ ...part, start: t, count: buf.idx.length })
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
