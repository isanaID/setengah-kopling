// MapTraffic memberi jalan di simpang (peta nyata 3, Task 4; spec §5.3). Fixture di tests/map-traffic-fixture.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAR } from '../src/car.js'
import { ROAD_WIDTH } from '../vendor/peta-inti/index.js'
import { YIELD, mustYield } from '../src/junction-yield.js'
import {
  CROSS, FAR, ID_A, ID_B, KEY_A, ROAD_A, STEP, TWO_WAY_A, atYieldLine, beforeNode, boxesOverlap, draw,
  indexedGraph, isLeft, isRight, isStraight, lonLatIn, near, roadIndex, run, runChecked, tileOf, trafficOn,
  way, wayA,
} from './map-traffic-fixture.js'

// --- Memberi jalan di simpang (Task 4) ------------------------------------------------
// Perempatan fixture: jalan A dir 1 melaju ke +x, jalan B dir 1 melaju ke +z. Bagi mobil di B, mobil A
// datang dari x < 0, yaitu dari kanannya (kiri = (cos h, −sin h) = +x untuk h = 0).

test('the box overlap check itself: crossing cars 2.5 m apart touch, 3.2 m apart do not', () => {
  const me = { x: 0, z: 0, h: 0 }
  assert.equal(boxesOverlap(me, { x: 2.5, z: 0, h: Math.PI / 2 }), true, '2,15 + 0,9 > 2,5')
  assert.equal(boxesOverlap(me, { x: 3.2, z: 0, h: Math.PI / 2 }), false)
  assert.equal(boxesOverlap(me, { x: 0, z: 4.2, h: 0 }), true, 'beriringan 4,2 m < 4,3 m')
  assert.equal(boxesOverlap(me, { x: 1.9, z: 0, h: 0 }), false, 'berdampingan 1,9 m > 1,8 m')
  assert.equal(boxesOverlap(me, { x: 1.7, z: 2.9, h: -Math.PI / 4 }), false, 'diagonal: terpisah hanya di sumbu mobil lain')
  assert.equal(boxesOverlap({ x: 1.7, z: 2.9, h: -Math.PI / 4 }, me), false, 'urutan argumen tidak berpengaruh')
})

test('two cars at a crossing never overlap', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const a = roadIndex(TWO_WAY_A, ID_A)
  const b = roadIndex(TWO_WAY_A, ID_B)
  // Mobil A satu meter lebih dekat, jadi ia memilih lebih dulu: urutan opsi [A lurus, B −1, B +1] untuk
  // mobil A dan [A −1, A +1, B lurus] untuk mobil B; keduanya lurus = persilangan 90°.
  const draws = [0.1, 0.9]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const east = traffic.addCar(beforeNode(graph, TWO_WAY_A, ID_A, 1, 39).pos)
  const south = traffic.addCar(beforeNode(graph, TWO_WAY_A, ID_B, 1, 40).pos)
  const nodeS = { east: east.pos.s + 39, south: south.pos.s + 40 }
  let minGap = Infinity
  let southWaited = 0
  let eastWaited = 0
  for (let t = 0; t < 30; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    assert.equal(boxesOverlap(east, south), false, `bertumpuk pada t = ${t.toFixed(2)} s`)
    minGap = Math.min(minGap, Math.hypot(east.x - south.x, east.z - south.z))
    southWaited = Math.max(southWaited, south.waitedS)
    eastWaited = Math.max(eastWaited, east.waitedS)
  }
  assert.ok(east.pos.road === a && east.pos.s > nodeS.east + 20, 'mobil A lurus melewati simpang')
  assert.ok(south.pos.road === b && south.pos.s > nodeS.south + 20, 'mobil B lurus melewati simpang')
  assert.ok(minGap < 12, `keduanya benar-benar bertemu di simpang (jarak terdekat ${minGap} m)`)
  assert.ok(southWaited > 0, 'mobil B (lawan datang dari kanannya) yang menunggu')
  assert.equal(eastWaited, 0, 'mobil A tidak pernah menunggu')
})

