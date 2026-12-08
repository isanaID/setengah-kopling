// RealWorld (Task 7): zona jalan dan tinggi tanah dari petak peta yang dimuat. Fixture dibangun
// dengan buildTile dan makeIndex milik inti peta sendiri (sampler palsu + JSON Overpass palsu),
// jadi bentuk petaknya sama dengan petak asli.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RealWorld } from '../src/real-world.js'
import { ROUNDABOUT_WORLD, setWorld, getWorld } from '../src/active-world.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'
import { SAME_JUNCTION_M } from '../src/real-world.js'
import { tileJunctions, peekTileJunctions } from '../src/tile-junctions.js'
import { readFileSync } from 'node:fs'
import { openPack } from '../src/map-pack.js'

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

// --- Task 5: graf dan zona simpang ---------------------------------------------------
// Tiga simpang + (dua way residential 6.5 m yang berbagi satu titik): J1 di dalam petak A, JE
// 3 m dari batas timur petak A (jadi juga ada di margin petak B), JB di tengah petak B. Ditambah
// satu sambungan ujung-ke-ujung (simpul 'join') di petak A. Memo simpang per objek petak, jadi
// petak yang memonya diisi (JT_A, JT_B) terpisah dari petak segar yang dibangun per test.

const plusWays = (id, key, fx, arm = 0.15) => {
  const p = lonLatIn(key, fx, 0.5)
  return [
    way(id, { highway: 'residential', name: `Barat-Timur ${id}` }, [lonLatIn(key, fx - arm, 0.5), p, lonLatIn(key, fx + arm, 0.5)]),
    way(id + 1, { highway: 'residential', name: `Utara-Selatan ${id}` }, [lonLatIn(key, fx, 0.5 - arm), p, lonLatIn(key, fx, 0.5 + arm)]),
  ]
}
const J1_FX = 0.4
const JE_FX = 0.995
const JB_FX = 0.5
const JOIN_LL = lonLatIn(KEY_A, 0.2, 0.2)
const JUNCTION_OVERPASS = {
  elements: [
    ...plusWays(2001, KEY_A, J1_FX),
    ...plusWays(2003, KEY_A, JE_FX),
    ...plusWays(2005, KEY_B, JB_FX),
    way(2007, { highway: 'residential', name: 'Sambung Barat' }, [lonLatIn(KEY_A, 0.1, 0.2), JOIN_LL]),
    way(2008, { highway: 'residential', name: 'Sambung Timur' }, [JOIN_LL, lonLatIn(KEY_A, 0.3, 0.2)]),
  ],
}
const junctionTile = (key) => buildTile(key, { roadsJson: JUNCTION_OVERPASS, sampleAt })
const JT_A = junctionTile(KEY_A)
const JT_B = junctionTile(KEY_B)

/** Dunia dengan petak yang memo simpangnya sudah diisi (seperti sesudah antrean tile-mesh). */
const filledWorld = (...tiles) => {
  for (const t of tiles) tileJunctions(t)
  return worldWith(...tiles)
}
/** Pusat simpang + di fx petak `key` (garis tengah fz 0.5), di frame sesi, digeser (dx, dz) meter. */
const atJunction = (w, key, fx, dx = 0, dz = 0) => {
  const [x, z] = w.toSession(lonLatIn(key, fx, 0.5))
  return [x + dx, z + dz]
}
/** Simpang junctions() yang paling dekat ke (x, z). */
const nearestJunction = (list, x, z) =>
  list.reduce((best, j) => (Math.hypot(j.x - x, j.z - z) < Math.hypot(best.x - x, best.z - z) ? j : best))
/** Salinan petak dengan semua x lokal digeser dx meter (objek, roads dan pts baru). */
const shiftedTile = (tile, dx) =>
  ({ ...tile, roads: tile.roads.map((r) => ({ ...r, pts: r.pts.map((v, i) => (i % 2 === 0 ? v + dx : v)) })) })

