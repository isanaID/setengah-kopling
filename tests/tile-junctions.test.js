// Graf dan bentuk simpang per petak (sprint 2, Task 3): tileJunctions menghitung graf inti dan
// bentuk tiap simpul sekali per objek petak, dan joinedRuns menyambung potongan jalan di simpul
// 'join' menjadi satu polyline, supaya pita aspal digambar dengan miter, bukan baji, di sambungan.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tileJunctions, tileJunctionsSteps, joinedRuns } from '../src/tile-junctions.js'
import { junctionGraph, junctionShape, prepareJunctionShapes } from '../vendor/peta-inti/index.js'
import { openPack } from '../src/map-pack.js'
import { peekTileJunctions } from '../src/tile-junctions.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const road = (width, pts, over = {}) => ({ width, lanes: 2, oneway: false, pts, ...over })
const tileOf = (...roads) => ({ key: '16/52359/34021', roads })
const round1 = (v) => Math.round(v * 10) / 10

/** Titik datar dari (ax, az) ke (bx, bz), berjarak ≤ step m, dibulatkan 0.1 m seperti paket. */
function line(ax, az, bx, bz, step = 4) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step))
  const out = []
  for (let i = 0; i <= n; i++) out.push(round1(ax + ((bx - ax) * i) / n), round1(az + ((bz - az) * i) / n))
  return out
}

const reversed = (pts) => {
  const out = []
  for (let k = pts.length - 2; k >= 0; k -= 2) out.push(pts[k], pts[k + 1])
  return out
}

const pathLength = (pts) => {
  let sum = 0
  for (let k = 2; k < pts.length; k += 2) sum += Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1])
  return sum
}

const runsOf = (tile) => {
  const { graph, shapes } = tileJunctions(tile)
  return joinedRuns(tile, graph, shapes)
}

// Simpang T: jalan tembus 7 m timur-barat lewat (200, 200), cabang 7 m ke selatan.
const THROUGH = () => road(7, line(160, 200, 240, 200))
const SIDE = () => road(7, line(200, 200, 200, 240))

// --- tileJunctions -----------------------------------------------------------------------

test('tileJunctions is memoised per tile object, and a tile without roads has no nodes', () => {
  const empty = tileOf()
  const none = tileJunctions(empty)
  assert.equal(tileJunctions(empty), none, 'panggilan kedua: objek yang sama')
  assert.deepEqual(none.graph.nodes, [])
  assert.equal(none.shapes.size, 0)
  const tee = tileOf(THROUGH(), SIDE())
  assert.equal(tileJunctions(tee), tileJunctions(tee))
  assert.notEqual(tileJunctions({ ...tee }), tileJunctions(tee), 'salinan petak adalah petak lain')
})

test('tileJunctions gives the core graph and junctionShape of every node, on the tile\'s own roads array', () => {
  const tee = tileOf(THROUGH(), SIDE())
  const { graph, shapes } = tileJunctions(tee)
  assert.deepEqual(graph, junctionGraph(tee.roads))
  assert.equal(shapes.size, graph.nodes.length)
  for (const node of graph.nodes) assert.deepEqual(shapes.get(node.id), junctionShape(node, tee.roads))
  const junction = graph.nodes.find((n) => n.kind === 'junction')
  assert.equal(junction.id, '2000:2000')
  assert.ok(shapes.get(junction.id).ring.length >= 8, 'simpang T punya cincin aspal')
})

test('tileJunctions refuses a tile without a roads array', () => {
  assert.throws(() => tileJunctions({ key: '16/1/1' }), { name: 'TypeError', message: /roads/ })
  assert.throws(() => tileJunctions(null), { name: 'TypeError' })
})

// --- tileJunctionsSteps (Task 4b, R10, R25) ----------------------------------------------

/** Salinan petak dengan larik roads dan pts baru: inti menyimpan indeksnya per objek larik itu. */
const freshTile = (tile) => ({ ...tile, roads: tile.roads.map((r) => ({ ...r, pts: r.pts.slice() })) })
let dagoPack = null
const dagoTile = (key) => {
  dagoPack ??= openPack(new Uint8Array(readFileSync(ROOT + 'assets/maps/dago.peta.zip')), 'dago.peta.zip')
  return freshTile(dagoPack.tiles.get(key))
}
/** Petak Dago kecil: 34 jalan, 31 simpul, beberapa potong prepareJunctionShapes. */
const SMALL_DAGO = '16/52358/34020'

