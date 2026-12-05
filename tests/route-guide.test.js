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

// Rute melingkar (review M3): A = B di (0, 0), persegi 100 m, panjang 400 m. Jalur pertama turun di
// x = 0, jalur terakhir datang dari timur di z = 0.
const LOOP = Float64Array.of(0, 0, 0, 100, 100, 100, 100, 0, 0, 0)

test('a loop route (A = B) does not finish at the start, only after driving round to the end', () => {
  const guide = createRouteGuide(LOOP)
  const start = guide.update(0, 0)
  assert.equal(start.finished, false, 'di A tidak langsung sampai')
  near(start.remainingM, 400, 1e-9, 'sisa satu putaran penuh')
  const rolled = guide.update(0.5, 0)   // bergeser 0,5 m ke arah jalur terakhir
  assert.equal(rolled.finished, false, 'bergeser sedikit di A pun belum sampai')
  near(rolled.remainingM, 400, 1, 'progres tidak melompat ke ujung putaran')
  // Tiap 25 m sepanjang putaran (di rute putaran progres maju paling banyak 50 m per update).
  for (const [x, z] of [[0, 25], [0, 50], [0, 75], [0, 100], [25, 100], [50, 100], [75, 100], [100, 100],
    [100, 75], [100, 50], [100, 25], [100, 0], [75, 0], [50, 0], [25, 0], [20, 0]]) {
    assert.equal(guide.update(x, z).finished, false, `${x}, ${z} belum sampai`)
  }
  const end = guide.update(5, 0)
  assert.equal(end.finished, true, 'sampai sesudah satu putaran')
  assert.equal(end.arrived, true)
})

test('driving round a loop in 1 m steps: remaining counts down without jumps, finish only near the end', () => {
  const guide = createRouteGuide(LOOP)
  const at = (s) => {   // titik di jarak s sepanjang LOOP
    const legs = [[0, 0, 0, 1], [0, 100, 1, 0], [100, 100, 0, -1], [100, 0, -1, 0]]
    const [x0, z0, dx, dz] = legs[Math.min(3, Math.floor(s / 100))]
    const t = s - 100 * Math.min(3, Math.floor(s / 100))
    return [x0 + dx * t, z0 + dz * t]
  }
  for (let s = 0; s <= 399; s++) {
    const r = guide.update(...at(s))
    near(r.remainingM, 400 - s, 1e-9, `sisa di s = ${s}`)
    assert.equal(r.finished, s >= 400 - FINISH_M, `finis di s = ${s}`)
  }
})

// Review ulang fix round 1: mundur dari A sepanjang jalur terakhir membuat progres melompat dari 0 ke
// ~384 m dalam satu update; di rute putaran lompatan itu tidak boleh dihitung sebagai progres.
test('a loop route does not finish by reversing 16 m past its start and driving back 20 m', () => {
  const guide = createRouteGuide(LOOP)
  guide.update(0, 0)
  for (let x = 1; x <= 16; x++) assert.equal(guide.update(x, 0).finished, false, `mundur ke x = ${x}`)
  for (let x = 15; x >= -4; x--) assert.equal(guide.update(x, 0).finished, false, `maju lagi ke x = ${x}`)
  // Sesudah itu putaran penuh tetap selesai di ujungnya.
  for (const [x, z] of [[0, 1], [0, 30], [0, 60], [0, 90], [30, 100], [60, 100], [90, 100], [100, 70], [100, 40], [100, 10], [70, 0], [40, 0]]) {
    assert.equal(guide.update(x, z).finished, false, `${x}, ${z} belum sampai`)
  }
  assert.equal(guide.update(10, 0).arrived, true, 'sampai sesudah satu putaran')
})

// Review ulang 2: jalan memotong di rute putaran (lebih dari 50 m rute dilewati) tetap bisa sampai.
/** Jalankan mobil tiap 1 m sepanjang polyline [[x, z], …]; kembalikan jumlah arrived dan finished akhir. */
function driveAlong(guide, path) {
  let arrivals = 0
  let last = null
  for (let k = 0; k + 1 < path.length; k++) {
    const [[ax, az], [bx, bz]] = [path[k], path[k + 1]]
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)))
    for (let i = 0; i < n; i++) {
      last = guide.update(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)
      if (last.arrived) arrivals++
    }
  }
  last = guide.update(...path.at(-1))
  if (last.arrived) arrivals++
  return { arrivals, finished: last.finished }
}

test('a loop lap that cuts the first corner, (0, 60) → (40, 100), finishes once', () => {
  const lap = [[0, 0], [0, 60], [40, 100], [100, 100], [100, 0], [5, 0]]
  assert.deepEqual(driveAlong(createRouteGuide(LOOP), lap), { arrivals: 1, finished: true })
})

test('a loop lap with the second leg on a parallel street 20 m away finishes once', () => {
  const lap = [[0, 0], [0, 100], [0, 120], [100, 120], [100, 100], [100, 0], [5, 0]]
  assert.deepEqual(driveAlong(createRouteGuide(LOOP), lap), { arrivals: 1, finished: true })
})

test('a normal route still finishes once within 12 m of B, even straight after A', () => {
  const guide = createRouteGuide(L_ROUTE)
  assert.equal(guide.update(0, 0).finished, false)
  const shortcut = guide.update(1000 - 11, 1000)   // melompat langsung ke dekat B
  assert.equal(shortcut.finished, true, 'rute biasa: dekat B berarti sampai')
  assert.equal(shortcut.arrived, true)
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
