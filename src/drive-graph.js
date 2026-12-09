// Graf jalan sesi (peta nyata 3, Task 1): jalan OSM tiap petak dalam frame sesi, titik temunya, dan
// kueri ringan untuk mobil AI: titik temu berikutnya, lanjutan yang boleh di sebuah simpul, dan pindah
// ke way yang sama di petak tetangga.
// Indeks per petak dibangun bertahap lewat indexSteps (antrean berbatas waktu, Task 2), tidak pernah di
// langkah fisika. Petak yang belum terindeks (atau setengah jadi) tidak punya lanjutan: kueri memberi
// null atau [], bukan galat.
// Titik temu = kunci titik lokal petak (round(x·10):round(z·10)) yang disentuh ≥ 2 kali menurut indeks
// sentuh inti (vendor/peta-inti/junctions.js), ditambah ujung jalan di dalam kotak petak yang tidak
// menyentuh apa pun (ujung buntu, 1 lengan). Ujung potong margin bukan titik temu: mobil pindah petak
// (handover) sebelum mencapainya.
// R20: tile.roads tidak pernah diubah. Indeks sentuh inti disimpan per larik roads (WeakMap) dan dipakai
// bersama tileJunctions, jadi petak yang sudah diindeks di tempat lain selesai lebih cepat.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h); turn + = belok kiri.
import { growRoadTouches, roadTouches, roadTouchesDone } from '../vendor/peta-inti/junctions.js'

/** Peringkat kelas jalan; *_link = peringkat induknya. Kelas lain: UNKNOWN_RANK. */
export const ROAD_RANK = Object.freeze({
  motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 4, residential: 4,
  living_street: 2, service: 2, track: 1,
  motorway_link: 9, trunk_link: 8, primary_link: 7, secondary_link: 6, tertiary_link: 5,
})
const UNKNOWN_RANK = 3
/** Titik paling banyak yang dikerjakan satu next() indexSteps (indeks sentuh, frame sesi, titik temu). */
export const INDEX_POINTS_PER_STEP = 400
/** nextNode mengabaikan titik temu yang lebih dekat dari ini di depan s (m). */
const NODE_AHEAD_M = 0.5
/** handover: jarak terjauh titik garis tengah ke jalan ber-id sama di petak tetangga (m), spec §5.1. */
const HANDOVER_MAX_M = 1
/** handover: beda arah harus kurang dari ini (rad, 30°), spec §5.1. */
const HANDOVER_MAX_TURN = Math.PI / 6

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
/** Arah dari titik i ke titik j di larik xz datar; maju = (sin h, cos h). */
const headingOf = (xz, i, j) => Math.atan2(xz[2 * j] - xz[2 * i], xz[2 * j + 1] - xz[2 * i + 1])
const rankOf = (kind) => (Object.hasOwn(ROAD_RANK, kind) ? ROAD_RANK[kind] : UNKNOWN_RANK)

function checkDir(dir) {
  if (dir !== 1 && dir !== -1) throw new TypeError(`DriveGraph: dir harus 1 atau -1, dapat ${dir}`)
}

/** @typedef {{tileKey: string, road: number, dir: 1|-1, s: number}} DrivePos */
/**
 * @typedef {{xz: Float64Array, cum: Float64Array, length: number, width: number,
 *   info: {id: number, kind: string, name: string|null, lanes: number, oneway: boolean}, rank: number}} DriveRoad
 * Satu jalan petak di frame sesi; cum[k] = jarak busur titik k. info = RoadInfo RealWorld (objek beku yang sama).
 */

// --- Membangun indeks ----------------------------------------------------------------------
// Ketiga tahap memakai satu anggaran per next() ({left}), supaya satu langkah antrean tidak pernah
// mengerjakan lebih dari INDEX_POINTS_PER_STEP titik.

/** Tahap 1: indeks sentuh inti, lewat growRoadTouches dengan sisa anggaran. */
function* growTouches(roads, budget) {
  budget.left = growRoadTouches(roads, budget.left)
  while (!roadTouchesDone(roads)) {
    yield
    budget.left = growRoadTouches(roads, INDEX_POINTS_PER_STEP)
  }
}

/** Satu jalan dari titik frame sesinya. */
function roadRecord(road, info, xz) {
  const n = xz.length / 2
  const cum = new Float64Array(n)
  for (let k = 1; k < n; k++) {
    cum[k] = cum[k - 1] + Math.hypot(xz[2 * k] - xz[2 * k - 2], xz[2 * k + 1] - xz[2 * k - 1])
  }
  return Object.freeze({ xz, cum, length: n > 0 ? cum[n - 1] : 0, width: road.width, info, rank: rankOf(road.kind) })
}

