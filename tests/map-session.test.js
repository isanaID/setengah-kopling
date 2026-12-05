// Sesi peta (Task 9): RealWorld + TileStreamer + jalan minimap untuk satu paket, dan pose awal
// mobil di titik A menghadap rute. Rantai loadTile: petak paket, lalu getTile (store), lalu null.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMapSession, routeStart, routeLine } from '../src/map-session.js'
import { RealWorld } from '../src/real-world.js'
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
  const session = createMapSession({ index: INDEX, tiles: new Map([[KEY_C, tileFor(KEY_C)]]), getTile })
  session.streamer.onError((key) => errors.push(key))
  session.streamer.update(session.start.x, session.start.z)
  await settle(session.streamer)
  assert.equal(session.streamer.status(KEY_C), 'ready')
  assert.equal(session.streamer.status(KEY_EAST), 'missing')
  assert.ok(errors.includes(KEY_EAST))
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
