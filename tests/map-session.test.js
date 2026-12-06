// Sesi peta (Task 9): RealWorld + TileStreamer + jalan minimap untuk satu paket, dan pose awal
// mobil di titik A menghadap rute. Rantai loadTile: petak paket, lalu getTile (store), lalu null.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMapSession, createMapLauncher, routeStart, routeLine, createFailureLog, createStartHold } from '../src/map-session.js'
import { PlayerCar } from '../src/car.js'
import { RealWorld } from '../src/real-world.js'
import { getWorld, setWorld, ROUNDABOUT_WORLD } from '../src/active-world.js'
import { buildTile, makeIndex, lonLatToTile, tileKey, tileToLonLat, tileFrame } from '../vendor/peta-inti/index.js'

const CENTRE = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(CENTRE.x)
const TY = Math.floor(CENTRE.y)
const KEY_C = tileKey(16, TX, TY)
const KEY_EAST = tileKey(16, TX + 1, TY)
const FRAME = tileFrame(KEY_C)
const lonLatIn = (fx, fz) => FRAME.toLonLat([FRAME.w * fx, FRAME.h * fz])

// Rute: A di tengah petak, titik kedua cuma 0.3 m dari A (harus dilewati), lalu ke timur laut.
const A = lonLatIn(0.5, 0.5)
const NEAR_A = FRAME.toLonLat([FRAME.w * 0.5 + 0.3, FRAME.h * 0.5])
const NEXT = lonLatIn(0.7, 0.3)
const B = lonLatIn(0.9, 0.1)
const ROUTE = [A, NEAR_A, NEXT, B]
const INDEX = makeIndex({ name: 'Uji sesi', route: ROUTE, a: A, b: B, lengthM: 400, tiles: [KEY_C], baseHeight: 700 })

const way = (id, pts) => ({ type: 'way', id, tags: { highway: 'residential' }, geometry: pts.map(([lon, lat]) => ({ lon, lat })) })
const ROADS = { elements: [way(1, [lonLatIn(-0.2, 0.5), lonLatIn(2.2, 0.5)])] }
const tileFor = (key) => buildTile(key, { roadsJson: ROADS, sampleAt: () => 720 })

const flush = () => new Promise((resolve) => setImmediate(resolve))
async function settle(streamer) {
  for (let k = 0; k < 50; k++) await flush()
  assert.equal(streamer.inFlight, 0, 'semua pemuatan selesai')
}

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

test('routeStart puts the car at route.a facing the first route point at least 1 m away', () => {
  const world = new RealWorld(INDEX)
  const start = routeStart(world, INDEX.route)
  const [ax, az] = world.toSession(A)
  const [nx, nz] = world.toSession(NEXT)
  near(start.x, ax, 1e-9, 'x')
  near(start.z, az, 1e-9, 'z')
  near(start.h, Math.atan2(nx - ax, nz - az), 1e-9, 'arah ke titik rute berikutnya, bukan titik 0.3 m')
  assert.ok(Math.sin(start.h) > 0 && Math.cos(start.h) < 0, 'menghadap timur laut: maju (sin h, cos h)')
})

test('routeStart refuses a pack without route.a or route points', () => {
  const world = new RealWorld(INDEX)
  assert.throws(() => routeStart(world, undefined), /rute/)
  assert.throws(() => routeStart(world, { ...INDEX.route, a: null }), /rute/)
  assert.throws(() => routeStart(world, { ...INDEX.route, lonlat: [A] }), /rute/)
})

test('routeLine gives the route as flat session metres', () => {
  const world = new RealWorld(INDEX)
  const line = routeLine(world, INDEX.route)
  assert.equal(line.length, ROUTE.length * 2)
  ROUTE.forEach((p, i) => {
    const [x, z] = world.toSession(p)
    near(line[2 * i], x, 1e-9, `x ${i}`)
    near(line[2 * i + 1], z, 1e-9, `z ${i}`)
  })
})

