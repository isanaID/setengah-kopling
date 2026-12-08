// Fix round 1 Task 3 (sprint 2 peta nyata): keputusan lipatan bersama tidak membuka aspal (QA T1),
// garis tengah perpanjangan ujung sempit (review M1), dan pergantian lebar di tikungan. Dipisah dari
// tile-geometry.test.js supaya tiap berkas ≤ 800 baris; penyiapan petaknya disalin dari sana.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tileGeometry, tileToSession } from '../src/tile-geometry.js'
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

/** Penguji "titik sesi (x, z) di atas aspal" dengan kisi ember 1 m; tepi ikut dengan toleransi 1 mm. */
function coverOf(buf) {
  const cells = new Map()
  const tris = []
  for (let t = 0; t < buf.idx.length; t += 3) {
    const [ax, , az] = vertex(buf, buf.idx[t])
    const [bx, , bz] = vertex(buf, buf.idx[t + 1])
    const [cx, , cz] = vertex(buf, buf.idx[t + 2])
    const id = tris.push([ax, az, bx, bz, cx, cz]) - 1
    for (let i = Math.floor(Math.min(ax, bx, cx)); i <= Math.floor(Math.max(ax, bx, cx)); i++) {
      for (let j = Math.floor(Math.min(az, bz, cz)); j <= Math.floor(Math.max(az, bz, cz)); j++) {
        const key = `${i}:${j}`
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push(id)
      }
    }
  }
  return (x, z) => {
    const side = (ax, az, bx, bz) => ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / (Math.hypot(bx - ax, bz - az) || 1)
    for (const id of cells.get(`${Math.floor(x)}:${Math.floor(z)}`) ?? []) {
      const [ax, az, bx, bz, cx, cz] = tris[id]
      const d = [side(ax, az, bx, bz), side(bx, bz, cx, cz), side(cx, cz, ax, az)]
      if (d.every((v) => v >= -1e-3) || d.every((v) => v <= 1e-3)) return true
    }
    return false
  }
}

/** Jarak titik lokal (x, z) ke polyline datar. */
function distToPolyline(pts, x, z) {
  let best = Infinity
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const [ax, az, bx, bz] = pts.slice(k, k + 4)
    const len2 = (bx - ax) ** 2 + (bz - az) ** 2
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len2))
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t))
  }
  return best
}

/** Segitiga garis (luas > 1 cm², seperti lines-bare.mjs QA) yang titik beratnya tidak di atas aspal. */
function linesOffAsphalt(layers) {
  const onAsphalt = coverOf(merged(layers, 'asphalt'))
  const lines = merged(layers, 'lines')
  let bare = 0
  for (let t = 0; t < lines.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => vertex(lines, lines.idx[t + i]))
    const area = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2
    if (area >= 1e-4 && !onAsphalt((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3)) bare++
  }
  return bare
}

test('a sharp bend past the fold limit keeps its inner corner paved, and every line stays on asphalt', () => {
  const A = [200, 200]
  for (const turn of [99, 110, 118, -110]) {
    const pts = [...legInto(A, 0, 40), ...leg(A, deg(turn), 40).slice(2)]
    const tile = localTile(localRoad(7, pts))
    const toSession = toSessionFor(worldWith(tile))
    const { layers } = tileGeometry(tile, toSession, INDEX.baseHeight)
    const onAsphalt = coverOf(merged(layers, 'asphalt'))
    const holes = []
    for (let x = A[0] - 8; x <= A[0] + 8; x += 0.08) {
      for (let z = A[1] - 8; z <= A[1] + 8; z += 0.08) {
        if (distToPolyline(pts, x, z) <= 3.48 && !onAsphalt(...toSession(x, z))) holes.push([+x.toFixed(2), +z.toFixed(2)])
      }
    }
    assert.deepEqual(holes.slice(0, 5), [], `belok ${turn}°: ${holes.length} titik ≤ 3.48 m dari garis jalan tanpa aspal`)
    assert.equal(linesOffAsphalt(layers), 0, `belok ${turn}°: garis di luar aspal`)
    assert.equal(facing(merged(layers, 'asphalt')).down, 0, `belok ${turn}°: aspal menghadap ke bawah`)
  }
})

test('every line of a 150° hairpin stays on asphalt', () => {
  const A = [200, 200]
  const B = [round1(200 + 4 * Math.sin(deg(75))), round1(200 + 4 * Math.cos(deg(75)))]
  for (const pts of [[...legInto(A, 0, 40), ...leg(A, deg(150), 40).slice(2)], [...legInto(A, 0, 40), ...B, ...leg(B, deg(150), 40).slice(2)]]) {
    const tile = localTile(localRoad(7, pts))
    assert.equal(linesOffAsphalt(tileGeometry(tile, toSessionFor(worldWith(tile)), INDEX.baseHeight).layers), 0)
  }
})

