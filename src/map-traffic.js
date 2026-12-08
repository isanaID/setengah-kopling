// Mobil AI di jalan OSM (peta nyata 3, Task 3; spec §5.2, §5.4). Logika murni, tanpa three.js:
// tiap mobil memegang posisi pada satu jalan DriveGraph ({tileKey, road, dir, s}) dan menurunkan pose
// x, z, h, y, pitch, roll per frame; TrafficView (car-mesh.js) yang menggambarnya.
// - Lajur: seperempat lebar jalan ke kiri arah tempuh di jalan dua arah, garis tengah di jalan oneway.
//   Di simpul, pose lama dilebur ke lajur jalan baru dalam LANE_BLEND_M supaya mobil tidak melompat.
// - Simpul: lanjutan dipilih acak (rng suntikan) dari graph.options saat simpul ≤ CHOOSE_M di depan.
//   R5: lengan balik ke jalan asal tidak pernah diambil; tanpa lanjutan lain mobil berhenti sebelum ujung.
// - Pindah petak lewat graph.handover; sesudahnya pilihan simpul ditanya ulang di petak pemiliknya.
// - Petak yang kehilangan indeksnya: mobil terus di data jalan yang dipegangnya lalu berhenti sebelum
//   ujungnya; tidak pernah galat.
// - Jaga jarak: kerucut traffic.js (FOLLOW) dengan pemain (arah apa pun) dan AI lain sebagai penghalang,
//   kecuali AI yang berpapasan di lajur seberang (R6).
// - Memberi jalan (Task 4, spec §5.3): di simpul ≥ 3 lengan (R13) mobil bertanya rules.mustYield (bawaan
//   junction-yield.js) dan berhenti di garis kalau harus menunggu. Garis = END_STOP_M, atau lebih jauh supaya
//   moncong tetap di luar badan jalan terlebar yang bertemu di simpul itu (yieldStopM). Mobil AI bertanya dan
//   dihitung pesaing sejak YIELD.nearM sebelum garisnya sampai melewati garis itu (lalu di dalam zona).
//   Pesaing: mobil terdepan tiap lengan lain, mobil yang sudah di dalam zona, dan pemain ≤ nearM dari pusat
//   simpul. Simpul dicocokkan lewat posisi sesi (≤ SAME_NODE_M), bukan nodeId yang per petak.
// Aturan memberi jalan dan muncul/hilang (Task 5) disuntikkan lewat `rules`.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h); turn + = belok kiri (drive-graph.js).
import { CAR } from './car.js'
import { YIELD, mustYield, yieldRank } from './junction-yield.js'

/** Kecepatan jelajah per kelas jalan (m/s, usulan spec §5.2); kelas lain memakai default. */
export const CRUISE_MS = Object.freeze({
  primary: 13, secondary: 13, tertiary: 11, unclassified: 8, residential: 8, service: 5, living_street: 5, default: 8,
})
/** Kerucut jaga jarak, salinan nilai traffic.js:89: sejauh aheadM ke depan, |lateral| < halfWidthM. */
export const FOLLOW = Object.freeze({ aheadM: 25, halfWidthM: 2.2, stopGapM: 6.5 })

/** Percepatan, pengereman, dan gain jaga jarak, salinan traffic.js:89-93. */
const ACCEL_MS2 = 2.2
const BRAKE_MS2 = -6.5
const FOLLOW_GAIN = 0.7
/** traffic.js:94: v menempel ke target kalau selisihnya di bawah ini (m/s). */
const SNAP_MS = 0.1
/** Target di bawah ini berarti berhenti; juga batas "diam" untuk stillS dan lampu rem (m/s). */
const STOP_MS = 0.05
/** Lampu rem menyala saat mengerem di atas kecepatan ini (traffic.js:95). */
const BRAKE_LAMP_MS = 0.2
/** Lanjutan di simpul dipilih saat simpul sedekat ini (m). */
const CHOOSE_M = 30
/** Kecepatan terendah yang direncanakan di simpul (m/s): max(3, cruise·(1 − |turn|/π)). */
const MIN_TURN_MS = 3
/** Sein menyala untuk belokan lebih tajam dari ini (rad, 30°), sejauh SIGNAL_M sebelum simpul. */
const SIGNAL_RAD = Math.PI / 6
const SIGNAL_M = 30
/** Kedip sein per detik (traffic.js:101). */
const BLINK_HZ = 2.5
/** Perlambatan nyaman untuk merencanakan kecepatan menjelang simpul atau ujung (m/s²). */
const PLAN_DECEL_MS2 = 3
/** Mobil tanpa lanjutan berhenti sejauh ini sebelum simpul atau ujung jalan (m). */
const END_STOP_M = 3
/** R6: AI yang arahnya berbeda lebih dari π − ini (rad, 30°) dan ada di kanan dianggap berpapasan. */
const ONCOMING_RAD = Math.PI / 6
/** Jarak tempuh untuk melebur pose lama ke lajur jalan baru sesudah simpul (m). */
const LANE_BLEND_M = 8
/** Jarak bebas antara moncong mobil yang menunggu dan tepi jalan yang dipotongnya (m). */
const YIELD_CLEAR_M = 0.5
/**
 * Lebih dari ini lewat garis berhenti, mobil sudah berkomitmen: tidak bertanya lagi dan dihitung di dalam
 * zona simpang. Mobil yang berhenti di garis (bisa melewatinya beberapa mm) tetap di luar (m).
 */
