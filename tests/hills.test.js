import test from 'node:test'
import assert from 'node:assert/strict'
import { HILL, HILL_START, heightAt, hillQuery, pitchAt } from '../src/hills.js'

const EPS = 1e-6
const STEP = 0.1
const WHEELBASE = 2.65

// Disalin dari src/world.js (GEO.laneW, GEO.armLen). world.js mengimpor 'three', jadi tidak
// bisa dimuat di Node; spec §10.2 dan §10.6 meminta salinan konstanta.
const GEO = Object.freeze({ laneW: 3.6, armLen: 260 })
const VERGE_W = 1.2 // world.js: zona verge sampai halfW + 1.2
const SCENERY_REACH = 26 // pohon/rumah sampai ~26 m dari sumbu lengan
const MIN_CLEARANCE = 25 // spec §10.6

/** z titik di jarak `s` sepanjang lajur (s = 0 di awal lengkung bawah; naik = −z). */
const zAt = (s) => HILL.startZ - s
/** s di tengah tanjakan konstan. */
const S_MID = HILL.curveLen + HILL.rampLen / 2
/** s di ujung landasan atas (awal tanggul ujung). */
const S_END = 2 * HILL.curveLen + HILL.rampLen + HILL.topLen

// --- HILL dan HILL_START -------------------------------------------------

test('HILL memuat tata letak dari spec', () => {
  assert.equal(HILL.cx, 150)
  assert.equal(HILL.cz, 150)
  assert.deepEqual(HILL.lanes.map((l) => l.grade), [0.08, 0.12, 0.18])
  assert.equal(HILL.laneW, 4)
  assert.equal(HILL.shoulder, 1)
  assert.equal(HILL.rampLen, 30)
  assert.equal(HILL.curveLen, 6)
  assert.equal(HILL.topLen, 20)
  assert.equal(HILL.bankRatio, 1.5)
  for (const key of ['x0', 'x1', 'z0', 'z1']) {
    assert.equal(typeof HILL.apron[key], 'number')
    assert.equal(typeof HILL.box[key], 'number')
  }
})

test('lajur berurutan barat ke timur dengan jarak sumbu sekitar 15 m', () => {
  const xs = HILL.lanes.map((l) => l.x)
  for (let i = 1; i < xs.length; i++) {
    const gap = xs[i] - xs[i - 1]
    assert.ok(gap >= 14 && gap <= 16, `jarak sumbu lajur ${i - 1}-${i} = ${gap}`)
  }
  assert.equal(xs[1], HILL.cx)
})

test('HILL, isinya, dan HILL_START beku', () => {
  assert.ok(Object.isFrozen(HILL))
  assert.ok(Object.isFrozen(HILL.lanes))
  for (const lane of HILL.lanes) assert.ok(Object.isFrozen(lane))
  assert.ok(Object.isFrozen(HILL.apron))
  assert.ok(Object.isFrozen(HILL.box))
  assert.ok(Object.isFrozen(HILL_START))
})

test('apron dan landasan berada di dalam box', () => {
  const { apron, box } = HILL
  assert.ok(box.x0 <= apron.x0 && apron.x1 <= box.x1)
  assert.ok(box.z0 <= apron.z0 && apron.z1 <= box.z1)
  assert.ok(box.z0 < zAt(S_END), 'ujung landasan atas di dalam box')
})

// Disalin dari src/car.js (CAR.length, CAR.width); car.js mengimpor 'three'.
const CAR_LEN = 4.3
const CAR_W = 1.8
const onApron = (x, z) => {
  const { apron } = HILL
  return x >= apron.x0 && x <= apron.x1 && z >= apron.z0 && z <= apron.z1
}

test('HILL_START di tengah belakang apron, di sumbu lajur 12%, menghadap utara', () => {
  assert.equal(HILL_START.x, HILL.lanes[1].x)
  assert.equal(HILL.lanes[1].grade, 0.12)
  assert.equal(HILL_START.h, Math.PI)
  assert.ok(onApron(HILL_START.x, HILL_START.z))
})

test('HILL_START: as depan, as belakang, dan seluruh badan mobil di apron', () => {
  const { x, z, h } = HILL_START
  const fx = Math.sin(h), fz = Math.cos(h) // maju
  const lx = fz, lz = -fx // samping
  for (const k of [1, -1]) {
    const ax = x + k * fx * WHEELBASE / 2, az = z + k * fz * WHEELBASE / 2
    assert.ok(onApron(ax, az), `as ${k > 0 ? 'depan' : 'belakang'} (${ax}, ${az})`)
    assert.deepEqual(hillQuery(ax, az), { zone: 'hill', lane: null, s: null })
    assert.equal(heightAt(ax, az), 0)
    for (const m of [1, -1]) {
      const cx = x + k * fx * CAR_LEN / 2 + m * lx * CAR_W / 2
      const cz = z + k * fz * CAR_LEN / 2 + m * lz * CAR_W / 2
      assert.ok(onApron(cx, cz), `sudut badan (${cx}, ${cz})`)
    }
  }
})

