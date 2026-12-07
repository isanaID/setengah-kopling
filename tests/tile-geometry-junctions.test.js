// Simpang di geometri petak (sprint 2, Task 4): pita jalan dan marka berhenti di mulut simpang,
// permukaan simpang digambar dari cincin inti, kerb jadi garis tepi, simpang di tepi petak digambar
// kedua petak, dan garis rute tetap utuh di dalam simpang. Dipisah dari tile-geometry.test.js supaya
// tiap berkas ≤ 800 baris; penyiapan petaknya disalin dari sana.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tileGeometry, tileGeometrySteps, tileToSession, roadDrawBuffer, EDGE_LINE_INSET, EDGE_LINE_W } from '../src/tile-geometry.js'
import { tileJunctions } from '../src/tile-junctions.js'
import { pointNormals } from '../src/road-ribbon.js'
import { ribbonFolds, sidePoint } from '../src/ribbon-folds.js'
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

// Klaster: dua simpang T 8 m terpisah di jalan tembus (< 7 + CLUSTER_GAP_PAD_M) jadi satu simpang, dengan
// bentangan internal 296 → 304. Jalan 4.5 m bersambung 3 m dari simpul (beda kelas, R18): run-nya mulai
// 0.75 m dari simpul, di dalam cincin, tanpa lengan simpang yang memotongnya (potong keluar-cincin).
// Simpang Y landai: jalan tembus 9 m dan cabang 6.5 m `angle`° darinya.
const CLUSTER = () => localTile(localRoad(7, through(C, deg(90), 60)), localRoad(7, leg([296, 300], deg(180), 60)),
  localRoad(7, leg([304, 300], 0, 60)))
const NARROW_JOINED = () => localTile(localRoad(7, through(C, deg(90), 60)), localRoad(7, [300, 300, 300, 303]),
  localRoad(4.5, leg([300, 303], 0, 37)))
const Y = (angle) => () => localTile(localRoad(9, through(C, deg(90), 60)), localRoad(6.5, leg(C, deg(90 - angle), 60)))

for (const [label, make] of [['cluster', CLUSTER], ['narrow way joined inside the ring', NARROW_JOINED]]) {
  test(`${label}: no centre dash or edge line of the roads lies inside the junction ring`, () => {
    const tile = make()
    const world = worldWith(tile)
    const { layers } = tileGeometry(tile, toSessionFor(world), INDEX.baseHeight)
    const { node, ring } = junctionOf(tile)
    if (label === 'cluster') assert.deepEqual(node.internal, [{ road: 0, from: 14, to: 16 }], 'fixture: bentangan internal 296 → 304')
    const inside = [...centroids(merged(layers, 'lines'), world)].filter(([x, z]) => insideShrunk(ring, x, z, 0.1))
    assert.deepEqual(inside.map((p) => p.map((v) => +v.toFixed(2))), [], 'titik berat segitiga garis di dalam cincin')
  })
}

const facesUp = (a, b, c) => (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0

/** Segitiga a, b, c yang menghadap ke atas memuat (x, z) di bidang xz sesi, tepi ikut. */
function upTriangleHas(a, b, c, x, z) {
  const side = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])
  return side(a, b) <= 1e-6 && side(b, c) <= 1e-6 && side(c, a) <= 1e-6
}

/** Segitiga penyangga yang menghadap ke atas (yang lain dibuang culling), dengan kotak pembatasnya. */
function upTriangles(bufs) {
  const tris = []
  for (const buf of bufs) {
    for (let t = 0; t < buf.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => vertex(buf, buf.idx[t + k]))
      if (!facesUp(a, b, c)) continue
      const xs = [a[0], b[0], c[0]]
      const zs = [a[2], b[2], c[2]]
      tris.push({ a, b, c, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) })
    }
  }
  return tris
}

