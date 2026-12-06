// Geometri petak (Task 9): tanah dari kisi tinggi dan pita jalan, dalam meter sesi, tanpa three.js.
// tile-mesh.js hanya membungkus larik ini ke BufferGeometry. Petak dibangun dengan buildTile dari
// JSON Overpass palsu, dan tinggi dibandingkan dengan RealWorld.heightAt (verdict KLAIM 7).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  tileGeometry, tileGeometrySteps, roadRuns, dashRuns, minimapRoads, tileToSession, widthClass, roadDrawBuffer,
  GROUND_SUB, ASPHALT_LIFT, LINE_LIFT, EDGE_LINE_W, EDGE_LINE_INSET, CENTRE_LINE_W, DASH_ON, DASH_OFF,
  ROUTE_LINE_W, ROUTE_LIFT, ROUTE_CHUNK_M, ROUTE_DASH_LIFT,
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

const minus = (a, b) => a.map((v, k) => v - b[k])
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

test('ground normals are unit vectors that point up and lie across the ground around each vertex', () => {
  const tile = tileWith()
  const { ground } = tileGeometry(tile, toSessionFor(worldWith(tile)), INDEX.baseHeight)
  const side = 32 * GROUND_SUB + 1
  assert.equal(ground.nrm?.length, ground.pos.length, 'satu normal per verteks')
  let worst = 0
  let steepest = 0
  for (let j = 1; j < side - 1; j += 3) {
    for (let i = 1; i < side - 1; i += 3) {
      const v = j * side + i
      const n = vertex({ pos: ground.nrm }, v)
      near(Math.hypot(...n), 1, 1e-5, 'normal satuan')
      assert.ok(n[1] > 0, `normal ${v} ke atas`)
      const east = minus(vertex(ground, v + 1), vertex(ground, v - 1))
      const south = minus(vertex(ground, v + side), vertex(ground, v - side))
      for (const e of [east, south]) {
        worst = Math.max(worst, Math.abs(dot(n, e)) / Math.hypot(...e))
        steepest = Math.max(steepest, Math.abs(e[1]) / Math.hypot(...e))
      }
    }
  }
  assert.ok(steepest > 0.05, `tanah uji cukup miring (${steepest}), jadi normal tegak lurus ke atas tertangkap`)
  assert.ok(worst < 0.005, `normal tegak lurus tanah di sekitarnya (cos terbesar ${worst})`)
})