// Sudut kerb barat daya J1: 3.4 m barat jalan utara-selatan dan 3.7 m selatan jalan barat-timur, jadi
// di luar kedua pita (setengah lebar 3.25 m), di dalam lengkung kerb cincin (jari 1.5 m), dan lebih
// dekat ke lengan utara-selatan.
const KERB = [-3.4, 3.7]
// Di dalam kotak cincin J1 (±4.75 m) tapi di luar lengkung kerbnya, dan > bahu dari kedua pita.
const BOX_NOT_RING = [-4.6, 4.6]

test('SAME_JUNCTION_M is 0.3 m', () => {
  assert.equal(SAME_JUNCTION_M, 0.3)
})

test('a point in the kerb corner of a + junction (off both carriageways, inside the ring) answers road, the junction id and the nearest arm', () => {
  const plain = worldWith(junctionTile(KEY_A))
  const base = plain.roadQuery(...atJunction(plain, KEY_A, J1_FX, ...KERB))
  assert.equal(base.zone, 'verge', 'fixture: tanpa simpang titik ini di bahu')
  const w = filledWorld(JT_A)
  const [cx, cz] = atJunction(w, KEY_A, J1_FX)
  const id = nearestJunction(w.junctions(), cx, cz).id
  const q = w.roadQuery(...atJunction(w, KEY_A, J1_FX, ...KERB))
  assert.equal(q.zone, 'road')
  assert.equal(q.junction, id)
  assert.equal(q.road.name, 'Utara-Selatan 2001', 'lengan terdekat: jalan utara-selatan')
  assert.deepEqual(q.road, base.road)
  near(q.lat, -3.4, 0.15, 'lat dari segmen lengan (barat = kanan jalan ke selatan)')
  near(Math.abs(q.h), 0, 1e-6, 'h segmen lengan: jalan ke selatan')
})

test('a point inside the ring box but outside the ring keeps the plain answer, and junctionAt there is null', () => {
  const w = filledWorld(JT_A)
  const p = atJunction(w, KEY_A, J1_FX, ...BOX_NOT_RING)
  assert.deepEqual(w.roadQuery(...p), { zone: 'offroad' })
  assert.equal(w.junctionAt(...p), null)
})

test('away from junction rings, and on the carriageway, roadQuery answers exactly as without junctions (no junction field)', () => {
  const plain = worldWith(junctionTile(KEY_A))
  const w = filledWorld(JT_A)
  const points = [
    atJunction(w, KEY_A, 0.3), atJunction(w, KEY_A, 0.3, 0, 3.0), atJunction(w, KEY_A, 0.3, 0, -4.0),
    atJunction(w, KEY_A, 0.3, 0, 20), atJunction(w, KEY_A, J1_FX), atJunction(w, KEY_A, J1_FX, -2, 3),
    atJunction(w, KEY_A, J1_FX, 0, 3.2), atJunction(w, KEY_A, J1_FX, 4.0, 0),
  ]
  for (const p of points) {
    const q = w.roadQuery(...p)
    assert.deepEqual(q, plain.roadQuery(...p), `titik ${p}`)
    assert.equal('junction' in q, false, `titik ${p}: tanpa bidang junction`)
  }
})

test('junctionAt in the middle of a junction gives the id junctions() gives it, and null away from any ring', () => {
  const w = filledWorld(JT_A)
  const [cx, cz] = atJunction(w, KEY_A, J1_FX)
  const j = nearestJunction(w.junctions(), cx, cz)
  const at = w.junctionAt(cx, cz)
  assert.deepEqual(at, { id: j.id, x: j.x, z: j.z })
  assert.ok(at.id.startsWith(`${KEY_A}/`), `id berkunci petak: ${at.id}`)
  near(at.x, cx, 0.1, 'x simpang')
  near(at.z, cz, 0.1, 'z simpang')
  assert.equal(w.junctionAt(...atJunction(w, KEY_A, 0.3)), null, 'di lengan, jauh dari cincin')
  assert.equal(w.junctionAt(...w.toSession(JOIN_LL)), null, 'simpul join tidak punya cincin')
})