/** Jalankan generator sampai habis sambil menghitung jedanya. */
function drainSteps(steps) {
  let pauses = 0
  let step = steps.next()
  while (!step.done) {
    pauses++
    step = steps.next()
  }
  return { pauses, value: step.value }
}

/** Banyak panggilan prepareJunctionShapes yang dibutuhkan inti untuk jalan petak ini (pada salinan). */
function preparePieces(tile) {
  const { roads } = freshTile(tile)
  let calls = 1
  while (!prepareJunctionShapes(roads)) calls++
  return calls
}

test('tileJunctionsSteps pauses between pieces on a multi-node tile and returns what tileJunctions gives', () => {
  const tile = dagoTile(SMALL_DAGO)
  const { pauses, value } = drainSteps(tileJunctionsSteps(tile))
  assert.ok(value.graph.nodes.length > 10, `fixture: banyak simpul (${value.graph.nodes.length})`)
  assert.ok(pauses > 1, `${pauses} jeda`)
  assert.deepEqual(value, tileJunctions(freshTile(tile)))
})

test('tileJunctionsSteps fills the tileJunctions memo: tileJunctions returns the same object, a second run returns it without a pause', () => {
  const tile = dagoTile(SMALL_DAGO)
  const { value } = drainSteps(tileJunctionsSteps(tile))
  assert.equal(tileJunctions(tile), value, 'tileJunctions membaca memo, tidak menghitung ulang')
  const again = drainSteps(tileJunctionsSteps(tile))
  assert.equal(again.pauses, 0, 'petak yang sudah dihitung: tanpa jeda')
  assert.equal(again.value, value)
  const tee = tileOf(THROUGH(), SIDE())
  const sync = tileJunctions(tee)
  assert.deepEqual(drainSteps(tileJunctionsSteps(tee)), { pauses: 0, value: sync }, 'memo dari tileJunctions juga dipakai')
})

test('tileJunctionsSteps on a tile without roads gives an empty graph; without a roads array it throws the TypeError of tileJunctions', () => {
  const { value } = drainSteps(tileJunctionsSteps(tileOf()))
  assert.deepEqual(value.graph.nodes, [])
  assert.equal(value.shapes.size, 0)
  for (const bad of [{ key: '16/1/1' }, null, { key: '16/1/2', roads: 'x' }]) {
    let expected = null
    try { tileJunctions(bad) } catch (error) { expected = error }
    assert.ok(expected instanceof TypeError, 'tileJunctions melempar TypeError')
    assert.throws(() => tileJunctionsSteps(bad).next(), { name: 'TypeError', message: expected.message })
  }
})

test('tileJunctionsSteps: a pause after each prepare piece and after the graph, then shape batches closed by the time budget, each with at least one node', () => {
  const tile = dagoTile(SMALL_DAGO)
  const pieces = preparePieces(tile)
  assert.ok(pieces > 1, `fixture: beberapa potong persiapan (${pieces})`)
  // Jam diam: anggaran tidak pernah habis, jadi semua bentuk satu batch.
  const frozen = drainSteps(tileJunctionsSteps(freshTile(tile), { now: () => 0 }))
  assert.equal(frozen.pauses, pieces + 1, 'satu jeda per potong persiapan, satu sesudah graf')
  // Tiap bacaan jam maju 1 ms dengan anggaran 1 ms: tiap bentuk menghabiskan anggaran, jadi satu simpul per batch.
  let t = 0
  const ticking = drainSteps(tileJunctionsSteps(freshTile(tile), { budgetMs: 1, now: () => (t += 1) }))
  const nodes = frozen.value.graph.nodes.length
  assert.equal(ticking.pauses, pieces + 1 + nodes - 1, 'satu simpul per batch, tanpa batch kosong')
  assert.deepEqual(ticking.value, frozen.value, 'pembagian batch tidak mengubah hasil')
  // Tiap bacaan jam maju 2 ms dengan anggaran 5 ms: 3 simpul per batch, asal jam batch dimulai ulang
  // sesudah tiap jeda. Tanpa mulai ulang, tiap simpul sesudah batch pertama menjadi batch sendiri.
  let u = 0
  const partial = drainSteps(tileJunctionsSteps(freshTile(tile), { budgetMs: 5, now: () => (u += 2) }))
  assert.equal(partial.pauses, pieces + 1 + Math.ceil(nodes / 3) - 1, 'tiga simpul per batch')
  assert.deepEqual(partial.value, frozen.value)
})

