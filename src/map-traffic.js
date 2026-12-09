// Mobil AI di jalan OSM (peta nyata 3, Task 3; spec §5.2, §5.4). Logika murni, tanpa three.js:
// tiap mobil memegang posisi pada satu jalan DriveGraph ({tileKey, road, dir, s}) dan menurunkan pose
// x, z, h, y, pitch, roll per frame; TrafficView (car-mesh.js) yang menggambarnya.
// - Lajur: seperempat lebar jalan ke kiri arah tempuh di jalan dua arah, garis tengah di jalan oneway
//   (lane-geometry.js). Di simpul mobil mengikuti lintasan belok (turn-path.js) dari lajur masuk di garis
//   berhentinya ke lajur keluar sejauh garis yang sama sesudah simpul, jadi belokan pendek tidak pernah menyapu
//   lajur seberang (fix 1, C1). R25: belokan simpul berikutnya tidak dimulai sebelum belokan ini selesai, dan
//   belokan ini berakhir paling jauh di tengah antara kedua simpul. RR-M2: di lintasan belok mobil maju sepanjang
//   busur yang terlihat, jadi kecepatan yang terlihat = v.
// - Simpul: lanjutan dipilih acak (rng suntikan) dari aiOptions saat simpul ≤ CHOOSE_M di depan: tanpa lengan
//   balik ke jalan asal (R5) dan tanpa potongan terlarang (ai-roads.js: R21 sempit, R22 tajam); tanpa lanjutan
//   lain mobil berhenti sebelum ujung.
// - Pindah petak lewat graph.handover; sesudahnya pilihan simpul ditanya ulang di petak pemiliknya.
// - Petak yang kehilangan indeksnya: mobil terus di data jalan yang dipegangnya lalu berhenti sebelum
//   ujungnya; tidak pernah galat.
// - Jaga jarak: kerucut traffic.js (FOLLOW) dengan pemain (arah apa pun) dan AI lain sebagai penghalang,
//   kecuali AI yang berpapasan di lajur seberang (R6). Di lintasan belok jaraknya diukur sepanjang rute; di lajur
//   lurus AI di jalan sekarang atau jalan lanjutan juga, dengan lateral dari pose lajur di s-nya (R28).
// - Memberi jalan (Task 4, spec §5.3): di simpul ≥ 3 lengan (R13) mobil bertanya rules.mustYield (bawaan
//   junction-yield.js) dan berhenti di garis kalau harus menunggu. Garis per lengan dari stop-line.js (R23):
//   moncong di luar badan jalan terlebar dan kotak mobil tidak tersentuh lintasan belok lengan lain. Lintasan
//   beloknya sendiri tidak lebih panjang dari rumus tertutup simpul itu (R29), juga di simpul 2 lengan. Mobil AI
//   bertanya dan dihitung pesaing sejak YIELD.nearM sebelum garisnya sampai berkomitmen: lewat garis, atau tidak
//   bisa lagi berhenti sebelum garis dengan rem penuh (R24); sesudahnya ia di dalam zona sampai lintasan beloknya
//   selesai. Mobil yang berhak jalan tetap menunggu di garis kalau lajur keluarnya
//   tidak lega (exitBlocked). Pesaing: mobil terdepan tiap lengan lain (lengan = way + arah, bukan sudut datang),
//   mobil di dalam zona beserta apakah lintasan beloknya memotong lintasan kita, dan pemain ≤ nearM dari pusat
//   simpul. Mobil yang diam karena kerucut atau menunggu ruang keluar bukan pesaing: ia tidak akan masuk.
//   Simpul dicocokkan lewat posisi sesi (≤ SAME_NODE_M), bukan nodeId yang per petak.
// Aturan memberi jalan dan muncul/hilang (Task 5) disuntikkan lewat `rules`. car.deadEnd (untuk rules.shouldDespawn):
// simpul dalam CHOOSE_M tanpa lanjutan (#choose null), atau #endPlan berhenti sebelum ujung jalan.
// Arah: maju = (sin h, cos h), kiri = (cos h, −sin h); turn + = belok kiri (drive-graph.js).
import { aiForbidden, aiOptions } from './ai-roads.js'
import { CAR } from './car.js'
import { YIELD, mustYield, yieldRank } from './junction-yield.js'
import { CONFLICT_HL, CONFLICT_HW, buildCorner, lanePoint, pointOn } from './lane-geometry.js'
import { lateStopM } from './late-stop.js'
import { END_STOP_M, closedStopM, stopLine } from './stop-line.js'
import { SEGMENTS, pathsTouch, poseAlong, poseTouchesPath, sampleIndex } from './turn-path.js'
import { scatter, shouldDespawn, spawnPoint } from './traffic-spawner.js'

