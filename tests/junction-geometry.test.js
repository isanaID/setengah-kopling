// Geometri simpang (sprint 2, Task 4): poligon simpang dipecah jadi segitiga untuk drape, polyline
// jalan dipotong di mulut simpang, run berhenti tempat ia keluar dari cincin, dan junctionSteps
// menggambar satu simpang per langkah: aspal di ASPHALT_LIFT, kerb sebagai garis tepi di LINE_LIFT.
import test from 'node:test'
import assert from 'node:assert/strict'
import { triangulateRing, trimRun, ringExit, junctionSteps, junctionCuts, trimmedRuns } from '../src/junction-geometry.js'
import { tileJunctions, joinedRuns } from '../src/tile-junctions.js'
import { MOUTH_OVERLAP_M } from '../vendor/peta-inti/index.js'
import { ASPHALT_LIFT, LINE_LIFT, EDGE_LINE_W, EDGE_LINE_INSET } from '../src/tile-geometry.js'

/** Σ(x_i·z_{i+1} − x_{i+1}·z_i): negatif = arah putar pita jalan yang menghadap ke atas. */
function shoelace(ring) {
  let sum = 0
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length
    sum += ring[i] * ring[j + 1] - ring[j] * ring[i + 1]
  }
  return sum
}

const areaOf = (tris) => tris.reduce((s, t) => s + Math.abs(shoelace(t)) / 2, 0)

function assertTriangulation(ring, label) {
  const tris = triangulateRing(ring)
  const sign = Math.sign(shoelace(ring))
  for (const t of tris) {
    assert.equal(t.length, 6, `${label}: segitiga [x0, z0, x1, z1, x2, z2]`)
    assert.equal(Math.sign(shoelace(t)), sign, `${label}: arah putar segitiga ${t} sama dengan ring`)
  }
  const area = Math.abs(shoelace(ring)) / 2
  assert.ok(Math.abs(areaOf(tris) - area) < 1e-6 * Math.max(1, area), `${label}: luas ${areaOf(tris)} vs ${area}`)
  return tris
}

test('triangulateRing: a square gives 2 triangles wound like the square', () => {
  const square = [0, 0, 0, 10, 10, 10, 10, 0]
  assert.ok(shoelace(square) < 0, 'fixture: arah putar pita jalan')
  assert.equal(assertTriangulation(square, 'persegi').length, 2)
})

test('triangulateRing: a non-convex L gives 4 triangles whose areas add up to the L', () => {
  const ell = [0, 0, 0, 10, 10, 10, 10, 6, 4, 6, 4, 0]
  assert.equal(assertTriangulation(ell, 'L').length, 4)
  assert.equal(assertTriangulation(reversed(ell), 'L dibalik').length, 4)
  // Tidak ada segitiga di ceruk L (x > 4, z < 6).
  for (const t of triangulateRing(ell)) {
    const cx = (t[0] + t[2] + t[4]) / 3
    const cz = (t[1] + t[3] + t[5]) / 3
    assert.ok(!(cx > 4 && cz < 6), `segitiga ${t} di luar L`)
  }
})

test('triangulateRing: a point on an edge and a repeated point give no flat triangles', () => {
  const ring = [0, 0, 0, 5, 0, 10, 10, 10, 10, 10, 10, 0]
  const tris = assertTriangulation(ring, 'titik segaris')
  for (const t of tris) assert.ok(Math.abs(shoelace(t)) > 1e-9, `segitiga ${t} tidak gepeng`)
})

test('triangulateRing: the ring of a + junction from the core is cut up without loss', () => {
  const tile = { key: 'uji', roads: [road(7, line(240, 300, 360, 300)), road(7, line(300, 240, 300, 360))] }
  const { ring } = tileJunctions(tile).shapes.get('3000:3000')
  assert.ok(ring.length >= 16, 'fixture: cincin simpang +')
  assert.equal(assertTriangulation(ring, 'simpang +').length, ring.length / 2 - 2)
})