/** Jalan A sebagai primary_link berlebar tag 12 m dan B tertiary yang berakhir di CROSS: simpang T. */
const ROAD_B_HALF = [lonLatIn(KEY_A, 0.7, 0.2), CROSS]
const T_A = tileOf(KEY_A, [wayA({ highway: 'primary_link', width: '12' }), way(ID_B, { highway: 'tertiary' }, ROAD_B_HALF)])
/** Jalan A dipotong dua way di fx 0.5 tanpa jalan B: sambungan 2 lengan. */
const ID_A2 = 1003
const JOIN_A = tileOf(KEY_A, [
  way(ID_A, { highway: 'residential' }, ROAD_A.slice(0, 2)),
  way(ID_A2, { highway: 'residential' }, ROAD_A.slice(1)),
])

/** rules.mustYield mata-mata yang selalu menyuruh menunggu. */
const alwaysYield = () => {
  const calls = []
  return { calls, rules: { mustYield: (me, rivals) => { calls.push({ me, rivals }); return true } } }
}

test('a 2-arm join gets no yield check: the car passes', () => {
  const { graph } = indexedGraph(JOIN_A)
  const { pos, node } = beforeNode(graph, JOIN_A, ID_A, 1, 40)
  assert.equal(node.arms, 2, 'fixture: sambungan 2 lengan')
  const spy = alwaysYield()
  const traffic = trafficOn(graph, spy)
  const car = traffic.addCar(pos)
  const passed = run(traffic, 20, { until: () => car.pos.road === roadIndex(JOIN_A, ID_A2) })
  assert.ok(passed, 'mobil melewati sambungan')
  assert.equal(spy.calls.length, 0, 'mustYield tidak dipanggil')
})

test('a 3-arm junction gets the yield check: stop at the line, rank from ROAD_WIDTH, waitedS counts', () => {
  const { graph } = indexedGraph(T_A)
  const fromA = beforeNode(graph, T_A, ID_A, 1, 40)
  const fromB = beforeNode(graph, T_A, ID_B, 1, 40)
  assert.equal(fromA.node.arms, 3, 'fixture: simpang T')
  assert.equal(graph.road(KEY_A, fromA.pos.road).width, 12, 'fixture: lebar rekaman dari tag, bukan kelas')
  const spy = alwaysYield()
  const traffic = trafficOn(graph, spy)
  const carA = traffic.addCar(fromA.pos)
  const carB = traffic.addCar(fromB.pos)
  run(traffic, 20)
  for (const [car, node] of [[carA, fromA.node], [carB, fromB.node]]) {
    assert.equal(car.v, 0, `mobil ${car.id} berhenti`)
    atYieldLine(car, node, 12, `mobil ${car.id} di garis berhenti`)
    assert.ok(car.waitedS > 10, `waitedS mobil ${car.id} bertambah (${car.waitedS})`)
  }
  const last = spy.calls.findLast((c) => c.me.id === carA.id)
  assert.equal(last.me.rank, ROAD_WIDTH.primary_link, 'rank = ROAD_WIDTH kelas, bukan lebar tag')
  assert.equal(last.me.inside, false)
  near(last.me.approachH, Math.PI / 2, 1e-6, 'mobil A datang menuju +x')
  assert.deepEqual(last.rivals.map((r) => [r.id, r.rank, r.isPlayer, r.inside]), [[carB.id, ROAD_WIDTH.tertiary, false, false]])
  near(last.rivals[0].approachH, 0, 1e-6, 'mobil B datang menuju +z')
  assert.ok(last.rivals[0].waitedS > 10, 'waitedS lawan ikut terkirim')
})

