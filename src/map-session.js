// Satu sesi menyetir di paket peta: dunia RealWorld, pemuat petak bertahap, jalan minimap per
// petak termuat, garis rute, dan pose awal mobil di titik A menghadap rute. Petak di luar paket
// diambil dari cache, lalu live dari internet (Task 11) dan disimpan ke cache. main.js memasang
// dunia dan streamer ini; render.js (lewat view.setWorld) membangun mesh petaknya, termasuk
// garis rute kuning di jalan dari routeLonLat.
// Murni: tanpa DOM dan three.js, dimuat di Node (tests/map-session.test.js).
import { RealWorld } from './real-world.js'
import { TileStreamer } from './tile-streamer.js'
import { minimapRoads, tileToSession } from './tile-geometry.js'
import { tileFrame } from '../vendor/peta-inti/index.js'

/** Titik rute sedekat ini dengan A tidak dipakai untuk arah awal (m). */
const MIN_HEADING_M = 1

const isLonLat = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])

function checkRoute(route) {
  if (!isLonLat(route?.a) || !Array.isArray(route.lonlat) || route.lonlat.length < 2 || !route.lonlat.every(isLonLat)) {
    throw new Error('Paket peta ini tidak memuat rute yang bisa dipakai (titik A dan garis rute).')
  }
}

/**
 * Pose awal: di route.a, menghadap titik rute pertama yang ≥ 1 m dari A (maju = (sin h, cos h)).
 * @param {RealWorld} world
 * @param {{a: number[], lonlat: number[][]}} route index.route paket
 * @returns {{x: number, z: number, h: number}}
 */
export function routeStart(world, route) {
  checkRoute(route)
  const [x, z] = world.toSession(route.a)
  for (const p of route.lonlat) {
    const [px, pz] = world.toSession(p)
    if (Math.hypot(px - x, pz - z) >= MIN_HEADING_M) return { x, z, h: Math.atan2(px - x, pz - z) }
  }
  throw new Error('Rute di paket peta ini terlalu pendek untuk menentukan arah awal.')
}

/** Garis rute dalam meter sesi, datar [x0, z0, x1, z1, …]. @returns {Float64Array} */
export function routeLine(world, route) {
  checkRoute(route)
  const line = new Float64Array(route.lonlat.length * 2)
  route.lonlat.forEach((p, i) => line.set(world.toSession(p), 2 * i))
  return line
}

/**
 * Petak live: diambil liveTile lalu disimpan lewat putTile, supaya pemuatan berikutnya datang dari
 * cache. Gagal menyimpan tidak membatalkan petaknya (mobil tetap bisa memakainya sekarang).
 * @returns {((key: string) => Promise<object|null>)|null} null kalau tidak ada liveTile
 */
function liveLoader({ liveTile, putTile, onSaveError }) {
  if (typeof liveTile !== 'function') return null
  return async (key) => {
    const tile = (await liveTile(key)) ?? null
    if (tile?.key === key && typeof putTile === 'function') {
      try {
        await putTile(tile)
      } catch (err) {
        onSaveError(key, err)
      }
    }
    return tile
  }
}

const logSaveError = (key, err) => console.error(`Petak ${key} tidak bisa disimpan ke cache`, err)
const logCacheError = (key, err) => console.error(`Cache petak tidak bisa dibaca (pertama: ${key}); petak diambil live`, err)

/**
 * Pembaca cache yang tidak pernah menolak: cache yang gagal dibaca (IndexedDB rusak atau tertutup)
 * dihitung tidak ada, supaya petaknya lanjut ke tahap live. Galatnya dicatat sekali per sesi,
 * karena kalau IndexedDB rusak, tiap petak gagal dengan sebab yang sama.
 * @returns {(key: string) => Promise<object|null>}
 */
function cacheReader(getTile, onCacheError) {
  let logged = false
  return async (key) => {
    try {
      return (await getTile(key)) ?? null
    } catch (err) {
      if (!logged) onCacheError(key, err)
      logged = true
      return null
    }
  }
}

/**
 * @param {{index: object, tiles: Map<string, object>, getTile: (key: string) => Promise<object|null>,
 *   putTile?: (tile: object) => Promise<void>, liveTile?: (key: string) => Promise<object|null>,
 *   onSaveError?: (key: string, err: Error) => void, onCacheError?: (key: string, err: Error) => void}} deps
 *   index dan tiles dari mapStore.loadPack; getTile/putTile = cache petak live (mapStore);
 *   liveTile = pembangun petak dari internet (live-tiles.js). Rantai: paket, cache, lalu live.
 *   getTile yang menolak dihitung cache kosong; onCacheError dipanggil sekali untuk galat pertamanya.
 * @returns {{name: string, world: RealWorld, streamer: TileStreamer, start: {x: number, z: number, h: number},
 *   route: Float64Array, routeLonLat: number[][], roads: Map<string, object[]>, dispose: () => void}}
 *   route: garis rute dalam meter sesi (minimap, panduan rute); routeLonLat: index.route.lonlat
 *   (garis rute di mesh petak); roads: kunci petak → polyline jalan minimap (meter sesi), diisi
 *   saat petak siap, dihapus saat dibuang.
 */