/** Kecepatan jelajah per kelas jalan (m/s, usulan spec §5.2); kelas lain memakai default. */
export const CRUISE_MS = Object.freeze({
  primary: 13, secondary: 13, tertiary: 11, unclassified: 8, residential: 8, service: 5, living_street: 5, default: 8,
})
/** Kerucut jaga jarak, salinan nilai traffic.js:89: sejauh aheadM ke depan, |lateral| < halfWidthM. */
export const FOLLOW = Object.freeze({ aheadM: 25, halfWidthM: 2.2, stopGapM: 6.5 })

/** Percepatan, pengereman, dan gain jaga jarak, salinan traffic.js:89-93. */
const ACCEL_MS2 = 2.2
export const BRAKE_MS2 = -6.5
const FOLLOW_GAIN = 0.7
/** traffic.js:94: v menempel ke target kalau selisihnya di bawah ini (m/s). */
const SNAP_MS = 0.1
/** Target di bawah ini berarti berhenti; juga batas "diam" untuk stillS dan lampu rem (m/s). */
export const STOP_MS = 0.05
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
/** R6: AI yang arahnya berbeda lebih dari π − ini (rad, 30°) dan ada di kanan dianggap berpapasan. */
const ONCOMING_RAD = Math.PI / 6
/**
 * Kelonggaran garis berhenti (m) dalam aturan berkomitmen (committed, R24): mobil yang diam baru berkomitmen
 * sesudah lewat garis lebih dari ini, jadi yang berhenti di garis (bisa melewatinya beberapa mm) tetap di luar.
 */
const LINE_SLACK_M = 0.5
/** Dua salinan simpul (petak berbeda) dianggap simpul yang sama kalau sedekat ini di frame sesi (m). */
const SAME_NODE_M = 0.5
/** Pemain yang arahnya berbeda kurang dari ini (rad, 30°) dari mobil dan ada di belakangnya mengikutinya (M1). */
const SAME_ARM_RAD = Math.PI / 6
/** Mobil atau pemain di lajur keluar yang lebih lambat dari ini (m/s) memakan ruang keluar. */
const ROOM_MOVING_MS = 2
/**
 * Batas kerucut jaga jarak di bawah ini (m/s) = mobil tertahan mobil/pemain di depannya (followHeld). Bukan
 * STOP_MS: di belakang penghalang diam kerucut membiarkan mobil merayap 0,1–0,3 m/s.
 */
const FOLLOW_HELD_MS = 1
/** Bagian jalan (lurus, belokan) terbanyak yang dilewati dalam satu langkah #advance. */
const MAX_PIECES = 6
/** Lintasan belok sependek ini (m) dianggap tanpa panjang: skala jalan per busur 1. */
const MIN_ARC_M = 1e-6
/** Galat pembulatan (m) di batas bagian jalan: mobil yang kurang sejauh ini dari batas sudah sampai. */
const PIECE_EPS_M = 1e-9
/** Arah datang diambil dari segmen yang berakhir di simpul: titik sejauh ini sebelum simpul (m). */
const ARRIVAL_PROBE_M = 0.01
/** id pemain sebagai pesaing (id mobil AI mulai dari 1). */
const PLAYER_ID = -1

/** R21/R22 untuk spawner Task 5: potongan jalan yang tidak boleh dilalui mobil AI. */
export { aiForbidden } from './ai-roads.js'