// Tiga simpang T di satu jalan tembus: satu potong persiapan, tiga simpul.
const LADDER = () => tileOf(road(7, line(100, 200, 300, 200)), road(7, line(140, 200, 140, 240)),
  road(7, line(200, 200, 200, 160)), road(7, line(260, 200, 260, 240)))

/** Generator dengan jam uji satu simpul per batch, dijalankan sampai fase `phase`, belum selesai:
 *  'prepare' = jeda sesudah potong persiapan pertama, 'shapes' = di loop bentuk, dua bentuk sudah jadi. */
function stepInto(tile, phase) {
  let t = 0
  const steps = tileJunctionsSteps(tile, { budgetMs: 1, now: () => (t += 1) })
  const count = phase === 'prepare' ? 1 : preparePieces(tile) + 1 + 2
  for (let i = 0; i < count; i++) assert.equal(steps.next().done, false, `${phase}: generator belum selesai`)
  return steps
}

/** Hasil lengkap: satu bentuk per simpul, sama dengan hasil salinan dalam petak (cache inti tidak terbagi). */
function assertComplete(result, reference, label) {
  assert.equal(result.shapes.size, result.graph.nodes.length, `${label}: satu bentuk per simpul`)
  assert.deepEqual(result, reference, `${label}: sama dengan salinan baru`)
}

for (const phase of ['prepare', 'shapes']) {
  test(`a tileJunctionsSteps cancelled with return() in the ${phase} phase leaves no memo, and the next run on the same tile is complete`, () => {
    for (const [label, tile] of [['ladder', LADDER()], ['dago', dagoTile(SMALL_DAGO)]]) {
      const reference = tileJunctions(structuredClone(tile))
      const steps = stepInto(tile, phase)
      assert.deepEqual(steps.return(), { done: true, value: undefined })
      const again = drainSteps(tileJunctionsSteps(tile))
      assert.ok(again.pauses > 0, `${label}: run yang dibatalkan tidak menulis memo`)
      assertComplete(again.value, reference, label)
      assert.equal(tileJunctions(tile), again.value, `${label}: tileJunctions membaca hasil lengkap itu`)
    }
  })
}

test('a tileJunctionsSteps that tileJunctions overtakes returns the memo object tileJunctions filled, not a new one', () => {
  for (const phase of ['prepare', 'shapes']) {
    const tile = dagoTile(SMALL_DAGO)
    const reference = tileJunctions(structuredClone(tile))
    const steps = stepInto(tile, phase)
    const sync = tileJunctions(tile)
    const rest = drainSteps(steps)
    assert.equal(rest.value, sync, `${phase}: generator mengembalikan objek memo yang sudah ada`)
    assert.equal(tileJunctions(tile), sync, `${phase}: memo tidak ditimpa`)
    assertComplete(sync, reference, phase)
  }
})

test('tileJunctionsSteps refuses a budget that is not a positive number and a clock that is not a function', () => {
  for (const budgetMs of [0, -1, Number.NaN, '1']) {
    assert.throws(() => tileJunctionsSteps(tileOf(), { budgetMs }).next(), { name: 'TypeError', message: /budgetMs/ })
  }
  assert.throws(() => tileJunctionsSteps(tileOf(), { now: 5 }).next(), { name: 'TypeError', message: /now/ })
})

// --- joinedRuns: aturan lebar dan arah --------------------------------------------------