test('tile geometry can be built in small steps: the ground first, then one step per road', () => {
  for (const ways of [[], [TWO_WAY], [TWO_WAY, ONE_WAY, ONE_LANE, WIDE]]) {
    const tile = tileWith(...ways)
    const toSession = toSessionFor(worldWith(tile))
    const steps = tileGeometrySteps(tile, toSession, INDEX.baseHeight)
    let pauses = 0
    let step = steps.next()
    while (!step.done) {
      pauses++
      step = steps.next()
    }
    assert.ok(pauses >= tile.roads.length + 1, `${tile.roads.length} jalan: ${pauses} jeda`)
    assert.deepEqual(step.value, tileGeometry(tile, toSession, INDEX.baseHeight), 'hasil sama dengan sekali jalan')
  }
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

/** Semua segitiga aspal atau garis dari tiap lapisan lebar jalan, digabung jadi satu penyangga. */
function merged(layers, kind) {
  const pos = []
  const idx = []
  for (const layer of layers) {
    const base = pos.length / 3
    pos.push(...layer[kind].pos)
    for (const i of layer[kind].idx) idx.push(base + i)
  }
  return { pos, idx }
}

/** Meter lokal petak (x timur, z selatan dari pojok barat-laut) untuk titik sesi. */
const localOf = (world, x, z) => FRAME.toXZ(world.session.toLonLat([x, z]))

/** Tinggi mesh tanah yang digambar (segitiga kisi GROUND_SUB) di titik sesi, dari penyangga tanah. */
function groundMeshAt(world, ground, x, z) {
  const n = 32 * GROUND_SUB
  const side = n + 1
  const [lx, lz] = localOf(world, x, z)
  const u = Math.min(Math.max((lx / FRAME.w) * n, 0), n)
  const v = Math.min(Math.max((lz / FRAME.h) * n, 0), n)
  const i = Math.min(Math.floor(u), n - 1)
  const j = Math.min(Math.floor(v), n - 1)
  const fu = u - i
  const fv = v - j
  const y = (ii, jj) => ground.pos[(jj * side + ii) * 3 + 1]
  return fu + fv <= 1
    ? y(i, j) + fu * (y(i + 1, j) - y(i, j)) + fv * (y(i, j + 1) - y(i, j))
    : y(i + 1, j + 1) + (1 - fu) * (y(i, j + 1) - y(i + 1, j + 1)) + (1 - fv) * (y(i + 1, j) - y(i + 1, j + 1))
}

/** Titik di tiap segitiga (pojok, tengah, dan beberapa titik barisentrik). */
function* samplePoints(buf) {
  const B = [[1, 0], [0, 1], [0, 0], [1 / 3, 1 / 3], [0.6, 0.2], [0.2, 0.6], [0.1, 0.1]]
  for (let t = 0; t < buf.idx.length; t += 3) {
    const a = vertex(buf, buf.idx[t])
    const b = vertex(buf, buf.idx[t + 1])
    const c = vertex(buf, buf.idx[t + 2])
    for (const [s, r] of B) {
      const q = 1 - s - r
      yield [0, 1, 2].map((k) => a[k] * q + b[k] * s + c[k] * r)
    }
  }
}

/** Luas total segitiga penyangga di bidang xz, m². */
function areaOf(buf) {
  let sum = 0
  for (let t = 0; t < buf.idx.length; t += 3) {
    const [ax, , az] = vertex(buf, buf.idx[t])
    const [bx, , bz] = vertex(buf, buf.idx[t + 1])
    const [cx, , cz] = vertex(buf, buf.idx[t + 2])
    sum += Math.abs((bz - az) * (cx - ax) - (bx - ax) * (cz - az)) / 2
  }
  return sum
}

test('road lifts are small and the same for every width: asphalt ≤ 6 cm, lines a few mm above it', () => {
  assert.ok(ASPHALT_LIFT > 0.02 && ASPHALT_LIFT <= 0.06, `lift aspal ${ASPHALT_LIFT}`)
  const gap = LINE_LIFT - ASPHALT_LIFT
  assert.ok(gap >= 0.002 && gap <= 0.01, `garis ${gap} m di atas aspal`)
})

test('asphalt and lines are draped on the drawn ground: a fixed lift at every vertex and inside every triangle', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  const world = worldWith(tile)
  const { ground, layers } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
  for (const [kind, lift] of [['asphalt', ASPHALT_LIFT], ['lines', LINE_LIFT]]) {
    let worst = 0
    let checked = 0
    for (const [x, y, z] of samplePoints(merged(layers, kind))) {
      worst = Math.max(worst, Math.abs(y - groundMeshAt(world, ground, x, z) - lift))
      checked++
    }
    assert.ok(checked > 1000, `${kind}: cukup titik diperiksa (${checked})`)
    assert.ok(worst < 2e-3, `${kind}: simpangan terbesar dari tanah + ${lift} m adalah ${worst} m`)
  }
})

test('road normals point up and lie across their own triangle, so roads are lit like the ground', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  const { layers } = tileGeometry(tile, toSessionFor(worldWith(tile)), INDEX.baseHeight)
  for (const kind of ['asphalt', 'lines']) {
    const buf = merged(layers, kind)
    const nrm = layers.flatMap((l) => [...l[kind].nrm])
    assert.equal(nrm.length, buf.pos.length, `${kind}: satu normal per verteks`)
    let worst = 0
    for (let t = 0; t < buf.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => vertex(buf, buf.idx[t + k]))
      for (const v of [buf.idx[t], buf.idx[t + 1], buf.idx[t + 2]]) {
        const n = [nrm[3 * v], nrm[3 * v + 1], nrm[3 * v + 2]]
        near(Math.hypot(...n), 1, 1e-5, `${kind}: normal satuan`)
        assert.ok(n[1] > 0, `${kind}: normal ke atas`)
        for (const e of [b, c]) {
          const len = Math.hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2])
          if (len > 0.05) worst = Math.max(worst, Math.abs(n[0] * (e[0] - a[0]) + n[1] * (e[1] - a[1]) + n[2] * (e[2] - a[2])) / len)
        }
      }
    }
    assert.ok(worst < 1e-3, `${kind}: normal tegak lurus segitiganya (cos terbesar ${worst})`)
  }
})