test('at a join of two width classes the narrow end draws no centre dash over the wide road, not even above the route', () => {
  const J = [100, 100]
  const wide = localRoad(7, legInto(J, 0, 44))                // utara → selatan, berakhir tepat di J
  const narrow = localRoad(5, leg(J, 0, 40))                  // terus ke selatan
  const tile = localTile(wide, narrow)
  const toSession = toSessionFor(worldWith(tile))
  const route = [[100, 50], [100, 145]].map((p) => FRAME.toLonLat(p))
  const { layers, routeDashes } = tileGeometry(tile, toSession, INDEX.baseHeight, route)
  const [jx, jz] = toSession(...J)
  const [nx, nz] = toSession(100, 94)
  const len = Math.hypot(nx - jx, nz - jz)
  /** Segitiga penyangga yang titik beratnya di jalan lebar, 0.05–4 m di utara J, dekat garis tengah.
   *  Perpanjangan ujung sempit 2.5 m ada di sini; garis putus-putus jalan lebar sendiri baru di 5–8 m. */
  const onWide = (buf) => {
    let count = 0
    for (let t = 0; buf && t < buf.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((i) => vertex(buf, buf.idx[t + i]))
      const [cx, cz] = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3]
      const s = ((cx - jx) * (nx - jx) + (cz - jz) * (nz - jz)) / len
      const across = Math.abs(((cx - jx) * (nz - jz) - (cz - jz) * (nx - jx)) / len)
      if (s > 0.05 && s < 4 && across < 0.5) count++
    }
    return count
  }
  assert.deepEqual(wide.pts.slice(-2), J, 'fixture: jalan lebar berakhir di J, tempat jalan sempit mulai')
  assert.ok(routeDashes && routeDashes.idx.length > 0, 'fixture: ada garis putus-putus di atas rute')
  assert.equal(onWide(routeDashes), 0, 'garis putus-putus di atas rute, di jalan lebar')
  assert.equal(onWide(layers.find((l) => l.width === 5).lines), 0, 'garis tengah jalan 5 m di bawah jalan lebar')
})

/** Titik lokal (x, z) di dalam persegi panjang berujung siku jalan lurus dua titik dari a ke b, selebar
 *  half·2 dikurangi 2 mm tiap sisi: aspal satu jalan lepas sebelum disambung (BASE). */
function insideSquareEnd([ax, az], [bx, bz], half, x, z) {
  const len = Math.hypot(bx - ax, bz - az)
  const [ux, uz] = [(bx - ax) / len, (bz - az) / len]
  const along = (x - ax) * ux + (z - az) * uz
  const across = Math.abs((x - ax) * -uz + (z - az) * ux)
  return along >= 0.002 && along <= len - 0.002 && across <= half - 0.002
}

test('where a joined run changes width at a bend, both ways keep all the asphalt they had apart', () => {
  const J = [100, 100]
  for (const [w1, w2] of [[7.5, 8], [8, 7.5], [4.5, 5], [5, 4.5]]) {
    for (const turn of [5, 30, 74, -74]) {
      const a = localRoad(w1, reversePts(leg(J, Math.PI, 40, 40)))   // satu segmen per jalan: persegi panjangnya pasti
      const b = localRoad(w2, leg(J, deg(turn), 40, 40))
      const tile = localTile(a, b)
      const toSession = toSessionFor(worldWith(tile))
      const onAsphalt = coverOf(merged(tileGeometry(tile, toSession, INDEX.baseHeight).layers, 'asphalt'))
      const [a0, b1] = [a.pts.slice(0, 2), b.pts.slice(-2)]
      const holes = []
      for (let x = J[0] - 6; x <= J[0] + 6; x += 0.05) {
        for (let z = J[1] - 6; z <= J[1] + 6; z += 0.05) {
          const paved = insideSquareEnd(a0, J, w1 / 2, x, z) || insideSquareEnd(J, b1, w2 / 2, x, z)
          if (paved && !onAsphalt(...toSession(x, z))) holes.push([+x.toFixed(2), +z.toFixed(2)])
        }
      }
      assert.deepEqual(holes.slice(0, 3), [], `${w1} m lalu ${w2} m, belok ${turn}°: ${holes.length} titik aspal jalan lepas hilang`)
    }
  }
})
