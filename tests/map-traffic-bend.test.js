// MapTraffic fix round 3 (peta nyata 3, Task 4): mobil AI di tikungan jalan, bukan di simpang.
// R27: pose lajur tanpa lompatan arah di titik patah polyline (kelas b, task-4-overlap-classes.md).
// R28: jaga jarak ke mobil AI di jalan yang sama diukur sepanjang jalan (kelas c).
// Fixture: satu way K yang patah `deg` derajat di titik V, ujung-ujungnya buntu jauh dari V.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAR } from '../src/car.js'
import { lanePoint, laneOffset, pointOn } from '../src/lane-geometry.js'
import { FAR, KEY_A, STEP, boxesOverlap, indexedGraph, lonLatIn, tileOf, trafficOn, way, wrap } from './map-traffic-fixture.js'

const ID_K = 1006
const V = [0.4, 0.4]
/** Way K: 0,2 petak ke timur sampai V, lalu 0,2 petak ke arah yang berbelok `deg` derajat (sign ±1 = kiri/kanan). */
const kinkTile = (deg, kind, sign) => {
  const th = (deg * Math.PI) / 180
  const end = lonLatIn(KEY_A, V[0] + 0.2 * Math.cos(th), V[1] + sign * 0.2 * Math.sin(th))
  return tileOf(KEY_A, [way(ID_K, { highway: kind }, [lonLatIn(KEY_A, 0.2, V[1]), lonLatIn(KEY_A, ...V), end])])
}
const segH = (rec, k) => Math.atan2(rec.xz[2 * k + 2] - rec.xz[2 * k], rec.xz[2 * k + 3] - rec.xz[2 * k + 1])
/** s titik patah V: titik polyline (sesudah dipecah per ROAD_STEP_M) tempat arah segmen berubah lebih dari 5°. */
const vertexS = (rec) => {
  for (let k = 1; k < rec.cum.length - 1; k++) if (Math.abs(wrap(segH(rec, k) - segH(rec, k - 1))) > Math.PI / 36) return rec.cum[k]
  throw new Error('fixture tanpa titik patah')
}
const kinkRoad = (deg, kind, sign) => {
  const { graph } = indexedGraph(kinkTile(deg, kind, sign))
  const rec = graph.road(KEY_A, 0)
  return { graph, rec, sV: vertexS(rec) }
}

// --- R27: pose lajur kontinu ---------------------------------------------------------

test('R27: across a 30° kink the lane pose turns smoothly, without a heading or position jump', () => {
  for (const sign of [1, -1]) {
    const { rec, sV } = kinkRoad(30, 'service', sign)
    for (const dir of [1, -1]) {
      let prev = lanePoint(rec, sV - 6, dir)
      let worst = { dh: 0, step: 0 }
      for (let s = sV - 6 + 0.05; s <= sV + 6; s += 0.05) {
        const p = lanePoint(rec, s, dir)
        worst = { dh: Math.max(worst.dh, Math.abs(wrap(p.h - prev.h))), step: Math.max(worst.step, Math.hypot(p.x - prev.x, p.z - prev.z)) }
        prev = p
      }
      assert.ok(worst.dh <= Math.PI / 180, `sign ${sign} dir ${dir}: beda arah ${(worst.dh * 180) / Math.PI}° per 0,05 m`)
      assert.ok(worst.step <= 0.06, `sign ${sign} dir ${dir}: langkah posisi ${worst.step} m per 0,05 m`)
    }
  }
})

