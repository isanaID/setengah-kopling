// Drivetrain: mesin, kopling, gigi manual, kecepatan maju, dan antrean event.
// Hanya import modul lokal (tanpa dependensi), supaya sama-sama jalan di Node (test) dan
// browser (<script type="module">).
import { torqueAt } from './engine-curve.js'
import { stepAutoPedal } from './auto-clutch.js'

export { TORQUE_CURVE, torqueAt } from './engine-curve.js'

/** Sub-step fisika tetap (detik). step() memecah dt jadi potongan sebesar ini. */
export const DT_SUB = 1 / 240

/** Konstanta kendaraan dan mesin. Beku: ubah di sini, bukan dari luar. */
export const PARAMS = Object.freeze({
  mass: 1100, // kg
  wheelRadius: 0.3, // m
  ratios: Object.freeze({ 1: 3.5, 2: 1.9, 3: 1.3, 4: 1.0, 5: 0.8, 6: 0.68, R: 3.3 }),
  finalDrive: 4.1,
  idleRpm: 800,
  stallRpm: 450,
  redlineRpm: 6500,
  biteStart: 0.45, // langkah lepas pedal (0 = diinjak penuh) tempat kopling mulai menggigit: di atas, seperti mobil asli
  biteEnd: 0.85, // langkah lepas pedal tempat kopling menggigit penuh (zona 40%: pedal G29 pendek dan bergetar)
  clutchMaxTorque: 250, // Nm
  brakeDecel: 8.5, // m/s^2
  handbrakeDecel: 6, // m/s^2
  engineInertia: 0.27, // kg m^2, mesin + roda gila
  grindEngage: 0.1, // engage di bawah ini = kopling "cukup terinjak" untuk masuk gigi
  reverseMaxSpeed: 0.5, // m/s, R hanya boleh kalau |v| di bawah ini
  startPedalMin: 0.9, // pedal minimum untuk start di luar netral
  // --- fisika (Task 2) ---
  // kapasitas = clutchMaxTorque * engage^exp; >1 = progresif (sapuan: >1 memperburuk merayap)
  clutchCapExp: 1,
  idleGovGain: 40, // Nm per rad/s di bawah idle; DT_SUB*gain/engineInertia = 0.62 (< 1, stabil)
  idleGovFadeStartRpm: 440, // di bawah rpm ini pengatur idle tidak membuka gas
  idleGovFadeEndRpm: 460, // di atas rpm ini pengatur idle boleh membuka gas penuh
  engineFrictionBase: 6, // Nm, friksi mesin konstan
  engineFrictionPerRadS: 0.05, // Nm per rad/s, friksi mesin yang naik dengan putaran
  rollingResist: 0.18, // m/s^2, sama dengan kode lama
  airDrag: 0.00045, // 1/m, perlambatan = airDrag * v^2 (kode lama)
  surfaceDragFactor: 0.25, // perlambatan = surfaceDrag * |v| * faktor ini (kode lama)
  gravity: 9.81, // m/s^2
  // --- rayapan mesin mati (kompresi bocor) ---
  // Mesin mati di gigi, kopling dilepas, tanpa rem: kompresi menahan mobil, tapi bocor sedikit,
  // jadi di tanjakan curam mobil merayap mundur pelan. Laju = gain * (sin kemiringan - ambang):
  // 8% = 0, 12% ~ 1,7 cm/s, 18% ~ 5 cm/s.
  stallCreepSinMin: 0.09, // sin kemiringan; di bawah ini kompresi menahan penuh (~9%)
  stallCreepGain: 0.575, // m/s per satuan sin di atas ambang
  // --- kopling otomatis (Task 3; pemain tanpa pedal, clutch === null) ---
  autoShiftHoldS: 0.3, // s, kopling terlepas penuh sesudah ganti gigi berhasil
  autoRpmFloor: 1100, // rpm; di bawah ini pedal otomatis diinjak, di atasnya dilepas
  autoReleaseRate: 2.4, // pedal/s saat melepas (menyambung); 0,17 s melintasi zona gigit 0,4, sama seperti dulu (1,2 di zona 0,2)
  autoPressRate: 6, // pedal/s saat menginjak (memutus), lebih cepat supaya mesin tak mati (3 di zona 0,2)
  autoLookaheadS: 0.15, // s; rpm yang sedang turun diproyeksikan sejauh ini sebelum dibandingkan ke ambang
})

