// Memberi jalan di simpang (peta nyata 3, Task 4; spec §5.3). mustYield murni: mobil dibangun dari posisi
// nyata di perempatan berpusat (0, 0), bukan dari sudut telanjang, supaya salah tanda "kanan" ketahuan.
// Konvensi repo: maju = (sin h, cos h), kiri = (cos h, −sin h). +z bukan "utara" di repo ini.
import test from 'node:test'
import assert from 'node:assert/strict'
import { YIELD, mustYield, yieldRank } from '../src/junction-yield.js'
import { ROAD_WIDTH } from '../vendor/peta-inti/index.js'

const NODE = { x: 0, z: 0 }
/** Lengan perempatan: titik 10 m dari pusat di tiap sumbu. */
const ARM = {
  zNeg: { x: 0, z: -10 }, // melaju ke +z
  xNeg: { x: -10, z: 0 }, // melaju ke +x
  xPos: { x: 10, z: 0 }, // melaju ke −x
  zPos: { x: 0, z: 10 }, // melaju ke −z
}
/** Arah datang dari titik lengan menuju pusat simpul. */
const headingFrom = (p) => Math.atan2(NODE.x - p.x, NODE.z - p.z)
/** Sisi kiri (+) atau kanan (−) titik p menurut mobil berarah h di simpul. */
const leftOf = (h, p) => (p.x - NODE.x) * Math.cos(h) - (p.z - NODE.z) * Math.sin(h)

const RES = ROAD_WIDTH.residential
const ai = (id, arm, extra = {}) => ({
  id, rank: RES, approachH: headingFrom(ARM[arm]), inside: false, waitedS: 0, isPlayer: false, speed: 5, ...extra,
})
const player = (arm, extra = {}) => ({
  id: -1, rank: 0, approachH: headingFrom(ARM[arm]), inside: false, waitedS: 0, isPlayer: true, speed: 0, ...extra,
})

test('YIELD holds the spec values', () => {
  assert.deepEqual({ ...YIELD }, { nearM: 15, deadlockS: 4, playerMoveMs: 0.5, insideM: 8 })
  assert.ok(Object.isFrozen(YIELD))
})

test('rank is the OSM class width (ROAD_WIDTH), 5 for an unknown class', () => {
  assert.equal(yieldRank('tertiary'), 7.5)
  assert.equal(yieldRank('primary_link'), 6.5)
  assert.equal(yieldRank('residential'), RES)
  assert.equal(yieldRank('bridleway'), 5, 'kelas tak dikenal')
  assert.equal(yieldRank('toString'), 5, 'bukan kunci warisan Object')
  assert.ok(yieldRank('primary_link') < yieldRank('tertiary'), 'R11: primary_link di bawah tertiary')
})

test('the crossing is built the way the brief pins it: x < 0 arm is on the right of a car driving +z', () => {
  const me = ai(1, 'zNeg')
  assert.equal(me.approachH, 0, 'melaju ke +z berarti h = 0')
  assert.ok(leftOf(me.approachH, ARM.xNeg) < 0, 'lengan x < 0 di kanan')
  assert.ok(leftOf(me.approachH, ARM.xPos) > 0, 'lengan x > 0 di kiri')
  near(ai(2, 'xNeg').approachH, Math.PI / 2, 'lawan dari x < 0 melaju ke +x')
})

test('a car on a smaller road yields to a bigger road', () => {
  // Lawan dari kiri, jadi aturan kanan tidak ikut menentukan.
  const me = ai(1, 'zNeg', { rank: yieldRank('primary_link') })
  const rival = ai(2, 'xPos', { rank: yieldRank('tertiary') })
  assert.equal(mustYield(me, [rival]), true)
})

test('not the other way round', () => {
  // Lawan dari kanan tetapi jalannya lebih kecil: kelas mengalahkan aturan kanan.
  const me = ai(1, 'zNeg', { rank: yieldRank('tertiary') })
  const rival = ai(2, 'xNeg', { rank: yieldRank('primary_link') })
  assert.equal(mustYield(me, [rival]), false)
})