test('asphalt covers the road width and stops exactly at its own tile edges', () => {
  const tile = tileWith(TWO_WAY)
  const world = worldWith(tile)
  const asphalt = merged(tileGeometry(tile, toSessionFor(world), INDEX.baseHeight).layers, 'asphalt')
  const half = tile.roads[0].width / 2
  const zc = FRAME.h * 0.2
  const local = Array.from({ length: vertexCount(asphalt) }, (_, i) => vertex(asphalt, i))
    .map(([x, , z]) => localOf(world, x, z))
  assert.ok(local.length > 50)
  for (const [lx, lz] of local) {
    assert.ok(lx >= -1e-3 && lx <= FRAME.w + 1e-3, `x lokal ${lx} di dalam petak`)
    assert.ok(Math.abs(lz - zc) <= half + 0.02, `z lokal ${lz} di dalam lebar jalan`)
  }
  near(Math.min(...local.map(([lx]) => lx)), 0, 1e-3, 'aspal sampai tepi barat')
  near(Math.max(...local.map(([lx]) => lx)), FRAME.w, 1e-3, 'aspal sampai tepi timur')
  near(Math.min(...local.map(([, lz]) => lz)), zc - half, 0.02, 'tepi utara aspal')
  near(Math.max(...local.map(([, lz]) => lz)), zc + half, 0.02, 'tepi selatan aspal')
  assertFacesUp(asphalt, 'aspal')
})

test('a road crossing the tile edge at an angle is paved right up to the seam, with no wedge missing', () => {
  const SLANT = way(5, { highway: 'residential', lanes: '2' }, [lonLatIn(-0.03, 0.3), lonLatIn(0.2, 0.6)])
  const tile = tileWith(SLANT)
  const world = worldWith(tile)
  const asphalt = merged(tileGeometry(tile, toSessionFor(world), INDEX.baseHeight).layers, 'asphalt')
  const [road] = tile.roads
  const [x0, z0, x1, z1] = road.pts
  const across = Math.abs(x1 - x0) / Math.hypot(x1 - x0, z1 - z0)   // cos sudut jalan dengan normal tepi barat
  const onSeam = Array.from({ length: vertexCount(asphalt) }, (_, i) => vertex(asphalt, i))
    .map(([x, , z]) => localOf(world, x, z))
    .filter(([lx]) => Math.abs(lx) < 1e-3)
    .map(([, lz]) => lz)
  assert.ok(onSeam.length >= 2, 'ada verteks tepat di tepi barat')
  near(Math.max(...onSeam) - Math.min(...onSeam), road.width / across, 0.02, 'potongan aspal di tepi = lebar / cos sudut')
})

test('edge lines are 0.12 m wide, 0.2 m inside the asphalt edge', () => {
  const tile = tileWith(ONE_WAY)
  const world = worldWith(tile)
  const lines = merged(tileGeometry(tile, toSessionFor(world), INDEX.baseHeight).layers, 'lines')
  const half = tile.roads[0].width / 2
  const roadZ = tile.roads[0].pts.filter((_, k) => k % 2 === 1)   // titik jalan dibulatkan di paket
  const zc = roadZ.reduce((a, b) => a + b, 0) / roadZ.length
  assert.ok(Math.max(...roadZ) - Math.min(...roadZ) < 1e-3, 'fixture: jalan lurus timur-barat')
  const offsets = Array.from({ length: vertexCount(lines) }, (_, i) => vertex(lines, i))
    .map(([x, , z]) => Math.abs(localOf(world, x, z)[1] - zc))
  const inner = half - EDGE_LINE_INSET - EDGE_LINE_W / 2
  const outer = half - EDGE_LINE_INSET + EDGE_LINE_W / 2
  for (const d of offsets) assert.ok(d >= inner - 2e-3 && d <= outer + 2e-3, `garis ${d} m dari tengah`)
  near(Math.min(...offsets), inner, 2e-3, 'sisi dalam garis tepi')
  near(Math.max(...offsets), outer, 2e-3, 'sisi luar garis tepi')
})

