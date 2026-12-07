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
//    sebagai garis tepi (EDGE_LINE_W, EDGE_LINE_INSET di dalam aspal) di LINE_LIFT. Ujung garis kerb
//    disambung lurus ke ujung garis tepi jalan di sudut mulut yang sama (joinEdgeEnds, T4 round 3).
// Murni: tanpa DOM dan three.js. tile.roads, pts jalan, dan pts run tidak pernah diubah (R20).
import { MOUTH_OVERLAP_M } from '../vendor/peta-inti/index.js'
import { drapeBuffer } from './tile-drape.js'
import { ribbonFolds, sidePoint } from './ribbon-folds.js'
import { insideRing, ringCells, ringsNear } from './tile-junctions.js'
import { ASPHALT_LIFT, LINE_LIFT, EDGE_LINE_W, EDGE_LINE_INSET, MITER_LIMIT, appendPoint, pointNormals, pushRibbon,
  pushLine, arcLengths, pointAt, unitDir } from './road-ribbon.js'

/** Sisa run yang lebih pendek dari ini (m) sesudah dipotong tidak digambar. */
export const MIN_RUN_M = 0.5
/** Dua kali luas segitiga (m²) sekecil ini dianggap gepeng: titiknya dibuang tanpa segitiga. */
const FLAT_M2 = 1e-9
/** Jarak busur (m) sedekat ini dianggap sama. */
const SAME_ARC_M = 1e-9
/** Jarak uji (m) dari kerb ke arah aspal simpang, untuk menentukan sisi dalamnya. */
const KERB_PROBE_M = 0.05
/** Titik kerb sedekat ini (m) ke ujungnya dibuang sebelum offset: kait pendek di ujung kerb inti, lebih
 *  pendek dari jangkauan garis kerb, membuat garisnya terlipat atau jatuh di sisi luar cincin. */
const KERB_END_M = EDGE_LINE_INSET + EDGE_LINE_W / 2
/** Ujung garis tepi jalan sejauh ini (m) dari ujung garis kerb, atau dari ujung garis tepi lain di sudut
 *  tanpa kerb, adalah ujung yang bersambung dengannya (T4 round 3: di Dago sampai 0.5 m). */
const EDGE_JOIN_M = 0.6
/** Ujung sedekat ini (m) sudah satu titik. */
const SAME_END_M = 1e-6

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
 * Antarmuka rencana Task 4, sengaja dipertahankan dan diuji walau geometri petak kini memotong lewat
 * trimmedRuns (rentang per simpang, bukan dua ujung saja); tidak ada pemanggil di src.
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
function boxOf(pts) {
  let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let k = 0; k < pts.length; k += 2) {
    minX = Math.min(minX, pts[k]); maxX = Math.max(maxX, pts[k])
    minZ = Math.min(minZ, pts[k + 1]); maxZ = Math.max(maxZ, pts[k + 1])
  }
  return { minX, maxX, minZ, maxZ }
}

const boxesMeet = (a, b) => a.minX <= b.maxX && b.minX <= a.maxX && a.minZ <= b.maxZ && b.minZ <= a.maxZ

/** Kotak segmen k polyline pts diperlebar half m ke segala arah: semua marka segmen itu ada di dalamnya. */
function segmentReach(pts, k, half) {
  const [ax, az, bx, bz] = [pts[2 * k], pts[2 * k + 1], pts[2 * k + 2], pts[2 * k + 3]]
  return { minX: Math.min(ax, bx) - half, maxX: Math.max(ax, bx) + half, minZ: Math.min(az, bz) - half, maxZ: Math.max(az, bz) + half }
}

/**
 * Potongan simpang satu petak, dihitung sekali per petak: per indeks jalan, lengan simpang (simpul,
 * titik anggota, arah, jarak mulut) dan bentangan internal klaster; indeks cincin per sel kisi kasar
 * (ringCells); dan daftar cincin dengan kotaknya, untuk run yang melintas di atas cincin (R29).
 * Simpang tanpa cincin tidak memotong apa pun: tidak ada aspal simpang yang menutupnya.
 * @param {object[]} roads tile.roads
 * @param {{graph: {nodes: object[]}, shapes: Map<string, {ring: number[], mouths: number[]}>}} junctions tileJunctions(tile)
 */
