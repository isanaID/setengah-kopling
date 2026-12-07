// Dunia peta nyata: menjawab "jalan apa di sini" dan "setinggi apa tanah di sini" dari petak
// peta yang sedang dimuat, untuk dipasang lewat setWorld (src/active-world.js).
// Frame sesi = makeProjection(...index.origin), origin [lon, lat]; x timur, z selatan, meter.
// Titik petak masuk ke frame sesi lewat lon/lat (frame petak toLonLat → frame sesi toXZ,
// ruling R6), bukan digeser offset. Jalan disimpan per petak (kunci petak + urutan), tidak
// pernah per id OSM saja: satu way yang terpotong di dua petak membawa id yang sama di keduanya.
// Simpang (Task 5): RealWorld tidak pernah menghitung simpang. Ia membaca graf dan cincin aspal yang
// sudah dihitung antrean tile-mesh lewat peekTileJunctions, dan membangun indeks simpang sebuah petak saat
// pertama dibutuhkan sesudah memonya terisi. Selama memo kosong petak itu belum punya simpang. Di game
// indeks itu dibangun bertahap oleh junctionIndexSteps di antrean tile-mesh, tepat sesudah memonya terisi
// (hook afterJunctions di tileGeometrySteps), jadi roadQuery di physics step menemukannya sudah jadi.
// Tanpa three.js: dimuat di Node (tests/render-split.test.js).
import {
  TILE_Z, MARGIN_M, tileFrame, tileKey, parseKey, makeProjection, lonLatToTile, gridHeight,
} from '../vendor/peta-inti/index.js'
import { peekTileJunctions, insideRing } from './tile-junctions.js'

/** Lebar pita bahu di luar tepi jalan (m), sama dengan world.js (arm verge = halfW + 1.2). */
export const VERGE_M = 1.2
/** Sisi sel indeks spasial (m). */
export const CELL_M = 16
/** Simpul simpang dari dua petak yang berjarak ≤ ini (m, frame sesi) adalah simpang yang sama. */
export const SAME_JUNCTION_M = 0.3
/** Anggaran waktu satu batch indeks simpang (ms) di RealWorld.junctionIndexSteps. Batch ditutup begitu
 *  anggaran habis, jadi satu langkah memakan paling lama anggaran ini + satu simpul (orde µs di Node). */
export const INDEX_BATCH_MS = 0.4
/** Pengali kunci sel: kunci unik selama |iz| < CELL_STRIDE / 2, yaitu ±524 km dari origin. */
const CELL_STRIDE = 65536

const cellOf = (v) => Math.floor(v / CELL_M)
const cellKey = (ix, iz) => ix * CELL_STRIDE + iz
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v)
const defaultNow = () => globalThis.performance.now()

/**
 * Petak peta format v1 (bentuk keluaran buildTile di vendor/peta-inti/tile.js).
 * @typedef {{key: string, heights: {cells: number, data: number[]},
 *   roads: Array<{id: number, kind: string, name: string|null, lanes: number, width: number,
 *   oneway: boolean, pts: number[]}>}} Tile
 */
/** @typedef {{origin: number[], baseHeight: number}} Index index.json paket peta */
/** @typedef {{id: number, kind: string, name: string|null, lanes: number, oneway: boolean}} RoadInfo */
/**
 * @typedef {{zone: 'road'|'verge'|'offroad'|'edge', road?: RoadInfo, lat?: number, h?: number,
 *   junction?: string}} RoadAnswer
 * lat: + = kiri arah titik jalan; h: arah jalan, maju = (sin h, cos h). junction: id simpang, hanya
 * untuk titik di luar pita jalan tapi di dalam cincin aspal simpang.
 */
/**
 * @typedef {{id: string, key: string, x: number, z: number, ring: number[], box: number[], edge: boolean,
 *   arms: object[], internal: object[], armSegments: object[]}} JunctionRecord
 * Satu simpul 'junction' petak di frame sesi. id = `${kunci petak}/${id simpul}` (id simpul adalah
 * kunci koordinat lokal petak, jadi tidak unik antarpetak). ring: cincin aspal datar; box: [x0, z0, x1, z1]
 * cincin; edge: simpul cukup dekat ke tepi petak untuk juga ada di margin petak tetangga.
 * arms/internal: milik graf inti (lokal petak, road = indeks tile.roads), tidak pernah diubah.
 */

