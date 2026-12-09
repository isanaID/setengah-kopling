// MapTraffic fix round 2 (peta nyata 3, Task 4): garis berhenti dari geometri lintasan (R23), berkomitmen saat
// tidak bisa berhenti lagi (R24), belokan di dua simpul berdekatan tanpa lompatan (R25), dan kecepatan terlihat
// di lintasan belok (RR-M2). Fixture di tests/map-traffic-fixture.js. Semua cek tumpang tindih memakai kotak
// berarah 4,3 × 1,8 m (boxesOverlap, SAT) tiap STEP 0,05 s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { tileFrame } from '../vendor/peta-inti/index.js'
import { CAR } from '../src/car.js'
import { mustYield } from '../src/junction-yield.js'
import {
  CROSS, FAR, ID_A, ID_B, KEY_A, PRIMARY_A, ROAD_A, SKEW_A, STEP, TWO_WAY_A, beforeNode, boxesOverlap, draw,
  indexedGraph, isLeft, isRight, isStraight, lonLatIn, roadIndex, tileOf, trafficOn, way, wayB, wrap,
} from './map-traffic-fixture.js'

/** MapTraffic memilih lanjutan saat simpul ≤ 30 m di depan (CHOOSE_M). */
const CHOOSE_M = 30
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

/**
 * rng untuk beberapa mobil yang masing-masing harus mengambil `want` di simpang `nodeId`: sebelum tiap update,
 * antrean diisi pilihan mobil yang akan memilih di frame itu (belum punya lanjutan, simpang ≤ CHOOSE_M), urut
 * seperti larik mobil. Urutan memilih jadi tidak bergantung pada siapa yang lebih dulu sampai.
 */
const picker = (graph, nodeId, want) => {
  const queue = []
  return {
    rng: () => queue.shift() ?? 0.5,
    prime: (cars) => {
      queue.length = 0
      for (const c of cars) {
        if (c.next) continue
        const n = graph.nextNode(c.pos)
        if (n?.nodeId === nodeId && (n.s - c.pos.s) * c.pos.dir <= CHOOSE_M) queue.push(draw(graph, c.pos, want))
      }
    },
  }
}

/** Mobil yang mendekat dari jauh dianggap memberi jalan kalau kecepatannya ≤ 30 m dari simpul turun di bawah ini (m/s). */
const GAVE_WAY_MS = 4
/**
 * Dua mobil lurus melewati simpang: `a` mulai a.d m sebelum simpul, `b` mulai di tiap jarak `starts`.
 * @returns {{overlaps: object[], aWaited: number, bWaited: number, bGaveWay: number, through: number}} run yang
 *   bertumpuk (frame pertama), run tempat a/b sempat menunggu diam, run tempat b melambat di bawah GAVE_WAY_MS
 *   ≤ 30 m dari simpul (b harus mulai lebih jauh dari itu), dan run tempat keduanya lewat ≥ 20 m sesudah simpul
 */
const straightPairs = (tile, a, b, starts, seconds) => {
  const { graph } = indexedGraph(tile)
  const out = { overlaps: [], aWaited: 0, bWaited: 0, bGaveWay: 0, through: 0, aStop: null }
  for (const start of starts) {
    const a0 = beforeNode(graph, tile, a.id, a.dir, a.d)
    const b0 = beforeNode(graph, tile, b.id, b.dir, start)
    const pick = picker(graph, a0.node.nodeId, isStraight)
    const traffic = trafficOn(graph, { rng: pick.rng })
    const ca = traffic.addCar(a0.pos)
    const cb = traffic.addCar(b0.pos)
    let waited = { a: 0, b: 0 }
    let bSlowest = Infinity
    let hit = null
    for (let t = 0; t < seconds && !hit; t += STEP) {
      pick.prime(traffic.cars)
      traffic.update(STEP, FAR, FAR)
      out.aStop ??= ca.next?.stopM ?? null
      waited = { a: Math.max(waited.a, ca.waitedS), b: Math.max(waited.b, cb.waitedS) }
      if (Math.hypot(cb.x - b0.node.x, cb.z - b0.node.z) <= CHOOSE_M) bSlowest = Math.min(bSlowest, cb.v)
      if (boxesOverlap(ca, cb)) hit = { start, t: +t.toFixed(2), aV: ca.v, bV: cb.v }
    }
    if (hit) out.overlaps.push(hit)
    out.aWaited += waited.a > 0 ? 1 : 0
    out.bWaited += waited.b > 0 ? 1 : 0
    out.bGaveWay += bSlowest < GAVE_WAY_MS ? 1 : 0
    const past = (c, c0) => c.pos.road === c0.pos.road && (c.pos.s - c0.node.s) * c.pos.dir > 20
    out.through += past(ca, a0) && past(cb, b0) ? 1 : 0
  }
  return out
}

