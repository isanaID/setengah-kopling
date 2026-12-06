// Geometri simpang (sprint 2, Task 4): poligon simpang dipecah jadi segitiga untuk drape, polyline
// jalan dipotong di mulut simpang, run berhenti tempat ia keluar dari cincin, dan junctionSteps
// menggambar satu simpang per langkah: aspal di ASPHALT_LIFT, kerb sebagai garis tepi di LINE_LIFT.
import test from 'node:test'
import assert from 'node:assert/strict'
import { triangulateRing, trimRun, ringExit, junctionSteps } from '../src/junction-geometry.js'
import { tileJunctions } from '../src/tile-junctions.js'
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
