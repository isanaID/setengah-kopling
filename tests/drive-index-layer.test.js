// createDriveIndexLayer (peta nyata 3, Task 2): antrean indeks DriveGraph sendiri, tanpa layer render.
// Fixture petak dibangun seperti tests/drive-graph.test.js (buildTile + Overpass palsu + sampler palsu).
// Streamer palsu meniru urutan TileStreamer asli: petak masuk world sebelum onReady dipancarkan, dan
// keluar dari world sebelum onDrop dipancarkan (src/tile-streamer.js:202-203, 285-290).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDriveIndexLayer, DRIVE_INDEX_BUDGET_MS } from '../src/drive-index-layer.js'
import { DriveGraph } from '../src/drive-graph.js'
import { RealWorld } from '../src/real-world.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'

const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(BANDUNG.x)
const TY = Math.floor(BANDUNG.y)
const KEY_A = tileKey(16, TX, TY)
const KEY_B = tileKey(16, TX + 1, TY)

const lonLatIn = (key, fx, fz) => {
  const f = tileFrame(key)
  return f.toLonLat([f.w * fx, f.h * fz])
}

const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)

const CROSS = lonLatIn(KEY_A, 0.7, 0.5)
const ROAD_A = [lonLatIn(KEY_A, 0.1, 0.5), lonLatIn(KEY_A, 0.5, 0.5), CROSS, lonLatIn(KEY_B, 0.9, 0.5)]
const ROAD_B = [lonLatIn(KEY_A, 0.7, 0.2), CROSS, lonLatIn(KEY_A, 0.7, 0.8)]

const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: pts.map(([lon, lat]) => ({ lon, lat })) })
// Jalan A dan B ditambah delapan residential sejajar di petak itu, supaya satu petak butuh ~10 potong
// (INDEX_POINTS_PER_STEP titik per potong) dan pengindeksannya benar-benar melintasi beberapa step.
const elements = (key) => [
  way(1001, { highway: 'residential', name: 'Jalan A' }, ROAD_A),
  way(1002, { highway: 'residential', name: 'Jalan B' }, ROAD_B),
  ...Array.from({ length: 8 }, (_, i) => way(3000 + i, { highway: 'residential' },
    [lonLatIn(key, 0.05, 0.1 + i * 0.03), lonLatIn(key, 0.95, 0.1 + i * 0.03)])),
]
const tileOf = (key) => buildTile(key, { roadsJson: { elements: elements(key) }, sampleAt })
const MIN_CHUNKS = 5

const INDEX = makeIndex({
  name: 'Uji antrean indeks', route: ROAD_A, a: ROAD_A[0], b: ROAD_A.at(-1), lengthM: 900,
  tiles: [KEY_A, KEY_B], baseHeight: 700,
})

/** Streamer palsu: dua set pendengar, world asli, urutan pancar seperti TileStreamer. */
function fakeStreamer() {
  const world = new RealWorld(INDEX)
  const ready = new Set()
  const drop = new Set()
  const add = (set, cb) => { set.add(cb); return () => set.delete(cb) }
  return {
    world,
    ready,
    drop,
    onReady: (cb) => add(ready, cb),
    onDrop: (cb) => add(drop, cb),
    emitReady(tile) {
      world.addTile(tile)
      for (const cb of [...ready]) cb(tile)
    },
    emitDrop(key) {
      world.removeTile(key)
      for (const cb of [...drop]) cb(key)
    },
  }
}

/**
 * Graf yang membungkus DriveGraph asli: tiap next() job memajukan jam palsu `chunkMs` dan dicatat,
 * tiap return() dicatat per kunci. Layer hanya memakai indexSteps dan dropTile.
 */
function spiedGraph(world, clock, chunkMs) {
  const real = new DriveGraph(world)
  const log = { nexts: 0, returned: [], dropped: [] }
  return {
    real,
    log,
    indexSteps(key) {
      const steps = real.indexSteps(key)
      return {
        next() {
          log.nexts += 1
          clock.t += chunkMs
          return steps.next()
        },
        return() {
          log.returned.push(key)
          return steps.return()
        },
      }
    },
    dropTile(key) {
      log.dropped.push(key)
      real.dropTile(key)
    },
  }
}