test('the player as a rival: inside the junction holds the car at any speed, a still player on an arm does not', () => {
  const { world, graph } = indexedGraph(TWO_WAY_A)
  const [nx, nz] = world.toSession(CROSS)
  const outcome = (dx, speed) => {
    const traffic = trafficOn(graph)
    const { pos, node } = beforeNode(graph, TWO_WAY_A, ID_B, 1, 40)
    const car = traffic.addCar(pos)
    const player = { x: nx + dx, z: nz, h: Math.PI / 2, speed }
    const passed = run(traffic, 20, { player, until: () => car.pos.road !== pos.road })
    return { passed, car, node }
  }
  const inside = outcome(-5, 0)
  assert.equal(inside.passed, false, 'pemain diam 5 m dari pusat (di dalam zona) menahan')
  atYieldLine(inside.car, inside.node, graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_A)).width, 'tertahan di garis, bukan oleh kerucut')
  assert.equal(outcome(-12, 0).passed, true, 'pemain diam di lengan tidak menahan')
  assert.equal(outcome(-12, 3).passed, false, 'pemain bergerak di lengan menahan')
  assert.equal(outcome(-20, 3).passed, true, 'lebih dari 15 m dari simpul: bukan pesaing')
})

test('four equal cars at a crossing: the deadlock breaker lets them all through without overlap', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const starts = [[ID_A, 1], [ID_A, -1], [ID_B, 1], [ID_B, -1]].map(([id, dir]) => {
    const road = roadIndex(TWO_WAY_A, id)
    const node = graph.nextNode({ tileKey: KEY_A, road, dir: 1, s: 0 })
    return { tileKey: KEY_A, road, dir, s: node.s - dir * 40 }
  })
  // Semua lurus. Keempatnya memilih pada frame yang sama, urut seperti larik mobil; sesudah simpang tidak
  // ada pilihan lagi (ujung buntu hanya menawarkan putar balik, ujung potong margin bukan simpul).
  // Belok kiri tidak dipakai di sini: lihat laporan Task 4 (belokan di pusat simpul menyapu lajur seberang).
  const draws = starts.map((pos) => {
    const node = graph.nextNode(pos)
    const opts = graph.options(pos, node.nodeId).filter((o) => !(o.road === pos.road && o.dir === -pos.dir))
    const i = opts.findIndex((o) => Math.abs(o.turn) < 1e-6)
    assert.ok(i >= 0, 'ada lanjutan lurus')
    return (i + 0.5) / opts.length
  })
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const cars = starts.map((pos) => traffic.addCar(pos))
  const through = new Set()
  let longestWait = 0
  for (let t = 0; t < 30 && through.size < cars.length; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    for (const [i, c] of cars.entries()) {
      for (const o of cars.slice(i + 1)) assert.equal(boxesOverlap(c, o), false, `mobil ${c.id} dan ${o.id} bertumpuk pada t = ${t.toFixed(2)} s`)
      longestWait = Math.max(longestWait, c.waitedS)
      if ((c.pos.s - starts[i].s) * c.pos.dir > 45) through.add(c.id)
    }
  }
  assert.ok(longestWait > 4, `semua sempat saling menunggu lebih dari 4 s (terlama ${longestWait} s)`)
  assert.equal(through.size, cars.length, `semua melewati simpang dalam 30 s (${[...through]})`)
})

test('cars queued behind the front ones do not stall the deadlock breaker', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const arms = [[ID_A, 1], [ID_A, -1], [ID_B, 1], [ID_B, -1]].map(([id, dir]) => {
    const road = roadIndex(TWO_WAY_A, id)
    const node = graph.nextNode({ tileKey: KEY_A, road, dir: 1, s: 0 })
    const at = (d) => ({ tileKey: KEY_A, road, dir, s: node.s - dir * d })
    const opts = graph.options(at(40), node.nodeId).filter((o) => !(o.road === road && o.dir === -dir))
    return { at, straight: (opts.findIndex((o) => Math.abs(o.turn) < 1e-6) + 0.5) / opts.length }
  })
  // Mobil antrean dibuat lebih dulu, jadi id-nya lebih kecil dari mobil terdepan. Mobil terdepan memilih
  // lebih dulu (lebih dekat ke simpang), lalu antrean; semuanya lurus.
  const draws = [...arms.map((a) => a.straight), ...arms.map((a) => a.straight)]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const queued = arms.map((a) => traffic.addCar(a.at(50)))
  const front = arms.map((a) => traffic.addCar(a.at(40)))
  const starts = [...queued, ...front].map((c) => ({ ...c.pos }))
  const cars = [...queued, ...front]
  const through = new Set()
  for (let t = 0; t < 60 && through.size < cars.length; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    for (const [i, c] of cars.entries()) if ((c.pos.s - starts[i].s) * c.pos.dir > 60) through.add(c.id)
  }
  assert.ok(Math.max(...queued.map((c) => c.id)) < Math.min(...front.map((c) => c.id)), 'fixture: id antrean lebih kecil')
  assert.deepEqual(cars.map((c, i) => [c.pos.road, c.pos.dir]), starts.map((p) => [p.road, p.dir]), 'semua lurus')
  assert.equal(through.size, cars.length, `semua melewati simpang dalam 60 s (${[...through]})`)
})

