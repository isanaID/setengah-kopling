// Tingkat lalu lintas peta nyata (peta nyata 3, Task 6): nilai <select id="mapTraffic"> di menu peta
// → jumlah mobil AI MapTraffic saat sesi peta dimulai (src/main.js driveMap). Test:
// tests/map-traffic-setting.test.js.

/** Jumlah mobil AI per tingkat; kunci = nilai option di index.html. */
export const TRAFFIC_LEVELS = Object.freeze({ off: 0, medium: 8, busy: 12 })

const DEFAULT_LEVEL = 'medium'

/**
 * @param {unknown} value nilai tersimpan settings.mapTraffic
 * @returns {'off'|'medium'|'busy'} tingkat itu; nilai yang bukan tingkat (termasuk kunci prototipe) dibaca Sedang
 */
export function trafficLevel(value) {
  return typeof value === 'string' && Object.hasOwn(TRAFFIC_LEVELS, value) ? value : DEFAULT_LEVEL
}

/** @param {unknown} value nilai tersimpan settings.mapTraffic @returns {number} jumlah mobil (trafficLevel) */
export function trafficCount(value) {
  return TRAFFIC_LEVELS[trafficLevel(value)]
}
