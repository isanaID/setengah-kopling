// DriveGraph (peta nyata 3, Task 1): graf jalan sesi untuk mobil AI. Fixture dibangun dengan buildTile
// dan makeIndex milik inti peta sendiri (Overpass palsu + sampler palsu), pola tests/real-world.test.js.
// Jalan A (way 1001) timur-barat dari petak A melintas ke petak B; jalan B (way 1002) utara-selatan
// memotong A di fx 0.7 petak A. Kedua way berbagi satu simpul di (fx 0.7, fz 0.5), pola plusWays, karena
// inti hanya mengenal titik temu di titik yang kuncinya sama.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DriveGraph, ROAD_RANK, INDEX_POINTS_PER_STEP } from '../src/drive-graph.js'
import { RealWorld } from '../src/real-world.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat, ROAD_KINDS } from '../vendor/peta-inti/index.js'

const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(BANDUNG.x)
const TY = Math.floor(BANDUNG.y)
const KEY_A = tileKey(16, TX, TY)
const KEY_B = tileKey(16, TX + 1, TY)

/** [lon, lat] di pecahan (fx, fz) dari lebar dan tinggi petak. */
const lonLatIn = (key, fx, fz) => {
  const f = tileFrame(key)
  return f.toLonLat([f.w * fx, f.h * fz])
}
/** [lon, lat] di meter lokal petak. */
const lonLatAt = (key, x, z) => tileFrame(key).toLonLat([x, z])

const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)

const CROSS = lonLatIn(KEY_A, 0.7, 0.5)
const ROAD_A = [lonLatIn(KEY_A, 0.1, 0.5), lonLatIn(KEY_A, 0.5, 0.5), CROSS, lonLatIn(KEY_B, 0.9, 0.5)]
const ROAD_B = [lonLatIn(KEY_A, 0.7, 0.2), CROSS, lonLatIn(KEY_A, 0.7, 0.8)]
const ID_A = 1001
const ID_B = 1002

const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: pts.map(([lon, lat]) => ({ lon, lat })) })
const wayA = () => way(ID_A, { highway: 'residential', name: 'Jalan A' }, ROAD_A)
const wayB = (tags = {}) => way(ID_B, { highway: 'residential', name: 'Jalan B', ...tags }, ROAD_B)
const tileOf = (key, elements) => buildTile(key, { roadsJson: { elements }, sampleAt })

const TWO_WAY_A = tileOf(KEY_A, [wayA(), wayB()])
const ONE_WAY_A = tileOf(KEY_A, [wayA(), wayB({ oneway: 'yes' })])
const TWO_WAY_B = tileOf(KEY_B, [wayA(), wayB()])

const INDEX = makeIndex({
  name: 'Uji graf', route: ROAD_A, a: ROAD_A[0], b: ROAD_A.at(-1), lengthM: 900,
  tiles: [KEY_A, KEY_B], baseHeight: 700,
})

const worldWith = (...tiles) => {
  const w = new RealWorld(INDEX)
  for (const t of tiles) w.addTile(t)
  return w
}

/** Menjalankan generator indeks sampai selesai; jumlah next() yang dipakai. */
const runSteps = (steps) => {
  let n = 1
  while (!steps.next().done) n += 1
  return n
}

/** Graf di atas petak-petak itu, semua petaknya sudah terindeks. */
const indexedGraph = (...tiles) => {
  const world = worldWith(...tiles)
  const graph = new DriveGraph(world)
  for (const t of tiles) runSteps(graph.indexSteps(t.key))
  return { world, graph }
}

const roadIndex = (tile, id) => tile.roads.findIndex((r) => r.id === id)
const pointCount = (tile) => tile.roads.reduce((n, r) => n + r.pts.length / 2, 0)

/** s di jalan r petak key yang titik garis tengahnya punya x sesi itu (jalan menuju timur). */
const sAtX = (graph, key, r, x) => {
  let lo = 0
  let hi = graph.road(key, r).length
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (graph.pointAt(key, r, mid).x < x) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}
/** s di jalan A petak A pada fx itu. */
const sOnA = (world, graph, fx) => {
  const [x] = world.toSession(lonLatIn(KEY_A, fx, 0.5))
  return sAtX(graph, KEY_A, roadIndex(TWO_WAY_A, ID_A), x)
}

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

