// Lintasan belok di simpang (peta nyata 3, Task 4 fix 1, C1): kurva Bézier kubik dari pose lajur masuk ke pose
// lajur keluar. Konvensi repo: maju = (sin h, cos h), kiri = (cos h, −sin h).
import test from 'node:test'
import assert from 'node:assert/strict'
import { turnPath, poseAlong, pathsTouch, poseTouchesPath, sampleIndex, SEGMENTS } from '../src/turn-path.js'

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const samples = (path, n = 50) => Array.from({ length: n + 1 }, (_, i) => poseAlong(path, i / n))

test('a straight path is the straight segment, walked at even speed', () => {
  const path = turnPath({ x: 0, z: 0, h: 0 }, { x: 0, z: 10, h: 0 })
  near(path.length, 10, 1e-9, 'panjang')
  const mid = poseAlong(path, 0.5)
  near(mid.x, 0, 1e-9, 'x tengah')
  near(mid.z, 5, 1e-6, 'z tengah')
  near(mid.h, 0, 1e-9, 'arah')
  near(poseAlong(path, 0.25).z, 2.5, 1e-6, 'seperempat')
})

test('the ends of a path are the two lane poses', () => {
  const from = { x: -5.9, z: -1.6, h: Math.PI / 2 }
  const to = { x: 1.6, z: 5.9, h: 0 }
  const path = turnPath(from, to)
  for (const [f, p] of [[0, from], [1, to]]) {
    const q = poseAlong(path, f)
    near(q.x, p.x, 1e-9, `x di f ${f}`)
    near(q.z, p.z, 1e-9, `z di f ${f}`)
    near(wrap(q.h - p.h), 0, 0.05, `arah di f ${f}`)
  }
  near(poseAlong(path, -1).x, from.x, 1e-9, 'f dijepit ke 0')
  near(poseAlong(path, 2).z, to.z, 1e-9, 'f dijepit ke 1')
})

test('a short (left) turn stays in its own lanes and never crosses the exit road centre line', () => {
  // Masuk menuju +x di lajur z = −1.6, keluar menuju −z di lajur x = −1.6; pusat simpang (0, 0).
  const path = turnPath({ x: -5.9, z: -1.6, h: Math.PI / 2 }, { x: -1.6, z: -5.9, h: Math.PI })
  for (const p of samples(path)) {
    assert.ok(p.x <= -1.6 + 1e-6, `x ${p.x} melewati lajur keluar`)
    assert.ok(p.z <= -1.6 + 1e-6, `z ${p.z} melewati lajur masuk`)
  }
  // Seperempat lingkaran berpusat (−5.9, −5.9) dengan jari-jari 4.3, dalam beberapa cm.
  for (const p of samples(path, 10)) near(Math.hypot(p.x + 5.9, p.z + 5.9), 4.3, 0.06, 'jari-jari')
  near(path.length, (Math.PI / 2) * 4.3, 0.05, 'panjang busur')
})

test('heading turns steadily from the entry heading to the exit heading', () => {
  const path = turnPath({ x: -5.9, z: -1.6, h: Math.PI / 2 }, { x: 1.6, z: 5.9, h: 0 })
  const hs = samples(path).map((p) => p.h)
  for (let i = 1; i < hs.length; i++) assert.ok(wrap(hs[i] - hs[i - 1]) <= 1e-9, `arah berbalik di sampel ${i}`)
  near(wrap(hs.at(-1) - hs[0]), -Math.PI / 2, 0.05, 'belok kanan 90°')
})

// R25: garis masuk dan keluar yang tidak sama panjang (simpul berikutnya dekat) tidak boleh menumpuk seluruh
// beloknya di ujung yang pendek. Lintasannya lurus di sisi yang panjang, lalu busur dengan jarak singgung sama.
const maxCurvature = (path, n = 400) => {
  const ps = samples(path, n)
  let worst = 0
  for (let i = 1; i <= n; i++) worst = Math.max(worst, Math.abs(wrap(ps[i].h - ps[i - 1].h)) / (path.length / n))
  return worst
}

test('an uneven turn (long entry, short exit) runs straight first, then turns no tighter than the short side allows', () => {
  // Masuk menuju +x di lajur z = −1,6; keluar menuju −z di lajur x = −1,6. Jarak singgung 4,3 m masuk, 1,4 m keluar.
  const path = turnPath({ x: -5.9, z: -1.6, h: Math.PI / 2 }, { x: -1.6, z: -3.0, h: Math.PI })
  const k = maxCurvature(path)
  assert.ok(k <= (1 / 1.4) * 1.05, `kelengkungan terbesar ${k} 1/m (busur jari-jari 1,4 m: ${1 / 1.4})`)
  for (const p of samples(path, 100)) {
    if (p.x <= -3.0 - 1e-6) near(p.z, -1.6, 1e-6, `lurus dulu di x ${p.x}`)
    assert.ok(p.x <= -1.6 + 1e-6 && p.z <= -1.6 + 1e-6, `tetap di lajurnya (${p.x}, ${p.z})`)
  }
  near(poseAlong(path, 1).z, -3.0, 1e-9, 'ujung keluar')
  near(path.length, 2.9 + (Math.PI / 2) * 1.4, 0.05, 'panjang = lurus 2,9 m + seperempat busur 1,4 m')
})

test('an uneven turn (short entry, long exit) turns first, then runs straight to the exit pose', () => {
  const path = turnPath({ x: -3.0, z: -1.6, h: Math.PI / 2 }, { x: -1.6, z: -5.9, h: Math.PI })
  assert.ok(maxCurvature(path) <= (1 / 1.4) * 1.05, 'kelengkungan terbesar')
  for (const p of samples(path, 100)) if (p.z <= -3.0 - 1e-6) near(p.x, -1.6, 1e-6, `lurus di akhir pada z ${p.z}`)
  near(poseAlong(path, 0).x, -3.0, 1e-9, 'ujung masuk')
  near(path.length, 2.9 + (Math.PI / 2) * 1.4, 0.05, 'panjang')
})