test('createMapSession loads from the pack first, then the store, then gives up (missing)', async () => {
  const asked = []
  const getTile = async (key) => {
    asked.push(key)
    return key === KEY_EAST ? tileFor(KEY_EAST) : null
  }
  const session = createMapSession({ index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile })
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  assert.equal(session.streamer.status(KEY_C), 'ready')
  assert.equal(asked.includes(KEY_C), false, 'petak paket tidak ditanyakan ke store')
  assert.equal(session.streamer.status(KEY_EAST), 'ready', 'petak di luar paket diambil dari store')
  const others = asked.filter((k) => k !== KEY_EAST)
  assert.ok(others.length > 0)
  for (const key of others) assert.equal(session.streamer.status(key), 'missing')
  assert.equal(session.world.hasTile(KEY_EAST), true)
  assert.equal(session.name, 'Uji sesi')
})

test('a store that throws leaves the tile missing instead of stopping the streamer', async () => {
  const getTile = async () => { throw new Error('IndexedDB rusak') }
  const errors = []
  const session = createMapSession({
    index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile,
    onCacheError: (key, err) => errors.push([key, err.message]),
  })
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  assert.equal(session.streamer.status(KEY_C), 'ready')
  assert.equal(session.streamer.status(KEY_EAST), 'missing')
  assert.equal(errors.length, 1, 'galat cache dicatat sekali per sesi')
  assert.equal(errors[0][1], 'IndexedDB rusak', 'galat aslinya yang dicatat')
})

test('a cache read that rejects counts as a miss: the tile outside the pack still comes live', async () => {
  const logged = []
  const live = []
  const session = createMapSession({
    index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]),
    getTile: async () => { throw new Error('IndexedDB tertutup') },
    liveTile: async (key) => { live.push(key); return tileFor(key) },
    onCacheError: (key, err) => logged.push(err),
  })
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  assert.ok(live.includes(KEY_EAST), 'petak di luar paket diminta live')
  assert.equal(session.streamer.status(KEY_EAST), 'ready')
  assert.equal(logged.length, 1, 'dicatat sekali, bukan sekali per petak')
  assert.equal(logged[0].message, 'IndexedDB tertutup')
  session.dispose()
})

test('minimap roads follow the streamer: added on ready, removed on drop', async () => {
  const session = createMapSession({ index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile: async () => null })
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  const roads = session.roads.get(KEY_C)
  assert.ok(roads?.length > 0, 'jalan petak pusat ada di minimap')
  const [x0, z0] = session.world.toSession(tileToLonLat(TX, TY, 16))
  assert.ok(roads.every((r) => r.minX >= x0 - 1e-6), 'dipotong ke petaknya sendiri')
  assert.ok(Number.isFinite(z0))

  session.streamer.update(session.start.x + 5000, session.start.z)
  assert.equal(session.roads.has(KEY_C), false)
  session.dispose()
  assert.equal(session.streamer.disposed, true)
})

// --- Peluncur peta: pilihan terakhir menang (fix round 1, F1/M2) ----------------------

/** loadPack yang menunggu sampai tes memanggil resolve/reject. */
function deferredLoadPack() {
  const calls = []
  const loadPack = (id) => new Promise((resolve, reject) => calls.push({ id, resolve, reject }))
  return { loadPack, calls }
}

/** Peluncur dengan dunia aktif yang asli dan view palsu yang mencatat setWorld. */
function launcherWith(loadPack, tiles = new Map([[KEY_C, tileFor(KEY_C)]])) {
  const viewCalls = []
  const driven = []
  const launcher = createMapLauncher({
    loadPack, getTile: async () => null, setWorld, roundabout: ROUNDABOUT_WORLD,
    view: { setWorld: (kind) => viewCalls.push(kind) },
    onDrive: (session) => driven.push(session),
  })
  return { launcher, viewCalls, driven, pack: { index: INDEX, tiles } }
}

