// Simpang di geometri petak (sprint 2, Task 4), dalam meter lokal petak. Tiga bagian:
// 1. triangulateRing: cincin simpang dari inti (poligon sederhana, bisa cekung) dipecah jadi segitiga
//    dengan ear clipping, karena drape hanya menerima poligon cembung.
// 2. trimmedRuns: run jalan (joinedRuns) dipotong di mulut tiap simpang yang dilewatinya. Jarak mulut
//    diukur sepanjang run dari titik anggota simpul (R12); aspal berhenti MOUTH_OVERLAP_M di dalam
//    cincin, marka (garis tepi dan garis tengah) tepat di mulut. Run yang lewat simpul dipecah di sana
//    (C4), dan ujung run yang masih di dalam cincin dipotong tempat ia keluar dari semua cincin yang
//    bertumpuk (C3). Satu polyline per potongan aspal, dengan titik sisipan di mulut: segmen di
//    antaranya ditandai bare (aspal tanpa marka), jadi aspal dan garis tepinya tetap memakai satu
//    keputusan lipatan (ribbonFolds, miter 2) seperti run lain (R17, C2).
// 3. junctionSteps: satu simpang per langkah generator: aspal cincin di ASPHALT_LIFT, dan tiap kerb
//    sebagai garis tepi (EDGE_LINE_W, EDGE_LINE_INSET di dalam aspal) di LINE_LIFT.
// Murni: tanpa DOM dan three.js. tile.roads, pts jalan, dan pts run tidak pernah diubah (R20).
import { MOUTH_OVERLAP_M } from '../vendor/peta-inti/index.js'
import { drapeBuffer } from './tile-drape.js'
import { ribbonFolds } from './ribbon-folds.js'
import { insideRing } from './tile-junctions.js'
import { ASPHALT_LIFT, LINE_LIFT, EDGE_LINE_W, EDGE_LINE_INSET, MITER_LIMIT, appendPoint, pointNormals, pushRibbon,
  arcLengths, pointAt } from './road-ribbon.js'

/** Sisa run yang lebih pendek dari ini (m) sesudah dipotong tidak digambar. */
export const MIN_RUN_M = 0.5
/** Dua kali luas segitiga (m²) sekecil ini dianggap gepeng: titiknya dibuang tanpa segitiga. */
const FLAT_M2 = 1e-9
/** Jarak busur (m) sedekat ini dianggap sama. */
const SAME_ARC_M = 1e-9
/** Sel kisi kasar (m) untuk mencari cincin di dekat ujung run: titik cincin ≤ 19 m dari pusat
 *  simpulnya (MARGIN_M − 1), jadi 3 × 3 sel di sekitar ujung memuat semua cincin dalam 40 m. */
const RING_CELL_M = 40
/** Jarak uji (m) dari kerb ke arah aspal simpang, untuk menentukan sisi dalamnya. */
const KERB_PROBE_M = 0.05

// ---------------------------------------------------------------- cincin → segitiga
/** Dua kali luas bertanda segitiga a, b, c; tandanya sama dengan shoelace (a, b, c). */
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const samePoint = (p, q) => p[0] === q[0] && p[1] === q[1]

/** Σ(x_i·z_{i+1} − x_{i+1}·z_i): negatif = arah putar pita jalan yang menghadap ke atas. */
function shoelace(ring) {
  let sum = 0
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length
    sum += ring[i] * ring[j + 1] - ring[j] * ring[i + 1]
  }
  return sum
}

/** Titik cincin sebagai [x, z], tanpa titik kembar berurutan (termasuk titik tutup). */
function ringPoints(ring) {
  const pts = []
  for (let k = 0; k + 1 < ring.length; k += 2) {
    const p = [ring[k], ring[k + 1]]
    if (pts.length === 0 || !samePoint(pts.at(-1), p)) pts.push(p)
  }
  while (pts.length > 1 && samePoint(pts[0], pts.at(-1))) pts.pop()
  return pts
}

/** p di dalam atau di tepi segitiga a, b, c yang berputar searah sign? */
const inTriangle = (p, a, b, c, sign) =>
  cross(a, b, p) * sign >= -FLAT_M2 && cross(b, c, p) * sign >= -FLAT_M2 && cross(c, a, p) * sign >= -FLAT_M2

