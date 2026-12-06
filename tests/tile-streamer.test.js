// TileStreamer (Task 9): memuat petak di sekitar mobil, terdekat dulu, paling banyak 2 sekaligus,
// dan membuang petak yang lewat dari radius buang. Dunia asli (RealWorld) dengan petak buatan
// buildTile; loadTile palsu memberi janji yang diselesaikan test satu per satu.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TileStreamer } from '../src/tile-streamer.js'
import { RealWorld } from '../src/real-world.js'
import { buildTile, makeIndex, lonLatToTile, parseKey, tileKey, tileToLonLat } from '../vendor/peta-inti/index.js'

// Petak pusat di Bandung; origin sesi = titik tengah petak itu, jadi (0, 0) ada di tengahnya.
const CENTRE = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(CENTRE.x)
const TY = Math.floor(CENTRE.y)
const KEY_C = tileKey(16, TX, TY)
const ORIGIN = tileToLonLat(TX + 0.5, TY + 0.5, 16)
const INDEX = makeIndex({
  name: 'Uji streamer', route: [ORIGIN], a: ORIGIN, b: ORIGIN, lengthM: 0, tiles: [KEY_C], baseHeight: 700,
})

const flatGround = () => 720
const tileCache = new Map()
/** Petak format v1 tanpa jalan; dibangun sekali per kunci. */
const tileFor = (key) => {
  if (!tileCache.has(key)) tileCache.set(key, buildTile(key, { roadsJson: { elements: [] }, sampleAt: flatGround }))
  return tileCache.get(key)
}

/** Jarak (m) dari titik sesi ke persegi petak di frame sesi, dihitung terpisah dari streamer. */
const distToTile = (world, key, x, z) => {
  const { x: tx, y: ty } = parseKey(key)
  const [x0, z0] = world.toSession(tileToLonLat(tx, ty, 16))
  const [x1, z1] = world.toSession(tileToLonLat(tx + 1, ty + 1, 16))
  const dx = Math.max(Math.min(x0, x1) - x, 0, x - Math.max(x0, x1))
  const dz = Math.max(Math.min(z0, z1) - z, 0, z - Math.max(z0, z1))
  return Math.hypot(dx, dz)
}

/** Semua kunci petak di sekitar petak pusat (±range) yang jaraknya ≤ radius dari (x, z). */
const keysWithin = (world, x, z, radius, range = 6) => {
  const keys = []
  for (let dy = -range; dy <= range; dy++) {
    for (let dx = -range; dx <= range; dx++) {
      const key = tileKey(16, TX + dx, TY + dy)
      if (distToTile(world, key, x, z) <= radius) keys.push(key)
    }
  }
  return keys
}