test('same rank: yield to the one from the right, not the left', () => {
  const me = ai(1, 'zNeg')
  assert.equal(mustYield(me, [ai(2, 'xNeg')]), true, 'dari kanan (x < 0)')
  assert.equal(mustYield(me, [ai(2, 'xPos')]), false, 'dari kiri (x > 0)')
  assert.equal(mustYield(ai(2, 'xNeg'), [me]), false, 'yang di kanan tidak menunggu yang di kirinya')
  assert.equal(mustYield(ai(2, 'xPos'), [me]), true, 'yang di kiri menunggu')
})

test('same rank: an oncoming car straight ahead is not from the right', () => {
  const me = ai(1, 'zNeg')
  const oncoming = ai(2, 'zPos')
  assert.equal(mustYield(me, [oncoming]), false)
  assert.equal(mustYield(oncoming, [me]), false)
  assert.equal(mustYield(me, [ai(3, 'zNeg')]), false, 'searah di lengan yang sama')
})

test('a car already inside the junction is never yielded against by it', () => {
  // Yang sudah di dalam tidak menunggu siapa pun, juga jalan lebih besar dari kanan atau pemain.
  const me = ai(1, 'zNeg', { inside: true, rank: yieldRank('service') })
  const bigFromRight = ai(2, 'xNeg', { rank: yieldRank('primary') })
  assert.equal(mustYield(me, [bigFromRight]), false)
  assert.equal(mustYield(me, [bigFromRight, player('xPos', { speed: 10 })]), false)
})

test('a car already inside the junction always has way', () => {
  // Lawan di dalam, dari kiri, jalannya lebih kecil: tetap ditunggu.
  const me = ai(1, 'zNeg', { rank: yieldRank('primary') })
  const inside = ai(2, 'xPos', { rank: yieldRank('service'), inside: true })
  assert.equal(mustYield(me, [inside]), true)
  assert.equal(mustYield(me, [{ ...inside, inside: false }]), false, 'kontrol: di luar zona tidak ditunggu')
})

test('deadlock: four equal cars waiting over 4 s, only the smallest id goes', () => {
  const arms = ['zNeg', 'xNeg', 'zPos', 'xPos']
  const cars = (waitedS) => arms.map((arm, i) => ai([7, 3, 9, 5][i], arm, { waitedS }))
  const goes = (list) => list.filter((me) => !mustYield(me, list.filter((r) => r !== me))).map((c) => c.id)
  assert.deepEqual(goes(cars(0)), [], 'tanpa pemecah: semua punya lawan di kanan')
  assert.deepEqual(goes(cars(YIELD.deadlockS)), [], 'tepat 4 s belum memecah')
  assert.deepEqual(goes(cars(YIELD.deadlockS + 0.1)), [3], 'lewat 4 s: hanya id terkecil')
  const oneFresh = cars(YIELD.deadlockS + 0.1).map((c) => (c.id === 5 ? { ...c, waitedS: 0 } : c))
  assert.deepEqual(goes(oneFresh), [], 'satu lawan belum lama menunggu: tidak ada yang dipaksa jalan')
  const meFresh = cars(YIELD.deadlockS + 0.1).map((c) => (c.id === 3 ? { ...c, waitedS: 1 } : c))
  assert.deepEqual(goes(meFresh), [], 'id terkecil sendiri baru menunggu 1 s')
})

test('a still player on an arm does not hold AI; a player inside the junction does, at any speed', () => {
  const me = ai(1, 'zNeg')
  assert.equal(mustYield(me, [player('xPos')]), false, 'diam di lengan (rem tangan)')
  assert.equal(mustYield(me, [player('xPos', { speed: YIELD.playerMoveMs })]), false, 'tepat 0,5 m/s belum bergerak')
  assert.equal(mustYield(me, [player('xPos', { speed: 0.6 })]), true, 'bergerak di lengan, dari kiri pun')
  assert.equal(mustYield(me, [player('xPos', { inside: true })]), true, 'diam di dalam zona')
  assert.equal(mustYield(me, [player('xPos', { inside: true, speed: 9 })]), true, 'melaju di dalam zona')
  const big = ai(1, 'zNeg', { rank: yieldRank('primary') })
  assert.equal(mustYield(big, [player('xPos', { speed: 2 })]), true, 'pemain tidak punya kelas: tetap didahulukan')
})