test('centre dashes only on two-way roads with 2 or more lanes', () => {
  const world = new RealWorld(INDEX)
  const linesOf = (w) => {
    const tile = tileWith(w)
    return { tile, lines: merged(tileGeometry(tile, toSessionFor(world), INDEX.baseHeight).layers, 'lines') }
  }
  const twoWay = linesOf(TWO_WAY)
  const oneWay = linesOf(ONE_WAY)
  const oneLane = linesOf(ONE_LANE)
  assert.equal(oneWay.tile.roads[0].oneway, true)
  assert.equal(oneLane.tile.roads[0].lanes, 1)
  const edgeArea = 2 * EDGE_LINE_W * FRAME.w   // dua garis tepi sepanjang petak
  near(areaOf(oneWay.lines), edgeArea, edgeArea * 0.01, 'jalan satu arah: garis tepi saja')
  near(areaOf(oneLane.lines), edgeArea, edgeArea * 0.01, 'jalan satu lajur: garis tepi saja')
  const dashArea = (CENTRE_LINE_W * FRAME.w * DASH_ON) / (DASH_ON + DASH_OFF)
  near(areaOf(twoWay.lines) - edgeArea, dashArea, dashArea * 0.1, 'jalan dua arah 2 lajur: ada garis tengah')
  assertFacesUp(twoWay.lines, 'garis')
})

test('roads are drawn in width layers, and a wider road paints over a narrower one at a crossing', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  const world = worldWith(tile)
  const { layers } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
  const narrow = tile.roads.find((r) => r.width !== 9).width
  assert.deepEqual(layers.map((l) => l.width), [widthClass(narrow), widthClass(9)], 'lapisan urut dari yang sempit')
  for (const layer of layers) {
    assertFacesUp(layer.asphalt, `aspal ${layer.width} m`)
    assertFacesUp(layer.lines, `garis ${layer.width} m`)
  }
  assert.equal(widthClass(4.5), widthClass(5), 'lebar yang hampir sama satu kelas')
  assert.ok(widthClass(30) > widthClass(2))
  // Satu draw call: aspal sempit, garis sempit, lalu aspal lebar menutup keduanya, lalu garis lebar.
  const COLORS = { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1] }
  const draw = roadDrawBuffer(layers, COLORS)
  const wide = widthClass(9)
  assert.deepEqual(draw.parts.map((p) => [p.width, p.kind]),
    [[widthClass(narrow), 'asphalt'], [widthClass(narrow), 'lines'], [wide, 'asphalt'], [wide, 'lines']])
  let at = 0
  for (const part of draw.parts) {
    assert.equal(part.start, at, 'bagian berurutan tanpa celah')
    const src = layers.find((l) => l.width === part.width)[part.kind]
    assert.equal(part.count, src.idx.length)
    for (let t = 0; t < part.count; t++) {
      const v = draw.idx[part.start + t]
      assert.deepEqual(vertex(draw, v), vertex(src, src.idx[t]), `${part.kind} ${part.width} m segitiga ${t}`)
      assert.deepEqual(vertex({ pos: draw.nrm }, v), vertex({ pos: src.nrm }, src.idx[t]), 'normal ikut')
      assert.deepEqual([...draw.col.subarray(v * 3, v * 3 + 3)], COLORS[part.kind])
    }
    at += part.count
  }
  assert.equal(at, draw.idx.length)
})

// --- Garis rute (Task 10) ----------------------------------------------------------------

// Rute L dalam lon/lat: masuk dari margin barat di z = 0.35 h, belok ke selatan di x = 0.4 w, keluar
// lewat tepi selatan. Di dalam petak panjangnya 0.4 w + 0.65 h.
const ROUTE_LL = [lonLatIn(-0.1, 0.35), lonLatIn(0.4, 0.35), lonLatIn(0.4, 1.1)]
const ROUTE_IN_TILE_M = 0.4 * FRAME.w + 0.65 * FRAME.h