const LINE_SLACK_M = 0.5
/** Dua salinan simpul (petak berbeda) dianggap simpul yang sama kalau sedekat ini di frame sesi (m). */
const SAME_NODE_M = 0.5
/** Pesaing yang arah datangnya berbeda kurang dari ini (rad, 30°) ada di lengan yang sama. */
const SAME_ARM_RAD = Math.PI / 6
/** Arah datang diambil dari segmen yang berakhir di simpul: titik sejauh ini sebelum simpul (m). */
const ARRIVAL_PROBE_M = 0.01
/** id pemain sebagai pesaing (id mobil AI mulai dari 1). */
const PLAYER_ID = -1

const DEFAULT_RULES = Object.freeze({
  mustYield,
  spawnPoint: () => null,
  shouldDespawn: () => false,
  scatter: () => [],
})

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)
const cruiseFor = (rec) => (Object.hasOwn(CRUISE_MS, rec.info.kind) ? CRUISE_MS[rec.info.kind] : CRUISE_MS.default)
const laneOffset = (rec) => (rec.info.oneway === true ? 0 : rec.width / 4)
const turnSpeed = (turn, cruise) => Math.max(MIN_TURN_MS, cruise * (1 - Math.abs(turn) / Math.PI))
/** Kecepatan tertinggi yang masih bisa turun ke vAt dalam d meter dengan PLAN_DECEL_MS2. */
const approachSpeed = (vAt, d) => Math.sqrt(vAt * vAt + 2 * PLAN_DECEL_MS2 * Math.max(0, d))
/** R5: lengan yang membalik ke jalan asal (jalan sama, arah dibalik). */
const isReversal = (pos, o) => o.tileKey === pos.tileKey && o.road === pos.road && o.dir === -pos.dir
/** Garis berhenti memberi jalan (m sebelum pusat simpul, untuk pusat mobil): moncong di luar jalan terlebar. */
const yieldStopM = (widestM) => Math.max(END_STOP_M, widestM / 2 + CAR.length / 2 + YIELD_CLEAR_M)
/** Sudah lewat garis berhenti lanjutan n sejauh d sebelum simpul: berkomitmen, di dalam zona. */
const committed = (n, d) => d < n.stopM - LINE_SLACK_M
/**
 * Mendekati simpul lanjutan n: ≤ nearM sebelum garis berhentinya. Diukur dari garis, bukan pusat simpul,
 * supaya sisa jarak untuk berhenti tidak menyusut di simpang jalan lebar.
 */
const approaching = (n, d) => d - n.stopM <= YIELD.nearM
const sameNode = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= SAME_NODE_M
const sameArm = (a, b) => Math.abs(wrapAngle(a.approachH - b.approachH)) < SAME_ARM_RAD
/** waitedS: bertambah selama menunggu dalam keadaan diam, tetap saat jalan menuju garis, 0 di luar zona tanya. */
const nextWaited = (car, wait, dt) => (wait === null ? 0 : wait && car.v < STOP_MS ? car.waitedS + dt : car.waitedS)

/**
 * Pesaing AI per lengan: lawan yang belum masuk zona dan datang dari lengan kita dibuang (antrean kita
 * sendiri), dan dari tiap lengan lain hanya yang terdepan, supaya mobil yang terkunci di belakang antrean
 * tidak ikut menentukan pemecah deadlock. Yang sudah di dalam zona selalu ikut.
 */
