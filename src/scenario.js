// Scenarios and the driving examiner (UK rules: keep left, give way to the right, circulate clockwise).
import { ARMS, GEO, roadQuery, angDiff, wrapAngle, exitNumber } from './world.js';
import { HILL_START } from './hills.js';

export const SCENARIOS = [
  { id: 'rb-left', title: 'Bundaran: belok kiri', sub: 'Exit pertama. Sein kiri saat mendekat, tetap di lajur kiri.', from: 1, to: 2, traffic: 6 },
  { id: 'rb-straight', title: 'Bundaran: lurus', sub: 'Exit kedua. Tanpa sein saat mendekat, sein kiri setelah melewati exit pertama.', from: 1, to: 3, traffic: 7 },
  { id: 'rb-right', title: 'Bundaran: belok kanan', sub: 'Exit ketiga. Titik rawan kebiasaan lajur kanan: putar SEARAH jarum jam.', from: 1, to: 0, traffic: 7 },
  { id: 'rb-busy', title: 'Bundaran ramai: belok kanan', sub: 'Lalu lintas padat dari kanan. Tunggu celah yang aman.', from: 0, to: 3, traffic: 16 },
  { id: 'free', title: 'Sunday Drive (bebas)', sub: 'Tanpa penilaian. Latihan bebas di bundaran.', from: 1, to: null, traffic: 9 },
  { id: 'hill', title: 'Latihan tanjakan', sub: 'Tiga tanjakan 8%, 12%, 18%. Latih rem tangan dan setengah kopling.', area: 'hill', from: null, to: null, traffic: 0 },
];

const MPH = 2.23694;
const LIMIT_ROAD = 30 / MPH, LIMIT_RING = 22 / MPH;

const FAULTS = {
  wrongSide: { sev: 'serious', habit: 'keep-left', title: 'Mengemudi di lajur kanan', coach: 'Di UK lajur Anda ada di KIRI. Pengemudi setir kanan duduk dekat garis tengah: jaga garis tengah tetap di sisi kanan tubuh Anda.' },
  wrongWay: { sev: 'serious', habit: 'roundabout-direction', title: 'Memutar bundaran berlawanan arah', coach: 'Bundaran UK diputari SEARAH jarum jam. Saat masuk, belok KIRI ke dalam aliran, lalu ikuti putaran ke kanan.' },
  giveWay: { sev: 'serious', habit: 'look-right', title: 'Tidak memberi jalan ke kendaraan dari kanan', coach: 'Prioritas ada pada kendaraan yang sudah di bundaran dan datang dari KANAN. Lihat kanan, bukan kiri, sebelum garis give-way.' },
  collision: { sev: 'serious', habit: 'look-right', title: 'Tabrakan', coach: 'Kurangi kecepatan saat mendekat dan masuk hanya jika celah dari kanan jelas.' },
  island: { sev: 'serious', habit: 'positioning', title: 'Naik ke pulau tengah', coach: 'Ambil jalur yang lebih lebar. Di bundaran setir kanan, pulau tengah ada di sisi KANAN Anda.' },
  offroad: { sev: 'serious', habit: 'positioning', title: 'Keluar jalan', coach: 'Posisikan mobil dengan patokan bahu kiri jalan. Sisi kiri mobil lebih jauh dari Anda di setir kanan.' },
  verge: { sev: 'minor', habit: 'positioning', title: 'Menyentuh bahu jalan kiri', coach: 'Sisi kiri mobil ada jauh dari kursi Anda. Beri ruang sekitar setengah meter dari garis tepi.' },
  wrongExit: { sev: 'serious', habit: 'exit-counting', title: 'Salah exit', coach: 'Hitung exit dari kiri: exit 1 = kiri, exit 2 = lurus, exit 3 = kanan. Lihat papan peta sebelum bundaran.' },
  noSignalApproach: { sev: 'minor', habit: 'signals', title: 'Tidak memberi sein saat mendekat', coach: 'Exit 1: sein kiri. Exit 3 atau lebih: sein kanan. Lurus: tanpa sein saat mendekat.' },
  wrongSignal: { sev: 'minor', habit: 'signals', title: 'Sein yang menyesatkan', coach: 'Sein yang salah membuat pengguna lain mengira Anda keluar lebih awal atau terus berputar.' },
  noSignalExit: { sev: 'minor', habit: 'signals', title: 'Tidak sein kiri saat keluar', coach: 'Setelah melewati exit sebelum exit Anda, nyalakan sein KIRI.' },
  signalLeftOn: { sev: 'minor', habit: 'signals', title: 'Sein lupa dimatikan', coach: 'Matikan sein setelah keluar bundaran.' },
  speedRoad: { sev: 'minor', habit: 'speed', title: 'Melebihi 30 mph', coach: 'Batas kecepatan area permukiman di UK umumnya 30 mph (48 km/j).' },
  speedRing: { sev: 'minor', habit: 'speed', title: 'Terlalu cepat di bundaran', coach: 'Masuk bundaran sekitar 15 mph agar sempat menilai lalu lintas dari kanan.' },
};

