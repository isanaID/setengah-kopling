// Simpang di geometri petak (sprint 2, Task 4): pita jalan dan marka berhenti di mulut simpang,
// permukaan simpang digambar dari cincin inti, kerb jadi garis tepi, simpang di tepi petak digambar
// kedua petak, dan garis rute tetap utuh di dalam simpang. Dipisah dari tile-geometry.test.js supaya
// tiap berkas ≤ 800 baris; penyiapan petaknya disalin dari sana.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tileGeometry, tileGeometrySteps, tileToSession, roadDrawBuffer, EDGE_LINE_INSET } from '../src/tile-geometry.js'
import { tileJunctions } from '../src/tile-junctions.js'
import { RealWorld } from '../src/real-world.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat, MOUTH_OVERLAP_M } from '../vendor/peta-inti/index.js'

const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(BANDUNG.x)
const TY = Math.floor(BANDUNG.y)
const KEY = tileKey(16, TX, TY)
const KEY_B = tileKey(16, TX + 1, TY)       // tetangga timur
const FRAME = tileFrame(KEY)
const FRAME_B = tileFrame(KEY_B)
const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
/** Tanah miring ke timur plus gelombang utara-selatan, supaya bilinear tidak datar. */
const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)
const lonLatIn = (fx, fz) => FRAME.toLonLat([FRAME.w * fx, FRAME.h * fz])

const emptyTile = (key) => buildTile(key, { roadsJson: { elements: [] }, sampleAt })
const INDEX = makeIndex({
  name: 'Uji simpang', route: [lonLatIn(0.3, 0.3), lonLatIn(0.7, 0.7)], a: lonLatIn(0.3, 0.3), b: lonLatIn(0.7, 0.7),
  lengthM: 500, tiles: [KEY, KEY_B], baseHeight: 700,
})
const worldWith = (tile) => {
  const w = new RealWorld(INDEX)
  w.addTile(tile)
  return w
}
const toSessionFor = (w, frame = FRAME) => tileToSession(frame, (lonLat) => w.toSession(lonLat))
const vertex = ({ pos }, i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]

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

const BLANK = emptyTile(KEY)
const localTile = (...roads) => ({ ...BLANK, roads })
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
/** Jalan yang lewat `at` ke arah heading, half m di tiap sisi, dengan titik tepat di `at`. */
const through = (at, heading, half) => [...reversePts(leg(at, heading + Math.PI, half)), ...leg(at, heading, half).slice(2)]

/** Titik lokal (lx, lz) di dalam salah satu segitiga penyangga, di bidang xz sesi; tepi ikut (1 mm). */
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

function insideRing(ring, x, z) {
  let inside = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

function distToRing(ring, x, z) {
  let best = Infinity
  for (let i = 0; i < ring.length; i += 2) {
    const [ax, az] = [ring[i], ring[i + 1]]
    const [bx, bz] = [ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]]
    const dx = bx - ax, dz = bz - az
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t))
  }
  return best
}

/** Di dalam cincin yang dikecilkan d m. */
const insideShrunk = (ring, x, z, d) => insideRing(ring, x, z) && distToRing(ring, x, z) > d

/** Titik berat tiap segitiga penyangga, dalam meter lokal petak. */
function* centroids(buf, world, frame = FRAME) {
  for (let t = 0; t < buf.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => vertex(buf, buf.idx[t + k]))
    yield frame.toXZ(world.session.toLonLat([(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3]))
  }
}

/** Simpul simpang petak itu (satu-satunya yang berjenis 'junction') dan bentuknya dari inti. */
function junctionOf(tile) {
  const { graph, shapes } = tileJunctions(tile)
  const nodes = graph.nodes.filter((n) => n.kind === 'junction')
  assert.equal(nodes.length, 1, 'fixture: satu simpang')
  return { node: nodes[0], ...shapes.get(nodes[0].id) }
}