test('junctions() lists only junction nodes as {id, x, z, tiles, arms, internal} in session metres', () => {
  const w = filledWorld(JT_A)
  const { graph } = tileJunctions(JT_A)
  assert.ok(graph.nodes.some((n) => n.kind === 'join'), 'fixture: petak A punya simpul join')
  const list = w.junctions()
  assert.equal(list.length, 2, 'J1 dan JE; join tidak ikut')
  const j1 = nearestJunction(list, ...atJunction(w, KEY_A, J1_FX))
  assert.deepEqual(Object.keys(j1).sort(), ['arms', 'id', 'internal', 'tiles', 'x', 'z'])
  const node = graph.nodes.find((n) => `${KEY_A}/${n.id}` === j1.id)
  assert.equal(node.kind, 'junction')
  assert.deepEqual(j1.tiles, [KEY_A])
  assert.deepEqual(j1.arms, node.arms)
  assert.deepEqual(j1.internal, node.internal)
  assert.equal(j1.arms.length, 4)
  for (const j of list) assert.deepEqual(w.junctionAt(j.x, j.z)?.id, j.id, `junctionAt di titik ${j.id} sendiri`)
})

test('junctions() gives new arrays each call; editing them changes neither the next answer nor the tile memo', () => {
  const w = filledWorld(JT_A, JT_B)
  const first = w.junctions()
  const snapshot = structuredClone(first)
  const memo = structuredClone(tileJunctions(JT_A).graph)
  first[0].tiles.push('16/0/0')
  first[0].arms[0].road = 999
  first[0].arms.length = 1
  first[0].internal.push({ road: 0, from: 0, to: 1 })
  first.pop()
  assert.deepEqual(w.junctions(), snapshot)
  assert.deepEqual(tileJunctions(JT_A).graph, memo)
})

test('a junction at a tile edge loaded from both tiles is listed once, with both keys sorted and the first tile\'s id', () => {
  const w = filledWorld(JT_A, JT_B)
  const list = w.junctions()
  assert.equal(list.length, 3, 'J1, JE sekali, JB')
  const [ex, ez] = atJunction(w, KEY_A, JE_FX)
  const edge = nearestJunction(list, ex, ez)
  assert.deepEqual(edge.tiles, [KEY_A, KEY_B])
  assert.ok(edge.id.startsWith(`${KEY_A}/`), `id dari petak pertama: ${edge.id}`)
  const fromA = tileJunctions(JT_A).graph.nodes.find((n) => `${KEY_A}/${n.id}` === edge.id)
  assert.deepEqual(edge.arms, fromA.arms, 'lengan dari petak pertama')
  assert.equal(list.filter((j) => j.tiles.length === 2).length, 1)
})

test('the edge junction answers its first-tile id from the part of its ring that lies in the other tile', () => {
  const w = filledWorld(JT_A, JT_B)
  const [ex, ez] = atJunction(w, KEY_A, JE_FX)
  const edge = nearestJunction(w.junctions(), ex, ez)
  const east = [ex + 4.0, ez]
  assert.equal(w.tileKeyAt(...east), KEY_B, 'fixture: titik ini di petak B')
  assert.equal(w.junctionAt(...east).id, edge.id)
  const kerb = [ex + 3.7, ez + 3.4]
  assert.equal(w.tileKeyAt(...kerb), KEY_B, 'fixture: sudut kerb ini di petak B')
  const q = w.roadQuery(...kerb)
  assert.equal(q.zone, 'road')
  assert.equal(q.junction, edge.id)
  assert.equal(q.road.name, 'Barat-Timur 2003', 'lengan terdekat: jalan barat-timur')
})

