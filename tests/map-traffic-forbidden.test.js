// Jalan terlarang bagi AI (peta nyata 3, Task 4 fix 2; keputusan owner R21 dan R22). aiForbidden(graph, pos)
// dipakai #choose sekarang dan spawner Task 5 nanti. Fixture di tests/map-traffic-fixture.js.
// R21: jalan dua arah < 3,6 m (dua pusat lajur lebih dekat dari satu lebar mobil). Oneway tidak kena.
// R22: lengan yang arah keluarnya < 30° dari lengan lain di simpul yang sama "tajam"; potongan jalan yang
// tajam di salah satu simpul ujungnya terlarang.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aiForbidden } from '../src/map-traffic.js'
import {
  CROSS, ID_A, ID_B, KEY_A, TWO_WAY_A, beforeNode, indexedGraph, lonLatIn, roadIndex, run, tileOf,
  trafficOn, way, wayA, wayB, wrap,
} from './map-traffic-fixture.js'

const ID_C = 1004
/** Jalan C residential dua arah yang bertemu A di CROSS dari barat, `deg` derajat dari lengan A ke barat. */
const mergeAt = (deg) => {
  const dz = 0.25 * Math.tan((deg * Math.PI) / 180)
  return tileOf(KEY_A, [wayA(), way(ID_C, { highway: 'residential' }, [lonLatIn(KEY_A, 0.45, 0.5 - dz), CROSS])])
}
const narrowB = (tags) => tileOf(KEY_A, [wayA(), wayB(tags)])
const RNG_VALUES = [0.02, 0.2, 0.4, 0.6, 0.8, 0.98]

/** Posisi di jalan `id` petak itu, `d` m sebelum simpul pertama di depan menurut dir. */
const posBefore = (graph, tile, id, dir, d) => beforeNode(graph, tile, id, dir, d).pos

test('R21: a two-way road narrower than 3.6 m is forbidden, a one-way one and a 3.6 m one are not', () => {
  for (const [label, tags, want] of [['3,0 m dua arah', { width: '3' }, true], ['3,5 m dua arah', { width: '3.5' }, true],
    ['3,6 m dua arah', { width: '3.6' }, false], ['3,0 m oneway', { width: '3', oneway: 'yes' }, false]]) {
    const tile = narrowB(tags)
    const { graph } = indexedGraph(tile)
    for (const dir of tags.oneway ? [1] : [1, -1]) {
      assert.equal(aiForbidden(graph, posBefore(graph, tile, ID_B, dir, 20)), want, `${label}, B dir ${dir}`)
    }
    assert.equal(aiForbidden(graph, posBefore(graph, tile, ID_A, 1, 20)), false, `${label}: jalan A 6,5 m boleh`)
  }
})

test('R22: at a 13.5° merge both sharp arms are forbidden pieces, the other arm is not', () => {
  const tile = mergeAt(13.5)
  const { graph } = indexedGraph(tile)
  const node = beforeNode(graph, tile, ID_A, 1, 20).node
  const c = roadIndex(tile, ID_C)
  const a = roadIndex(tile, ID_A)
  const arms = graph.nodeArms(KEY_A, node.nodeId)
  const hOf = (road, dir) => arms.find((x) => x.road === road && x.dir === dir).h
  const angle = (Math.abs(wrap(hOf(c, -1) - hOf(a, -1))) * 180) / Math.PI
  assert.ok(Math.abs(angle - 13.5) < 1, `fixture: sudut temu ${angle}°`)
  const westOfNode = posBefore(graph, tile, ID_A, 1, 20)
  for (const dir of [1, -1]) {
    assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: c, dir, s: graph.road(KEY_A, c).length / 2 }), true, `C dir ${dir}`)
    assert.equal(aiForbidden(graph, { ...westOfNode, dir }), true, `A barat dir ${dir}`)
  }
  const east = { tileKey: KEY_A, road: a, dir: 1, s: node.s + 20 }
  assert.equal(aiForbidden(graph, east), false, 'A timur (bukan lengan tajam, ujung lain potong margin)')
  assert.equal(aiForbidden(graph, { ...east, dir: -1 }), false, 'A timur menuju barat')
  // Posisi opsi tepat di simpul: potongan di depannya yang dinilai.
  assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: a, dir: 1, s: node.s }), false, 'opsi A timur')
  assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: a, dir: -1, s: node.s }), true, 'opsi A barat')
  assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: c, dir: -1, s: graph.road(KEY_A, c).length }), true, 'opsi C')
})

