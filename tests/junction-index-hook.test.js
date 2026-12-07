// Task 5 fix 1: tileGeometrySteps menjalankan hook afterJunctions (di game RealWorld.junctionIndexSteps)
// tepat sesudah memo simpang petak terisi, di antrean berbatas waktu, jadi indeks simpang tidak lagi
// dibangun di dalam roadQuery saat physics step. tile-mesh.js tidak bisa dimuat di Node (three.js), jadi
// bagian yang bisa diuji ada di tileGeometrySteps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tileGeometry, tileGeometrySteps, tileToSession } from '../src/tile-geometry.js'
import { peekTileJunctions } from '../src/tile-junctions.js'
import { RealWorld } from '../src/real-world.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'

const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const TX = Math.floor(BANDUNG.x)
const TY = Math.floor(BANDUNG.y)
const KEY = tileKey(16, TX, TY)
const FRAME = tileFrame(KEY)
const [LON0, LAT0] = tileToLonLat(TX, TY, 16)
const sampleAt = (lon, lat) => 720 + 3000 * (lon - LON0) + 4 * Math.sin((lat - LAT0) * 3000)
const lonLatIn = (fx, fz) => FRAME.toLonLat([FRAME.w * fx, FRAME.h * fz])
const way = (id, pts) => ({
  type: 'way', id, tags: { highway: 'residential', name: `Jalan ${id}` }, geometry: pts.map(([lon, lat]) => ({ lon, lat })),
})
/** Petak segar (memo kosong) dengan satu simpang + di tengahnya. */
const plusTile = () => buildTile(KEY, {
  roadsJson: {
    elements: [
      way(1, [lonLatIn(0.3, 0.5), lonLatIn(0.5, 0.5), lonLatIn(0.7, 0.5)]),
      way(2, [lonLatIn(0.5, 0.3), lonLatIn(0.5, 0.5), lonLatIn(0.5, 0.7)]),
    ],
  },
  sampleAt,
})
const INDEX = makeIndex({
  name: 'Uji hook', route: [lonLatIn(0.3, 0.5), lonLatIn(0.7, 0.5)], a: lonLatIn(0.3, 0.5), b: lonLatIn(0.7, 0.5),
  lengthM: 500, tiles: [KEY], baseHeight: 700,
})
const worldWith = (tile) => {
  const w = new RealWorld(INDEX)
  w.addTile(tile)
  return w
}
const toSessionFor = (w) => tileToSession(FRAME, (lonLat) => w.toSession(lonLat))

/** Kuras generator: nilai yang di-yield (urut) dan nilai akhirnya. */
function drain(steps) {
  const yielded = []
  let step = steps.next()
  while (!step.done) {
    yielded.push(step.value)
    step = steps.next()
  }
  return { yielded, value: step.value }
}

test('tileGeometrySteps runs the afterJunctions hook once, after the junction memo is filled, and yields the hook\'s steps', () => {
  const tile = plusTile()
  const toSession = toSessionFor(worldWith(tile))
  const calls = []
  function* hook(t) {
    calls.push({ same: t === tile, memo: peekTileJunctions(t) !== null })
    yield 'hook-1'
    yield 'hook-2'
  }
  const run = drain(tileGeometrySteps(tile, toSession, INDEX.baseHeight, null, hook))
  assert.deepEqual(calls, [{ same: true, memo: true }], 'satu panggilan, objek petak yang sama, memo sudah terisi')
  assert.deepEqual(run.yielded.filter((v) => v !== undefined), ['hook-1', 'hook-2'], 'langkah hook ikut di-yield ke antrean')
  assert.deepEqual(run.value, tileGeometry(plusTile(), toSession, INDEX.baseHeight), 'hook tidak mengubah geometri')
})

test('tileGeometrySteps without a hook yields only its own steps', () => {
  const tile = plusTile()
  const toSession = toSessionFor(worldWith(tile))
  const run = drain(tileGeometrySteps(tile, toSession, INDEX.baseHeight))
  assert.ok(run.yielded.every((v) => v === undefined))
  assert.deepEqual(run.value, tileGeometry(plusTile(), toSession, INDEX.baseHeight))
})

test('with RealWorld.junctionIndexSteps as the hook, the tile\'s junction index is built by the time its geometry is done', () => {
  const tile = plusTile()
  const w = worldWith(tile)
  const toSession = toSessionFor(w)
  const run = drain(tileGeometrySteps(tile, toSession, INDEX.baseHeight, null, (t) => w.junctionIndexSteps(t)))
  const throwingClock = () => { throw new Error('jam dipanggil: indeks belum dibangun') }
  assert.equal(drain(w.junctionIndexSteps(tile, { now: throwingClock })).yielded.length, 0, 'indeks sudah ada')
  const centre = w.toSession(lonLatIn(0.5, 0.5))
  assert.equal(w.junctionAt(...centre)?.id.startsWith(`${KEY}/`), true)
  assert.deepEqual(run.value, tileGeometry(plusTile(), toSession, INDEX.baseHeight))
})
