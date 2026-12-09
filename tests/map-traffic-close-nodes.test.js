// MapTraffic fix round 4 (peta nyata 3, Task 4): simpul yang berdekatan.
// R33: dua mobil di dua simpul ≥ 3 lengan yang berdekatan saling menunggu lewat lintasan keluar masing-masing
//      (task-4-rereview-3.md I1). Yang menang id terkecil, asalkan lintasannya bebas dari kotak yang kalah.
// R34: mobil yang sudah memilih lanjutan di simpul N1 juga bisa berhenti di garis simpul ≥ 3 lengan berikutnya N2
//      (sejauh CHOOSE_M), jadi ia tidak tiba di N2 sudah berkomitmen (blocker "Root-cause hypothesis" (1)).
// R35: mobil late yang disuruh memberi jalan berhenti 0,3 m sebelum lintasan pesaing di dalam zona yang ia tunggu,
//      bukan secepat-cepatnya (blocker "Root-cause hypothesis" (2)).
import test from 'node:test'
import assert from 'node:assert/strict'
import { tileFrame } from '../vendor/peta-inti/index.js'
import { aiOptions } from '../src/ai-roads.js'
import { mustYield } from '../src/junction-yield.js'
import { CONFLICT_HL, CONFLICT_HW, lanePoint } from '../src/lane-geometry.js'
import { poseTouchesPath } from '../src/turn-path.js'
import {
  CROSS, FAR, ID_A, ID_B, KEY_A, ROAD_A, STEP, TWO_WAY_A, beforeNode, boxesOverlap, indexedGraph, isLeft, isRight,
  isStraight, lonLatIn, roadIndex, tileOf, trafficOn, way,
} from './map-traffic-fixture.js'

const ID_S1 = 1003
const ID_S2 = 1004
/** Jarak rem penuh v²/(2·6,5) dan kelonggaran garis 0,5 m: aturan berkomitmen R24 (map-traffic.js committed). */
const late = (d, stopM, v) => d - stopM + 0.5 < (v * v) / 13

/** Posisi dist m sebelum simpul pertama di jalan road (dir 1, dari awal jalan). */
const before = (graph, road, dist) => {
  const probe = { tileKey: KEY_A, road, dir: 1, s: 0 }
  return { ...probe, s: graph.nextNode(probe).s - dist }
}

/**
 * rng yang, sebelum tiap update, memberi tiap mobil yang akan memilih di frame itu (belum punya lanjutan, simpul ≤ 30 m)
 * indeks opsi pertama yang lolos want(car, nodeId); `prime` dipanggil sebelum update.
 */
const pickRng = (graph, want) => {
  const queue = []
  return {
    rng: () => queue.shift() ?? 0.5,
    prime: (cars) => {
      queue.length = 0
      for (const c of cars) {
        const kept = c.next && (c.next.at - c.pos.s) * c.pos.dir >= 0
        if (kept) continue
        const n = graph.nextNode(c.pos)
        if (!n || (n.s - c.pos.s) * c.pos.dir > 30) continue
        const opts = aiOptions(graph, c.pos, n.nodeId)
        if (opts.length === 0) continue
        queue.push((Math.max(0, opts.findIndex(want(c, n.nodeId))) + 0.5) / opts.length)
      }
    },
  }
}

/** mustYield yang mencatat jawaban pertama tiap mobil di tiap simpul beserta tanda late-nya. */
const recordingRules = () => {
  const first = new Map()
  return {
    first,
    rules: {
      mustYield: (me, rivals) => {
        const ans = mustYield(me, rivals)
        if (!first.has(`${me.id}@${me.arm}`)) first.set(`${me.id}@${me.arm}`, { late: me.late, ans })
        return ans
      },
    },
  }
}

// --- R33: siklus tunggu antar simpul ------------------------------------------------------

/**
 * Jalan utama A (kind) dengan simpul P (CROSS) dan Q `gap` m di timurnya. Jalan samping S1 bertemu A di P dari sisi
 * fz 0,8, S2 bertemu A di Q dari sisi fz 0,2 (dan menerus ke fz 0,8 kalau fourQ: Q 4 lengan). Mobil 1 dari S1 belok
 * kanan ke potongan P–Q menuju timur, lalu lurus di Q; mobil 2 dari S2 belok kanan ke potongan itu menuju barat, lalu
 * lurus di P. bendP (bentuk seed 7, stuck7-base.log): A mulai di P; jalan N (sideKind) datang ke P dari sisi fz 0,8 dan
 * S1 bertemu P dari sisi fz 0,2, jadi jalan keluar terlebar mobil 2 di P selebar sideKind (garis 5,15 m untuk
 * residential, seperti mobil 203) dan mobil 1 di Q selebar kind (6,4 m untuk tertiary, seperti 399). Mobil 1 dari N
 * menikung ke A di P, mobil 2 belok kanan ke S1 di P. nOnA: N bagian dari A (A menikung di P, kelas kind).
 */