/** Bawaan: memberi jalan (Task 4) dan muncul/hilang (Task 5, traffic-spawner.js). */
const DEFAULT_RULES = Object.freeze({ mustYield, spawnPoint, shouldDespawn, scatter })

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi)
export const cruiseFor = (rec) => (Object.hasOwn(CRUISE_MS, rec.info.kind) ? CRUISE_MS[rec.info.kind] : CRUISE_MS.default)
const turnSpeed = (turn, cruise) => Math.max(MIN_TURN_MS, cruise * (1 - Math.abs(turn) / Math.PI))
/** Kecepatan tertinggi yang masih bisa turun ke vAt dalam d meter dengan PLAN_DECEL_MS2. */
const approachSpeed = (vAt, d) => Math.sqrt(vAt * vAt + 2 * PLAN_DECEL_MS2 * Math.max(0, d))
/**
 * Berkomitmen (di dalam zona) di lanjutan n, d sebelum simpul, pada kecepatan v (R24): jarak ke garis berhenti
 * (ditambah LINE_SLACK_M) lebih pendek dari jarak rem penuh v²/(2·|BRAKE_MS2|), jadi mobil tidak bisa lagi berhenti
 * sebelum garis. Pada v = 0 sama dengan aturan lama: lewat garis lebih dari LINE_SLACK_M.
 */
const committed = (n, d, v) => d - n.stopM + LINE_SLACK_M < (v * v) / (2 * -BRAKE_MS2)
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
/** RR-M2: meter jalan per meter busur lintasan belok c, supaya kecepatan yang terlihat di busur = v. */
const roadPerArc = (c) => (c.path.length > MIN_ARC_M ? (c.rIn + c.rOut) / c.path.length : 1)
/**
 * Mobil yang tidak akan masuk simpang selama keadaannya begini, jadi bukan pesaing (I2): menunggu ruang keluar,
 * atau tertahan kerucut jaga jarak (mis. di belakang pemain yang diam di lengan).
 */
const heldOff = (st) => st.waitReason === 'room' || st.followHeld
/**
 * R34: simpul ≥ 3 lengan berikutnya N2 sesudah lanjutan o, menyusuri simpul 2 lengan (satu-satunya lanjutan aiOptions)
 * sampai lebih dari CHOOSE_M dari simpul o. stopM = garis N2 di lengan tempat mobil tiba (stopLine); rumus tertutup
 * kalau N2 di margin petak tetangga; paling jauh di simpul o (rumus tertutup tidak dijepit ke ruang jalan masuk). @returns {{gap: number, stopM: number}|null} gap = jarak jalan simpul o → N2 (m)
 */
function beyondNode(graph, o) {
  let pos = { tileKey: o.tileKey, road: o.road, dir: o.dir, s: o.s }
  let gap = 0
  for (;;) {
    const n = graph.nextNode(pos)
    if (!n) return null
    gap += (n.s - pos.s) * pos.dir
    if (gap > CHOOSE_M) return null
    const at = { ...pos, s: n.s }
    if (n.arms >= 3) {
      const margin = graph.world.tileKeyAt(n.x, n.z) !== pos.tileKey
      return { gap, stopM: Math.min(gap, margin ? closedStopM(graph, at, n.nodeId) : stopLine(graph, at, n)) }
    }
    const opts = aiOptions(graph, at, n.nodeId)
    if (opts.length !== 1) return null
    pos = { tileKey: opts[0].tileKey, road: opts[0].road, dir: opts[0].dir, s: opts[0].s }
  }
}
/**
 * R33: siklus tunggu antar dua simpul berdekatan. Pesaing c ada di lintasan keluarnya dari simpul tempat car menunggu
 * (cabang lintasan keluar #aiRival), c sendiri disuruh memberi jalan di simpul berikutnya, dan car dihitung pesaing c di
 * sana hanya lewat lintasan keluar car dari simpul itu. Tanpa pemutus keduanya menunggu selamanya (task-4-rereview-3.md
 * I1): pesaing di dalam zona selalu menang di mustYield, jadi pemecah deadlock 4 s tidak pernah berlaku.
 */
const inWaitCycle = (st, c, cst) =>
  cst.waitReason === 'yield' && c.next !== null && st.corner !== null && sameNode(st.corner, c.next)