/** Tahap 2: tiap jalan petak ke frame sesi (lokal → lon/lat → sesi, R6). */
function* sessionRoads(roads, infos, toSession, budget) {
  const out = []
  for (const [r, road] of roads.entries()) {
    const n = road.pts.length / 2
    const xz = new Float64Array(2 * n)
    for (let k = 0; k < n; k++) {
      if (budget.left <= 0) {
        yield
        budget.left = INDEX_POINTS_PER_STEP
      }
      budget.left -= 1
      const [x, z] = toSession(road.pts[2 * k], road.pts[2 * k + 1])
      xz[2 * k] = x
      xz[2 * k + 1] = z
    }
    out.push(roadRecord(road, infos[r], xz))
  }
  return out
}

/** Ujung jalan di dalam kotak petak (bukan ujung potong margin). */
function isInnerEnd(roads, { road, at }, frame) {
  const p = roads[road].pts
  if (at !== 0 && at !== p.length / 2 - 1) return false
  const x = p[2 * at]
  const z = p[2 * at + 1]
  return x >= 0 && z >= 0 && x <= frame.w && z <= frame.h
}

/** Jumlah lengan geometris: titik yang dilewati jalan memberi 2, ujung jalan memberi 1. */
const legsOf = (records, touches) =>
  touches.reduce((n, { road, at }) => n + (at > 0 ? 1 : 0) + (at < records[road].cum.length - 1 ? 1 : 0), 0)

function makeNode(records, touches) {
  const { road, at } = touches[0]
  const { xz } = records[road]
  return Object.freeze({ x: xz[2 * at], z: xz[2 * at + 1], arms: legsOf(records, touches), touches })
}

/** Tahap 3: titik temu (≥ 2 sentuhan, atau ujung buntu di dalam petak) dari indeks sentuh. */
function* touchNodes(roads, records, frame, budget) {
  const nodes = new Map()
  for (const [id, touches] of roadTouches(roads)) {
    if (budget.left <= 0) {
      yield
      budget.left = INDEX_POINTS_PER_STEP
    }
    budget.left -= 1
    if (touches.length >= 2 || isInnerEnd(roads, touches[0], frame)) nodes.set(id, makeNode(records, touches))
  }
  return nodes
}

/** Per jalan: titik temu yang disentuhnya, urut naik menurut at. */
function roadStops(records, nodes) {
  const stops = records.map(() => [])
  for (const [nodeId, node] of nodes) {
    for (const { road, at } of node.touches) stops[road].push({ at, s: records[road].cum[at], nodeId })
  }
  for (const list of stops) list.sort((a, b) => a.at - b.at)
  return stops
}

// --- Kueri -----------------------------------------------------------------------------------

/** k terbesar ≤ n − 2 dengan cum[k] ≤ s. */
function segmentAt(cum, s) {
  let lo = 0
  let hi = cum.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (cum[mid] <= s) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Arah tempuh mobil yang tiba di titik at dengan arah dir. */
function travelHeading(xz, at, dir) {
  const prev = at - dir
  if (prev >= 0 && prev < xz.length / 2) return headingOf(xz, prev, at)
  return headingOf(xz, at, at + dir)
}

/** Sentuhan jalan pos di simpul itu (yang s-nya paling dekat pos.s, untuk jalan yang menyentuh dua kali). */
function arrivalTouch(index, node, pos) {
  const { cum } = index.roads[pos.road]
  let best = null
  for (const t of node.touches) {
    if (t.road !== pos.road) continue
    if (!best || Math.abs(cum[t.at] - pos.s) < Math.abs(cum[best.at] - pos.s)) best = t
  }
  return best
}

/** Semua lengan simpul: {road, at, dir} meninggalkan titik at ke arah at + dir. */
function nodeArms(index, node) {
  const arms = []
  for (const { road, at } of node.touches) {
    if (at > 0) arms.push({ road, at, dir: -1 })
    if (at < index.roads[road].cum.length - 1) arms.push({ road, at, dir: 1 })
  }
  return arms
}

/** Proyeksi titik ke garis tengah jalan: jarak, s, dan arah segmen terdekat. */
function projectOnto(rec, x, z) {
  const { xz, cum } = rec
  let best = { dist: Infinity, s: 0, h: 0 }
  for (let k = 0; k + 1 < cum.length; k++) {
    const ax = xz[2 * k]
    const az = xz[2 * k + 1]
    const dx = xz[2 * k + 2] - ax
    const dz = xz[2 * k + 3] - az
    const len2 = dx * dx + dz * dz
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len2)) : 0
    const dist = Math.hypot(x - ax - dx * t, z - az - dz * t)
    if (dist < best.dist) best = { dist, s: cum[k] + t * (cum[k + 1] - cum[k]), h: Math.atan2(dx, dz) }
  }
  return best
}