const ID_N = 1005
const twoNodes = (gap, { kind = 'secondary', sideKind = 'residential', fourQ = false, bendP = false, nOnA = false } = {}) => {
  const fx = 0.7 + gap / tileFrame(KEY_A).w
  const Q = lonLatIn(KEY_A, fx, 0.5)
  const tile = tileOf(KEY_A, [
    way(ID_A, { highway: kind }, [...(nOnA ? [lonLatIn(KEY_A, 0.7, 0.8)] : bendP ? [] : [ROAD_A[0], ROAD_A[1]]), CROSS, Q, ROAD_A[3]]),
    way(ID_S1, { highway: sideKind }, [lonLatIn(KEY_A, 0.7, bendP ? 0.2 : 0.8), CROSS]),
    way(ID_S2, { highway: sideKind }, [lonLatIn(KEY_A, fx, 0.2), Q, ...(fourQ ? [lonLatIn(KEY_A, fx, 0.8)] : [])]),
    ...(bendP && !nOnA ? [way(ID_N, { highway: sideKind }, [lonLatIn(KEY_A, 0.7, 0.8), CROSS])] : []),
  ])
  const { graph } = indexedGraph(tile)
  const a = roadIndex(tile, ID_A)
  const entry = bendP && !nOnA ? roadIndex(tile, ID_N) : a
  const P = graph.nextNode({ tileKey: KEY_A, road: entry, dir: 1, s: 0 })
  const QN = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: bendP && !nOnA ? 0 : P.s })
  return { graph, a, entry, s1: roadIndex(tile, ID_S1), s2: roadIndex(tile, ID_S2), P, Q: QN, bendP }
}

/**
 * Mobil 1 dari S1 (N kalau bendP; 20 m sebelum P) ke A menuju timur lalu lurus di Q; mobil 2 dari S2 (20 + off m
 * sebelum Q) ke A menuju barat lalu di P lurus (S1 kalau bendP). @returns {{hit, through, maxWait, turns, lateFirst}}
 */
const crossRun = (shape, off, seconds = 30) => {
  const { graph, a, entry, s1, s2, P, Q, bendP } = shape
  const yAtP = bendP ? (o) => o.road === s1 : (o) => o.road === a && o.dir === -1
  const pick = pickRng(graph, (c, nodeId) => (c.id === 1 ? (o) => o.road === a && o.dir === 1
    : nodeId === P.nodeId ? yAtP : (o) => o.road === a && o.dir === -1))
  const rec = recordingRules()
  const traffic = trafficOn(graph, { rng: pick.rng, rules: rec.rules })
  const x = traffic.addCar(before(graph, bendP ? entry : s1, 20))
  const y = traffic.addCar(before(graph, s2, 20 + off))
  const turns = new Set()
  let hit = null
  let maxWait = 0
  const s1Node = graph.nextNode({ tileKey: KEY_A, road: s1, dir: 1, s: 0 }).s
  const yGone = () => (bendP ? y.pos.road === s1 && y.pos.s < s1Node - 10 : y.pos.road === a && y.pos.s < P.s - 10)
  const through = () => x.pos.road === a && x.pos.s > Q.s + 10 && yGone()
  let first = null
  for (let t = 0; t < seconds && !through(); t += STEP) {
    pick.prime(traffic.cars)
    traffic.update(STEP, FAR, FAR)
    if (first === null && x.pos.road === a && x.pos.s > Q.s) first = 1
    if (first === null && (bendP ? y.pos.road === s1 : y.pos.road === a && y.pos.s < P.s)) first = 2
    for (const c of [x, y]) if (c.next) turns.add(`${c.id}@${c.next.nodeId}:${isRight(c.next) ? 'right' : isStraight(c.next) ? 'straight' : 'left'}`)
    maxWait = Math.max(maxWait, x.waitedS, y.waitedS)
    if (hit === null && boxesOverlap(x, y)) hit = +t.toFixed(2)
  }
  const onA = (id) => rec.first.get(`${id}@${ID_A}:${id === 1 ? 1 : -1}`)?.late
  return { hit, through: through(), maxWait, turns, lateFirst: [onA(1), onA(2)], first, waited: maxWait > 1 }
}