test('launcher: a scenario started while the pack loads wins, the world stays the roundabout', async () => {
  const { loadPack, calls } = deferredLoadPack()
  const { launcher, viewCalls, driven, pack } = launcherWith(loadPack)
  const starting = launcher.start('dago')
  launcher.end()   // startScenario → endMap() selagi loadPack belum selesai
  calls[0].resolve(pack)
  assert.equal(await starting, null, 'mulai peta yang kalah tidak mengembalikan sesi')
  for (let k = 0; k < 20; k++) await flush()
  assert.equal(getWorld(), ROUNDABOUT_WORLD)
  assert.equal(launcher.session, null)
  assert.equal(driven.length, 0, 'mobil tidak dipindah ke peta')
  assert.ok(!viewCalls.includes('real'), `view tidak pernah ke peta: ${viewCalls}`)
})

test('launcher: a scenario started while the first tile loads also wins', async () => {
  let release
  const held = new Promise((resolve) => { release = resolve })
  const driven = []
  // Petak di bawah A datang lewat getTile yang ditahan, jadi start() menunggu di whenSettled.
  const launcher = createMapLauncher({
    loadPack: async () => ({ index: INDEX, tiles: new Map() }),
    getTile: async (key) => { await held; return key === KEY_C ? tileFor(KEY_C) : null },
    setWorld, roundabout: ROUNDABOUT_WORLD, view: { setWorld: () => {} }, onDrive: (s) => driven.push(s),
  })
  const starting = launcher.start('dago')
  for (let k = 0; k < 5; k++) await flush()
  launcher.end()
  release()
  assert.equal(await starting, null)
  assert.equal(getWorld(), ROUNDABOUT_WORLD)
  assert.equal(driven.length, 0)
  assert.equal(launcher.session, null)
})

test('launcher: a start that is not overtaken drives the map', async () => {
  const { loadPack, calls } = deferredLoadPack()
  const { launcher, viewCalls, driven, pack } = launcherWith(loadPack)
  const starting = launcher.start('dago')
  assert.equal(calls[0].id, 'dago')
  calls[0].resolve(pack)
  const session = await starting
  assert.ok(session, 'sesi dikembalikan')
  assert.equal(launcher.session, session)
  assert.equal(getWorld(), session.world)
  assert.deepEqual(driven, [session])
  assert.equal(viewCalls.at(-1), 'real')
  launcher.end()
  assert.equal(getWorld(), ROUNDABOUT_WORLD)
  assert.equal(launcher.session, null)
  assert.equal(session.streamer.disposed, true, 'sesi lama dibuang')
  assert.equal(viewCalls.at(-1), 'roundabout')
})

test('launcher: the view gets the streamer and the route in lon/lat, so tiles can paint the route', async () => {
  const opts = []
  const launcher = createMapLauncher({
    loadPack: async () => ({ index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]) }),
    getTile: async () => null, setWorld, roundabout: ROUNDABOUT_WORLD,
    view: { setWorld: (kind, o) => opts.push({ kind, ...o }) }, onDrive: () => {},
  })
  const session = await launcher.start('dago')
  const real = opts.find((o) => o.kind === 'real')
  assert.equal(real.streamer, session.streamer)
  assert.deepEqual(real.route, INDEX.route.lonlat)
  assert.equal(session.routeLonLat, INDEX.route.lonlat)
  launcher.end()
})

test('launcher: a second map start replaces the first one still loading', async () => {
  const { loadPack, calls } = deferredLoadPack()
  const { launcher, driven, pack } = launcherWith(loadPack)
  const first = launcher.start('lama')
  const second = launcher.start('baru')
  calls[1].resolve(pack)
  calls[0].resolve(pack)
  assert.equal(await first, null)
  const session = await second
  assert.deepEqual(driven, [session])
  launcher.end()
})

