// MapTraffic fix round 3 (peta nyata 3, Task 4): lintasan belok pendek dari garis yang jauh (R29) dan mobil yang
// berkomitmen tanpa pernah bertanya (R30). Kelas a2-far, f, a1 di task-4-overlap-classes.md.
// R29: mobil tetap menunggu di garis R23, tetapi lintasan beloknya dibangun dengan rIn dan rOut ≤ rumus tertutup
//      simpul itu (yieldStopM); antara garis dan awal lintasan mobil di pose lajurnya. Simpul 2 lengan juga.
// R30: jalan pintas berkomitmen (R24) hanya untuk mobil yang sudah bertanya di simpul ini dan dijawab jalan; yang
//      tiba sudah berkomitmen tanpa pernah bertanya tetap bertanya, dan kalau harus memberi jalan ia mengerem penuh.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tileFrame } from '../vendor/peta-inti/index.js'
import { aiOptions, isReversal } from '../src/ai-roads.js'
import { mustYield } from '../src/junction-yield.js'
import { yieldStopM } from '../src/stop-line.js'
import { poseAlong } from '../src/turn-path.js'
import {
  CROSS, FAR, ID_A, ID_B, KEY_A, ROAD_A, STEP, TWO_WAY_A, beforeNode, boxesOverlap, indexedGraph, isRight,
  isStraight, lonLatIn, roadIndex, tileOf, trafficOn, way, wayA, wayB,
} from './map-traffic-fixture.js'

/** Rumus tertutup untuk mobil yang tiba lewat pos di simpul nodeId: jalan keluar terlebar (tanpa putar balik). */
const closedForm = (graph, pos, nodeId) =>
  yieldStopM(Math.max(0, ...graph.options(pos, nodeId).filter((o) => !isReversal(pos, o)).map((o) => graph.road(o.tileKey, o.road).width)))

/** Sampel lintasan belok (61) yang tidak di badan jalan. */
const offRoad = (world, path) => {
  let n = 0
  for (let i = 0; i <= 60; i++) {
    const p = poseAlong(path, i / 60)
    if (world.roadQuery(p.x, p.z).zone !== 'road') n++
  }
  return n
}

/**
 * Lanjutan yang dipilih mobil 20 m sebelum simpul lengan (id, dir), untuk tiap opsi AI di simpul itu.
 * @returns {Array<{turn: number, next: object, base: number}>}
 */
const chosenCorners = (tile, id, dir) => {
  const { world, graph } = indexedGraph(tile)
  const { pos, node } = beforeNode(graph, tile, id, dir, 20)
  const opts = aiOptions(graph, pos, node.nodeId)
  return opts.map((o, i) => {
    const traffic = trafficOn(graph, { rng: () => (i + 0.5) / opts.length })
    const car = traffic.addCar(pos)
    traffic.update(STEP, FAR, FAR)
    assert.ok(car.next?.corner, `lengan ${id} dir ${dir} opsi ${i}: lanjutan dan lintasan belok dipilih`)
    return { turn: o.turn, next: car.next, base: closedForm(graph, pos, node.nodeId), world }
  })
}

/** Jalan B residential memotong A di CROSS dengan sudut `deg` derajat (SKEW_A memakai ±63°). */
const skew = (deg) => {
  const th = (deg * Math.PI) / 180
  const L = 0.25
  return tileOf(KEY_A, [wayA(), way(ID_B, { highway: 'residential' }, [
    lonLatIn(KEY_A, 0.7 - L * Math.cos(th), 0.5 - L * Math.sin(th)), CROSS, lonLatIn(KEY_A, 0.7 + L * Math.cos(th), 0.5 + L * Math.sin(th)),
  ])])
}

/** Dua jalan service 4,5 m yang bertemu di CROSS (simpul 2 lengan) dengan belokan `deg` derajat. */
const serviceBend = (deg) => {
  const th = (deg * Math.PI) / 180
  return tileOf(KEY_A, [
    way(ID_A, { highway: 'service' }, [lonLatIn(KEY_A, 0.4, 0.5), CROSS]),
    way(ID_B, { highway: 'service' }, [CROSS, lonLatIn(KEY_A, 0.7 + 0.3 * Math.cos(th), 0.5 + 0.3 * Math.sin(th))]),
  ])
}

