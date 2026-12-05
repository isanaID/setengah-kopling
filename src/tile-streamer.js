// Pemuat petak bertahap: menjaga petak di sekitar mobil tetap termuat di RealWorld. Meminta
// petak dalam loadRadiusM, terdekat dulu, paling banyak MAX_LOADS sekaligus, dan membuang petak
// yang lewat dari dropRadiusM. Pemuatan async (loadTile mengembalikan Promise), jadi tidak
// pernah memakan anggaran frame; update() sendiri hanya menghitung puluhan persegi petak.
// Murni: tanpa DOM dan three.js, dimuat di Node (tests/tile-streamer.test.js).
import { TILE_Z, lonLatToTile, parseKey, tileKey, tileToLonLat } from '../vendor/peta-inti/index.js'

export const LOAD_RADIUS_M = 900
export const DROP_RADIUS_M = 1300
/** Pemuatan yang boleh berjalan bersamaan. */
export const MAX_LOADS = 2

const LAST_TILE = 2 ** TILE_Z - 1
const clampTile = (v) => Math.min(LAST_TILE, Math.max(0, Math.floor(v)))
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * @typedef {'ready'|'loading'|'missing'} TileStatus
 * missing: loadTile memberi null, gagal, atau petaknya rusak; juga petak yang belum pernah diminta.
 */

function checkOptions({ world, loadTile, loadRadiusM, dropRadiusM }) {
  const worldOk = world && typeof world.addTile === 'function' && typeof world.removeTile === 'function'
    && typeof world.toSession === 'function' && typeof world.session?.toLonLat === 'function'
  if (!worldOk) throw new TypeError('TileStreamer: world harus RealWorld (addTile, removeTile, toSession, session)')
  if (typeof loadTile !== 'function') throw new TypeError('TileStreamer: loadTile harus fungsi key → Promise<Tile|null>')
  if (!isFiniteNumber(loadRadiusM) || loadRadiusM <= 0) throw new TypeError(`TileStreamer: loadRadiusM tidak sah: ${loadRadiusM}`)
  if (!isFiniteNumber(dropRadiusM) || dropRadiusM < loadRadiusM) {
    throw new TypeError(`TileStreamer: dropRadiusM (${dropRadiusM}) harus ≥ loadRadiusM (${loadRadiusM})`)
  }
}

/** Kumpulan listener; tiap on…() mengembalikan fungsi untuk berhenti mendengar. */
function listeners() {
  const set = new Set()
  return {
    add(cb) {
      if (typeof cb !== 'function') throw new TypeError('TileStreamer: listener harus fungsi')
      set.add(cb)
      return () => set.delete(cb)
    },
    emit(...args) { for (const cb of [...set]) cb(...args) },
    clear() { set.clear() },
  }
}

export class TileStreamer {
  /**
   * @param {{world: import('./real-world.js').RealWorld, loadTile: (key: string) => Promise<object|null>,
   *   loadRadiusM?: number, dropRadiusM?: number}} options
   */
  constructor({ world, loadTile, loadRadiusM = LOAD_RADIUS_M, dropRadiusM = DROP_RADIUS_M } = {}) {
    checkOptions({ world, loadTile, loadRadiusM, dropRadiusM })
    this.world = world
    this.loadTile = loadTile
    this.loadRadiusM = loadRadiusM
    this.dropRadiusM = dropRadiusM
    /** @type {Map<string, TileStatus>} petak yang sedang dilacak */
    this.state = new Map()
    /** @type {Map<string, Array<(s: TileStatus) => void>>} penunggu whenSettled */
    this.settlers = new Map()
    this.queue = []
    this.inFlight = 0
    this.pos = null
    this.disposed = false
    this.readyListeners = listeners()
    this.dropListeners = listeners()
    this.errorListeners = listeners()
  }

  /** Posisi mobil di frame sesi: buang petak jauh, lalu minta petak dekat yang belum dilacak. */
  update(x, z) {
    if (!isFiniteNumber(x) || !isFiniteNumber(z)) throw new TypeError(`TileStreamer.update: posisi bukan angka hingga (${x}, ${z})`)
    if (this.disposed) return
    this.pos = [x, z]
    this.dropFar()
    this.queue = this.wantedKeys(x, z).filter((key) => !this.state.has(key))
    this.pump()
  }

  /** @returns {TileStatus} */
  status(key) {
    return this.state.get(key) ?? 'missing'
  }

  /** @returns {Promise<TileStatus>} status petak begitu pemuatannya selesai (langsung kalau tidak sedang dimuat) */
  whenSettled(key) {
    if (this.state.get(key) !== 'loading') return Promise.resolve(this.status(key))
    return new Promise((resolve) => {
      const list = this.settlers.get(key) ?? []
      list.push(resolve)
      this.settlers.set(key, list)
    })
  }

