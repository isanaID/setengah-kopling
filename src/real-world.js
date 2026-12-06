// Dunia peta nyata: menjawab "jalan apa di sini" dan "setinggi apa tanah di sini" dari petak
// peta yang sedang dimuat, untuk dipasang lewat setWorld (src/active-world.js).
// Frame sesi = makeProjection(...index.origin), origin [lon, lat]; x timur, z selatan, meter.
// Titik petak masuk ke frame sesi lewat lon/lat (frame petak toLonLat → frame sesi toXZ,
// ruling R6), bukan digeser offset. Jalan disimpan per petak (kunci petak + urutan), tidak
// pernah per id OSM saja: satu way yang terpotong di dua petak membawa id yang sama di keduanya.
// Tanpa three.js: dimuat di Node (tests/render-split.test.js).
import {
  TILE_Z, tileFrame, tileKey, makeProjection, lonLatToTile, gridHeight,
} from '../vendor/peta-inti/index.js'

/** Lebar pita bahu di luar tepi jalan (m), sama dengan world.js (arm verge = halfW + 1.2). */
export const VERGE_M = 1.2
/** Sisi sel indeks spasial (m). */
export const CELL_M = 16
/** Pengali kunci sel: kunci unik selama |iz| < CELL_STRIDE / 2, yaitu ±524 km dari origin. */
const CELL_STRIDE = 65536

const cellOf = (v) => Math.floor(v / CELL_M)
const cellKey = (ix, iz) => ix * CELL_STRIDE + iz
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * Petak peta format v1 (bentuk keluaran buildTile di vendor/peta-inti/tile.js).
 * @typedef {{key: string, heights: {cells: number, data: number[]},
 *   roads: Array<{id: number, kind: string, name: string|null, lanes: number, width: number,
 *   oneway: boolean, pts: number[]}>}} Tile
 */
/** @typedef {{origin: number[], baseHeight: number}} Index index.json paket peta */
/** @typedef {{id: number, kind: string, name: string|null, lanes: number, oneway: boolean}} RoadInfo */
/**
 * @typedef {{zone: 'road'|'verge'|'offroad'|'edge', road?: RoadInfo, lat?: number, h?: number}} RoadAnswer
 * lat: + = kiri arah titik jalan; h: arah jalan, maju = (sin h, cos h).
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

/**
 * Segmen semua jalan petak dalam frame sesi. Tiap titik lokal petak lewat lon/lat (R6).
 * @param {Tile} tile
 * @param {{toLonLat: Function}} frame frame lokal petak
 * @param {{toXZ: Function}} session frame sesi
 */
function tileSegments(tile, frame, session) {
  const toSession = (x, z) => session.toXZ(frame.toLonLat([x, z]))
  const segments = []
  for (const road of tile.roads) {
    const info = roadInfo(road)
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
  return segments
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

export class RealWorld {
  /** @param {Index} index */
  constructor(index) {
    checkIndex(index)
    this.id = 'real'
    this.hasIsland = false
    this.baseHeight = index.baseHeight
    this.session = makeProjection(...index.origin)
    /** @type {Map<string, {frame: object, heights: object, cells: Map<number, object[]>}>} */
    this.tiles = new Map()
    // Diikat supaya tetap benar kalau dipakai lepas dari instance (const { roadQuery } = world).
    this.roadQuery = this.roadQuery.bind(this)
    this.heightAt = this.heightAt.bind(this)
  }

  /** Memuat (atau mengganti) satu petak. @param {Tile} tile */
  addTile(tile) {
    checkTile(tile)
    const frame = tileFrame(tile.key)
    const cells = buildCells(tileSegments(tile, frame, this.session))
    this.tiles.set(tile.key, { frame, heights: tile.heights, cells })
  }

  /** @param {string} key @returns {boolean} true kalau petak itu tadinya dimuat */
  removeTile(key) {
    return this.tiles.delete(key)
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
    const list = tile.cells.get(cellKey(cellOf(x), cellOf(z)))
    if (!list) return { zone: 'offroad' }
    const { seg, depth } = deepestSegment(list, x, z)
    if (depth > VERGE_M) return { zone: 'offroad' }
    const lat = ((x - seg.ax) * seg.dz - (z - seg.az) * seg.dx) * seg.invLen
    return { zone: depth <= 0 ? 'road' : 'verge', road: seg.road, lat, h: seg.h }
  }
}