/**
 * Lintasan belok lanjutan mobil a tidak menyentuh kotak mobil b (ukuran mobil, tanpa kelonggaran konflik: di
 * stuck7-base.log kedua kotak konflik menyentuh lintasan lawannya, jadi kelonggaran membuat siklus itu buntu).
 */
const pathClearOf = (a, b) => !!a.next?.corner && !poseTouchesPath(b, a.next.corner.path, CAR.length / 2, CAR.width / 2)
/**
 * R33: pemenang siklus tunggu: id terkecil di antara yang lintasannya bebas dari kotak yang lain; null kalau tidak ada
 * yang bebas (keduanya tetap menunggu, tidak dipaksa jalan).
 */
function cycleWinner(a, b) {
  const clear = [a, b].filter((m) => pathClearOf(m, m === a ? b : a))
  return clear.length === 0 ? null : clear.reduce((w, m) => (m.id < w.id ? m : w))
}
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

/** pathsTouch per pasangan lintasan; lintasan tidak berubah sesudah dibuat, jadi hasilnya bisa disimpan. */
const touchCache = new WeakMap()
function cachedTouch(a, b) {
  let row = touchCache.get(a)
  if (!row) touchCache.set(a, (row = new WeakMap()))
  if (!row.has(b)) row.set(b, pathsTouch(a, b, CONFLICT_HL, CONFLICT_HW))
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
 * R6 diukur dari garis lajur kita di s-nya (R28): AI yang berpapasan dan pusatnya lebih dari setengah lebar mobil
 * di kanan garis itu. Di lajur seberang ia 2·laneOffset ≥ CAR.width di kanan (R21: jalan dua arah ≥ 2 lebar mobil);
 * yang pusatnya di garis lajur kita berhadapan di lajur kita. Tanpa ambang ini tandanya ditentukan pembulatan.
 */
function isOncomingInOtherLane(lane, o, rx, rz) {
  const left = rx * Math.cos(lane.h) - rz * Math.sin(lane.h)
  return o.isAi && Math.cos(o.h - lane.h) < -Math.cos(ONCOMING_RAD) && left < -CAR.width / 2
}

/** Kerucut lurus traffic.js:84-90: jarak ke o sepanjang moncong; Infinity kalau di luar kerucut atau R6. */
function coneAhead(car, o) {
  const rx = o.x - car.x
  const rz = o.z - car.z
  const along = rx * Math.sin(car.h) + rz * Math.cos(car.h)
  const lat = Math.abs(rx * Math.cos(car.h) - rz * Math.sin(car.h))
  return along <= 0 || lat >= FOLLOW.halfWidthM || isOncomingOnRight(car, o, rx, rz) ? Infinity : along
}

/**
 * R28: jarak sepanjang jalan ke AI o yang berada di potongan rute kita: jalan sekarang di depan kita sampai simpul
 * lanjutan (span), lalu jalan lanjutan dari simpul. Lateral diukur dari pose lajur kita di s-nya, jadi tikungan dan
 * titik patah tidak membelokkan ukurannya. Jaraknya tidak lebih dari jarak lurus antar pusat mobil: di lajur sisi
 * dalam tikungan 78° jalan 6,5 m jarak s garis tengah 6,7 m hanya ±4 m di lajur, dan kotaknya bersentuhan; pusat
 * yang ≥ stopGapM terpisah tidak bisa bersentuhan (jumlah jari-jari luar kedua kotak 4,66 m).
 * Infinity kalau o di belakang kita di jalan ini, di luar lajur kita, atau berpapasan (R6); undefined kalau o
 * tidak di potongan rute (kerucut lurus yang menilai).
 * @param {Array<{own: boolean, rec: object, tileKey: string, road: number, dir: 1|-1, s: number, from: number,
 *   span: number}>} legs jalan sekarang (own, dari s mobil) lalu jalan lanjutan (dari s simpul, from m di depan)
 */
function laneRouteAhead(car, legs, o) {
  const p = o.pos
  for (const leg of legs) {
    if (p.tileKey !== leg.tileKey || p.road !== leg.road) continue
    const past = (p.s - leg.s) * leg.dir
    if (past > leg.span) continue
    if (past <= 0) {
      if (leg.own) return Infinity
      continue
    }
    const lp = lanePoint(leg.rec, p.s, leg.dir)
    const rx = o.x - lp.x
    const rz = o.z - lp.z
    const lat = Math.abs(rx * Math.cos(lp.h) - rz * Math.sin(lp.h))
    if (lat >= FOLLOW.halfWidthM || isOncomingInOtherLane(lp, o, rx, rz)) return Infinity
    return Math.min(leg.from + past, Math.hypot(o.x - car.x, o.z - car.z))
  }
  return undefined
}

/**
 * Batas kecepatan jaga jarak (traffic.js:84-90). Pemain selalu penghalang, juga saat melawan arah (spec §5.2);
 * AI juga, kecuali yang berpapasan di lajur seberang (R6). AI di potongan rute diukur sepanjang jalan (R28),
 * sisanya (mobil melintas, pemain, AI di luar rute) dengan kerucut lurus.
 */
function followLimit(car, obstacles, legs) {
  let limit = Infinity
  for (const o of obstacles) {
    if (o.ref === car) continue
    const onRoute = o.isAi ? laneRouteAhead(car, legs, o) : undefined
    const ahead = onRoute === undefined ? coneAhead(car, o) : onRoute
    if (ahead >= FOLLOW.aheadM) continue
    limit = Math.min(limit, Math.max(0, (ahead - FOLLOW.stopGapM) * FOLLOW_GAIN))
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
 *   next: MapNext|null, stillS: number, waitedS: number, deadEnd: boolean}} MapCar
 * @typedef {{heightAt: Function, pitchAt: Function, rollAt: Function, contactLift: Function}} Ground
 */

export class MapTraffic {
  /**
   * Per mobil: DriveRoad yang dipegang (road), lintasan belok simpul terakhir yang belum selesai (corner, dengan
   * past = m sesudah simpul), alasan menunggu di garis (waitReason 'yield'|'room'|null), followHeld, dan goAt =
   * lanjutan (car.next) tempat ia terakhir bertanya dan dijawab jalan (R30).
   */
  #state = new WeakMap()
  #nextId = 1
  /** Pemain dan penghalang frame ini, untuk pesaing dan ruang keluar di simpang. */
  #player = null
  #obstacles = []

  /**
   * @param {{graph: import('./drive-graph.js').DriveGraph, ground: Ground, rules?: object, rng?: () => number}} opts
   *   rules: {mustYield, spawnPoint, shouldDespawn, scatter} (Task 4, Task 5); bawaan dari junction-yield.js dan traffic-spawner.js.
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
      lamps: { braking: false, left: false, right: false }, next: null, stillS: 0, waitedS: 0, deadEnd: false,
    }
    this.#state.set(car, { road, corner: null, waitReason: null, followHeld: false, goAt: null, lateStop: null })
    this.#place(car)
    this.cars.push(car)
    return car
  }

  /**
   * @param {number} dt
   * @param {{x: number, z: number, h: number, speed: number}} player
   * @param {{x: number, z: number, h: number, halfRad?: number}} view pose kamera (halfRad: setengah sudut horizontal layar), untuk aturan muncul/hilang
   */
  update(dt, player, view) {
    this.time += dt
    this.#player = player
    const obstacles = this.cars.map((c) => ({ x: c.x, z: c.z, h: c.h, speed: c.v, ref: c, isAi: true, pos: c.pos }))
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
    const follow = active ? cornerFollowLimit(car, active, obstacles) : followLimit(car, obstacles, this.#routeLegs(car, st, plan.d))
    st.followHeld = follow < FOLLOW_HELD_MS
    const acc = this.#accelerate(car, Math.min(plan.target, follow), dt)
    this.#advance(car, st, car.v * dt)
    this.#place(car)
    this.#setLamps(car, acc, plan)
    car.stillS = car.v < STOP_MS ? car.stillS + dt : 0
    car.waitedS = nextWaited(car, plan.wait, dt)
  }

  /**
   * R28: potongan rute untuk jaga jarak sepanjang jalan: jalan sekarang sampai simpul di depan (dNode, Infinity
   * tanpa simpul), lalu jalan lanjutan yang sudah dipilih, dari simpul.
   */
  #routeLegs(car, st, dNode) {
    const own = { own: true, rec: st.road, ...car.pos, from: 0, span: dNode }
    const n = car.next
    const rec = n && this.graph.road(n.tileKey, n.road)
    if (!rec) return [own]
    return [own, { own: false, rec, tileKey: n.tileKey, road: n.road, dir: n.dir, s: n.s, from: dNode, span: Infinity }]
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
    car.deadEnd = d <= CHOOSE_M && car.next === null
    const reason = this.#mustWait(car, st, d)
    st.waitReason = reason === 'go' ? null : reason
    const wait = reason === null ? null : reason !== 'go'
    // Kurva berhenti kalau harus memberi jalan, atau kalau pilihan sudah dibuat dan tidak ada lanjutan;
    // simpul yang masih lebih jauh dari CHOOSE_M belum dipilih, jadi mobil tetap jelajah (tanpa rem sesaat
    // di jalan 13 m/s).
    // RR-M2: kecepatan belok dicapai di awal lintasan belok, rIn sebelum simpul.
    // R35: late yang disuruh memberi jalan mengerem penuh ke st.lateStop (tanpa menambah kecepatan), bukan ke garis.
    const lateLimit = st.lateStop === null ? Infinity : Math.min(car.v, Math.sqrt(2 * -BRAKE_MS2 * Math.max(0, st.lateStop)))
    const limit = car.next && !wait
      ? approachSpeed(turnSpeed(car.next.turn, car.cruise), d - (car.next.corner?.rIn ?? 0))
      : lateLimit < Infinity ? lateLimit : d > CHOOSE_M ? Infinity : approachSpeed(0, d - (wait ? car.next.stopM : END_STOP_M))
    // R34: simpul ≥ 3 lengan sesudah lanjutan yang dipilih (beyondNode) dalam CHOOSE_M: tiba di garisnya belum
    // berkomitmen. + LINE_SLACK_M: garis N2 bisa tepat di simpul ini (stopLine dijepit ke ruang jalan masuk), dan
    // kurva ke 0 di sana menghentikan mobil sebelum simpul ini selamanya; di garis ia masih ±1,7 m/s, belum late.
    const far = car.next?.beyond
    const toFar = far ? d + far.gap : Infinity
    const farLimit = toFar <= CHOOSE_M ? approachSpeed(0, toFar - far.stopM + LINE_SLACK_M) : Infinity
    return { target: Math.min(car.cruise, limit, farLimit), d, wait }
  }

  /** Opsi acak dari aiOptions di simpul itu (R5, R21, R22); null kalau tidak ada lanjutan. */
  #choose(car, st, node) {
    const opts = aiOptions(this.graph, car.pos, node.nodeId)
    if (opts.length === 0) return null
    const o = opts[Math.min(opts.length - 1, Math.floor(this.rng() * opts.length))]
    const ahead = pointOn(st.road, node.s - car.pos.dir * ARRIVAL_PROBE_M)
    const approachH = wrapAngle(ahead.h + (car.pos.dir === -1 ? Math.PI : 0))
    const stopM = stopLine(this.graph, car.pos, node)
    const d = (node.s - car.pos.s) * car.pos.dir
    // R29: menunggu di garis R23, tetapi lintasan beloknya tidak lebih panjang dari rumus tertutup di kedua sisi;
    // antara garis dan awal lintasan mobil di pose lajurnya. R25: lintasan ini dimulai paling awal di ujung
    // lintasan belok simpul sebelumnya yang masih ditempuh.
    const reach = closedStopM(this.graph, car.pos, node.nodeId)
    const busy = st.corner ? st.corner.rOut - st.corner.past : 0
    const rIn = clamp(Math.min(reach, d - busy), 0, reach)
    const corner = buildCorner(this.graph, { rec: st.road, dir: car.pos.dir }, { ...o, at: node.s }, rIn, reach)
    const arm = armOf(st.road, car.pos.dir)
    const beyond = beyondNode(this.graph, o)
    return { ...o, nodeId: node.nodeId, at: node.s, x: node.x, z: node.z, arms: node.arms, approachH, stopM, arm, corner, beyond }
  }

  /**
   * rules.mustYield di simpang ≥ 3 lengan (R13), dari YIELD.nearM sebelum garis berhenti sampai berkomitmen;
   * yang tidak perlu memberi jalan masih menunggu ruang di lajur keluarnya. R30: berkomitmen (R24) hanya membebaskan
   * mobil yang sudah bertanya di simpul ini dan dijawab jalan (st.goAt); yang berkomitmen tanpa itu (late) tetap
   * bertanya, dan kalau harus menunggu #nodePlan mengerem penuh: ia berhenti di mana ia bisa, mungkin lewat garis.
   * @returns {'yield'|'room'|'go'|null} null di luar zona tanya (tanpa lanjutan, < 3 lengan, terlalu jauh,
   *   berkomitmen sesudah dijawab jalan)
   */
  #mustWait(car, st, d) {
    st.lateStop = null
    const n = car.next
    if (!n || n.arms < 3 || !approaching(n, d)) return null
    const late = committed(n, d, car.v)
    if (late && st.goAt === n) return null
    const rank = yieldRank(st.road.info.kind)
    const me = { id: car.id, rank, approachH: n.approachH, inside: false, waitedS: car.waitedS, turn: n.turn, arm: n.arm, late }
    const found = this.cars.filter((c) => c !== car).map((c) => this.#aiRival(c, n, car, st)).filter(Boolean)
    const rivals = frontPerArm(me, found)
    const player = this.#playerRival(car, n)
    const all = player ? [...rivals, player] : rivals
    if (this.rules.mustYield(me, all)) {
      if (late) st.lateStop = this.#lateStop(car, st, d, all, found)
      return 'yield'
    }
    if (exitBlocked(n.corner, this.#obstacles, car)) return 'room'
    st.goAt = n
    return 'go'
  }

  /**
   * Mobil AI c sebagai pesaing di simpul n: mendekati simpul yang sama (approaching; di dalam zona kalau sudah
   * lewat garis berhentinya; bukan pesaing kalau heldOff), atau sudah melewatinya dan masih di lintasan beloknya.
   * crosses: sisa lintasannya menyentuh lintasan belok n. R33: pesaing di lintasan keluarnya yang kalah dari car di
   * siklus tunggu (cycleWinner) bukan pesaing. @returns {{rival, d, path}|null} path: lintasan belok c di n, atau null
   */
  #aiRival(c, n, car, st) {
    const cst = this.#state.get(c)
    const base = { id: c.id, waitedS: c.waitedS, isPlayer: false, speed: c.v }
    const cn = c.next
    if (cn && sameNode(cn, n)) {
      const d = (cn.at - c.pos.s) * c.pos.dir
      // R30: berkomitmen = di dalam zona, juga kalau ia belum pernah bertanya (late). committed menyiratkan
      // approaching selama v²/13 < nearM + 0,5, yaitu sampai ±14 m/s; jelajah tercepat 13 m/s.
      const inside = committed(cn, d, c.v)
      if (!approaching(cn, d) || (!inside && heldOff(cst))) return null
      const crosses = crossesPath(n.corner, cn.corner)
      const rank = yieldRank(cst.road.info.kind)
      const late = inside && cst.goAt !== cn
      return { rival: { ...base, rank, approachH: cn.approachH, inside, late, turn: cn.turn, arm: cn.arm, crosses }, d, path: cn.corner?.path ?? null }
    }
    const p = cst.corner
    if (!p || !sameNode(p, n)) return null
    if (inWaitCycle(st, c, cst) && cycleWinner(car, c) === car) return null
    const crosses = crossesPath(n.corner, p)
    return { rival: { ...base, rank: p.rank, approachH: p.approachH, inside: true, arm: p.arm, crosses }, d: 0, path: p.path }
  }

  /**
   * R35: jarak ke titik berhenti mobil late yang disuruh memberi jalan (lateStopM) terhadap lintasan pesaing di dalam
   * zona yang ia tunggu (aturan late junction-yield.js: kecuali late ber-id lebih besar). null = rem secepatnya
   * seperti sebelumnya: pesaing tanpa lintasan (pemain, atau lintasan belok tidak dibangun) atau mobil tanpa lintasan.
   */
  #lateStop(car, st, d, rivals, found) {
    const paths = []
    for (const r of rivals.filter((q) => q.inside && !(q.late && q.id > car.id))) {
      const path = found.find((f) => f.rival === r)?.path
      if (!path) return null
      paths.push(path)
    }
    if (paths.length === 0 || !car.next.corner) return null
    return lateStopM(st.road, car.pos, d, car.next.corner, paths)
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
    car.deadEnd = d <= CHOOSE_M && !(live && this.#continuesPast(car, end))
    if (!car.deadEnd) return { target: car.cruise, d: Infinity }
    return { target: Math.min(car.cruise, approachSpeed(0, d - END_STOP_M)), d: Infinity }
  }

  /**
   * Ujung jalan ini ada di petak tetangga yang terindeks dan punya pasangan way-nya, dan potongan di sana tidak
   * terlarang (R32: pindah ke potongan terlarang sama dengan ujung buntu).
   */
  #continuesPast(car, endS) {
    const next = this.graph.handover({ ...car.pos, s: endS })
    return next !== null && next.tileKey !== car.pos.tileKey && !aiForbidden(this.graph, next)
  }

  /** Percepatan traffic.js:93-94, tanpa mengerem saat target sudah tercapai. @returns {number} acc */
  #accelerate(car, target, dt) {
    const goal = target < STOP_MS ? 0 : target
    const acc = goal > car.v ? ACCEL_MS2 : goal < car.v ? BRAKE_MS2 : 0
    car.v = Math.max(0, car.v + acc * dt)
    if (Math.abs(goal - car.v) < SNAP_MS) car.v = goal
    return acc
  }

  /**
   * Maju sejauh arc meter yang terlihat (RR-M2): di lintasan belok satu meter busur = roadPerArc meter jalan, di
   * lajur lurus 1. Langkahnya dipotong di batas tiap bagian (awal belokan, simpul, ujung belokan).
   */
  #advance(car, st, arc) {
    let left = arc
    for (let i = 0; i < MAX_PIECES && left > 0 && car.v > 0; i++) {
      const { scale, room } = this.#piece(car, st)
      const ds = Math.min(left * scale, room)
      this.#advanceRoad(car, st, ds)
      left -= ds / scale
    }
  }

  /**
   * Bagian jalan tempat mobil berada: skala meter jalan per meter busur dan sisa meter jalan sampai batasnya.
   * Urutannya sama dengan #activeCorner: belokan simpul depan, belokan simpul terakhir, lalu lajur lurus.
   */
  #piece(car, st) {
    const c = car.next?.corner
    const d = c ? (car.next.at - car.pos.s) * car.pos.dir : Infinity
    if (c && d <= c.rIn + PIECE_EPS_M) return { scale: roadPerArc(c), room: Math.max(0, d) }
    if (st.corner) return { scale: roadPerArc(st.corner), room: st.corner.rOut - st.corner.past }
    return { scale: 1, room: c ? d - c.rIn : Infinity }
  }

  /** Maju ds meter jalan: ambil lanjutan di simpul, jepit ke [0, length], lalu pindah petak kalau perlu. */
  #advanceRoad(car, st, ds) {
    const c = st.corner
    if (c) st.corner = c.past + ds >= c.rOut - PIECE_EPS_M ? null : { ...c, past: c.past + ds }
    const s = car.pos.s + car.pos.dir * ds
    const { next } = car
    const over = next ? (s - next.at) * car.pos.dir : -Infinity
    if (over >= -PIECE_EPS_M && this.#takeNext(car, st, next, Math.max(0, over))) return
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

  /**
   * graph.handover: titik garis tengah sudah di petak tetangga → lanjut di way yang sama di sana, kecuali potongan
   * di sana terlarang (R32): mobil tetap di margin petak ini dan #endPlan menghentikannya sebelum ujungnya.
   */
  #handover(car, st) {
    const pos = this.graph.handover(car.pos)
    if (!pos || pos.tileKey === car.pos.tileKey || aiForbidden(this.graph, pos)) return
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