// --- Peringkat kelas ---------------------------------------------------------------

test('ROAD_RANK ranks every road kind the core keeps, links as their parent', () => {
  for (const kind of ROAD_KINDS) assert.equal(typeof ROAD_RANK[kind], 'number', `peringkat ${kind}`)
  assert.equal(Object.keys(ROAD_RANK).length, ROAD_KINDS.size)
  assert.deepEqual(
    ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'track']
      .map((k) => ROAD_RANK[k]),
    [9, 8, 7, 6, 5, 4, 4, 2, 2, 1],
  )
  for (const parent of ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']) {
    assert.equal(ROAD_RANK[`${parent}_link`], ROAD_RANK[parent], `${parent}_link`)
  }
})

test('road() carries width, info and rank; an unknown kind ranks 3', () => {
  const odd = { ...TWO_WAY_A, roads: TWO_WAY_A.roads.map((r) => ({ ...r, kind: r.id === ID_B ? 'jalan_aneh' : r.kind })) }
  const { graph } = indexedGraph(odd)
  const a = graph.road(KEY_A, roadIndex(odd, ID_A))
  assert.equal(a.width, odd.roads[roadIndex(odd, ID_A)].width)
  assert.equal(a.info.id, ID_A)
  assert.equal(a.info.oneway, false)
  assert.equal(a.rank, 4, 'residential')
  assert.equal(graph.road(KEY_A, roadIndex(odd, ID_B)).rank, 3)
  assert.equal(a.cum[0], 0)
  assert.equal(a.length, a.cum.at(-1))
  assert.equal(a.xz.length, 2 * a.cum.length)
})

// --- Indeks bertahap --------------------------------------------------------------

/** Petak segar dengan jalan A, B, dan delapan residential sejajar tambahan: > 400 titik. */
const bigTile = () => tileOf(KEY_A, [
  wayA(), wayB(),
  ...Array.from({ length: 8 }, (_, i) => way(3000 + i, { highway: 'residential' },
    [lonLatIn(KEY_A, 0.05, 0.1 + i * 0.03), lonLatIn(KEY_A, 0.95, 0.1 + i * 0.03)])),
])

test('indexSteps builds in several steps and isIndexed only after the last', () => {
  const tile = bigTile()
  const points = pointCount(tile)
  assert.ok(points > INDEX_POINTS_PER_STEP, `petak uji punya ${points} titik`)
  const graph = new DriveGraph(worldWith(tile))
  const steps = graph.indexSteps(KEY_A)
  assert.equal(steps.next().done, false, 'langkah pertama belum selesai')
  assert.equal(graph.isIndexed(KEY_A), false, 'belum terindeks sebelum langkah terakhir')
  const rest = runSteps(steps)
  assert.ok(1 + rest >= Math.ceil(points / INDEX_POINTS_PER_STEP), `${1 + rest} langkah untuk ${points} titik`)
  assert.equal(graph.isIndexed(KEY_A), true)
  graph.dropTile(KEY_A)
  assert.equal(graph.isIndexed(KEY_A), false, 'dropTile membuang indeks')
  assert.equal(graph.road(KEY_A, 0), null)
})

test('indexSteps of a tile the world has not loaded indexes nothing', () => {
  const graph = new DriveGraph(worldWith(TWO_WAY_A))
  assert.equal(runSteps(graph.indexSteps(KEY_B)), 1)
  assert.equal(graph.isIndexed(KEY_B), false)
})

test('a tile replaced in the world while indexing is not stored', () => {
  const world = worldWith(TWO_WAY_A)
  const graph = new DriveGraph(world)
  const steps = graph.indexSteps(KEY_A)
  steps.next()
  world.addTile(ONE_WAY_A)
  runSteps(steps)
  assert.equal(graph.isIndexed(KEY_A), false, 'indeks petak lama tidak boleh sampai ke petak baru')
})