test('cross-tile junctions merge within SAME_JUNCTION_M: tile B shifted 0.05 m still merges, shifted 0.5 m does not', () => {
  const close = filledWorld(JT_A, shiftedTile(JT_B, 0.05))
  assert.equal(close.junctions().length, 3)
  const apart = filledWorld(JT_A, shiftedTile(JT_B, 0.5))
  const list = apart.junctions()
  assert.equal(list.length, 4, 'JE dari A dan JE dari B tercatat terpisah')
  assert.equal(list.filter((j) => j.tiles.length === 2).length, 0)
})

test('removeTile: a shared junction survives with the remaining key, and is gone once both tiles are removed', () => {
  const w = filledWorld(JT_A, JT_B)
  const [ex, ez] = atJunction(w, KEY_A, JE_FX)
  const edgeId = nearestJunction(w.junctions(), ex, ez).id
  w.removeTile(KEY_B)
  assert.equal(w.junctions().length, 2)
  const onlyA = nearestJunction(w.junctions(), ex, ez)
  assert.deepEqual(onlyA.tiles, [KEY_A])
  assert.equal(onlyA.id, edgeId, 'petak yang lebih belakang lepas: id tetap')
  w.addTile(JT_B)
  w.removeTile(KEY_A)
  const onlyB = nearestJunction(w.junctions(), ex, ez)
  assert.deepEqual(onlyB.tiles, [KEY_B])
  assert.ok(onlyB.id.startsWith(`${KEY_B}/`), `petak pertama lepas: id dari petak B, ${onlyB.id}`)
  w.removeTile(KEY_B)
  assert.deepEqual(w.junctions(), [])
})

test('RealWorld never computes junctions: on fresh tiles it answers as without junctions until tileJunctions fills the memo', () => {
  const freshA = junctionTile(KEY_A)
  const freshB = junctionTile(KEY_B)
  const w = worldWith(freshA, freshB)
  const kerb = atJunction(w, KEY_A, J1_FX, ...KERB)
  const centre = atJunction(w, KEY_A, J1_FX)
  assert.equal(w.roadQuery(...kerb).zone, 'verge')
  assert.equal('junction' in w.roadQuery(...kerb), false)
  assert.deepEqual(w.junctions(), [])
  assert.equal(w.junctionAt(...centre), null)
  assert.equal(peekTileJunctions(freshA), null, 'addTile, roadQuery, junctions dan junctionAt tidak menghitung petak A')
  assert.equal(peekTileJunctions(freshB), null, 'petak B juga tidak')
  tileJunctions(freshA)
  assert.equal(w.roadQuery(...kerb).zone, 'road', 'memo terisi sesudah addTile: jawaban simpang muncul')
  assert.equal(w.junctions().length, 2, 'J1 dan JE dari petak A')
  assert.equal(w.junctionAt(...centre)?.id, w.roadQuery(...kerb).junction)
  tileJunctions(freshB)
  assert.equal(w.junctions().length, 3, 'JB dari petak B menyusul')
})

// --- Task 5 di paket Dago ---------------------------------------------------------------

let dagoWorld = null
/** Semua 18 petak Dago dimuat, memo simpang tiap petak sudah diisi. */
const filledDago = () => {
  if (dagoWorld) return dagoWorld
  const pack = openPack(new Uint8Array(readFileSync(new URL('../assets/maps/dago.peta.zip', import.meta.url))), 'dago.peta.zip')
  dagoWorld = { pack, world: filledWorld(...pack.tiles.values()) }
  return dagoWorld
}
/** Simpang yang titik pusatnya di dalam kotak petak pertamanya (bukan di margin). */
const centreInFirstTile = (w, j) => w.tileKeyAt(j.x, j.z) === j.tiles[0]