// --- R23: garis berhenti dari geometri lintasan --------------------------------------

test('fixture: SKEW_A crosses road A at about 63°, TWO_WAY_A at 90°', () => {
  for (const [tile, deg] of [[SKEW_A, 63.4], [TWO_WAY_A, 90]]) {
    const { graph } = indexedGraph(tile)
    const a = beforeNode(graph, tile, ID_A, 1, 10)
    const b = beforeNode(graph, tile, ID_B, 1, 10)
    const ha = graph.pointAt(KEY_A, a.pos.road, a.pos.s).h
    const hb = graph.pointAt(KEY_A, b.pos.road, b.pos.s).h
    const angle = (Math.abs(wrap(hb - ha)) * 180) / Math.PI
    assert.ok(Math.abs(Math.min(angle, 180 - angle) - Math.min(deg, 180 - deg)) < 1, `sudut temu ${angle}°`)
  }
})

test('R23: at a 63° crossing a car waiting on road A is never touched by a straight car on B, 36 arrival timings', () => {
  const r = straightPairs(SKEW_A, { id: ID_A, dir: -1, d: 25 }, { id: ID_B, dir: 1 }, range(25, 60), 40)
  assert.deepEqual(r.overlaps, [], 'tidak ada tumpang tindih')
  assert.equal(r.through, 36, 'keduanya lewat di semua 36 run')
  assert.ok(r.aWaited >= 10, `mobil A benar-benar menunggu di garisnya (${r.aWaited} run)`)
  // Rumus tertutup (lebar/2 + panjang/2 + 0,5 = 5,9 m) menaruh moncong di badan jalan B; garisnya harus mundur.
  assert.ok(r.aStop > 5.9 + 0.5 && r.aStop <= 25, `garis berhenti ${r.aStop} m`)
})

test('R23 control: the same sweep at the 90° crossing has no overlap and keeps the closed-form stop line', () => {
  const r = straightPairs(TWO_WAY_A, { id: ID_A, dir: -1, d: 25 }, { id: ID_B, dir: 1 }, range(25, 60), 40)
  assert.deepEqual(r.overlaps, [], 'tidak ada tumpang tindih')
  assert.equal(r.through, 36)
  assert.ok(r.aWaited >= 10, `mobil A menunggu (${r.aWaited} run)`)
  assert.ok(Math.abs(r.aStop - (6.5 / 2 + CAR.length / 2 + 0.5)) < 1e-9, `garis berhenti ${r.aStop} m = 5,9 m`)
})

// --- R24: berkomitmen saat tidak bisa berhenti sebelum garis ---------------------------

test('R24: a fast primary car and a late residential car never overlap, 81 arrival timings', () => {
  const r = straightPairs(PRIMARY_A, { id: ID_A, dir: -1, d: 150 }, { id: ID_B, dir: 1 }, range(60, 140), 40)
  assert.deepEqual(r.overlaps, [], 'tidak ada tumpang tindih')
  assert.equal(r.through, 81, 'keduanya lewat di semua 81 run')
  // Mobil residential biasanya hanya melambat sampai mobil primary lewat, jarang diam (waitedS).
  assert.ok(r.bGaveWay >= 5, `mobil residential memberi jalan di sebagian run (${r.bGaveWay})`)
})

