// Garis berhenti per lengan (peta nyata 3, Task 4 fix 2, R23). Fixture di tests/map-traffic-fixture.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { aiOptions } from '../src/ai-roads.js'
import { CAR } from '../src/car.js'
import { CONFLICT_HL, CONFLICT_HW, buildCorner, lanePoint, pointOn } from '../src/lane-geometry.js'
import { clearStop, stopLine, yieldStopM } from '../src/stop-line.js'
import { poseTouchesPath, turnPath } from '../src/turn-path.js'
import { ID_A, ID_B, KEY_A, PRIMARY_A, SKEW_A, TWO_WAY_A, beforeNode, indexedGraph, tileOf, wayA, wayB } from './map-traffic-fixture.js'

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

// Fix round 3 (R29): lintasan lengan lain dibangun sepanjang rumus tertutupnya (semua jalan SKEW_A 6,5 m), bukan
// sepanjang garisnya; itu lintasan yang benar-benar ditempuh mobil. Kedua asersi tetap.
test('R23: each line is the first point where the waiting box clears every other arm\'s turn paths', () => {
  const lines = linesOf(SKEW_A)
  const reach = yieldStopM(6.5)
  const pathsOf = (l) => aiOptions(l.graph, l.pos, l.node.nodeId)
    .map((o) => buildCorner(l.graph, { rec: l.graph.road(l.pos.tileKey, l.pos.road), dir: l.dir }, { ...o, at: l.node.s }, reach, reach))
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

// --- R31: garis yang benar-benar bebas ------------------------------------------------------
// Kelonggaran 0,3 m tidak dipakai terhadap lintasan di lajur seberang jalan kita sendiri (mobil yang belok masuk
// ke jalan kita dan menjauhi simpul): di jalan dua arah 4,5 m pusat lajurnya 2,25 m terpisah, dan dengan
// kelonggaran kotak yang menunggu selalu menyentuhnya. clearStop memeriksa batasnya: tanpa garis bebas sampai
// MAX_STOP_M atau ruang jalan masuk, hasilnya garis terjauh yang muat di ruang itu, ditandai tidak bebas.

const SERVICE_B = tileOf(KEY_A, [wayA(), wayB({ highway: 'service' })])

test('R31: at a 90° crossing with a 4.5 m two-way service road every arm keeps the closed-form line', () => {
  const lines = linesOf(SERVICE_B)
  assert.equal(lines[2].graph.road(lines[2].pos.tileKey, lines[2].pos.road).width, 4.5, 'fixture: B 4,5 m')
  for (const l of lines) assert.equal(l.stop, yieldStopM(6.5), `${l.id} dir ${l.dir} (lanjutan terlebar A 6,5 m)`)
})

/** Lengan B menuju simpul (dir 1) di SERVICE_B, dengan ruang `room`, dan alat membuat lintasan di sekitarnya. */
const serviceArm = (room) => {
  const { graph } = indexedGraph(SERVICE_B)
  const { pos, node } = beforeNode(graph, SERVICE_B, ID_B, 1, 20)
  const rec = graph.road(pos.tileKey, pos.road)
  const at = { ...pos, s: node.s }
  return { a: { rec, pos: at, base: yieldStopM(6.5), room }, rec, nodeS: node.s }
}
/** Lintasan lurus di lajur dir jalan rec dari s0 ke s1. */
const lanePath = (rec, s0, s1, dir) => turnPath(lanePoint(rec, s0, dir), lanePoint(rec, s1, dir))
/** Lintasan lurus yang memotong jalan rec tegak lurus di s, dari 4 m di kiri ke 4 m di kanan. */
const crossingPath = (rec, s) => {
  const c = pointOn(rec, s)
  const left = [Math.cos(c.h), -Math.sin(c.h)]
  const h = c.h - Math.PI / 2
  return turnPath({ x: c.x + 4 * left[0], z: c.z + 4 * left[1], h }, { x: c.x - 4 * left[0], z: c.z - 4 * left[1], h })
}

test('R31 clearStop: no paths gives the closed-form line, clear', () => {
  const { a } = serviceArm(40)
  assert.deepEqual(clearStop(a, []), { stop: a.base, clear: true })
})

test('R31 clearStop: a path in our own lane all the way back gives the cap, or the room when shorter, marked unclear', () => {
  for (const [room, want] of [[40, 25], [12, 12], [25, 25]]) {
    const { a, rec, nodeS } = serviceArm(room)
    const paths = [{ path: lanePath(rec, nodeS - 45, nodeS, 1), oppositeLane: false }]
    assert.deepEqual(clearStop(a, paths), { stop: want, clear: false }, `ruang ${room} m`)
  }
})

test('R31 clearStop: a room shorter than the closed form gives the room itself, unclear unless nothing touches', () => {
  const { a, rec, nodeS } = serviceArm(3.5)
  assert.deepEqual(clearStop(a, [{ path: lanePath(rec, nodeS - 45, nodeS, 1), oppositeLane: false }]), { stop: 3.5, clear: false })
  assert.deepEqual(clearStop(a, []), { stop: 3.5, clear: true }, 'tanpa lintasan: garis di ruang itu, bebas')
})

test('R31 clearStop: a path in the opposite lane of our own 4.5 m road does not push the line back; with the margin it would', () => {
  const { a, rec, nodeS } = serviceArm(40)
  const away = lanePath(rec, nodeS, nodeS - 40, -1)
  assert.deepEqual(clearStop(a, [{ path: away, oppositeLane: true }]), { stop: a.base, clear: true }, 'tanpa kelonggaran')
  assert.deepEqual(clearStop(a, [{ path: away, oppositeLane: false }]), { stop: 25, clear: false }, 'kontrol: dengan kelonggaran')
})

test('R31 clearStop: a path crossing our lane 8 m before the node keeps the 0.3 m margin', () => {
  const { a, rec, nodeS } = serviceArm(40)
  const path = crossingPath(rec, nodeS - 8)
  const margin = clearStop(a, [{ path, oppositeLane: false }])
  const bare = clearStop(a, [{ path, oppositeLane: true }])
  assert.equal(margin.clear, true)
  assert.ok(margin.stop > 8 + CAR.length / 2 + CAR.width / 2 && margin.stop < 8 + 5, `garis ${margin.stop} m: lewat lintasan`)
  assert.ok(margin.stop >= bare.stop + 0.25, `kelonggaran mendorong garis: ${margin.stop} vs ${bare.stop} tanpa kelonggaran`)
})

// Pengecualian lajur seberang hanya menghapus kelonggaran, bukan pemeriksaannya: lintasan bertanda lajur seberang
// yang menyentuh kotak mobil persis (tanpa kelonggaran) tetap mendorong garis mundur.
test('R31 clearStop: a path flagged opposite-lane that touches the exact waiting box still pushes the line back', () => {
  const { a, rec, nodeS } = serviceArm(40)
  const bare = clearStop(a, [{ path: crossingPath(rec, nodeS - 8), oppositeLane: true }])
  assert.equal(bare.clear, true)
  assert.ok(bare.stop > 8 + CAR.length / 2, `garis ${bare.stop} m: lewat lintasan yang memotong 8 m sebelum simpul`)
})
