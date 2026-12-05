// Geometri petak (Task 9): tanah dari kisi tinggi dan pita jalan, dalam meter sesi, tanpa three.js.
// tile-mesh.js hanya membungkus larik ini ke BufferGeometry. Petak dibangun dengan buildTile dari
// JSON Overpass palsu, dan tinggi dibandingkan dengan RealWorld.heightAt (verdict KLAIM 7).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  tileGeometry, roadRuns, dashRuns, minimapRoads, asphaltLift, lineLift, tileToSession,
  GROUND_SUB, EDGE_LINE_W, EDGE_LINE_INSET, DASH_ON, DASH_OFF,
} from '../src/tile-geometry.js'
import { RealWorld } from '../src/real-world.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'

const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(BANDUNG.x)
const TY = Math.floor(BANDUNG.y)
const KEY = tileKey(16, TX, TY)
const FRAME = tileFrame(KEY)
const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
/** Tanah miring ke timur plus gelombang utara-selatan, supaya bilinear tidak datar. */
const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)

const lonLatIn = (fx, fz) => FRAME.toLonLat([FRAME.w * fx, FRAME.h * fz])
const way = (id, tags, pts) => ({ type: 'way', id, tags, geometry: pts.map(([lon, lat]) => ({ lon, lat })) })

// Tiga jalan timur-barat sejajar yang melewati tepi petak di kedua sisi (sampai margin 20 m).
const TWO_WAY = way(1, { highway: 'residential', lanes: '2' }, [lonLatIn(-0.1, 0.2), lonLatIn(1.1, 0.2)])
const ONE_WAY = way(2, { highway: 'residential', lanes: '2', oneway: 'yes' }, [lonLatIn(-0.1, 0.5), lonLatIn(1.1, 0.5)])
const ONE_LANE = way(3, { highway: 'service', lanes: '1' }, [lonLatIn(-0.1, 0.8), lonLatIn(1.1, 0.8)])
// Jalan lebar utara-selatan yang memotong ketiganya.
const WIDE = way(4, { highway: 'primary', width: '9' }, [lonLatIn(0.6, 0.05), lonLatIn(0.6, 0.95)])

const tileWith = (...ways) => buildTile(KEY, { roadsJson: { elements: ways }, sampleAt })
const INDEX = makeIndex({
  name: 'Uji geometri', route: [lonLatIn(0.3, 0.3), lonLatIn(0.7, 0.7)], a: lonLatIn(0.3, 0.3), b: lonLatIn(0.7, 0.7),
  lengthM: 500, tiles: [KEY], baseHeight: 700,
})

const worldWith = (tile) => {
  const w = new RealWorld(INDEX)
  w.addTile(tile)
  return w
}
const toSessionFor = (w) => tileToSession(FRAME, (lonLat) => w.toSession(lonLat))

const vertex = ({ pos }, i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]
const vertexCount = ({ pos }) => pos.length / 3

/** Tinggi verteks di atas tanah, hanya untuk verteks di dalam petak (tepi bisa jatuh ke tetangga). */
const liftsInside = (world, buf) => Array.from({ length: vertexCount(buf) }, (_, i) => vertex(buf, i))
  .filter(([x, , z]) => world.tileKeyAt(x, z) === KEY)
  .map(([x, y, z]) => y - world.heightAt(x, z))

/** Normal segitiga (a, b, c) ke atas: komponen y dari (b - a) × (c - a) positif. */
function assertFacesUp(buf, label) {
  for (let t = 0; t < buf.idx.length; t += 3) {
    const [ax, , az] = vertex(buf, buf.idx[t])
    const [bx, , bz] = vertex(buf, buf.idx[t + 1])
    const [cx, , cz] = vertex(buf, buf.idx[t + 2])
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
    assert.ok(ny > 0, `${label}: segitiga ${t / 3} menghadap ke bawah (ny = ${ny})`)
  }
}

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

// --- Tanah ---------------------------------------------------------------------------

test('ground vertices sit on world.heightAt within 5 cm (verdict KLAIM 7) and face up', () => {
  const tile = tileWith()
  const world = worldWith(tile)
  const { ground } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
  const side = 32 * GROUND_SUB + 1
  assert.equal(vertexCount(ground), side * side)
  let worst = 0
  let checked = 0
  for (let i = 0; i < vertexCount(ground); i += 37) {
    const [x, y, z] = vertex(ground, i)
    if (world.tileKeyAt(x, z) !== KEY) continue   // tepi petak: heightAt bisa memilih tetangga yang tidak dimuat
    worst = Math.max(worst, Math.abs(y - world.heightAt(x, z)))
    checked++
  }
  assert.ok(checked > 300, `cukup verteks diperiksa (${checked})`)
  assert.ok(worst < 0.05, `selisih terbesar ${worst} m`)
  assertFacesUp(ground, 'tanah')
})