test('where two junction rings overlap, junctionAt names the junction with the nearest centre (Dago 16/52357/34024)', () => {
  const { world: w } = filledDago()
  const list = w.junctions()
  const a = list.find((j) => j.id === '16/52357/34024/4400:421')
  const b = list.find((j) => j.id === '16/52357/34024/4400:350')
  assert.ok(a && b, 'fixture: kedua simpang ada')
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 10, 'fixture: pusatnya berdekatan')
  for (const j of [a, b]) assert.equal(w.junctionAt(j.x, j.z)?.id, j.id, `pusat ${j.id}`)
})

test('Dago: every junction whose centre lies in its first tile is found by junctionAt at its own point', () => {
  const { world: w } = filledDago()
  const list = w.junctions()
  const own = list.filter((j) => centreInFirstTile(w, j))
  assert.ok(own.length > 1000, `fixture: ${own.length} dari ${list.length} simpang`)
  const missed = own.filter((j) => w.junctionAt(j.x, j.z)?.id !== j.id).map((j) => j.id)
  assert.deepEqual(missed, [])
})

// --- Task 5 fix 1: tetangga tidak dihitung, indeks basi, junctionIndexSteps ---------------

test('RealWorld never computes a neighbour: with B filled and A fresh, queries on B\'s side of the edge junction leave A uncomputed', () => {
  const fa = junctionTile(KEY_A), fb = junctionTile(KEY_B)
  const w = worldWith(fa, fb)
  tileJunctions(fb)
  const [ex, ez] = atJunction(w, KEY_A, JE_FX)
  w.roadQuery(ex + 3.7, ez + 3.4)
  w.junctionAt(ex + 4.0, ez)
  w.junctions()
  assert.equal(peekTileJunctions(fa), null)
})

test('a tile removed and re-added as a new object with an empty memo has no junction answers until its own memo fills', () => {
  const a1 = junctionTile(KEY_A)
  const w = filledWorld(a1)
  const kerb = atJunction(w, KEY_A, J1_FX, ...KERB)
  assert.equal(w.roadQuery(...kerb).zone, 'road', 'objek lama: indeksnya dibangun lewat roadQuery')
  w.removeTile(KEY_A)
  const a2 = junctionTile(KEY_A)
  w.addTile(a2)
  assert.equal(w.roadQuery(...kerb).zone, 'verge', 'objek baru, memo kosong: jawaban tanpa simpang')
  assert.equal(w.junctionAt(...kerb), null)
  assert.deepEqual(w.junctions(), [])
  tileJunctions(a2)
  const answer = w.roadQuery(...kerb)
  assert.equal(answer.zone, 'road', 'memo objek baru terisi: simpang muncul')
  assert.ok(answer.junction.startsWith(`${KEY_A}/`))
  assert.ok(w.junctions().length > 0)
})

/** Kuras generator; jumlah jeda dan nilai akhirnya. */
const drainSteps = (steps) => {
  let pauses = 0
  let step = steps.next()
  while (!step.done) {
    pauses++
    step = steps.next()
  }
  return { pauses, value: step.value }
}
const throwingClock = () => { throw new Error('jam dipanggil: indeks dibangun lagi') }
/** Titik uji simpang di petak A: sudut kerb dan pusat J1, pusat JE, dan titik jauh dari simpang. */
const junctionProbes = (w) => [
  atJunction(w, KEY_A, J1_FX, ...KERB), atJunction(w, KEY_A, J1_FX), atJunction(w, KEY_A, JE_FX, -3.4, 3.7),
  atJunction(w, KEY_A, 0.7, 0, 30),
]