/** Layer + streamer + graf mata-mata dengan jam yang hanya maju per potong. */
function setup(chunkMs = 0.6) {
  const streamer = fakeStreamer()
  const clock = { t: 0 }
  const graph = spiedGraph(streamer.world, clock, chunkMs)
  const layer = createDriveIndexLayer(graph, { now: () => clock.t })
  layer.attach(streamer)
  return { streamer, clock, graph, layer }
}

/** Menjalankan step() sampai antrean kosong; jumlah step yang dipakai (dibatasi agar tidak macet). */
function drain(layer, max = 1000) {
  let steps = 0
  while (layer.pendingCount > 0 && steps < max) {
    layer.step()
    steps += 1
  }
  assert.equal(layer.pendingCount, 0, `antrean tidak kosong sesudah ${max} step`)
  return steps
}

test('fixture tiles take several chunks to index', () => {
  for (const key of [KEY_A, KEY_B]) {
    const world = new RealWorld(INDEX)
    world.addTile(tileOf(key))
    const steps = new DriveGraph(world).indexSteps(key)
    let chunks = 1
    while (!steps.next().done) chunks += 1
    assert.ok(chunks >= MIN_CHUNKS, `petak ${key} selesai dalam ${chunks} potong`)
  }
})

test('the budget is 1 ms', () => {
  assert.equal(DRIVE_INDEX_BUDGET_MS, 1)
})

test('a ready tile is indexed after enough steps, without any render layer', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  assert.equal(layer.pendingCount, 1)
  assert.equal(graph.real.isIndexed(KEY_A), false, 'belum ada step, belum terindeks')

  const steps = drain(layer)

  assert.ok(steps > 1, `pengindeksan dibagi ke beberapa step, dapat ${steps}`)
  assert.equal(graph.real.isIndexed(KEY_A), true)
  assert.ok(graph.real.road(KEY_A, 0), 'jalan petak bisa dibaca dari graf')
})

test('two ready tiles are both indexed', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  streamer.emitReady(tileOf(KEY_B))
  assert.equal(layer.pendingCount, 2)

  drain(layer)

  assert.equal(graph.real.isIndexed(KEY_A), true)
  assert.equal(graph.real.isIndexed(KEY_B), true)
})

test('a dropped tile cancels its job and is no longer indexed', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  streamer.emitReady(tileOf(KEY_B))
  layer.step()   // A setengah jadi
  assert.equal(layer.pendingCount, 2)

  streamer.emitDrop(KEY_A)

  assert.deepEqual(graph.log.returned, [KEY_A], 'job A yang sedang dibuat ditutup')
  assert.equal(layer.pendingCount, 1, 'hanya job B yang tersisa')
  assert.ok(graph.log.dropped.includes(KEY_A), 'indeks A dibuang dari graf')
  drain(layer)
  assert.equal(graph.real.isIndexed(KEY_A), false)
  assert.equal(graph.real.isIndexed(KEY_B), true)
})

test('a waiting tile that is dropped never starts', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  streamer.emitReady(tileOf(KEY_B))

  streamer.emitDrop(KEY_B)

  assert.equal(layer.pendingCount, 1)
  drain(layer)
  assert.equal(graph.real.isIndexed(KEY_B), false)
  assert.equal(graph.real.isIndexed(KEY_A), true)
})

test('dropping an indexed tile removes its index', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  drain(layer)
  assert.equal(graph.real.isIndexed(KEY_A), true)

  streamer.emitDrop(KEY_A)

  assert.equal(graph.real.isIndexed(KEY_A), false)
  assert.equal(layer.pendingCount, 0)
})

test('a tile that is ready again drops its old index and queues a fresh job', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  drain(layer)

  streamer.emitReady(tileOf(KEY_A))

  assert.equal(graph.real.isIndexed(KEY_A), false, 'indeks lama dibuang begitu petak baru siap')
  assert.equal(layer.pendingCount, 1)
  drain(layer)
  assert.equal(graph.real.isIndexed(KEY_A), true)
})

test('a tile that is ready again mid-build closes the old job first', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  layer.step()

  streamer.emitReady(tileOf(KEY_A))

  assert.deepEqual(graph.log.returned, [KEY_A])
  assert.equal(layer.pendingCount, 1)
  drain(layer)
  assert.equal(graph.real.isIndexed(KEY_A), true)
})

