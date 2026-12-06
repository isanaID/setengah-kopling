// Petak live (Task 11): satu petak peta dibangun dari internet untuk kunci yang tidak ada di paket
// maupun cache. Sumbernya createSources vendor (Overpass satu permintaan sekali jalan dengan jeda
// ≥ 1 s, ubin Terrarium; Terrarium diminta lebih dulu), lalu buildTile yang sama dengan pembangun paket kemudipeta.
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
  // Terrarium dulu: offline ia gagal dalam milidetik, sebelum permintaan Overpass masuk antrean
  // bersama (antrean itu tidak bisa dibatalkan). Ubin z13 dipakai 8×8 petak z16 dan di-cache.
  return async (key) => {
    const sampleAt = await sources.sampler([key])
    const roadsJson = await sources.roadsJson(tileBbox(key))
    return buildTile(key, { roadsJson, sampleAt })
  }
}