  /** @param {(tile: object) => void} cb dipanggil sesudah petak masuk ke world */
  onReady(cb) { return this.readyListeners.add(cb) }
  /** @param {(key: string) => void} cb dipanggil sesudah petak dilepas dari world */
  onDrop(cb) { return this.dropListeners.add(cb) }
  /** @param {(key: string, err: Error) => void} cb pemuatan gagal atau petak rusak (petak jadi missing) */
  onError(cb) { return this.errorListeners.add(cb) }

  /** Berhenti: tidak ada pemuatan baru, dan pemuatan yang selesai belakangan diabaikan. */
  dispose() {
    this.disposed = true
    this.queue = []
    for (const l of [this.readyListeners, this.dropListeners, this.errorListeners]) l.clear()
  }

  /** Jarak (m) dari posisi terakhir ke persegi petak; Infinity sebelum update pertama. */
  distanceTo(key) {
    if (!this.pos) return Infinity
    const { x, y } = parseKey(key)
    return this.distanceToTile(x, y, this.pos[0], this.pos[1])
  }

  distanceToTile(tx, ty, x, z) {
    const [x0, z0] = this.world.toSession(tileToLonLat(tx, ty, TILE_Z))
    const [x1, z1] = this.world.toSession(tileToLonLat(tx + 1, ty + 1, TILE_Z))
    const dx = Math.max(Math.min(x0, x1) - x, 0, x - Math.max(x0, x1))
    const dz = Math.max(Math.min(z0, z1) - z, 0, z - Math.max(z0, z1))
    return Math.hypot(dx, dz)
  }

  /** Kunci petak dalam loadRadiusM dari (x, z), terdekat dulu. */
  wantedKeys(x, z) {
    const r = this.loadRadiusM
    const toTile = (px, pz) => {
      const [lon, lat] = this.world.session.toLonLat([px, pz])
      return lonLatToTile(lon, lat, TILE_Z)
    }
    const nw = toTile(x - r, z - r)
    const se = toTile(x + r, z + r)
    const found = []
    for (let ty = clampTile(nw.y); ty <= clampTile(se.y); ty++) {
      for (let tx = clampTile(nw.x); tx <= clampTile(se.x); tx++) {
        const d = this.distanceToTile(tx, ty, x, z)
        if (d <= r) found.push({ key: tileKey(TILE_Z, tx, ty), d })
      }
    }
    return found.sort((a, b) => a.d - b.d).map((f) => f.key)
  }

  /** Petak siap atau missing yang lewat dropRadiusM dilepas; yang sedang dimuat diperiksa saat selesai. */
  dropFar() {
    for (const [key, status] of this.state) {
      if (status === 'loading' || this.distanceTo(key) <= this.dropRadiusM) continue
      this.state.delete(key)
      if (status === 'ready') {
        this.world.removeTile(key)
        this.dropListeners.emit(key)
      }
    }
  }

  pump() {
    while (!this.disposed && this.inFlight < MAX_LOADS && this.queue.length > 0) {
      const key = this.queue.shift()
      if (!this.state.has(key)) this.start(key)
    }
  }

  start(key) {
    this.state.set(key, 'loading')
    this.inFlight++
    let loading
    try {
      loading = Promise.resolve(this.loadTile(key))
    } catch (err) {
      loading = Promise.reject(err)
    }
    loading.then((tile) => this.finish(key, tile), (err) => this.fail(key, err))
  }

  /** Petak selesai dimuat: masuk ke world, kecuali streamer sudah berhenti atau mobil sudah jauh. */
  finish(key, tile) {
    this.inFlight--
    if (this.disposed || this.distanceTo(key) > this.dropRadiusM) return this.forget(key)
    if (tile == null) return this.done(key, 'missing')
    try {
      if (tile.key !== key) throw new Error(`Petak ${key} memuat kunci lain (${tile.key}).`)
      this.world.addTile(tile)
    } catch (err) {
      return this.fail(key, err, false)
    }
    this.done(key, 'ready')
    this.readyListeners.emit(tile)   // terakhir: listener yang melempar tidak merusak status streamer
  }

  fail(key, err, countLoad = true) {
    if (countLoad) this.inFlight--
    if (this.disposed) return this.forget(key)
    this.done(key, 'missing')
    this.errorListeners.emit(key, err instanceof Error ? err : new Error(String(err)))
  }

  /** Petak tidak dilacak lagi (streamer berhenti atau mobil sudah jauh); diminta lagi kalau perlu. */
  forget(key) {
    this.state.delete(key)
    this.settle(key)
    this.pump()
  }

  done(key, status) {
    this.state.set(key, status)
    this.settle(key)
    this.pump()
  }

  settle(key) {
    const list = this.settlers.get(key)
    if (!list) return
    this.settlers.delete(key)
    for (const resolve of list) resolve(this.status(key))
  }
}