// --- Titik di jalan ----------------------------------------------------------------

test('pointAt walks the road in the session frame, h along increasing s', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const r = roadIndex(TWO_WAY_A, ID_A)
  const start = graph.pointAt(KEY_A, r, 0)
  const [x0, z0] = world.toSession(ROAD_A[0])
  near(start.x, x0, 0.1, 'x awal')
  near(start.z, z0, 0.1, 'z awal')
  near(start.h, Math.PI / 2, 0.01, 'jalan A menuju timur')
  const mid = graph.pointAt(KEY_A, r, 100)
  near(Math.hypot(mid.x - start.x, mid.z - start.z), 100, 0.05, 'jalan lurus: jarak = s')
  const end = graph.pointAt(KEY_A, r, graph.road(KEY_A, r).length + 50)
  const last = graph.road(KEY_A, r).xz
  assert.deepEqual([end.x, end.z], [last.at(-2), last.at(-1)], 's lewat ujung dijepit')
  assert.equal(graph.pointAt(KEY_B, 0, 0), null, 'petak belum terindeks')
})

// --- Titik temu berikutnya ---------------------------------------------------------

test('nextNode finds the crossing ahead and none behind', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const r = roadIndex(TWO_WAY_A, ID_A)
  const s07 = sOnA(world, graph, 0.7)
  const node = graph.nextNode({ tileKey: KEY_A, road: r, dir: 1, s: sOnA(world, graph, 0.5) })
  assert.ok(node, 'ada titik temu di depan')
  near(node.s, s07, 0.2, 's titik temu')
  const [cx, cz] = world.toSession(CROSS)
  near(node.x, cx, 0.1, 'x titik temu')
  near(node.z, cz, 0.1, 'z titik temu')
  assert.equal(node.arms, 4, 'dua jalan saling menembus: empat lengan')
  assert.equal(typeof node.nodeId, 'string')
  assert.equal(graph.nextNode({ tileKey: KEY_A, road: r, dir: 1, s: sOnA(world, graph, 0.8) }), null,
    'ujung potong margin bukan titik temu')
  const back = graph.nextNode({ tileKey: KEY_A, road: r, dir: -1, s: sOnA(world, graph, 0.8) })
  assert.equal(back.nodeId, node.nodeId, 'menuju barat dari fx 0.8 bertemu simpang yang sama')
})

test('nextNode looks at least 0.5 m ahead', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const r = roadIndex(TWO_WAY_A, ID_A)
  const { s } = graph.nextNode({ tileKey: KEY_A, road: r, dir: 1, s: sOnA(world, graph, 0.5) })
  assert.equal(graph.nextNode({ tileKey: KEY_A, road: r, dir: 1, s })?.s === s, false, 'di titik temu: bukan titik itu')
  assert.equal(graph.nextNode({ tileKey: KEY_A, road: r, dir: 1, s: s - 0.4 })?.s === s, false, '0,4 m di depan terlalu dekat')
  assert.equal(graph.nextNode({ tileKey: KEY_A, road: r, dir: 1, s: s - 0.6 }).s, s, '0,6 m di depan')
  assert.equal(graph.nextNode({ tileKey: KEY_A, road: r, dir: -1, s: s + 0.6 }).s, s, 'arah balik juga')
})

test('nextNode reaches a dead end inside the tile as a one-armed node', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const r = roadIndex(TWO_WAY_A, ID_A)
  const end = graph.nextNode({ tileKey: KEY_A, road: r, dir: -1, s: sOnA(world, graph, 0.5) })
  assert.ok(end, 'ujung barat jalan A ada di dalam petak A: buntu')
  assert.equal(end.s, 0)
  assert.equal(end.arms, 1)
})

// --- Lanjutan di simpul ------------------------------------------------------------