/** Menjalankan crossRun untuk selisih awal −10…10 m (0,5 m) dan mengumpulkan yang gagal. */
const sweep = (shape) => {
  const bad = []
  const turns = new Set()
  const late = []
  const firsts = []
  for (let off = -10; off <= 10; off += 0.5) {
    const r = crossRun(shape, off)
    r.turns.forEach((k) => turns.add(k))
    late.push(r.lateFirst)
    if (r.waited) firsts.push(r.first)
    if (r.hit !== null || !r.through || r.maxWait > 10) bad.push({ off, hit: r.hit, through: r.through, maxWait: +r.maxWait.toFixed(1) })
  }
  return { bad, turns, late, firsts }
}

const expectTurns = (turns, { P, Q }, { xAtP = 'right', yAtP = 'straight' } = {}) => {
  for (const k of [`1@${P.nodeId}:${xAtP}`, `1@${Q.nodeId}:straight`, `2@${Q.nodeId}:right`, `2@${P.nodeId}:${yAtP}`]) {
    assert.ok(turns.has(k), `fixture: belokan ${k} terjadi (${[...turns].join(', ')})`)
  }
}

test('R33: two cars that turn right into a 3.4 m piece and each wait for the other at the far node both get through within 10 s, without overlap', () => {
  // Bentuk seed 1 (rr3-evidence/replay2.mjs): dua simpul 3 lengan 3,4 m terpisah di jalan secondary, keduanya memilih
  // simpul jauh terlambat.
  const shape = twoNodes(3.4)
  assert.equal(shape.P.arms, 3, 'fixture: P 3 lengan')
  assert.equal(shape.Q.arms, 3, 'fixture: Q 3 lengan')
  assert.ok(Math.abs(shape.Q.s - shape.P.s - 3.4) < 0.05, `fixture: P–Q ${shape.Q.s - shape.P.s} m`)
  const { bad, turns, firsts } = sweep(shape)
  expectTurns(turns, shape)
  // Di sini lintasan keduanya bebas dari kotak yang lain, jadi id terkecil (mobil 1) yang jalan lebih dulu.
  assert.ok(firsts.length > 0 && firsts.every((f) => f === 1), `mobil 1 lewat simpul jauh lebih dulu (${firsts.join('')})`)
  // Tanpa R34 keduanya memilih simpul jauh terlambat (seed 1); R34 membuat keduanya tiba di garis simpul jauh, dan
  // siklusnya tetap ada (mutan tanpa pemutus siklus: buntu, t4r4-evidence/mutants-battery.log).
  assert.deepEqual(bad, [], 'semua selisih awal: lewat dalam 30 s, tunggu ≤ 10 s, tanpa tumpang tindih')
})

test('R33: the same wait cycle with neither car late (seed 7: 3- and 4-arm nodes 7.1 m apart; seed 9: 11.9 m) clears within 10 s, without overlap', () => {
  // t4r4-evidence/stuck7-base.log dan stuck9-base.log: simpul 3 dan 4 lengan 7,11 m dan 11,88 m terpisah, kedua mobil
  // menunggu di garisnya (tidak late) dan saling dihitung di dalam lewat lintasan keluarnya. Seed 7 (jalan tertiary,
  // garis 6,4 dan 5,15 m): yang menuju simpul 4 lengan lurus (399), yang menuju simpul 3 lengan belok kanan (203).
  // Seed 9 (garis 7,15 m di kedua simpul, jalan keluar terlebar 9 m): jalan primary.
  const cases = [
    { gap: 7.1, opts: { kind: 'tertiary', fourQ: true, bendP: true }, yAtP: 'right' },
    { gap: 11.9, opts: { kind: 'primary', fourQ: true }, yAtP: 'straight' },
  ]
  for (const { gap, opts, yAtP } of cases) {
    const shape = twoNodes(gap, opts)
    assert.deepEqual([shape.P.arms, shape.Q.arms], [3, 4], `fixture ${gap} m: simpul 3 dan 4 lengan`)
    const { bad, turns, late: lates } = sweep(shape)
    expectTurns(turns, shape, { yAtP })
    assert.ok(lates.some(([x, y]) => x === false && y === false), `fixture ${gap} m: ada run tempat keduanya tidak late`)
    assert.deepEqual(bad, [], `${gap} m: semua selisih awal lewat dalam 30 s, tunggu ≤ 10 s, tanpa tumpang tindih`)
  }
})