export function junctionCuts(roads, { graph, shapes }) {
  const byRoad = new Map()
  const add = (key, value) => (byRoad.get(key) ?? byRoad.set(key, []).get(key)).push(value)
  const cells = ringCells(graph, shapes)
  const rings = [...cells.values()].flat().map(({ id, ring }) => ({ id, ring, box: boxOf(ring) }))
  for (const node of graph.nodes) {
    const shape = shapes.get(node.id)
    if (node.kind !== 'junction' || !(shape?.ring.length >= 6)) continue
    node.arms.forEach((arm, i) => {
      if (Number.isFinite(shape.mouths[i])) add(arm.road, { id: node.id, at: arm.at, dir: arm.dir, mouth: shape.mouths[i] })
    })
    for (const { road, from, to } of node.internal ?? []) add(road, { id: node.id, from, to })
  }
  return { roads, byRoad, cells, rings }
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

/** Titik busur s (0 = awal, total = akhir run) di dalam salah satu rentang? Di run tertutup awal dan
 *  akhir adalah titik yang sama. */
const covered = (ranges, s, total, closed) =>
  ranges.some(({ lo, hi }) => (closed ? [0, total] : [s]).some((p) => lo <= p + SAME_ARC_M && hi >= p - SAME_ARC_M))

/** Jarak busur dari titik pertama pts sampai keluar dari cincin-cincin di sekitarnya (C3). */
const exitFrom = (cuts, pts) => ringExit(pts, ringsNear(cuts.cells, pts[0], pts[1]).map(({ ring }) => ring))

/**
 * Ujung run di dalam cincin (startIn/endIn) yang tidak dipotong lengan mana pun, misalnya way beda
 * kelas yang disambung di dalam cincin: rentang sampai ia keluar dari cincin-cincin itu (C3). Ujung yang
 * sudah dipotong lengan dibiarkan: cincin hanya menutup lebar jalan penuh sampai garis mulut (R28).
 */
function endRanges(run, total, cuts, arms) {
  const out = []
  if (run.startIn != null && !covered(arms, 0, total, run.closed)) {
    const exit = exitFrom(cuts, run.pts)
    if (exit > 0) out.push({ id: run.startIn, lo: 0, hi: exit, padLo: 0, padHi: MOUTH_OVERLAP_M })
  }
  if (run.endIn != null && !covered(arms, total, total, run.closed)) {
    const exit = exitFrom(cuts, reversedPts(run.pts))
    if (exit > 0) out.push({ id: run.endIn, lo: total - exit, hi: total, padLo: MOUTH_OVERLAP_M, padHi: 0 })
  }
  return out
}

/** Rentang potong run (lengan, bentangan internal, ujung di cincin) dan id simpul yang memotongnya. */
function runRanges(run, cum, cuts) {
  const arms = []
  const own = new Set()
  for (const piece of run.pieces) {
    for (const cut of cuts.byRoad.get(piece.road) ?? []) {
      const range = armRange(run, cum, piece, cut, cuts.roads)
      if (!range) continue
      arms.push(range)
      own.add(cut.id)
    }
  }
  const ends = endRanges(run, cum[cum.length - 1], cuts, arms)
  for (const { id } of ends) own.add(id)
  return { ranges: [...arms, ...ends], own }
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

/** Offset garis marka dari garis tengah (sisi normal (−dz, dx)): garis tengah, garis tepi kiri dan kanan. */
const markOffsets = (half) => [0, half - EDGE_LINE_INSET, EDGE_LINE_INSET - half]

/** Segmen k potongan (bukan bare) membawa marka ke atas cincin: garis tengahnya, atau garis tepinya
 *  (half − EDGE_LINE_INSET di kiri dan kanan), bertitik tengah di dalam cincin atau memotong tepinya di
 *  antara kedua ujung. Ujung yang tepat di tepi cincin saja tidak dihitung. */
function segmentEnters({ pts, segs }, k, ring, half) {
  if (segs[k].bare) return false
  const [ax, az, bx, bz] = pts.slice(2 * k, 2 * k + 4)
  const len = Math.hypot(bx - ax, bz - az)
  const [nx, nz] = len > 0 ? [-(bz - az) / len, (bx - ax) / len] : [0, 0]
  return markOffsets(half).some((d) => {
    const seg = [ax + nx * d, az + nz * d, bx + nx * d, bz + nz * d]
    if (insideRing(ring, (seg[0] + seg[2]) / 2, (seg[1] + seg[3]) / 2)) return true
    return segmentCrossings(seg, [0, 1], 0, [ring]).some((t) => t > SAME_ARC_M && t < 1 - SAME_ARC_M)
  })
}

/** Potongan yang markanya melintas di atas cincin simpang yang tidak memotong run-nya (R29): jalan layang
 *  tanpa tanda bridge/layer di paket lama, atau jalan sejajar. Marka potongan itu digambar di atas aspal simpang. */
function overForeignRing(part, { rings, roads }, own) {
  const grow = Math.max(...part.segs.map(({ road }) => roads[road].width / 2))
  const { minX, minZ, maxX, maxZ } = boxOf(part.pts)
  const box = { minX: minX - grow, minZ: minZ - grow, maxX: maxX + grow, maxZ: maxZ + grow }
  for (const { id, ring, box: ringBox } of rings) {
    if (own.has(id) || !boxesMeet(box, ringBox)) continue
    for (let k = 0; k < part.segs.length; k++) {
      const half = roads[part.segs[k].road].width / 2
      if (boxesMeet(segmentReach(part.pts, k, half), ringBox) && segmentEnters(part, k, ring, half)) return true
    }
  }
  return false
}

/** Rentang [t0, t1] ⊂ [0, 1] segmen datar seg = [ax, az, bx, bz] yang di dalam cincin. */
function insideSpans(seg, ring) {
  const ts = [0, ...segmentCrossings(seg, [0, 1], 0, [ring]), 1]
  const spans = []
  for (let i = 0; i + 1 < ts.length; i++) {
    const t = (ts[i] + ts[i + 1]) / 2
    if (ts[i + 1] - ts[i] > SAME_ARC_M && insideRing(ring, seg[0] + (seg[2] - seg[0]) * t, seg[1] + (seg[3] - seg[1]) * t)) spans.push([ts[i], ts[i + 1]])
  }
  return spans
}

/** Rentang [t0, t1] ⊂ [0, 1] segmen datar seg = [ax, az, bx, bz] yang di luar semua cincin (`rings`: {ring}). */
export function outsideSpans(seg, rings) {
  const ts = [0, ...rings.flatMap(({ ring }) => segmentCrossings(seg, [0, 1], 0, [ring])).sort((a, b) => a - b), 1]
  const spans = []
  for (let i = 0; i + 1 < ts.length; i++) {
    const t = (ts[i] + ts[i + 1]) / 2
    const [x, z] = [seg[0] + (seg[2] - seg[0]) * t, seg[1] + (seg[3] - seg[1]) * t]
    if (ts[i + 1] - ts[i] > SAME_ARC_M && !rings.some(({ ring }) => insideRing(ring, x, z))) spans.push([ts[i], ts[i + 1]])
  }
  return spans
}

/** Per garis marka (markOffsets), rentang busur potongan tempat garis itu (segmen bukan bare) di dalam
 *  cincin simpang yang memotong run-nya sendiri (`own`), digabung dan urut. */
function ownRingSpans(part, { rings, roads }, own) {
  const cum = arcLengths(part.pts)
  const spans = [[], [], []]
  for (const { id, ring, box } of rings) {
    if (!own.has(id)) continue
    for (let k = 0; k < part.segs.length; k++) {
      const half = roads[part.segs[k].road].width / 2
      const [ax, az, bx, bz] = part.pts.slice(2 * k, 2 * k + 4)
      const len = cum[k + 1] - cum[k]
      if (part.segs[k].bare || len <= 0 || !boxesMeet(segmentReach(part.pts, k, half), box)) continue
      const [nx, nz] = [-(bz - az) / len, (bx - ax) / len]
      markOffsets(half).forEach((d, line) => {
        for (const [t0, t1] of insideSpans([ax + nx * d, az + nz * d, bx + nx * d, bz + nz * d], ring)) spans[line].push([cum[k] + t0 * len, cum[k] + t1 * len])
      })
    }
  }
  return spans.map((list) => normalised(list, cum[cum.length - 1], false))
}

/** Jalan layang (paket sprint 2): bridge atau layer > 0. Petak lama tidak membawa keduanya. */
export const raisedRoad = (road) => road.bridge === true || (road.layer ?? 0) > 0

/**
 * R30: marka potongan 'over' yang di dalam cincin simpangnya sendiri tidak boleh digambar di atas aspal
 * simpang itu. Potongan diberi titik sisipan di batas rentang itu, dan tiap segmen membawa own: per garis
 * marka (markOffsets), apakah garis itu di dalam cincinnya sendiri. Garis itu digambar di tahap tanah
 * seperti potongan lain (tertutup aspal simpang), bukan di tahap 'over'; garis lain segmen itu tetap 'over'.
 */
function withOwnRingSegments(part, cuts, own) {
  const spans = ownRingSpans(part, cuts, own)
  if (spans.every((list) => list.length === 0)) return part
  const cum = arcLengths(part.pts)
  const cut = slicePolyline(part.pts, cum, 0, cum[cum.length - 1], spans.flat(2))
  const ownAt = (s) => spans.map((list) => within(list, s))
  const segs = cut.src.map((k, i) => ({ ...part.segs[k], own: ownAt((cut.arcs[i] + cut.arcs[i + 1]) / 2) }))
  return { ...part, pts: cut.pts, segs }
}

/**
 * Run jalan dipotong di mulut simpang. Tanpa simpang atau cincin yang menyentuhnya: run itu sendiri.
 * @param {{pts: number[], closed: boolean, pieces: object[], startIn: string|null, endIn: string|null}} run dari joinedRuns
 * @param {object[]} segs keterangan tiap segmen run ({road, ext}), satu per segmen pts
 * @param {ReturnType<typeof junctionCuts>} cuts potongan simpang petak
 * @returns {Array<{pts: number[], segs: object[], closed: boolean, over: boolean}>} pts baru; segs per
 *   segmen, dengan bare = di dalam simpang (aspal yang menyusup MOUTH_OVERLAP_M ke cincin, tanpa marka);
 *   over = potongan masuk ke cincin simpang yang tidak memotong run ini (R29); di potongan over yang
 *   markanya masuk ke cincin simpangnya sendiri (juga potongan jalan layang), tiap segmen membawa own = [garis tengah, garis tepi kiri,
 *   garis tepi kanan]: garis itu di dalam cincin sendiri (R30, sisi kiri = normal (−dz, dx))
 */
export function trimmedRuns(run, segs, cuts) {
  const cum = arcLengths(run.pts)
  const { ranges, own } = runRanges(run, cum, cuts)
  const parts = ranges.length === 0 ? [{ pts: run.pts, segs, closed: run.closed }] : cutParts(run, segs, cum, ranges)
  return parts.map((part) => {
    const over = overForeignRing(part, cuts, own)
    const marked = over || part.segs.some(({ road }) => raisedRoad(cuts.roads[road]))   // jalan layang: tahap 'raised' butuh own juga
    return { ...(marked ? withOwnRingSegments(part, cuts, own) : part), over }
  })
}

/** Potongan aspal run di luar rentang potong: titik sisipan di batas marka, segmen bare di dalamnya. */
function cutParts(run, segs, cum, ranges) {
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
  const { minX, maxX, minZ, maxZ } = boxOf(ring)
  return maxX >= 0 && minX <= frame.w && maxZ >= 0 && minZ <= frame.h
}

/** Indeks titik cincin yang sama dengan p, atau −1. */
function ringIndex(ring, [x, z]) {
  for (let i = 0; i < ring.length; i += 2) if ((ring[i] - x) ** 2 + (ring[i + 1] - z) ** 2 < 1e-12) return i / 2
  return -1
}

/**
 * Normal ujung kerb k diarahkan sepanjang tepi cincin yang bertemu di sana selain tepi `along` (titik
 * kerb inti sesudah ujung itu), yaitu garis mulut, kalau tepi itu menuju ke dalam aspal simpang: ujung
 * garis kerb lalu tepat di garis mulut, tempat garis tepi pita berhenti. Pengali miter dibatasi
 * MITER_LIMIT seperti pita jalan.
 */
function endAlongMouth(normals, kerb, k, along, ring, side) {
  const r = ringIndex(ring, [kerb[2 * k], kerb[2 * k + 1]])
  if (r < 0) return
  const m = ring.length / 2
  const next = [(r + m - 1) % m, (r + 1) % m].filter((i) => ring[2 * i] !== along[0] || ring[2 * i + 1] !== along[1])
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

/** Kerb tanpa kait di ujung: titik tengah yang kurang dari KERB_END_M dari ujung pertama atau terakhirnya
 *  dibuang hanya kalau kerb berbelok ke sisi aspal (side) di titik itu, karena garis kerb di sisi dalam
 *  belokan sependek itu terlipat. Belokan menjauhi aspal, misalnya hidung median tipis, tetap: garis kerb
 *  melingkarinya sampai garis tepi lengan berikutnya. Kedua ujung tetap (di cincin). Larik baru. */
function withoutHooks(kerb, side) {
  const n = kerb.length / 2
  const near = (k, end) => Math.hypot(kerb[2 * k] - kerb[2 * end], kerb[2 * k + 1] - kerb[2 * end + 1]) < KERB_END_M
  const turnsIn = (k) => {
    const [ux, uz] = [kerb[2 * k] - kerb[2 * k - 2], kerb[2 * k + 1] - kerb[2 * k - 1]]
    const [vx, vz] = [kerb[2 * k + 2] - kerb[2 * k], kerb[2 * k + 3] - kerb[2 * k + 1]]
    return side * (ux * vz - uz * vx) > 0
  }
  let a = 1
  while (a < n - 1 && near(a, 0) && turnsIn(a)) a++
  let b = n - 2
  while (b >= a && near(b, n - 1) && turnsIn(b)) b--
  return [kerb[0], kerb[1], ...kerb.slice(2 * a, 2 * b + 2), kerb[2 * n - 2], kerb[2 * n - 1]]
}

/** Sisi aspal simpang dari kerb (+1 = sisi normal (−dz, dx)), diuji di tengah segmen terpanjangnya, yang
 *  ada di tepi cincin: segmen pendek kait di ujung bisa menunjuk ke sisi yang salah. */
function asphaltSide(kerb, ring) {
  let best = 0
  const len = (k) => Math.hypot(kerb[2 * k + 2] - kerb[2 * k], kerb[2 * k + 3] - kerb[2 * k + 1])
  for (let k = 1; k < kerb.length / 2 - 1; k++) if (len(k) > len(best)) best = k
  const [dx, dz] = unitDir(kerb, best)
  const [mx, mz] = [(kerb[2 * best] + kerb[2 * best + 2]) / 2, (kerb[2 * best + 1] + kerb[2 * best + 3]) / 2]
  return insideRing(ring, mx - dz * KERB_PROBE_M, mz + dx * KERB_PROBE_M) ? 1 : -1
}

/** Garis tepi sepanjang satu kerb, EDGE_LINE_INSET ke arah aspal simpang, ujungnya di garis mulut.
 *  Memberi garis tengahnya [[x, z], …] (ujung pertama dan terakhir = ujung garis), atau [] untuk kerb kosong. */
function kerbLine(target, kerbIn, ring) {
  const full = []
  for (let k = 0; k + 1 < kerbIn.length; k += 2) appendPoint(full, [kerbIn[k], kerbIn[k + 1]])
  if (full.length < 4) return []
  const side = asphaltSide(full, ring)
  const kerb = withoutHooks(full, side)
  const normals = pointNormals(kerb)
  const [n, m] = [kerb.length / 2, full.length / 2]
  endAlongMouth(normals, kerb, 0, [full[2], full[3]], ring, side)
  endAlongMouth(normals, kerb, n - 1, [full[2 * m - 4], full[2 * m - 3]], ring, side)
  const folds = ribbonFolds(kerb, normals, EDGE_LINE_INSET + EDGE_LINE_W / 2)
  pushRibbon(target, kerb, folds, side * EDGE_LINE_INSET, EDGE_LINE_W / 2)
  return Array.from({ length: n }, (_, k) => sidePoint(folds, k, side * EDGE_LINE_INSET))
}

const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])

/** Ujung di `ends` yang terdekat ke p dan tidak lebih dari EDGE_JOIN_M darinya, atau null. */
function nearestEnd(ends, p, skip = null) {
  let best = null
  for (const e of ends) if (e !== skip && dist(e, p) <= EDGE_JOIN_M && (!best || dist(e, p) < dist(best, p))) best = e
  return best
}

/**
 * T4 round 3: garis kerb berakhir tepat di ujung garis tepi jalan yang bersambung dengannya. Inti bisa memotong
 * kerb sebelum sudut mulut (atau membuang kait di ujungnya), sehingga ujung garis kerb dan ujung garis tepi
 * terpisah sampai 0.5 m; satu potong garis lurus dari ujung garis kerb ke ujung garis tepi terdekat menutupnya.
 * Ujung garis tepi yang sudah di bawah garis kerb sudah bersambung. Sudut mulut tanpa kerb: dua ujung garis
 * tepi yang belum bersambung dan berdekatan disambung langsung.
 * kerbs: garis tengah tiap garis kerb simpang (kerbLine); ends: ujung bebas garis tepi di sekitar cincin;
 * joined: ujung yang sudah bersambung (diisi, untuk seluruh petak).
 */
function joinEdgeEnds(target, kerbs, ends, joined) {
  for (const e of ends) if (kerbs.some((line) => onLine(line, e))) joined.add(e)       // ujung di bawah garis kerb
  for (const k of kerbs.flatMap((line) => [line[0], line.at(-1)])) {
    const e = nearestEnd(ends.filter((f) => !joined.has(f)), k)
    if (!e) continue
    joined.add(e)
    if (dist(e, k) > SAME_END_M) pushLine(target, [...k, ...e], EDGE_LINE_W / 2)
  }
  for (const e of ends) {
    if (joined.has(e)) continue
    const o = nearestEnd(ends.filter((f) => !joined.has(f)), e, e)
    if (!o) continue
    joined.add(e).add(o)
    pushLine(target, [...e, ...o], EDGE_LINE_W / 2)
  }
}

/** Titik p di bawah garis selebar EDGE_LINE_W bergaris tengah line ([[x, z], …])? */
function onLine(line, p) {
  for (let k = 0; k + 1 < line.length; k++) {
    const [[ax, az], [bx, bz]] = [line[k], line[k + 1]]
    const [dx, dz] = [bx - ax, bz - az]
    const t = Math.min(1, Math.max(0, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz || 1)))
    if (Math.hypot(p[0] - ax - dx * t, p[1] - az - dz * t) <= EDGE_LINE_W / 2) return true
  }
  return false
}