/** Titik sudut ke-i sisa poligon idx beserta kedua tetangganya. */
function corner(pts, idx, i) {
  const m = idx.length
  return [pts[idx[(i + m - 1) % m]], pts[idx[i]], pts[idx[(i + 1) % m]]]
}

/** Posisi telinga berikutnya di idx: titik gepeng (dibuang tanpa segitiga) atau sudut cembung yang
 *  tidak memuat titik lain; −1 kalau tidak ada (cincin memotong dirinya sendiri). */
function findEar(pts, idx, sign) {
  for (let i = 0; i < idx.length; i++) {
    const [a, b, c] = corner(pts, idx, i)
    const turn = cross(a, b, c) * sign
    if (Math.abs(turn) <= FLAT_M2) return i
    if (turn < 0) continue
    const blocked = idx.some((j) => {
      const p = pts[j]
      return !samePoint(p, a) && !samePoint(p, b) && !samePoint(p, c) && inTriangle(p, a, b, c, sign)
    })
    if (!blocked) return i
  }
  return -1
}

/**
 * Cincin simpang dipecah jadi segitiga (ear clipping), searah putar dengan cincinnya.
 * @param {number[]} ring poligon sederhana datar [x0, z0, x1, z1, …], cembung atau cekung
 * @returns {number[][]} segitiga [x0, z0, x1, z1, x2, z2]; luasnya berjumlah luas cincin
 */
export function triangulateRing(ring) {
  if (ring == null || typeof ring.length !== 'number') throw new TypeError('triangulateRing: ring harus larik datar [x0, z0, …]')
  const pts = ringPoints(ring)
  if (pts.length < 3) throw new RangeError(`triangulateRing: ring perlu ≥ 3 titik berbeda, dapat ${pts.length}`)
  const sign = Math.sign(shoelace(ring))
  const idx = pts.map((_, i) => i)
  const tris = []
  while (idx.length >= 3) {
    const i = idx.length === 3 ? 1 : findEar(pts, idx, sign)
    if (i < 0) break                                   // memotong dirinya: sisanya tidak digambar
    const [a, b, c] = corner(pts, idx, i)
    if (cross(a, b, c) * sign > FLAT_M2) tris.push([...a, ...b, ...c])
    idx.splice(i, 1)
  }
  return tris
}

// ---------------------------------------------------------------- memotong polyline
/** Segmen k (mulai dari `from`) dengan cum[k] ≤ s ≤ cum[k + 1]; segmen terakhir kalau s lewat ujung. */
function segmentAt(cum, s, from = 0) {
  let k = from
  while (k < cum.length - 2 && cum[k + 1] < s) k++
  return k
}

/** Titik di jarak busur s pada segmen k; titik polyline itu sendiri kalau s tepat di ujung segmen. */
function pointOn(pts, cum, s, k) {
  if (Math.abs(s - cum[k]) <= SAME_ARC_M) return [pts[2 * k], pts[2 * k + 1]]
  if (Math.abs(s - cum[k + 1]) <= SAME_ARC_M) return [pts[2 * k + 2], pts[2 * k + 3]]
  return pointAt(pts, cum, s, k)
}

/**
 * Bagian polyline dari jarak busur a sampai b sebagai larik baru, dengan titik sisipan di tiap jarak
 * `marks` di antaranya. arcs: jarak busur tiap titik baru; src: segmen sumber tiap segmen baru.
 */
function slicePolyline(pts, cum, a, b, marks) {
  const stops = marks.filter((s) => s > a + SAME_ARC_M && s < b - SAME_ARC_M)
  for (let j = 1; j < cum.length - 1; j++) if (cum[j] > a + SAME_ARC_M && cum[j] < b - SAME_ARC_M) stops.push(cum[j])
  stops.sort((p, q) => p - q).push(b)
  let k = segmentAt(cum, a)
  const out = { pts: [...pointOn(pts, cum, a, k)], arcs: [a], src: [] }
  let prev = a
  for (const s of stops) {
    k = segmentAt(cum, (prev + s) / 2, k)
    if (appendPoint(out.pts, pointOn(pts, cum, s, k))) {
      out.arcs.push(s)
      out.src.push(k)
    }
    prev = s
  }
  return out
}

function checkCut(name, value) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`trimRun: ${name} harus angka ≥ 0, dapat ${value}`)
}