// --- heightAt --------------------------------------------------------------

test('heightAt bernilai 0 jauh dari area dan di HILL_START', () => {
  assert.equal(heightAt(0, 0), 0)
  assert.equal(heightAt(100, 0), 0)
  assert.equal(heightAt(0, -100), 0)
  assert.equal(heightAt(HILL_START.x, HILL_START.z), 0)
})

test('heightAt bernilai 0 di seluruh apron', () => {
  const { apron } = HILL
  for (let x = apron.x0; x <= apron.x1; x += 1) {
    for (let z = apron.z0; z <= apron.z1; z += 1) {
      assert.equal(heightAt(x, z), 0, `(${x}, ${z})`)
    }
  }
})

test('kemiringan di tengah tanjakan sama dengan grade tiap lajur', () => {
  for (const { x, grade } of HILL.lanes) {
    const z = zAt(S_MID)
    const rise = heightAt(x, z - 1) - heightAt(x, z)
    assert.ok(Math.abs(rise - grade) < EPS, `grade ${grade}: naik ${rise} per m`)
  }
})

test('profil memanjang kontinu dan tanpa lompatan kemiringan', () => {
  for (const { x, grade } of HILL.lanes) {
    let prevH = heightAt(x, zAt(-10))
    let prevSlope = 0
    // dari apron (s = −10) sampai ujung landasan atas; sesudahnya tanggul ujung 1:1,5
    for (let i = 1; -10 + i * STEP <= S_END + 1e-9; i++) {
      const h = heightAt(x, zAt(-10 + i * STEP))
      const dh = h - prevH
      const slope = dh / STEP
      assert.ok(Math.abs(dh) <= STEP * 0.2 + 1e-12, `grade ${grade}: dh ${dh} di langkah ${i}`)
      assert.ok(Math.abs(slope - prevSlope) <= 0.01 + 1e-9,
        `grade ${grade}: lompatan kemiringan ${slope - prevSlope} di langkah ${i}`)
      prevH = h
      prevSlope = slope
    }
  }
})

test('profil lateral di tengah tanjakan tidak lebih curam dari tanggul 1:1,5', () => {
  for (const { x: lx, grade } of HILL.lanes) {
    const z = zAt(S_MID)
    let prevH = heightAt(lx - 12, z)
    for (let i = 1; lx - 12 + i * STEP <= lx + 12 + 1e-9; i++) {
      const h = heightAt(lx - 12 + i * STEP, z)
      assert.ok(Math.abs(h - prevH) <= STEP / HILL.bankRatio + 1e-9,
        `grade ${grade}: dh ${h - prevH} di langkah ${i}`)
      prevH = h
    }
  }
})

test('tinggi landasan atas lajur 18% = grade x (tanjakan + kedua lengkung), > 5 m', () => {
  const lane = HILL.lanes[2]
  const top = heightAt(lane.x, zAt(S_END - HILL.topLen / 2))
  const expected = lane.grade * HILL.rampLen + 2 * lane.grade * HILL.curveLen / 2
  assert.ok(Math.abs(top - expected) < EPS, `puncak ${top}, harap ${expected}`)
  assert.ok(top > 5)
})

test('tanggul ujung landasan atas turun ke 0 dengan lereng 1:1,5', () => {
  for (const { x, grade } of HILL.lanes) {
    const top = heightAt(x, zAt(S_END))
    const below = heightAt(x, zAt(S_END + 1))
    assert.ok(Math.abs(top - below - 1 / HILL.bankRatio) < EPS, `grade ${grade}`)
    assert.equal(heightAt(x, zAt(S_END + top * HILL.bankRatio + 0.5)), 0)
  }
})

test('di landasan atas, tanggul lajur bertetangga membentuk punggungan (max, bukan lubang)', () => {
  // Di tengah tanjakan tanggulnya belum bertemu (tinggi lajur < 3 m, jarak tanggul 4,5 m),
  // jadi punggungan baru terbentuk di landasan atas.
  const s = S_END - HILL.topLen / 2
  const z = zAt(s)
  for (let i = 0; i < HILL.lanes.length - 1; i++) {
    const ridgeX = (HILL.lanes[i].x + HILL.lanes[i + 1].x) / 2
    const excess = (HILL.lanes[i + 1].x - HILL.lanes[i].x) / 2 - HILL.laneW / 2 - HILL.shoulder
    const higherTop = heightAt(HILL.lanes[i + 1].x, z)
    const expected = Math.max(0, higherTop - excess / HILL.bankRatio)
    assert.ok(expected > 0, `punggungan lajur ${i}-${i + 1} harus di atas tanah`)
    assert.ok(Math.abs(heightAt(ridgeX, z) - expected) < EPS, `punggungan lajur ${i}-${i + 1}`)
  }
})