// --- Fix round 1: belok, ruang keluar, R17, pemain diam, identitas lengan -------------

/** rng berbenih (mulberry32), untuk pilihan acak yang bisa diulang. */
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

test('a left turner with priority and a car waiting on its exit road never overlap and both clear within 10 s', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  // B sudah diam di garisnya (5,9 m) saat A (dari kanannya) mendekat dari dalam zona tanya, lalu A belok di
  // sampingnya. Fix 2: dulu B mulai 30 m dan A 39 m, dan B baru diam satu frame (0,05 s) sebelum A masuk zona;
  // R24 dan target kecepatan belok RR-M2 menggeser waktu itu, jadi B sekarang mulai diam di garis (B menunggu ±3 s
  // di BASE maupun sesudah fix 2). Kedua mobil memilih di frame pertama, A lebih dulu (urutan larik).
  const a0 = beforeNode(graph, TWO_WAY_A, ID_A, 1, 18)
  const b0 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 6.5 / 2 + CAR.length / 2 + 0.5)
  const draws = [draw(graph, a0.pos, isLeft), draw(graph, b0.pos, isStraight)]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const a = traffic.addCar(a0.pos)
  const b = traffic.addCar(b0.pos)
  const node = a0.node
  let tLine = null
  let maxX = -Infinity
  let bWaited = 0
  const done = () => a.pos.road !== a0.pos.road && Math.hypot(a.x - node.x, a.z - node.z) > 15 && (b.pos.s - b0.pos.s) > 45
  const tDone = runChecked(traffic, 40, {
    until: done,
    onFrame: (t) => {
      if (tLine === null && a.next && (node.s - a.pos.s) <= a.next.stopM) tLine = t
      maxX = Math.max(maxX, a.x - node.x)
      bWaited = Math.max(bWaited, b.waitedS)
    },
  })
  assert.ok(tDone !== null, 'keduanya melewati simpang')
  assert.ok(tDone - tLine <= 10, `selesai ${tDone - tLine} s sesudah mobil A di garisnya`)
  assert.ok(bWaited >= 1, `mobil B menunggu yang belok kiri (dari kanannya) ${bWaited} s`)
  const laneW = graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_B)).width / 4
  assert.ok(maxX <= -laneW + 0.05, `yang belok kiri tetap di lajurnya: x terjauh ${maxX} m dari pusat, lajur di ${-laneW}`)
})

// Batas tunggu: pemecah deadlock (4 s) lalu satu penyeberangan per mobil di depan. Penyeberangan dari diam
// sejauh garis masuk + keluar (2 × 5,9 m) pada 2,2 m/s² = 3,3 s. Empat mobil yang semuanya bersilangan (tiga
// belok kanan) tidak bisa di bawah 4 + 3 × 3,3 = 13,9 s; 10 s hanya mungkin dengan menaikkan percepatan atau
// menurunkan deadlockS (lihat laporan fix 1).
const CROSS_S = 3.5
test('four cars at a crossing with left, straight and right turns: no overlap, nobody waits past the deadlock timer plus one crossing per car ahead', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const kinds = new Set()
  for (let seed = 1; seed <= 8; seed++) {
    const rng = seeded(seed)
    const traffic = trafficOn(graph, { rng })
    const starts = [[ID_A, 1], [ID_A, -1], [ID_B, 1], [ID_B, -1]].map(([id, dir]) => beforeNode(graph, TWO_WAY_A, id, dir, 40))
    const cars = starts.map((s) => traffic.addCar(s.pos))
    const node = starts[0].node
    const gone = new Set()
    let maxWait = 0
    runChecked(traffic, 60, {
      until: () => gone.size === cars.length,
      onFrame: () => {
        for (const c of cars) {
          if (c.next) kinds.add(isLeft(c.next) ? 'left' : isRight(c.next) ? 'right' : 'straight')
          maxWait = Math.max(maxWait, c.waitedS)
          const left = c.pos.road !== starts[cars.indexOf(c)].pos.road || (c.pos.s - starts[cars.indexOf(c)].node.s) * c.pos.dir > 0
          if (left && Math.hypot(c.x - node.x, c.z - node.z) > 15) gone.add(c.id)
        }
      },
    })
    assert.equal(gone.size, cars.length, `benih ${seed}: semua keluar dari simpang dalam 60 s`)
    assert.ok(maxWait <= YIELD.deadlockS + 3 * CROSS_S, `benih ${seed}: tunggu terlama ${maxWait} s`)
  }
  assert.deepEqual([...kinds].sort(), ['left', 'right', 'straight'], 'ketiga arah benar-benar dicoba')
})