// Hanya kaki pertama (searah sumbu, titiknya segaris persis). Kaki diagonal sesudah V tidak dipakai: titik hasil
// pecah per ROAD_STEP_M di sana membawa pembulatan, arah segmennya 1,035–1,071 rad (terukur), jadi tali busur
// sengaja merata-ratakannya dan tidak sama persis dengan arah satu segmen.
test('R27: on a straight stretch the lane pose is the old one: segment heading, laneOffset to the left', () => {
  const { rec, sV } = kinkRoad(30, 'service', 1)
  for (const [s, dir] of [[sV - 20, 1], [sV - 20, -1], [sV - 31.3, 1], [sV - 31.3, -1]]) {
    const c = pointOn(rec, s)
    const h = wrap(c.h + (dir === -1 ? Math.PI : 0))
    const p = lanePoint(rec, s, dir)
    assert.ok(Math.abs(wrap(p.h - h)) < 1e-9, `s ${s} dir ${dir}: arah ${p.h} vs ${h}`)
    assert.ok(Math.hypot(p.x - (c.x + Math.cos(h) * laneOffset(rec)), p.z - (c.z - Math.sin(h) * laneOffset(rec))) < 1e-9, `s ${s} dir ${dir}: posisi`)
  }
  // Ujung jalan: tali busur menyempit ke nol, jadi mobil tidak tergeser maju dari titik s-nya.
  for (const [s, dir] of [[0, 1], [0, -1], [rec.length, 1], [rec.length, -1]]) {
    const c = pointOn(rec, s)
    const h = wrap(c.h + (dir === -1 ? Math.PI : 0))
    const p = lanePoint(rec, s, dir)
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.h), `ujung s ${s}: pose terhingga`)
    assert.ok(Math.hypot(p.x - (c.x + Math.cos(h) * laneOffset(rec)), p.z - (c.z - Math.sin(h) * laneOffset(rec))) < 1e-9, `ujung s ${s} dir ${dir}: posisi`)
  }
})

/** Dua mobil berpapasan di titik patah: X dari 40 m sebelum V, Y dari 40 + delta m sesudahnya. */
const oncomingAtKink = (deg, sign, delta, kind = 'service') => {
  const { graph, sV } = kinkRoad(deg, kind, sign)
  const traffic = trafficOn(graph)
  const x = traffic.addCar({ tileKey: KEY_A, road: 0, dir: 1, s: sV - 40 })
  const y = traffic.addCar({ tileKey: KEY_A, road: 0, dir: -1, s: sV + 40 + delta })
  let overlapAt = null
  for (let t = 0; t < 30 && overlapAt === null; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    if (boxesOverlap(x, y)) overlapAt = +t.toFixed(2)
    if (x.pos.s > sV + 12 && y.pos.s < sV - 12) break
  }
  return { overlapAt, passed: x.pos.s > sV + 12 && y.pos.s < sV - 12 }
}

test('R27: oncoming cars on a 4.5 m service road meet at a 20° or 30° kink without overlap and both pass', () => {
  const bad = []
  for (const deg of [20, 30]) {
    for (const sign of [1, -1]) {
      for (let delta = -6; delta <= 6; delta += 1) {
        const r = oncomingAtKink(deg, sign, delta)
        if (r.overlapAt !== null || !r.passed) bad.push({ deg, sign, delta, ...r })
      }
    }
  }
  assert.deepEqual(bad, [], 'tidak ada tumpang tindih, keduanya lewat')
})

// --- R28: jaga jarak sepanjang jalan di tikungan ---------------------------------------

/**
 * Mobil Y diam (cruise 0) e m sesudah V; mobil X datang dari 40 m sebelum V dengan arah yang sama.
 * @returns {{overlapAt: number|null, gap: number}} gap = jarak sepanjang jalan X ke Y di akhir
 */
const rearAtBend = (deg, sign, dir, e) => {
  const { graph, sV } = kinkRoad(deg, 'residential', sign)
  const traffic = trafficOn(graph)
  const x = traffic.addCar({ tileKey: KEY_A, road: 0, dir, s: sV - dir * 40 })
  const y = traffic.addCar({ tileKey: KEY_A, road: 0, dir, s: sV + dir * e })
  y.cruise = 0
  let overlapAt = null
  for (let t = 0; t < 20 && overlapAt === null; t += STEP) {
    traffic.update(STEP, FAR, FAR)
    if (boxesOverlap(x, y)) overlapAt = +t.toFixed(2)
  }
  return { overlapAt, gap: +((y.pos.s - x.pos.s) * dir).toFixed(2), xv: x.v }
}