// --- R29: lintasan belok tidak lebih panjang dari rumus tertutup -------------------------

test('R29: on the long-line arm of a 35° skew crossing the car still waits at its R23 line but turns on a closed-form path', () => {
  for (const dir of [1, -1]) {
    for (const { turn, next, base, world } of chosenCorners(skew(35), ID_A, dir)) {
      const label = `A dir ${dir}, belok ${turn.toFixed(2)}`
      assert.ok(next.stopM >= base + 2, `${label}: fixture, garis R23 ${next.stopM} m jauh di belakang rumus tertutup ${base} m`)
      assert.ok(next.corner.rIn <= base + 1e-9, `${label}: rIn ${next.corner.rIn} ≤ ${base}`)
      assert.ok(next.corner.rOut <= base + 1e-9, `${label}: rOut ${next.corner.rOut} ≤ ${base}`)
      assert.equal(offRoad(world, next.corner.path), 0, `${label}: lintasan di badan jalan`)
    }
  }
})

test('R29: at a 90° bend joining two 4.5 m service roads the turn path is capped and stays on the road', () => {
  const tile = serviceBend(90)
  for (const [id, dir] of [[ID_A, 1], [ID_B, -1]]) {
    for (const { turn, next, base, world } of chosenCorners(tile, id, dir)) {
      const label = `${id} dir ${dir}, belok ${turn.toFixed(2)}, simpul ${next.arms} lengan`
      assert.equal(base, yieldStopM(4.5), `${label}: rumus tertutup jalan 4,5 m`)
      assert.ok(next.corner.rIn <= base + 1e-9 && next.corner.rOut <= base + 1e-9, `${label}: rIn ${next.corner.rIn}, rOut ${next.corner.rOut} ≤ ${base}`)
      assert.equal(offRoad(world, next.corner.path), 0, `${label}: lintasan di badan jalan`)
    }
  }
})

// --- R30: mobil yang berkomitmen tanpa pernah bertanya ---------------------------------

const ID_D = 1005
/** Bentuk a1 seed 2: A primary lewat CROSS lalu D (jalan residential 1005) 8,6 m sesudahnya; B primary. */
const clusterTile = () => {
  const fx = 0.7 + 8.6 / tileFrame(KEY_A).w
  const D = lonLatIn(KEY_A, fx, 0.5)
  return tileOf(KEY_A, [
    way(ID_A, { highway: 'primary' }, [ROAD_A[0], ROAD_A[1], CROSS, D, ROAD_A[3]]),
    wayB({ highway: 'primary' }),
    way(ID_D, { highway: 'residential' }, [lonLatIn(KEY_A, fx, 0.2), D, lonLatIn(KEY_A, fx, 0.8)]),
  ])
}

/**
 * rng antrean: sebelum tiap update, tiap mobil yang akan memilih di frame itu (belum punya lanjutan, simpul ≤ 30 m)
 * mendapat indeks opsi pertama yang lolos want(car, nodeId).
 */
const queuedRng = (graph, want) => {
  const queue = []
  return {
    rng: () => queue.shift() ?? 0.5,
    prime: (cars) => {
      queue.length = 0
      for (const c of cars) {
        if (c.next) continue
        const n = graph.nextNode(c.pos)
        if (!n || (n.s - c.pos.s) * c.pos.dir > 30) continue
        const opts = aiOptions(graph, c.pos, n.nodeId)
        if (opts.length === 0) continue
        queue.push((Math.max(0, opts.findIndex(want(c, n.nodeId))) + 0.5) / opts.length)
      }
    },
  }
}

