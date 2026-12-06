// RealWorld (Task 7): zona jalan dan tinggi tanah dari petak peta yang dimuat. Fixture dibangun
// dengan buildTile dan makeIndex milik inti peta sendiri (sampler palsu + JSON Overpass palsu),
// jadi bentuk petaknya sama dengan petak asli.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RealWorld } from '../src/real-world.js'
import { ROUNDABOUT_WORLD, setWorld, getWorld } from '../src/active-world.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'

// Dua petak z16 bertetangga di Bandung: A, lalu B tepat di timurnya (satu baris, lat0 sama).
const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(BANDUNG.x)
const TY = Math.floor(BANDUNG.y)
const KEY_A = tileKey(16, TX, TY)
const KEY_B = tileKey(16, TX + 1, TY)
const KEY_NORTH = tileKey(16, TX, TY - 1)

/** [lon, lat] di pecahan (fx, fz) dari lebar dan tinggi petak. */
const lonLatIn = (key, fx, fz) => {
  const f = tileFrame(key)
  return f.toLonLat([f.w * fx, f.h * fz])
}

const BASE_HEIGHT = 700
const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
/** Tanah palsu: miring ke timur (~2.7 cm/m) plus gelombang utara-selatan, dalam meter mutlak. */
const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)

const NAME_A = 'Jalan Ir. H. Juanda'
const NAME_B = 'Jalan Dago Pojok'
/** Jalan A: residential timur-barat di tengah tinggi petak, dari A melintas batas ke B. */
const ROAD_A = [lonLatIn(KEY_A, 0.1, 0.5), lonLatIn(KEY_A, 0.5, 0.5), lonLatIn(KEY_B, 0.9, 0.5)]
/** Jalan B: residential utara-selatan memotong jalan A di fx = 0.7 petak A. */
const ROAD_B = [lonLatIn(KEY_A, 0.7, 0.2), lonLatIn(KEY_A, 0.7, 0.8)]

const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: pts.map(([lon, lat]) => ({ lon, lat })) })
const OVERPASS = {
  elements: [
    way(1001, { highway: 'residential', name: NAME_A }, ROAD_A),
    way(1002, { highway: 'residential', name: NAME_B, lanes: '1', oneway: 'yes' }, ROAD_B),
  ],
}

const TILE_A = buildTile(KEY_A, { roadsJson: OVERPASS, sampleAt })
const TILE_B = buildTile(KEY_B, { roadsJson: OVERPASS, sampleAt })
const TILE_NORTH = buildTile(KEY_NORTH, { roadsJson: { elements: [] }, sampleAt })

// Origin sesi = titik tengah rute (makeIndex), sengaja ratusan meter dari pojok petak supaya
// frame sesi dan frame petak berbeda.
const INDEX = makeIndex({
  name: 'Uji Bandung',
  route: ROAD_A,
  a: ROAD_A[0],
  b: ROAD_A.at(-1),
  lengthM: 900,
  tiles: [KEY_A, KEY_B, KEY_NORTH],
  baseHeight: BASE_HEIGHT,
})

const worldWith = (...tiles) => {
  const w = new RealWorld(INDEX)
  for (const t of tiles) w.addTile(t)
  return w
}

/** Titik sesi di garis tengah jalan A, fx petak A, digeser dz meter ke selatan (+z). */
const onRoadA = (w, fx, dz = 0) => {
  const [x, z] = w.toSession(lonLatIn(KEY_A, fx, 0.5))
  return [x, z + dz]
}

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

// --- Kontrak dunia -----------------------------------------------------------------

test('RealWorld fills the world contract and setWorld accepts it', () => {
  const w = new RealWorld(INDEX)
  assert.equal(w.id, 'real')
  assert.equal(w.hasIsland, false)
  setWorld(w)
  try {
    assert.equal(getWorld(), w)
  } finally {
    setWorld(ROUNDABOUT_WORLD)
  }
})

test('roadQuery and heightAt work when detached from the instance', () => {
  const w = worldWith(TILE_A)
  const { roadQuery, heightAt } = w
  const [x, z] = onRoadA(w, 0.5)
  assert.equal(roadQuery(x, z).zone, 'road')
  assert.equal(heightAt(x, z), w.heightAt(x, z))
})