test('the route is a 0.25 m ribbon along the route, a hair above the road lines, only inside its own tile', () => {
  const tile = tileWith(TWO_WAY)
  const world = worldWith(tile)
  const { ground, route } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight, ROUTE_LL)
  assert.ok(route && route.idx.length > 0, 'ada pita rute')
  assert.equal(ROUTE_LINE_W, 0.25)
  const above = ROUTE_LIFT - LINE_LIFT
  assert.ok(above >= 0.001 - 1e-12 && above <= 0.002 + 1e-12, `rute ${above} m di atas garis putih`)
  const local = Array.from({ length: vertexCount(route) }, (_, i) => vertex(route, i)).map(([x, , z]) => localOf(world, x, z))
  for (const [lx, lz] of local) {
    assert.ok(lx >= -1e-3 && lx <= FRAME.w + 1e-3 && lz >= -1e-3 && lz <= FRAME.h + 1e-3, `verteks ${lx}, ${lz} di dalam petak`)
    // Jarak ke kedua kaki rute; pojok luar belokan 90° ada di ½ lebar · √2 dari pojok rute.
    const fromLeg1 = Math.hypot(lz - 0.35 * FRAME.h, Math.max(0, lx - 0.4 * FRAME.w))
    const fromLeg2 = Math.hypot(lx - 0.4 * FRAME.w, Math.max(0, 0.35 * FRAME.h - lz))
    assert.ok(Math.min(fromLeg1, fromLeg2) <= (ROUTE_LINE_W / 2) * Math.SQRT2 + 1e-3, `verteks ${lx}, ${lz} dekat garis rute`)
  }
  near(areaOf(route), ROUTE_IN_TILE_M * ROUTE_LINE_W, 0.02 * ROUTE_IN_TILE_M * ROUTE_LINE_W, 'luas = panjang di petak × 0.25 m')
  let worst = 0
  for (const [x, y, z] of samplePoints(route)) worst = Math.max(worst, Math.abs(y - groundMeshAt(world, ground, x, z) - ROUTE_LIFT))
  assert.ok(worst < 2e-3, `rute menempel di tanah + ${ROUTE_LIFT} m (simpangan ${worst} m)`)
  assertFacesUp(route, 'rute')
})

test('no route, or a route that misses the tile, gives no route ribbon', () => {
  const tile = tileWith(TWO_WAY)
  const toSession = toSessionFor(worldWith(tile))
  assert.equal(tileGeometry(tile, toSession, INDEX.baseHeight).route, null)
  const elsewhere = [lonLatIn(2, 2), lonLatIn(3, 2)]
  assert.equal(tileGeometry(tile, toSession, INDEX.baseHeight, elsewhere).route, null)
})

test('the route ribbon is built in small steps too: one step per ROUTE_CHUNK_M of route at most', () => {
  const tile = tileWith(TWO_WAY)
  const toSession = toSessionFor(worldWith(tile))
  const pauses = (route) => {
    const steps = tileGeometrySteps(tile, toSession, INDEX.baseHeight, route)
    let n = 0
    let step = steps.next()
    while (!step.done) {
      n++
      step = steps.next()
    }
    return { n, value: step.value }
  }
  const without = pauses(null)
  const withRoute = pauses(ROUTE_LL)
  assert.ok(ROUTE_CHUNK_M > 0 && ROUTE_CHUNK_M <= 200, `potong ${ROUTE_CHUNK_M} m`)
  assert.ok(withRoute.n - without.n >= Math.ceil(ROUTE_IN_TILE_M / ROUTE_CHUNK_M),
    `${withRoute.n - without.n} jeda untuk ${ROUTE_IN_TILE_M.toFixed(0)} m rute`)
  assert.deepEqual(withRoute.value, tileGeometry(tile, toSession, INDEX.baseHeight, ROUTE_LL), 'hasil sama dengan sekali jalan')
})

test('roadDrawBuffer draws the route last, in its own colour, in the same buffer', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  const { layers, route } = tileGeometry(tile, toSessionFor(worldWith(tile)), INDEX.baseHeight, ROUTE_LL)
  const COLORS = { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1], route: [0.5, 0.375, 0.0625] }   // tepat di Float32
  const draw = roadDrawBuffer(layers, COLORS, route)
  const last = draw.parts.at(-1)
  assert.equal(last.kind, 'route')
  assert.equal(last.start + last.count, draw.idx.length, 'segitiga rute paling akhir')
  assert.equal(last.count, route.idx.length)
  for (let t = 0; t < last.count; t++) {
    const v = draw.idx[last.start + t]
    assert.deepEqual(vertex(draw, v), vertex(route, route.idx[t]))
    assert.deepEqual([...draw.col.subarray(v * 3, v * 3 + 3)], COLORS.route)
  }
  assert.deepEqual(roadDrawBuffer(layers, COLORS, null).parts.map((p) => p.kind), draw.parts.slice(0, -1).map((p) => p.kind),
    'tanpa rute sama seperti sebelumnya')
})

