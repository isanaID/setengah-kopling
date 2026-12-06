// Petak live (Task 11): satu petak peta dibangun dari internet untuk kunci yang tidak ada di paket
// maupun cache. Sumbernya createSources vendor (Overpass satu permintaan sekali jalan dengan jeda
// ≥ 1 s, ubin Terrarium), lalu buildTile yang sama dengan pembangun paket kemudipeta.
// Murni: tanpa DOM dan three.js; fetch dan decodeImage disuntik lewat sources, jadi dimuat di Node
// (tests/live-tiles.test.js). main.js memberi createSources({ fetch, decodeImage: browserDecodeImage }).
import { buildTile, tileBbox } from '../vendor/peta-inti/index.js'

/**
 * @param {{roadsJson: (bbox: number[]) => Promise<object>,
 *   sampler: (keys: string[]) => Promise<(lon: number, lat: number) => number>}} sources
 *   keluaran createSources vendor
 * @returns {(key: string) => Promise<object>} petak format v1; menolak kalau jaringan gagal
 */
export function createLiveTileLoader(sources) {
  if (typeof sources?.roadsJson !== 'function' || typeof sources?.sampler !== 'function') {
    throw new TypeError('createLiveTileLoader: sources harus punya roadsJson dan sampler (createSources)')
  }
  return async (key) => {
    const [roadsJson, sampleAt] = await Promise.all([sources.roadsJson(tileBbox(key)), sources.sampler([key])])
    return buildTile(key, { roadsJson, sampleAt })
  }
}