test('constructor refuses an index without a [lon, lat] origin or a finite baseHeight', () => {
  assert.throws(() => new RealWorld({ ...INDEX, origin: undefined }), /origin/)
  assert.throws(() => new RealWorld({ ...INDEX, origin: [107.6] }), /origin/)
  assert.throws(() => new RealWorld({ ...INDEX, origin: [107.6, Number.NaN] }), /origin/)
  assert.throws(() => new RealWorld({ ...INDEX, baseHeight: undefined }), /baseHeight/)
  assert.throws(() => new RealWorld(null), /index/)
})

test('addTile refuses a tile without a valid key, height grid or road list', () => {
  const w = new RealWorld(INDEX)
  assert.throws(() => w.addTile({ ...TILE_A, key: 'bukan-kunci' }))
  assert.throws(() => w.addTile({ ...TILE_A, heights: { cells: 32, data: [1, 2] } }), /heights/)
  assert.throws(() => w.addTile({ ...TILE_A, roads: undefined }), /roads/)
  assert.equal(w.loadedKeys.length, 0)
})

// --- Frame sesi --------------------------------------------------------------------

test('session frame is makeProjection(...index.origin): the origin maps to [0, 0]', () => {
  const w = new RealWorld(INDEX)
  const [x, z] = w.toSession(INDEX.origin)
  near(x, 0, 1e-9, 'x')
  near(z, 0, 1e-9, 'z')
})

test('tileKeyAt finds the tile under a session point', () => {
  const w = new RealWorld(INDEX)
  assert.equal(w.tileKeyAt(...w.toSession(lonLatIn(KEY_A, 0.5, 0.5))), KEY_A)
  assert.equal(w.tileKeyAt(...w.toSession(lonLatIn(KEY_B, 0.02, 0.98))), KEY_B)
  assert.equal(w.tileKeyAt(...w.toSession(lonLatIn(KEY_A, 0.5, -0.5))), KEY_NORTH)
})

test('addTile, hasTile, loadedKeys and removeTile track the loaded tiles', () => {
  const w = worldWith(TILE_A, TILE_B)
  assert.deepEqual([...w.loadedKeys].sort(), [KEY_A, KEY_B].sort())
  assert.equal(w.hasTile(KEY_A), true)
  assert.equal(w.removeTile(KEY_A), true)
  assert.equal(w.hasTile(KEY_A), false)
  assert.equal(w.removeTile(KEY_A), false)
  assert.deepEqual(w.loadedKeys, [KEY_B])
})

// --- Tinggi ------------------------------------------------------------------------

test('heightAt is the grid height minus baseHeight near the session origin', () => {
  const w = worldWith(TILE_A)
  for (const [fx, fz] of [[0.25, 0.25], [0.5, 0.5], [0.8, 0.3], [0.1, 0.9]]) {
    const ll = lonLatIn(KEY_A, fx, fz)
    near(w.heightAt(...w.toSession(ll)), sampleAt(...ll) - BASE_HEIGHT, 0.3, `fx ${fx}, fz ${fz}`)
  }
})

test('heightAt is continuous across a tile border', () => {
  const w = worldWith(TILE_A, TILE_B)
  const [x, z] = w.toSession(tileToLonLat(TX + 1, TY + 0.37, 16))
  assert.equal(w.tileKeyAt(x - 0.01, z), KEY_A)
  assert.equal(w.tileKeyAt(x + 0.01, z), KEY_B)
  assert.ok(Math.abs(w.heightAt(x - 0.01, z) - w.heightAt(x + 0.01, z)) < 0.01, 'tidak ada tangga di batas')
  assert.ok(Math.abs(w.heightAt(x, z)) > 1, 'tinggi bukan 0 bawaan petak kosong')
})

test('heightAt is 0 where no tile is loaded', () => {
  const w = worldWith(TILE_A)
  assert.equal(w.heightAt(...w.toSession(lonLatIn(KEY_A, 0.5, -0.5))), 0)
  w.removeTile(KEY_A)
  assert.equal(w.heightAt(...onRoadA(w, 0.5)), 0)
})

// --- Ruling R6: titik petak ke frame sesi lewat lon/lat ------------------------------
// Frame sesi dan frame petak sama-sama proyeksi datar, tapi skala x-nya cos(lat0) masing-masing.
// Di petak 37 km di selatan origin, menggeser titik petak dengan offset pojoknya (bukan lewat
// lon/lat) menggeser titik dekat tepi timur ~0.5 m ke samping; lewat lon/lat sisanya ≤ 0.05 m.