export class Examiner {
  constructor(scn, hooks) {
    this.scn = scn; this.hooks = hooks;
    this.graded = scn.to !== null;
    this.faults = [];
    this.once = new Set();
    this.t = 0;
    this.phase = 'approach';
    this.timers = { wrongSide: 0, rightSideOK: 0, wrongWay: 0, speedRoad: 0, speedRing: 0 };
    this.signalHist = { L: 0, R: 0 };      // seconds of each signal during approach
    this.lastLeftOnRing = -99;
    this.exitTime = null;
    this.prevArmS = null;
    this.done = false;
    if (scn.from != null) this.entryA = ARMS[scn.from].a + GEO.entryJoin;
  }

  add(key, once = true) {
    if (!this.graded) {
      this.lastToast ||= {};
      if (this.t - (this.lastToast[key] ?? -99) > 4) { this.lastToast[key] = this.t; this.hooks.toast(FAULTS[key].title, FAULTS[key].sev); }
      return;
    }
    if (once && this.once.has(key)) return;
    this.once.add(key);
    this.faults.push({ key, ...FAULTS[key], t: this.t });
    this.hooks.toast(FAULTS[key].title, FAULTS[key].sev);
  }

  instruction() {
    const s = this.scn;
    if (s.area === 'hill') return 'Tiga tanjakan: 8%, 12%, 18%. Berhenti di tanjakan, tahan rem tangan (Spasi), lalu berangkat dengan setengah kopling dan gas.';
    if (s.to === null) return 'Latihan bebas. Ingat: lajur kiri, beri jalan ke kanan, putar searah jarum jam.';
    const n = exitNumber(s.from, s.to);
    const dir = ['', 'belok kiri', 'lurus', 'belok kanan'][n] || '';
    if (this.phase === 'approach') return `Di bundaran, ambil exit ke-${n} (${dir}) menuju ${ARMS[s.to].town}.`;
    if (this.phase === 'ring') return `Exit ke-${n} menuju ${ARMS[s.to].town}. Sein kiri setelah melewati exit sebelumnya.`;
    return `Lanjutkan di lajur kiri menuju ${ARMS[s.to].town}.`;
  }

  // car: PlayerCar, ind: 'L'|'R'|null, traffic: Traffic
  update(dt, car, ind, traffic, collided) {
    if (this.done) return;
    this.t += dt;
    const q = roadQuery(car.x, car.z);
    const f = car.forward;
    const v = car.speed;
    const moving = v > 1.5;
    const travel = car.v >= 0 ? f : { x: -f.x, z: -f.z };

    if (collided) { this.add('collision'); if (this.graded) return this.finish('collision'); }
    if (this.scn.area === 'hill') return;   // hill practice: only collisions are called out

    // ---- keep left on the arms
    if (q.zone === 'arm' && moving) {
      const outward = travel.x * q.arm.d.x + travel.z * q.arm.d.z > 0;
      const wrong = outward ? q.lat < -0.6 : q.lat > 0.6;  // allow straddling the centre line briefly
      if (wrong) {
        this.timers.wrongSide += dt; this.timers.rightSideOK = 0;
        if (this.timers.wrongSide > 0.5) this.hooks.warn('TETAP DI KIRI');
        if (this.timers.wrongSide > 2) this.add('wrongSide');
      } else {
        this.timers.rightSideOK += dt;
        if (this.timers.rightSideOK > 2) this.timers.wrongSide = 0;
      }
    }
    // The hill area can sit inside any scenario's world: its verge and grass count like the originals
    if ((q.zone === 'verge' || q.zone === 'hill-verge') && moving) this.add('verge');
    if ((q.zone === 'offroad' || q.zone === 'hill-grass') && moving) this.add('offroad');
    if (q.zone === 'island' || (q.zone === 'ring' && q.r < GEO.islandR + 0.95)) this.add('island');

    // ---- direction on the ring: UK = increasing angle (clockwise seen from above)
    if (q.zone === 'ring' && moving) {
      const vx = travel.x * v, vz = travel.z * v;
      const dA = (car.x * vz - car.z * vx) / (q.r * q.r);
      if (dA < -0.05) {
        this.timers.wrongWay += dt;
        if (this.timers.wrongWay > 0.35) this.hooks.warn('SEARAH JARUM JAM!');
        if (this.timers.wrongWay > 1.0) this.add('wrongWay');
      } else this.timers.wrongWay = Math.max(0, this.timers.wrongWay - dt);
    }

    // ---- speed
    const limit = q.zone === 'ring' ? LIMIT_RING : LIMIT_ROAD;
    const tk = q.zone === 'ring' ? 'speedRing' : 'speedRoad';
    if (v > limit) { this.timers[tk] += dt; if (this.timers[tk] > 2.5) this.add(tk); } else this.timers[tk] = 0;

    if (!this.graded) return;
    const s = this.scn;
    const target = s.to;

    // ---- approach: signals and give way
    if (this.phase === 'approach') {
      if (q.zone === 'arm' && q.arm.id === s.from && q.s < 90 && ind) this.signalHist[ind] += dt;
      const armS = q.zone === 'arm' && q.arm.id === s.from ? q.s : null;
      if (this.prevArmS != null && armS != null && this.prevArmS > GEO.giveWayS && armS <= GEO.giveWayS) this.crossedGiveWay(car, traffic);
      if (q.zone === 'ring') { if (!this.gwChecked) this.crossedGiveWay(car, traffic); this.phase = 'ring'; }
      this.prevArmS = armS ?? this.prevArmS;
    }

    // ---- on the ring
    if (this.phase === 'ring') {
      if (ind === 'L') this.lastLeftOnRing = this.t;
      if (q.zone === 'arm' && q.s > GEO.ringOuterR + 3 && travel.x * q.arm.d.x + travel.z * q.arm.d.z > 0) {
        this.phase = 'exit';
        this.exitTime = this.t;
        if (q.arm.id !== target) this.add('wrongExit');
        const n = exitNumber(s.from, target);
        // UK: left signal after passing the exit before yours (for exit 1 the approach left signal counts)
        if (n > 1 && this.t - this.lastLeftOnRing > 3.5) this.add('noSignalExit');
      }
    }

    // ---- after exit
    if (this.phase === 'exit') {
      if (ind && this.t - this.exitTime > 7) this.add('signalLeftOn');
      if (q.zone === 'arm' && q.s > 95) this.finish('complete');
    }

    if (this.t > 240) this.finish('timeout');
  }

