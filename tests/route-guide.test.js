// Panduan rute (Task 10): titik rute terdekat, sisa jarak sepanjang rute ke B, arah panah ke rute
// saat di luar rute, dan finis di B. Juga teks HUD-nya (bahasa Indonesia) dan sudut panah di layar.
// Murni: tanpa DOM dan three.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRouteGuide, distanceText, routeStatusText, roadLabel, arrowScreenDeg, OFF_ROUTE_M, FINISH_M,
} from '../src/route-guide.js'
import { ROAD_KINDS } from '../vendor/peta-inti/index.js'

// Rute L dalam meter sesi (x = timur, z = selatan): 1000 m ke selatan, lalu 1000 m ke timur. B = (1000, 1000).
const L_ROUTE = Float64Array.of(0, 0, 0, 1000, 1000, 1000)

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)

test('on route: remaining distance measured along the route', () => {
  const guide = createRouteGuide(L_ROUTE)
  const onLine = guide.update(0, 400)
  assert.equal(onLine.onRoute, true)
  near(onLine.remainingM, 600 + 1000, 1e-9, 'sisa = sisa kaki pertama + kaki kedua')
  assert.deepEqual(onLine.nearest, { x: 0, z: 400, dist: 0 })
  assert.equal(onLine.finished, false)

  const beside = guide.update(3, 1000 - 250)   // 3 m di samping kaki pertama
  assert.equal(beside.onRoute, true)
  near(beside.remainingM, 250 + 1000, 1e-9, 'sisa diukur dari titik terdekat di rute')
  near(beside.nearest.dist, 3, 1e-9, 'jarak ke rute')

  const secondLeg = guide.update(400, 1000)
  near(secondLeg.remainingM, 600, 1e-9, 'kaki kedua')
})

test('20 m beside the route → onRoute false, nearest point and arrow heading toward it', () => {
  const guide = createRouteGuide(L_ROUTE)
  const east = guide.update(20, 400)   // 20 m di timur kaki pertama: rute di barat
  assert.equal(east.onRoute, false)
  assert.deepEqual(east.nearest, { x: 0, z: 400, dist: 20 })
  near(east.arrowH, -Math.PI / 2, 1e-12, 'panah ke barat (maju = (sin h, cos h))')
  near(east.remainingM, 1600, 1e-9, 'sisa tetap dihitung dari titik terdekat')

  const west = guide.update(-20, 400)   // titik rute di timur mobil → π/2 (verdict KLAIM 9)
  near(west.arrowH, Math.PI / 2, 1e-12, 'panah ke timur')

  assert.equal(guide.update(14.9, 400).onRoute, true, 'di bawah 15 m masih di rute')
  assert.equal(guide.update(15.1, 400).onRoute, false, 'lewat 15 m di luar rute')
})

test('within 12 m of B → finished true, once', () => {
  const guide = createRouteGuide(L_ROUTE)
  const before = guide.update(1000 - 15, 1000)
  assert.equal(before.finished, false, '15 m dari B belum finis')
  assert.equal(before.arrived, false)

  const at = guide.update(1000 - 10, 1000)
  assert.equal(at.finished, true, '10 m dari B finis')
  assert.equal(at.arrived, true, 'arrived hanya di update yang mencapai B')

  const after = guide.update(500, 1000)   // menjauh lagi dari B
  assert.equal(after.finished, true, 'finis tetap')
  assert.equal(after.arrived, false, 'arrived sekali saja, jadi toast tidak muncul dua kali')
})

test('finish counts from B only, at exactly 12 m', () => {
  const guide = createRouteGuide(L_ROUTE)
  assert.equal(guide.update(0, 0).finished, false, 'di A tidak finis')
  assert.equal(guide.update(1000, 1000 + FINISH_M).finished, true, 'tepat 12 m dari B')
  assert.equal(FINISH_M, 12)
  assert.equal(OFF_ROUTE_M, 15)
})

test('custom thresholds and a [x, z][] route give the same answers', () => {
  const guide = createRouteGuide([[0, 0], [0, 1000], [1000, 1000]], { offRouteM: 5, finishM: 30 })
  assert.equal(guide.update(6, 400).onRoute, false)
  near(guide.update(6, 400).remainingM, 1600, 1e-9, 'larik pasangan')
  assert.equal(guide.update(1000 - 25, 1000).finished, true)
})

test('repeated points and a zero-length segment do not break the guide', () => {
  const guide = createRouteGuide(Float64Array.of(0, 0, 0, 0, 0, 100, 0, 100, 50, 100))
  const r = guide.update(10, 50)
  near(r.remainingM, 50 + 50, 1e-9, 'sisa')
  near(r.arrowH, -Math.PI / 2, 1e-12, 'panah')
  assert.ok(Number.isFinite(guide.update(0, 0).arrowH), 'di titik rute pun arahnya angka')
})

