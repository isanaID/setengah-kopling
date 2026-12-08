// Lintasan belok di simpang (peta nyata 3, Task 4 fix 1, C1): kurva Bézier kubik dari pose lajur masuk ke pose
// lajur keluar. Konvensi repo: maju = (sin h, cos h), kiri = (cos h, −sin h).
import test from 'node:test'
import assert from 'node:assert/strict'
import { turnPath, poseAlong, pathsTouch, sampleIndex, SEGMENTS } from '../src/turn-path.js'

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