test('R33: when neither waiting car can drive its path without touching the other box, neither is forced through', () => {
  // A (tertiary) menikung di P, jadi garis kedua mobil 6,4 m dan masing-masing menunggu 0,7 m sesudah simpul yang baru
  // dilewatinya, masih menyerong: lintasan tiap mobil menyentuh kotak mobil lain. Aturan R33: tidak ada yang dipaksa
  // jalan (temuan, bukan perbaikan), jadi tidak boleh ada tumpang tindih.
  const shape = twoNodes(7.1, { kind: 'tertiary', fourQ: true, bendP: true, nOnA: true })
  assert.deepEqual([shape.P.arms, shape.Q.arms], [3, 4], 'fixture: simpul 3 dan 4 lengan')
  const hits = []
  for (let off = -10; off <= 10; off += 2.5) {
    const r = crossRun(shape, off, 20)
    if (r.hit !== null) hits.push({ off, hit: r.hit })
  }
  assert.deepEqual(hits, [], 'tanpa tumpang tindih di semua selisih awal')
})

// --- R34: melihat simpul sesudah simpul yang dipilih ----------------------------------------

/**
 * Bentuk a1 seed 2 (203:425, task-4-report.md:535): jalan secondary 8 m dengan simpul 2 lengan K (sambungan way A ke
 * way A2) 9 m sebelum simpang 3 lengan J (CROSS) dengan jalan samping secondary dari sisi fz 0,8.
 */
const ID_A2 = 1006
const kinkTile = () => {
  const K = lonLatIn(KEY_A, 0.7 - 9 / tileFrame(KEY_A).w, 0.5)
  const tile = tileOf(KEY_A, [
    way(ID_A, { highway: 'secondary' }, [ROAD_A[0], ROAD_A[1], K]),
    way(ID_A2, { highway: 'secondary' }, [K, CROSS, ROAD_A[3]]),
    way(ID_S1, { highway: 'secondary' }, [lonLatIn(KEY_A, 0.7, 0.8), CROSS]),
  ])
  const { graph } = indexedGraph(tile)
  return { graph, a: roadIndex(tile, ID_A), a2: roadIndex(tile, ID_A2), s: roadIndex(tile, ID_S1) }
}

/**
 * Mobil X melaju v ke simpul pertama lalu ke simpul kedua; pesaing R dari jalan samping (rd m sebelum simpul kedua)
 * memotong lajur X. @returns {{hit, xLate, xThrough}} xLate = jawaban pertama X di simpul kedua dengan me.late
 */
const lookaheadRun = (graph, { x0, v, intoX, r0, rPick, node2, xArm, seconds = 20 }) => {
  const pick = pickRng(graph, (c, nodeId) => (c.id === 1 ? intoX(nodeId) : rPick))
  const rec = recordingRules()
  const traffic = trafficOn(graph, { rng: pick.rng, rules: rec.rules })
  const x = traffic.addCar(x0)
  x.v = v
  const r = traffic.addCar(r0)
  let hit = null
  let choseLate = null
  for (let t = 0; t < seconds; t += STEP) {
    pick.prime(traffic.cars)
    traffic.update(STEP, FAR, FAR)
    if (choseLate === null && x.next?.nodeId === node2.nodeId && x.next.arms >= 3) {
      choseLate = late((x.next.at - x.pos.s) * x.pos.dir, x.next.stopM, x.v)
    }
    if (hit === null && boxesOverlap(x, r)) hit = +t.toFixed(2)
  }
  return { hit, choseLate, askedLate: rec.first.get(`1@${xArm}`)?.late, xPast: (x.pos.s - node2.s) * x.pos.dir }
}

