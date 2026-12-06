// Paket contoh bawaan (Task 12): entri "Dago" di daftar peta yang tidak disimpan di IndexedDB.
// Daftarnya muncul walau store kosong atau gagal (listAll); Mulai mengambil assets/maps/dago.peta.zip
// lewat fetch dan membacanya dengan openPack (readPack). Id lain tetap ke store yang asli.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SAMPLE_PACKS, withSamplePacks } from '../src/sample-maps.js'
import { openPack } from '../src/map-pack.js'
import { createMapSession } from '../src/map-session.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DAGO = SAMPLE_PACKS.find((p) => p.name === 'Dago')
const dagoBytes = () => new Uint8Array(readFileSync(ROOT + DAGO.url))

/** fetch palsu: menyajikan berkas repo di path relatifnya, 404 untuk yang lain. */
function fakeFetch(calls = []) {
  return async (url) => {
    calls.push(url)
    if (url !== DAGO.url) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }
    const bytes = dagoBytes()
    return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }
  }
}

function fakeStore(rows = []) {
  const loaded = []
  return {
    loaded,
    listPacks: async () => rows,
    loadPack: async (id) => { loaded.push(id); return { index: { id }, tiles: new Map() } },
    putTile: async () => {},
    getTile: async () => null,
  }
}

test('the Dago sample is a built-in entry with a relative url under assets/maps', () => {
  assert.ok(DAGO, 'Dago is listed')
  assert.equal(DAGO.url, 'assets/maps/dago.peta.zip')
})

test('the shipped dago.peta.zip opens, is named Dago, and matches the listed tile count', () => {
  const pack = openPack(dagoBytes(), 'dago.peta.zip')
  assert.equal(pack.name, 'Dago')
  assert.equal(pack.index.tiles.length, DAGO.tiles)
  assert.equal(pack.tiles.size, DAGO.tiles)
  assert.ok(pack.index.route.lonlat.length >= 2, 'the pack carries a route')
  assert.ok(pack.index.attribution.some((a) => a.includes('OpenStreetMap')), 'OSM attribution in index.json')
})

test('the Dago route runs from Simpang Dago to Terminal Dago and is 3 to 6 km long', () => {
  const { index } = openPack(dagoBytes(), 'dago.peta.zip')
  const near = (p, q) => Math.abs(p[0] - q[0]) < 0.002 && Math.abs(p[1] - q[1]) < 0.002
  assert.ok(near(index.route.a, [107.6133, -6.8936]), `A ${index.route.a}`)
  assert.ok(near(index.route.b, [107.6185, -6.8669]), `B ${index.route.b}`)
  assert.ok(index.route.lengthM >= 3000 && index.route.lengthM <= 6000, `length ${index.route.lengthM}`)
})

test('listAll shows the sample first even when the store is empty', async () => {
  const store = withSamplePacks(fakeStore([]), { fetch: fakeFetch() })
  const { rows, error } = await store.listAll()
  assert.equal(error, null)
  assert.equal(rows.length, SAMPLE_PACKS.length)
  assert.deepEqual(rows[0], { id: DAGO.id, name: 'Dago', created: '', tiles: DAGO.tiles, sample: true })
})

test('listAll keeps the saved packs after the samples, in the store\'s order', async () => {
  const saved = [{ id: 'b', name: 'Baru', created: '2026-12-06', tiles: 3 }, { id: 'a', name: 'Lama', created: '2026-12-01', tiles: 2 }]
  const { rows } = await withSamplePacks(fakeStore(saved), { fetch: fakeFetch() }).listAll()
  assert.deepEqual(rows.map((r) => r.id), [DAGO.id, 'b', 'a'])
  assert.equal(rows[1].sample, undefined, 'a saved pack is not marked as a sample')
})

test('listAll still lists the sample when the store cannot be read, and hands back the store error', async () => {
  const blocked = new Error('IndexedDB blocked by another tab')
  const base = { ...fakeStore([]), listPacks: async () => { throw blocked } }
  const { rows, error } = await withSamplePacks(base, { fetch: fakeFetch() }).listAll()
  assert.deepEqual(rows.map((r) => r.id), [DAGO.id])
  assert.equal(error, blocked)
})

test('listPacks stays the store\'s own list of saved packs', async () => {
  const base = fakeStore([])
  assert.equal(withSamplePacks(base, { fetch: fakeFetch() }).listPacks, base.listPacks)
})

test('loadPack on the sample id fetches the zip and returns index and tiles without touching the store', async () => {
  const calls = []
  const base = fakeStore([])
  const pack = await withSamplePacks(base, { fetch: fakeFetch(calls) }).loadPack(DAGO.id)
  assert.deepEqual(calls, [DAGO.url])
  assert.deepEqual(base.loaded, [], 'the store is not asked for the sample')
  assert.equal(pack.index.name, 'Dago')
  assert.equal(pack.tiles.size, DAGO.tiles)
})

test('the fetched sample pack starts a map session at route A', async () => {
  const pack = await withSamplePacks(fakeStore([]), { fetch: fakeFetch() }).loadPack(DAGO.id)
  const session = createMapSession({ index: pack.index, tiles: pack.tiles, getTile: async () => null })
  const [ax, az] = session.world.toSession(pack.index.route.a)
  assert.ok(Math.hypot(session.start.x - ax, session.start.z - az) < 1e-6)
  assert.equal(session.name, 'Dago')
  session.dispose()
})

test('loadPack on any other id goes to the store', async () => {
  const base = fakeStore([])
  const calls = []
  const pack = await withSamplePacks(base, { fetch: fakeFetch(calls) }).loadPack('lq1x2y3abc')
  assert.deepEqual(base.loaded, ['lq1x2y3abc'])
  assert.deepEqual(calls, [])
  assert.deepEqual(pack.index, { id: 'lq1x2y3abc' })
})

test('a sample the server does not serve fails with an Indonesian message naming the HTTP status', async () => {
  const missing = { ...DAGO, url: 'assets/maps/tidak-ada.peta.zip' }
  const store = withSamplePacks(fakeStore([]), { fetch: fakeFetch(), samples: [missing] })
  await assert.rejects(store.loadPack(missing.id), { message: 'Peta contoh Dago tidak bisa diambil (HTTP 404).' })
})

test('a network failure while fetching the sample gets an Indonesian message', async () => {
  const offline = async () => { throw new TypeError('Failed to fetch') }
  const store = withSamplePacks(fakeStore([]), { fetch: offline })
  await assert.rejects(store.loadPack(DAGO.id), { message: 'Peta contoh Dago tidak bisa diambil dari server.' })
})

test('a body that fails to arrive gets the same Indonesian message as a network failure', async () => {
  const dropped = async () => ({ ok: true, status: 200, arrayBuffer: async () => { throw new TypeError('network error') } })
  const store = withSamplePacks(fakeStore([]), { fetch: dropped })
  await assert.rejects(store.loadPack(DAGO.id), { message: 'Peta contoh Dago tidak bisa diambil dari server.' })
})

test('a sample file that is not a zip passes on openPack\'s message', async () => {
  const junk = async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('<html>').buffer })
  const store = withSamplePacks(fakeStore([]), { fetch: junk })
  await assert.rejects(store.loadPack(DAGO.id), { message: 'Berkas dago.peta.zip bukan zip yang bisa dibuka.' })
})

test('putTile and getTile still go to the store', async () => {
  const base = fakeStore([])
  const store = withSamplePacks(base, { fetch: fakeFetch() })
  assert.equal(store.putTile, base.putTile)
  assert.equal(store.getTile, base.getTile)
})
