// Mobil AI di jalan OSM (peta nyata 3, Task 3; spec §5.2, §5.4). Logika murni, tanpa three.js:
// tiap mobil memegang posisi pada satu jalan DriveGraph ({tileKey, road, dir, s}) dan menurunkan pose
// x, z, h, y, pitch, roll per frame; TrafficView (car-mesh.js) yang menggambarnya.
// - Lajur: seperempat lebar jalan ke kiri arah tempuh di jalan dua arah, garis tengah di jalan oneway.
//   Di simpul mobil mengikuti lintasan belok (turn-path.js) dari lajur masuk di garis berhentinya ke lajur keluar
//   sejauh garis yang sama sesudah simpul, jadi belokan pendek tidak pernah menyapu lajur seberang (fix 1, C1).
// - Simpul: lanjutan dipilih acak (rng suntikan) dari graph.options saat simpul ≤ CHOOSE_M di depan.
//   R5: lengan balik ke jalan asal tidak pernah diambil; tanpa lanjutan lain mobil berhenti sebelum ujung.
// - Pindah petak lewat graph.handover; sesudahnya pilihan simpul ditanya ulang di petak pemiliknya.
// - Petak yang kehilangan indeksnya: mobil terus di data jalan yang dipegangnya lalu berhenti sebelum
//   ujungnya; tidak pernah galat.
// - Jaga jarak: kerucut traffic.js (FOLLOW) dengan pemain (arah apa pun) dan AI lain sebagai penghalang,
//   kecuali AI yang berpapasan di lajur seberang (R6). Di lintasan belok jaraknya diukur sepanjang rute.
// - Memberi jalan (Task 4, spec §5.3): di simpul ≥ 3 lengan (R13) mobil bertanya rules.mustYield (bawaan
//   junction-yield.js) dan berhenti di garis kalau harus menunggu. Garis = END_STOP_M, atau lebih jauh supaya
//   moncong tetap di luar badan jalan terlebar yang bertemu di simpul itu (yieldStopM). Mobil AI bertanya dan
//   dihitung pesaing sejak YIELD.nearM sebelum garisnya sampai melewati garis itu; sesudahnya ia di dalam zona
//   sampai lintasan beloknya selesai. Mobil yang berhak jalan tetap menunggu di garis kalau lajur keluarnya
//   tidak lega (exitBlocked). Pesaing: mobil terdepan tiap lengan lain (lengan = way + arah, bukan sudut datang),
//   mobil di dalam zona beserta apakah lintasan beloknya memotong lintasan kita, dan pemain ≤ nearM dari pusat
//   simpul. Mobil yang diam karena kerucut atau menunggu ruang keluar bukan pesaing: ia tidak akan masuk.
//   Simpul dicocokkan lewat posisi sesi (≤ SAME_NODE_M), bukan nodeId yang per petak.
// Aturan memberi jalan dan muncul/hilang (Task 5) disuntikkan lewat `rules`.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h); turn + = belok kiri (drive-graph.js).
import { CAR } from './car.js'
import { YIELD, mustYield, yieldRank } from './junction-yield.js'
import { SEGMENTS, pathsTouch, poseAlong, sampleIndex, turnPath } from './turn-path.js'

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
/** Jarak bebas antara moncong mobil yang menunggu dan tepi jalan yang dipotongnya (m). */
const YIELD_CLEAR_M = 0.5
/**
 * Lebih dari ini lewat garis berhenti, mobil sudah berkomitmen: tidak bertanya lagi dan dihitung di dalam
 * zona simpang. Mobil yang berhenti di garis (bisa melewatinya beberapa mm) tetap di luar (m).
 */
const LINE_SLACK_M = 0.5
/** Dua salinan simpul (petak berbeda) dianggap simpul yang sama kalau sedekat ini di frame sesi (m). */
const SAME_NODE_M = 0.5
/** Pemain yang arahnya berbeda kurang dari ini (rad, 30°) dari mobil dan ada di belakangnya mengikutinya (M1). */
const SAME_ARM_RAD = Math.PI / 6
/** Mobil atau pemain di lajur keluar yang lebih lambat dari ini (m/s) memakan ruang keluar. */
const ROOM_MOVING_MS = 2
/** Kelonggaran kotak mobil (m) saat membandingkan dua lintasan belok. */
const CONFLICT_MARGIN_M = 0.3
/**
 * Batas kerucut jaga jarak di bawah ini (m/s) = mobil tertahan mobil/pemain di depannya (followHeld). Bukan
 * STOP_MS: di belakang penghalang diam kerucut membiarkan mobil merayap 0,1–0,3 m/s.
 */