test('triangulateRing refuses a ring with fewer than 3 points', () => {
  assert.throws(() => triangulateRing([0, 0, 1, 1]), RangeError)
  assert.throws(() => triangulateRing(null), TypeError)
})

// --- trimRun -------------------------------------------------------------------------------

const lengthOf = (pts) => {
  let sum = 0
  for (let k = 2; k < pts.length; k += 2) sum += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1])
  return sum
}

test('trimRun cuts a 20 m straight line 3 m from the start and 4 m from the end: 13 m left', () => {
  const pts = [0, 0, 10, 0, 20, 0]
  const out = trimRun(pts, 3, 4)
  assert.deepEqual(out, [3, 0, 10, 0, 16, 0])
  assert.ok(Math.abs(lengthOf(out) - 13) < 1e-9)
  assert.deepEqual(pts, [0, 0, 10, 0, 20, 0], 'masukan tidak diubah (R20)')
  assert.notEqual(trimRun(pts, 0, 0), pts, 'selalu larik baru')
  assert.deepEqual(trimRun(pts, 0, 0), pts)
})

test('trimRun measures along the polyline, across its bends', () => {
  const out = trimRun([0, 0, 10, 0, 10, 10], 12, 1)
  assert.deepEqual(out, [10, 2, 10, 9])
})

test('trimRun gives null when the cuts leave less than 0.5 m or pass each other', () => {
  const pts = [0, 0, 10, 0, 20, 0]
  assert.equal(trimRun(pts, 15, 6), null, 'potong melebihi panjang')
  assert.equal(trimRun(pts, 10, 9.6), null, '0.4 m tersisa')
  assert.deepEqual(trimRun(pts, 10, 9.5), [10, 0, 10.5, 0], 'tepat 0.5 m tetap ada')
})

test('trimRun refuses negative or non-finite cuts', () => {
  assert.throws(() => trimRun([0, 0, 10, 0], -1, 0), RangeError)
  assert.throws(() => trimRun([0, 0, 10, 0], 0, Number.NaN), RangeError)
})

// --- ringExit (koreksi C3: ujung run di dua cincin yang bertumpuk) ----------------------------

const box = (x0, z0, x1, z1) => [x0, z0, x0, z1, x1, z1, x1, z0]

test('ringExit walks from the start of a run until it is outside every ring it was in', () => {
  const A = box(0, 0, 10, 10)
  const B = box(8, 0, 20, 10)       // bertumpuk dengan A di 8 ≤ x ≤ 10
  const C = box(12, 0, 20, 10)      // terpisah dari A: celah 10 < x < 12
  const run = [5, 5, 15, 5, 30, 5]
  assert.ok(Math.abs(ringExit(run, [A, B]) - 15) < 1e-9, 'keluar dari B, cincin terakhir yang dimasuki')
  assert.ok(Math.abs(ringExit(run, [B, A]) - 15) < 1e-9, 'urutan cincin tidak berpengaruh')
  assert.ok(Math.abs(ringExit(run, [A, C]) - 5) < 1e-9, 'berhenti di celah: cincin C tidak bersambung')
  assert.equal(ringExit([-5, 5, 30, 5], [A, B]), 0, 'mulai di luar semua cincin')
  assert.ok(Math.abs(ringExit([1, 1, 9, 9], [A]) - Math.hypot(8, 8)) < 1e-9, 'seluruh run di dalam cincin')
  assert.equal(ringExit(run, []), 0, 'tanpa cincin')
})

// --- trimmedRuns ---------------------------------------------------------------------------