/**
 * Polyline dipotong startCut m dari awal dan endCut m dari akhir, diukur sepanjang polyline.
 * @param {number[]} pts [x0, z0, …]; tidak diubah (R20)
 * @returns {number[]|null} larik baru, atau null kalau sisanya < MIN_RUN_M
 */
export function trimRun(pts, startCut, endCut) {
  checkCut('startCut', startCut)
  checkCut('endCut', endCut)
  const cum = arcLengths(pts)
  const b = cum[cum.length - 1] - endCut
  if (b - startCut < MIN_RUN_M - SAME_ARC_M) return null
  return slicePolyline(pts, cum, startCut, b, []).pts
}

// ---------------------------------------------------------------- keluar dari cincin
/** Parameter t ∈ [0, 1] di segmen a–b tempat ia memotong segmen p–q, atau null. */
function segmentHit(ax, az, bx, bz, px, pz, qx, qz) {
  const rx = bx - ax, rz = bz - az, sx = qx - px, sz = qz - pz
  const den = rx * sz - rz * sx
  if (Math.abs(den) < 1e-12) return null
  const t = ((px - ax) * sz - (pz - az) * sx) / den
  const u = ((px - ax) * rz - (pz - az) * rx) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null
}

/** Jarak busur tiap titik potong segmen k run dengan tepi cincin mana pun, urut naik. */
function segmentCrossings(run, cum, k, rings) {
  const [ax, az, bx, bz] = [run[2 * k], run[2 * k + 1], run[2 * k + 2], run[2 * k + 3]]
  const hits = []
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length
      const t = segmentHit(ax, az, bx, bz, ring[i], ring[i + 1], ring[j], ring[j + 1])
      if (t !== null) hits.push(cum[k] + (cum[k + 1] - cum[k]) * t)
    }
  }
  return hits.sort((p, q) => p - q)
}

/**
 * Jarak busur dari awal run sampai ia keluar dari gabungan cincin yang memuat titik awalnya (C3):
 * cincin yang dimasuki sebelum keluar dari yang lain ikut dilalui. Berhenti di titik keluar itu.
 * @param {number[]} run [x0, z0, …]
 * @param {number[][]} rings cincin datar [x0, z0, …]
 * @returns {number} 0 kalau titik awal di luar semua cincin; panjang run kalau tidak pernah keluar
 */
export function ringExit(run, rings) {
  const inside = (x, z) => rings.some((ring) => insideRing(ring, x, z))
  if (!inside(run[0], run[1])) return 0
  const cum = arcLengths(run)
  const total = cum[cum.length - 1]
  const leaves = (s0, s1) => {
    const mid = (s0 + s1) / 2
    return !inside(...pointAt(run, cum, mid, segmentAt(cum, mid)))
  }
  const hits = []
  let tested = 0
  for (let k = 0; k < cum.length - 1; k++) {
    for (const s of segmentCrossings(run, cum, k, rings)) if (hits.length === 0 || s - hits.at(-1) > SAME_ARC_M) hits.push(s)
    for (; tested < hits.length - 1; tested++) if (leaves(hits[tested], hits[tested + 1])) return hits[tested]
  }
  return tested < hits.length && leaves(hits[tested], total) ? hits[tested] : total
}

// ---------------------------------------------------------------- run dipotong di mulut
const cellKey = (x, z) => `${Math.floor(x / RING_CELL_M)}:${Math.floor(z / RING_CELL_M)}`

/**
 * Potongan simpang satu petak, dihitung sekali per petak: per indeks jalan, lengan simpang (titik
 * anggota, arah, jarak mulut) dan bentangan internal klaster; dan cincin per sel kisi kasar.
 * Simpang tanpa cincin tidak memotong apa pun: tidak ada aspal simpang yang menutupnya.
 * @param {object[]} roads tile.roads
 * @param {{graph: {nodes: object[]}, shapes: Map<string, {ring: number[], mouths: number[]}>}} junctions tileJunctions(tile)
 */