const FOLLOW_HELD_MS = 1
/** Lintasan belok yang lebih pendek dari ini (m, garis masuk + keluar) tidak dibuat. */
const MIN_CORNER_M = 0.1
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
/** Lengan simpang = way yang ditempuh menuju simpul beserta arahnya (I3: bukan kedekatan sudut datang). */
const armOf = (rec, dir) => `${rec.info.id}:${dir}`
/** Bagian lintasan belok yang sudah ditempuh: d sebelum simpul (d ≥ 0), atau past sesudahnya. */
const cornerF = (c, d, past = 0) => (c.rIn - d + past) / (c.rIn + c.rOut)
/**
 * Mobil yang tidak akan masuk simpang selama keadaannya begini, jadi bukan pesaing (I2): menunggu ruang keluar,
 * atau tertahan kerucut jaga jarak (mis. di belakang pemain yang diam di lengan).
 */
const heldOff = (st) => st.waitReason === 'room' || st.followHeld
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
    const queued = !f.rival.inside && (f.rival.arm === me.arm || kept.some((k) => !k.inside && k.arm === f.rival.arm))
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

/** Pose lajur (kiri arah tempuh, lihat laneOffset) di jalan rec pada s, untuk arah tempuh dir. */
function lanePoint(rec, s, dir) {
  const c = pointOn(rec, s)
  const h = wrapAngle(c.h + (dir === -1 ? Math.PI : 0))
  const off = laneOffset(rec)
  return { x: c.x + Math.cos(h) * off, z: c.z - Math.sin(h) * off, h }
}

/** pathsTouch per pasangan lintasan; lintasan tidak berubah sesudah dibuat, jadi hasilnya bisa disimpan. */
const touchCache = new WeakMap()
function cachedTouch(a, b) {
  let row = touchCache.get(a)
  if (!row) touchCache.set(a, (row = new WeakMap()))
  if (!row.has(b)) row.set(b, pathsTouch(a, b, CAR.length / 2 + CONFLICT_MARGIN_M, CAR.width / 2 + CONFLICT_MARGIN_M))
  return row.get(b)
}

/**
 * Lintasan belok pesaing menyentuh lintasan belok kita. undefined kalau salah satunya tidak punya lintasan:
 * junction-yield menganggapnya memotong.
 */
function crossesPath(mine, theirs) {
  if (!mine || !theirs) return undefined
  return cachedTouch(mine.path, theirs.path)
}

/**
 * Lajur keluar tidak lega: ada mobil atau pemain yang lebih lambat dari ROOM_MOVING_MS di lajur keluar, dari
 * simpul sampai ujung lintasan belok + satu mobil + FOLLOW.stopGapM. AI berpapasan di lajur seberang tidak dihitung.
 */