const GEAR_ORDER = Object.freeze(['R', 'N', 1, 2, 3, 4, 5, 6])
const RAD_S_PER_RPM = (2 * Math.PI) / 60

/**
 * Pedal kopling: angka 0 (lepas) .. 1 (injak penuh), atau null = kopling otomatis.
 * @param {unknown} pedal
 */
function assertPedal(pedal) {
  if (pedal === null) return
  if (typeof pedal !== 'number' || !Number.isFinite(pedal)) {
    throw new TypeError(`pedal harus angka hingga atau null, dapat: ${String(pedal)}`)
  }
}

const clamp01 = (x) => Math.min(1, Math.max(0, x))

/** Konfigurasi pengendali otomatis. minPedal = ujung zona gigit (engage sudah 1 di sini). */
const AUTO_CLUTCH = Object.freeze({
  rpmFloor: PARAMS.autoRpmFloor,
  lookaheadS: PARAMS.autoLookaheadS,
  releaseRate: PARAMS.autoReleaseRate,
  pressRate: PARAMS.autoPressRate,
  minPedal: 1 - PARAMS.biteEnd,
})

/**
 * Laju rayapan mundur (m/s, >= 0) mobil yang ditahan kompresi mesin mati di kemiringan `slope` rad.
 * @param {number} slope
 */
export function stallCreepSpeed(slope) {
  return PARAMS.stallCreepGain * Math.max(0, Math.abs(Math.sin(slope)) - PARAMS.stallCreepSinMin)
}

function smoothstep01(x) {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}

/**
 * Seberapa kuat kopling menggigit.
 * @param {number} pedal 0 (lepas) .. 1 (injak penuh); di luar rentang dijepit
 * @returns {number} 0 (terlepas) .. 1 (menggigit penuh)
 */
export function clutchEngage(pedal) {
  assertPedal(pedal)
  if (pedal === null) throw new TypeError('pedal harus angka, bukan null')
  const travel = 1 - pedal
  const width = PARAMS.biteEnd - PARAMS.biteStart
  return smoothstep01((travel - PARAMS.biteStart) / width)
}

/** Kopling cukup terinjak untuk masuk gigi? `null` (otomatis) selalu cukup. */
function clutchIsDown(pedal) {
  return pedal === null || clutchEngage(pedal) < PARAMS.grindEngage
}

/** Torsi maksimum yang bisa dilewatkan kopling (Nm) pada engage 0..1, progresif. */
function clutchCapacity(engage) {
  return PARAMS.clutchMaxTorque * engage ** PARAMS.clutchCapExp
}

/** Bukaan gas maksimum pengatur idle pada rpm ini: 0 di bawah fade start, 1 di atas fade end. */
function idleGovMaxThrottle(rpm) {
  const { idleGovFadeStartRpm: lo, idleGovFadeEndRpm: hi } = PARAMS
  return clamp01((rpm - lo) / (hi - lo))
}

/**
 * Bukaan gas efektif (0..1) dari posisi pedal gas (0..1). Progresif seperti katup gas nyata:
 * sedikit injakan sudah memberi torsi yang berarti di rpm rendah (pedal 20% = 45%), jadi gas
 * benar-benar membantu menahan mesin saat setengah kopling.
 * @param {number} pedal
 */
export function throttleOpening(pedal) {
  return Math.sqrt(clamp01(pedal))
}

/** Besar friksi mesin (Nm, selalu >= 0) pada putaran omega. */
function engineFriction(omega) {
  return PARAMS.engineFrictionBase + PARAMS.engineFrictionPerRadS * Math.abs(omega)
}

/** Perbandingan putaran mesin per putaran roda, bertanda (R negatif), 0 di N. */
function signedRatio(gear) {
  if (gear === 'N') return 0
  const k = PARAMS.ratios[gear] * PARAMS.finalDrive
  return gear === 'R' ? -k : k
}