test('joinedRuns merges two ways at a join when their widths round to the same metre (4.5 + 4.6), not 4.5 + 7', () => {
  const a = line(100, 100, 100, 140)
  const b = line(100, 140, 130, 160)
  const merged = runsOf(tileOf(road(4.5, a), road(4.6, b)))
  assert.equal(merged.length, 1, '4.5 m dan 4.6 m: satu kelas, satu run')
  const [run] = merged
  assert.deepEqual(run.pts, [...a, ...b.slice(2)], 'titik sambungan sekali saja')
  assert.equal(run.closed, false)
  assert.deepEqual(run.pieces.map((p) => [p.road, p.k, p.reversed]), [[0, 0, false], [1, a.length / 2 - 1, false]])
  assert.equal(run.pieces[0].s, 0)
  assert.ok(Math.abs(run.pieces[1].s - pathLength(a)) < 1e-9, 'potongan kedua mulai di panjang busur potongan pertama')
  assert.deepEqual(run.segRoads, [...Array(a.length / 2 - 1).fill(0), ...Array(b.length / 2 - 1).fill(1)])
  assert.equal(run.road.width, 4.5)

  const apart = runsOf(tileOf(road(4.5, a), road(7, b)))
  assert.equal(apart.length, 2, '4.5 m dan 7 m: beda kelas, dua run')
  assert.deepEqual(apart.map((r) => r.pieces.map((p) => p.road)), [[0], [1]])
})

test('joinedRuns turns a way round where both ways start (or both end) at the join, and keeps arc offsets', () => {
  const a = line(100, 140, 100, 100)          // mulai di sambungan, ke utara
  const b = line(100, 140, 130, 160)          // juga mulai di sambungan
  // Run mengikuti arah jalan bernomor terkecil (a): b dibalik dan masuk lebih dulu.
  const [run, ...rest] = runsOf(tileOf(road(5, a), road(5, b)))
  assert.equal(rest.length, 0)
  assert.deepEqual(run.pts, [...reversed(b), ...a.slice(2)])
  assert.deepEqual(run.pieces.map((p) => [p.road, p.reversed]), [[1, true], [0, false]])
  assert.ok(Math.abs(run.pieces[1].s - pathLength(b)) < 1e-9)

  const [both] = runsOf(tileOf(road(5, reversed(a)), road(5, reversed(b))))   // keduanya berakhir di sambungan
  assert.deepEqual(both.pts, [...reversed(a), ...b.slice(2)])
  assert.deepEqual(both.pieces.map((p) => [p.road, p.reversed]), [[0, false], [1, true]])
})

test('joinedRuns follows a chain of joins into one run, with each piece\'s start vertex and arc offset', () => {
  const a = line(100, 100, 140, 100)
  const b = line(140, 100, 160, 130)
  const c = line(190, 150, 160, 130)          // berakhir di sambungan b–c
  const [run, ...rest] = runsOf(tileOf(road(6.5, b), road(6.5, c), road(6.5, a)))
  assert.equal(rest.length, 0)
  assert.deepEqual(run.pts, [...a, ...b.slice(2), ...reversed(c).slice(2)])
  assert.deepEqual(run.pieces.map((p) => p.road), [2, 0, 1])
  let k = 0
  let s = 0
  for (const [piece, pts] of [[run.pieces[0], a], [run.pieces[1], b], [run.pieces[2], c]]) {
    assert.equal(piece.k, k)
    assert.ok(Math.abs(piece.s - s) < 1e-9)
    k += pts.length / 2 - 1
    s += pathLength(pts)
  }
})

test('joinedRuns does not merge at a junction (three or more arms), only at a join', () => {
  const runs = runsOf(tileOf(road(5, line(100, 100, 140, 100)), road(5, line(140, 100, 180, 100)), road(5, line(140, 100, 140, 140))))
  assert.equal(runs.length, 3)
})

// --- joinedRuns: jalan tertutup (R22) ------------------------------------------------------

/** Segi delapan berjari-jari r di sekitar (cx, cz), titik tiap ≤ 4 m, mulai dan berakhir di pojok. */
function octagon(cx, cz, r) {
  const corners = Array.from({ length: 9 }, (_, i) => [cx + r * Math.sin((i * Math.PI) / 4), cz + r * Math.cos((i * Math.PI) / 4)])
  const pts = []
  for (let i = 0; i < 8; i++) pts.push(...line(...corners[i], ...corners[i + 1]).slice(i === 0 ? 0 : 2))
  pts[pts.length - 2] = pts[0]
  pts[pts.length - 1] = pts[1]
  return pts
}

test('joinedRuns closes a closed way across its closing point: one run, first point = last point', () => {
  const loop = octagon(300, 300, 20)
  const [run, ...rest] = runsOf(tileOf(road(7, loop)))
  assert.equal(rest.length, 0)
  assert.equal(run.closed, true)
  assert.deepEqual(run.pts, loop)
  assert.deepEqual(run.pieces.map((p) => p.road), [0])
})