/** Ujung di `ends` di dalam kotak cincin yang diperlebar EDGE_JOIN_M. */
function endsNear(ends, ring) {
  const { minX, maxX, minZ, maxZ } = boxOf(ring)
  return ends.filter(([x, z]) => x >= minX - EDGE_JOIN_M && x <= maxX + EDGE_JOIN_M && z >= minZ - EDGE_JOIN_M && z <= maxZ + EDGE_JOIN_M)
}

/**
 * Aspal dan garis kerb tiap simpang petak, satu simpang per langkah. Simpang yang cincinnya tidak
 * menyentuh petak dilewati; bagian di luar petak dibuang saat menempel (petak tetangga menggambarnya).
 * @param {(buf: object, poly: number[], lift: number) => void} drape dari createDraper
 * @param {{graph: {nodes: object[]}, shapes: Map<string, {ring: number[], kerbs: number[][]}>}} junctions tileJunctions(tile)
 * @param {{w: number, h: number}} frame frame lokal petak
 * @param {number[][]} [edgeEnds] ujung bebas garis tepi jalan petak [x, z] (meter lokal), tempat garis kerb berakhir
 * @returns {Generator<void, {asphalt: object, lines: object}, void>} masing-masing {pos, nrm, idx}
 */
export function* junctionSteps(drape, { graph, shapes }, frame, edgeEnds = []) {
  const asphalt = { drape, buf: drapeBuffer(), lift: ASPHALT_LIFT }
  const lines = { drape, buf: drapeBuffer(), lift: LINE_LIFT }
  const joined = new Set()
  for (const node of graph.nodes) {
    const shape = shapes.get(node.id)
    if (node.kind !== 'junction' || !(shape?.ring.length >= 6) || !touchesTile(shape.ring, frame)) continue
    const ring = shoelace(shape.ring) < 0 ? shape.ring : reversedPts(shape.ring)
    for (const tri of triangulateRing(ring)) drape(asphalt.buf, tri, ASPHALT_LIFT)
    const kerbs = shape.kerbs.map((kerb) => kerbLine(lines, kerb, ring)).filter((line) => line.length > 0)
    joinEdgeEnds(lines, kerbs, endsNear(edgeEnds, ring), joined)
    yield
  }
  return { asphalt: asphalt.buf.finish(), lines: lines.buf.finish() }
}