const FAR_TY = TY + 62
const KEY_FAR = tileKey(16, TX, FAR_TY)
const [FAR_LON0] = tileToLonLat(TX, FAR_TY, 16)
/** Tanah petak jauh: naik ~2.2 m per meter ke timur, supaya salah x 0.5 m jadi salah tinggi ~1 m. */
const sampleFar = (lon) => 700 + 220000 * (lon - FAR_LON0)
const ROAD_FAR = [lonLatIn(KEY_FAR, 0.95, 0.2), lonLatIn(KEY_FAR, 0.95, 0.5), lonLatIn(KEY_FAR, 0.95, 0.8)]
const TILE_FAR = buildTile(KEY_FAR, {
  roadsJson: { elements: [way(3001, { highway: 'residential', name: 'Jalan Jauh' }, ROAD_FAR)] },
  sampleAt: sampleFar,
})

test('R6: a tile 37 km from the origin keeps roads and heights in place (lon/lat, not offset)', () => {
  const w = worldWith(TILE_FAR)
  const [, zFar] = w.toSession(ROAD_FAR[1])
  assert.ok(zFar > 30000 && zFar < 40000, `petak 30–40 km di selatan origin, z = ${zFar}`)
  for (const vertex of ROAD_FAR) {
    const q = w.roadQuery(...w.toSession(vertex))
    assert.equal(q.zone, 'road')
    assert.ok(Math.abs(q.lat) < 0.1, `|lat| di titik jalan < 0.1 m, lat = ${q.lat}`)
  }
  for (const fz of [0.3, 0.6]) {
    const ll = lonLatIn(KEY_FAR, 0.95, fz)
    near(w.heightAt(...w.toSession(ll)), sampleFar(ll[0]) - BASE_HEIGHT, 0.3, `tinggi di fz ${fz}`)
  }
})

// --- Zona jalan --------------------------------------------------------------------

test('zones across a 6.5 m residential road: road at 3.0 m, verge at 4.0 m, offroad at 6 m', () => {
  const w = worldWith(TILE_A)
  for (const side of [1, -1]) {
    assert.equal(w.roadQuery(...onRoadA(w, 0.4, side * 3.0)).zone, 'road', `3.0 m sisi ${side}`)
    assert.equal(w.roadQuery(...onRoadA(w, 0.4, side * 4.0)).zone, 'verge', `4.0 m sisi ${side}`)
    assert.equal(w.roadQuery(...onRoadA(w, 0.4, side * 6)).zone, 'offroad', `6 m sisi ${side}`)
  }
  assert.equal(w.roadQuery(...onRoadA(w, 0.4)).zone, 'road', 'garis tengah')
})

test('offroad answers carry no road', () => {
  const w = worldWith(TILE_A)
  const q = w.roadQuery(...onRoadA(w, 0.4, 20))
  assert.deepEqual(q, { zone: 'offroad' })
})

test('overlapping roads at a junction: a point on road B inside road A verge → road', () => {
  const w = worldWith(TILE_A)
  const q = w.roadQuery(...onRoadA(w, 0.7, -4.0))
  assert.equal(q.zone, 'road')
  assert.equal(q.road.name, NAME_B)
  const [xB, zB] = onRoadA(w, 0.7)
  const qA = w.roadQuery(xB + 4.0, zB)
  assert.equal(qA.zone, 'road', 'di jalan A, di dalam bahu jalan B (lebar 6.5 m dari tag kosong)')
  assert.equal(qA.road.name, NAME_A)
})

test('point in an unloaded tile → edge; after removeTile → edge', () => {
  const w = worldWith(TILE_A, TILE_NORTH)
  assert.deepEqual(w.roadQuery(...w.toSession(lonLatIn(KEY_B, 0.5, 0.5))), { zone: 'edge' })
  const p = onRoadA(w, 0.5)
  assert.equal(w.roadQuery(...p).zone, 'road')
  w.removeTile(KEY_A)
  assert.deepEqual(w.roadQuery(...p), { zone: 'edge' })
})

test('a road split across two tiles answers from each tile alone', () => {
  const w = worldWith(TILE_A, TILE_B)
  const inA = onRoadA(w, 0.5)
  const inB = w.toSession(lonLatIn(KEY_B, 0.5, 0.5))
  assert.equal(w.roadQuery(...inA).road.id, w.roadQuery(...inB).road.id, 'id OSM sama di kedua petak')
  w.removeTile(KEY_B)
  assert.equal(w.roadQuery(...inA).zone, 'road', 'petak A tetap punya potongannya sendiri')
  assert.equal(w.roadQuery(...inB).zone, 'edge')
  w.addTile(TILE_B)
  w.removeTile(KEY_A)
  assert.equal(w.roadQuery(...inB).zone, 'road', 'petak B tetap punya potongannya sendiri')
})