test('R17: a right turner and an oncoming straight car, 25 arrival timings: no overlap, nobody waits over 10 s', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  let rightTurnerWaited = 0
  for (let off = -12; off <= 12; off++) {
    const s0 = beforeNode(graph, TWO_WAY_A, ID_A, 1, 40)
    const r0 = beforeNode(graph, TWO_WAY_A, ID_A, -1, 40 + off)
    const sPick = draw(graph, s0.pos, isStraight)
    const rPick = draw(graph, r0.pos, isRight)
    const draws = off < 0 ? [rPick, sPick] : [sPick, rPick]
    const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
    const s = traffic.addCar(s0.pos)
    const r = traffic.addCar(r0.pos)
    let maxWait = 0
    let straightWaited = 0
    const through = () => (s.pos.s - s0.pos.s) > 55 && r.pos.road !== r0.pos.road && Math.hypot(r.x - r0.node.x, r.z - r0.node.z) > 15
    const t = runChecked(traffic, 30, {
      until: through,
      onFrame: () => {
        maxWait = Math.max(maxWait, s.waitedS, r.waitedS)
        straightWaited = Math.max(straightWaited, s.waitedS)
        rightTurnerWaited = Math.max(rightTurnerWaited, r.waitedS)
      },
    })
    assert.ok(t !== null, `selisih ${off} m: keduanya lewat dalam 30 s`)
    assert.ok(maxWait <= 10, `selisih ${off} m: tunggu terlama ${maxWait} s`)
    // RR-M1: waitedS direset ke 0 begitu mobil keluar zona, jadi yang diperiksa nilai terbesarnya selama jalan.
    assert.equal(straightWaited, 0, `selisih ${off} m: yang lurus tidak pernah menunggu`)
  }
  assert.ok(rightTurnerWaited > 0, 'yang belok kanan benar-benar pernah menunggu')
})

test('a still player on an arm with an AI car queued behind it does not freeze cross traffic', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const laneW = graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_A)).width / 4
  for (const fromNode of [12, 14]) {
    const r0 = beforeNode(graph, TWO_WAY_A, ID_A, 1, 30)
    const m0 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 40)
    const node = r0.node
    const draws = [draw(graph, r0.pos, isStraight), draw(graph, m0.pos, isStraight)]
    const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
    const r = traffic.addCar(r0.pos)
    const m = traffic.addCar(m0.pos)
    const player = { x: node.x - fromNode, z: node.z - laneW, h: Math.PI / 2, speed: 0 }
    const t = runChecked(traffic, 10, { player, until: () => m.pos.s > m0.node.s + 10 })
    assert.ok(t !== null, `pemain ${fromNode} m dari pusat: mobil silang lewat dalam 10 s`)
    assert.ok(r.v < 0.5, `mobil di belakang pemain tetap tertahan (merayap ${r.v} m/s, kerucut Task 3)`)
    assert.ok(Math.hypot(r.x - node.x, r.z - node.z) > fromNode, 'dan tidak masuk simpang')
  }
})

