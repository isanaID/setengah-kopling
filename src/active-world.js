// Dunia aktif: satu tempat yang menjawab "jalan apa di sini" dan "setinggi apa tanah di sini"
// untuk fisika mobil (car.js) dan loop utama (main.js). Bawaannya bundaran (world.js + hills.js);
// dunia peta nyata (Task 7) menggantinya lewat setWorld. scenario.js, traffic.js, dan
// world-scene.js tetap memakai world.js/hills.js langsung karena khusus bundaran.
// Tanpa three.js: dimuat di Node (tests/render-split.test.js).
import { roadQuery as roundaboutRoadQuery } from './world.js'
import { heightAt as roundaboutHeightAt } from './hills.js'

/**
 * Kontrak dunia.
 * @typedef {object} World
 * @property {string} id
 * @property {(x: number, z: number) => {zone: string}} roadQuery
 * @property {(x: number, z: number) => number} heightAt tinggi tanah (m, y ke atas)
 * @property {boolean} hasIsland true kalau main.js harus mendorong mobil keluar dari pulau bundaran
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