function exitBlocked(corner, obstacles, self) {
  if (!corner) return false
  const { x, z, h } = corner.exitStart
  const fx = Math.sin(h)
  const fz = Math.cos(h)
  const reach = corner.rOut + CAR.length + FOLLOW.stopGapM
  return obstacles.some((o) => {
    if (o.ref === self || o.speed >= ROOM_MOVING_MS) return false
    const rx = o.x - x
    const rz = o.z - z
    const along = rx * fx + rz * fz
    const inLane = along >= 0 && along <= reach && Math.abs(rx * fz - rz * fx) < FOLLOW.halfWidthM
    return inLane && !isOncomingOnRight({ h }, o, rx, rz)
  })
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
 * Jarak di rute depan (sisa lintasan belok dari panjang busur done, lalu lurus dari ujungnya) sampai penghalang o
 * berada ≤ halfWidthM dari rute; null kalau tidak di rute atau berpapasan di lajur seberang (R6).
 */
function routeAhead(path, done, end, o) {
  for (let j = sampleIndex(path, done / path.length) + 1; j <= SEGMENTS; j++) {
    const rx = o.x - path.xz[2 * j]
    const rz = o.z - path.xz[2 * j + 1]
    const near = Math.hypot(rx, rz) < FOLLOW.halfWidthM
    if (near) return isOncomingOnRight({ h: path.hs[j] }, o, rx, rz) ? null : path.cum[j] - done
  }
  const rx = o.x - end.x
  const rz = o.z - end.z
  const along = rx * Math.sin(end.h) + rz * Math.cos(end.h)
  const lat = Math.abs(rx * Math.cos(end.h) - rz * Math.sin(end.h))
  if (along < 0 || lat >= FOLLOW.halfWidthM || isOncomingOnRight(end, o, rx, rz)) return null
  return path.length - done + along
}

/**
 * Jaga jarak di lintasan belok: kerucut lurus menunjuk ke luar tikungan dan menangkap mobil yang menunggu di
 * garis lengan lain (C1), jadi jaraknya diukur sepanjang rute, bukan sepanjang arah moncong.
 */
function cornerFollowLimit(car, { corner, f }, obstacles) {
  const done = f * corner.path.length
  const end = poseAlong(corner.path, 1)
  let limit = Infinity
  for (const o of obstacles) {
    if (o.ref === car) continue
    const ahead = routeAhead(corner.path, done, end, o)
    if (ahead === null || ahead >= FOLLOW.aheadM) continue
    limit = Math.min(limit, Math.max(0, (ahead - FOLLOW.stopGapM) * FOLLOW_GAIN))
  }
  return limit
}

/**
 * @typedef {{tileKey: string, road: number, dir: 1|-1, s: number}} DrivePos
 * @typedef {{path: import('./turn-path.js').TurnPath, rIn: number, rOut: number,
 *   exitStart: {x: number, z: number, h: number}}} Corner lintasan belok: rIn m sebelum simpul di jalan masuk
 *   sampai rOut m sesudahnya di jalan keluar; exitStart = titik lajur keluar di simpul.
 * @typedef {{tileKey: string, road: number, dir: 1|-1, s: number, turn: number, nodeId: string, at: number,
 *   x: number, z: number, arms: number, approachH: number, stopM: number, arm: string, corner: Corner|null}} MapNext
 *   opsi DriveGraph.options ditambah simpulnya: nodeId, at (s simpul di jalan sekarang), posisi sesi x, z,
 *   jumlah lengan, arah datang menuju simpul, garis berhenti memberi jalan, lengan, dan lintasan belok.
 * @typedef {{id: number, pos: DrivePos, x: number, z: number, h: number, y: number, pitch: number,
 *   roll: number, v: number, cruise: number, lamps: {braking: boolean, left: boolean, right: boolean},
 *   next: MapNext|null, stillS: number, waitedS: number}} MapCar
 * @typedef {{heightAt: Function, pitchAt: Function, rollAt: Function, contactLift: Function}} Ground
 */

export class MapTraffic {
  /**
   * Per mobil: DriveRoad yang dipegang (road), lintasan belok simpul terakhir yang belum selesai (corner, dengan
   * past = m sesudah simpul), alasan menunggu di garis (waitReason 'yield'|'room'|null), dan followHeld.
   */
  #state = new WeakMap()
  #nextId = 1
  /** Pemain dan penghalang frame ini, untuk pesaing dan ruang keluar di simpang. */
  #player = null
  #obstacles = []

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
    this.#state.set(car, { road, corner: null, waitReason: null, followHeld: false })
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
    const obstacles = this.cars.map((c) => ({ x: c.x, z: c.z, h: c.h, speed: c.v, ref: c, isAi: true }))
    obstacles.push({ x: player.x, z: player.z, h: player.h, speed: player.speed, ref: player, isAi: false })
    this.#obstacles = obstacles
    for (const car of this.cars) this.#step(car, dt, obstacles)
    this.cars = this.cars.filter((c) => !this.rules.shouldDespawn(c, player, view, this.graph))
    if (this.cars.length >= this.density) return
    const pos = this.rules.spawnPoint(this.graph, player, view, this.cars, this.rng)
    if (pos) this.addCar(pos)
  }

  #step(car, dt, obstacles) {
    const st = this.#state.get(car)
    const plan = this.#plan(car, st, this.#refreshRoad(car, st))
    const active = this.#activeCorner(car, st)
    const follow = active ? cornerFollowLimit(car, active, obstacles) : followLimit(car, obstacles)
    st.followHeld = follow < FOLLOW_HELD_MS
    const acc = this.#accelerate(car, Math.min(plan.target, follow), dt)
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

  /**
   * Kecepatan target dari simpul atau ujung jalan di depan; memilih car.next.
   * @returns {{target: number, d: number, wait: boolean|null}} wait: lihat #nodePlan
   */
  #plan(car, st, live) {
    // Lanjutan yang sudah dipilih tetap dipakai sampai simpulnya tercapai: nextNode berhenti melihat
    // simpul itu begitu jaraknya < 0,5 m (NODE_AHEAD_M di drive-graph.js).
    const kept = live && car.next && (car.next.at - car.pos.s) * car.pos.dir >= 0
    const node = kept ? { nodeId: car.next.nodeId, s: car.next.at } : live ? this.graph.nextNode(car.pos) : null
    if (node) return this.#nodePlan(car, st, node)
    car.next = null
    st.waitReason = null
    return { ...this.#endPlan(car, st, live), wait: null }
  }

  /**
   * @returns {{target: number, d: number, wait: boolean|null}} wait null = di luar zona tanya memberi jalan;
   *   true = menunggu di garis (memberi jalan atau ruang keluar tidak lega)
   */
  #nodePlan(car, st, node) {
    const d = (node.s - car.pos.s) * car.pos.dir
    if (car.next?.nodeId !== node.nodeId) car.next = d <= CHOOSE_M ? this.#choose(car, st, node) : null
    const reason = this.#mustWait(car, st, d)
    st.waitReason = reason === 'go' ? null : reason
    const wait = reason === null ? null : reason !== 'go'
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
    const d = (node.s - car.pos.s) * car.pos.dir
    const corner = this.#corner(car, st, { ...o, at: node.s }, Math.min(stopM, d), stopM)
    const arm = armOf(st.road, car.pos.dir)
    return { ...o, nodeId: node.nodeId, at: node.s, x: node.x, z: node.z, arms: node.arms, approachH, stopM, arm, corner }
  }

  /**
   * Lintasan belok dari lajur masuk rIn m sebelum simpul ke lajur keluar rOut m sesudahnya (dijepit ke panjang
   * jalan keluar). @returns {Corner|null}
   */
  #corner(car, st, o, rIn, rOutWanted) {
    const exit = this.graph.road(o.tileKey, o.road)
    if (!exit) return null
    const rOut = Math.min(rOutWanted, o.dir === 1 ? exit.length - o.s : o.s)
    if (rIn + rOut < MIN_CORNER_M) return null
    const from = lanePoint(st.road, o.at - car.pos.dir * rIn, car.pos.dir)
    const to = lanePoint(exit, o.s + o.dir * rOut, o.dir)
    return { path: turnPath(from, to), rIn, rOut, exitStart: lanePoint(exit, o.s, o.dir) }
  }

  /**
   * rules.mustYield di simpang ≥ 3 lengan (R13), dari YIELD.nearM sebelum garis berhenti sampai melewatinya;
   * yang tidak perlu memberi jalan masih menunggu ruang di lajur keluarnya.
   * @returns {'yield'|'room'|'go'|null} null di luar zona tanya (tanpa lanjutan, < 3 lengan, terlalu jauh,
   *   sudah lewat garis)
   */
  #mustWait(car, st, d) {
    const n = car.next
    if (!n || n.arms < 3 || !approaching(n, d) || committed(n, d)) return null
    const rank = yieldRank(st.road.info.kind)
    const me = { id: car.id, rank, approachH: n.approachH, inside: false, waitedS: car.waitedS, turn: n.turn, arm: n.arm }
    const found = this.cars.filter((c) => c !== car).map((c) => this.#aiRival(c, n)).filter(Boolean)
    const rivals = frontPerArm(me, found)
    const player = this.#playerRival(car, n)
    if (this.rules.mustYield(me, player ? [...rivals, player] : rivals)) return 'yield'
    return exitBlocked(n.corner, this.#obstacles, car) ? 'room' : 'go'
  }

  /**
   * Mobil AI c sebagai pesaing di simpul n: mendekati simpul yang sama (approaching; di dalam zona kalau sudah
   * lewat garis berhentinya; bukan pesaing kalau heldOff), atau sudah melewatinya dan masih di lintasan beloknya.
   * crosses: sisa lintasannya menyentuh lintasan belok n. @returns {{rival, d}|null}
   */
  #aiRival(c, n) {
    const cst = this.#state.get(c)
    const base = { id: c.id, waitedS: c.waitedS, isPlayer: false, speed: c.v }
    const cn = c.next
    if (cn && sameNode(cn, n)) {
      const d = (cn.at - c.pos.s) * c.pos.dir
      const inside = committed(cn, d)
      if (!approaching(cn, d) || (!inside && heldOff(cst))) return null
      const crosses = crossesPath(n.corner, cn.corner)
      const rank = yieldRank(cst.road.info.kind)
      return { rival: { ...base, rank, approachH: cn.approachH, inside, turn: cn.turn, arm: cn.arm, crosses }, d }
    }
    const p = cst.corner
    if (!p || !sameNode(p, n)) return null
    const crosses = crossesPath(n.corner, p)
    return { rival: { ...base, rank: p.rank, approachH: p.approachH, inside: true, arm: p.arm, crosses }, d: 0 }
  }

  /**
   * Pemain ≤ nearM dari pusat simpul; di dalam zona kalau ≤ insideM (R12). Tanpa kelas, tidak menunggu. Di luar
   * zona ia bukan pesaing kalau mengikuti mobil ini dari belakang atau bergerak menjauhi simpul (M1).
   */
  #playerRival(car, n) {
    const p = this.#player
    const dist = p ? Math.hypot(p.x - n.x, p.z - n.z) : Infinity
    if (dist > YIELD.nearM) return null
    const inside = dist <= YIELD.insideM
    const behind = (p.x - car.x) * Math.sin(car.h) + (p.z - car.z) * Math.cos(car.h) < 0
    const follows = behind && Math.abs(wrapAngle(p.h - car.h)) < SAME_ARM_RAD
    const leaving = p.speed > YIELD.playerMoveMs && (p.x - n.x) * Math.sin(p.h) + (p.z - n.z) * Math.cos(p.h) > 0
    if (!inside && (follows || leaving)) return null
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
    const c = st.corner
    if (c) st.corner = c.past + ds >= c.rOut ? null : { ...c, past: c.past + ds }
    const s = car.pos.s + car.pos.dir * ds
    const { next } = car
    if (next && (s - next.at) * car.pos.dir >= 0 && this.#takeNext(car, st, next, Math.abs(s - next.at))) return
    const held = clamp(s, 0, st.road.length)
    if (held !== s) car.v = 0
    car.pos = { ...car.pos, s: held }
    this.#handover(car, st)
  }

  /**
   * Masuk ke jalan lanjutan `over` meter lewat simpul. Lintasan belok simpul ini dipegang sampai rOut m sesudah
   * simpul, beserta data pesaingnya (simpul, arah datang, kelas, lengan): selama itu mobil di dalam zona.
   */
  #takeNext(car, st, next, over) {
    const road = this.graph.road(next.tileKey, next.road)
    if (!road) return false
    const c = next.corner
    const rank = yieldRank(st.road.info.kind)
    const passing = { past: over, x: next.x, z: next.z, approachH: next.approachH, rank, arm: next.arm }
    st.corner = c && over < c.rOut ? { ...c, ...passing } : null
    car.pos = { tileKey: next.tileKey, road: next.road, dir: next.dir, s: clamp(next.s + next.dir * over, 0, road.length) }
    car.next = null
    car.cruise = cruiseFor(road)
    st.road = road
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

  /**
   * Lintasan belok yang sedang ditempuh dan bagiannya f: simpul depan sejak rIn m sebelumnya, atau simpul
   * terakhir sampai rOut m sesudahnya. @returns {{corner: Corner, f: number}|null}
   */
  #activeCorner(car, st) {
    const c = car.next?.corner
    const d = c ? (car.next.at - car.pos.s) * car.pos.dir : Infinity
    if (c && d <= c.rIn) return { corner: c, f: cornerF(c, Math.max(0, d)) }
    return st.corner ? { corner: st.corner, f: cornerF(st.corner, 0, st.corner.past) } : null
  }

  /** Pose mobil: lintasan belok atau lajur, lalu y, pitch, roll dari tanah. */
  #place(car) {
    const st = this.#state.get(car)
    const active = this.#activeCorner(car, st)
    const pose = active ? poseAlong(active.corner.path, active.f) : lanePoint(st.road, car.pos.s, car.pos.dir)
    car.x = pose.x
    car.z = pose.z
    car.h = pose.h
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