const coveredBy = (tris, [x, z]) => tris.some(({ a, b, c, minX, maxX, minZ, maxZ }) =>
  x >= minX - 1e-3 && x <= maxX + 1e-3 && z >= minZ - 1e-3 && z <= maxZ + 1e-3 && upTriangleHas(a, b, c, x, z))

/** Di badan jalan: ≤ width/2 − 0.05 m dari garis jalannya, tegak lurus ke salah satu segmen (tanpa tutup bulat di ujung). */
function onRoadBody({ width, pts }, x, z) {
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const [ax, az, bx, bz] = pts.slice(k, k + 4)
    const [dx, dz] = [bx - ax, bz - az]
    const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)
    if (t >= 0 && t <= 1 && Math.abs((x - ax) * dz - (z - az) * dx) / Math.hypot(dx, dz) <= width / 2 - 0.05) return true
  }
  return false
}

for (const [label, make] of [['+', PLUS], ['T', TEE], ['cluster', CLUSTER], ['narrow way joined inside the ring', NARROW_JOINED],
  ['shallow Y 30°', Y(30)], ['shallow Y 25°', Y(25)]]) {
  test(`${label} junction: every point of the ring and of the road bodies within 20 m of the node is under asphalt`, () => {
    const tile = make()
    const world = worldWith(tile)
    const toSession = toSessionFor(world)
    const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
    const { node, ring } = junctionOf(tile)
    const tris = upTriangles([merged(geo.layers, 'asphalt'), geo.junctions.asphalt])
    const bare = []
    let checked = 0
    for (let x = node.x - 20; x <= node.x + 20; x += 0.25) {
      for (let z = node.z - 20; z <= node.z + 20; z += 0.25) {
        if (!insideRing(ring, x, z) && !tile.roads.some((road) => onRoadBody(road, x, z))) continue
        checked++
        if (!coveredBy(tris, toSession(x, z))) bare.push([+x.toFixed(2), +z.toFixed(2)])
      }
    }
    assert.ok(checked > 3000, `cukup titik diperiksa (${checked})`)
    assert.deepEqual(bare, [], 'titik cincin atau badan jalan tanpa aspal (rumput)')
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
  // Garis kerb di atas aspal simpang, dan bersambung dengan garis tepi pita di garis mulut. Sejak T4 round 3 garis
  // kerb berakhir tepat di ujung garis tepi, yang ada di garis mulut (tepi cincin): potongan sambungnya di sana
  // menempel di tepi cincin, jadi titik beratnya boleh di luar cincin sejauh setengah lebar garis.
  assert.ok(geo.junctions.lines.idx.length > 0, 'ada garis kerb')
  for (const [x, z] of centroids(geo.junctions.lines, world)) {
    assert.ok(insideRing(ring, x, z) || distToRing(ring, x, z) <= EDGE_LINE_W / 2, `garis kerb (${x}, ${z}) di dalam cincin`)
  }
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
  // Mulut lingkaran jatuh tepat di titik tikungan (3.912 m = satu segmen); ujung garis tepi di sana diuji
  // di test berikutnya. Yang diuji di sini garis tengah dan pita di titik tutup.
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

/** Titik `dist` m dari titik `at` jalan ke arah dir, dan arah satuan segmen yang memuatnya: segmen
 *  pertama yang ujungnya ≥ dist, seperti garis mulut inti (tegak lurus segmen di sisi simpang). */
function alongArm(pts, at, dir, dist) {
  let s = 0
  for (let k = at; k + dir >= 0 && k + dir < pts.length / 2; k += dir) {
    const [ax, az, bx, bz] = [pts[2 * k], pts[2 * k + 1], pts[2 * (k + dir)], pts[2 * (k + dir) + 1]]
    const len = Math.hypot(bx - ax, bz - az)
    if (s + len >= dist - 1e-9) return { p: [ax + ((bx - ax) * (dist - s)) / len, az + ((bz - az) * (dist - s)) / len], u: [(bx - ax) / len, (bz - az) / len] }
    s += len
  }
  return null
}

test('at a mouth on a bend vertex the road edge line reaches the mouth line, enters the ring no deeper than its miter, and the asphalt keeps its miter', () => {
  // Lingkaran seperti test sebelumnya: mulut kedua lengan lingkaran di tiap simpang tepat di titik tikungan
  // 7.5°. Miter garis tepi di sana berhenti 0.22 m sebelum garis mulut di sisi luar tikungan dan 0.22 m
  // sesudahnya di sisi dalam; garis kerb berakhir di garis mulut. Sejak T4 round 2 garis tepi segmen bare
  // mengikuti tepi aspal dan dipotong di batas cincin. Di sisi dalam tikungan miternya masih masuk cincin
  // sampai ~0.22 m; garis itu digambar di tahap 'ground', jadi aspal simpang menutupnya. Lebih dalam (0.3 m,
  // ujung segmen bare MOUTH_OVERLAP_M) tidak boleh ada garis jalan: itu garis bare yang tidak dipotong.
  const loop = []
  for (let i = 0; i <= 48; i++) loop.push(round1(300 + 30 * Math.cos(deg(7.5 * i))), round1(300 + 30 * Math.sin(deg(7.5 * i))))
  const tile = localTile(localRoad(7, loop), localRoad(7, leg([300, 330], 0, 60)), localRoad(7, leg([300, 270], deg(180), 60)))
  const toSession = toSessionFor(worldWith(tile))
  const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
  const roadLines = merged(geo.layers, 'lines')
  const asphalt = merged(geo.layers, 'asphalt')
  const { graph, shapes } = tileJunctions(tile)
  const wrong = []
  let corners = 0
  for (const node of graph.nodes.filter((n) => n.kind === 'junction')) {
    const { mouths, ring } = shapes.get(node.id)
    node.arms.forEach((arm, i) => {
      if (arm.road !== 0) return
      const { p, u } = alongArm(tile.roads[0].pts, arm.at, arm.dir, mouths[i])
      for (const side of [-1, 1]) {
        const lat = (arm.width / 2 - EDGE_LINE_INSET) * side
        const e = [p[0] - u[1] * lat, p[1] + u[0] * lat]                  // di garis mulut, di jalur garis tepi
        const at = (s) => [e[0] + u[0] * s, e[1] + u[1] * s]               // s > 0: sisi jalan, s < 0: di dalam cincin
        corners++
        for (const s of [0.03, 0.1, 0.2]) if (!onTriangles(roadLines, toSession, ...at(s))) wrong.push([node.id, i, side, 'celah', s])
        assert.ok(insideShrunk(ring, ...at(-0.3), 0.1), `fixture: 0.3 m di balik garis mulut, 0.1 m di dalam cincin (${node.id}, ${i}, ${side})`)
        if (onTriangles(roadLines, toSession, ...at(-0.3))) wrong.push([node.id, i, side, 'masuk cincin', -0.3])
        const corner = [p[0] - u[1] * (arm.width / 2) * side, p[1] + u[0] * (arm.width / 2) * side]
        if (!onTriangles(asphalt, toSession, corner[0] - u[0] * 0.1, corner[1] - u[1] * 0.1)) wrong.push([node.id, i, side, 'aspal', -0.1])
      }
    })
  }
  assert.equal(corners, 8, 'fixture: dua lengan lingkaran × dua sisi di tiap simpang')
  assert.deepEqual(wrong, [], 'ujung garis tepi tidak di garis mulut [simpul, lengan, sisi, jenis, s m dari garis mulut]')
})

// T4 round 2 (QA item 5): a mouth that lands on a sharp bend vertex. Jalan barat-timur 7 m dibengkokkan 30° tepat di
// 5 m dari simpul T (mulut 5 m, simpul bend = batas marka). Garis tepi harus mengikuti tepi aspal (miter) dari garis
// kerb sampai ujung bagian bermarka: tidak ada sisa aspal di tepi yang tidak digaris (di BASE 63–161 titik).
test('at a mouth on a sharp bend vertex the edge line follows the asphalt outline from the ring to the marked part', () => {
  const bend = deg(30)
  const near = leg([295, 300], deg(270) + bend, 60, 4)         // sesudah simpul bend, arah barat dibelokkan 30°
  const west = [295, 300, ...near.slice(2)]
  const run = [...reversePts([300, 300, ...west]), ...leg(C, deg(90), 60).slice(2)]
  const tile = localTile(localRoad(7, run), localRoad(7, leg(C, 0, 60)))
  const toSession = toSessionFor(worldWith(tile))
  const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
  const { ring, mouths } = junctionOf(tile)
  assert.ok(mouths.every((m) => Math.abs(m - 5) < 0.05), `fixture: mulut 5 m tepat di simpul bend (${mouths})`)
  const roadLines = merged(geo.layers, 'lines')
  const lines = { pos: [...roadLines.pos, ...geo.junctions.lines.pos], idx: [...roadLines.idx] }
  for (const i of geo.junctions.lines.idx) lines.idx.push(roadLines.pos.length / 3 + i)
  const folds = ribbonFolds(run, pointNormals(run, false), 3.5, false)
  const edge = 3.5 - EDGE_LINE_INSET
  const missing = []
  let checked = 0
  for (let k = 0; k + 1 < run.length / 2; k++) {
    for (const side of [1, -1]) {
      const [a, b] = [sidePoint(folds, k, side * edge), sidePoint(folds, k + 1, side * edge)]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      for (let s = 0; s < len; s += 0.05) {
        const p = [a[0] + ((b[0] - a[0]) * s) / len, a[1] + ((b[1] - a[1]) * s) / len]
        if (Math.hypot(p[0] - C[0], p[1] - C[1]) > 14 || insideRing(ring, ...p) || distToRing(ring, ...p) > 5) continue
        checked++
        if (!onTriangles(lines, toSession, ...p)) missing.push([k, side, +p[0].toFixed(2), +p[1].toFixed(2)])
      }
    }
  }
  assert.ok(checked > 200, `cukup titik garis tepi dekat cincin (${checked})`)
  assert.deepEqual(missing.slice(0, 6), [], `titik garis tepi tanpa garis di luar cincin: ${missing.length} [segmen, sisi, x, z]`)
})

// T4 round 3 (QA-3 item 1): garis kerb berakhir tepat di ujung garis tepi jalan di sudut mulut. Inti bisa
// memotong kerb sebelum sudut itu, atau sudutnya tidak punya kerb sama sekali; di BASE ec5fa10 cabang 9 m
// 30° menyisakan 0.32 m antara ujung garis kerb dan ujung garis tepi, dan cabang 6.5 m 45° dan 3 m 30°
// menyisakan sudut tanpa kerb di antara dua ujung garis tepi yang 0.25 m dan 0.43 m terpisah.
const BRANCH = (width, angle) => () => localTile(localRoad(7, through(C, deg(90), 60)), localRoad(width, leg(C, deg(90 - angle), 60)))
for (const [label, make] of [['+', PLUS], ['T', TEE], ['9 m branch at 30°', BRANCH(9, 30)], ['6.5 m branch at 45°', BRANCH(6.5, 45)],
  ['3 m branch at 30°', BRANCH(3, 30)]]) {
  test(`${label} junction: a kerb line covers each road edge line end at a mouth corner that has a kerb line or another edge line end within 0.6 m`, () => {
    const tile = make()
    const toSession = toSessionFor(worldWith(tile))
    const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
    const { node, mouths, ring } = junctionOf(tile)
    const roadLines = merged(geo.layers, 'lines')
    const ends = node.arms.flatMap((arm, i) => {
      const { p, u } = alongArm(tile.roads[arm.road].pts, arm.at, arm.dir, mouths[i])
      return [-1, 1].map((side) => {
        const lat = (arm.width / 2 - EDGE_LINE_INSET) * side
        const e0 = [p[0] - u[1] * lat, p[1] + u[0] * lat]
        const at = (t) => [e0[0] + u[0] * t, e0[1] + u[1] * t]
        // ujung yang terlihat: garis tepi di dalam cincin tertutup aspal simpang, jadi ia berakhir di tepi cincin
        let [lo, hi] = [0, 2]
        if (insideRing(ring, ...at(0))) for (let n = 0; n < 40; n++) [lo, hi] = insideRing(ring, ...at((lo + hi) / 2)) ? [(lo + hi) / 2, hi] : [lo, (lo + hi) / 2]
        else hi = 0
        const e = at(hi)
        return { i, side, e, road: [e[0] + u[0] * 0.05, e[1] + u[1] * 0.05] }
      })
    })
    const kerbPts = []
    for (let v = 0; v < geo.junctions.lines.pos.length; v += 3) kerbPts.push([geo.junctions.lines.pos[v], geo.junctions.lines.pos[v + 2]])
    const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= 0.6
    const open = []
    let checked = 0
    for (const { i, side, e, road } of ends) {
      const at = toSession(...e)
      assert.ok(onTriangles(roadLines, toSession, ...road), `fixture: 5 cm dari (${e}) ke arah lengan ${i} ada garis tepi`)
      if (!kerbPts.some((k) => near(k, at)) && !ends.some((o) => o.e !== e && near(toSession(...o.e), at))) continue
      checked++
      if (!onTriangles(geo.junctions.lines, toSession, ...e)) open.push([i, side, ...e.map((v) => +v.toFixed(2))])
    }
    assert.ok(checked >= 4, `cukup sudut mulut diperiksa (${checked})`)
    assert.deepEqual(open, [], 'ujung garis tepi tanpa garis kerb [lengan, sisi, x, z]')
  })
}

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

/** Bagian penyangga gambar yang paling atas di titik sesi (x, z): segitiga terakhir yang menghadap ke
 *  atas dan memuatnya (jalan digambar tanpa menulis depth, yang belakangan menimpa yang lebih dulu). */
function topPartAt(draw, [x, z]) {
  let top = null
  for (const part of draw.parts) {
    for (let t = part.start; t < part.start + part.count; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => vertex(draw, draw.idx[t + k]))
      if (facesUp(a, b, c) && upTriangleHas(a, b, c, x, z)) top = part
    }
  }
  return top
}

// Jalan 9 m lurus dari barat laut ke tenggara di atas simpang +, tanpa titik bersama dengan jalan simpang:
// datar (paket Dago tanpa tanda bridge/layer, R29) atau jembatan (bridge, layer 1, paket sprint 2). Yang ketiga
// digeser 7 m ke timur laut: garis tengahnya lewat di luar cincin (jangkauan cincin 6,01 m ke arah itu), hanya
// garis tepi sisi simpangnya (2,7 m dari pusat) yang melintas di atas cincin. Yang keempat lurus barat–timur 7 m
// di selatan pusat (kotak garis tengahnya tidak bertemu kotak cincin): hanya garis tepi utaranya di atas cincin.
const CROSSINGS = [
  ['flat road with no shared point', {}, [262, 338], 135, true], ['bridge', { bridge: true, layer: 1 }, [262, 338], 135, true],
  ['flat road with only its edge line over the ring', {}, [262 + 7 * Math.SQRT1_2, 338 + 7 * Math.SQRT1_2], 135, false],
  ['flat road alongside the junction with only its edge line over the ring', {}, [246, 307], 90, false],
]
for (const [label, flags, start, heading, centreOver] of CROSSINGS) {
  test(`a ${label} crossing over a + junction keeps its edge lines on top of the junction asphalt in the draw buffer`, () => {
    const crossing = localRoad(9, leg(start, deg(heading), 108), flags)
    const tile = localTile(...PLUS().roads, crossing)
    const world = worldWith(tile)
    const toSession = toSessionFor(world)
    const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
    const { ring } = junctionOf(tile)
    const draw = roadDrawBuffer(geo.layers, { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1] }, null, null, geo.junctions)
    const [fx, fz] = [Math.sin(deg(heading)), Math.cos(deg(heading))]
    const centreIn = Array.from({ length: 433 }, (_, i) => i / 4).filter((s) => insideShrunk(ring, start[0] + fx * s, start[1] + fz * s, 0))
    assert.equal(centreIn.length > 0, centreOver, 'fixture: garis tengah lewat di dalam cincin atau tidak')
    const hidden = []
    let checked = 0
    for (const lat of [-1, 1].map((side) => side * (4.5 - EDGE_LINE_INSET))) {
      for (let s = 0; s <= 108; s += 0.25) {
        const p = [start[0] + fx * s + fz * lat, start[1] + fz * s - fx * lat]
        if (!insideShrunk(ring, ...p, 0.5)) continue
        checked++
        const top = topPartAt(draw, toSession(...p))
        if (top?.kind !== 'lines') hidden.push([+s.toFixed(2), lat, top?.kind ?? null])
      }
    }
    assert.ok(checked > 20, `cukup titik garis tepi di dalam cincin (${checked})`)
    assert.deepEqual(hidden, [], 'garis tepi jalan yang melintas tertutup [s, lateral, bagian paling atas]')
  })
}

// Tahap gambar jalan layang (R28 butir 3; T4 round 2): aspal dan markanya di atas aspal simpang dan garis kerb yang
// dilintasinya, sedangkan aspal jalan datar tetap di bawah aspal simpang. Titik diambil 1,2 m dari garis tengah,
// di antara garis tengah dan garis tepi (tanpa marka sendiri) dan > 1,5 m di dalam cincin (di luar garis kerb).
for (const [label, flags, expected] of [
  ['flat road', {}, ['junction-asphalt']],
  ['bridge', { bridge: true, layer: 1 }, ['asphalt:raised']],
]) {
  test(`the asphalt of a ${label} crossing a + junction is drawn ${flags.bridge ? 'above' : 'under'} the junction asphalt`, () => {
    const start = [262, 338]
    const tile = localTile(...PLUS().roads, localRoad(9, leg(start, deg(135), 108), flags))
    const toSession = toSessionFor(worldWith(tile))
    const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
    const draw = roadDrawBuffer(geo.layers, { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1] }, null, null, geo.junctions)
    const { ring } = junctionOf(tile)
    const [fx, fz] = [Math.sin(deg(135)), Math.cos(deg(135))]
    const tops = new Set()
    let checked = 0
    for (const lat of [-1.2, 1.2]) {
      for (let s = 0; s <= 108; s += 0.25) {
        const p = [start[0] + fx * s + fz * lat, start[1] + fz * s - fx * lat]
        if (!insideShrunk(ring, ...p, 1.5)) continue
        const top = topPartAt(draw, toSession(...p))
        tops.add(`${top?.kind}${top?.stage ? ':' + top.stage : ''}`)
        checked++
      }
    }
    assert.ok(checked > 40, `cukup titik di dalam cincin (${checked})`)
    assert.deepEqual([...tops], expected, 'bagian paling atas di titik-titik itu')
  })
}