function frontPerArm(me, found) {
  const kept = []
  for (const f of [...found].sort((a, b) => a.d - b.d)) {
    const queued = !f.rival.inside && (sameArm(f.rival, me) || kept.some((k) => !k.inside && sameArm(k, f.rival)))
    if (!queued) kept.push(f.rival)
  }
  return kept
}

/** Titik garis tengah DriveRoad yang dipegang mobil (salinan DriveGraph.pointAt, tanpa indeks petak). */
function pointOn(rec, s) {
  const { xz, cum, length } = rec
  if (cum.length < 2) return { x: xz[0] ?? 0, z: xz[1] ?? 0, h: 0 }
  const t = clamp(s, 0, length)
  let k = 0
  let hi = cum.length - 2
  while (k < hi) {
    const mid = (k + hi + 1) >> 1
    if (cum[mid] <= t) k = mid
    else hi = mid - 1
  }
  const span = cum[k + 1] - cum[k]
  const f = span > 0 ? (t - cum[k]) / span : 0
  const dx = xz[2 * k + 2] - xz[2 * k]
  const dz = xz[2 * k + 3] - xz[2 * k + 1]
  return { x: xz[2 * k] + f * dx, z: xz[2 * k + 1] + f * dz, h: Math.atan2(dx, dz) }
}

/**
 * R6: AI yang berpapasan di lajur seberang: menghadap kira-kira berlawanan (lebih dari 150° beda arah)
 * dan berada di kanan mobil (lalu lintas kiri). Di jalan dua arah yang setengah lebarnya < halfWidthM ia
 * masuk kerucut, padahal tidak menghalangi. AI lain (juga yang melintas 90–150°) tetap penghalang.
 */
function isOncomingOnRight(car, o, rx, rz) {
  const left = rx * Math.cos(car.h) - rz * Math.sin(car.h)
  return o.isAi && Math.cos(o.h - car.h) < -Math.cos(ONCOMING_RAD) && left < 0
}

/**
 * Batas kecepatan dari kerucut jaga jarak (traffic.js:84-90). Pemain selalu penghalang, juga saat
 * melawan arah (spec §5.2); AI juga, kecuali yang berpapasan di lajur seberang (R6).
 */
function followLimit(car, obstacles) {
  const fx = Math.sin(car.h)
  const fz = Math.cos(car.h)
  let limit = Infinity
  for (const o of obstacles) {
    if (o.ref === car) continue
    const rx = o.x - car.x
    const rz = o.z - car.z
    const along = rx * fx + rz * fz
    const lat = Math.abs(rx * fz - rz * fx)
    if (along <= 0 || along >= FOLLOW.aheadM || lat >= FOLLOW.halfWidthM || isOncomingOnRight(car, o, rx, rz)) continue
    limit = Math.min(limit, Math.max(0, (along - FOLLOW.stopGapM) * FOLLOW_GAIN))
  }
  return limit
}

/**
 * @typedef {{tileKey: string, road: number, dir: 1|-1, s: number}} DrivePos
 * @typedef {{tileKey: string, road: number, dir: 1|-1, s: number, turn: number, nodeId: string, at: number,
 *   x: number, z: number, arms: number, approachH: number, stopM: number}} MapNext
 *   opsi DriveGraph.options ditambah simpulnya: nodeId, at (s simpul di jalan sekarang), posisi sesi x, z,
 *   jumlah lengan, arah datang menuju simpul, dan garis berhenti memberi jalan.
 * @typedef {{id: number, pos: DrivePos, x: number, z: number, h: number, y: number, pitch: number,
 *   roll: number, v: number, cruise: number, lamps: {braking: boolean, left: boolean, right: boolean},
 *   next: MapNext|null, stillS: number, waitedS: number}} MapCar
 * @typedef {{heightAt: Function, pitchAt: Function, rollAt: Function, contactLift: Function}} Ground
 */

export class MapTraffic {
  /** Per mobil: DriveRoad yang dipegang, peleburan lajur, dan simpul terakhir yang dilewati (passed). */
  #state = new WeakMap()
  #nextId = 1
  /** Pemain frame ini, untuk pesaing di simpang. */
  #player = null

  /**
   * @param {{graph: import('./drive-graph.js').DriveGraph, ground: Ground, rules?: object, rng?: () => number}} opts
   *   rules: {mustYield, spawnPoint, shouldDespawn, scatter} (Task 4, Task 5); bawaan tidak memunculkan apa pun.
   */
  constructor({ graph, ground, rules = {}, rng = Math.random }) {
    if (!graph || !ground) throw new TypeError('MapTraffic: graph dan ground wajib')
    this.graph = graph
    this.ground = ground
    this.rules = { ...DEFAULT_RULES, ...rules }
    this.rng = rng
    /** @type {MapCar[]} */
    this.cars = []
    this.density = 0
    this.time = 0
  }