// Dua lintasan saling menyentuh kalau kotak mobil (setengah panjang hl, setengah lebar hw) di salah satu sampel
// keduanya bertumpuk.
test('pathsTouch: paths in two lanes 3.25 m apart never touch', () => {
  const a = turnPath({ x: -6, z: -1.625, h: Math.PI / 2 }, { x: 6, z: -1.625, h: Math.PI / 2 })
  const b = turnPath({ x: 6, z: 1.625, h: -Math.PI / 2 }, { x: -6, z: 1.625, h: -Math.PI / 2 })
  assert.equal(pathsTouch(a, b, 2.45, 1.2), false)
  assert.equal(pathsTouch(a, b, 2.45, 1.7), true, 'kontrol: kotak 3,4 m lebar menyentuh lajur seberang')
})

test('pathsTouch: a crossing path touches, one that stops short of the other lane does not', () => {
  const a = turnPath({ x: 0, z: -6, h: 0 }, { x: 0, z: 6, h: 0 })
  const b = turnPath({ x: -6, z: 0, h: Math.PI / 2 }, { x: 6, z: 0, h: Math.PI / 2 })
  assert.equal(pathsTouch(a, b, 2.15, 0.9), true)
  assert.equal(pathsTouch(b, a, 2.15, 0.9), true, 'urutan tidak berpengaruh')
  // Berhenti 3,1 m sebelum garis a: lebih dari 2,15 + 0,9 (moncong b ke sisi a).
  const short = turnPath({ x: -9, z: 0, h: Math.PI / 2 }, { x: -3.1, z: 0, h: Math.PI / 2 })
  assert.equal(pathsTouch(a, short, 2.15, 0.9), false)
  assert.equal(pathsTouch(a, turnPath({ x: -9, z: 0, h: Math.PI / 2 }, { x: -3, z: 0, h: Math.PI / 2 }), 2.15, 0.9), true, 'kontrol: 3,0 m menyentuh')
})

test('poseTouchesPath: one still box against every sample of a path (R23 stop line)', () => {
  const crossing = turnPath({ x: -6, z: 0, h: Math.PI / 2 }, { x: 6, z: 0, h: Math.PI / 2 })
  // Kotak diam menghadap +z di x = 0: moncongnya 2,15 m di depan pusat. Lintasan lebar 0,9 m: jarak bebas 3,05 m.
  assert.equal(poseTouchesPath({ x: 0, z: -3.1, h: 0 }, crossing, 2.15, 0.9), false, '3,1 m sebelum lintasan')
  assert.equal(poseTouchesPath({ x: 0, z: -3, h: 0 }, crossing, 2.15, 0.9), true, '3,0 m menyentuh')
  // Diagonal: hanya sumbu kotak lintasan yang memisahkan (pola uji pathsTouch).
  const h = -Math.PI / 4
  const diagonal = turnPath({ x: 1.7, z: 2.9, h }, { x: 1.7 + 0.01 * Math.sin(h), z: 2.9 + 0.01 * Math.cos(h), h })
  assert.equal(poseTouchesPath({ x: 0, z: 0, h: 0 }, diagonal, 2.15, 0.9), false, 'diagonal: terpisah hanya di sumbu kotak lintasan')
  const parallel = turnPath({ x: 1.9, z: -9, h: 0 }, { x: 1.9, z: 9, h: 0 })
  assert.equal(poseTouchesPath({ x: 0, z: 0, h: Math.PI }, parallel, 2.15, 0.9), false, 'berdampingan 1,9 m, arah berlawanan')
  assert.equal(poseTouchesPath({ x: 0, z: 0, h: Math.PI }, parallel, 2.15, 1.0), true, 'kontrol: setengah lebar 1,0 m menyentuh')
})

test('sampleIndex: the last sample at or before a fraction of the arc length', () => {
  const path = turnPath({ x: 0, z: 0, h: 0 }, { x: 0, z: 10, h: 0 })
  assert.equal(sampleIndex(path, 0), 0)
  assert.equal(sampleIndex(path, 0.5), 12)
  assert.equal(sampleIndex(path, 0.5 - 1e-6), 11, 'tepat sebelum sampel 12')
  assert.equal(sampleIndex(path, 1), SEGMENTS)
  assert.equal(sampleIndex(path, 7), SEGMENTS, 'dijepit ke ujung')
  assert.equal(sampleIndex(path, -1), 0, 'dijepit ke awal')
})

test('pathsTouch: two boxes that only the second box axes separate do not touch', () => {
  // Kotak di (0, 0) berarah 0 dan kotak di (1,7; 2,9) berarah −45°: proyeksi di sumbu kotak pertama bertumpuk,
  // hanya sumbu kotak kedua yang memisahkan (sama dengan uji kotak di map-traffic-junction.test.js).
  const still = (x, z, h) => turnPath({ x, z, h }, { x: x + Math.sin(h) * 1e-3, z: z + Math.cos(h) * 1e-3, h })
  const a = still(0, 0, 0)
  const b = still(1.7, 2.9, -Math.PI / 4)
  assert.equal(pathsTouch(a, b, 2.15, 0.9), false)
  assert.equal(pathsTouch(b, a, 2.15, 0.9), false, 'urutan tidak berpengaruh')
  assert.equal(pathsTouch(a, still(1.2, 2.4, -Math.PI / 4), 2.15, 0.9), true, 'kontrol: lebih dekat bertumpuk')
})