export class DriveGraph {
  /** @type {Map<string, {tile: object, roads: DriveRoad[], nodes: Map<string, object>, stops: object[][]}>} */
  #tiles = new Map()

  /** @param {import('./real-world.js').RealWorld} world tiles {key, tile, frame, infos}, session, tileKeyAt */
  constructor(world) {
    if (!(world?.tiles instanceof Map) || typeof world.tileKeyAt !== 'function' || !world.session) {
      throw new TypeError('DriveGraph: world harus punya tiles (Map), session, dan tileKeyAt')
    }
    this.world = world
  }

  /**
   * Membangun indeks petak itu dalam potong kecil untuk antrean: tiap next() mengerjakan paling banyak
   * INDEX_POINTS_PER_STEP titik. Indeks disimpan di akhir, dan hanya kalau petak yang sama masih dimuat
   * dunia. Petak yang tidak dimuat: selesai tanpa jeda, tidak ada indeks.
   * @param {string} tileKey
   * @returns {Generator<void, void, void>}
   */
  *indexSteps(tileKey) {
    const entry = this.world.tiles.get(tileKey)
    if (!entry) return
    const { tile, frame, infos } = entry
    const { session } = this.world
    const toSession = (x, z) => session.toXZ(frame.toLonLat([x, z]))
    const budget = { left: INDEX_POINTS_PER_STEP }
    yield* growTouches(tile.roads, budget)
    const roads = yield* sessionRoads(tile.roads, infos, toSession, budget)
    const nodes = yield* touchNodes(tile.roads, roads, frame, budget)
    if (this.world.tiles.get(tileKey)?.tile !== tile) return
    this.#tiles.set(tileKey, { tile, roads, nodes, stops: roadStops(roads, nodes) })
  }

  /** @param {string} tileKey */
  dropTile(tileKey) {
    this.#tiles.delete(tileKey)
  }

  /** @param {string} tileKey @returns {boolean} */
  isIndexed(tileKey) {
    return this.#tiles.has(tileKey)
  }