test('R24: a car that can no longer stop before its line is never asked to give way (its own decision)', () => {
  // Salinan BRAKE_MS2 dan LINE_SLACK_M map-traffic.js. Tanpa aturan ini mobil residential yang sudah tidak bisa
  // berhenti tetap bertanya, diminta memberi jalan, lalu mengerem sampai ke dalam simpang.
  const brake = 6.5
  const slack = 0.5
  const { graph } = indexedGraph(PRIMARY_A)
  let calls = 0
  let fastCalls = 0
  const late = []
  for (const start of range(85, 110)) {
    const a0 = beforeNode(graph, PRIMARY_A, ID_A, -1, 150)
    const b0 = beforeNode(graph, PRIMARY_A, ID_B, 1, start)
    const pick = picker(graph, a0.node.nodeId, isStraight)
    let traffic = null
    const rules = {
      mustYield: (me, rivals) => {
        const car = traffic.cars.find((c) => c.id === me.id)
        const room = (car.next.at - car.pos.s) * car.pos.dir - car.next.stopM + slack
        calls++
        if (car.v >= 5) fastCalls++
        if (room < (car.v * car.v) / (2 * brake)) late.push({ start, room: +room.toFixed(2), v: +car.v.toFixed(2) })
        return mustYield(me, rivals)
      },
    }
    traffic = trafficOn(graph, { rng: pick.rng, rules })
    traffic.addCar(a0.pos)
    traffic.addCar(b0.pos)
    for (let t = 0; t < 30; t += STEP) {
      pick.prime(traffic.cars)
      traffic.update(STEP, FAR, FAR)
    }
  }
  assert.ok(calls > 0 && fastCalls > 0, `ada pertanyaan dari mobil yang masih cepat (${fastCalls} dari ${calls})`)
  assert.deepEqual(late.slice(0, 3), [], 'tidak ada pertanyaan sesudah mobil tidak bisa berhenti sebelum garisnya')
})

// --- R25: dua simpul berdekatan -------------------------------------------------------

const ID_D = 1005
/** Jalan A dengan simpang kedua `gap` m sesudah CROSS (jalan D memotong di sana), seperti closenodes.mjs reviewer. */
const closeNodes = (gap) => {
  const fx = 0.7 + gap / tileFrame(KEY_A).w
  const D = lonLatIn(KEY_A, fx, 0.5)
  return tileOf(KEY_A, [
    way(ID_A, { highway: 'residential' }, [ROAD_A[0], ROAD_A[1], CROSS, D, ROAD_A[3]]),
    wayB(),
    way(ID_D, { highway: 'residential' }, [lonLatIn(KEY_A, fx, 0.2), D, lonLatIn(KEY_A, fx, 0.8)]),
  ])
}

/**
 * Satu mobil di jalan B belok `first` ke A menuju timur di CROSS, lalu `second` di simpang D. Langkah pose
 * terbesar di atas v·STEP dan beda arah terbesar per frame, sampai 25 m sesudah D.
 */
const closeTurn = (tile, bDir, first, second) => {
  const { graph } = indexedGraph(tile)
  const b0 = beforeNode(graph, tile, ID_B, bDir, 60)
  const a = roadIndex(tile, ID_A)
  const onA = (o) => o.road === a && o.dir === 1 && first(o)
  const cross = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: 0 })
  const dNode = graph.nextNode({ tileKey: KEY_A, road: a, dir: 1, s: cross.s })
  const draws = [draw(graph, b0.pos, onA)]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const car = traffic.addCar(b0.pos)
  let prev = { x: car.x, z: car.z, h: car.h }
  const worst = { jump: 0, dh: 0, turnedAtD: false, reachedA: false, frames: 0 }
  for (let t = 0; t < 30; t += STEP) {
    if (car.pos.road === a && draws.length === 0 && !car.next) {
      const n = graph.nextNode(car.pos)
      if (n?.nodeId === dNode.nodeId && (n.s - car.pos.s) <= CHOOSE_M) draws.push(draw(graph, car.pos, second))
    }
    traffic.update(STEP, FAR, FAR)
    worst.jump = Math.max(worst.jump, Math.hypot(car.x - prev.x, car.z - prev.z) - car.v * STEP)
    worst.dh = Math.max(worst.dh, Math.abs(wrap(car.h - prev.h)))
    prev = { x: car.x, z: car.z, h: car.h }
    worst.frames++
    if (car.pos.road === a) worst.reachedA = true
    if (car.pos.road !== a && car.pos.road !== b0.pos.road) worst.turnedAtD = true
    const pastD = worst.reachedA && (car.pos.road !== a || car.pos.s > dNode.s)
    if (pastD && Math.hypot(car.x - dNode.x, car.z - dNode.z) > 25) break
  }
  return { ...worst, gap: dNode.s - cross.s }
}