test('a car with priority does not enter while its exit lane is blocked by a still player', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const laneW = graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_A)).width / 4
  const r0 = beforeNode(graph, TWO_WAY_A, ID_A, 1, 20)
  const m0 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 40)
  const node = r0.node
  const draws = [draw(graph, r0.pos, isStraight), draw(graph, m0.pos, isStraight)]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const r = traffic.addCar(r0.pos)
  const m = traffic.addCar(m0.pos)
  // Pemain diam 12 m sesudah pusat, di lajur keluar mobil R: bukan di dalam zona (> 8 m).
  const player = { x: node.x + 12, z: node.z - laneW, h: Math.PI / 2, speed: 0 }
  let rClosest = Infinity
  const t = runChecked(traffic, 10, {
    player,
    until: () => m.pos.s > m0.node.s + 10,
    onFrame: () => { rClosest = Math.min(rClosest, (node.s - r.pos.s) * r.pos.dir) },
  })
  assert.ok(t !== null, 'mobil silang lewat dalam 10 s')
  assert.ok(rClosest >= CAR.length / 2 + graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_B)).width / 2,
    `mobil R tidak masuk badan jalan silang (pusatnya terdekat ${rClosest} m dari simpul)`)
  assert.ok(r.waitedS > 0, 'dan menunggu di garisnya')
})

test('arms are told apart by the road a car is on, not by heading: a primary_link merging at 13.5° yields to the primary', () => {
  const ID_C = 1004
  const tile = tileOf(KEY_A, [wayA({ highway: 'primary' }), way(ID_C, { highway: 'primary_link' }, [lonLatIn(KEY_A, 0.45, 0.44), CROSS])])
  const { graph } = indexedGraph(tile)
  const a0 = beforeNode(graph, tile, ID_A, 1, 40)
  const c0 = beforeNode(graph, tile, ID_C, 1, 30)
  assert.equal(a0.node.arms, 3, 'fixture: simpang 3 lengan')
  assert.ok(Math.hypot(a0.node.x - c0.node.x, a0.node.z - c0.node.z) < 0.5, 'fixture: simpul yang sama')
  const angle = Math.abs(Math.atan2(Math.sin(graph.pointAt(KEY_A, c0.pos.road, c0.node.s - 1).h - Math.PI / 2), 1))
  assert.ok(angle < Math.PI / 6, `fixture: sudut temu ${(angle * 180) / Math.PI}° < 30°`)
  let aId = -1
  let cId = -1
  const asked = []
  const rules = {
    mustYield: (me, rivals) => {
      const r = mustYield(me, rivals)
      if (me.id === cId) asked.push({ hasA: rivals.some((x) => x.id === aId && !x.inside), yields: r })
      return r
    },
  }
  const traffic = trafficOn(graph, { rng: () => 0.01, rules })
  const a = traffic.addCar(a0.pos)
  const c = traffic.addCar(c0.pos)
  aId = a.id
  cId = c.id
  run(traffic, 12)
  const whileA = asked.filter((q) => q.hasA)
  assert.ok(whileA.length > 0, 'mobil primary (di luar zona) ada di pesaing mobil link')
  assert.ok(whileA.every((q) => q.yields), 'dan selalu memberi jalan')
})