test('ground runs from the tile north-west corner to its south-east corner in session metres', () => {
  const tile = tileWith()
  const world = worldWith(tile)
  const { ground } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
  const [nwX, , nwZ] = vertex(ground, 0)
  const [seX, , seZ] = vertex(ground, vertexCount(ground) - 1)
  const nw = world.toSession(tileToLonLat(TX, TY, 16))
  const se = world.toSession(tileToLonLat(TX + 1, TY + 1, 16))
  near(nwX, nw[0], 0.01, 'x barat-laut')
  near(nwZ, nw[1], 0.01, 'z barat-laut')
  near(seX, se[0], 0.01, 'x tenggara')
  near(seZ, se[1], 0.01, 'z tenggara')
})

// --- Jalan ---------------------------------------------------------------------------

test('roadRuns clips every road to the tile, so the 20 m margin is not drawn twice', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  assert.ok(tile.roads[0].pts[0] < 0, 'fixture: jalan mulai di margin barat')
  const runs = roadRuns(tile, FRAME)
  assert.equal(runs.length, 2)
  for (const { runs: pieces } of runs) {
    for (const run of pieces) {
      for (let k = 0; k < run.length; k += 2) {
        assert.ok(run[k] >= -1e-9 && run[k] <= FRAME.w + 1e-9, `x ${run[k]} di dalam petak`)
        assert.ok(run[k + 1] >= -1e-9 && run[k + 1] <= FRAME.h + 1e-9, `z ${run[k + 1]} di dalam petak`)
      }
    }
  }
  const [first] = runs[0].runs
  near(first[0], 0, 1e-6, 'jalan dipotong tepat di tepi barat')
  near(first.at(-2), FRAME.w, 1e-6, 'dan tepat di tepi timur')
})

test('asphalt is as wide as the road and lifted above the ground, wider roads higher', () => {
  const tile = tileWith(TWO_WAY)
  const world = worldWith(tile)
  const { asphalt } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
  const { width } = tile.roads[0]
  assert.equal(vertexCount(asphalt) % 2, 0, 'dua verteks per titik jalan')
  for (let i = 0; i < vertexCount(asphalt); i += 2) {
    const [ax, , az] = vertex(asphalt, i)
    const [bx, , bz] = vertex(asphalt, i + 1)
    near(Math.hypot(ax - bx, az - bz), width, 0.01, `lebar pita di titik ${i / 2}`)
  }
  const lifts = liftsInside(world, asphalt)
  assert.ok(lifts.length > 100, `cukup verteks aspal di dalam petak (${lifts.length})`)
  for (const lift of lifts) near(lift, asphaltLift(width), 0.005, 'aspal di atas tanah')
  assertFacesUp(asphalt, 'aspal')
  assert.ok(asphaltLift(9) > asphaltLift(6.5), 'jalan lebar lebih tinggi')
  assert.ok(asphaltLift(9) > lineLift(6.5), 'aspal jalan 9 m menutup garis jalan 6.5 m di persilangan')
  assert.ok(lineLift(6.5) > asphaltLift(6.5), 'garis di atas aspalnya sendiri')
  assert.ok(asphaltLift(2) > 0.03, 'aspal tersempit tetap jelas di atas tanah')
})

/** Banyak verteks garis tepi untuk satu jalan: dua garis, dua verteks per titik potongan. */
const edgeVertexCount = (tile) => roadRuns(tile, FRAME)
  .flatMap(({ runs }) => runs)
  .reduce((n, run) => n + 2 * 2 * (run.length / 2), 0)

test('centre dashes only on two-way roads with 2 or more lanes', () => {
  const world = new RealWorld(INDEX)
  const linesOf = (w) => {
    const tile = tileWith(w)
    return { tile, lines: tileGeometry(tile, toSessionFor(world), INDEX.baseHeight).lines }
  }
  const twoWay = linesOf(TWO_WAY)
  const oneWay = linesOf(ONE_WAY)
  const oneLane = linesOf(ONE_LANE)
  assert.equal(oneWay.tile.roads[0].oneway, true)
  assert.equal(oneLane.tile.roads[0].lanes, 1)
  assert.equal(vertexCount(oneWay.lines), edgeVertexCount(oneWay.tile), 'jalan satu arah: garis tepi saja')
  assert.equal(vertexCount(oneLane.lines), edgeVertexCount(oneLane.tile), 'jalan satu lajur: garis tepi saja')
  assert.ok(vertexCount(twoWay.lines) > edgeVertexCount(twoWay.tile), 'jalan dua arah 2 lajur: ada garis tengah')
  assertFacesUp(twoWay.lines, 'garis')
})