test('R25: two nodes 6 m apart, turn at the first: no pose jump and no heading snap, left and right', () => {
  const tile = closeNodes(6)
  const cases = [
    ['kiri lalu lurus', 1, isLeft, isStraight],
    ['kanan lalu lurus', -1, isRight, isStraight],
    ['kiri lalu kanan', 1, isLeft, isRight],
    ['kanan lalu kiri', -1, isRight, isLeft],
  ]
  for (const [label, bDir, first, second] of cases) {
    const r = closeTurn(tile, bDir, first, second)
    assert.ok(Math.abs(r.gap - 6) < 0.2, `fixture: simpul berjarak ${r.gap} m`)
    assert.ok(r.reachedA && r.frames > 100, `${label}: mobil sampai di A lewat simpul pertama (${r.frames} frame)`)
    assert.ok(r.jump <= 0.05, `${label}: langkah pose ${r.jump} m di atas v·dt`)
    assert.ok(r.dh <= (10 * Math.PI) / 180, `${label}: beda arah ${(r.dh * 180) / Math.PI}° dalam 0,05 s`)
    assert.equal(r.turnedAtD, second !== isStraight, `${label}: pilihan di simpul kedua diambil`)
  }
})

// --- RR-M2: kecepatan terlihat di lintasan belok ---------------------------------------

test('RR-M2: through a left turn the visible speed changes by at most accel or brake × dt + 0.1 m/s per frame', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const a0 = beforeNode(graph, TWO_WAY_A, ID_A, 1, 60)
  const draws = [draw(graph, a0.pos, isLeft)]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const car = traffic.addCar(a0.pos)
  // Salinan ACCEL_MS2 dan BRAKE_MS2 map-traffic.js (traffic.js:89-93).
  const up = 2.2 * STEP + 0.1
  const down = 6.5 * STEP + 0.1
  let prev = { x: car.x, z: car.z }
  let lastVis = null
  let slowest = Infinity
  let worst = { up: 0, down: 0 }
  for (let t = 0; t < 30; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    const vis = Math.hypot(car.x - prev.x, car.z - prev.z) / STEP
    prev = { x: car.x, z: car.z }
    if (lastVis !== null) worst = { up: Math.max(worst.up, vis - lastVis), down: Math.max(worst.down, lastVis - vis) }
    lastVis = vis
    if (car.pos.road !== a0.pos.road || Math.hypot(car.x - a0.node.x, car.z - a0.node.z) < 8) slowest = Math.min(slowest, vis)
    if (car.pos.road !== a0.pos.road && Math.hypot(car.x - a0.node.x, car.z - a0.node.z) > 20) break
  }
  assert.ok(car.pos.road === roadIndex(TWO_WAY_A, ID_B), 'mobil belok ke B')
  assert.ok(worst.up <= up, `naik ${worst.up} m/s dalam satu frame (batas ${up})`)
  assert.ok(worst.down <= down, `turun ${worst.down} m/s dalam satu frame (batas ${down})`)
  // Belok kiri 90° di residential: turnSpeed = max(3, 8·(1 − 1/2)) = 4 m/s, sekarang kecepatan yang terlihat.
  assert.ok(Math.abs(slowest - 4) <= 0.3, `kecepatan terlihat terendah di belokan ${slowest} m/s`)
})