export function junctionCuts(roads, { graph, shapes }) {
  const byRoad = new Map()
  const cells = new Map()
  const add = (map, key, value) => (map.get(key) ?? map.set(key, []).get(key)).push(value)
  for (const node of graph.nodes) {
    const shape = shapes.get(node.id)
    if (node.kind !== 'junction' || !(shape?.ring.length >= 6)) continue
    node.arms.forEach((arm, i) => {
      if (Number.isFinite(shape.mouths[i])) add(byRoad, arm.road, { at: arm.at, dir: arm.dir, mouth: shape.mouths[i] })
    })
    for (const { road, from, to } of node.internal ?? []) add(byRoad, road, { from, to })
    add(cells, cellKey(node.x, node.z), shape.ring)
  }
  return { roads, byRoad, cells }
}

function ringsNear({ cells }, x, z) {
  const [i, j] = [Math.floor(x / RING_CELL_M), Math.floor(z / RING_CELL_M)]
  const out = []
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) out.push(...(cells.get(`${i + di}:${j + dj}`) ?? []))
  return out
}

/** Indeks titik run untuk titik `at` jalan potongan itu. */
function runIndex(piece, roads, at) {
  return piece.k + (piece.reversed ? roads[piece.road].pts.length / 2 - 1 - at : at)
}

/** Titik run ke-K dan titik `at` jalan sama di kisi 0.1 m (R1)? */
function sameGridPoint(runPts, K, roadPts, at) {
  return Math.round(runPts[2 * K] * 10) === Math.round(roadPts[2 * at] * 10) &&
    Math.round(runPts[2 * K + 1] * 10) === Math.round(roadPts[2 * at + 1] * 10)
}

/** Rentang lengan di run: dari titik anggota sejauh mouth ke arah lengan. Aspal (pad) berhenti
 *  MOUTH_OVERLAP_M sebelum ujung luar rentang, marka tepat di ujungnya. */
function armRange(run, cum, piece, cut, roads) {
  if (cut.at === undefined) {
    const [a, b] = [cum[runIndex(piece, roads, cut.from)], cum[runIndex(piece, roads, cut.to)]]
    return { lo: Math.min(a, b), hi: Math.max(a, b), padLo: 0, padHi: 0 }      // bentangan internal klaster
  }
  const K = runIndex(piece, roads, cut.at)
  if (!sameGridPoint(run.pts, K, roads[piece.road].pts, cut.at)) return null
  return (piece.reversed ? -cut.dir : cut.dir) > 0
    ? { lo: cum[K], hi: cum[K] + cut.mouth, padLo: 0, padHi: MOUTH_OVERLAP_M }
    : { lo: cum[K] - cut.mouth, hi: cum[K], padLo: MOUTH_OVERLAP_M, padHi: 0 }
}

function reversedPts(pts) {
  const out = new Array(pts.length)
  for (let k = 0; k < pts.length; k += 2) {
    out[pts.length - 2 - k] = pts[k]
    out[pts.length - 1 - k] = pts[k + 1]
  }
  return out
}

/** Ujung run di dalam cincin (startIn/endIn): rentang sampai ia keluar dari cincin-cincin itu (C3). */
function endRanges(run, total, cuts) {
  const out = []
  if (run.startIn != null) {
    const exit = ringExit(run.pts, ringsNear(cuts, run.pts[0], run.pts[1]))
    if (exit > 0) out.push({ lo: 0, hi: exit, padLo: 0, padHi: MOUTH_OVERLAP_M })
  }
  if (run.endIn != null) {
    const back = reversedPts(run.pts)
    const exit = ringExit(back, ringsNear(cuts, back[0], back[1]))
    if (exit > 0) out.push({ lo: total - exit, hi: total, padLo: MOUTH_OVERLAP_M, padHi: 0 })
  }
  return out
}

function runRanges(run, cum, cuts) {
  const out = []
  for (const piece of run.pieces) {
    for (const cut of cuts.byRoad.get(piece.road) ?? []) {
      const range = armRange(run, cum, piece, cut, cuts.roads)
      if (range) out.push(range)
    }
  }
  return [...out, ...endRanges(run, cum[cum.length - 1], cuts)]
}

/** Rentang [lo, hi] di run sepanjang total, digabung dan urut: dipangkas ke [0, total], atau
 *  dibungkus melewati titik tutup kalau run tertutup. */