// Garis tengah jalan datar yang melintas di atas cincin (R29, tahap 'over') ada di bawah jembatan yang melintasinya:
// tahap 'raised' digambar sesudah 'over'. Jembatan 7 m ke timur laut melewati pusat; jalan datar 9 m ke tenggara.
test('a bridge is drawn above the over-stage lines of a flat road crossing the same junction', () => {
  const [start, flat] = [[262, 262], localRoad(9, leg([262, 338], deg(135), 108))]
  const tile = localTile(...PLUS().roads, flat, localRoad(7, leg(start, deg(45), 108), { bridge: true, layer: 1 }))
  const toSession = toSessionFor(worldWith(tile))
  const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
  const draw = roadDrawBuffer(geo.layers, { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1] }, null, null, geo.junctions)
  const [fx, fz] = [Math.sin(deg(135)), Math.cos(deg(135))]
  const [bx, bz] = [Math.sin(deg(45)), Math.cos(deg(45))]
  const wrong = []
  let checked = 0
  for (let s = 0; s <= 108; s += 0.1) {
    const p = [262 + fx * s, 338 + fz * s]                              // garis tengah jalan datar (garis putus-putus 'over')
    const across = Math.abs((p[0] - start[0]) * bz - (p[1] - start[1]) * bx)   // jarak ke garis tengah jembatan
    if (across > 2.5 || !insideShrunk(junctionOf(tile).ring, ...p, 0.5)) continue
    checked++
    const top = topPartAt(draw, toSession(...p))
    if (top?.stage !== 'raised') wrong.push([+s.toFixed(1), top?.kind ?? null, top?.stage ?? null])
  }
  assert.ok(checked > 20, `cukup titik garis tengah jalan datar di bawah jembatan (${checked})`)
  assert.deepEqual(wrong, [], 'bagian paling atas bukan tahap raised [s, jenis, tahap]')
})