// Simpang + : dua jalan 7 m dua arah 2 lajur melintas di (300, 300), titik tiap 4 m, 60 m tiap sisi.
// Simpang T : jalan tembus timur-barat, cabang mulai di simpul ke selatan.
const C = [300, 300]
const PLUS = () => localTile(localRoad(7, through(C, deg(90), 60)), localRoad(7, through(C, 0, 60)))
const TEE = () => localTile(localRoad(7, through(C, deg(90), 60)), localRoad(7, leg(C, 0, 60)))

for (const [label, make] of [['+', PLUS], ['T', TEE]]) {
  test(`${label} junction: no centre dash or edge line of the roads lies inside the junction ring`, () => {
    const tile = make()
    const world = worldWith(tile)
    const { layers } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
    const { ring } = junctionOf(tile)
    const inside = [...centroids(merged(layers, 'lines'), world)].filter(([x, z]) => insideShrunk(ring, x, z, 0.1))
    assert.deepEqual(inside.map((p) => p.map((v) => +v.toFixed(2))), [], 'titik berat segitiga garis di dalam cincin')
  })

  test(`${label} junction: each road ribbon reaches at most MOUTH_OVERLAP_M + 0.05 m into the ring, and leaves no gap`, () => {
    const tile = make()
    const world = worldWith(tile)
    const toSession = toSessionFor(world)
    const asphalt = merged(tileGeometry(tile, toSession, INDEX.baseHeight).layers, 'asphalt')
    const { node, mouths } = junctionOf(tile)
    const deep = []
    const gaps = []
    node.arms.forEach((arm, i) => {
      const [fx, fz] = [Math.sin(arm.heading), Math.cos(arm.heading)]
      const at = (s, lat) => [node.x + fx * s + fz * lat, node.z + fz * s - fx * lat]   // kiri = (cos h, −sin h)
      for (const lat of [-3, 0, 3]) {
        for (let s = 0.25; s <= mouths[i] - MOUTH_OVERLAP_M - 0.05 - 0.1 + 1e-9; s += 0.25) {
          if (onTriangles(asphalt, toSession, ...at(s, lat))) deep.push([i, s, lat])
        }
        for (let s = mouths[i] - MOUTH_OVERLAP_M + 0.05; s <= mouths[i] + 3; s += 0.25) {
          if (!onTriangles(asphalt, toSession, ...at(s, lat))) gaps.push([i, +s.toFixed(2), lat])
        }
      }
    })
    assert.deepEqual(deep, [], `pita masuk lebih dari ${MOUTH_OVERLAP_M + 0.05} m ke dalam cincin [lengan, s, lateral]`)
    assert.deepEqual(gaps, [], 'pita berhenti sebelum cincin [lengan, s, lateral]')
  })
}

test('+ junction: the junction asphalt covers the whole ring, and its kerbs are edge lines that meet the road edge lines', () => {
  const tile = PLUS()
  const world = worldWith(tile)
  const toSession = toSessionFor(world)
  const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
  assert.ok(geo.junctions?.asphalt?.idx.length > 0, 'tileGeometry memberi aspal simpang')
  const { node, ring, mouths } = junctionOf(tile)
  const xs = ring.filter((_, k) => k % 2 === 0)
  const zs = ring.filter((_, k) => k % 2 === 1)
  const bare = []
  let checked = 0
  for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x += 0.5) {
    for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z += 0.5) {
      if (!insideRing(ring, x, z)) continue
      checked++
      if (!onTriangles(geo.junctions.asphalt, toSession, x, z)) bare.push([x, z])
    }
  }
  assert.ok(checked > 200, `cukup titik diperiksa (${checked})`)
  assert.deepEqual(bare, [], 'titik cincin tanpa aspal simpang')
  // Garis kerb di atas aspal simpang, dan bersambung dengan garis tepi pita di garis mulut.
  assert.ok(geo.junctions.lines.idx.length > 0, 'ada garis kerb')
  for (const [x, z] of centroids(geo.junctions.lines, world)) assert.ok(insideRing(ring, x, z), `garis kerb (${x}, ${z}) di dalam cincin`)
  const lines = { pos: [...merged(geo.layers, 'lines').pos], idx: [...merged(geo.layers, 'lines').idx] }
  const base = lines.pos.length / 3
  lines.pos.push(...geo.junctions.lines.pos)
  for (const i of geo.junctions.lines.idx) lines.idx.push(base + i)
  const broken = []
  node.arms.forEach((arm, i) => {
    const [fx, fz] = [Math.sin(arm.heading), Math.cos(arm.heading)]
    const lat = arm.width / 2 - EDGE_LINE_INSET
    for (const side of [-1, 1]) {
      for (const s of [mouths[i] - 0.03, mouths[i] + 0.03]) {
        const p = [node.x + fx * s + fz * lat * side, node.z + fz * s - fx * lat * side]
        if (!onTriangles(lines, toSession, ...p)) broken.push([i, side, +s.toFixed(2)])
      }
    }
  })
  assert.deepEqual(broken, [], 'garis tepi putus di mulut [lengan, sisi, s]')
})

