// Garis berhenti per lengan (peta nyata 3, Task 4 fix 2, R23). Fixture di tests/map-traffic-fixture.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aiOptions } from '../src/ai-roads.js'
import { CAR } from '../src/car.js'
import { CONFLICT_HL, CONFLICT_HW, buildCorner, lanePoint } from '../src/lane-geometry.js'
import { stopLine, yieldStopM } from '../src/stop-line.js'
import { poseTouchesPath } from '../src/turn-path.js'
import { ID_A, ID_B, PRIMARY_A, SKEW_A, TWO_WAY_A, beforeNode, indexedGraph } from './map-traffic-fixture.js'

const ARMS = [[ID_A, 1], [ID_A, -1], [ID_B, 1], [ID_B, -1]]
/** Garis berhenti tiap lengan simpang fixture, dari mobil 20 m sebelum simpul. */
const linesOf = (tile) => {
  const { graph } = indexedGraph(tile)
  return ARMS.map(([id, dir]) => {
    const { pos, node } = beforeNode(graph, tile, id, dir, 20)
    return { id, dir, pos, node, graph, stop: stopLine(graph, pos, node) }
  })
}

test('yieldStopM: the nose clears the widest road by 0.5 m, never closer than 3 m', () => {
  assert.equal(yieldStopM(6.5), 6.5 / 2 + CAR.length / 2 + 0.5)
  assert.equal(yieldStopM(0), 3)
})

test('R23: at a 90° crossing and at a primary crossing every arm keeps the closed-form line', () => {
  for (const l of linesOf(TWO_WAY_A)) assert.equal(l.stop, yieldStopM(6.5), `${l.id} dir ${l.dir}`)
  for (const l of linesOf(PRIMARY_A)) assert.equal(l.stop, yieldStopM(9), `${l.id} dir ${l.dir} (jalan terlebar 9 m)`)
})

test('R23: at a 63° crossing the arms whose nose would reach into the other road move back, the others do not', () => {
  const lines = linesOf(SKEW_A)
  for (const l of lines.filter((x) => x.id === ID_A)) {
    assert.ok(l.stop > yieldStopM(6.5) + 1 && l.stop <= 25, `A dir ${l.dir}: garis ${l.stop} m`)
  }
  for (const l of lines.filter((x) => x.id === ID_B)) assert.equal(l.stop, yieldStopM(6.5), `B dir ${l.dir}`)
})

test('R23: each line is the first point where the waiting box clears every other arm\'s turn paths', () => {
  const lines = linesOf(SKEW_A)
  const pathsOf = (l) => aiOptions(l.graph, l.pos, l.node.nodeId)
    .map((o) => buildCorner(l.graph, { rec: l.graph.road(l.pos.tileKey, l.pos.road), dir: l.dir }, { ...o, at: l.node.s }, l.stop, l.stop))
    .filter(Boolean)
    .map((c) => c.path)
  const boxAt = (l, m) => lanePoint(l.graph.road(l.pos.tileKey, l.pos.road), l.node.s - l.dir * m, l.dir)
  for (const l of lines) {
    const others = lines.filter((x) => x !== l && !(x.id === l.id && x.dir === l.dir)).flatMap(pathsOf)
    const touches = (m) => others.some((p) => poseTouchesPath(boxAt(l, m), p, CONFLICT_HL, CONFLICT_HW))
    assert.equal(touches(l.stop), false, `${l.id} dir ${l.dir}: kotak di garis ${l.stop} m bebas`)
    if (l.stop > yieldStopM(6.5)) assert.equal(touches(l.stop - 0.25), true, `${l.id} dir ${l.dir}: 0,25 m lebih dekat menyentuh`)
  }
})

test('stopLine gives the same answer from the cache', () => {
  const [first] = linesOf(SKEW_A)
  assert.equal(stopLine(first.graph, first.pos, first.node), first.stop)
  assert.equal(stopLine(first.graph, { ...first.pos, s: first.pos.s + 3 }, first.node), first.stop, 'posisi lain di lengan yang sama')
})