test('a player stalled inside the junction for 60 s is still yielded to', () => {
  const me = ai(1, 'zNeg', { waitedS: 60 })
  const stalled = player('xNeg', { inside: true, speed: 0, waitedS: 60 })
  assert.equal(mustYield(me, [stalled]), true)
  const waitingAi = ai(2, 'xPos', { waitedS: 60 })
  assert.equal(mustYield(me, [waitingAi]), false, 'kontrol: tanpa pemain, id terkecil jalan')
  assert.equal(mustYield(me, [waitingAi, stalled]), true, 'pemain memblokir pemecah deadlock')
  const movingOnArm = player('zPos', { speed: 3, waitedS: 100 })
  assert.equal(mustYield(me, [waitingAi, movingOnArm]), true, 'pemain bergerak di lengan juga tidak dianggap menunggu')
})

// R17 (lalu lintas kiri): yang belok kanan memotong lajur lawan dan memberi jalan kepada lawan dari depan yang
// lurus atau belok kiri, kecuali ia sudah di dalam zona. turn + = kiri (drive-graph.js).
const LEFT = Math.PI / 2
const RIGHT = -Math.PI / 2

test('R17: a right turner yields to an oncoming car going straight or turning left', () => {
  const me = ai(1, 'zNeg', { turn: RIGHT })
  assert.equal(mustYield(me, [ai(2, 'zPos', { turn: 0 })]), true, 'lawan lurus')
  assert.equal(mustYield(me, [ai(2, 'zPos', { turn: LEFT })]), true, 'lawan belok kiri')
  assert.equal(mustYield(me, [ai(2, 'zPos')]), true, 'lawan tanpa turn dianggap lurus')
  assert.equal(mustYield(ai(1, 'zNeg', { turn: 0 }), [ai(2, 'zPos', { turn: 0 })]), false, 'kontrol: keduanya lurus')
  assert.equal(mustYield(ai(1, 'zNeg', { turn: LEFT }), [ai(2, 'zPos', { turn: 0 })]), false, 'kontrol: kita belok kiri')
})

test('R17: the oncoming car does not yield to the right turner', () => {
  assert.equal(mustYield(ai(2, 'zPos', { turn: 0 }), [ai(1, 'zNeg', { turn: RIGHT })]), false)
  assert.equal(mustYield(ai(2, 'zPos', { turn: LEFT }), [ai(1, 'zNeg', { turn: RIGHT })]), false)
})

test('R17: a right turner already inside goes first', () => {
  const me = ai(1, 'zNeg', { turn: RIGHT, inside: true })
  assert.equal(mustYield(me, [ai(2, 'zPos', { turn: 0 })]), false)
  const oncoming = ai(2, 'zPos', { turn: 0 })
  assert.equal(mustYield(oncoming, [ai(1, 'zNeg', { turn: RIGHT, inside: true })]), true, 'lawan menunggu yang di dalam')
})

test('R17: two oncoming right turners: the smaller id goes', () => {
  const a = ai(1, 'zNeg', { turn: RIGHT })
  const b = ai(2, 'zPos', { turn: RIGHT })
  assert.equal(mustYield(a, [b]), false)
  assert.equal(mustYield(b, [a]), true)
})

test('R17: a car from the left at 120° is not oncoming, so the right turner does not yield to it', () => {
  const me = ai(1, 'zNeg', { turn: RIGHT })
  const fromLeft = ai(2, 'xPos', { turn: 0, approachH: me.approachH - (2 * Math.PI) / 3 })
  assert.equal(mustYield(me, [fromLeft]), false, '120° dari kiri')
  assert.equal(mustYield(me, [{ ...fromLeft, approachH: me.approachH + Math.PI - 0.1 }]), true, 'kontrol: 174° berpapasan')
})

test('R17 never overrides road class: the bigger road goes first', () => {
  const big = { rank: yieldRank('primary') }
  const small = { rank: yieldRank('residential') }
  assert.equal(mustYield(ai(1, 'zNeg', { turn: RIGHT, ...big }), [ai(2, 'zPos', { turn: 0, ...small })]), false)
  assert.equal(mustYield(ai(2, 'zPos', { turn: 0, ...small }), [ai(1, 'zNeg', { turn: RIGHT, ...big })]), true)
})