test('trimmedRuns cuts a run end that no arm trims where it leaves the last of two overlapping rings (C3)', () => {
  // Dua simpang tanpa lengan di run ini; titik awal run di cincin A, yang bertumpuk dengan B.
  const nodes = [{ id: 'A', kind: 'junction', x: 5, z: 5, arms: [] }, { id: 'B', kind: 'junction', x: 14, z: 5, arms: [] }]
  const shapes = new Map([['A', { ring: box(0, 0, 10, 10), mouths: [] }], ['B', { ring: box(8, 0, 20, 10), mouths: [] }]])
  const roads = [road(7, [5, 5, 15, 5, 30, 5])]
  const run = { pts: roads[0].pts, closed: false, pieces: [{ road: 0, k: 0, s: 0, reversed: false }], startIn: 'A', endIn: null }
  const segs = [{ road: 0, ext: false }, { road: 0, ext: false }]
  for (const order of [nodes, [...nodes].reverse()]) {
    const parts = trimmedRuns(run, segs, junctionCuts(roads, { graph: { nodes: order }, shapes }))
    assert.equal(parts.length, 1, `satu potongan (urutan ${order.map((n) => n.id)})`)
    const [x0, z0, ...rest] = parts[0].pts
    assert.ok(Math.abs(x0 - (20 - MOUTH_OVERLAP_M)) < 1e-9 && z0 === 5, `aspal mulai MOUTH_OVERLAP_M sebelum keluar dari B, dapat ${x0}`)
    assert.deepEqual(rest, [20, 5, 30, 5], 'marka mulai tepat di tepi B')
    assert.deepEqual(parts[0].segs.map((s) => s.bare), [true, false])
  }
})

// C1 (T4 round 1): an end in a ring that an arm already trims is left alone; an end no arm trims is cut where the run
// leaves the ring. Both halves, for the start and for the end of the run (round 2 closes the end-side gap in the tests).
// Run 40 m di sepanjang z = 5: ujung dekat O memiliki lengan (mulut 2 m); ujung di cincin F (x ≥ 30) tanpa lengan.
const NEAR_O = { id: 'O', kind: 'junction', x: 0, z: 5, arms: [{ road: 0, at: 0, dir: 1 }] }
const FAR_F = { id: 'F', kind: 'junction', x: 40, z: 5, arms: [] }
const O_AT_END = { id: 'O', kind: 'junction', x: 0, z: 5, arms: [{ road: 0, at: 2, dir: -1 }] }
const ARM_AND_FREE_END = [
  ['start trimmed by an arm, end free in ring F', [0, 5, 20, 5, 36, 5], [NEAR_O, FAR_F], { startIn: 'O', endIn: 'F' }, [1.7, 5, 2, 5, 20, 5, 30, 5, 30.3, 5]],
  ['end trimmed by an arm, start free in ring F', [36, 5, 20, 5, 0, 5], [FAR_F, O_AT_END], { startIn: 'F', endIn: 'O' }, [30.3, 5, 30, 5, 20, 5, 2, 5, 1.7, 5]],
]
for (const [label, pts, nodes, ends, expected] of ARM_AND_FREE_END) {
  test(`trimmedRuns cuts a run end that no arm trims, whichever end an arm trims: ${label} (C1)`, () => {
    const shapes = new Map([['O', { ring: [-10, 5, 0, -5, 8, 5, 0, 25], mouths: [2] }], ['F', { ring: box(30, 0, 50, 10), mouths: [] }]])
    const roads = [road(7, pts)]
    const run = { pts, closed: false, pieces: [{ road: 0, k: 0, s: 0, reversed: false }], ...ends }
    const segs = [{ road: 0, ext: false }, { road: 0, ext: false }]
    const parts = trimmedRuns(run, segs, junctionCuts(roads, { graph: { nodes }, shapes }))
    assert.equal(parts.length, 1)
    assert.deepEqual(parts[0].pts.map((v) => +v.toFixed(9)), expected, 'pts: aspal mulai MOUTH_OVERLAP_M di dalam ring, marka di batasnya')
  })
}