/** @param {unknown} index */
function checkIndex(index) {
  if (!index || typeof index !== 'object') throw new TypeError('RealWorld: index harus objek')
  const { origin, baseHeight } = index
  if (!Array.isArray(origin) || origin.length !== 2 || !origin.every(isFiniteNumber)) {
    throw new TypeError(`RealWorld: index.origin harus [lon, lat] angka hingga, dapat ${JSON.stringify(origin)}`)
  }
  if (!isFiniteNumber(baseHeight)) throw new TypeError(`RealWorld: index.baseHeight harus angka hingga, dapat ${baseHeight}`)
}

/** @param {Tile} tile */
function checkTile(tile) {
  if (!tile || typeof tile !== 'object') throw new TypeError('RealWorld.addTile: petak harus objek')
  const { heights, roads, key } = tile
  const n = heights?.cells
  if (!Number.isInteger(n) || n < 1 || !Array.isArray(heights.data) || heights.data.length !== (n + 1) ** 2) {
    throw new TypeError(`RealWorld.addTile(${key}): heights harus kisi (cells+1)² titik`)
  }
  if (!Array.isArray(roads)) throw new TypeError(`RealWorld.addTile(${key}): roads harus larik`)
}

/** Field jalan yang dijawab ke pemakai; satu objek beku per jalan, tidak dibuat ulang tiap kueri. */
const roadInfo = ({ id, kind, name, lanes, oneway }) => Object.freeze({ id, kind, name, lanes, oneway })

/** Segmen a→b di frame sesi, dengan besaran yang dipakai tiap kueri sudah dihitung. */
function makeSegment([ax, az], [bx, bz], half, road) {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  return { ax, az, dx, dz, len2, invLen: 1 / Math.sqrt(len2), half, road, h: Math.atan2(dx, dz) }
}

/** Titik lokal petak → frame sesi, lewat lon/lat (R6). */
const sessionMapper = (frame, session) => (x, z) => session.toXZ(frame.toLonLat([x, z]))

/**
 * Segmen semua jalan petak dalam frame sesi, dan RoadInfo tiap jalan (indeks sama dengan tile.roads).
 * @param {Tile} tile
 * @param {(x: number, z: number) => number[]} toSession lokal petak → frame sesi
 */
function tileSegments(tile, toSession) {
  const segments = []
  const infos = tile.roads.map(roadInfo)
  for (const [r, road] of tile.roads.entries()) {
    const info = infos[r]
    const half = road.width / 2
    const p = road.pts
    let prev = toSession(p[0], p[1])
    for (let k = 2; k + 1 < p.length; k += 2) {
      const next = toSession(p[k], p[k + 1])
      const seg = makeSegment(prev, next, half, info)
      if (seg.len2 > 0) segments.push(seg)
      prev = next
    }
  }
  return { segments, infos }
}

/**
 * Indeks spasial: sel CELL_M di frame sesi → segmen yang jangkauannya (setengah lebar + bahu)
 * menyentuh sel itu. Titik dalam jangkauan sebuah segmen selalu jatuh di sel yang memuatnya.
 */
function buildCells(segments) {
  const cells = new Map()
  for (const seg of segments) {
    const reach = seg.half + VERGE_M
    const x0 = cellOf(Math.min(seg.ax, seg.ax + seg.dx) - reach)
    const x1 = cellOf(Math.max(seg.ax, seg.ax + seg.dx) + reach)
    const z0 = cellOf(Math.min(seg.az, seg.az + seg.dz) - reach)
    const z1 = cellOf(Math.max(seg.az, seg.az + seg.dz) + reach)
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const key = cellKey(ix, iz)
        const list = cells.get(key)
        if (list) list.push(seg)
        else cells.set(key, [seg])
      }
    }
  }
  return cells
}

/** Jarak titik ke tepi jalan segmen (m): ≤ 0 di badan jalan, (0, VERGE_M] di bahu. */
function depthOf(seg, x, z) {
  const px = x - seg.ax
  const pz = z - seg.az
  const t = Math.min(1, Math.max(0, (px * seg.dx + pz * seg.dz) / seg.len2))
  return Math.hypot(px - seg.dx * t, pz - seg.dz * t) - seg.half
}