test('a player following an AI car on its own arm, or driving away on another, does not make it yield', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const laneW = graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_A)).width / 4
  const playerOnly = []
  let asked = 0
  const rules = { mustYield: (me, rivals) => { asked++; const r = mustYield(me, rivals); if (r && rivals.every((x) => x.isPlayer)) playerOnly.push(me.id); return r } }
  // Fix 2: mobil lurus 8 m/s berkomitmen (R24) ±10 m sebelum simpul, sebelum pemain 7 m di belakangnya masuk nearM,
  // jadi saringan tidak pernah diuji (mutan N7 lolos). Belok kiri (4 m/s) dengan pemain 6 m di belakang: mobil
  // masih bertanya saat pemain sudah ≤ nearM dari simpul, dan askedNear memastikannya.
  const m0 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 40)
  const draws = [draw(graph, m0.pos, isLeft)]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5, rules })
  const m = traffic.addCar(m0.pos)
  const behind = { x: 0, z: 0, h: 0, speed: 0 }
  let askedNear = 0
  for (let t = 0; t < 12; t += STEP) {
    Object.assign(behind, { x: m.x, z: m.z - 6, h: 0, speed: Math.max(1, m.v) })
    const before = asked
    traffic.update(STEP, behind, behind)
    if (asked > before && Math.hypot(behind.x - m0.node.x, behind.z - m0.node.z) <= YIELD.nearM) askedNear++
  }
  assert.ok(askedNear > 0, `mobil bertanya saat pemain ≤ nearM dari simpul (${askedNear} frame)`)
  assert.deepEqual(playerOnly, [], 'pemain di belakang pada lengan yang sama tidak ditunggu')
  const node = m0.node
  const away = { x: node.x + 10, z: node.z - laneW, h: Math.PI / 2, speed: 5 }
  const m1 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 25)
  const t2 = trafficOn(graph, { rng: () => draw(graph, m1.pos, isStraight), rules })
  const n = t2.addCar(m1.pos)
  run(t2, 10, { player: away })
  assert.deepEqual(playerOnly, [], 'pemain yang menjauh di lengan lain tidak ditunggu')
  assert.ok(n.pos.s > m1.node.s, 'mobil lewat')
})

test('a player inside the junction holds the car even while driving away from the node', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const laneW = graph.road(KEY_A, roadIndex(TWO_WAY_A, ID_A)).width / 4
  const m0 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 25)
  const node = m0.node
  const draws = [draw(graph, m0.pos, isStraight)]
  const traffic = trafficOn(graph, { rng: () => draws.shift() ?? 0.5 })
  const m = traffic.addCar(m0.pos)
  const leaving = { x: node.x + 5, z: node.z - laneW, h: Math.PI / 2, speed: 5 }
  const t = runChecked(traffic, 10, { player: leaving, until: () => m.pos.s > node.s })
  assert.equal(t, null, 'pemain 5 m dari pusat (di dalam zona) tetap didahulukan')
  const outside = { ...leaving, x: node.x + 10 }
  const n0 = beforeNode(graph, TWO_WAY_A, ID_B, 1, 25)
  const t2 = trafficOn(graph, { rng: () => draw(graph, n0.pos, isStraight) })
  const n = t2.addCar(n0.pos)
  assert.ok(runChecked(t2, 10, { player: outside, until: () => n.pos.s > node.s }) !== null, 'kontrol: 10 m, menjauh, tidak ditunggu')
})

// Mobil yang sudah lewat pusat simpang tetapi masih di lintasan keluarnya tetap "di dalam" bagi mobil lain yang
// bertanya di simpang itu. Uji perilaku memberi jalan saja tidak menangkapnya di sini: mobil B memberi jalan pada
// A juga karena A datang dari kanannya. Jadi yang diperiksa langsung isi pesaing yang diterima mustYield.
test('a car still on its exit path through the junction is passed to mustYield as inside', () => {
  const { graph } = indexedGraph(TWO_WAY_A)
  const roadA = roadIndex(TWO_WAY_A, ID_A)
  const seen = []
  let east = null
  const rules = {
    mustYield: (me, rivals) => {
      const a = rivals.find((r) => r.id === east?.id)
      if (me.id !== east?.id && a) seen.push({ past: east.pos.road !== roadA, inside: a.inside })
      return mustYield(me, rivals)
    },
  }
  const traffic = trafficOn(graph, { rules, rng: () => 0.5 })
  east = traffic.addCar(beforeNode(graph, TWO_WAY_A, ID_A, 1, 8).pos)
  east.v = 8
  traffic.addCar(beforeNode(graph, TWO_WAY_A, ID_B, 1, 14).pos)
  for (let t = 0; t < 4; t += STEP) traffic.update(STEP, FAR, FAR)
  const past = seen.filter((s) => s.past)
  assert.ok(past.length > 0, 'B bertanya selagi A di lintasan keluarnya')
  assert.deepEqual(past.filter((s) => !s.inside), [], 'A di dalam simpang sampai lintasan keluarnya selesai')
})