// R30: cabang 6,5 m yang mulai di simpang T landai (jalan tembus 9 m, 25° darinya) lalu melintas di atas simpang +
// 46 m dari sana. Potongannya 'over' (cincin + bukan cincinnya), tetapi markanya mulai di mulut T dan masih ±1,5 m
// di dalam cincin T sendiri: bagian itu tetap di bawah aspal simpang T, garisnya di atas cincin + tetap di atas.
// Cabang yang sama sebagai bridge (layer 1): tahap 'raised' tidak boleh membuatnya menutupi aspal simpang T-nya sendiri,
// juga kalau cabang itu pendek dan tidak melintas di atas cincin mana pun (bukan potongan 'over': hanya jalan layang).
for (const [label, flags, length] of [['', {}, 90], [' (a bridge branch)', { bridge: true, layer: 1 }, 90], [' (a short bridge branch that crosses no ring)', { bridge: true, layer: 1 }, 30]]) {
  test(`a branch that crosses over another junction keeps its marks inside its own junction ring under that junction asphalt${label}`, () => {
    const T = [round1(300 + 46 * Math.SQRT1_2), round1(300 - 46 * Math.SQRT1_2)]
    const branch = localRoad(6.5, leg(T, deg(315), length), flags)
    const tile = localTile(...PLUS().roads, localRoad(9, through(T, deg(290), 40)), branch)
    const world = worldWith(tile)
    const toSession = toSessionFor(world)
    const geo = tileGeometry(tile, toSession, INDEX.baseHeight)
    const draw = roadDrawBuffer(geo.layers, { asphalt: [0.25, 0.25, 0.25], lines: [1, 1, 1] }, null, null, geo.junctions)
    const { graph, shapes } = tileJunctions(tile)
    const ringOf = (road) => shapes.get(graph.nodes.find((n) => n.kind === 'junction' && n.arms.some((a) => a.road === road)).id).ring
    const [own, foreign] = [ringOf(3), ringOf(0)]
    const [fx, fz] = [Math.sin(deg(315)), Math.cos(deg(315))]
    const samples = { own: [], foreign: [] }
    for (const lat of [0, 3.25 - EDGE_LINE_INSET, EDGE_LINE_INSET - 3.25]) {
      for (let s = 0; s <= length; s += 0.05) {
        const p = [T[0] + fx * s + fz * lat, T[1] + fz * s - fx * lat]
        const top = () => topPartAt(draw, toSession(...p))?.kind ?? null
        if (insideShrunk(own, ...p, 0.02)) samples.own.push([+s.toFixed(2), lat, top()])
        else if (lat !== 0 && insideShrunk(foreign, ...p, 0.5)) samples.foreign.push([+s.toFixed(2), lat, top()])
      }
    }
    // Aspal bare cabang (MOUTH_OVERLAP_M di dalam mulut T) tetap di bawah aspal simpang T, juga kalau cabang itu jalan layang.
    const tNode = graph.nodes.find((n) => n.kind === 'junction' && n.arms.some((a) => a.road === 3))
    const mouth = shapes.get(tNode.id).mouths[tNode.arms.findIndex((a) => a.road === 3)]
    const bareTops = new Set()
    for (let s = mouth - MOUTH_OVERLAP_M + 0.05; s < mouth - 0.04; s += 0.05) {
      for (const lat of [-1, 0, 1]) bareTops.add(topPartAt(draw, toSession(T[0] + fx * s + fz * lat, T[1] + fz * s - fx * lat))?.kind)
    }
    assert.deepEqual([...bareTops], ['junction-asphalt'], 'aspal bare cabang di bawah aspal simpang T')
    const marked = samples.own.filter(([s, lat]) => lat === 0 && s > 6)
    assert.ok(marked.length > 10, `fixture: garis tengah cabang sesudah mulut T masih di dalam cincin T (${marked.length})`)
    assert.deepEqual(samples.own.filter(([, , top]) => top === 'lines'), [], 'marka cabang di atas aspal simpangnya sendiri [s, lateral, bagian]')
    if (length < 60) return assert.equal(samples.foreign.length, 0, 'fixture: cabang pendek tidak sampai ke cincin +')
    assert.ok(samples.foreign.length > 20, `cukup titik garis tepi di atas cincin + (${samples.foreign.length})`)
    assert.deepEqual(samples.foreign.filter(([, , top]) => top !== 'lines'), [], 'garis tepi cabang di atas cincin + tertutup (R29)')
  })
}