/** Segmen yang garis tengahnya paling dekat ke titik (jarak, bukan kedalaman tepi). */
function nearestSegment(list, x, z) {
  let best = null
  let bestDist = Infinity
  for (const seg of list) {
    const dist = depthOf(seg, x, z) + seg.half
    if (dist < bestDist) {
      best = seg
      bestDist = dist
    }
  }
  return best
}

const latOf = (seg, x, z) => ((x - seg.ax) * seg.dz - (z - seg.az) * seg.dx) * seg.invLen

/** Jawaban dari segmen jalan saja (jawaban sebelum Task 5). */
function segmentAnswer(cells, x, z) {
  const list = cells.get(cellKey(cellOf(x), cellOf(z)))
  if (!list) return { zone: 'offroad' }
  const { seg, depth } = deepestSegment(list, x, z)
  if (depth > VERGE_M) return { zone: 'offroad' }
  return { zone: depth <= 0 ? 'road' : 'verge', road: seg.road, lat: latOf(seg, x, z), h: seg.h }
}

/** Segmen dengan tepi paling dalam di sekitar titik; jalan mengalahkan bahu, bahu mengalahkan luar jalan. */
function deepestSegment(list, x, z) {
  let best = null
  let bestDepth = Infinity
  for (const seg of list) {
    const depth = depthOf(seg, x, z)
    if (depth < bestDepth) {
      best = seg
      bestDepth = depth
    }
  }
  return { seg: best, depth: bestDepth }
}

// --- Simpang (Task 5) ---------------------------------------------------------------------

/** Masukkan `item` ke tiap sel CELL_M yang disentuh kotak [x0, z0, x1, z1]. */
function addToCells(cells, item, [x0, z0, x1, z1]) {
  for (let ix = cellOf(x0); ix <= cellOf(x1); ix++) {
    for (let iz = cellOf(z0); iz <= cellOf(z1); iz++) {
      const key = cellKey(ix, iz)
      const list = cells.get(key)
      if (list) list.push(item)
      else cells.set(key, [item])
    }
  }
}

/** Simpang di indeks titik `points` yang berjarak ≤ SAME_JUNCTION_M dari (x, z), atau null. */
function junctionNear(points, x, z) {
  const r = SAME_JUNCTION_M
  for (let ix = cellOf(x - r); ix <= cellOf(x + r); ix++) {
    for (let iz = cellOf(z - r); iz <= cellOf(z + r); iz++) {
      const hit = points.get(cellKey(ix, iz))?.find((j) => Math.hypot(j.x - x, j.z - z) <= r)
      if (hit) return hit
    }
  }
  return null
}

/** Segmen lengan (titik `at` ke tetangganya ke arah lengan) di frame sesi, searah titik jalan. */
function armSegment(roads, infos, arm, toSession) {
  const p = roads[arm.road]?.pts
  const lo = Math.min(arm.at, arm.at + arm.dir)
  if (!p || lo < 0 || 2 * lo + 3 >= p.length) return null
  const a = toSession(p[2 * lo], p[2 * lo + 1])
  const b = toSession(p[2 * lo + 2], p[2 * lo + 3])
  const seg = makeSegment(a, b, roads[arm.road].width / 2, infos[arm.road])
  return seg.len2 > 0 ? seg : null
}

/** Cincin lokal petak → cincin datar sesi dan kotaknya [x0, z0, x1, z1]. */
function sessionRing(ring, toSession) {
  const out = new Array(ring.length)
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < ring.length; i += 2) {
    const [x, z] = toSession(ring[i], ring[i + 1])
    out[i] = x
    out[i + 1] = z
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], z)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], z)
  }
  return { ring: out, box }
}

/** Simpul dalam MARGIN_M (+1 m) dari tepi petaknya: petak tetangga bisa memuat salinannya. */
const nearTileEdge = (node, frame) => {
  const m = MARGIN_M + 1
  return node.x < m || node.z < m || node.x > frame.w - m || node.z > frame.h - m
}