test('R34: a car at 12.2 m/s past a 2-arm node 9 m before a 3-arm junction can still stop for it, and does not run into a car turning there', () => {
  const { graph, a, a2, s } = kinkTile()
  const kNode = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: 0 })
  const jNode = graph.nextNode({ tileKey: KEY_A, road: a2, dir: 1, s: 0 })
  assert.deepEqual([kNode.arms, jNode.arms], [2, 3], 'fixture: K 2 lengan, J 3 lengan')
  assert.ok(Math.abs(jNode.s - 9) < 0.1, `fixture: K–J ${jNode.s} m`)
  const bad = []
  let rightTurns = 0
  for (let rd = 5; rd <= 40; rd++) {
    const res = lookaheadRun(graph, {
      x0: { tileKey: KEY_A, road: a, dir: 1, s: kNode.s - 40 }, v: 12.2,
      intoX: () => (o) => o.road === a2 && o.dir === 1,
      r0: before(graph, s, rd), rPick: isRight, node2: jNode, xArm: `${ID_A2}:1`,
    })
    rightTurns++
    if (res.hit !== null || res.choseLate !== false || res.askedLate !== false) bad.push({ rd, ...res })
  }
  assert.ok(rightTurns > 0)
  assert.deepEqual(bad, [], 'X tiba di J tidak late (bisa berhenti di garisnya) dan tanpa tumpang tindih')
})

test('R34: the look-ahead walks across two 2-arm joins, so a car at 12.2 m/s is not late at the 3-arm junction behind them', () => {
  // Dua sambungan 2 lengan K0 dan K (6 m lalu 9 m sebelum J). Tanpa menyusuri K, batas kecepatan baru berlaku sesudah
  // X memilih K (15 m sebelum J), dan rem penuh dari 12,2 m/s tidak cukup: X tiba di J late.
  const w = tileFrame(KEY_A).w
  const K0 = lonLatIn(KEY_A, 0.7 - 15 / w, 0.5)
  const K = lonLatIn(KEY_A, 0.7 - 9 / w, 0.5)
  const tile = tileOf(KEY_A, [
    way(ID_A, { highway: 'secondary' }, [ROAD_A[0], ROAD_A[1], K0]),
    way(ID_A2, { highway: 'secondary' }, [K0, K]),
    way(1007, { highway: 'secondary' }, [K, CROSS, ROAD_A[3]]),
    way(ID_S1, { highway: 'secondary' }, [lonLatIn(KEY_A, 0.7, 0.8), CROSS]),
  ])
  const { graph } = indexedGraph(tile)
  const a = roadIndex(tile, ID_A)
  const a3 = roadIndex(tile, 1007)
  const k0 = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: 0 })
  const kNode = graph.nextNode({ tileKey: KEY_A, road: roadIndex(tile, ID_A2), dir: 1, s: 0 })
  const jNode = graph.nextNode({ tileKey: KEY_A, road: a3, dir: 1, s: 0 })
  assert.deepEqual([k0.arms, kNode.arms, jNode.arms], [2, 2, 3], 'fixture: K0 dan K 2 lengan, J 3 lengan')
  const bad = []
  for (let rd = 5; rd <= 40; rd += 5) {
    const res = lookaheadRun(graph, {
      x0: { tileKey: KEY_A, road: a, dir: 1, s: k0.s - 40 }, v: 12.2,
      intoX: () => (o) => o.dir === 1,
      r0: before(graph, roadIndex(tile, ID_S1), rd), rPick: isRight, node2: jNode, xArm: '1007:1',
    })
    if (res.hit !== null || res.choseLate !== false || res.askedLate !== false) bad.push({ rd, ...res })
  }
  assert.deepEqual(bad, [], 'X tiba di J tidak late dan tanpa tumpang tindih')
})

test('R34: a car turning from a living street into a 3.2 m piece arrives at the second 3-arm node not late, without overlap', () => {
  // Bentuk a1 seed 2 (501:621, task-4-report.md:538): dua simpul 3 lengan 3,2 m terpisah, jalan tertiary 7,5 m dan
  // living_street 5 m. X dari living street (jelajah 5 m/s) belok kanan ke potongan itu, lurus di simpul kedua; R dari
  // living street di simpul kedua belok kiri memotong lajur X.
  const fx = 0.7 + 3.2 / tileFrame(KEY_A).w
  const Q = lonLatIn(KEY_A, fx, 0.5)
  const tile = tileOf(KEY_A, [
    way(ID_A, { highway: 'tertiary' }, [ROAD_A[0], ROAD_A[1], CROSS, Q, ROAD_A[3]]),
    way(ID_S1, { highway: 'living_street' }, [lonLatIn(KEY_A, 0.7, 0.8), CROSS]),
    way(ID_S2, { highway: 'living_street' }, [lonLatIn(KEY_A, fx, 0.8), Q]),
  ])
  const { graph } = indexedGraph(tile)
  const a = roadIndex(tile, ID_A)
  const P = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: 0 })
  const QN = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: P.s })
  assert.deepEqual([P.arms, QN.arms], [3, 3], 'fixture: dua simpul 3 lengan')
  assert.ok(Math.abs(QN.s - P.s - 3.2) < 0.05, `fixture: P–Q ${QN.s - P.s} m`)
  const bad = []
  for (let rd = 3; rd <= 30; rd += 0.5) {
    const res = lookaheadRun(graph, {
      x0: before(graph, roadIndex(tile, ID_S1), 25), v: 5,
      intoX: (nodeId) => (o) => o.road === a && o.dir === 1 && (nodeId !== P.nodeId || isRight(o)),
      r0: before(graph, roadIndex(tile, ID_S2), rd), rPick: isLeft, node2: QN, xArm: `${ID_A}:1`,
    })
    if (res.hit !== null || res.choseLate !== false || res.askedLate !== false) bad.push({ rd, ...res })
  }
  assert.deepEqual(bad, [], 'X tiba di simpul kedua tidak late dan tanpa tumpang tindih')
})