test('trimmedRuns treats the start and the end of a closed run as one point when an arm trims either side (C1)', () => {
  // Lingkaran 30 m, titik tutup (330, 300) di cincin O; satu lengan di titik tutup, di sisi akhir run (mulut 2 m).
  // Awal run sama dengan titik tutup, jadi sudah terpotong: ia tidak dipotong sekali lagi sampai keluar cincin
  // (C1 tanpa `closed`: aspal baru mulai di tepi cincin, bukan di titik tutup).
  const loop = []
  for (let i = 0; i <= 48; i++) loop.push(round1(300 + 30 * Math.cos((7.5 * i * Math.PI) / 180)), round1(300 + 30 * Math.sin((7.5 * i * Math.PI) / 180)))
  const last = loop.length / 2 - 1
  const node = { id: 'O', kind: 'junction', x: 330, z: 300, arms: [{ road: 0, at: last, dir: -1 }] }
  const shapes = new Map([['O', { ring: box(324, 294, 340, 306), mouths: [2] }]])
  const roads = [road(7, loop)]
  const run = { pts: loop, closed: true, pieces: [{ road: 0, k: 0, s: 0, reversed: false }], startIn: 'O', endIn: 'O' }
  const segs = Array.from({ length: last }, () => ({ road: 0, ext: false }))
  const parts = trimmedRuns(run, segs, junctionCuts(roads, { graph: { nodes: [node] }, shapes }))
  assert.equal(parts.length, 1, 'satu potongan terbuka')
  assert.deepEqual(parts[0].pts.slice(0, 2), [330, 300], 'potongan mulai di titik tutup: awal run tidak dipotong kedua kali')
})

test('trimmedRuns flags, per mark line, the stretch of an over part that is still inside its own junction ring (R30)', () => {
  // Jalan 7 m ke timur dari simpul O (mulut 2 m) lalu melintas di atas cincin F (tanpa lengan): potongannya 'over'.
  // Cincin O runcing ke timur dan tidak simetris: garis tengah (z = 5) keluar di x = 8, garis tepi kiri (normal
  // (−dz, dx) = +z, z = 8,3) di x = 8 − 0,4 · 3,3 = 6,68, garis tepi kanan (z = 1,7) di x = 8 − 0,8 · 3,3 = 5,36.
  const nodes = [{ id: 'O', kind: 'junction', x: 0, z: 5, arms: [{ road: 0, at: 0, dir: 1 }] }, { id: 'F', kind: 'junction', x: 35, z: 5, arms: [] }]
  const shapes = new Map([['O', { ring: [-10, 5, 0, -5, 8, 5, 0, 25], mouths: [2] }], ['F', { ring: box(30, 0, 40, 10), mouths: [] }]])
  const roads = [road(7, [0, 5, 20, 5, 60, 5])]
  const run = { pts: roads[0].pts, closed: false, pieces: [{ road: 0, k: 0, s: 0, reversed: false }], startIn: 'O', endIn: null }
  const [part] = trimmedRuns(run, [{ road: 0, ext: false }, { road: 0, ext: false }], junctionCuts(roads, { graph: { nodes }, shapes }))
  assert.equal(part.over, true, 'fixture: potongan melintas di atas cincin F')
  const marked = part.segs.flatMap((seg, k) => (seg.bare ? [] : [[+part.pts[2 * k].toFixed(9), +part.pts[2 * k + 2].toFixed(9), seg.own ?? null]]))
  assert.deepEqual(marked, [
    [2, 5.36, [true, true, true]], [5.36, 6.68, [true, true, false]], [6.68, 8, [true, false, false]],
    [8, 20, [false, false, false]], [20, 60, [false, false, false]],
  ], '[x awal, x akhir, own per garis: tengah, tepi kiri, tepi kanan]')
})

test('trimmedRuns gives open parts for a closed loop cut at its junctions, and keeps an uncut loop closed', () => {
  // Lingkaran 30 m di (300, 300), titik tutup di (330, 300); jalan masuk di (300, 330) dan (300, 270).
  const loop = []
  for (let i = 0; i <= 48; i++) loop.push(round1(300 + 30 * Math.cos((7.5 * i * Math.PI) / 180)), round1(300 + 30 * Math.sin((7.5 * i * Math.PI) / 180)))
  const partsOf = (tile) => {
    const junctions = tileJunctions(tile)
    const run = joinedRuns(tile, junctions.graph, junctions.shapes).find((r) => r.pieces[0].road === 0)
    assert.equal(run.closed, true, 'fixture: run lingkaran tertutup')
    return trimmedRuns(run, run.segRoads.map((r) => ({ road: r, ext: false })), junctionCuts(tile.roads, junctions))
  }
  const cut = partsOf({ key: 'uji', roads: [road(7, loop), road(7, line(300, 330, 300, 390)), road(7, line(300, 270, 300, 210))] })
  assert.equal(cut.length, 2, 'dua potongan di antara kedua simpang')
  assert.deepEqual(cut.map((p) => p.closed), [false, false], 'potongan lingkaran yang terpotong terbuka')
  assert.deepEqual(partsOf({ key: 'uji', roads: [road(7, loop)] }).map((p) => p.closed), [true], 'lingkaran tanpa simpang tetap tertutup')
})

