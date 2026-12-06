// Petak live (Task 11): createSources vendor (fetch + decodeImage disuntik) disambung ke buildTile
// untuk satu kunci petak: roadsJson(tileBbox(key)) dan sampler([key]). Jaringan palsu: satu badan
// Overpass kecil dan ubin Terrarium RGBA 256×256 yang semuanya bertinggi 720 m.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLiveTileLoader } from '../src/live-tiles.js'
import { createSources, lonLatToTile, tileKey, tileFrame, tileBbox } from '../vendor/peta-inti/index.js'

const C = lonLatToTile(107.6098, -6.9147, 16)
const KEY = tileKey(16, Math.floor(C.x), Math.floor(C.y))
const FRAME = tileFrame(KEY)
const lonLatIn = (fx, fz) => FRAME.toLonLat([FRAME.w * fx, FRAME.h * fz])
const OVERPASS = {
  elements: [{
    type: 'way', id: 7, tags: { highway: 'residential', name: 'Jalan Uji' },
    geometry: [lonLatIn(-0.1, 0.5), lonLatIn(1.1, 0.5)].map(([lon, lat]) => ({ lon, lat })),
  }],
}

/** RGBA Terrarium: tinggi = R·256 + G + B/256 − 32768; 720 m = (130, 208, 0). */
function terrarium720() {
  const rgba = new Uint8ClampedArray(256 * 256 * 4)
  for (let i = 0; i < rgba.length; i += 4) rgba.set([130, 208, 0, 255], i)
  return { rgba, w: 256, h: 256 }
}

function fakeNetwork() {
  const requests = []
  const fetch = async (url, init = {}) => {
    requests.push({ url, method: init.method ?? 'GET', body: init.body?.toString() ?? '' })
    if (url.includes('terrarium')) return { ok: true, status: 200, blob: async () => 'png' }
    return { ok: true, status: 200, text: async () => JSON.stringify(OVERPASS) }
  }
  return { fetch, requests }
}

test('a live tile is buildTile(key, roadsJson of tileBbox(key), sampler([key])) with v 1 and the same key', async () => {
  const net = fakeNetwork()
  const sources = createSources({ fetch: net.fetch, decodeImage: async () => terrarium720(), sleep: async () => {} })
  const liveTile = createLiveTileLoader(sources)
  const tile = await liveTile(KEY)
  assert.equal(tile.v, 1)
  assert.equal(tile.key, KEY)
  assert.ok(tile.heights.data.every((h) => Math.abs(h - 720) < 1e-6), 'tinggi dari ubin Terrarium')
  assert.equal(tile.roads.length, 1)
  assert.equal(tile.roads[0].name, 'Jalan Uji')
  const overpass = net.requests.filter((r) => r.method === 'POST')
  assert.equal(overpass.length, 1, 'satu permintaan Overpass per petak')
  const [w, s, e, n] = tileBbox(KEY)
  assert.ok(decodeURIComponent(overpass[0].body.replace(/\+/g, ' ')).includes(`(${s},${w},${n},${e})`), 'kotak Overpass = tileBbox(key)')
})

test('a failing network rejects, so the streamer marks the tile missing', async () => {
  const fetch = async () => { throw new TypeError('Failed to fetch') }
  const liveTile = createLiveTileLoader(createSources({ fetch, decodeImage: async () => terrarium720(), sleep: async () => {} }))
  await assert.rejects(liveTile(KEY))
})

test('createLiveTileLoader refuses sources without roadsJson and sampler', () => {
  assert.throws(() => createLiveTileLoader({}), /roadsJson/)
})

test('offline: the terrain request fails first, so no Overpass request is queued', async () => {
  const requests = []
  const fetch = async (url, init = {}) => { requests.push(init.method ?? 'GET'); throw new TypeError('Failed to fetch') }
  const liveTile = createLiveTileLoader(createSources({ fetch, decodeImage: async () => terrarium720(), sleep: async () => {} }))
  await assert.rejects(liveTile(KEY))
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(requests.includes('POST'), false, `tidak ada POST Overpass: ${requests}`)
})