test('joinedRuns closes a loop made of two ways joined at both ends', () => {
  const loop = octagon(300, 300, 20)
  const m = Math.floor(loop.length / 4)          // titik tengah lingkaran
  const first = loop.slice(0, 2 * m + 2)
  const second = loop.slice(2 * m)
  const [run, ...rest] = runsOf(tileOf(road(7, first), road(7, reversed(second))))
  assert.equal(rest.length, 0)
  assert.equal(run.closed, true)
  assert.deepEqual([run.pts[0], run.pts[1]], [run.pts.at(-2), run.pts.at(-1)])
  assert.equal(run.pts.length, loop.length)
  assert.deepEqual(run.pieces.map((p) => p.road).sort(), [0, 1])
})

test('joinedRuns never edits the tile\'s roads or their points (R20) and gives new arrays', () => {
  const tile = tileOf(road(4.5, line(100, 100, 100, 140)), road(4.6, line(100, 140, 130, 160)), road(7, octagon(300, 300, 20)), road(3, line(130, 160, 160, 160)))
  const before = JSON.parse(JSON.stringify(tile.roads))
  const roadsArray = tile.roads
  const runs = runsOf(tile)
  assert.equal(tile.roads, roadsArray)
  assert.deepEqual(tile.roads, before)
  for (const run of runs) for (const r of tile.roads) assert.notEqual(run.pts, r.pts)
})

// --- joinedRuns: sambungan beda kelas (Step 3) dan ujung di dalam cincin (rerev-4 M1) -----

test('joinedRuns extends the narrower way of a join of two width classes width/2 under the wider one', () => {
  const J = [100, 100]
  const wide = line(100, 60, ...J)                         // 7 m, berakhir di J menuju selatan
  const narrow = line(...J, round1(100 + 40 * Math.sin(Math.PI / 6)), round1(100 + 40 * Math.cos(Math.PI / 6)))
  const runs = runsOf(tileOf(road(7, wide), road(5, narrow)))
  assert.equal(runs.length, 2)
  const w = runs.find((r) => r.pieces[0].road === 0)
  const n = runs.find((r) => r.pieces[0].road === 1)
  assert.deepEqual(w.pts, wide, 'yang lebar tidak berubah')
  assert.deepEqual(w.extend, [0, 0])
  // Jalan lebar meninggalkan J ke utara (0, −1): ujung yang sempit dimulai 2.5 m di bawahnya.
  assert.deepEqual(n.extend, [2.5, 0])
  assert.deepEqual(n.pts, [100, 97.5, ...narrow])
  assert.equal(n.pieces[0].k, 1, 'titik pertama jalan sendiri sesudah perpanjangan')
  assert.ok(Math.abs(n.pieces[0].s - 2.5) < 1e-9)
  assert.deepEqual(n.segRoads, Array(narrow.length / 2).fill(1))

  const [, back] = runsOf(tileOf(road(7, wide), road(5, reversed(narrow))))   // yang sempit berakhir di J
  assert.deepEqual(back.extend, [0, 2.5])
  assert.deepEqual(back.pts, [...reversed(narrow), 100, 97.5])
})