test('launcher: a missing start tile fails in Indonesian and leaves the roundabout', async () => {
  const { launcher, driven } = launcherWith(async () => ({ index: INDEX, tiles: new Map() }))
  await assert.rejects(launcher.start('kosong'), /Titik awal rute tidak ada/)
  assert.equal(getWorld(), ROUNDABOUT_WORLD)
  assert.equal(driven.length, 0)
})

test('launcher: a pack that fails to load after being overtaken stays quiet', async () => {
  const { loadPack, calls } = deferredLoadPack()
  const { launcher } = launcherWith(loadPack)
  const starting = launcher.start('rusak')
  launcher.end()
  calls[0].reject(new Error('IndexedDB rusak'))
  assert.equal(await starting, null, 'galat mulai yang sudah kalah tidak dilempar')
  const again = launcher.start('rusak')
  calls[1].reject(new Error('IndexedDB rusak'))
  await assert.rejects(again, /IndexedDB rusak/, 'galat mulai yang masih berlaku dilempar')
})

// --- Task 11: petak live di luar paket, disimpan ke cache --------------------------------

/** Penyimpan petak palsu (pengganti mapStore.getTile/putTile, yang hanya jalan di browser). */
function fakeStore() {
  const saved = new Map()
  return {
    saved,
    getTile: async (key) => saved.get(key) ?? null,
    putTile: async (tile) => { saved.set(tile.key, tile) },
  }
}

test('live tile is cached and the second load comes from cache', async () => {
  const store = fakeStore()
  const asked = []
  const liveTile = async (key) => { asked.push(key); return key === KEY_EAST ? tileFor(key) : null }
  const deps = { index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile: store.getTile, putTile: store.putTile, liveTile }

  const first = createMapSession(deps)
  first.streamer.update(first.start.x, first.start.z)
  await settle(first.streamer)
  assert.equal(first.streamer.status(KEY_EAST), 'ready', 'petak di luar paket datang live')
  assert.equal(asked.includes(KEY_C), false, 'petak paket tidak diminta live')
  assert.equal(asked.filter((k) => k === KEY_EAST).length, 1)
  assert.equal(store.saved.get(KEY_EAST)?.key, KEY_EAST, 'petak live disimpan lewat putTile')
  assert.equal(store.saved.size, 1, 'hanya petak live yang berhasil disimpan')
  first.dispose()

  const second = createMapSession(deps)
  second.streamer.update(second.start.x, second.start.z)
  await settle(second.streamer)
  assert.equal(second.streamer.status(KEY_EAST), 'ready')
  assert.equal(asked.filter((k) => k === KEY_EAST).length, 1, 'pemuatan kedua dari cache, bukan live')
  second.dispose()
})

test('a cache that cannot save a live tile still drives on it', async () => {
  const errors = []
  const session = createMapSession({
    index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile: async () => null,
    putTile: async () => { throw new Error('kuota penuh') }, liveTile: async (key) => (key === KEY_EAST ? tileFor(key) : null),
    onSaveError: (key, err) => errors.push([key, err.message]),
  })
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  assert.equal(session.streamer.status(KEY_EAST), 'ready')
  assert.deepEqual(errors, [[KEY_EAST, 'kuota penuh']])
  session.dispose()
})

test('without a live loader a tile outside pack and cache stays missing', async () => {
  const session = createMapSession({ index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile: async () => null })
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  assert.equal(session.streamer.status(KEY_EAST), 'missing')
  session.dispose()
})

test('launcher passes the live loader and putTile to its sessions', async () => {
  const store = fakeStore()
  const launcher = createMapLauncher({
    loadPack: async () => ({ index: INDEX, tiles: new Map() }),
    getTile: store.getTile, putTile: store.putTile, liveTile: async (key) => tileFor(key),
    setWorld, roundabout: ROUNDABOUT_WORLD, view: { setWorld: () => {} }, onDrive: () => {},
  })
  const session = await launcher.start('live')
  assert.ok(session, 'titik awal datang live, sesi berjalan')
  assert.equal(session.streamer.status(KEY_C), 'ready')
  assert.equal(store.saved.has(KEY_C), true)
  launcher.end()
})