test('junctionIndexSteps builds a loaded tile\'s index from its memo in clock-sized batches, once, and answers like the lazy build', () => {
  const tile = junctionTile(KEY_A)
  tileJunctions(tile)
  const count = peekTileJunctions(tile).graph.nodes.filter((n) => n.kind === 'junction').length
  assert.ok(count >= 2, `${count} simpang di fixture (J1 dan JE)`)
  const w = worldWith(tile)
  let t = 0
  const run = drainSteps(w.junctionIndexSteps(tile, { budgetMs: 1, now: () => (t += 1) }))
  assert.ok(run.pauses >= count - 1, `${run.pauses} jeda untuk ${count} simpang, satu batch per simpang`)
  assert.equal(drainSteps(w.junctionIndexSteps(tile, { now: throwingClock })).pauses, 0, 'sudah dibangun: tidak dibangun lagi')
  const lazy = worldWith(tile)
  for (const p of junctionProbes(w)) assert.deepEqual(w.roadQuery(...p), lazy.roadQuery(...p))
  assert.deepEqual(w.junctions(), lazy.junctions())
  const frozen = worldWith(tile)
  assert.equal(drainSteps(frozen.junctionIndexSteps(tile, { now: () => 0 })).pauses, 0, 'jam beku: satu batch')
  assert.deepEqual(frozen.junctions(), lazy.junctions())
})

test('junctionIndexSteps never computes: on a fresh tile it ends at once, leaves the memo empty and the answers without junctions', () => {
  const fresh = junctionTile(KEY_A)
  const w = worldWith(fresh)
  let t = 0
  assert.equal(drainSteps(w.junctionIndexSteps(fresh, { budgetMs: 1, now: () => (t += 1) })).pauses, 0)
  assert.equal(peekTileJunctions(fresh), null)
  assert.equal(w.roadQuery(...atJunction(w, KEY_A, J1_FX, ...KERB)).zone, 'verge')
  assert.deepEqual(w.junctions(), [])
})

test('junctionIndexSteps does nothing for a tile object that is not the loaded one, and an index lazily built first is kept', () => {
  const tile = junctionTile(KEY_A)
  tileJunctions(tile)
  const w = worldWith(TILE_B)
  assert.equal(drainSteps(w.junctionIndexSteps(tile, { now: throwingClock })).pauses, 0)
  assert.deepEqual(w.junctions(), [])
  const built = filledWorld(tile)
  built.junctionAt(...atJunction(built, KEY_A, J1_FX))
  assert.equal(drainSteps(built.junctionIndexSteps(tile, { now: throwingClock })).pauses, 0)
  const replaced = worldWith(junctionTile(KEY_A))
  drainSteps(replaced.junctionIndexSteps(tile))
  assert.equal(replaced.roadQuery(...atJunction(replaced, KEY_A, J1_FX, ...KERB)).zone, 'verge',
    'kunci yang sama, objek lain dimuat: memo objek lama tidak dipakai')
  assert.deepEqual(replaced.junctions(), [])
})

test('junctionIndexSteps caches nothing when its tile object was replaced or removed mid-run', () => {
  const old = junctionTile(KEY_A)
  tileJunctions(old)
  const w = worldWith(old)
  let t = 0
  const steps = w.junctionIndexSteps(old, { budgetMs: 1, now: () => (t += 1) })
  assert.equal(steps.next().done, false, 'satu batch, lalu jeda')
  const fresh = junctionTile(KEY_A)
  w.addTile(fresh)
  drainSteps(steps)
  const kerb = atJunction(w, KEY_A, J1_FX, ...KERB)
  assert.equal(w.roadQuery(...kerb).zone, 'verge', 'petak baru, memo kosong: indeks petak lama tidak dipakai')
  assert.deepEqual(w.junctions(), [])
  const gone = w.junctionIndexSteps(fresh)
  w.removeTile(KEY_A)
  assert.equal(drainSteps(gone).pauses, 0)
  assert.equal(w.roadQuery(...kerb).zone, 'edge')
})

test('junctionIndexSteps checks its options like tileJunctionsSteps', () => {
  const tile = junctionTile(KEY_A)
  const w = worldWith(tile)
  for (const budgetMs of [0, -1, Number.NaN, '1']) {
    assert.throws(() => w.junctionIndexSteps(tile, { budgetMs }).next(), { name: 'TypeError', message: /budgetMs/ })
  }
  assert.throws(() => w.junctionIndexSteps(tile, { now: 5 }).next(), { name: 'TypeError', message: /now/ })
})