test('re-adding a tile replaces it instead of doubling its roads', () => {
  const w = worldWith(TILE_A)
  w.addTile(TILE_A)
  assert.deepEqual(w.loadedKeys, [KEY_A])
  assert.equal(w.roadQuery(...onRoadA(w, 0.4, 3.0)).zone, 'road')
})

// --- Jawaban jalan -----------------------------------------------------------------

test('road answer carries OSM name and lanes', () => {
  const w = worldWith(TILE_A)
  const q = w.roadQuery(...onRoadA(w, 0.4, 1))
  assert.equal(q.road.name, NAME_A)
  assert.equal(q.road.lanes, 2)
  assert.equal(q.road.kind, 'residential')
  assert.equal(q.road.oneway, false)
  assert.equal(q.road.id, 1001)
  assert.deepEqual(Object.keys(q.road).sort(), ['id', 'kind', 'lanes', 'name', 'oneway'])
  const qB = w.roadQuery(...onRoadA(w, 0.7, -20))
  assert.equal(qB.road.name, NAME_B)
  assert.equal(qB.road.lanes, 1)
  assert.equal(qB.road.oneway, true)
})

test('lat is positive left of the road direction and h follows forward = (sin h, cos h)', () => {
  const w = worldWith(TILE_A)
  // Jalan A menuju timur: kiri = utara = -z.
  const north = w.roadQuery(...onRoadA(w, 0.4, -2))
  const south = w.roadQuery(...onRoadA(w, 0.4, 2))
  near(north.lat, 2, 0.1, 'lat di utara')
  near(south.lat, -2, 0.1, 'lat di selatan')
  near(north.h, Math.PI / 2, 1e-3, 'h jalan ke timur')
  // Jalan B menuju selatan (+z): h = 0, kiri = timur = +x.
  const [xB, zB] = onRoadA(w, 0.7, -20)
  const east = w.roadQuery(xB + 1.5, zB)
  near(Math.abs(east.h), 0, 1e-3, 'h jalan ke selatan')
  near(east.lat, 1.5, 0.1, 'lat di timur jalan B')
})

test('verge answers name the road whose verge it is', () => {
  const w = worldWith(TILE_A)
  const q = w.roadQuery(...onRoadA(w, 0.3, 4.0))
  assert.equal(q.zone, 'verge')
  assert.equal(q.road.name, NAME_A)
  near(q.lat, -4.0, 0.1, 'lat bahu selatan')
})

// --- Task 11: ujung peta -------------------------------------------------------------

/** Titik sesi di batas timur petak A (garis tengah jalan A), lalu digeser dx meter. */
const eastBorderA = (w, dx = 0) => {
  const [x, z] = w.toSession(lonLatIn(KEY_A, 1, 0.5))
  return [x + dx, z]
}

test('edgeAhead is true when the point 8 m ahead is in a missing tile', () => {
  const w = worldWith(TILE_A)
  const EAST = Math.PI / 2   // maju = (sin h, cos h): h = π/2 menuju +x (timur)
  const [x7, z] = eastBorderA(w, -7)
  const [x9] = eastBorderA(w, -9)
  assert.equal(w.edgeAhead(x7, z, EAST), true, '7 m dari batas, titik 8 m di depan sudah di petak B')
  assert.equal(w.edgeAhead(x9, z, EAST), false, '9 m dari batas, titik 8 m di depan masih di petak A')
  assert.equal(w.edgeAhead(x7, z, -EAST), false, 'menghadap barat, depannya petak A')
  assert.equal(w.edgeAhead(x9, z, EAST, 10), true, 'lookM dipakai')
  w.addTile(TILE_B)
  assert.equal(w.edgeAhead(x7, z, EAST), false, 'sesudah petak B dimuat tidak ada tepi')
})

test('keyAhead names the tile under the point lookM ahead', () => {
  const w = worldWith(TILE_A)
  const [x, z] = eastBorderA(w, -7)
  assert.equal(w.keyAhead(x, z, Math.PI / 2, 8), KEY_B)
  assert.equal(w.keyAhead(x, z, Math.PI / 2, 2), KEY_A)
})