// --- junctionSteps ---------------------------------------------------------------------------

const round1 = (v) => Math.round(v * 10) / 10
const road = (width, pts) => ({ width, lanes: 2, oneway: false, pts })
function line(ax, az, bx, bz, step = 4) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step))
  const out = []
  for (let i = 0; i <= n; i++) out.push(round1(ax + ((bx - ax) * i) / n), round1(az + ((bz - az) * i) / n))
  return out
}
function reversed(pts) {
  const out = []
  for (let k = pts.length - 2; k >= 0; k -= 2) out.push(pts[k], pts[k + 1])
  return out
}

function insideRing(ring, x, z) {
  let inside = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

function distToPolyline(pts, x, z) {
  let best = Infinity
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const [ax, az, bx, bz] = pts.slice(k, k + 4)
    const dx = bx - ax, dz = bz - az
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t))
  }
  return best
}

/** Jalankan generator sampai selesai; drape palsu mencatat tiap poligon dan lift-nya. */
function runSteps(junctions, frame) {
  const calls = []
  const drape = (buf, poly, lift) => calls.push({ poly: [...poly], lift })
  const steps = junctionSteps(drape, junctions, frame)
  let pauses = 0
  let step = steps.next()
  while (!step.done) {
    pauses++
    step = steps.next()
  }
  return { calls, pauses, value: step.value }
}

const FRAME = { w: 600, h: 600 }

test('junctionSteps drapes the ring as triangles at ASPHALT_LIFT and each kerb as an edge line at LINE_LIFT', () => {
  const tile = { key: 'uji', roads: [road(7, line(240, 300, 360, 300)), road(7, line(300, 240, 300, 360))] }
  const junctions = tileJunctions(tile)
  const { ring, kerbs } = junctions.shapes.get('3000:3000')
  const { calls, value } = runSteps(junctions, FRAME)
  const asphalt = calls.filter((c) => c.lift === ASPHALT_LIFT)
  const lines = calls.filter((c) => c.lift === LINE_LIFT)
  assert.equal(asphalt.length + lines.length, calls.length, 'hanya dua lift')
  for (const { poly } of asphalt) assert.equal(poly.length, 6, 'aspal: segitiga (drape hanya menerima poligon cembung)')
  assert.ok(Math.abs(areaOf(asphalt.map((c) => c.poly)) - Math.abs(shoelace(ring)) / 2) < 1e-6, 'luas aspal = luas cincin')
  for (const { poly } of [...asphalt, ...lines]) assert.ok(shoelace(poly) < 0, `poligon ${poly} menghadap ke atas`)
  // Kerb: garis selebar EDGE_LINE_W, EDGE_LINE_INSET di dalam tepi aspal simpang, seperti garis tepi pita.
  assert.ok(kerbs.length === 4 && kerbs.every((k) => k.length >= 4), 'fixture: empat kerb')
  const kerbLength = kerbs.reduce((s, k) => s + lengthOf(k), 0)
  const lineArea = areaOf(lines.map((c) => c.poly))
  assert.ok(Math.abs(lineArea - kerbLength * EDGE_LINE_W) < 0.15 * kerbLength * EDGE_LINE_W, `luas garis ${lineArea} vs ${kerbLength * EDGE_LINE_W}`)
  for (const { poly } of lines) {
    for (let k = 0; k < poly.length; k += 2) {
      // Ujung garis kerb tepat di garis mulut (tepi cincin): tepi ikut, dengan toleransi 1 µm.
      const onRing = insideRing(ring, poly[k], poly[k + 1]) || distToPolyline([...ring, ring[0], ring[1]], poly[k], poly[k + 1]) < 1e-6
      assert.ok(onRing, `titik garis kerb (${poly[k]}, ${poly[k + 1]}) di atas aspal simpang`)
      const d = Math.min(...kerbs.map((kerb) => distToPolyline(kerb, poly[k], poly[k + 1])))
      assert.ok(d >= EDGE_LINE_INSET - EDGE_LINE_W / 2 - 0.01 && d <= EDGE_LINE_INSET + EDGE_LINE_W / 2 + 0.02,
        `titik garis kerb ${d.toFixed(3)} m dari kerb`)
    }
  }
  assert.ok(value && value.asphalt && value.lines, 'mengembalikan {asphalt, lines}')
})