// Fix round 1 (QA observation a): garis tengah putus-putus tetap tampak di atas garis rute.
test('centre dashes under the route are drawn again on top of it, in white, on the route only', () => {
  const tile = tileWith(TWO_WAY, WIDE)
  const world = worldWith(tile)
  const along = [lonLatIn(-0.1, 0.2), lonLatIn(1.1, 0.2)]   // rute tepat di garis tengah TWO_WAY
  const { ground, layers, route, routeDashes } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight, along)
  assert.ok(route && routeDashes && routeDashes.idx.length > 0, 'ada garis putus-putus di atas rute')
  assert.ok(ROUTE_DASH_LIFT > ROUTE_LIFT && ROUTE_DASH_LIFT - ROUTE_LIFT <= 0.002, `lift ${ROUTE_DASH_LIFT}`)
  const zc = FRAME.h * 0.2
  for (let i = 0; i < vertexCount(routeDashes); i++) {
    const [x, , z] = vertex(routeDashes, i)
    const [, lz] = localOf(world, x, z)
    assert.ok(Math.abs(lz - zc) <= CENTRE_LINE_W / 2 + 0.02, `verteks ${lz} di garis tengah TWO_WAY, bukan di WIDE`)
  }
  // Sama luasnya dengan garis tengah TWO_WAY sendiri: garis TWO_WAY dikurangi dua garis tepi selebar petak.
  const own = layers.find((l) => l.width === widthClass(tile.roads[0].width))
  const dashArea = areaOf(own.lines) - 2 * FRAME.w * EDGE_LINE_W
  near(areaOf(routeDashes), dashArea, 0.03 * dashArea, 'semua garis tengah di bawah rute')
  let worst = 0
  for (const [x, y, z] of samplePoints(routeDashes)) worst = Math.max(worst, Math.abs(y - groundMeshAt(world, ground, x, z) - ROUTE_DASH_LIFT))
  assert.ok(worst < 2e-3, `menempel di tanah + ${ROUTE_DASH_LIFT} m (simpangan ${worst} m)`)
  assertFacesUp(routeDashes, 'garis tengah di atas rute')

  const COLORS = { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1], route: [0.5, 0.375, 0.0625] }
  const draw = roadDrawBuffer(layers, COLORS, route, routeDashes)
  assert.deepEqual(draw.parts.slice(-2).map((p) => p.kind), ['route', 'route-dashes'], 'rute, lalu garis tengah di atasnya')
  const last = draw.parts.at(-1)
  assert.equal(last.start + last.count, draw.idx.length)
  const v = draw.idx[last.start]
  assert.deepEqual([...draw.col.subarray(v * 3, v * 3 + 3)], COLORS.lines, 'putih seperti garis jalan')
})