  /** @returns {string[]} kunci petak yang terindeks (spawner Task 5) */
  indexedTiles() {
    return [...this.#tiles.keys()]
  }

  /** @returns {DriveRoad|null} jalan ke-`road` petak itu di frame sesi; null kalau belum terindeks */
  road(tileKey, road) {
    return this.#tiles.get(tileKey)?.roads[road] ?? null
  }

  /**
   * Titik garis tengah di jarak busur s (dijepit ke [0, length]); h = arah meningkatnya s.
   * @returns {{x: number, z: number, h: number}|null}
   */
  pointAt(tileKey, road, s) {
    const rec = this.road(tileKey, road)
    if (!rec) return null
    if (!Number.isFinite(s)) throw new TypeError(`DriveGraph.pointAt: s harus angka hingga, dapat ${s}`)
    const { xz, cum, length } = rec
    const t = Math.min(Math.max(s, 0), length)
    const k = segmentAt(cum, t)
    const span = cum[k + 1] - cum[k]
    const f = span > 0 ? (t - cum[k]) / span : 0
    return {
      x: xz[2 * k] + f * (xz[2 * k + 2] - xz[2 * k]),
      z: xz[2 * k + 1] + f * (xz[2 * k + 3] - xz[2 * k + 1]),
      h: headingOf(xz, k, k + 1),
    }
  }

  /**
   * Titik temu pertama di jalan pos yang ≥ NODE_AHEAD_M di depan pos.s menurut pos.dir.
   * Bisa titik temu di margin (milik petak tetangga); sesudah handover tanyakan lagi di petak barunya.
   * @param {DrivePos} pos
   * @returns {{s: number, nodeId: string, x: number, z: number, arms: number}|null}
   */
  nextNode(pos) {
    checkDir(pos?.dir)
    const index = this.#tiles.get(pos.tileKey)
    const list = index?.stops[pos.road]
    if (!list) return null
    const stop = pos.dir === 1
      ? list.find((st) => st.s >= pos.s + NODE_AHEAD_M)
      : list.findLast((st) => st.s <= pos.s - NODE_AHEAD_M)
    if (!stop) return null
    const node = index.nodes.get(stop.nodeId)
    return { s: stop.s, nodeId: stop.nodeId, x: node.x, z: node.z, arms: node.arms }
  }

  /**
   * Jalan keluar dari simpul untuk mobil yang tiba lewat pos: semua lengan kecuali balik ke lengan asal
   * dan kecuali yang melawan oneway (oneway hanya boleh searah urutan titiknya). Kalau tidak ada yang
   * tersisa, lengan asal ditawarkan untuk putar balik (ujung buntu), juga hanya kalau tidak melawan oneway.
   * turn = sudut belok bertanda (rad, + = kiri).
   * @param {DrivePos} pos
   * @param {string} nodeId
   * @returns {Array<{tileKey: string, road: number, dir: 1|-1, s: number, turn: number}>}
   */
  options(pos, nodeId) {
    checkDir(pos?.dir)
    const index = this.#tiles.get(pos.tileKey)
    const node = index?.nodes.get(nodeId)
    const arrival = node && index.roads[pos.road] && arrivalTouch(index, node, pos)
    if (!arrival) return []
    const isBack = (a) => a.road === pos.road && a.at === arrival.at && a.dir === -pos.dir
    const legal = (a) => index.roads[a.road].info.oneway !== true || a.dir === 1
    const arms = nodeArms(index, node).filter(legal)
    const ahead = arms.filter((a) => !isBack(a))
    const chosen = ahead.length > 0 ? ahead : arms
    const hIn = travelHeading(index.roads[pos.road].xz, arrival.at, pos.dir)
    return chosen.map(({ road, at, dir }) => {
      const { xz, cum } = index.roads[road]
      return { tileKey: pos.tileKey, road, dir, s: cum[at], turn: wrapAngle(headingOf(xz, at, at + dir) - hIn) }
    })
  }

  /**
   * Semua lengan geometris simpul (tanpa saring oneway): {road, dir} meninggalkan simpul ke arah dir, s simpul
   * di jalan itu, dan h = arah segmen pertama lengan. Lengan yang terpotong margin petak ikut sejauh petak ini
   * mengenalnya. [] kalau petak belum terindeks atau simpul tidak dikenal.
   * @param {string} tileKey
   * @param {string} nodeId
   * @returns {Array<{tileKey: string, road: number, dir: 1|-1, s: number, h: number}>}
   */
  nodeArms(tileKey, nodeId) {
    const index = this.#tiles.get(tileKey)
    const node = index?.nodes.get(nodeId)
    if (!node) return []
    return nodeArms(index, node).map(({ road, at, dir }) => {
      const { xz, cum } = index.roads[road]
      return { tileKey, road, dir, s: cum[at], h: headingOf(xz, at, at + dir) }
    })
  }

  /**
   * Kedua ujung potongan jalan yang memuat pos, menurut pos.dir: behind = simpul terakhir di belakang pos atau
   * tepat di pos.s, ahead = simpul pertama yang benar-benar di depan. null untuk ujung tanpa simpul (potong
   * margin) atau petak yang belum terindeks.
   * @param {DrivePos} pos
   * @returns {{behind: {nodeId: string, s: number}|null, ahead: {nodeId: string, s: number}|null}}
   */
  pieceEnds(pos) {
    checkDir(pos?.dir)
    const list = this.#tiles.get(pos.tileKey)?.stops[pos.road]
    if (!list) return { behind: null, ahead: null }
    const pick = (st) => (st ? { nodeId: st.nodeId, s: st.s } : null)
    if (pos.dir === 1) {
      return { behind: pick(list.findLast((st) => st.s <= pos.s)), ahead: pick(list.find((st) => st.s > pos.s)) }
    }
    return { behind: pick(list.find((st) => st.s >= pos.s)), ahead: pick(list.findLast((st) => st.s < pos.s)) }
  }

  /**
   * Lanjutan di petak tetangga untuk mobil yang titik garis tengahnya c = pointAt(pos) sudah ada di petak
   * lain (spec §5.1): c diproyeksikan ke jalan ber-id sama di petak itu, ≤ HANDOVER_MAX_M, beda arah
   * < HANDOVER_MAX_TURN; yang terdekat menang. Selalu titik garis tengah, bukan x, z mobil yang bergeser
   * lajur (Task 0). pos sendiri kalau c masih di petaknya; null kalau tidak ada pasangan atau petak
   * tetangga belum terindeks.
   * @param {DrivePos} pos
   * @returns {DrivePos|null}
   */
  handover(pos) {
    checkDir(pos?.dir)
    const c = this.pointAt(pos.tileKey, pos.road, pos.s)
    if (!c) return null
    const key = this.world.tileKeyAt(c.x, c.z)
    if (key === pos.tileKey) return pos
    const index = this.#tiles.get(key)
    if (!index) return null
    const { id } = this.road(pos.tileKey, pos.road).info
    let best = null
    for (const [r, rec] of index.roads.entries()) {
      if (rec.info.id !== id) continue
      const hit = projectOnto(rec, c.x, c.z)
      if (hit.dist > HANDOVER_MAX_M || Math.abs(wrapAngle(hit.h - c.h)) >= HANDOVER_MAX_TURN) continue
      if (!best || hit.dist < best.dist) best = { road: r, s: hit.s, dist: hit.dist }
    }
    return best && { tileKey: key, road: best.road, dir: pos.dir, s: best.s }
  }
}
