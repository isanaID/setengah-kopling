import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from '../vendor/fflate.module.js'
import { makeIndex, packFiles } from '../vendor/peta-inti/index.js'
import { openPack, packName, packMeta, isPackFileName, tileCountLabel } from '../src/map-pack.js'

const KEYS = ['16/52358/34023', '16/52358/34024']
const route = [[107.6135, -6.885], [107.614, -6.884]]
const indexOf = (over = {}) => ({
  ...makeIndex({ name: 'Dago QA', route, a: route[0], b: route[1], lengthM: 120, tiles: KEYS, baseHeight: 700 }),
  ...over,
})
// readPack checks only a tile's key and version, so a tile here is just those two fields.
const tilesOf = (index) => index.tiles.map((key) => ({ v: 1, key }))
const zipOf = (files) => zipSync(files)
const goodZip = () => zipOf(packFiles(indexOf(), tilesOf(indexOf())))

test('openPack reads a good zip into its files, index, tiles and display name', () => {
  const p = openPack(goodZip(), 'dago-qa.peta.zip')
  assert.equal(p.name, 'Dago QA')
  assert.equal(p.index.tiles.length, 2)
  assert.deepEqual([...p.tiles.keys()], KEYS)
  assert.ok(p.files['index.json'] instanceof Uint8Array)
})

test('openPack passes on readPack\'s message for a zip without index.json', () => {
  const files = packFiles(indexOf(), tilesOf(indexOf()))
  delete files['index.json']
  assert.throws(() => openPack(zipOf(files), 'x.peta.zip'), { message: 'Paket peta ini tidak punya index.json.' })
})

test('openPack passes on readPack\'s message for pack version 2', () => {
  const files = packFiles(indexOf(), tilesOf(indexOf()))
  files['index.json'] = strToU8(JSON.stringify(indexOf({ v: 2 })))
  assert.throws(() => openPack(zipOf(files), 'x.peta.zip'), /versi paket 2 belum didukung/)
})

test('openPack passes on readPack\'s message for a listed tile missing from the zip', () => {
  const files = packFiles(indexOf(), tilesOf(indexOf()).slice(0, 1))
  assert.throws(() => openPack(zipOf(files), 'x.peta.zip'), { message: `Petak ${KEYS[1]} tidak ada di paket.` })
})

test('openPack says in Indonesian when the bytes are not a zip at all', () => {
  assert.throws(() => openPack(strToU8('bukan zip'), 'palsu.zip'), { message: 'Berkas palsu.zip bukan zip yang bisa dibuka.' })
})

test('openPack refuses an empty or missing byte array with the same message', () => {
  assert.throws(() => openPack(new Uint8Array(0), 'kosong.zip'), { message: 'Berkas kosong.zip bukan zip yang bisa dibuka.' })
  assert.throws(() => openPack(undefined, 'kosong.zip'), { message: 'Berkas kosong.zip bukan zip yang bisa dibuka.' })
})

test('packName prefers the index name, trimmed', () => {
  assert.equal(packName({ name: '  Dago QA ' }, 'a.peta.zip'), 'Dago QA')
})

test('packName falls back to the file name without .peta.zip or .zip', () => {
  assert.equal(packName({}, 'jalan-dago.peta.zip'), 'jalan-dago')
  assert.equal(packName({ name: '   ' }, 'Rute.ZIP'), 'Rute')
  assert.equal(packName({ name: 7 }, 'r7.peta.zip'), 'r7')
})

test('packMeta counts index.tiles and keeps the pack\'s created time', () => {
  const index = indexOf()
  assert.deepEqual(packMeta(index, 'Dago QA'), { name: 'Dago QA', created: index.created, tiles: 2 })
})

test('packMeta leaves created empty when the index has none', () => {
  assert.equal(packMeta({ tiles: [] }, 'x').created, '')
})

test('isPackFileName accepts .zip in any case and refuses other names', () => {
  assert.equal(isPackFileName('dago.peta.zip'), true)
  assert.equal(isPackFileName('DAGO.ZIP'), true)
  for (const n of ['dago.json', 'zip', 'dago.zip.txt', '', undefined]) assert.equal(isPackFileName(n), false)
})

test('tileCountLabel writes the count with "petak"', () => {
  assert.equal(tileCountLabel(7), '7 petak')
  assert.equal(tileCountLabel(1), '1 petak')
})