/** Segitiga garis kerb yang menghadap ke bawah atau keluar dari aspal simpang (toleransi 1 µm di tepi cincin). */
function kerbLineFaults(ring, kerbs, frame = FRAME) {
  const junctions = { graph: { nodes: [{ id: 'J', kind: 'junction', x: ring[0], z: ring[1] }] }, shapes: new Map([['J', { ring, mouths: [], kerbs }]]) }
  const lines = runSteps(junctions, frame).calls.filter((c) => c.lift === LINE_LIFT)
  assert.ok(lines.length > 0, 'ada garis kerb')
  const closedRing = [...ring, ring[0], ring[1]]
  const wrong = []
  for (const { poly } of lines) {
    if (shoelace(poly) >= 0) wrong.push(['menghadap ke bawah', poly.map((v) => +v.toFixed(3))])
    for (let k = 0; k < poly.length; k += 2) {
      if (!insideRing(ring, poly[k], poly[k + 1]) && distToPolyline(closedRing, poly[k], poly[k + 1]) > 1e-6) wrong.push(['di luar aspal', +poly[k].toFixed(3), +poly[k + 1].toFixed(3)])
    }
  }
  return wrong
}

test('junctionSteps: a kerb that starts with a 3 cm jog still gives a kerb line on the junction asphalt, facing up', () => {
  // Dago 16/52358/34022 simpul 3256:1346 (lokal petak): kerb mulai dengan segmen 2.8 cm yang berbelok
  // tajam, lebih pendek dari jangkauan garis kerb (EDGE_LINE_INSET + EDGE_LINE_W / 2).
  const ring = [321.89, 139.45, 324.647, 140.632, 324.658, 140.606, 325, 141.35, 325.292, 141.739, 328.892, 139.039,
    328.891, 139.038, 327.796, 134.112, 327.244, 134.096, 327.277, 133.94, 324.345, 133.306, 324.182, 134.061, 323.404,
    135.088, 323.525, 135.634]
  const kerb = [324.647, 140.632, 324.658, 140.606, 325, 141.35, 325.292, 141.739]
  assert.deepEqual(kerbLineFaults(ring, [kerb]), [])
})

test('junctionSteps: a kerb whose 18 cm end hook is dropped still draws its line on the asphalt side', () => {
  // Dago 16/52357/34024 simpul 6268:184 (lokal petak): kerb 0 mulai dengan titik ganda lalu segmen 17.6 cm
  // yang berbelok ~90°. Tanpa segmen itu, sisi aspal harus tetap diuji di tepi kerb yang panjang.
  const ring = [630.199, 16.91, 623.726, 16.321, 623.726, 16.321, 623.559, 16.265, 623.242, 17.214, 623.123, 17.665,
    622.927, 18.645, 630.281, 20.116, 630.413, 19.456, 630.423, 19.41, 630.434, 19.365, 630.447, 19.32, 630.461, 19.276,
    630.674, 18.637, 630.06, 18.433]
  const kerbs = [
    [623.726, 16.321, 623.726, 16.321, 623.559, 16.265, 623.242, 17.214, 623.123, 17.665, 622.927, 18.645],
    [630.281, 20.116, 630.413, 19.456, 630.423, 19.41, 630.434, 19.365, 630.447, 19.32, 630.461, 19.276, 630.674, 18.637],
    [630.06, 18.433, 630.199, 16.91],
  ]
  assert.deepEqual(kerbLineFaults(ring, kerbs, { w: 1000, h: 1000 }), [])   // bingkai lebar: x ≈ 630 di luar 600 m
})