test('edge lines are 0.12 m wide, 0.2 m inside the asphalt edge', () => {
  const tile = tileWith(ONE_WAY)
  const world = worldWith(tile)
  const { lines, asphalt } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
  const { width } = tile.roads[0]
  // Verteks garis per titik: [kiri luar, kiri dalam] lalu [kanan luar, kanan dalam] per garis.
  const [l0x, , l0z] = vertex(lines, 0)
  const [l1x, , l1z] = vertex(lines, 1)
  near(Math.hypot(l0x - l1x, l0z - l1z), EDGE_LINE_W, 0.005, 'lebar garis tepi')
  const [ax, , az] = vertex(asphalt, 0)
  const centreToEdge = Math.min(Math.hypot(l0x - ax, l0z - az), Math.hypot(l1x - ax, l1z - az)) + EDGE_LINE_W / 2
  near(centreToEdge, EDGE_LINE_INSET, 0.01, 'jarak tengah garis dari tepi aspal')
  for (const lift of liftsInside(world, lines)) near(lift, lineLift(width), 0.005, 'garis di atas aspal')
})

test('dashRuns cuts a run into 3 m dashes with 6 m gaps', () => {
  const run = [0, 0, 10, 0, 20, 0, 30, 0]   // 30 m lurus ke timur
  const dashes = dashRuns(run)
  const starts = dashes.map((d) => d[0])
  const ends = dashes.map((d) => d.at(-2))
  assert.deepEqual(starts, [0, 9, 18, 27])
  assert.deepEqual(ends, [DASH_ON, 9 + DASH_ON, 18 + DASH_ON, 27 + DASH_ON])
  assert.equal(DASH_ON + DASH_OFF, 9)
  const bent = dashRuns([0, 0, 2, 0, 2, 2])   // tikungan di dalam satu garis putus
  assert.deepEqual(bent[0], [0, 0, 2, 0, 2, 1])
})

test('a wide crossing road adds its own asphalt and lines, and every triangle faces up', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  const world = worldWith(tile)
  const { asphalt, lines } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
  assertFacesUp(asphalt, 'aspal')
  assertFacesUp(lines, 'garis')
  const wide = tile.roads.find((r) => r.width === 9)
  assert.ok(wide, 'fixture: jalan 9 m')
  near(Math.max(...liftsInside(world, asphalt)), asphaltLift(9), 0.005, 'aspal jalan lebar paling tinggi')
})

// --- Minimap -------------------------------------------------------------------------

test('minimapRoads gives clipped session polylines with a bounding box', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  const world = worldWith(tile)
  const toSession = toSessionFor(world)
  const roads = minimapRoads(tile, toSession)
  const runs = roadRuns(tile, FRAME).flatMap(({ road, runs: pieces }) => pieces.map((run) => ({ road, run })))
  assert.equal(roads.length, runs.length)
  roads.forEach((r, i) => {
    const { road, run } = runs[i]
    assert.equal(r.width, road.width)
    const [x0, z0] = toSession(run[0], run[1])
    near(r.pts[0], x0, 1e-6, 'titik pertama x')
    near(r.pts[1], z0, 1e-6, 'titik pertama z')
    for (let k = 0; k < r.pts.length; k += 2) {
      assert.ok(r.pts[k] >= r.minX && r.pts[k] <= r.maxX, 'x di dalam kotak')
      assert.ok(r.pts[k + 1] >= r.minZ && r.pts[k + 1] <= r.maxZ, 'z di dalam kotak')
    }
  })
})

test('tileGeometry refuses a tile without a valid height grid', () => {
  const world = new RealWorld(INDEX)
  const tile = tileWith(TWO_WAY)
  assert.throws(() => tileGeometry({ ...tile, heights: { cells: 32, data: [] } }, toSessionFor(world), 700), /heights/)
  assert.throws(() => tileGeometry(tile, null, 700), /toSession/)
  assert.throws(() => tileGeometry(tile, toSessionFor(world), Number.NaN), /baseHeight/)
})