// --- R35: titik berhenti mobil late yang disuruh memberi jalan --------------------------------

test('R35: a late car told to yield to a crossing car inside the junction rolls past its line to just short of that car path, never touching it', () => {
  // Perempatan fixture: R (id 1) di jalan B dir 1, 5 m sebelum simpul (0,9 m lewat garisnya, jadi di dalam zona) dan
  // diam menunggu ruang: pemain berdiri di lajur keluarnya 10 m sesudah simpul (di luar insideM, jadi bukan pesaing di
  // dalam). Lajur R di sisi jauh bagi X dan R di luar kerucut jaga jarak X. X (id 2) di jalan A dir 1 (jelajah 8 m/s)
  // memilih simpang pada 8 m dan 6,5 m/s: late (8 − 5,9 + 0,5 < 6,5²/13), disuruh memberi jalan ke R. Rem penuh
  // menghentikan X di ±4,75 m (1,15 m lewat garis); lintasan R baru tersentuh kotak konflik X ±1,7 m sebelum pusat
  // simpul. X tidak menambah kecepatan menuju titik itu, dan berhenti ≥ 0,2 m sebelum lintasan R.
  const { graph } = indexedGraph(TWO_WAY_A)
  const pick = pickRng(graph, () => isStraight)
  const rec = recordingRules()
  const traffic = trafficOn(graph, { rng: pick.rng, rules: rec.rules })
  const r0 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 5)
  const r = traffic.addCar(r0.pos)
  const exit = lanePoint(graph.road(KEY_A, r0.pos.road), r0.node.s + 10, 1)
  const player = { x: exit.x, z: exit.z, h: exit.h, speed: 0 }
  const x = traffic.addCar(beforeNode(graph, TWO_WAY_A, ID_A, 1, 8).pos)
  x.v = 6.5
  let hit = null
  let stopD = null
  let stopM = null
  let stopPose = null
  let maxV = 0
  let rPath = null
  for (let t = 0; t < 10; t += STEP) {
    pick.prime(traffic.cars)
    traffic.update(STEP, player, FAR)
    rPath ??= r.next?.corner?.path ?? null
    maxV = Math.max(maxV, x.v)
    if (hit === null && boxesOverlap(x, r)) hit = +t.toFixed(2)
    if (stopD === null && x.next && x.v < 0.05) {
      stopD = (x.next.at - x.pos.s) * x.pos.dir
      stopM = x.next.stopM
      stopPose = lanePoint(graph.road(KEY_A, x.pos.road), x.pos.s + 0.2, 1)
    }
  }
  assert.deepEqual(rec.first.get(`${x.id}@${ID_A}:1`), { late: true, ans: true }, 'fixture: X late dan disuruh memberi jalan')
  assert.ok(r.v < 0.05 && (r0.node.s - r.pos.s) > 4, 'fixture: R tetap diam di dalam zona')
  assert.equal(hit, null, 'kotak X tidak pernah menyentuh kotak R')
  assert.notEqual(stopD, null, 'X berhenti sebelum melewati simpang')
  assert.ok(stopD < stopM - 2.5, `X berhenti jauh lewat garisnya, di depan lintasan R (d ${stopD}, garis ${stopM})`)
  assert.ok(maxV <= 6.5 + 1e-9, `X tidak menambah kecepatan (maks ${maxV})`)
  assert.equal(poseTouchesPath(stopPose, rPath, CONFLICT_HL, CONFLICT_HW), false, 'X berhenti ≥ 0,2 m sebelum lintasan R (0,3 m dikurangi lewatnya rem bertahap)')
})
