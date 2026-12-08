// Dunia aktif: satu tempat yang menjawab "jalan apa di sini" dan "setinggi apa tanah di sini"
// untuk fisika mobil (car.js) dan loop utama (main.js). Bawaannya bundaran (world.js + hills.js);
// dunia peta nyata (Task 7) menggantinya lewat setWorld. scenario.js, traffic.js, dan
// world-scene.js tetap memakai world.js/hills.js langsung karena khusus bundaran.
// Tanpa three.js: dimuat di Node (tests/render-split.test.js).
import { roadQuery as roundaboutRoadQuery } from './world.js'
import { heightAt as roundaboutHeightAt } from './hills.js'
import { ASPHALT_LIFT } from './road-ribbon.js'

/**
 * Kontrak dunia.
 * @typedef {object} World
 * @property {string} id
 * @property {(x: number, z: number) => {zone: string}} roadQuery
 * @property {(x: number, z: number) => number} heightAt tinggi tanah (m, y ke atas)
 * @property {boolean} hasIsland true kalau main.js harus mendorong mobil keluar dari pulau bundaran
 * @property {boolean} [hasRoll] true kalau mobil miring mengikuti crossfall dan berdiri di aspal
 *   (ASPHALT_LIFT di atas mesh tanah): dunia peta nyata. Opsional; bundaran tidak punya.
 * @property {(x: number, z: number) => boolean} [hasGroundAt] true kalau tanah di titik itu dimuat
 *   (heightAt bermakna). Opsional; dunia tanpa method ini dianggap selalu dimuat.
 */

/** @type {Readonly<World>} */
export const ROUNDABOUT_WORLD = Object.freeze({
  id: 'roundabout',
  roadQuery: roundaboutRoadQuery,
  heightAt: roundaboutHeightAt,
  hasIsland: true,
})

/** @type {World} */
let active = ROUNDABOUT_WORLD

/**
 * Memeriksa kontrak dunia; gagal keras supaya dunia rusak tidak diam-diam menjawab undefined.
 * @param {unknown} w
 */
function assertWorld(w) {
  if (!w || typeof w !== 'object') throw new TypeError('setWorld: dunia harus objek')
  if (typeof w.id !== 'string' || w.id === '') throw new TypeError('setWorld: id harus string tidak kosong')
  if (typeof w.roadQuery !== 'function') throw new TypeError(`setWorld(${w.id}): roadQuery harus fungsi`)
  if (typeof w.heightAt !== 'function') throw new TypeError(`setWorld(${w.id}): heightAt harus fungsi`)
  if (typeof w.hasIsland !== 'boolean') throw new TypeError(`setWorld(${w.id}): hasIsland harus boolean`)
  if (w.hasGroundAt !== undefined && typeof w.hasGroundAt !== 'function') {
    throw new TypeError(`setWorld(${w.id}): hasGroundAt harus fungsi kalau ada`)
  }
}

/** @param {World} w */
export function setWorld(w) {
  assertWorld(w)
  active = w
}

/** @returns {World} */
export function getWorld() {
  return active
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {{zone: string}}
 */
export function roadQuery(x, z) {
  return active.roadQuery(x, z)
}

/**
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function heightAt(x, z) {
  return active.heightAt(x, z)
}

/**
 * true kalau tanah dunia aktif di (x, z) dimuat. Dunia tanpa hasGroundAt (bundaran) selalu true.
 * Di peta nyata false untuk petak yang belum dimuat, sedang dimuat, atau gagal: heightAt di sana 0.
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function hasGroundAt(x, z) {
  return active.hasGroundAt === undefined || active.hasGroundAt(x, z) === true
}

/**
 * Pitch badan mobil dari tinggi dunia aktif di as depan dan belakang: rumus yang sama dengan
 * hills.pitchAt, sehingga di bundaran hasilnya identik bit demi bit.
 * @param {number} x
 * @param {number} z
 * @param {number} h heading (rad)
 * @param {number} wheelbase (m)
 * @returns {number}
 */
export function pitchAt(x, z, h, wheelbase) {
  const dx = (wheelbase / 2) * Math.sin(h)
  const dz = (wheelbase / 2) * Math.cos(h)
  return Math.atan2(heightAt(x + dx, z + dz) - heightAt(x - dx, z - dz), wheelbase)
}

/**
 * true kalau dunia aktif memakai roll dan lift aspal (hanya tepat `true`, bukan nilai truthy lain).
 * @returns {boolean}
 */
export function worldHasRoll() {
  return active.hasRoll === true
}

/**
 * Roll badan mobil dari tinggi dunia aktif di sisi kiri dan kanan, track meter terpisah.
 * Rad, + = sisi kiri lebih tinggi; kiri dari heading h = (cos h, −sin h). Tepat 0 di dunia tanpa
 * hasRoll, sehingga bundaran tidak berubah.
 * @param {number} x
 * @param {number} z
 * @param {number} h heading (rad)
 * @param {number} track jarak roda kiri-kanan (m)
 * @returns {number}
 */
export function rollAt(x, z, h, track) {
  if (!worldHasRoll()) return 0
  const lx = (track / 2) * Math.cos(h)
  const lz = -(track / 2) * Math.sin(h)
  return Math.atan2(heightAt(x + lx, z + lz) - heightAt(x - lx, z - lz), track)
}

/**
 * Tinggi titik kontak roda di atas heightAt (m): aspal peta nyata digambar ASPHALT_LIFT di atas
 * mesh tanah, bundaran tidak.
 * @returns {number}
 */
export function contactLift() {
  return worldHasRoll() ? ASPHALT_LIFT : 0
}