/** @returns {JunctionRecord} */
function junctionRecord(entry, node, ring, toSession) {
  const { key, tile, frame, infos } = entry
  const [x, z] = toSession(node.x, node.z)
  const armSegments = node.arms.map((arm) => armSegment(tile.roads, infos, arm, toSession)).filter(Boolean)
  return {
    id: `${key}/${node.id}`, key, x, z, ...sessionRing(ring, toSession), edge: nearTileEdge(node, frame),
    arms: node.arms, internal: node.internal, armSegments,
  }
}

/**
 * Indeks simpang satu petak dari hasil tileJunctions-nya, bertahap: daftar simpul 'junction' di frame
 * sesi, sel CELL_M → simpang yang kotak cincinnya menyentuh sel (rings), dan sel → simpang menurut titik
 * simpulnya (points, untuk mencari salinan simpang yang sama di petak lain). Jeda di antara batch: batch
 * ditutup begitu memakai budgetMs menurut jam now, dan memuat paling sedikit satu simpang.
 */
function* junctionIndexBuild(entry, { graph, shapes }, session, budgetMs, now) {
  const toSession = sessionMapper(entry.frame, session)
  const index = { list: [], rings: new Map(), points: new Map() }
  let start = now()
  for (const node of graph.nodes) {
    if (node.kind !== 'junction') continue
    if (index.list.length > 0 && now() - start >= budgetMs) {
      yield
      start = now()
    }
    const rec = junctionRecord(entry, node, shapes.get(node.id)?.ring ?? [], toSession)
    index.list.push(rec)
    addToCells(index.points, rec, [rec.x, rec.z, rec.x, rec.z])
    if (rec.ring.length >= 6) addToCells(index.rings, rec, rec.box)
  }
  return index
}

/** Indeks simpang satu petak sekaligus (junctionIndexBuild tanpa jeda), untuk jalur malas #junctionIndex. */
function buildJunctionIndex(entry, computed, session) {
  const steps = junctionIndexBuild(entry, computed, session, Infinity, () => 0)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

/**
 * Simpang yang cincinnya memuat (x, z) di indeks satu petak, atau null. Kalau cincin bertumpuk (di Dago
 * ada simpang berjarak ~7 m yang cincinnya saling memuat pusat), yang pusatnya paling dekat menang.
 */
function ringAt(index, x, z) {
  let best = null
  let bestDist = Infinity
  for (const rec of index.rings.get(cellKey(cellOf(x), cellOf(z))) ?? []) {
    const [x0, z0, x1, z1] = rec.box
    if (x < x0 || x > x1 || z < z0 || z > z1 || !insideRing(rec.ring, x, z)) continue
    const dist = Math.hypot(rec.x - x, rec.z - z)
    if (dist < bestDist) {
      best = rec
      bestDist = dist
    }
  }
  return best
}

/** Kunci petak tetangga (8 arah) yang urut string-nya lebih awal dari `key`. */
function earlierNeighbours(key) {
  const { z, x, y } = parseKey(key)
  const out = []
  for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
    if (x + dx < 0 || y + dy < 0 || x + dx >= 2 ** z || y + dy >= 2 ** z) continue
    const other = tileKey(z, x + dx, y + dy)
    if (other < key) out.push(other)
  }
  return out.sort()
}

export class RealWorld {
  /** @param {Index} index */
  constructor(index) {
    checkIndex(index)
    this.id = 'real'
    this.hasIsland = false
    // Mobil miring mengikuti crossfall dan berdiri di aspal (active-world.js rollAt, contactLift).
    this.hasRoll = true
    this.baseHeight = index.baseHeight
    this.session = makeProjection(...index.origin)
    /** @type {Map<string, {key: string, tile: Tile, frame: object, heights: object, cells: Map<number, object[]>,
     *   infos: RoadInfo[], neighbours: string[], junctions: object|null}>} */
    this.tiles = new Map()
    // Diikat supaya tetap benar kalau dipakai lepas dari instance (const { roadQuery } = world).
    this.roadQuery = this.roadQuery.bind(this)
    this.heightAt = this.heightAt.bind(this)
    this.hasGroundAt = this.hasGroundAt.bind(this)
  }