  /** Target jumlah mobil; mobil lama dibuang seketika, lalu rules.scatter menyebar yang baru. */
  setDensity(n, player = null) {
    this.cars = []
    this.density = n
    for (const pos of this.rules.scatter(this.graph, player, n, this.rng)) this.addCar(pos)
  }

  /** @param {DrivePos} pos posisi di jalan petak terindeks @returns {MapCar} */
  addCar(pos) {
    const road = this.graph.road(pos.tileKey, pos.road)
    if (!road) throw new TypeError(`MapTraffic.addCar: jalan ${pos.tileKey}#${pos.road} belum terindeks`)
    const car = {
      id: this.#nextId++, pos: { ...pos, s: clamp(pos.s, 0, road.length) },
      x: 0, z: 0, h: 0, y: 0, pitch: 0, roll: 0, v: 0, cruise: cruiseFor(road),
      lamps: { braking: false, left: false, right: false }, next: null, stillS: 0, waitedS: 0,
    }
    this.#state.set(car, { road, blend: null })
    this.#place(car)
    this.cars.push(car)
    return car
  }

  /**
   * @param {number} dt
   * @param {{x: number, z: number, h: number, speed: number}} player
   * @param {{x: number, z: number, h: number}} view pose kamera, untuk aturan muncul/hilang
   */
  update(dt, player, view) {
    this.time += dt
    this.#player = player
    const obstacles = this.cars.map((c) => ({ x: c.x, z: c.z, h: c.h, ref: c, isAi: true }))
    obstacles.push({ x: player.x, z: player.z, h: player.h, ref: player, isAi: false })
    for (const car of this.cars) this.#step(car, dt, obstacles)
    this.cars = this.cars.filter((c) => !this.rules.shouldDespawn(c, player, view, this.graph))
    if (this.cars.length >= this.density) return
    const pos = this.rules.spawnPoint(this.graph, player, view, this.cars, this.rng)
    if (pos) this.addCar(pos)
  }