/** loadTile palsu: tiap panggilan dicatat dan menunggu sampai test menyelesaikannya. */
function deferredLoader(answer = tileFor) {
  const calls = []
  const pending = new Map()
  let inFlight = 0
  let maxInFlight = 0
  const loadTile = (key) => {
    calls.push(key)
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    return new Promise((resolve, reject) => {
      pending.set(key, {
        resolve: () => { inFlight--; pending.delete(key); resolve(answer(key)) },
        reject: (err) => { inFlight--; pending.delete(key); reject(err) },
      })
    })
  }
  return { loadTile, calls, pending, get maxInFlight() { return maxInFlight } }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

/** Selesaikan semua pemuatan yang menunggu sampai tidak ada lagi yang menunggu. */
async function settleAll(loader) {
  for (let guard = 0; guard < 500 && loader.pending.size > 0; guard++) {
    loader.pending.values().next().value.resolve()
    await flush()
  }
  assert.equal(loader.pending.size, 0, 'semua pemuatan selesai')
}

const streamerWith = (loader, over = {}) => {
  const world = new RealWorld(INDEX)
  const streamer = new TileStreamer({ world, loadTile: loader.loadTile, ...over })
  return { world, streamer }
}

// --- Brief Step 1 -----------------------------------------------------------------

test('loads nearest tiles first and never more than 2 at once', async () => {
  const loader = deferredLoader()
  const { world, streamer } = streamerWith(loader)
  const ready = []
  streamer.onReady((tile) => ready.push(tile.key))

  streamer.update(0, 0)
  assert.equal(loader.calls.length, 2, 'dua pemuatan langsung dimulai')
  assert.equal(loader.calls[0], KEY_C, 'petak di bawah mobil lebih dulu')
  assert.equal(streamer.status(KEY_C), 'loading')

  streamer.update(0, 0)
  assert.equal(loader.calls.length, 2, 'update berikutnya tidak menambah pemuatan selagi dua masih berjalan')

  await settleAll(loader)
  assert.equal(loader.maxInFlight, 2)
  const expected = keysWithin(world, 0, 0, 900)
  assert.equal(expected.length, 9, 'dari tengah petak, 900 m mencakup 3×3 petak (petak ke-2 mulai 910 m)')
  assert.deepEqual([...loader.calls].sort(), [...expected].sort(), 'tepat petak dalam 900 m, masing-masing sekali')
  const dists = loader.calls.map((k) => distToTile(world, k, 0, 0))
  for (let i = 1; i < dists.length; i++) {
    assert.ok(dists[i] >= dists[i - 1] - 1e-9, `urutan terdekat dulu: ${dists[i - 1]} lalu ${dists[i]}`)
  }
  assert.deepEqual([...ready].sort(), [...expected].sort(), 'onReady sekali per petak')
  for (const key of expected) {
    assert.equal(streamer.status(key), 'ready')
    assert.equal(world.hasTile(key), true)
  }
})

test('drops tiles beyond 1300 m and calls onDrop', async () => {
  const loader = deferredLoader()
  const { world, streamer } = streamerWith(loader)
  const dropped = []
  streamer.onDrop((key) => dropped.push(key))
  streamer.update(0, 0)
  await settleAll(loader)
  const loaded = world.loadedKeys

  streamer.update(1500, 0)
  const far = loaded.filter((k) => distToTile(world, k, 1500, 0) > 1300)
  const kept = loaded.filter((k) => distToTile(world, k, 1500, 0) <= 1300)
  assert.ok(far.length > 0 && kept.length > 0, `sebagian dibuang (${far.length}), sebagian tetap (${kept.length})`)
  assert.deepEqual([...dropped].sort(), [...far].sort(), 'onDrop untuk tiap petak yang lewat 1300 m')
  for (const key of far) {
    assert.equal(world.hasTile(key), false, `${key} dilepas dari dunia`)
    assert.notEqual(streamer.status(key), 'ready')
  }
  for (const key of kept) assert.equal(streamer.status(key), 'ready', `${key} masih dalam 1300 m`)
})

test('loadTile returning null marks the tile missing (no retry storm within the same update)', async () => {
  const loader = deferredLoader((key) => (key === KEY_C ? tileFor(key) : null))
  const { world, streamer } = streamerWith(loader)
  streamer.update(0, 0)
  await settleAll(loader)
  const expected = keysWithin(world, 0, 0, 900)
  assert.equal(loader.calls.length, expected.length, 'tiap petak diminta sekali')
  assert.equal(streamer.status(KEY_C), 'ready')
  for (const key of expected.filter((k) => k !== KEY_C)) assert.equal(streamer.status(key), 'missing')

  for (let k = 0; k < 20; k++) streamer.update(0, 0)
  await flush()
  assert.equal(loader.calls.length, expected.length, 'petak missing tidak diminta ulang selama mobil masih dekat')
})

// --- Perilaku tambahan ------------------------------------------------------------

test('a missing tile is asked again after the car leaves its drop radius and comes back', async () => {
  const loader = deferredLoader(() => null)
  const { streamer } = streamerWith(loader)
  streamer.update(0, 0)
  await settleAll(loader)
  const firstRound = loader.calls.filter((k) => k === KEY_C).length
  streamer.update(5000, 0)
  await settleAll(loader)
  streamer.update(0, 0)
  await settleAll(loader)
  assert.equal(firstRound, 1)
  assert.equal(loader.calls.filter((k) => k === KEY_C).length, 2, 'diminta lagi sesudah dilupakan')
})

test('a tile that finishes loading after the car moved past the drop radius is not added', async () => {
  const loader = deferredLoader()
  const { world, streamer } = streamerWith(loader)
  const ready = []
  streamer.onReady((tile) => ready.push(tile.key))
  streamer.update(0, 0)
  streamer.update(5000, 0)
  loader.pending.get(KEY_C).resolve()
  await flush()
  assert.equal(world.hasTile(KEY_C), false)
  assert.equal(ready.includes(KEY_C), false)
  assert.notEqual(streamer.status(KEY_C), 'loading')
})

test('a rejected load or a broken tile marks the tile missing and calls onError', async () => {
  const broken = tileKey(16, TX + 1, TY)
  const loader = deferredLoader((key) => (key === broken ? { ...tileFor(key), heights: null } : tileFor(key)))
  const { world, streamer } = streamerWith(loader)
  const errors = []
  streamer.onError((key, err) => errors.push([key, err]))
  streamer.update(0, 0)
  loader.pending.get(KEY_C).reject(new Error('IndexedDB tidak bisa dibuka'))
  await flush()
  await settleAll(loader)
  assert.equal(streamer.status(KEY_C), 'missing')
  assert.equal(streamer.status(broken), 'missing')
  assert.equal(world.hasTile(broken), false)
  assert.deepEqual(errors.map(([k]) => k).sort(), [KEY_C, broken].sort())
  assert.ok(errors.every(([, e]) => e instanceof Error))
})

test('a loadTile that answers with another key is refused as missing', async () => {
  const loader = deferredLoader((key) => (key === KEY_C ? tileFor(tileKey(16, TX + 3, TY)) : null))
  const { world, streamer } = streamerWith(loader)
  const errors = []
  streamer.onError((key) => errors.push(key))
  streamer.update(0, 0)
  await settleAll(loader)
  assert.equal(streamer.status(KEY_C), 'missing')
  assert.equal(world.loadedKeys.length, 0)
  assert.deepEqual(errors, [KEY_C])
})

test('whenSettled resolves with the final status of a tile', async () => {
  const loader = deferredLoader((key) => (key === KEY_C ? tileFor(key) : null))
  const { streamer } = streamerWith(loader)
  streamer.update(0, 0)
  const settled = streamer.whenSettled(KEY_C)
  const other = streamer.whenSettled(loader.calls[1])
  await settleAll(loader)
  assert.equal(await settled, 'ready')
  assert.equal(await other, 'missing')
  assert.equal(await streamer.whenSettled(KEY_C), 'ready', 'petak yang sudah selesai langsung dijawab')
})

test('listeners can unsubscribe, and dispose ignores loads that finish later', async () => {
  const loader = deferredLoader()
  const { world, streamer } = streamerWith(loader)
  const ready = []
  const off = streamer.onReady((tile) => ready.push(tile.key))
  streamer.update(0, 0)
  off()
  loader.pending.get(KEY_C).resolve()
  await flush()
  assert.deepEqual(ready, [], 'listener yang sudah berhenti tidak dipanggil')
  assert.equal(world.hasTile(KEY_C), true)

  const late = []
  streamer.onReady((tile) => late.push(tile.key))
  streamer.dispose()
  await settleAll(loader)
  assert.deepEqual(late, [])
  assert.equal(world.loadedKeys.length, 1, 'tidak ada petak baru sesudah dispose')
  streamer.update(0, 0)
  assert.equal(loader.pending.size, 0, 'update sesudah dispose tidak memuat apa pun')
})

test('constructor and update refuse bad input', () => {
  const world = new RealWorld(INDEX)
  const loadTile = async () => null
  assert.throws(() => new TileStreamer({ world, loadTile: null }), /loadTile/)
  assert.throws(() => new TileStreamer({ world: {}, loadTile }), /world/)
  assert.throws(() => new TileStreamer({ world, loadTile, loadRadiusM: 900, dropRadiusM: 500 }), /dropRadiusM/)
  const streamer = new TileStreamer({ world, loadTile })
  assert.throws(() => streamer.update(Number.NaN, 0), /update/)
})

// --- Task 11: petak live di luar paket ----------------------------------------------

/** Jam palsu untuk jeda coba ulang. */
function fakeClock(start = 1_000_000) {
  let t = start
  return { now: () => t, advance: (ms) => { t += ms } }
}

/** Selesaikan semua pemuatan lokal (paket/cache) yang menunggu, tanpa menyentuh yang live. */
async function settleLocal(local) {
  for (let guard = 0; guard < 500 && local.pending.size > 0; guard++) {
    local.pending.values().next().value.resolve()
    await flush()
  }
}

test('live loader failure marks missing and retries no sooner than 30 s', async () => {
  const local = deferredLoader((key) => (key === KEY_C ? tileFor(key) : null))
  const live = deferredLoader()
  const clock = fakeClock()
  const { world, streamer } = streamerWith(local, { loadLive: live.loadTile, now: clock.now })
  const errors = []
  streamer.onError((key) => errors.push(key))
  streamer.update(0, 0)
  await settleLocal(local)
  const expected = keysWithin(world, 0, 0, 900).filter((k) => k !== KEY_C)
  assert.ok(live.calls.length > 0, 'petak yang tidak ada di paket/cache diminta live')
  assert.equal(live.calls.includes(KEY_C), false, 'petak paket tidak diminta live')
  for (let guard = 0; guard < 50 && live.pending.size > 0; guard++) {
    live.pending.values().next().value.reject(new Error('offline'))
    await flush()
    await settleLocal(local)
  }
  for (const key of expected) assert.equal(streamer.status(key), 'missing', `${key} missing sesudah live gagal`)
  assert.deepEqual([...live.calls].sort(), [...expected].sort(), 'tiap petak diminta live sekali')
  assert.ok(errors.length > 0, 'kegagalan live dilaporkan lewat onError')

  clock.advance(29_999)
  for (let k = 0; k < 5; k++) streamer.update(0, 0)
  await settleLocal(local)
  assert.equal(live.calls.length, expected.length, 'belum 30 s: tidak ada permintaan ulang')
  for (const key of expected) assert.equal(streamer.status(key), 'missing')

  clock.advance(1)
  streamer.update(0, 0)
  await settleLocal(local)
  assert.ok(live.calls.length > expected.length, 'sesudah 30 s petak missing diminta lagi')
  assert.equal(streamer.status(live.calls.at(-1)), 'loading', 'selama dicoba ulang statusnya loading')
})

test('a missing tile from a live loader that answered null also waits 30 s before a retry', async () => {
  const local = deferredLoader(() => null)
  const live = deferredLoader(() => null)
  const clock = fakeClock()
  const { streamer } = streamerWith(local, { loadLive: live.loadTile, now: clock.now })
  streamer.update(0, 0)
  for (let guard = 0; guard < 100 && (local.pending.size > 0 || live.pending.size > 0); guard++) {
    await settleLocal(local)
    if (live.pending.size > 0) live.pending.values().next().value.resolve()
    await flush()
  }
  assert.equal(streamer.status(KEY_C), 'missing')
  const asked = live.calls.length
  for (let k = 0; k < 5; k++) streamer.update(0, 0)
  await settleLocal(local)
  assert.equal(live.calls.length, asked, 'tidak ada badai permintaan')
  clock.advance(30_000)
  streamer.update(0, 0)
  await settleLocal(local)
  assert.ok(live.calls.length > asked)
})

test('live tile is added and ready; live loads never exceed 2 at once', async () => {
  const local = deferredLoader(() => null)
  const live = deferredLoader()
  const { world, streamer } = streamerWith(local, { loadLive: live.loadTile })
  const ready = []
  streamer.onReady((tile) => ready.push(tile.key))
  streamer.update(0, 0)
  await settleLocal(local)
  assert.equal(streamer.status(KEY_C), 'loading', 'menunggu live: loading')
  assert.equal(live.pending.size, 2, 'dua pemuatan live berjalan')
  assert.equal(live.calls[0], KEY_C, 'petak di bawah mobil lebih dulu')
  await settleAll(live)
  assert.equal(live.maxInFlight, 2)
  const expected = keysWithin(world, 0, 0, 900)
  for (const key of expected) assert.equal(streamer.status(key), 'ready')
  assert.deepEqual([...ready].sort(), [...expected].sort())
})

test('pack and cache loads never wait behind slow live loads', async () => {
  const east = tileKey(16, TX + 1, TY)
  const local = deferredLoader((key) => (key === KEY_C || key === east ? null : tileFor(key)))
  const live = deferredLoader()   // tidak pernah diselesaikan: server lambat
  const { world, streamer } = streamerWith(local, { loadLive: live.loadTile })
  streamer.update(0, 0)
  await settleLocal(local)
  assert.deepEqual([...live.calls].sort(), [KEY_C, east].sort(), 'dua petak menunggu live')
  const localKeys = keysWithin(world, 0, 0, 900).filter((k) => k !== KEY_C && k !== east)
  for (const key of localKeys) assert.equal(streamer.status(key), 'ready', `${key} dari paket/cache tidak tertahan`)
  assert.equal(local.maxInFlight, 2, 'pemuatan lokal tetap paling banyak 2 sekaligus')
})

test('a live tile that finishes after the car left the drop radius is not added', async () => {
  const local = deferredLoader(() => null)
  const live = deferredLoader()
  const { world, streamer } = streamerWith(local, { loadLive: live.loadTile })
  streamer.update(0, 0)
  await settleLocal(local)
  streamer.update(5000, 0)
  live.pending.get(KEY_C).resolve()
  await flush()
  assert.equal(world.hasTile(KEY_C), false)
  assert.notEqual(streamer.status(KEY_C), 'loading')
})

test('constructor refuses a loadLive or now that is not a function', () => {
  const world = new RealWorld(INDEX)
  const loadTile = async () => null
  assert.throws(() => new TileStreamer({ world, loadTile, loadLive: 'x' }), /loadLive/)
  assert.throws(() => new TileStreamer({ world, loadTile, now: 5 }), /now/)
})

/** Selesaikan semua pemuatan live yang menunggu kecuali `keep`, sampai tidak ada lagi. */
async function settleLiveExcept(live, keep) {
  for (let guard = 0; guard < 100; guard++) {
    const other = [...live.pending.keys()].find((k) => k !== keep)
    if (!other) return
    live.pending.get(other).resolve()
    await flush()
  }
}

test('hudStatus shows a tile retried after a live failure as missing, a first live load as loading', async () => {
  const local = deferredLoader(() => null)
  const live = deferredLoader()
  const clock = fakeClock()
  const { streamer } = streamerWith(local, { loadLive: live.loadTile, now: clock.now })
  streamer.update(0, 0)
  await settleLocal(local)
  assert.equal(streamer.status(KEY_C), 'loading')
  assert.equal(streamer.hudStatus(KEY_C), 'loading', 'pemuatan live pertama: Memuat jalan…')
  live.pending.get(KEY_C).reject(new Error('offline'))
  await flush()
  await settleLiveExcept(live)
  assert.equal(streamer.hudStatus(KEY_C), 'missing')

  clock.advance(30_000)
  streamer.update(0, 0)
  assert.equal(streamer.status(KEY_C), 'loading', 'dicoba ulang')
  assert.equal(streamer.hudStatus(KEY_C), 'missing', 'selama dicoba ulang HUD tetap ujung peta')
  await settleLocal(local)
  assert.ok(live.pending.has(KEY_C), 'coba ulang sampai ke tahap live')
  assert.equal(streamer.hudStatus(KEY_C), 'missing')
  live.pending.get(KEY_C).resolve()
  await flush()
  assert.equal(streamer.hudStatus(KEY_C), 'ready')
})

test('a live failure is reported once per tile: retries that fail again are flagged as repeats', async () => {
  const local = deferredLoader(() => null)
  const clock = fakeClock()
  const loadLive = async () => { throw new Error('offline') }
  const { streamer } = streamerWith(local, { loadLive, now: clock.now })
  const seen = []
  streamer.onError((key, err, repeat) => { if (key === KEY_C) seen.push(repeat) })
  for (let round = 0; round < 3; round++) {
    streamer.update(0, 0)
    for (let k = 0; k < 20; k++) {
      await settleLocal(local)
      await flush()
    }
    clock.advance(30_000)
  }
  assert.deepEqual(seen, [false, true, true])
})