test('the session error log writes only the first failure of each tile', () => {
  const lines = []
  const log = createFailureLog((...args) => lines.push(args))
  const err = new Error('offline')
  log('16/1/1', err, false)
  log('16/1/1', err, true)
  log('16/1/2', err, false)
  log('16/1/2', err, true)
  assert.deepEqual(lines.map(([msg]) => msg), ['Petak 16/1/1 tidak bisa dimuat', 'Petak 16/1/2 tidak bisa dimuat'])
  assert.equal(lines[0][1], err)
})

// Reset jauh dari A (M1): petak A sudah dibuang, jadi mobil ditahan diam di A sampai petaknya siap,
// dan car.y tidak pernah dihitung dari petak kosong (tinggi 0).
const KEY_FAR = tileKey(16, TX + 4, TY)

test('a reset far from A holds the car still at A until the start tile is ready, never at height 0', async () => {
  const tiles = new Map([[KEY_C, tileFor(KEY_C)], [KEY_FAR, tileFor(KEY_FAR)]])
  const session = createMapSession({ index: INDEX, tiles, getTile: async () => null })
  const farFrame = tileFrame(KEY_FAR)
  const [fx, fz] = session.world.toSession(farFrame.toLonLat([farFrame.w / 2, farFrame.h / 2]))
  session.streamer.update(fx, fz)
  await settle(session.streamer)
  assert.equal(session.streamer.status(KEY_FAR), 'ready', 'premis: mobil jauh di petak lain')
  assert.notEqual(session.streamer.status(KEY_C), 'ready', 'premis: petak A tidak termuat')
  setWorld(session.world)
  try {
    const car = new PlayerCar()
    car.reset(fx, fz, 1)
    const yFar = car.y
    assert.ok(yFar > 1, `premis: mobil di atas tanah sebelum reset (${yFar})`)
    car.v = 12
    const hold = createStartHold()
    hold.reset(car, session, (p) => car.reset(p.x, p.z, p.h))
    assert.equal(car.x, session.start.x)
    assert.equal(car.z, session.start.z)
    assert.equal(car.h, session.start.h)
    assert.equal(car.v, 0)
    assert.equal(car.y, yFar, 'car.y tidak dihitung ulang dari petak yang belum ada')
    const ys = []
    let frames = 0
    while (hold.holds(car, session)) {
      ys.push(car.y)
      assert.equal(car.v, 0, 'mobil tetap diam selama ditahan')
      assert.equal(car.x, session.start.x)
      frames++
      assert.ok(frames < 100, 'petak A akhirnya siap')
      await flush()
    }
    assert.ok(frames > 0, 'mobil benar-benar ditahan minimal satu frame')
    assert.equal(session.streamer.status(KEY_C), 'ready')
    assert.ok(ys.every((y) => y !== 0), 'car.y tidak pernah 0 selama ditahan')
    const fresh = new PlayerCar()
    fresh.reset(session.start.x, session.start.z, session.start.h)
    const yA = fresh.y
    assert.ok(yA > 1, `premis: tanah di A tidak 0 (${yA})`)
    near(car.y, yA, 1e-9, 'sesudah siap, tinggi mobil dari petak A')
    assert.equal(hold.holds(car, session), false, 'tidak menahan lagi')
  } finally {
    setWorld(ROUNDABOUT_WORLD)
    session.dispose()
  }
})

test('a reset near A, with the start tile still loaded, does not hold the car', async () => {
  const session = createMapSession({ index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile: async () => null })
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  setWorld(session.world)
  try {
    const car = new PlayerCar()
    const hold = createStartHold()
    hold.reset(car, session, (p) => car.reset(p.x, p.z, p.h))
    assert.equal(hold.holds(car, session), false)
    assert.ok(car.y > 1, 'tinggi mobil langsung dari petak A')
  } finally {
    setWorld(ROUNDABOUT_WORLD)
    session.dispose()
  }
})