// --- pitchAt ---------------------------------------------------------------

test('pitchAt di tengah tanjakan = ±atan(grade) menurut arah hadap', () => {
  for (const { x, grade } of HILL.lanes) {
    const z = zAt(S_MID)
    assert.ok(Math.abs(pitchAt(x, z, Math.PI, WHEELBASE) - Math.atan(grade)) < 1e-3)
    assert.ok(Math.abs(pitchAt(x, z, 0, WHEELBASE) + Math.atan(grade)) < 1e-3)
  }
})

test('pitchAt di HILL_START = 0', () => {
  assert.equal(pitchAt(HILL_START.x, HILL_START.z, HILL_START.h, WHEELBASE), 0)
})

test('pitchAt = atan2(depan − belakang, wheelbase) untuk heading miring', () => {
  const { x } = HILL.lanes[1]
  const z = zAt(S_MID)
  const h = Math.PI * 0.8
  const half = WHEELBASE / 2
  const front = heightAt(x + half * Math.sin(h), z + half * Math.cos(h))
  const rear = heightAt(x - half * Math.sin(h), z - half * Math.cos(h))
  assert.equal(pitchAt(x, z, h, WHEELBASE), Math.atan2(front - rear, WHEELBASE))
})

// --- hillQuery -------------------------------------------------------------

test('hillQuery: apron = hill tanpa lajur', () => {
  assert.deepEqual(hillQuery(HILL_START.x, HILL_START.z), { zone: 'hill', lane: null, s: null })
  assert.deepEqual(hillQuery(HILL.cx, HILL.apron.z1 - 1), { zone: 'hill', lane: null, s: null })
})

test('hillQuery: sumbu tiap lajur = hill dengan indeks lajur dan s', () => {
  HILL.lanes.forEach(({ x }, i) => {
    for (const s of [0, S_MID, S_END - 1]) {
      const q = hillQuery(x, zAt(s))
      assert.equal(q.zone, 'hill')
      assert.equal(q.lane, i)
      assert.ok(Math.abs(q.s - s) < EPS, `lajur ${i}: s ${q.s} vs ${s}`)
    }
  })
})

test('hillQuery: 2,5 m dari sumbu = hill-verge', () => {
  HILL.lanes.forEach(({ x }, i) => {
    for (const side of [-1, 1]) {
      const q = hillQuery(x + side * 2.5, zAt(S_MID))
      assert.equal(q.zone, 'hill-verge')
      assert.equal(q.lane, i)
      assert.ok(Math.abs(q.s - S_MID) < EPS)
    }
  })
})

test('hillQuery: punggungan antar-lajur dan tanggul ujung = hill-grass', () => {
  const z = zAt(S_MID)
  for (let i = 0; i < HILL.lanes.length - 1; i++) {
    const ridgeX = (HILL.lanes[i].x + HILL.lanes[i + 1].x) / 2
    assert.deepEqual(hillQuery(ridgeX, z), { zone: 'hill-grass', lane: null, s: null })
  }
  assert.deepEqual(hillQuery(HILL.lanes[0].x, zAt(S_END + 2)),
    { zone: 'hill-grass', lane: null, s: null })
})

test('hillQuery: null di luar box', () => {
  assert.equal(hillQuery(0, 0), null)
  assert.equal(hillQuery(150, 0), null)
  assert.equal(hillQuery(HILL.box.x0 - 0.01, HILL.cz), null)
  assert.equal(hillQuery(HILL.cx, HILL.box.z1 + 0.01), null)
})

test('heightAt = 0 dan hillQuery = null tepat di luar setiap sisi box', () => {
  const { box } = HILL
  const outside = [
    [box.x0 - 0.01, HILL.cz], [box.x1 + 0.01, HILL.cz],
    [HILL.cx, box.z0 - 0.01], [HILL.cx, box.z1 + 0.01],
  ]
  for (const [x, z] of outside) {
    assert.equal(heightAt(x, z), 0)
    assert.equal(hillQuery(x, z), null)
  }
})

// --- jarak bebas dari lengan bundaran (spec §10.6) -------------------------

test('box berjarak >= 25 m dari pemandangan lengan timur (+x) dan selatan (+z)', () => {
  const need = GEO.laneW + VERGE_W + SCENERY_REACH + MIN_CLEARANCE
  const { box } = HILL
  // box seluruhnya di kuadran x > 0, z > 0, dan rentangnya tumpang tindih dengan panjang
  // kedua lengan (0..armLen), jadi jarak ke sumbu lengan timur (z = 0) = box.z0 dan ke
  // sumbu lengan selatan (x = 0) = box.x0.
  assert.ok(box.x1 < GEO.armLen && box.z1 < GEO.armLen)
  assert.ok(box.z0 >= need, `jarak ke lengan timur ${box.z0} < ${need}`)
  assert.ok(box.x0 >= need, `jarak ke lengan selatan ${box.x0} < ${need}`)
})