/** Jalankan generator langkah sampai habis sambil menghitung jedanya. */
function drain(steps, onPause = () => {}) {
  let pauses = 0
  let step = steps.next()
  while (!step.done) {
    pauses++
    onPause()
    step = steps.next()
  }
  return { pauses, value: step.value }
}

test('a junction tile built in steps gives the same geometry as in one go', () => {
  // Pembanding dihitung lebih dulu dan diklon (structuredClone), lalu langkah + dan T diselang-seling seperti
  // antrean berbatas waktu: keadaan bersama antarpetak atau penyangga yang diubah sesudahnya membuat hasil beda.
  const [plus, tee] = [PLUS(), TEE()]
  const [plusSession, teeSession] = [plus, tee].map((tile) => toSessionFor(worldWith(tile)))
  const expected = structuredClone([tileGeometry(plus, plusSession, INDEX.baseHeight), tileGeometry(tee, teeSession, INDEX.baseHeight)])
  const teeSteps = tileGeometrySteps(tee, teeSession, INDEX.baseHeight)
  let teeStep = { done: false }
  const plusRun = drain(tileGeometrySteps(plus, plusSession, INDEX.baseHeight), () => { if (!teeStep.done) teeStep = teeSteps.next() })
  const teeRun = teeStep.done ? { pauses: null, value: teeStep.value } : drain(teeSteps)
  // Jeda + dari fixture: 4 potong persiapan (simpul tanah, penyangga tanah, graf simpang, joinedRuns), satu per
  // potongan jalan (dua jalan lurus terpotong simpang = 4 lengan), satu per simpang.
  assert.ok(plusRun.pauses >= 4 + 4 + 1, `${plusRun.pauses} jeda: persiapan, satu per potongan jalan, satu per simpang`)
  assert.deepEqual([plusRun.value, teeRun.value], expected)
})