/** Posisi di jalan A menuju timur, sedikit sebelum simpang, dan simpangnya. */
const approachCross = (tile) => {
  const { world, graph } = indexedGraph(tile)
  const pos = { tileKey: KEY_A, road: roadIndex(tile, ID_A), dir: 1, s: sOnA(world, graph, 0.65) }
  return { world, graph, pos, node: graph.nextNode(pos) }
}

test('options never enter a one-way against its direction', () => {
  const { graph, pos, node } = approachCross(ONE_WAY_A)
  const b = roadIndex(ONE_WAY_A, ID_B)
  assert.equal(ONE_WAY_A.roads[b].oneway, true)
  const opts = graph.options(pos, node.nodeId)
  assert.equal(opts.length, 2, JSON.stringify(opts))
  const onB = opts.filter((o) => o.road === b)
  assert.deepEqual(onB.map((o) => o.dir), [1], 'B hanya searah urutan titiknya (utara ke selatan)')
  const straight = opts.find((o) => o.road === pos.road)
  assert.equal(straight.dir, 1, 'lurus di A')
  near(straight.s, node.s, 1e-9, 'lanjut dari titik temu')
  for (const o of opts) assert.equal(o.tileKey, KEY_A)
})

test('options at a two-way crossing offer the three other arms', () => {
  const { graph, pos, node } = approachCross(TWO_WAY_A)
  const opts = graph.options(pos, node.nodeId)
  assert.equal(opts.length, 3)
  assert.equal(opts.some((o) => o.road === pos.road && o.dir === -1), false, 'tidak balik ke lengan asal')
})

test('turn is positive for a left turn', () => {
  const { graph, pos, node } = approachCross(TWO_WAY_A)
  const b = roadIndex(TWO_WAY_A, ID_B)
  const opts = graph.options(pos, node.nodeId)
  // Menuju timur (h = π/2), kiri = (cos h, −sin h) = (0, −1): utara, yaitu B melawan urutan titiknya.
  near(opts.find((o) => o.road === b && o.dir === -1).turn, Math.PI / 2, 0.02, 'belok kiri ke utara')
  near(opts.find((o) => o.road === b && o.dir === 1).turn, -Math.PI / 2, 0.02, 'belok kanan ke selatan')
  near(opts.find((o) => o.road === pos.road).turn, 0, 0.02, 'lurus')
})

test('options at a dead end offer the way back only', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const r = roadIndex(TWO_WAY_A, ID_A)
  const pos = { tileKey: KEY_A, road: r, dir: -1, s: sOnA(world, graph, 0.5) }
  const end = graph.nextNode(pos)
  const opts = graph.options(pos, end.nodeId)
  assert.equal(opts.length, 1)
  assert.equal(opts[0].road, r, 'jalan yang sama')
  assert.equal(opts[0].dir, 1, 'arah dibalik')
  assert.equal(opts[0].s, 0)
  near(Math.abs(opts[0].turn), Math.PI, 0.01, 'putar balik')
})

test('options on an unindexed tile are empty and nextNode is null', () => {
  const world = worldWith(TWO_WAY_A)
  const graph = new DriveGraph(world)
  const pos = { tileKey: KEY_A, road: roadIndex(TWO_WAY_A, ID_A), dir: 1, s: 10 }
  assert.equal(graph.nextNode(pos), null)
  assert.deepEqual(graph.options(pos, '0:0'), [])
  assert.equal(graph.handover(pos), null)
  const steps = graph.indexSteps(KEY_A)
  steps.next()
  assert.equal(graph.nextNode(pos), null, 'indeks setengah jadi dianggap tidak ada')
  runSteps(steps)
  assert.deepEqual(graph.options(pos, 'bukan-simpul'), [], 'simpul tak dikenal')
})

// --- Lengan simpul dan potongan jalan (Task 4 fix 2, R22 dan R23) --------------------