test('a junction 2 m past the tile edge is drawn by both tiles, each only inside its own box, with no gap on the seam', () => {
  const N = [round1(FRAME.w + 2), 300]
  const ew = through(N, deg(90), 60)
  const ns = through(N, 0, 60)
  const ptsWhere = (pts, keep) => pts.filter((_, k) => keep(pts[k - (k % 2)]))
  // Petak B: koordinat lokal B dari lon/lat, dibulatkan 0.1 m lalu digeser 0.05 m (pembulatan berbeda).
  const toB = (pts) => {
    const out = []
    for (let k = 0; k < pts.length; k += 2) out.push(...FRAME_B.toXZ(FRAME.toLonLat([pts[k], pts[k + 1]])).map((v) => round1(v) + 0.05))
    return out
  }
  const tileA = localTile(localRoad(7, ptsWhere(ew, (x) => x <= FRAME.w + 20)), localRoad(7, ns))
  const tileB = { ...emptyTile(KEY_B), roads: [localRoad(7, toB(ptsWhere(ew, (x) => x >= FRAME.w - 20))), localRoad(7, toB(ns))] }
  const worldA = worldWith(tileA)
  const worldB = worldWith(tileB)
  const sessionA = toSessionFor(worldA)
  const sessionB = toSessionFor(worldB, FRAME_B)
  const geoA = tileGeometry(tileA, sessionA, INDEX.baseHeight)
  const geoB = tileGeometry(tileB, sessionB, INDEX.baseHeight)
  for (const [label, geo, world, frame] of [['A', geoA, worldA, FRAME], ['B', geoB, worldB, FRAME_B]]) {
    assert.ok(geo.junctions?.asphalt?.idx.length > 0, `${label}: ada aspal simpang`)
    const bufs = [geo.junctions.asphalt, geo.junctions.lines, merged(geo.layers, 'asphalt'), merged(geo.layers, 'lines')]
    for (const buf of bufs) {
      for (let i = 0; i < buf.pos.length / 3; i++) {
        const [x, , z] = vertex(buf, i)
        const [lx, lz] = frame.toXZ(world.session.toLonLat([x, z]))
        assert.ok(lx >= -1e-3 && lx <= frame.w + 1e-3 && lz >= -1e-3 && lz <= frame.h + 1e-3, `${label}: verteks (${lx}, ${lz}) di luar petak`)
      }
    }
  }
  const { ring } = junctionOf(tileA)
  const seam = []
  let checked = 0
  for (let z = 280; z <= 320; z += 0.25) {
    if (!insideRing(ring, FRAME.w, z)) continue
    checked++
    const onA = onTriangles(geoA.junctions.asphalt, sessionA, FRAME.w, z)
    const [bx, bz] = FRAME_B.toXZ(FRAME.toLonLat([FRAME.w, z]))
    if (!onA && !onTriangles(geoB.junctions.asphalt, sessionB, bx, bz)) seam.push(z)
  }
  assert.ok(checked > 20, `cukup titik di tepi bersama (${checked})`)
  assert.deepEqual(seam, [], 'titik tepi bersama di dalam cincin tanpa aspal simpang A maupun B')
})