test('createRouteGuide refuses a route it cannot use', () => {
  assert.throws(() => createRouteGuide(Float64Array.of(0, 0)), /rute/)
  assert.throws(() => createRouteGuide(Float64Array.of(0, 0, 1)), /rute/)
  assert.throws(() => createRouteGuide(Float64Array.of(0, 0, NaN, 5)), /rute/)
  assert.throws(() => createRouteGuide(null), /rute/)
  assert.throws(() => createRouteGuide(L_ROUTE, { offRouteM: -1 }), /offRouteM/)
  assert.throws(() => createRouteGuide(L_ROUTE, { finishM: Infinity }), /finishM/)
  assert.throws(() => createRouteGuide(L_ROUTE).update(NaN, 0), /angka/)
})

// --- Teks HUD -------------------------------------------------------------------------------

test('distanceText: whole metres below 1 km, km with one decimal and a decimal comma above', () => {
  assert.equal(distanceText(0), '0 m')
  assert.equal(distanceText(140.4), '140 m')
  assert.equal(distanceText(850), '850 m')
  assert.equal(distanceText(999.4), '999 m')
  assert.equal(distanceText(999.6), '1,0 km', '1000 m dibulatkan tampil sebagai km')
  assert.equal(distanceText(3200), '3,2 km')
  assert.equal(distanceText(3249), '3,2 km')
  assert.equal(distanceText(12345), '12,3 km')
})

test('routeStatusText: remaining to B on route, distance to the route off it, arrival at B', () => {
  assert.equal(routeStatusText({ onRoute: true, remainingM: 3210, nearest: { dist: 2 }, finished: false }), 'Sisa 3,2 km ke B')
  assert.equal(routeStatusText({ onRoute: true, remainingM: 850, nearest: { dist: 2 }, finished: false }), 'Sisa 850 m ke B')
  assert.equal(routeStatusText({ onRoute: false, remainingM: 3210, nearest: { dist: 140 }, finished: false }), 'Di luar rute · 140 m')
  assert.equal(routeStatusText({ onRoute: false, remainingM: 3, nearest: { dist: 20 }, finished: true }), 'Sampai di B')
})

test('roadLabel: the OSM name, else the road class in Indonesian', () => {
  assert.equal(roadLabel({ name: 'Jalan Ir. H. Djuanda', kind: 'primary' }), 'Jalan Ir. H. Djuanda')
  assert.equal(roadLabel({ name: null, kind: 'residential' }), 'Jalan permukiman', 'paket menyimpan null')
  assert.equal(roadLabel({ name: '', kind: 'primary' }), 'Jalan utama', 'string kosong juga kosong')
  assert.equal(roadLabel({ name: '   ', kind: 'unclassified' }), 'Jalan lokal')
  assert.equal(roadLabel({ name: null, kind: 'primary_link' }), 'Jalan utama', 'link ikut kelas induknya')
  assert.equal(roadLabel({ name: null, kind: 'bridleway' }), 'Jalan', 'kelas tak dikenal')
  assert.equal(roadLabel(null), '')
})

test('roadLabel has an Indonesian name for every road class in ROAD_KINDS', () => {
  assert.equal(ROAD_KINDS.size, 15)
  for (const kind of ROAD_KINDS) {
    const label = roadLabel({ name: null, kind })
    assert.match(label, /^Jalan \S/, `${kind} → ${label}`)
  }
})

test('arrowScreenDeg: clockwise screen degrees of the arrow, heading-up', () => {
  // Mobil menghadap selatan (h = 0) 20 m di kiri rute (timur); rute di barat = kanan mobil → +90°.
  near(arrowScreenDeg(-Math.PI / 2, 0), 90, 1e-9, 'kanan')
  near(arrowScreenDeg(Math.PI / 2, 0), -90, 1e-9, 'kiri')
  near(arrowScreenDeg(0.3, 0.3), 0, 1e-9, 'lurus ke depan')
  near(Math.abs(arrowScreenDeg(Math.PI, 0)), 180, 1e-9, 'belakang')
  // arrowH − h = 2π − 0.2, dibungkus ke −0.2 rad (sedikit ke kanan), bukan putaran hampir penuh
  near(arrowScreenDeg(Math.PI - 0.1, -Math.PI + 0.1), 0.2 * 180 / Math.PI, 1e-9, 'dibungkus')
  for (const [a, h] of [[3, -3], [-3, 3], [10, 0], [0, 10]]) {
    const deg = arrowScreenDeg(a, h)
    assert.ok(deg > -180 && deg <= 180, `${a}, ${h} → ${deg}`)
  }
})