test('R30: a car that turns into a short piece and picks the next junction late does not run into a car turning there', () => {
  const tile = clusterTile()
  const { graph } = indexedGraph(tile)
  const a = roadIndex(tile, ID_A)
  const b = roadIndex(tile, ID_B)
  const d = roadIndex(tile, ID_D)
  const cross = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: 0 })
  const dNode = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: cross.s })
  assert.ok(Math.abs(dNode.s - cross.s - 8.6) < 0.5, `fixture: simpul D ${dNode.s - cross.s} m sesudah CROSS`)
  const before = (road, dir, dist) => {
    const probe = { tileKey: KEY_A, road, dir, s: dir === 1 ? 0 : graph.road(KEY_A, road).length }
    return { ...probe, s: graph.nextNode(probe).s - dir * dist }
  }
  const intoA = (dir) => (o) => o.road === a && o.dir === dir && isRight(o)
  const bad = []
  let shapes = 0
  for (const bDir of [1, -1]) {
    for (const dDir of [1, -1]) {
      const pPos = before(b, bDir, 40)
      const qFar = before(d, dDir, 10)
      if (!aiOptions(graph, pPos, cross.nodeId).some(intoA(1))) continue
      if (!aiOptions(graph, qFar, dNode.nodeId).some(intoA(-1))) continue
      shapes++
      for (const [label, atD] of [['kanan', isRight], ['lurus', isStraight]]) {
        for (let qStart = 5; qStart <= 45; qStart++) {
          const pick = queuedRng(graph, (c, nodeId) => (c.id === 1
            ? nodeId === cross.nodeId ? intoA(1) : atD
            : nodeId === dNode.nodeId ? intoA(-1) : isStraight))
          const traffic = trafficOn(graph, { rng: pick.rng })
          const p = traffic.addCar(pPos)
          const q = traffic.addCar(before(d, dDir, qStart))
          let hit = null
          for (let t = 0; t < 30 && !hit; t += STEP) {
            pick.prime(traffic.cars)
            traffic.update(STEP, FAR, FAR)
            if (boxesOverlap(p, q)) hit = +t.toFixed(2)
          }
          if (hit !== null) bad.push({ bDir, dDir, label, qStart, hit })
        }
      }
    }
  }
  assert.ok(shapes > 0, 'fixture: ada pasangan arah dengan belokan yang dicari')
  assert.deepEqual(bad, [], 'tidak ada tumpang tindih')
})

/**
 * Mobil X di A menuju timur, d m sebelum simpul TWO_WAY_A, sudah melaju v (berkomitmen: tidak bisa berhenti sebelum
 * garisnya), memilih belok kiri (rng 0.5; tikungan dalam 6.7 m) saat update pertama. Pesaing R diam di garis B (dari
 * utara). rules.mustYield dibungkus untuk mencatat siapa bertanya dan pesaing apa yang dilihatnya.
 */
const lateCar = ({ d = 8, v = 10, answerX = null, pick = (r) => ({ id: r.id, inside: r.inside }) } = {}) => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const asked = []
  const rules = {
    mustYield: (me, rivals) => {
      asked.push({ id: me.id, rivals: rivals.map(pick) })
      return me.id === 1 && answerX !== null ? answerX : mustYield(me, rivals)
    },
  }
  const x0 = beforeNode(graph, TWO_WAY_A, ID_A, 1, d)
  const traffic = trafficOn(graph, { rules, rng: () => 0.5 })
  const x = traffic.addCar(x0.pos)
  x.v = v
  const r = traffic.addCar(beforeNode(graph, TWO_WAY_A, ID_B, 1, 8).pos)
  return { traffic, x, r, asked, node: x0.node }
}

test('R30: a car already committed when it picks a 4-arm junction still asks mustYield', () => {
  const { traffic, x, asked } = lateCar()
  traffic.update(STEP, FAR, FAR)
  assert.ok(x.next && x.next.arms >= 3, 'fixture: X memilih simpul 4 lengan pada update pertama')
  const room = (x.next.at - x.pos.s) * x.pos.dir - x.next.stopM + 0.5
  assert.ok(room < (10 * 10) / 13, `fixture: X berkomitmen (${room} m < jarak rem)`)
  assert.ok(asked.some((q) => q.id === x.id), 'X bertanya walau sudah berkomitmen')
})