test('a closed loop cut by two junctions keeps one ribbon across its closing point, with no centre dash inside either ring', () => {
  // Lingkaran 30 m di (300, 300), titik tiap 7.5°, titik tutup di sudut 0 (330, 300); jalan masuk di
  // sudut 90° (300, 330) dan 270° (300, 270). Potongan yang tersisa melewati titik tutup harus satu pita.
  // Mulut lingkaran jatuh tepat di titik tikungan (3.912 m = satu segmen): garis tepi berakhir dengan
  // miter di sana (R17, C2), sedangkan garis mulut inti tegak lurus segmen, jadi garis tepi sisi dalam
  // menyusup ≤ 0.18 m ke cincin (tertutup aspal simpang). Yang diuji di sini hanya garis tengah.
  const loop = []
  for (let i = 0; i <= 48; i++) loop.push(round1(300 + 30 * Math.cos(deg(7.5 * i))), round1(300 + 30 * Math.sin(deg(7.5 * i))))
  const tile = localTile(localRoad(7, loop), localRoad(7, leg([300, 330], 0, 60)), localRoad(7, leg([300, 270], deg(180), 60)))
  const world = worldWith(tile)
  const toSession = toSessionFor(world)
  const { layers } = tileGeometry(tile, toSession, INDEX.baseHeight)
  const { graph, shapes } = tileJunctions(tile)
  const rings = graph.nodes.filter((n) => n.kind === 'junction').map((n) => shapes.get(n.id).ring)
  assert.equal(rings.length, 2, 'fixture: dua simpang di lingkaran')
  // Garis tengah: di garis tengah lingkaran (jari-jari 30 m) atau jalan masuk (x = 300).
  const onCentre = ([x, z]) => Math.abs(Math.hypot(x - 300, z - 300) - 30) < 0.5 || (Math.abs(x - 300) < 0.5 && Math.abs(z - 300) > 26)
  const dashes = [...centroids(merged(layers, 'lines'), world)].filter(onCentre)
  assert.ok(dashes.length > 50, `fixture: garis tengah ada (${dashes.length})`)
  const inside = dashes.filter(([x, z]) => rings.some((r) => insideShrunk(r, x, z, 0.1)))
  assert.deepEqual(inside.map((p) => p.map((v) => +v.toFixed(2))), [], 'garis tengah di dalam cincin')
  const asphalt = merged(layers, 'asphalt')
  const lines = merged(layers, 'lines')
  // Titik uji di polyline itu sendiri: titik tutup (garis bagi = arah jari-jari, simetris) dan 0.5 m /
  // 1.5 m ke kedua segmen sebelahnya, bergeser tegak lurus segmen sejauh lat (+ = keluar lingkaran).
  const holes = []
  const close = [loop[0], loop[1]]
  for (const [nx, nz] of [[loop[2], loop[3]], [loop[loop.length - 4], loop[loop.length - 3]]]) {
    const len = Math.hypot(nx - close[0], nz - close[1])
    const [ux, uz] = [(nx - close[0]) / len, (nz - close[1]) / len]
    const [mx, mz] = [(close[0] + nx) / 2 - 300, (close[1] + nz) / 2 - 300]
    const [ox, oz] = -uz * mx + ux * mz > 0 ? [-uz, ux] : [uz, -ux]          // normal segmen yang keluar lingkaran
    for (const s of [0, 0.5, 1.5]) {
      const at = (lat) => (s === 0 ? [close[0] + lat, close[1]] : [close[0] + ux * s + ox * lat, close[1] + uz * s + oz * lat])
      for (const lat of [-3.3, -1.5, 0, 1.5, 3.3]) if (!onTriangles(asphalt, toSession, ...at(lat))) holes.push(['aspal', s, lat])
      for (const lat of [-3.3, 3.3]) if (!onTriangles(lines, toSession, ...at(lat))) holes.push(['garis tepi', s, lat])
    }
  }
  assert.deepEqual(holes, [], 'celah di titik tutup [jenis, jarak dari titik tutup m, lateral m]')
})