  #step(car, dt, obstacles) {
    const st = this.#state.get(car)
    const plan = this.#plan(car, st, this.#refreshRoad(car, st))
    const acc = this.#accelerate(car, Math.min(plan.target, followLimit(car, obstacles)), dt)
    this.#advance(car, st, car.v * dt)
    this.#place(car)
    this.#setLamps(car, acc, plan)
    car.stillS = car.v < STOP_MS ? car.stillS + dt : 0
    car.waitedS = nextWaited(car, plan.wait, dt)
  }

  /** Mengambil DriveRoad terbaru dari indeks; false kalau petaknya tak terindeks atau jalannya lain. */
  #refreshRoad(car, st) {
    const rec = this.graph.road(car.pos.tileKey, car.pos.road)
    if (!rec || rec.info.id !== st.road.info.id) return false
    st.road = rec
    return true
  }

  /** Kecepatan target dari simpul atau ujung jalan di depan; memilih car.next. @returns {{target, d}} */
  #plan(car, st, live) {
    // Lanjutan yang sudah dipilih tetap dipakai sampai simpulnya tercapai: nextNode berhenti melihat
    // simpul itu begitu jaraknya < 0,5 m (NODE_AHEAD_M di drive-graph.js).
    const kept = live && car.next && (car.next.at - car.pos.s) * car.pos.dir >= 0
    const node = kept ? { nodeId: car.next.nodeId, s: car.next.at } : live ? this.graph.nextNode(car.pos) : null
    if (node) return this.#nodePlan(car, st, node)
    car.next = null
    return { ...this.#endPlan(car, st, live), wait: null }
  }

  /** @returns {{target: number, d: number, wait: boolean|null}} wait null = di luar zona tanya memberi jalan */
  #nodePlan(car, st, node) {
    const d = (node.s - car.pos.s) * car.pos.dir
    if (car.next?.nodeId !== node.nodeId) car.next = d <= CHOOSE_M ? this.#choose(car, st, node) : null
    const wait = this.#mustWait(car, st, d)
    // Kurva berhenti kalau harus memberi jalan, atau kalau pilihan sudah dibuat dan tidak ada lanjutan;
    // simpul yang masih lebih jauh dari CHOOSE_M belum dipilih, jadi mobil tetap jelajah (tanpa rem sesaat
    // di jalan 13 m/s).
    const limit = car.next && !wait
      ? approachSpeed(turnSpeed(car.next.turn, car.cruise), d)
      : d > CHOOSE_M ? Infinity : approachSpeed(0, d - (wait ? car.next.stopM : END_STOP_M))
    return { target: Math.min(car.cruise, limit), d, wait }
  }

  /** Opsi acak di simpul itu, tanpa lengan balik (R5); null kalau tidak ada lanjutan. */
  #choose(car, st, node) {
    const opts = this.graph.options(car.pos, node.nodeId).filter((o) => !isReversal(car.pos, o))
    if (opts.length === 0) return null
    const o = opts[Math.min(opts.length - 1, Math.floor(this.rng() * opts.length))]
    const ahead = pointOn(st.road, node.s - car.pos.dir * ARRIVAL_PROBE_M)
    const approachH = wrapAngle(ahead.h + (car.pos.dir === -1 ? Math.PI : 0))
    const widest = Math.max(...opts.map((a) => this.graph.road(a.tileKey, a.road)?.width ?? 0))
    const stopM = yieldStopM(widest)
    return { ...o, nodeId: node.nodeId, at: node.s, x: node.x, z: node.z, arms: node.arms, approachH, stopM }
  }

  /**
   * rules.mustYield di simpang ≥ 3 lengan (R13), dari YIELD.nearM sebelum garis berhenti sampai melewatinya.
   * @returns {boolean|null} null di luar zona tanya (tanpa lanjutan, < 3 lengan, terlalu jauh, sudah lewat garis)
   */
  #mustWait(car, st, d) {
    const n = car.next
    if (!n || n.arms < 3 || !approaching(n, d) || committed(n, d)) return null
    const rank = yieldRank(st.road.info.kind)
    const me = { id: car.id, rank, approachH: n.approachH, inside: false, waitedS: car.waitedS }
    const found = this.cars.filter((c) => c !== car).map((c) => this.#aiRival(c, n)).filter(Boolean)
    const rivals = frontPerArm(me, found)
    const player = this.#playerRival(n)
    return this.rules.mustYield(me, player ? [...rivals, player] : rivals)
  }

  /**
   * Mobil AI c sebagai pesaing di simpul n: mendekati simpul yang sama (approaching; di dalam zona kalau sudah
   * lewat garis berhentinya), atau sudah melewatinya dan masih ≤ insideM dari pusatnya. @returns {{rival, d}|null}
   */
  #aiRival(c, n) {
    const base = { id: c.id, waitedS: c.waitedS, isPlayer: false, speed: c.v }
    const cn = c.next
    if (cn && sameNode(cn, n)) {
      const d = (cn.at - c.pos.s) * c.pos.dir
      if (!approaching(cn, d)) return null
      const rank = yieldRank(this.#state.get(c).road.info.kind)
      return { rival: { ...base, rank, approachH: cn.approachH, inside: committed(cn, d) }, d }
    }
    const past = this.#state.get(c).passed
    if (!past || !sameNode(past, n) || Math.hypot(c.x - n.x, c.z - n.z) > YIELD.insideM) return null
    return { rival: { ...base, rank: past.rank, approachH: past.approachH, inside: true }, d: 0 }
  }

  /** Pemain ≤ nearM dari pusat simpul; di dalam zona kalau ≤ insideM (R12). Tanpa kelas, tidak menunggu. */
  #playerRival(n) {
    const p = this.#player
    const dist = p ? Math.hypot(p.x - n.x, p.z - n.z) : Infinity
    if (dist > YIELD.nearM) return null
    const inside = dist <= YIELD.insideM
    return { id: PLAYER_ID, rank: 0, approachH: p.h, inside, waitedS: 0, isPlayer: true, speed: p.speed }
  }

  /** Tanpa simpul di depan: berhenti sebelum ujung, kecuali jalannya berlanjut di petak tetangga. */
  #endPlan(car, st, live) {
    const end = car.pos.dir === 1 ? st.road.length : 0
    const d = (end - car.pos.s) * car.pos.dir
    if (d > CHOOSE_M || (live && this.#continuesPast(car, end))) return { target: car.cruise, d: Infinity }
    return { target: Math.min(car.cruise, approachSpeed(0, d - END_STOP_M)), d: Infinity }
  }

  /** Ujung jalan ini ada di petak tetangga yang terindeks dan punya pasangan way-nya. */
  #continuesPast(car, endS) {
    const next = this.graph.handover({ ...car.pos, s: endS })
    return next !== null && next.tileKey !== car.pos.tileKey
  }

  /** Percepatan traffic.js:93-94, tanpa mengerem saat target sudah tercapai. @returns {number} acc */
  #accelerate(car, target, dt) {
    const goal = target < STOP_MS ? 0 : target
    const acc = goal > car.v ? ACCEL_MS2 : goal < car.v ? BRAKE_MS2 : 0
    car.v = Math.max(0, car.v + acc * dt)
    if (Math.abs(goal - car.v) < SNAP_MS) car.v = goal
    return acc
  }

  /** Maju ds meter: ambil lanjutan di simpul, jepit ke [0, length], lalu pindah petak kalau perlu. */
  #advance(car, st, ds) {
    if (st.blend) st.blend.left -= ds
    if (st.blend?.left <= 0) st.blend = null
    const s = car.pos.s + car.pos.dir * ds
    const { next } = car
    if (next && (s - next.at) * car.pos.dir >= 0 && this.#takeNext(car, st, next, Math.abs(s - next.at))) return
    const held = clamp(s, 0, st.road.length)
    if (held !== s) car.v = 0
    car.pos = { ...car.pos, s: held }
    this.#handover(car, st)
  }

  /** Masuk ke jalan lanjutan `over` meter lewat simpul; pose lama dilebur ke lajur baru. */
  #takeNext(car, st, next, over) {
    const road = this.graph.road(next.tileKey, next.road)
    if (!road) return false
    st.passed = { x: next.x, z: next.z, approachH: next.approachH, rank: yieldRank(st.road.info.kind) }
    car.pos = { tileKey: next.tileKey, road: next.road, dir: next.dir, s: clamp(next.s + next.dir * over, 0, road.length) }
    car.next = null
    car.cruise = cruiseFor(road)
    st.road = road
    const lane = this.#lanePose(car, st)
    st.blend = { dx: car.x - lane.x, dz: car.z - lane.z, dh: wrapAngle(car.h - lane.h), left: LANE_BLEND_M - over }
    return true
  }

  /** graph.handover: titik garis tengah sudah di petak tetangga → lanjut di way yang sama di sana. */
  #handover(car, st) {
    const pos = this.graph.handover(car.pos)
    if (!pos || pos.tileKey === car.pos.tileKey) return
    const road = this.graph.road(pos.tileKey, pos.road)
    if (!road) return
    car.pos = pos
    car.next = null
    car.cruise = cruiseFor(road)
    st.road = road
  }

  /** Titik lajur dan arah tempuh di jalan yang dipegang, tanpa peleburan. */
  #lanePose(car, st) {
    const c = pointOn(st.road, car.pos.s)
    const h = wrapAngle(c.h + (car.pos.dir === -1 ? Math.PI : 0))
    const off = laneOffset(st.road)
    return { x: c.x + Math.cos(h) * off, z: c.z - Math.sin(h) * off, h }
  }

  /** Pose mobil: lajur (+ sisa peleburan), lalu y, pitch, roll dari tanah. */
  #place(car) {
    const st = this.#state.get(car)
    const lane = this.#lanePose(car, st)
    const f = st.blend ? st.blend.left / LANE_BLEND_M : 0
    car.x = lane.x + (st.blend ? st.blend.dx * f : 0)
    car.z = lane.z + (st.blend ? st.blend.dz * f : 0)
    car.h = st.blend ? wrapAngle(lane.h + st.blend.dh * f) : lane.h
    const { heightAt, pitchAt, rollAt, contactLift } = this.ground
    car.y = heightAt(car.x, car.z) + contactLift()
    car.pitch = pitchAt(car.x, car.z, car.h, CAR.wheelbase)
    car.roll = rollAt(car.x, car.z, car.h, CAR.track)
  }

  /** Rem saat mengerem atau diam (traffic.js:95); sein ≤ SIGNAL_M sebelum belokan > SIGNAL_RAD. */
  #setLamps(car, acc, plan) {
    const braking = (acc < 0 && car.v > BRAKE_LAMP_MS) || car.v < STOP_MS
    const turn = car.next?.turn ?? 0
    const signal = Math.abs(turn) > SIGNAL_RAD && plan.d <= SIGNAL_M && (this.time * BLINK_HZ) % 1 < 0.5
    car.lamps = { braking, left: signal && turn > 0, right: signal && turn < 0 }
  }
}