  crossedGiveWay(car, traffic) {
    this.gwChecked = true;
    // Conflicting traffic: circulating vehicles approaching our entry from the right
    const occ = traffic.ringOccupants(null);
    const conflict = occ.some(o => { const d = angDiff(this.entryA, o.a); return o.v > 1 && d > -0.1 && d < 0.85; });
    if (conflict) this.add('giveWay');
    // Signals on approach
    const n = exitNumber(this.scn.from, this.scn.to);
    const { L, R } = this.signalHist;
    if (n === 1) { if (L < 1) this.add(R > 1 ? 'wrongSignal' : 'noSignalApproach'); }
    else if (n === 2) { if (L > 1 || R > 1) this.add('wrongSignal'); }
    else { if (R < 1) this.add(L > 1 ? 'wrongSignal' : 'noSignalApproach'); }
  }

  finish(reason) {
    if (this.done) return;
    this.done = true;
    const serious = this.faults.filter(f => f.sev === 'serious').length;
    const minor = this.faults.filter(f => f.sev === 'minor').length;
    const score = Math.max(0, 100 - serious * 25 - minor * 6);
    const pass = reason === 'complete' && serious === 0 && minor <= 3;
    const habits = {};
    this.faults.forEach(f => { habits[f.habit] = (habits[f.habit] || 0) + (f.sev === 'serious' ? 3 : 1); });
    const top = Object.entries(habits).sort((a, b) => b[1] - a[1])[0]?.[0];
    this.hooks.finish({ reason, pass, score, faults: this.faults, habit: top, time: this.t });
  }
}

export const HABIT_TEXT = {
  'keep-left': 'Posisi lajur kiri. Patokan: garis tengah jalan dekat bahu kanan Anda.',
  'roundabout-direction': 'Arah putaran bundaran. Masuk = belok kiri, putar searah jarum jam.',
  'look-right': 'Arah melihat. Ancaman di bundaran UK datang dari kanan.',
  'positioning': 'Membaca lebar mobil dari kursi kanan.',
  'exit-counting': 'Menghitung exit bundaran dari kiri.',
  'signals': 'Urutan sein di bundaran.',
  'speed': 'Kecepatan masuk bundaran.',
};

export function startPose(scn) {
  if (scn.area === 'hill') return HILL_START;
  const arm = ARMS[scn.from];
  const s = 150, off = GEO.laneW / 2;
  // Inbound lane: left of travel direction (-d)
  const l = { x: -arm.d.z, z: arm.d.x };          // left of (-d)
  return { x: arm.d.x * s + l.x * off, z: arm.d.z * s + l.z * off, h: Math.atan2(-arm.d.x, -arm.d.z) };
}

/** The idle car behind the menu waits on the first scenario's entry lane, this share of its start distance out. */
const MENU_CAR_SHARE = 0.45;

/** Pose of the idle car behind the menu: 67.5 m up the first scenario's entry lane. */
export function menuPose() {
  const p = startPose(SCENARIOS[0]);
  return { x: p.x, z: p.z * MENU_CAR_SHARE, h: p.h };
}

export { MPH, wrapAngle };