test('R22a: at a 13.5° merge of a bigger and a smaller road only the smaller arm is forbidden', () => {
  // Keputusan owner R22a: dari pasangan lengan tajam, hanya lengan berkelas lebih kecil (yieldRank) yang terlarang.
  const tile = tileOf(KEY_A, [
    wayA({ highway: 'primary' }),
    way(ID_C, { highway: 'residential' }, [lonLatIn(KEY_A, 0.45, 0.5 - 0.25 * Math.tan((13.5 * Math.PI) / 180)), CROSS]),
  ])
  const { graph } = indexedGraph(tile)
  const node = beforeNode(graph, tile, ID_A, 1, 20).node
  const c = roadIndex(tile, ID_C)
  const westOfNode = posBefore(graph, tile, ID_A, 1, 20)
  for (const dir of [1, -1]) {
    assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: c, dir, s: graph.road(KEY_A, c).length / 2 }), true, `C residential dir ${dir}`)
    assert.equal(aiForbidden(graph, { ...westOfNode, dir }), false, `A primary barat dir ${dir}`)
  }
  assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: roadIndex(tile, ID_A), dir: -1, s: node.s }), false, 'opsi A barat')
})

test('R22 boundary: an arm 25° from another is sharp, 35° is not', () => {
  for (const [deg, want] of [[25, true], [35, false]]) {
    const tile = mergeAt(deg)
    const { graph } = indexedGraph(tile)
    const c = roadIndex(tile, ID_C)
    assert.equal(aiForbidden(graph, { tileKey: KEY_A, road: c, dir: 1, s: 5 }), want, `C pada ${deg}°`)
    assert.equal(aiForbidden(graph, posBefore(graph, tile, ID_A, 1, 20)), want, `A barat pada ${deg}°`)
  }
})

test('a normal 6.5 m road at a 90° crossing is not forbidden anywhere', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  for (const id of [ID_A, ID_B]) {
    for (const dir of [1, -1]) {
      for (const d of [5, 20]) assert.equal(aiForbidden(graph, posBefore(graph, TWO_WAY_A, id, dir, d)), false, `${id} dir ${dir} ${d} m`)
    }
  }
  const after = beforeNode(graph, TWO_WAY_A, ID_A, 1, 20)
  assert.equal(aiForbidden(graph, { ...after.pos, s: after.node.s + 20 }), false, 'A timur')
})

/** Jalan yang dipegang mobil sesudah `seconds` s, dan apakah ia lewat simpul pertamanya. */
const afterRun = (tile, startId, dir, rngValue, seconds = 20) => {
  const { graph } = indexedGraph(tile)
  const { pos, node } = beforeNode(graph, tile, startId, dir, 25)
  const traffic = trafficOn(graph, { rng: () => rngValue })
  const car = traffic.addCar(pos)
  let minD = Infinity
  run(traffic, seconds, { onFrame: () => { if (car.pos.road === pos.road) minD = Math.min(minD, (node.s - car.pos.s) * dir) } })
  return { car, road: car.pos.road, passed: car.pos.road !== pos.road || minD < 0, minD }
}

test('R21: a car never takes an option onto a 3.0 m two-way road', () => {
  const tile = narrowB({ width: '3' })
  for (const r of RNG_VALUES) {
    const { road, passed } = afterRun(tile, ID_A, 1, r)
    assert.ok(passed, `rng ${r}: mobil lewat simpang`)
    assert.equal(road, roadIndex(tile, ID_A), `rng ${r}: tetap di A, tidak masuk B selebar 3 m`)
  }
  const oneway = narrowB({ width: '3', oneway: 'yes' })
  const roads = new Set(RNG_VALUES.map((r) => afterRun(oneway, ID_A, 1, r).road))
  assert.ok(roads.has(roadIndex(oneway, ID_B)), 'kontrol: B oneway 3 m tetap boleh diambil')
})

test('R22: a car never takes an option onto an arm that meets another at 13.5°; with no option left it stops', () => {
  const tile = mergeAt(13.5)
  for (const r of RNG_VALUES) {
    const { road, passed } = afterRun(tile, ID_A, 1, r)
    assert.ok(passed, `rng ${r}: mobil dari barat lewat simpang`)
    assert.equal(road, roadIndex(tile, ID_A), `rng ${r}: lurus ke A timur, tidak masuk C`)
  }
  // Dari timur: A barat dan C sama-sama tajam, jadi tidak ada lanjutan; mobil berhenti seperti di ujung buntu.
  const { car, passed, minD } = afterRun(tile, ID_A, -1, 0.5, 30)
  assert.equal(passed, false, 'tidak lewat simpul')
  assert.equal(car.v, 0, 'berhenti')
  assert.equal(car.next, null, 'tanpa lanjutan')
  assert.ok(minD > 0, `berhenti sebelum simpul (${minD} m)`)
  // Kontrol 35°: C boleh, jadi ada rng yang membawa mobil ke C.
  const wide = mergeAt(35)
  assert.ok(RNG_VALUES.some((r) => afterRun(wide, ID_A, -1, r).road === roadIndex(wide, ID_C)), 'kontrol: pada 35° C boleh diambil')
})

test('aiForbidden is false on a road the graph has not indexed', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  assert.equal(aiForbidden(graph, { tileKey: 'z/9/9', road: 0, dir: 1, s: 0 }), false)
})