test('nodeArms lists every arm leaving the node with its heading', () => {
  const { graph, pos, node } = approachCross(TWO_WAY_A)
  const a = roadIndex(TWO_WAY_A, ID_A)
  const b = roadIndex(TWO_WAY_A, ID_B)
  const arms = graph.nodeArms(KEY_A, node.nodeId)
  const key = (x) => `${x.road}:${x.dir}`
  assert.deepEqual(arms.map(key).sort(), [`${a}:-1`, `${a}:1`, `${b}:-1`, `${b}:1`].sort())
  const sOnB = graph.nextNode({ tileKey: KEY_A, road: b, dir: 1, s: 0 }).s
  for (const arm of arms) {
    assert.equal(arm.tileKey, KEY_A)
    assert.equal(arm.s, arm.road === a ? node.s : sOnB, `s lengan ${key(arm)} = s simpul di jalannya`)
  }
  // Menuju timur (A +1) h = π/2; barat −π/2; B +1 menuju selatan (+z) h = 0; B −1 utara h = π.
  near(arms.find((x) => x.road === a && x.dir === 1).h, Math.PI / 2, 0.02, 'A ke timur')
  near(Math.abs(arms.find((x) => x.road === a && x.dir === -1).h), Math.PI / 2, 0.02, 'A ke barat')
  near(arms.find((x) => x.road === a && x.dir === -1).h, -Math.PI / 2, 0.02, 'A ke barat bertanda −')
  near(arms.find((x) => x.road === b && x.dir === 1).h, 0, 0.02, 'B ke selatan')
  near(Math.abs(arms.find((x) => x.road === b && x.dir === -1).h), Math.PI, 0.02, 'B ke utara')
  const options = graph.options(pos, node.nodeId)
  for (const o of options) {
    assert.ok(arms.some((x) => x.road === o.road && x.dir === o.dir && x.s === o.s), 'tiap opsi adalah lengan simpul')
  }
})

test('nodeArms of a one-way crossing still lists both arms of the one-way; a dead end has one arm', () => {
  const { graph, node } = approachCross(ONE_WAY_A)
  assert.equal(graph.nodeArms(KEY_A, node.nodeId).length, 4, 'lengan geometris, tanpa saring oneway')
  const { world, graph: g2 } = indexedGraph(TWO_WAY_A)
  const end = g2.nextNode({ tileKey: KEY_A, road: roadIndex(TWO_WAY_A, ID_A), dir: -1, s: sOnA(world, g2, 0.5) })
  assert.deepEqual(g2.nodeArms(KEY_A, end.nodeId).map((x) => x.dir), [1], 'ujung buntu: satu lengan ke timur')
})

test('nodeArms is empty for an unknown node or an unindexed tile', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  assert.deepEqual(graph.nodeArms(KEY_A, 'bukan-simpul'), [])
  assert.deepEqual(new DriveGraph(worldWith(TWO_WAY_A)).nodeArms(KEY_A, '0:0'), [])
})

test('pieceEnds gives the node behind (or at) pos and the next node strictly ahead', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const r = roadIndex(TWO_WAY_A, ID_A)
  const at = (fx, dir) => ({ tileKey: KEY_A, road: r, dir, s: sOnA(world, graph, fx) })
  const cross = graph.nextNode(at(0.5, 1))
  const west = graph.nextNode(at(0.5, -1))
  const mid = graph.pieceEnds(at(0.5, 1))
  assert.deepEqual([mid.behind?.nodeId, mid.ahead?.nodeId], [west.nodeId, cross.nodeId], 'menuju timur')
  assert.deepEqual([mid.behind.s, mid.ahead.s], [west.s, cross.s])
  const back = graph.pieceEnds(at(0.5, -1))
  assert.deepEqual([back.behind?.nodeId, back.ahead?.nodeId], [cross.nodeId, west.nodeId], 'menuju barat')
  const onCross = graph.pieceEnds({ tileKey: KEY_A, road: r, dir: 1, s: cross.s })
  assert.equal(onCross.behind.nodeId, cross.nodeId, 'tepat di simpul: simpul itu di belakang')
  assert.equal(onCross.ahead, null, 'ke timur hanya ujung potong margin')
  const onCrossWest = graph.pieceEnds({ tileKey: KEY_A, road: r, dir: -1, s: cross.s })
  assert.deepEqual([onCrossWest.behind.nodeId, onCrossWest.ahead.nodeId], [cross.nodeId, west.nodeId])
  assert.deepEqual(graph.pieceEnds({ tileKey: 'z/0/0', road: 0, dir: 1, s: 0 }), { behind: null, ahead: null }, 'tak terindeks')
})