function normalised(ranges, total, closed) {
  const out = []
  for (const [lo, hi] of ranges) {
    if (hi - lo <= SAME_ARC_M) continue
    if (!closed) {
      if (Math.min(total, hi) - Math.max(0, lo) > SAME_ARC_M) out.push([Math.max(0, lo), Math.min(total, hi)])
      continue
    }
    const a = hi - lo >= total ? 0 : ((lo % total) + total) % total
    const b = a + Math.min(hi - lo, total)
    out.push(...(b <= total ? [[a, b]] : [[a, total], [0, b - total]]))
  }
  out.sort((p, q) => p[0] - q[0])
  const merged = []
  for (const [lo, hi] of out) {
    const last = merged.at(-1)
    if (last && lo <= last[1] + SAME_ARC_M) merged[merged.length - 1] = [last[0], Math.max(last[1], hi)]
    else merged.push([lo, hi])
  }
  return merged
}

/** Rentang [0, total] yang tersisa di luar `removed`; di run tertutup, sisa yang melewati titik tutup
 *  jadi satu rentang [a, b + total]. */
function keptSpans(removed, total, closed) {
  const spans = []
  let at = 0
  for (const [lo, hi] of removed) {
    if (lo - at > SAME_ARC_M) spans.push([at, lo])
    at = Math.max(at, hi)
  }
  if (total - at > SAME_ARC_M) spans.push([at, total])
  if (!closed || spans.length < 2 || spans[0][0] !== 0 || spans.at(-1)[1] !== total) return spans
  return [...spans.slice(1, -1), [spans.at(-1)[0], spans[0][1] + total]]
}

const within = (ranges, s) => ranges.some(([lo, hi]) => s >= lo && s <= hi)

/** Satu potongan aspal [a, b] sebagai run baru: titik sisipan di batas marka, segmen bare di dalamnya. */
function spanPart(line, [a, b], marks, segs, closed) {
  if (b - a < MIN_RUN_M - SAME_ARC_M) return null
  const cut = slicePolyline(line.pts, line.cum, a, b, marks.flat())
  if (cut.pts.length < 4) return null
  const bare = (i) => within(marks, (cut.arcs[i] + cut.arcs[i + 1]) / 2)
  return { pts: cut.pts, closed, segs: cut.src.map((k, i) => ({ ...segs[k % segs.length], bare: bare(i) })) }
}

/**
 * Run jalan dipotong di mulut simpang. Tanpa simpang atau cincin yang menyentuhnya: run itu sendiri.
 * @param {{pts: number[], closed: boolean, pieces: object[], startIn: string|null, endIn: string|null}} run dari joinedRuns
 * @param {object[]} segs keterangan tiap segmen run ({road, ext}), satu per segmen pts
 * @param {ReturnType<typeof junctionCuts>} cuts potongan simpang petak
 * @returns {Array<{pts: number[], segs: object[], closed: boolean}>} pts baru; segs per segmen, dengan
 *   bare = di dalam simpang (aspal yang menyusup MOUTH_OVERLAP_M ke cincin, tanpa marka)
 */
export function trimmedRuns(run, segs, cuts) {
  const cum = arcLengths(run.pts)
  const ranges = runRanges(run, cum, cuts)
  if (ranges.length === 0) return [{ pts: run.pts, segs, closed: run.closed }]
  const total = cum[cum.length - 1]
  const marks = normalised(ranges.map((r) => [r.lo, r.hi]), total, run.closed)
  const asphalt = normalised(ranges.map((r) => [r.lo + r.padLo, r.hi - r.padHi]), total, run.closed)
  const doubled = run.closed ? [...run.pts, ...run.pts.slice(2)] : run.pts
  const line = { pts: doubled, cum: run.closed ? arcLengths(doubled) : cum }
  const allMarks = run.closed ? [...marks, ...marks.map(([lo, hi]) => [lo + total, hi + total])] : marks
  return keptSpans(asphalt, total, run.closed)
    .map((span) => spanPart(line, span, allMarks, segs, run.closed && asphalt.length === 0))
    .filter(Boolean)
}

// ---------------------------------------------------------------- aspal dan kerb simpang
function touchesTile(ring, frame) {
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let k = 0; k < ring.length; k += 2) {
    minX = Math.min(minX, ring[k]); maxX = Math.max(maxX, ring[k])
    minZ = Math.min(minZ, ring[k + 1]); maxZ = Math.max(maxZ, ring[k + 1])
  }
  return maxX >= 0 && minX <= frame.w && maxZ >= 0 && minZ <= frame.h
}