// Fix 1 (C1): MapTraffic mengirim crosses = apakah sisa lintasan pesaing menyentuh lintasan kita. Tanpa crosses
// pesaing dianggap memotong (aman).
test('an AI car inside the junction holds me only when its path crosses mine', () => {
  const me = ai(1, 'zNeg')
  assert.equal(mustYield(me, [ai(2, 'xPos', { inside: true, crosses: false })]), false, 'tidak memotong')
  assert.equal(mustYield(me, [ai(2, 'xPos', { inside: true, crosses: true })]), true, 'memotong')
  assert.equal(mustYield(me, [ai(2, 'xPos', { inside: true })]), true, 'tanpa crosses dianggap memotong')
  const right = ai(2, 'xNeg', { inside: true, crosses: false })
  assert.equal(mustYield(me, [right]), false, 'yang di dalam tanpa potongan juga tidak didahulukan dari kanan')
})

test('deadlock: a smaller id whose path does not cross mine does not hold me', () => {
  const w = { waitedS: YIELD.deadlockS + 1 }
  const me = ai(3, 'zNeg', w)
  const clear = ai(1, 'zPos', { ...w, crosses: false })
  const bigger = ai(4, 'xPos', { ...w, crosses: true })
  assert.equal(mustYield(me, [clear, bigger]), false, 'id 1 tidak memotong: id 3 jalan bersamaan')
  assert.equal(mustYield(me, [{ ...clear, crosses: true }, bigger]), true, 'id 1 memotong: id 3 menunggu')
  assert.equal(mustYield(me, [{ ...clear, crosses: undefined }, bigger]), true, 'tanpa crosses: menunggu')
})

test('no rivals, no yield', () => {
  assert.equal(mustYield(ai(1, 'zNeg', { waitedS: 9 }), []), false)
})

// Fix round 3 (R30): mobil yang tiba sudah berkomitmen tanpa pernah bertanya (late) tetap bertanya. Pesaingnya
// menganggapnya di dalam zona, jadi ia hanya memberi jalan kepada yang di dalam zona, dan dari dua mobil late yang
// sama-sama di dalam, id terkecil jalan (tanpa itu keduanya berhenti di dalam simpang selamanya).
test('R30: a late car ignores a rival that is only approaching, even one with priority', () => {
  const me = ai(3, 'zNeg', { late: true })
  assert.equal(mustYield(me, [ai(2, 'xNeg')]), false, 'dari kanan, belum di dalam')
  assert.equal(mustYield(me, [ai(2, 'xPos', { rank: yieldRank('primary') })]), false, 'jalan lebih besar, belum di dalam')
  assert.equal(mustYield({ ...me, late: false }, [ai(2, 'xNeg')]), true, 'kontrol: tanpa late, yang dari kanan didahulukan')
})

test('R30: a late car yields to an inside AI car whose path crosses its own, and to an inside player', () => {
  const me = ai(3, 'zNeg', { late: true })
  assert.equal(mustYield(me, [ai(2, 'xPos', { inside: true, crosses: true })]), true, 'AI di dalam, memotong')
  assert.equal(mustYield(me, [ai(2, 'xPos', { inside: true, crosses: false })]), false, 'AI di dalam, tidak memotong')
  assert.equal(mustYield(me, [player('xPos', { inside: true })]), true, 'pemain di dalam')
  assert.equal(mustYield(me, [player('xPos', { speed: 5 })]), false, 'pemain bergerak di lengan, belum di dalam')
})

test('R30: of two late cars inside each other\'s zone the smaller id goes, the bigger one yields', () => {
  const small = ai(2, 'xPos', { inside: true, crosses: true, late: true })
  const big = ai(5, 'zNeg', { inside: true, crosses: true, late: true })
  assert.equal(mustYield({ ...big, inside: false }, [small]), true, 'id 5 menunggu id 2')
  assert.equal(mustYield({ ...small, inside: false }, [big]), false, 'id 2 jalan')
  assert.equal(mustYield({ ...small, inside: false }, [{ ...big, late: false }]), true, 'id 2 menunggu yang di dalam dan tidak late')
})

function near(actual, expected, msg, tol = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected}`)
}
