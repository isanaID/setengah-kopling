// Satu sesi menyetir di paket peta: dunia RealWorld, pemuat petak bertahap, jalan minimap per
// petak termuat, garis rute, dan pose awal mobil di titik A menghadap rute. main.js memasang
// dunia dan streamer ini; render.js (lewat view.setWorld) membangun mesh petaknya.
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
 * @param {{index: object, tiles: Map<string, object>, getTile: (key: string) => Promise<object|null>}} pack
 *   index dan tiles dari mapStore.loadPack; getTile = mapStore.getTile (petak live, Task 11)
 * @returns {{name: string, world: RealWorld, streamer: TileStreamer, start: {x: number, z: number, h: number},
 *   route: Float64Array, roads: Map<string, object[]>, dispose: () => void}}
 *   roads: kunci petak → polyline jalan minimap (meter sesi), diisi saat petak siap, dihapus saat dibuang.
 */
export function createMapSession({ index, tiles, getTile }) {
  const world = new RealWorld(index)
  const start = routeStart(world, index.route)
  const loadTile = async (key) => tiles.get(key) ?? (await getTile(key)) ?? null
  const streamer = new TileStreamer({ world, loadTile })
  const roads = new Map()
  const lonLatToSession = (lonLat) => world.toSession(lonLat)
  streamer.onReady((tile) => roads.set(tile.key, minimapRoads(tile, tileToSession(tileFrame(tile.key), lonLatToSession))))
  streamer.onDrop((key) => roads.delete(key))
  return {
    name: typeof index.name === 'string' ? index.name : '',
    world, streamer, start, roads,
    route: routeLine(world, index.route),
    dispose: () => streamer.dispose(),
  }
}