/** Indeks titik cincin yang sama dengan p, atau −1. */
function ringIndex(ring, [x, z]) {
  for (let i = 0; i < ring.length; i += 2) if ((ring[i] - x) ** 2 + (ring[i + 1] - z) ** 2 < 1e-12) return i / 2
  return -1
}

/**
 * Normal ujung kerb k (tetangganya j) diarahkan sepanjang tepi cincin yang bertemu di sana, yaitu
 * garis mulut, kalau tepi itu menuju ke dalam aspal simpang: ujung garis kerb lalu tepat di garis
 * mulut, tempat garis tepi pita berhenti. Pengali miter dibatasi MITER_LIMIT seperti pita jalan.
 */
function endAlongMouth(normals, kerb, [k, j], ring, side) {
  const r = ringIndex(ring, [kerb[2 * k], kerb[2 * k + 1]])
  if (r < 0) return
  const m = ring.length / 2
  const next = [(r + m - 1) % m, (r + 1) % m].filter((i) => ring[2 * i] !== kerb[2 * j] || ring[2 * i + 1] !== kerb[2 * j + 1])
  if (next.length !== 1) return
  const ux = ring[2 * next[0]] - kerb[2 * k]
  const uz = ring[2 * next[0] + 1] - kerb[2 * k + 1]
  const len = Math.hypot(ux, uz)
  const dot = ((ux * normals[3 * k] + uz * normals[3 * k + 1]) / len) * side
  if (!(dot >= 1 / MITER_LIMIT)) return
  normals[3 * k] = (ux / len) * side
  normals[3 * k + 1] = (uz / len) * side
  normals[3 * k + 2] = 1 / dot
}

/** Garis tepi sepanjang satu kerb, EDGE_LINE_INSET ke arah aspal simpang, ujungnya di garis mulut. */
function kerbLine(target, kerbIn, ring) {
  const kerb = []
  for (let k = 0; k + 1 < kerbIn.length; k += 2) appendPoint(kerb, [kerbIn[k], kerbIn[k + 1]])
  if (kerb.length < 4) return
  const normals = pointNormals(kerb)
  const [mx, mz] = [(kerb[0] + kerb[2]) / 2, (kerb[1] + kerb[3]) / 2]
  const side = insideRing(ring, mx + normals[0] * KERB_PROBE_M, mz + normals[1] * KERB_PROBE_M) ? 1 : -1
  const n = kerb.length / 2
  endAlongMouth(normals, kerb, [0, 1], ring, side)
  endAlongMouth(normals, kerb, [n - 1, n - 2], ring, side)
  const folds = ribbonFolds(kerb, normals, EDGE_LINE_INSET + EDGE_LINE_W / 2)
  pushRibbon(target, kerb, folds, side * EDGE_LINE_INSET, EDGE_LINE_W / 2)
}

/**
 * Aspal dan garis kerb tiap simpang petak, satu simpang per langkah. Simpang yang cincinnya tidak
 * menyentuh petak dilewati; bagian di luar petak dibuang saat menempel (petak tetangga menggambarnya).
 * @param {(buf: object, poly: number[], lift: number) => void} drape dari createDraper
 * @param {{graph: {nodes: object[]}, shapes: Map<string, {ring: number[], kerbs: number[][]}>}} junctions tileJunctions(tile)
 * @param {{w: number, h: number}} frame frame lokal petak
 * @returns {Generator<void, {asphalt: object, lines: object}, void>} masing-masing {pos, nrm, idx}
 */
export function* junctionSteps(drape, { graph, shapes }, frame) {
  const asphalt = { drape, buf: drapeBuffer(), lift: ASPHALT_LIFT }
  const lines = { drape, buf: drapeBuffer(), lift: LINE_LIFT }
  for (const node of graph.nodes) {
    const shape = shapes.get(node.id)
    if (node.kind !== 'junction' || !(shape?.ring.length >= 6) || !touchesTile(shape.ring, frame)) continue
    const ring = shoelace(shape.ring) < 0 ? shape.ring : reversedPts(shape.ring)
    for (const tri of triangulateRing(ring)) drape(asphalt.buf, tri, ASPHALT_LIFT)
    for (const kerb of shape.kerbs) kerbLine(lines, kerb, ring)
    yield
  }
  return { asphalt: asphalt.buf.finish(), lines: lines.buf.finish() }
}