  /**
   * Memuat (atau mengganti) satu petak. Tidak menghitung simpang: indeksnya dibangun saat pertama
   * dibutuhkan sesudah memo tileJunctions petak ini terisi (#junctionIndex).
   * @param {Tile} tile
   */
  addTile(tile) {
    checkTile(tile)
    const { key } = tile
    const frame = tileFrame(key)
    const { segments, infos } = tileSegments(tile, sessionMapper(frame, this.session))
    const cells = buildCells(segments)
    const neighbours = earlierNeighbours(key)
    this.tiles.set(key, { key, tile, frame, heights: tile.heights, cells, infos, neighbours, junctions: null })
  }

  /** @param {string} key @returns {boolean} true kalau petak itu tadinya dimuat */
  removeTile(key) {
    return this.tiles.delete(key)
  }

  /** true kalau petak di bawah titik sesi (x, z) dimuat; di luarnya heightAt mengembalikan 0. */
  hasGroundAt(x, z) {
    return this.tiles.has(this.tileKeyAt(x, z))
  }

  /** @param {string} key */
  hasTile(key) {
    return this.tiles.has(key)
  }

  /** @returns {string[]} kunci petak yang dimuat, larik baru */
  get loadedKeys() {
    return [...this.tiles.keys()]
  }

  /** @param {number[]} lonLat [lon, lat] @returns {number[]} [x, z] di frame sesi */
  toSession(lonLat) {
    return this.session.toXZ(lonLat)
  }

  /** Kunci petak z16 di bawah titik sesi (frame sesi → lon/lat → ubin). */
  tileKeyAt(x, z) {
    const [lon, lat] = this.session.toLonLat([x, z])
    const t = lonLatToTile(lon, lat, TILE_Z)
    return tileKey(TILE_Z, Math.floor(t.x), Math.floor(t.y))
  }

  /** Kunci petak di bawah titik lookM meter di depan (x, z) menurut arah h (maju = (sin h, cos h)). */
  keyAhead(x, z, h, lookM) {
    return this.tileKeyAt(x + Math.sin(h) * lookM, z + Math.cos(h) * lookM)
  }

  /** true kalau titik lookM meter di depan (x, z) menurut arah h ada di petak yang tidak dimuat. */
  edgeAhead(x, z, h, lookM = 8) {
    return !this.tiles.has(this.keyAhead(x, z, h, lookM))
  }

  /** Tinggi tanah (m) dikurangi baseHeight; 0 kalau petaknya tidak dimuat. */
  heightAt(x, z) {
    const lonLat = this.session.toLonLat([x, z])
    const t = lonLatToTile(lonLat[0], lonLat[1], TILE_Z)
    const tile = this.tiles.get(tileKey(TILE_Z, Math.floor(t.x), Math.floor(t.y)))
    if (!tile) return 0
    const [lx, lz] = tile.frame.toXZ(lonLat)
    return gridHeight(tile.heights, tile.frame, lx, lz) - this.baseHeight
  }

  /**
   * Zona di titik sesi. Hanya petak pemilik titik yang ditanya: margin 20 m petak sudah memuat
   * semua jalan yang badan atau bahunya bisa menjangkau titik di dalam petak.
   * @returns {RoadAnswer}
   */
  roadQuery(x, z) {
    const tile = this.tiles.get(this.tileKeyAt(x, z))
    if (!tile) return { zone: 'edge' }
    const answer = segmentAnswer(tile.cells, x, z)
    if (answer.zone === 'road') return answer
    const index = this.#junctionIndex(tile)
    const rec = index && ringAt(index, x, z)
    if (!rec) return answer
    const id = this.#canonical(rec).id
    const seg = nearestSegment(rec.armSegments, x, z)
    if (!seg) return { zone: 'road', junction: id }
    return { zone: 'road', road: seg.road, lat: latOf(seg, x, z), h: seg.h, junction: id }
  }