test('R28: a car coming round a 78° bend stops behind a still car just past the bend', () => {
  const bad = []
  for (const sign of [1, -1]) {
    for (const dir of [1, -1]) {
      for (const e of [2, 3, 4, 5, 6, 8]) {
        const r = rearAtBend(78, sign, dir, e)
        if (r.overlapAt !== null || r.gap < CAR.length + 1 || r.xv !== 0) bad.push({ sign, dir, e, ...r })
      }
    }
  }
  assert.deepEqual(bad, [], 'X berhenti di belakang Y, lebih dari satu panjang mobil + 1 m sepanjang jalan')
})

// Jalan residential 6,5 m, bukan service 4,5 m: di 4,5 m celah lajurnya 0,225 m per sisi, dan dua kotak mobil di
// pose lajur pasti bersentuhan di patahan di atas ±45° (terukur: 0/26 tumpang tindih di 40°, 5/26 di 45°,
// 12/26 di 60°), apa pun aturan jaga jaraknya. Yang diuji di sini aturan jaga jarak: mobil lawan arah di lajur
// seberang tidak menghentikan mobil.
test('R28: on the same road an oncoming car in the other lane does not stop a car at a 60° kink', () => {
  const bad = []
  for (const sign of [1, -1]) {
    for (const delta of [-4, 0, 4]) {
      const r = oncomingAtKink(60, sign, delta, 'residential')
      if (r.overlapAt !== null || !r.passed) bad.push({ sign, delta, ...r })
    }
  }
  assert.deepEqual(bad, [], 'keduanya lewat tanpa tumpang tindih')
})

// R28 untuk potongan berikutnya: tikungan yang sama, tetapi way K berakhir di V dan way L melanjutkannya, jadi V
// simpul 2 lengan dan mobil Y yang diam ada di potongan sesudah simpul. Kerucut lurus X tidak melihat Y di
// balik tikungan 78°; jarak sepanjang jalan melihatnya.
const ID_L = 1007
const joinTile = (deg, sign) => {
  const th = (deg * Math.PI) / 180
  const end = lonLatIn(KEY_A, V[0] + 0.2 * Math.cos(th), V[1] + sign * 0.2 * Math.sin(th))
  const k = way(ID_K, { highway: 'residential' }, [lonLatIn(KEY_A, 0.2, V[1]), lonLatIn(KEY_A, ...V)])
  return tileOf(KEY_A, [k, way(ID_L, { highway: 'residential' }, [lonLatIn(KEY_A, ...V), end])])
}

test('R28: before a 78° bend at a 2-arm join a car already slows by road distance for a still car on the next piece', () => {
  const bad = []
  for (const sign of [1, -1]) {
    for (const e of [3, 5]) {
      const { graph } = indexedGraph(joinTile(78, sign))
      const recK = graph.road(KEY_A, 0)
      const traffic = trafficOn(graph)
      const x = traffic.addCar({ tileKey: KEY_A, road: 0, dir: 1, s: recK.length - 40 })
      const y = traffic.addCar({ tileKey: KEY_A, road: 1, dir: 1, s: e })
      y.cruise = 0
      let v9 = null
      let overlapAt = null
      for (let t = 0; t < 20; t += STEP) {
        traffic.update(STEP, FAR, FAR)
        if (v9 === null && x.pos.road === 0 && recK.length - x.pos.s <= 9) v9 = x.v
        if (overlapAt === null && boxesOverlap(x, y)) overlapAt = +t.toFixed(2)
      }
      // batas jaga jarak dengan jarak sepanjang jalan 9 + e m, ditambah satu langkah rem penuh (6,5 m/s² × STEP)
      const limit = (9 + e - 6.5) * 0.7 + 6.5 * STEP
      if (x.next?.arms !== 2 && x.pos.road === 0) bad.push({ sign, e, fixture: 'V bukan simpul 2 lengan' })
      if (v9 === null || v9 > limit || overlapAt !== null || x.v !== 0) bad.push({ sign, e, v9, limit, overlapAt, xv: x.v })
    }
  }
  assert.deepEqual(bad, [], 'X melambat menurut jarak jalan sebelum lintasan beloknya, lalu berhenti tanpa tumpang tindih')
})