test('joinedRuns marks a run whose end lies inside a junction ring, e.g. a 4.5 m way joined 3 m from the node', () => {
  // Simpang T di (200, 200): jalan tembus 7 m, cabang 7 m sepanjang 3 m, lalu jalan 4.5 m (beda kelas).
  // Cabang lebih panjang dari perpanjangan 2.25 m, jadi run 4.5 m mulai 0.75 m dari simpul, bukan di simpul.
  // Jalan servis 3 m yang tidak tersambung berujung di rumput 4.7 m dari simpul, di luar cincin.
  const service = road(3, line(198, 180, 198, 195.5))
  const tile = tileOf(THROUGH(), road(7, [200, 200, 200, 203]), road(4.5, line(200, 203, 200, 240)), service)
  const { graph, shapes } = tileJunctions(tile)
  assert.equal(graph.nodes.find((n) => n.id === '2000:2030').kind, 'join', 'fixture: 7 m bertemu 4.5 m di sambungan')
  const ring = shapes.get('2000:2000').ring
  const reach = Math.max(...ring.filter((_, i) => i % 2 === 1))
  assert.equal(reach, 203.5, 'fixture: cincin sampai z = 203.5 di sisi cabang')
  const runs = joinedRuns(tile, graph, shapes)
  const of = (r) => runs.find((run) => run.pieces[0].road === r)
  assert.deepEqual(of(2).pts.slice(0, 2), [200, 200.75], 'run 4.5 m mulai 0.75 m dari simpul, 2.75 m di dalam cincin')
  assert.equal(of(2).startIn, '2000:2000')
  assert.equal(of(2).endIn, null)
  assert.equal(of(1).startIn, '2000:2000')
  assert.equal(of(1).endIn, '2000:2000')
  assert.equal(of(0).startIn, null, 'jalan tembus berujung jauh di luar cincin')
  assert.equal(of(0).endIn, null)
  assert.ok(Math.hypot(198 - 200, 195.5 - 200) < 5, 'fixture: ujung jalan servis dekat simpul')
  assert.equal(of(3).endIn, null, 'ujung jalan servis di luar cincin, walau dekat simpul')
  assert.equal(joinedRuns(tile, graph).find((run) => run.pieces[0].road === 2).startIn, null, 'tanpa bentuk: tidak ditandai')

  // Cabang 12 m: run 4.5 m mulai di (200, 209.75), di luar cincin (z ≤ 205), walau tersambung ke simpang.
  const far = tileOf(THROUGH(), road(7, line(200, 200, 200, 212)), road(4.5, line(200, 212, 200, 240)))
  const farJ = tileJunctions(far)
  const farRun = joinedRuns(far, farJ.graph, farJ.shapes).find((run) => run.pieces[0].road === 2)
  assert.deepEqual(farRun.pts.slice(0, 2), [200, 209.75])
  assert.equal(farRun.startIn, null)
})

// --- Dago ---------------------------------------------------------------------------------

test('Dago 16/52359/34021: road 76 (closed, at node 2859:1000) is one closed run, and every road is in exactly one run', () => {
  const pack = openPack(new Uint8Array(readFileSync(ROOT + 'assets/maps/dago.peta.zip')), 'dago.peta.zip')
  const tile = pack.tiles.get('16/52359/34021')
  const { graph, shapes } = tileJunctions(tile)
  assert.ok(graph.nodes.find((n) => n.id === '2859:1000').arms.some((a) => a.road === 76), 'fixture: jalan 76 di simpul 2859:1000')
  const runs = joinedRuns(tile, graph, shapes)
  const loop = runs.find((r) => r.pieces.some((p) => p.road === 76))
  assert.equal(loop.closed, true)
  assert.deepEqual(loop.pieces.map((p) => p.road), [76])
  assert.deepEqual(loop.pts, tile.roads[76].pts)
  const seen = runs.flatMap((r) => r.pieces.map((p) => p.road)).sort((a, b) => a - b)
  assert.deepEqual(seen, tile.roads.map((_, i) => i))
  assert.ok(runs.length < tile.roads.length, 'ada sambungan yang digabung')
})

// --- peekTileJunctions (Task 5): baca memo tanpa menghitung -----------------------------

test('peekTileJunctions is null before the tile is computed, never computes, and gives the memo object once tileJunctions has filled it', () => {
  const tee = tileOf(THROUGH(), SIDE())
  assert.equal(peekTileJunctions(tee), null)
  assert.equal(peekTileJunctions(tee), null, 'mengintip dua kali tidak mengisi memo')
  const sync = tileJunctions(tee)
  assert.equal(peekTileJunctions(tee), sync, 'objek memo yang sama')
  assert.equal(peekTileJunctions({ ...tee }), null, 'salinan petak adalah petak lain')
})

test('peekTileJunctions sees the memo of a finished tileJunctionsSteps run, and nothing from a run cancelled midway', () => {
  const done = LADDER()
  const { value } = drainSteps(tileJunctionsSteps(done))
  assert.equal(peekTileJunctions(done), value)
  const cancelled = LADDER()
  const steps = stepInto(cancelled, 'shapes')
  assert.equal(peekTileJunctions(cancelled), null, 'di tengah run: belum ada memo')
  steps.return()
  assert.equal(peekTileJunctions(cancelled), null, 'run yang dibatalkan tidak meninggalkan memo')
})

test('peekTileJunctions answers null for anything that is not a computed tile object, without throwing', () => {
  for (const bad of [null, undefined, 5, 'petak', { key: '16/1/1' }]) assert.equal(peekTileJunctions(bad), null)
})