  /**
   * Simpang di peta yang dimuat, dalam meter sesi, hanya simpul 'junction' yang memonya sudah terisi.
   * Salinan simpang yang sama dari beberapa petak (≤ SAME_JUNCTION_M) dicatat sekali; tiles urut string,
   * id, x, z, arms, dan internal dari petak pertama. Semua larik dan objek lengan baru.
   * @returns {Array<{id: string, x: number, z: number, tiles: string[], arms: object[], internal: object[]}>}
   */
  junctions() {
    const groups = new Map()
    for (const key of [...this.tiles.keys()].sort()) {
      for (const rec of this.#junctionIndex(this.tiles.get(key))?.list ?? []) {
        const first = this.#canonical(rec)
        const group = groups.get(first)
        if (group) group.tiles.push(key)
        else groups.set(first, { rec: first, tiles: [key] })
      }
    }
    return [...groups.values()].map(({ rec, tiles }) => ({
      id: rec.id, x: rec.x, z: rec.z, tiles,
      arms: rec.arms.map((arm) => ({ ...arm })), internal: rec.internal.map((s) => ({ ...s })),
    }))
  }

  /**
   * Simpang yang cincin aspalnya (frame sesi) memuat titik itu, dengan id dan titik dari junctions().
   * @returns {{id: string, x: number, z: number}|null}
   */
  junctionAt(x, z) {
    const tile = this.tiles.get(this.tileKeyAt(x, z))
    const index = tile && this.#junctionIndex(tile)
    const rec = index && ringAt(index, x, z)
    if (!rec) return null
    const { id, x: jx, z: jz } = this.#canonical(rec)
    return { id, x: jx, z: jz }
  }

  /**
   * Membangun indeks simpang petak `tile` dalam potong kecil untuk antrean berbatas waktu
   * (time-boxed-queue.js), dari memo tileJunctions-nya saja (peekTileJunctions, tidak pernah menghitung).
   * Selesai tanpa jeda kalau `tile` bukan objek petak yang dimuat untuk kuncinya, memonya kosong, atau
   * indeksnya sudah ada. Indeks disimpan di entri petak itu kalau entri belum punya indeks (yang dibangun
   * malas lebih dulu menang). Kalau petak dilepas atau diganti di tengah run, addTile sudah membuat entri
   * baru, jadi indeks lama tidak pernah sampai ke petak yang dimuat.
   * @param {Tile} tile
   * @param {{budgetMs?: number, now?: () => number}} [options] anggaran batch (ms) dan jam (ms), untuk test
   * @returns {Generator<void, void, void>}
   */
  *junctionIndexSteps(tile, { budgetMs = INDEX_BATCH_MS, now = defaultNow } = {}) {
    if (typeof budgetMs !== 'number' || !(budgetMs > 0)) {
      throw new TypeError(`junctionIndexSteps: budgetMs harus angka positif, dapat ${budgetMs}`)
    }
    if (typeof now !== 'function') throw new TypeError('junctionIndexSteps: now harus fungsi')
    const entry = this.tiles.get(tile?.key)
    if (!entry || entry.tile !== tile || entry.junctions) return
    const computed = peekTileJunctions(tile)
    if (!computed) return
    const index = yield* junctionIndexBuild(entry, computed, this.session, budgetMs, now)
    if (!entry.junctions) entry.junctions = index
  }

  /**
   * Indeks simpang petak yang dimuat, dibangun sekali sesudah memo tileJunctions-nya terisi; null selama
   * memo kosong. Hanya membaca memo (peekTileJunctions), tidak pernah menghitung simpang.
   */
  #junctionIndex(entry) {
    if (entry.junctions) return entry.junctions
    const computed = peekTileJunctions(entry.tile)
    if (!computed) return null
    entry.junctions = buildJunctionIndex(entry, computed, this.session)
    return entry.junctions
  }

  /**
   * Salinan simpang yang sama di petak dimuat dengan kunci paling awal (urut string), atau rec sendiri.
   * Hanya simpul dekat tepi petak yang dicari di tetangga yang lebih awal: salinan hanya ada di margin.
   */
  #canonical(rec) {
    if (!rec.edge) return rec
    for (const key of this.tiles.get(rec.key).neighbours) {
      const other = this.tiles.get(key)
      const index = other && this.#junctionIndex(other)
      const hit = index && junctionNear(index.points, rec.x, rec.z)
      if (hit) return hit
    }
    return rec
  }
}