const ROUTE_TURN = [[240, 300], [300, 300], [300, 360]]   // dari barat sepanjang garis tengah, belok ke selatan di simpul

test('a route through a + junction that turns inside it stays one unbroken line, and no centre dash is redrawn inside the ring', () => {
  const tile = PLUS()
  const world = worldWith(tile)
  const toSession = toSessionFor(world)
  const geo = tileGeometry(tile, toSession, INDEX.baseHeight, ROUTE_TURN.map((p) => FRAME.toLonLat(p)))
  const { ring } = junctionOf(tile)
  const holes = []
  let checked = 0
  for (let k = 0; k + 1 < ROUTE_TURN.length; k++) {
    const [[ax, az], [bx, bz]] = [ROUTE_TURN[k], ROUTE_TURN[k + 1]]
    const len = Math.hypot(bx - ax, bz - az)
    for (let s = 0; s <= len; s += 0.25) {
      const p = [ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len]
      if (!insideRing(ring, ...p)) continue
      checked++
      if (!onTriangles(geo.route, toSession, ...p)) holes.push(p)
    }
  }
  assert.ok(checked > 20, `cukup titik rute di dalam cincin (${checked})`)
  assert.deepEqual(holes, [], 'garis rute terputus di dalam simpang')
  assert.ok(geo.routeDashes?.idx.length > 0, 'garis tengah di luar simpang tetap digambar di atas rute')
  const inside = [...centroids(geo.routeDashes, world)].filter(([x, z]) => insideShrunk(ring, x, z, 0.1))
  assert.deepEqual(inside.map((p) => p.map((v) => +v.toFixed(2))), [], 'garis tengah di atas rute di dalam cincin')
})

test('roadDrawBuffer draws the junction asphalt, then its kerb lines, after every road layer and before the route', () => {
  const tile = PLUS()
  const world = worldWith(tile)
  const geo = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight, ROUTE_TURN.map((p) => FRAME.toLonLat(p)))
  const COLORS = { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1], route: [0.5, 0.375, 0.0625] }
  const draw = roadDrawBuffer(geo.layers, COLORS, geo.route, geo.routeDashes, geo.junctions)
  assert.deepEqual(draw.parts.map((p) => p.kind),
    [...geo.layers.flatMap(() => ['asphalt', 'lines']), 'junction-asphalt', 'junction-lines', 'route', 'route-dashes'])
  for (const [kind, src, colour] of [['junction-asphalt', geo.junctions.asphalt, COLORS.asphalt], ['junction-lines', geo.junctions.lines, COLORS.lines]]) {
    const part = draw.parts.find((p) => p.kind === kind)
    assert.equal(part.width, null)
    assert.equal(part.count, src.idx.length)
    for (let t = 0; t < part.count; t++) {
      const v = draw.idx[part.start + t]
      assert.deepEqual(vertex(draw, v), vertex(src, src.idx[t]), `${kind} segitiga ${t}`)
      assert.deepEqual([...draw.col.subarray(v * 3, v * 3 + 3)], colour)
    }
  }
  assert.deepEqual(roadDrawBuffer(geo.layers, COLORS, geo.route, geo.routeDashes).parts.map((p) => p.kind),
    draw.parts.map((p) => p.kind).filter((k) => !k.startsWith('junction')), 'tanpa simpang seperti sebelumnya')
})

test('a junction tile built in steps gives the same geometry as in one go', () => {
  const tile = PLUS()
  const toSession = toSessionFor(worldWith(tile))
  const steps = tileGeometrySteps(tile, toSession, INDEX.baseHeight)
  let pauses = 0
  let step = steps.next()
  while (!step.done) {
    pauses++
    step = steps.next()
  }
  assert.ok(pauses >= tile.roads.length + 2, `${pauses} jeda: tanah, simpang, jalan, dan satu per simpang`)
  assert.deepEqual(step.value, tileGeometry(tile, toSession, INDEX.baseHeight))
})