// --- Pindah petak ------------------------------------------------------------------

/** Posisi di jalan A petak A yang titik garis tengahnya `inside` meter di dalam petak B. */
const posInB = (world, graph, inside) => {
  const [edgeX] = world.toSession(lonLatIn(KEY_A, 1, 0.5))
  const r = roadIndex(TWO_WAY_A, ID_A)
  return { tileKey: KEY_A, road: r, dir: 1, s: sAtX(graph, KEY_A, r, edgeX + inside) }
}

test('handover continues on the same way in the neighbour tile', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A, TWO_WAY_B)
  const pos = posInB(world, graph, 1)
  const c = graph.pointAt(pos.tileKey, pos.road, pos.s)
  assert.equal(world.tileKeyAt(c.x, c.z), KEY_B, 'titik garis tengah sudah di petak B')
  const next = graph.handover(pos)
  assert.ok(next, 'ada lanjutan di petak B')
  assert.equal(next.tileKey, KEY_B)
  assert.equal(graph.road(KEY_B, next.road).info.id, ID_A)
  assert.equal(next.dir, 1)
  const p = graph.pointAt(KEY_B, next.road, next.s)
  assert.ok(Math.hypot(p.x - c.x, p.z - c.z) <= 1, 'titik lanjutan ≤ 1 m dari titik garis tengah')
  near(Math.hypot(p.x - c.x, p.z - c.z), 0, 0.1, 'garis tengah yang sama')
})

test('handover keeps pos while its centre point is still in its own tile', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A, TWO_WAY_B)
  const pos = posInB(world, graph, -1)
  assert.equal(graph.handover(pos), pos)
})

test('handover returns null when the neighbour is not indexed or has no matching way', () => {
  const notIndexed = indexedGraph(TWO_WAY_A)
  notIndexed.world.addTile(TWO_WAY_B)
  assert.equal(notIndexed.graph.handover(posInB(notIndexed.world, notIndexed.graph, 1)), null, 'B dimuat tapi belum terindeks')

  const empty = indexedGraph(TWO_WAY_A, tileOf(KEY_B, []))
  assert.equal(empty.graph.handover(posInB(empty.world, empty.graph, 1)), null, 'B tanpa way 1001')

  // Way 1001 di B yang lewat titik garis tengah tapi utara-selatan: beda arah 90°.
  const across = indexedGraph(TWO_WAY_A, tileOf(KEY_B, [
    way(ID_A, { highway: 'residential' }, [lonLatAt(KEY_B, 1, 100), lonLatAt(KEY_B, 1, tileFrame(KEY_B).h - 100)]),
  ]))
  const acrossPos = posInB(across.world, across.graph, 1)
  const c = across.graph.pointAt(KEY_A, acrossPos.road, acrossPos.s)
  const crossing = across.graph.road(KEY_B, 0)
  assert.ok(Math.abs(crossing.xz[0] - c.x) < 1, 'way silang memang lewat dekat titik garis tengah')
  assert.equal(across.graph.handover(acrossPos), null, 'beda arah ≥ 30°')

  // Way 1001 di B sejajar tapi 3 m ke selatan: terlalu jauh.
  const [, zA] = across.world.toSession(lonLatIn(KEY_A, 1, 0.5))
  const southLL = (x) => across.world.session.toLonLat([across.world.toSession(lonLatAt(KEY_B, x, 0))[0], zA + 3])
  const offset = indexedGraph(TWO_WAY_A, tileOf(KEY_B, [way(ID_A, { highway: 'residential' }, [southLL(-15), southLL(200)])]))
  assert.equal(offset.graph.handover(posInB(offset.world, offset.graph, 1)), null, 'sejajar 3 m: > 1 m')
})