test('junctionSteps: the kerb line wraps a thin median nose and ends where the next arm\'s edge line ends', () => {
  // Dago 16/52359/34021 simpul 3856:4716 (lokal petak): kerb 0 adalah median 10 cm di antara dua lengan; ujungnya
  // berbelok 10 cm melintasi hidung median, menjauh dari aspal. Garis kerb harus tetap melingkari hidung itu sampai
  // titik di tepi mulut berikutnya, EDGE_LINE_INSET dari ujung kerb, tempat garis tepi jalan lengan itu berakhir.
  const ring = [380.466, 473.981, 389.197, 476.164, 389.266, 475.891, 389.296, 475.762, 389.486, 474.892, 389.582, 474.917,
    389.577, 474.938, 398.308, 477.121, 398.869, 474.878, 399.405, 472.675, 390.66, 470.547, 390.482, 470.5, 390.77, 469.276,
    390.866, 468.9, 382.15, 466.659, 381.883, 467.204, 381.422, 467.599, 380.842, 467.778, 380.238, 467.713, 378.861, 471.997,
    379.311, 472.142, 379.382, 472.163, 379.423, 472.175, 379.934, 472.435, 380.31, 472.867, 380.496, 473.409]
  const kerb = [389.197, 476.164, 389.266, 475.891, 389.296, 475.762, 389.486, 474.892, 389.582, 474.917, 389.577, 474.938]
  const junctions = { graph: { nodes: [{ id: 'J', kind: 'junction', x: 390.05, z: 472.7 }] }, shapes: new Map([['J', { ring, mouths: [], kerbs: [kerb] }]]) }
  const lines = runSteps(junctions, FRAME).calls.filter((c) => c.lift === LINE_LIFT)
  const [ex, ez] = [389.577, 474.938]
  const along = Math.hypot(398.308 - ex, 477.121 - ez)
  const meet = [ex + ((398.308 - ex) / along) * EDGE_LINE_INSET, ez + ((477.121 - ez) / along) * EDGE_LINE_INSET]
  const gap = Math.min(...lines.map(({ poly }) => (insideRing(poly, ...meet) ? 0 : distToPolyline([...poly, poly[0], poly[1]], ...meet))))
  assert.ok(gap < 0.01, `garis kerb ${gap.toFixed(3)} m dari ujung garis tepi lengan berikutnya`)
  assert.deepEqual(kerbLineFaults(ring, [kerb]), [])
})

test('junctionSteps takes one step per junction and skips junctions whose ring misses the tile', () => {
  const tile = { key: 'uji', roads: [
    road(7, line(240, 300, 360, 300)), road(7, line(300, 240, 300, 300)),     // T di (300, 300)
    road(7, line(240, 500, 360, 500)), road(7, line(300, 500, 300, 560)),     // T di (300, 500)
  ] }
  const junctions = tileJunctions(tile)
  assert.equal(junctions.graph.nodes.filter((n) => n.kind === 'junction').length, 2, 'fixture: dua simpang')
  assert.ok(runSteps(junctions, FRAME).pauses >= 2, 'satu jeda per simpang')
  const near = runSteps(junctions, { w: 400, h: 400 })   // simpang (300, 500) di luar petak 400 × 400 m
  const centres = near.calls.filter((c) => c.lift === ASPHALT_LIFT).map((c) => (c.poly[1] + c.poly[3] + c.poly[5]) / 3)
  assert.ok(centres.length > 0 && centres.every((z) => z < 400), 'simpang di luar petak tidak digambar')
})