test('R30: a never-asked committed car told to yield brakes at full and stops, possibly past its line', () => {
  // d 12: masih berkomitmen (12 - 5.9 + 0.5 = 6.6 m < 10²/13 = 7.7 m) tetapi jalur dunia sampai pusat simpul
  // (6.1 m lurus + separuh tikungan kiri 3.4 m) lebih panjang dari jarak rem penuh, jadi berhenti di sana mungkin.
  // Pada d 8 jalur itu cuma 5.5 m: berhenti sebelum pusat mustahil secara fisika, apa pun aturannya.
  const { traffic, x, node } = lateCar({ d: 12, answerX: true })
  let prev = x.v
  let weakest = -Infinity
  let stopM = null
  for (let t = 0; t < 3 && x.v > 0; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    stopM ??= x.next?.stopM ?? null
    if (x.v > 0) weakest = Math.max(weakest, (x.v - prev) / STEP)
    prev = x.v
  }
  const dNode = (node.s - x.pos.s) * x.pos.dir
  assert.equal(x.v, 0, 'X berhenti')
  assert.ok(weakest <= -6.5 + 1e-9, `X mengerem penuh (perlambatan terlemah ${weakest} m/s²)`)
  assert.ok(dNode > 0, `X berhenti sebelum pusat simpul (${dNode} m)`)
  assert.ok(stopM !== null && dNode < stopM, `X berhenti melewati garisnya (${dNode} m < ${stopM} m)`)
})

test('R30: rivals see a never-asked committed car as inside', () => {
  const { traffic, x, r, asked } = lateCar({ answerX: true })
  traffic.update(STEP, FAR, FAR)
  const rAsk = asked.find((q) => q.id === r.id)
  assert.ok(rAsk, 'R bertanya')
  assert.deepEqual(rAsk.rivals.find((o) => o.id === x.id), { id: x.id, inside: true }, 'X di dalam zona bagi R')
})

// Tanda `late` pada pesaing dipakai mustYield untuk memutus seri dua mobil terlambat (id terkecil jalan). X bertanya
// lalu disuruh memberi jalan, jadi ia tidak pernah mendapat "jalan" di simpang ini: bagi R ia di dalam dan terlambat.
test('R30: rivals see a never-asked committed car as late as well as inside', () => {
  const { traffic, x, r, asked } = lateCar({ answerX: true, pick: (o) => ({ id: o.id, inside: o.inside, late: o.late }) })
  traffic.update(STEP, FAR, FAR)
  const rAsk = asked.find((q) => q.id === r.id)
  assert.ok(rAsk, 'R bertanya')
  assert.deepEqual(rAsk.rivals.find((o) => o.id === x.id), { id: x.id, inside: true, late: true })
})

// R diam di garisnya di B, datang dari kanan X (sama kelas: menurut aturan biasa R didahulukan). Keduanya lurus,
// jadi lintasannya berpotongan. X sudah berkomitmen tanpa pernah bertanya; R belum masuk, jadi bagi X yang
// terlambat R tidak menghalangi: X tidak mengerem untuk R dan lewat, R menunggu X.
test('R30: a never-asked committed car does not yield to a rival that is still outside, even one from its right', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  // R memilih lebih dulu (id 1): opsi B −1 = [A −1, A +1, B lurus] → 0.9; X: opsi A +1 = [A lurus, B −1, B +1] → 0.1
  const draws = [0.9, 0.1]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const r = traffic.addCar(beforeNode(graph, TWO_WAY_A, ID_B, -1, 6).pos)
  const x0 = beforeNode(graph, TWO_WAY_A, ID_A, 1, 12)
  const x = traffic.addCar(x0.pos)
  x.v = 10
  // lurus berarti tetap di way A (satu catatan jalan melewati CROSS): ukur posisi terhadap s simpul
  const before = () => x.pos.road === x0.pos.road && x.pos.s < x0.node.s
  let minV = x.v
  let overlapAt = null
  let fromRight = null
  let straight = null
  for (let t = 0; t < 6; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    // definisi "dari kanan" junction-yield.js: sin(arah datang R − arah datang X) > sin 30°
    fromRight ??= x.next && r.next ? Math.sin(r.next.approachH - x.next.approachH) > 0.5 : null
    straight ??= x.next && r.next ? isStraight(x.next) && isStraight(r.next) : null
    if (before()) minV = Math.min(minV, x.v)
    if (overlapAt === null && boxesOverlap(x, r)) overlapAt = +t.toFixed(2)
  }
  assert.equal(fromRight, true, 'fixture: R datang dari kanan X')
  assert.equal(straight, true, 'fixture: X dan R sama-sama lurus, lintasannya berpotongan')
  assert.equal(before(), false, 'X melewati simpang')
  assert.ok(minV > 1, `X tidak berhenti untuk R (kecepatan terendah sebelum simpang ${minV} m/s)`)
  assert.equal(overlapAt, null, 'tanpa tumpang tindih')
})