/**
 * Integrasi satu langkah dengan gaya penggerak dan gaya disipatif (gesek, rem, hambatan).
 * Gaya disipatif melawan gerak dan tidak pernah membalik arah: kalau cukup kuat, hasilnya
 * tepat 0 (gesek statis), jadi rem menahan mobil diam tanpa bergeser.
 * @param {number} x kecepatan sekarang
 * @param {number} drive percepatan penggerak (bertanda)
 * @param {number} diss besar perlambatan disipatif (>= 0)
 * @param {number} h langkah waktu
 */
function integrateDissipative(x, drive, diss, h) {
  const free = x + drive * h
  const loss = diss * h
  if (Math.abs(free) <= loss) return 0
  return free - Math.sign(free) * loss
}

function assertFiniteNumber(name, value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} harus angka hingga, dapat: ${String(value)}`)
  }
}

/** Validasi input step() lalu ubah ke bentuk yang dipakai sub-step. */
function readControls(inp) {
  if (inp === null || typeof inp !== 'object') throw new TypeError('inp harus objek')
  assertFiniteNumber('inp.throttle', inp.throttle)
  assertFiniteNumber('inp.brake', inp.brake)
  assertFiniteNumber('inp.v', inp.v)
  const slope = inp.slope ?? 0
  const surfaceDrag = inp.surfaceDrag ?? 0
  assertFiniteNumber('inp.slope', slope)
  assertFiniteNumber('inp.surfaceDrag', surfaceDrag)
  assertPedal(inp.clutch)
  return {
    throttle: clamp01(inp.throttle),
    brake: clamp01(inp.brake),
    handbrake: Boolean(inp.handbrake),
    slope,
    surfaceDrag: Math.max(0, surfaceDrag),
  }
}

/** Perlambatan disipatif mobil (m/s^2, >= 0): rem, rem tangan, rolling, drag udara, permukaan. */
function carDissipation(c, v) {
  const speed = Math.abs(v)
  return (
    c.brake * PARAMS.brakeDecel +
    (c.handbrake ? PARAMS.handbrakeDecel : 0) +
    PARAMS.rollingResist +
    PARAMS.airDrag * speed * speed +
    c.surfaceDrag * speed * PARAMS.surfaceDragFactor
  )
}

/** Paling banyak sub-step per panggilan step(); sisa waktu di atasnya dibuang (anti spiral). */
const MAX_SUBSTEPS_PER_CALL = 60
/** Toleransi float supaya 1/60 s selalu jadi tepat 4 sub-step. */
const ACC_EPS = 1e-9

/**
 * Mesin, kopling, dan kotak gigi manual satu mobil.
 *
 * Field publik (boleh dibaca dan di-set dari luar, mis. tabrakan mengubah `v`):
 * @property {boolean} engineOn mesin hidup?
 * @property {number} omegaE kecepatan sudut mesin, rad/s (rpm = omegaE * 60 / 2pi)
 * @property {'N'|1|2|3|4|5|6|'R'} gear gigi terpasang
 * @property {number} v kecepatan mobil, m/s; positif = maju, negatif = mundur
 * @property {boolean} locked kopling terkunci (mesin dan roda satu inersia)?
 * @property {string[]} events antrean event: 'grind' | 'stall' | 'started' | 'startRefused';
 *   dikosongkan pemanggil lewat drainEvents()
 */
export class Drivetrain {
  #acc = 0 // sisa dt (detik) yang belum jadi sub-step
  #clutchEngage = 0 // engage kopling efektif dari step() terakhir
  #tcSign = 0 // arah torsi kopling yang dibutuhkan saat kunci terakhir lepas
  #creeping = false // sub-step sebelumnya berakhir merayap mundur di #holdAtRest
  #autoPedal = 1 // pedal kopling virtual mode otomatis (0 lepas .. 1 injak)
  #autoHold = 0 // sisa jeda ganti gigi mode otomatis (detik)
  #autoPrevRpm = 0 // rpm pada panggilan step sebelumnya, untuk laju turun rpm

  constructor() {
    this.reset()
  }

  /** Mesin hidup di idle, gigi N, diam, tanpa event. */
  reset() {
    this.engineOn = true
    this.omegaE = PARAMS.idleRpm * RAD_S_PER_RPM
    this.gear = 'N'
    this.v = 0
    this.locked = false
    this.events = []
    this.#acc = 0
    this.#clutchEngage = 0
    this.#tcSign = 0
    this.#creeping = false
    this.#autoPedal = 1
    this.#autoHold = 0
    this.#autoPrevRpm = PARAMS.idleRpm
  }

  /** Putaran mesin (rpm). */
  get rpm() {
    return (this.omegaE * 60) / (2 * Math.PI)
  }

  /**
   * Engage kopling efektif dari step() terakhir: 0 (terlepas) .. 1 (menggigit penuh).
   * Tidak bergantung gigi; di N kopling boleh menggigit tapi tidak menyambung ke roda.
   * @returns {number}
   */
  get engage() {
    return this.#clutchEngage
  }

  /**
   * Maju satu frame fisika: mesin, kopling, dan kecepatan maju.
   * `dt` dipecah jadi sub-step DT_SUB; sisanya dibawa ke panggilan berikut.
   * @param {number} dt detik, >= 0
   * @param {{ throttle: number, brake: number, clutch: number|null, handbrake: boolean,
   *   v: number, slope?: number, surfaceDrag?: number }} inp
   *   throttle/brake 0..1; clutch = pedal 0 (lepas) .. 1 (injak penuh), null = kopling
   *   otomatis (per panggilan): terlepas autoShiftHoldS sesudah ganti gigi berhasil, lalu
   *   pedal virtual melepas bila rpm > autoRpmFloor dan menginjak bila di bawahnya;
   *   v = kecepatan dari luar (m/s), menimpa this.v supaya tabrakan ikut terhitung;
   *   slope rad (+ = menanjak)
   * @returns {number} v baru (m/s)
   */
  step(dt, inp) {
    assertFiniteNumber('dt', dt)
    if (dt < 0) throw new RangeError(`dt tidak boleh negatif, dapat: ${dt}`)
    const c = readControls(inp)
    this.v = inp.v
    this.#clutchEngage = clutchEngage(this.#pedalFor(inp.clutch, dt))
    this.#acc = Math.min(this.#acc + dt, MAX_SUBSTEPS_PER_CALL * DT_SUB)
    while (this.#acc >= DT_SUB - ACC_EPS) {
      this.#substep(DT_SUB, c)
      this.#acc -= DT_SUB
    }
    return this.v
  }

  /** Pedal efektif frame ini: angka pemanggil (manual), atau pedal virtual (otomatis). */
  #pedalFor(pedal, dt) {
    const rpm = this.rpm
    const rpmRate = dt > 0 ? (rpm - this.#autoPrevRpm) / dt : 0
    this.#autoPrevRpm = rpm
    if (pedal !== null) {
      this.#autoPedal = clamp01(pedal) // serah-terima mulus ke otomatis
      this.#autoHold = 0
      return pedal
    }
    if (this.#autoHold > 0) {
      this.#autoHold = Math.max(0, this.#autoHold - dt)
      this.#autoPedal = 1
      return 1
    }
    return this.#autoPedalStep(dt, rpm, rpmRate)
  }

  /** Pedal virtual satu langkah (logika di auto-clutch.js). */
  #autoPedalStep(dt, rpm, rpmRate) {
    this.#autoPedal = stepAutoPedal(this.#autoPedal, rpm, rpmRate, dt, AUTO_CLUTCH)
    return this.#autoPedal
  }

  #substep(h, c) {
    const q = signedRatio(this.gear) / PARAMS.wheelRadius // rad/s mesin per m/s mobil
    const cap = q === 0 ? 0 : clutchCapacity(this.#clutchEngage)
    const drive = this.#driveTorque(c.throttle)
    const wasCreeping = this.#creeping
    this.#creeping = false
    if (cap <= 0) this.locked = false
    if (this.locked && !this.#stepLocked(h, q, cap, drive, c, wasCreeping)) this.locked = false
    if (!this.locked) this.#stepSlip(h, q, cap, drive, c)
    this.#checkStall()
  }

  /**
   * Torsi penggerak mesin (Nm, >= 0, belum dikurangi friksi) = kurva x gas efektif.
   * Gas efektif = max(gas pedal, gas pengatur idle). Pengatur idle adalah aktuator gas:
   * ia membuka gas secukupnya untuk menahan idle, paling banyak idleGovMaxThrottle(rpm),
   * jadi tidak pernah memberi lebih dari kurva gas penuh. Limiter memotong semua di redline.
   */
  #driveTorque(throttle) {
    if (!this.engineOn) return 0
    const rpm = this.rpm
    if (rpm >= PARAMS.redlineRpm) return 0
    const full = torqueAt(rpm)
    const idleError = PARAMS.idleRpm * RAD_S_PER_RPM - this.omegaE
    const wanted = engineFriction(this.omegaE) + PARAMS.idleGovGain * idleError
    const maxGov = idleGovMaxThrottle(rpm)
    const governor = full > 0 ? Math.min(Math.max(0, wanted / full), maxGov) : maxGov
    return full * Math.max(throttleOpening(throttle), governor)
  }

  /**
   * Kopling terkunci: mesin dan mobil satu inersia (dihitung di sisi mobil).
   * @returns {boolean} false kalau kunci harus lepas (tidak ada yang diubah)
   */
  #stepLocked(h, q, cap, drive, c, wasCreeping) {
    const { mass: m, engineInertia: je } = PARAMS
    const mEff = m + je * q * q
    const push = (drive * q - m * PARAMS.gravity * Math.sin(c.slope)) / mEff
    const engineLoss = engineFriction(this.omegaE) * Math.abs(q)
    const diss = (m * carDissipation(c, this.v) + engineLoss) / mEff
    const v = integrateDissipative(this.v, push, diss, h)
    const omega = v * q
    if (omega < 0 && this.#holdAtRest(q, cap, c, wasCreeping)) return true
    // Torsi yang harus dilewatkan kopling supaya mesin ikut sinkron.
    const friction = engineFriction(this.omegaE) * Math.sign(this.omegaE)
    const needed = drive - friction - (je * (omega - this.omegaE)) / h
    if (omega < 0 || Math.abs(needed) > cap) {
      this.#tcSign = Math.sign(needed)
      return false
    }
    this.v = v
    this.omegaE = omega
    return true
  }

  /**
   * Mobil hendak bergerak melawan arah gigi, jadi mesin akan berputar mundur. Mesin tidak bisa
   * berputar mundur (kompresi menahannya), jadi mesin dan mobil berhenti di 0, asal kopling
   * cukup kuat menahan gravitasi. Tanpa ini kunci lepas dan #stepSlip memakai kapasitas penuh
   * di selisih putaran 0, yang mendorong mobil naik tanjakan tiap kali kunci lepas.
   * Hanya berlaku kalau mobil berhenti di dalam sub-step ini. Mobil yang sudah bergerak
   * melawan gigi sejak awal (v diubah dari luar: pantulan tabrakan, atau gigi diganti sambil
   * mundur) dibiarkan slip seperti biasa, kecuali rayapan dari sub-step sebelumnya.
   * Mesin mati tanpa rem dan rem tangan: kompresi bocor, jadi mobil merayap mundur pelan
   * dengan laju stallCreepSpeed() alih-alih diam.
   * @returns {boolean} true kalau mobil ditahan (diam atau merayap; kunci tetap terpasang)
   */
  #holdAtRest(q, cap, c, wasCreeping) {
    if (this.v * q < 0 && !wasCreeping) return false
    // Selalu > 0 kalau sampai sini: hanya gravitasi yang bisa membalik arah mobil terkunci.
    const holdTorque = (PARAMS.mass * PARAMS.gravity * Math.sin(c.slope)) / q
    if (holdTorque < 0 || holdTorque > cap) return false
    const braked = c.brake > 0 || c.handbrake
    const creep = this.engineOn || braked ? 0 : stallCreepSpeed(c.slope)
    this.v = -Math.sign(q) * creep // melawan arah gigi, searah tarikan gravitasi
    this.omegaE = 0
    this.#creeping = creep > 0
    return true
  }

  /** Kopling slip atau terlepas: mesin dan mobil diintegrasikan terpisah. */
  #stepSlip(h, q, cap, drive, c) {
    const { mass: m, engineInertia: je } = PARAMS
    const slip = this.omegaE - this.v * q
    const tc = cap * (Math.sign(slip) || this.#tcSign)
    this.#tcSign = 0
    const fricDecel = engineFriction(this.omegaE) / je
    const omega = Math.max(0, integrateDissipative(this.omegaE, (drive - tc) / je, fricDecel, h))
    const push = (tc * q) / m - PARAMS.gravity * Math.sin(c.slope)
    const v = integrateDissipative(this.v, push, carDissipation(c, this.v), h)
    this.omegaE = omega
    this.v = v
    if (cap > 0) this.#tryLock(slip, q)
  }

  /**
   * Kunci kopling hanya kalau selisih putaran benar-benar berganti tanda selama sub-step ini
   * (kekekalan momentum). Selisih awal tepat 0 (kunci baru saja ditolak karena torsi melebihi
   * kapasitas) tidak dihitung, supaya kopling slip sampai mesin dan roda sungguh bertemu lagi.
   */
  #tryLock(slipBefore, q) {
    const slip = this.omegaE - this.v * q
    if (Math.sign(slip) * Math.sign(slipBefore) >= 0) return
    const je = PARAMS.engineInertia
    const jCar = PARAMS.mass / (q * q) // inersia mobil di sisi mesin
    const omega = (je * this.omegaE + jCar * this.v * q) / (je + jCar)
    if (omega < 0) return
    this.omegaE = omega
    this.v = omega / q
    this.locked = true
  }

  /** Mesin mati kalau rpm di bawah stallRpm saat gigi masuk dan kopling menggigit. */
  #checkStall() {
    if (!this.engineOn || this.gear === 'N' || this.#clutchEngage <= 0) return
    if (this.rpm >= PARAMS.stallRpm) return
    this.engineOn = false
    this.events.push('stall')
  }

  /**
   * Minta pindah gigi.
   * @param {'N'|1|2|3|4|5|6|'R'} g
   * @param {number|null} pedal posisi pedal kopling, null = kopling otomatis (tidak pernah grind)
   * @returns {boolean} true kalau gigi berpindah (atau sudah di gigi itu)
   */
  requestGear(g, pedal) {
    if (!GEAR_ORDER.includes(g)) throw new RangeError(`gigi tidak dikenal: ${String(g)}`)
    assertPedal(pedal)
    if (g === this.gear || g === 'N') return this.#engage(g, pedal)
    if (g === 'R' && Math.abs(this.v) >= PARAMS.reverseMaxSpeed) return this.#refuse(pedal)
    if (!clutchIsDown(pedal)) return this.#refuse(pedal)
    return this.#engage(g, pedal)
  }

  /** Naik satu gigi dalam urutan R, N, 1..6. @returns {boolean} */
  shiftUp(pedal) {
    return this.#shiftBy(1, pedal)
  }

  /** Turun satu gigi dalam urutan R, N, 1..6. @returns {boolean} */
  shiftDown(pedal) {
    return this.#shiftBy(-1, pedal)
  }

  /**
   * Hidupkan mesin. Di luar netral, kopling harus terinjak (pedal >= startPedalMin).
   * @param {number|null} pedal null = kopling otomatis
   * @returns {boolean} false kalau ditolak atau mesin sudah hidup
   */
  start(pedal) {
    assertPedal(pedal)
    if (this.engineOn) return false
    if (this.gear !== 'N' && pedal !== null && pedal < PARAMS.startPedalMin) {
      this.events.push('startRefused')
      return false
    }
    this.engineOn = true
    this.locked = false
    this.omegaE = PARAMS.idleRpm * RAD_S_PER_RPM
    this.events.push('started')
    return true
  }

  /** Ambil lalu kosongkan antrean event. @returns {string[]} */
  drainEvents() {
    const drained = this.events
    this.events = []
    return drained
  }

  #shiftBy(delta, pedal) {
    assertPedal(pedal)
    const next = GEAR_ORDER[GEAR_ORDER.indexOf(this.gear) + delta]
    if (next === undefined) return false
    return this.requestGear(next, pedal)
  }

  /** Pasang gigi. Pedal null (otomatis) dan gigi benar-benar berganti: mulai jeda kopling. */
  #engage(g, pedal) {
    if (pedal === null && g !== this.gear) this.#autoHold = PARAMS.autoShiftHoldS
    this.gear = g
    return true
  }

  /** Gigi ditolak. Kopling otomatis menolak tanpa suara; pedal manual menggertak (grind). */
  #refuse(pedal) {
    if (pedal !== null) this.events.push('grind')
    return false
  }
}