export function createMapSession({
  index, tiles, getTile, putTile, liveTile, onSaveError = logSaveError, onCacheError = logCacheError,
}) {
  const world = new RealWorld(index)
  const start = routeStart(world, index.route)
  const readCache = cacheReader(getTile, onCacheError)
  const loadTile = async (key) => tiles.get(key) ?? (await readCache(key))
  const loadLive = liveLoader({ liveTile, putTile, onSaveError })
  const streamer = new TileStreamer({ world, loadTile, loadLive })
  const roads = new Map()
  const lonLatToSession = (lonLat) => world.toSession(lonLat)
  streamer.onReady((tile) => roads.set(tile.key, minimapRoads(tile, tileToSession(tileFrame(tile.key), lonLatToSession))))
  streamer.onDrop((key) => roads.delete(key))
  return {
    name: typeof index.name === 'string' ? index.name : '',
    world, streamer, start, roads,
    route: routeLine(world, index.route),
    routeLonLat: index.route.lonlat,
    dispose: () => streamer.dispose(),
  }
}

/** Paket, atau null kalau start ini sudah didahului pilihan lain (galatnya pun tidak relevan lagi). */
async function packOrNull(loadPack, id, isLatest) {
  try {
    const pack = await loadPack(id)
    return isLatest() ? pack : null
  } catch (e) {
    if (isLatest()) throw e
    return null
  }
}

/**
 * Pencatat galat petak untuk konsol: hanya kegagalan pertama tiap petak; coba ulang yang gagal lagi
 * (repeat dari TileStreamer.onError) tidak dicatat, supaya offline tidak membanjiri konsol.
 * @param {(...args: unknown[]) => void} log
 * @returns {(key: string, err: Error, repeat?: boolean) => void}
 */
export function createFailureLog(log = console.error) {
  return (key, err, repeat = false) => {
    if (!repeat) log(`Petak ${key} tidak bisa dimuat`, err)
  }
}

/**
 * Sesi baru dari paket: tampil di view, lalu menunggu petak di bawah titik awal.
 * @returns {Promise<{next: object, status: string}>} status whenSettled petak awal
 */
async function openSession(pack, store, view) {
  const next = createMapSession({ index: pack.index, tiles: pack.tiles, ...store })
  next.streamer.onError(createFailureLog())
  view.setWorld('real', { streamer: next.streamer, route: next.routeLonLat })
  const { x, z } = next.start
  next.streamer.update(x, z)
  return { next, status: await next.streamer.whenSettled(next.world.tileKeyAt(x, z)) }
}

/**
 * Memulai dan mengakhiri sesi peta supaya pilihan terakhir menang: tiap start() dan end() menaikkan
 * token, dan start() yang mendapati token berubah sesudah menunggu (paket atau petak di bawah A)
 * mundur dan membuang sesinya. Dunia aktif, view, dan kait menyetir diberikan dari luar (main.js).
 * @param {{ loadPack: (id: string) => Promise<{index: object, tiles: Map<string, object>}>,
 *   getTile: (key: string) => Promise<object|null>, putTile?: (tile: object) => Promise<void>,
 *   liveTile?: (key: string) => Promise<object|null>, setWorld: (world: object) => void, roundabout: object,
 *   view: {setWorld: (kind: string, opts?: object) => void}, onDrive: (session: object) => void }} deps
 * @returns {{ start: (id: string) => Promise<object|null>, end: () => void, readonly session: object|null }}
 *   start() mengembalikan sesi yang disetir, atau null kalau sudah didahului pilihan lain.
 */
export function createMapLauncher({ loadPack, getTile, putTile, liveTile, setWorld, roundabout, view, onDrive }) {
  const store = { getTile, putTile, liveTile }
  let token = 0
  let session = null

  function end() {
    token++
    if (session) {
      session.dispose()
      session = null
    }
    setWorld(roundabout)
    view.setWorld('roundabout')
  }

  async function start(id) {
    end()
    const mine = token
    const isLatest = () => mine === token
    const pack = await packOrNull(loadPack, id, isLatest)
    if (!pack) return null
    const { next, status } = await openSession(pack, store, view)
    if (!isLatest()) {
      next.dispose()
      return null
    }
    if (status !== 'ready') {
      end()
      next.dispose()
      throw new Error('Titik awal rute tidak ada di paket peta ini.')
    }
    session = next
    setWorld(next.world)
    onDrive(next)
    return next
  }

  return { start, end, get session() { return session } }
}

/** Petak di bawah titik A sesi sudah siap di streamer. */
const startTileReady = ({ world, streamer, start }) => streamer.status(world.tileKeyAt(start.x, start.z)) === 'ready'

/**
 * Reset ke titik A di tengah menyetir. Sesudah mobil jauh dari A, petak A sudah dibuang: tanpa
 * penahan, tinggi mobil dihitung dari petak kosong (0) dan mobil langsung menyetir di petak yang
 * belum ada. Penahan memindah mobil ke A, meminta petak di sekitar A, dan selama petak A belum
 * siap langkah fisikanya dilewati: pose dan v = 0 ditahan, car.y/pitch/roll tidak dihitung ulang. Begitu
 * petaknya siap, tinggi mobil dihitung dari petak itu dan menyetir lanjut.
 * @returns {{ reset: (car: object, session: object, place: (pose: object) => void) => void,
 *   holds: (car: object, session: object|null) => boolean, clear: () => void }}
 *   reset: place = resetCar dari main.js (car.reset dan teman-temannya). holds: dipanggil tiap
 *   langkah; true berarti langkah fisika mobil dilewati.
 */
export function createStartHold() {
  let holding = false
  return {
    reset(car, session, place) {
      const { x, z } = session.start
      session.streamer.update(x, z)
      const { y, pitch, roll } = car
      place(session.start)
      holding = !startTileReady(session)
      if (holding) {
        car.y = y
        car.pitch = pitch
        car.roll = roll
      }
    },
    holds(car, session) {
      if (!holding) return false
      if (session && !startTileReady(session)) {
        car.v = 0
        return true
      }
      holding = false
      if (session) car.sync()
      return false
    },
    clear() { holding = false },
  }
}