test('a route across the centre line, not along it, draws no dashes on top', () => {
  const tile = tileWith(TWO_WAY)
  // Sisir: rute memotong TWO_WAY tegak lurus tiap 2 m sepanjang 20 m (lebih dari dua periode garis
  // putus-putus 9 m), jadi pasti memotong garis tengah; sambungannya 6 m dari jalan.
  const x0 = FRAME.w * 0.3, zc = FRAME.h * 0.2
  const across = []
  for (let i = 0; i <= 10; i++) {
    const ends = [zc - 6, zc + 6]
    for (const z of i % 2 ? ends.reverse() : ends) across.push(FRAME.toLonLat([x0 + 2 * i, z]))
  }
  const { route, routeDashes } = tileGeometry(tile, toSessionFor(worldWith(tile)), INDEX.baseHeight, across)
  assert.ok(route, 'ada rute')
  assert.equal(routeDashes, null)
  assert.equal(tileGeometry(tile, toSessionFor(worldWith(tile)), INDEX.baseHeight).routeDashes, null, 'tanpa rute')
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

// --- Sambungan way dan tikungan tajam (sprint 2, Task 3) ------------------------------------
// Jalan sintetis langsung dalam meter lokal petak, di tanah petak uji yang sama.

const localTile = (...roads) => ({ ...tileWith(), roads })
const localRoad = (width, pts, over = {}) => ({ width, lanes: 2, oneway: false, pts, ...over })
const deg = (d) => (d * Math.PI) / 180
const round1 = (v) => Math.round(v * 10) / 10

/** Titik datar dari `from` sepanjang arah heading (rad, maju = (sin h, cos h)) sejauh length m, tiap step m. */
function leg([x, z], heading, length, step = 4) {
  const pts = []
  for (let s = 0; s <= length + 1e-9; s += step) pts.push(round1(x + Math.sin(heading) * s), round1(z + Math.cos(heading) * s))
  return pts
}
const reversePts = (pts) => {
  const out = []
  for (let k = pts.length - 2; k >= 0; k -= 2) out.push(pts[k], pts[k + 1])
  return out
}
/** Jalan yang berakhir di `at` sambil menuju arah heading: dimulai length m di belakangnya. */
const legInto = (at, heading, length) => reversePts(leg(at, heading + Math.PI, length))

/** Titik lokal (lx, lz) di dalam salah satu segitiga penyangga, di bidang xz sesi. Tepi ikut, dengan
 *  toleransi 1 mm: proyeksi lon/lat membuat titik di tepi lokal meleset ~1e-6 m dari tepi di sesi. */
function onTriangles(buf, toSession, lx, lz) {
  const [x, z] = toSession(lx, lz)
  const side = (ax, az, bx, bz) => ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / (Math.hypot(bx - ax, bz - az) || 1)
  const tol = 1e-3
  for (let t = 0; t < buf.idx.length; t += 3) {
    const [ax, , az] = vertex(buf, buf.idx[t])
    const [bx, , bz] = vertex(buf, buf.idx[t + 1])
    const [cx, , cz] = vertex(buf, buf.idx[t + 2])
    const d = [side(ax, az, bx, bz), side(bx, bz, cx, cz), side(cx, cz, ax, az)]
    if (d.every((v) => v >= -tol) || d.every((v) => v <= tol)) return true
  }
  return false
}

/** Titik pada lingkaran berjari-jari r di sekitar (cx, cz) yang tidak tertutup aspal. */
function uncoveredOnCircle(tile, [cx, cz], r, n = 72) {
  const toSession = toSessionFor(worldWith(tile))
  const asphalt = merged(tileGeometry(tile, toSession, INDEX.baseHeight).layers, 'asphalt')
  const missing = []
  for (let i = 0; i < n; i++) {
    const p = [cx + r * Math.sin((2 * Math.PI * i) / n), cz + r * Math.cos((2 * Math.PI * i) / n)]
    if (!onTriangles(asphalt, toSession, ...p)) missing.push(p.map((v) => +v.toFixed(2)))
  }
  return missing
}

test('two 7 m ways joined at a 30° bend leave no wedge: a 3 m circle round the join is all asphalt', () => {
  const J = [100, 100]
  for (const turn of [30, -30]) {
    const a = localRoad(7, legInto(J, 0, 40))
    const b = localRoad(7, leg(J, deg(turn), 40))
    for (const r of [1, 2, 3]) assert.deepEqual(uncoveredOnCircle(localTile(a, b), J, r), [], `belok ${turn}°, lingkaran ${r} m`)
    assert.deepEqual(uncoveredOnCircle(localTile(b, a), J, 3), [], `belok ${turn}°, urutan jalan dibalik`)
  }
})

test('a 7 m way joined to a 5 m way at a 30° bend leaves no gap: a 2.5 m circle round the join is all asphalt', () => {
  const J = [100, 100]
  for (const [w1, w2] of [[7, 5], [5, 7]]) {
    for (const turn of [30, -30]) {
      const a = localRoad(w1, legInto(J, 0, 40))
      const b = localRoad(w2, leg(J, deg(turn), 40))
      assert.deepEqual(uncoveredOnCircle(localTile(a, b), J, 2.5), [], `${w1} m lalu ${w2} m, belok ${turn}°`)
    }
  }
})

test('a closed way is mitred at its closing point: a 3 m circle round it is all asphalt', () => {
  const corners = Array.from({ length: 9 }, (_, i) => [300 + 20 * Math.sin(deg(45 * i)), 300 + 20 * Math.cos(deg(45 * i))])
  const pts = []
  for (let i = 0; i < 8; i++) {
    const [ax, az] = corners[i]
    const [bx, bz] = corners[i + 1]
    for (let s = i === 0 ? 0 : 1; s <= 4; s++) pts.push(round1(ax + ((bx - ax) * s) / 4), round1(az + ((bz - az) * s) / 4))
  }
  pts.splice(-2, 2, pts[0], pts[1])
  assert.deepEqual(uncoveredOnCircle(localTile(localRoad(7, pts)), [pts[0], pts[1]], 3), [])
})

test('Dago road 76 (a closed turning loop at node 2859:1000) is mitred at its closing point', async () => {
  const { openPack } = await import('../src/map-pack.js')
  const { readFileSync } = await import('node:fs')
  const pack = openPack(new Uint8Array(readFileSync(new URL('../assets/maps/dago.peta.zip', import.meta.url))), 'dago.peta.zip')
  const key = '16/52359/34021'
  const tile = pack.tiles.get(key)
  const loop = tile.roads[76]
  assert.deepEqual([loop.pts[0], loop.pts[1]], [loop.pts.at(-2), loop.pts.at(-1)], 'fixture: jalan tertutup')
  const world = new RealWorld(pack.index)
  world.addTile(tile)
  const toSession = tileToSession(tileFrame(key), (p) => world.toSession(p))
  const asphalt = merged(tileGeometry({ ...tile, roads: [loop] }, toSession, pack.index.baseHeight).layers, 'asphalt')
  const missing = []
  for (let i = 0; i < 72; i++) {
    const p = [loop.pts[0] + 3 * Math.sin((2 * Math.PI * i) / 72), loop.pts[1] + 3 * Math.cos((2 * Math.PI * i) / 72)]
    if (!onTriangles(asphalt, toSession, ...p)) missing.push(p.map((v) => +v.toFixed(2)))
  }
  assert.deepEqual(missing, [])
})

/** Segitiga penyangga yang menghadap ke atas dan ke bawah (y dari (b − a) × (c − a) di xz sesi). */
function facing(buf) {
  let up = 0
  let down = 0
  for (let t = 0; t < buf.idx.length; t += 3) {
    const [ax, , az] = vertex(buf, buf.idx[t])
    const [bx, , bz] = vertex(buf, buf.idx[t + 1])
    const [cx, , cz] = vertex(buf, buf.idx[t + 2])
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
    if (ny > 0) up++
    else if (ny < 0) down++
  }
  return { up, down }
}

test('a 150° hairpin on a 7 m road with points every 4 m folds no triangle', () => {
  const A = [200, 200]
  const oneApex = [...legInto(A, 0, 40), ...leg(A, deg(150), 40).slice(2)]
  const B = [round1(200 + 4 * Math.sin(deg(75))), round1(200 + 4 * Math.cos(deg(75)))]
  const twoApex = [...legInto(A, 0, 40), ...B, ...leg(B, deg(150), 40).slice(2)]
  const straight = facing(merged(tileGeometry(localTile(localRoad(7, leg([100, 400], deg(90), 84))), toSessionFor(worldWith(localTile())),
    INDEX.baseHeight).layers, 'asphalt'))
  for (const [label, pts] of [['satu puncak', oneApex], ['dua puncak', twoApex]]) {
    const tile = localTile(localRoad(7, pts))
    const toSession = toSessionFor(worldWith(tile))
    const asphalt = merged(tileGeometry(tile, toSession, INDEX.baseHeight).layers, 'asphalt')
    const { up, down } = facing(asphalt)
    assert.equal(down, 0, `${label}: ${down} segitiga menghadap ke bawah`)
    assert.equal(Math.min(up, down), 0, `${label}: segitiga berbalik terhadap mayoritas`)
    assert.ok(up + down <= 2 * (straight.up + straight.down), `${label}: ${up + down} segitiga, jalan lurus ${straight.up + straight.down}`)
    // Garis tengah dan 1 m di kedua sisinya tetap aspal: penjepit lipatan tidak membuka lubang.
    const holes = []
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const [ax, az, bx, bz] = pts.slice(k, k + 4)
      const len = Math.hypot(bx - ax, bz - az)
      const [nx, nz] = [-(bz - az) / len, (bx - ax) / len]
      for (const t of [0.25, 0.5, 0.75]) {
        for (const side of [-1, 0, 1]) {
          const p = [ax + (bx - ax) * t + nx * side, az + (bz - az) * t + nz * side]
          if (!onTriangles(asphalt, toSession, ...p)) holes.push(p.map((v) => +v.toFixed(2)))
        }
      }
    }
    assert.deepEqual(holes, [], `${label}: lubang di dekat garis tengah`)
  }
})