test('one step spends no more than the budget plus one chunk', () => {
  const chunkMs = 0.6
  const { streamer, graph, clock, layer } = setup(chunkMs)
  streamer.emitReady(tileOf(KEY_A))
  const perStep = []
  while (layer.pendingCount > 0 && perStep.length < 1000) {
    const t0 = clock.t
    const n0 = graph.log.nexts
    layer.step()
    perStep.push({ ms: clock.t - t0, nexts: graph.log.nexts - n0 })
  }

  for (const { ms } of perStep) {
    assert.ok(ms <= DRIVE_INDEX_BUDGET_MS + chunkMs + 1e-9, `satu step memakai ${ms} ms`)
  }
  // 0.6 ms per potong: potong kedua melewati budget 1 ms, jadi step berhenti di sana.
  assert.ok(perStep.some(s => s.nexts === 2), 'budget benar-benar membatasi step yang panjang')
  assert.ok(perStep.every(s => s.nexts <= 2), `potong per step: ${perStep.map(s => s.nexts)}`)
  assert.equal(graph.real.isIndexed(KEY_A), true)
})

test('a slow chunk still runs alone in its step', () => {
  const chunkMs = 5
  const { streamer, graph, layer } = setup(chunkMs)
  streamer.emitReady(tileOf(KEY_A))
  const n0 = graph.log.nexts

  layer.step()

  assert.equal(graph.log.nexts - n0, 1)
})

test('detach unsubscribes and clears the queue', () => {
  const { streamer, graph, layer } = setup()
  streamer.emitReady(tileOf(KEY_A))
  streamer.emitReady(tileOf(KEY_B))
  layer.step()   // A setengah jadi, B menunggu

  layer.detach()

  assert.equal(streamer.ready.size, 0, 'pendengar onReady dilepas')
  assert.equal(streamer.drop.size, 0, 'pendengar onDrop dilepas')
  assert.equal(layer.pendingCount, 0)
  assert.ok(graph.log.returned.includes(KEY_A), 'job A yang sedang dibuat ditutup')
  streamer.emitReady(tileOf(KEY_A))
  assert.equal(layer.pendingCount, 0, 'petak siap sesudah detach tidak diantrekan')
})

test('attach indexes tiles that were loaded before it', () => {
  // TileStreamer tidak memutar ulang onReady (src/tile-streamer.js:51-60): petak start sudah ada di
  // world sebelum sesi peta mengikat layer, jadi attach sendiri yang harus mengantrekannya.
  const streamer = fakeStreamer()
  streamer.world.addTile(tileOf(KEY_A))
  const clock = { t: 0 }
  const graph = spiedGraph(streamer.world, clock, 0.6)
  const layer = createDriveIndexLayer(graph, { now: () => clock.t })

  layer.attach(streamer)

  assert.equal(layer.pendingCount, 1, 'petak yang sudah dimuat diantrekan')
  assert.ok(graph.log.dropped.includes(KEY_A), 'indeks lama petak itu dibuang dulu, seperti onReady')
  drain(layer)
  assert.equal(graph.real.isIndexed(KEY_A), true)
  assert.equal(graph.real.isIndexed(KEY_B), false, 'petak yang belum dimuat tidak diindeks')
})

test('attach to a second streamer leaves the first one', () => {
  const { streamer, layer } = setup()
  const other = fakeStreamer()

  layer.attach(other)

  assert.equal(streamer.ready.size, 0)
  assert.equal(streamer.drop.size, 0)
  assert.equal(other.ready.size, 1)
  assert.equal(other.drop.size, 1)
})

test('without an injected clock the layer uses performance.now', () => {
  const streamer = fakeStreamer()
  const graph = new DriveGraph(streamer.world)
  const layer = createDriveIndexLayer(graph)
  layer.attach(streamer)
  streamer.emitReady(tileOf(KEY_A))

  drain(layer)

  assert.equal(graph.isIndexed(KEY_A), true)
})

test('a job that throws is reported with its tile key and leaves the queue', (t) => {
  const errors = []
  t.mock.method(console, 'error', (...args) => errors.push(args))
  const streamer = fakeStreamer()
  const graph = {
    indexSteps: () => ({ next() { throw new Error('rusak') }, return() { return { done: true } } }),
    dropTile() {},
  }
  const layer = createDriveIndexLayer(graph, { now: () => 0 })
  layer.attach(streamer)
  streamer.emitReady(tileOf(KEY_A))

  layer.step()

  assert.equal(layer.pendingCount, 0)
  assert.equal(errors.length, 1)
  assert.ok(errors[0].some(a => typeof a === 'string' && a.includes(KEY_A)), 'pesan menyebut kunci petak')
})
