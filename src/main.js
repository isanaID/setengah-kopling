import * as THREE from 'three';
import { buildScene, roadQuery, GEO, ARMS, leftOf } from './world.js';
import { HILL } from './hills.js';
import { PlayerCar, CAR } from './car.js';
import { Traffic } from './traffic.js';
import { Input, Calibrator, findPad, resetMapping, saveMapping, migrateKey } from './input.js';
import { G29FFB, computeForce } from './ffb.js';
import { SCENARIOS, Examiner, HABIT_TEXT, startPose, MPH } from './scenario.js';

const $ = id => document.getElementById(id);
const SETTINGS_KEY = 'setengah-kopling.settings.v1';
migrateKey('leftlane-g29.settings.v1', SETTINGS_KEY);
const settings = Object.assign({ ffbGain: 100, ffbInvert: false, range: 900, fov: 68, units: 'mph' }, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------------------------------------------------------------- three.js setup
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.05, 900);
buildScene(scene);
const car = new PlayerCar(scene, camera);
const traffic = new Traffic(scene);
const input = new Input();
const ffb = new G29FFB();
ffb.gain = settings.ffbGain / 100; ffb.invert = settings.ffbInvert;

function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

// ---------------------------------------------------------------- game state
let scn = null, exam = null, running = false, paused = true;
let indicator = null, indMaxSteer = 0;
let jolt = 0, joltDir = 0, warnT = 0, t = 0, look = 0;
let gearHintShown = false, bannerEngineOn = true;

function startScenario(s) {
  scn = s;
  const p = startPose(s);
  car.reset(p.x, p.z, p.h);
  traffic.setDensity(s.traffic, s.from ?? -1);
  indicator = null;
  clearWarn();   // a stall / grind warning from the previous run is stale in the new one
  exam = new Examiner(s, { toast, warn, finish: showResult });
  running = true; paused = false;
  $('menu').classList.add('hidden'); $('result').classList.add('hidden'); $('hud').classList.remove('hidden');
  audio.start();
  if (!gearHintShown && input.needsGearButtonsHint()) {   // once per page load (spec §9.4)
    gearHintShown = true;
    toast('Kalibrasi ulang untuk memakai tombol G29 sebagai gigi dan start mesin');
  }
}

// ---------------------------------------------------------------- HUD helpers
function toast(text, sev) {
  const el = document.createElement('div');
  el.className = 'toast ' + (sev || ''); el.textContent = (sev === 'serious' ? 'Fatal: ' : sev === 'minor' ? 'Minor: ' : '') + text;
  $('toasts').appendChild(el); setTimeout(() => el.remove(), 5000);
}
const WARN_HOLD_S = 0.6;        // scenario warnings re-arm every frame while the fault lasts
const EVENT_WARN_HOLD_S = 2.2;  // one-shot drivetrain warnings need time to be read
function warn(text, holdS = WARN_HOLD_S) { $('warn').textContent = text; $('warn').classList.add('on'); warnT = holdS; }

function showResult(r) {
  running = false;
  ffb.setForce(0);
  const title = r.reason === 'collision' ? 'Tabrakan: skenario berakhir' : r.reason === 'timeout' ? 'Waktu habis' : r.pass ? 'Lulus' : 'Belum lulus';
  $('resTitle').textContent = title;
  $('resScore').textContent = `${r.score} / 100`;
  $('resHabit').textContent = r.habit ? `Kebiasaan yang perlu diawasi: ${HABIT_TEXT[r.habit]}` : 'Bersih. Tidak ada kebiasaan lajur kanan yang muncul.';
  $('resFaults').innerHTML = r.faults.length
    ? r.faults.map(f => `<li class="${f.sev}"><b>${f.sev === 'serious' ? 'Fatal' : 'Minor'}: ${f.title}</b><small>${f.coach}</small></li>`).join('')
    : '<li>Tidak ada kesalahan. Posisi, arah putar, dan sein sudah benar.</li>';
  $('result').classList.remove('hidden');
}

// ---------------------------------------------------------------- menu wiring
$('scnList').innerHTML = SCENARIOS.map((s, i) => `<button class="scn" data-i="${i}"><b>${s.title}</b><span>${s.sub}</span></button>`).join('');
$('scnList').addEventListener('click', e => { const b = e.target.closest('.scn'); if (b) startScenario(SCENARIOS[+b.dataset.i]); });
$('resRetry').onclick = () => startScenario(scn);
$('resMenu').onclick = () => openMenu();
function openMenu() { paused = true; ffb.setForce(0); ffb.setRevLeds(0); $('result').classList.add('hidden'); $('menu').classList.remove('hidden'); }
addEventListener('keydown', e => {
  if (e.code === 'Escape') { if ($('menu').classList.contains('hidden')) openMenu(); else if (running) { $('menu').classList.add('hidden'); paused = false; } }
});

const bindRange = (id, key, fmt, apply) => {
  const el = $(id); el.value = settings[key]; $(id + 'V') && ($(id + 'V').textContent = fmt(settings[key]));
  el.oninput = () => { settings[key] = +el.value; $(id + 'V') && ($(id + 'V').textContent = fmt(settings[key])); apply?.(); saveSettings(); };
};
bindRange('ffbGain', 'ffbGain', v => v + '%', () => { ffb.gain = settings.ffbGain / 100; });
bindRange('fov', 'fov', v => v + '°', () => { camera.fov = settings.fov; camera.updateProjectionMatrix(); });
camera.fov = settings.fov; camera.updateProjectionMatrix();
$('ffbInvert').checked = settings.ffbInvert;
$('ffbInvert').onchange = e => { settings.ffbInvert = ffb.invert = e.target.checked; saveSettings(); };
$('steerInvert').checked = !!input.map.steer.invert;
$('steerInvert').onchange = e => { input.map.steer.invert = e.target.checked; saveMapping(input.map); };
$('range').value = settings.range;
$('range').onchange = e => { settings.range = +e.target.value; saveSettings(); ffb.setRange(settings.range); };
$('units').value = settings.units;
$('units').onchange = e => { settings.units = e.target.value; saveSettings(); };
$('btnResetMap').onclick = () => { input.map = resetMapping(); $('steerInvert').checked = false; toast('Mapping dikembalikan ke default'); };

// Force feedback
ffb.onStatus = () => { $('ffbStatus').textContent = ffb.connected ? 'Terhubung: ' + ffb.status : ffb.status; $('ffbStatus').classList.toggle('ok', ffb.connected); if (ffb.connected) ffb.setRange(settings.range); };
if (!ffb.supported) {
  $('ffbStatus').textContent = isSecureContext
    ? 'WebHID tidak tersedia di browser ini. Setir tetap bisa dipakai tanpa force feedback. Pakai Chrome atau Edge versi desktop.'
    : `Force feedback mati karena alamat ${location.origin} tidak dianggap aman oleh browser (WebHID hanya jalan di localhost atau https). Setir dan pedal tetap bisa dipakai. Perbaikan: buka chrome://flags/#unsafely-treat-insecure-origin-as-secure (Edge: edge://flags/#unsafely-treat-insecure-origin-as-secure), isi ${location.origin}, pilih Enabled, lalu Relaunch.`;
  $('btnFFB').disabled = true;
}
$('btnFFB').onclick = async () => { try { await ffb.connect(); } catch (e) { $('ffbStatus').textContent = e.message; } };
$('btnFFBTest').onclick = async () => {
  if (!ffb.connected) return toast('Hubungkan G29 dulu');
  ffb.setForce(0.5); setTimeout(() => ffb.setForce(-0.5), 400); setTimeout(() => ffb.setForce(0), 800);
};
ffb.autoConnect();

// Calibration
const calibUI = {
  calibStep(n, total, text, optional) { $('calibN').textContent = `${n}/${total}`; $('calibText').textContent = text; $('calibMsg').textContent = 'Menunggu gerakan…'; $('calibSkip').classList.toggle('hidden', !optional); },
  calibMsg(m) { $('calibMsg').textContent = m; },
  calibDone(map) { $('calib').classList.add('hidden'); $('steerInvert').checked = !!map.steer.invert; toast('Kalibrasi tersimpan'); },
};
const calib = new Calibrator(input, calibUI);
const PAD_ALERT_S = 2.5;   // how long #padStatus stays red after Kalibrasi setir finds no pad
let padAlertTimer = 0;
function flagPadStatus() {
  $('padStatus').classList.add('alert');
  clearTimeout(padAlertTimer);
  padAlertTimer = setTimeout(() => $('padStatus').classList.remove('alert'), PAD_ALERT_S * 1000);
}
$('btnCalib').onclick = () => {
  if (calib.start()) { $('calib').classList.remove('hidden'); return; }
  toast('Setir tidak terdeteksi');
  flagPadStatus();
};
$('calibNext').onclick = () => calib.confirm();
$('calibSkip').onclick = () => calib.skip();
$('calibCancel').onclick = () => { calib.active = false; $('calib').classList.add('hidden'); };

function renderAxesMonitor() {
  const pad = findPad();
  if (!pad) { $('padStatus').textContent = 'Setir/gamepad belum terdeteksi. Tekan tombol apa pun di G29 (browser baru melihat gamepad setelah ada input).'; $('padStatus').classList.remove('ok'); $('axes').innerHTML = ''; return; }
  $('padStatus').textContent = 'Terdeteksi: ' + pad.id; $('padStatus').classList.add('ok');
  const m = input.map;
  const role = k => k === m.steer.axis ? ' setir' : k === m.throttle?.axis ? ' gas' : k === m.brake?.axis ? ' rem' : k === m.clutch?.axis ? ' kopling' : '';
  $('axes').innerHTML = pad.axes.map((v, k) => {
    const w = Math.abs(v) * 50, left = v < 0 ? 50 - w : 50;
    return `<div class="ax">a${k}${role(k)}<div class="bar"><i style="left:${left}%;width:${w}%"></i></div>${v.toFixed(2)}</div>`;
  }).join('') + `<div class="btns">tombol aktif: ${pad.buttons.map((b, k) => b.pressed ? k : null).filter(x => x !== null).join(', ') || '-'}</div>`;
}

// ---------------------------------------------------------------- audio (engine + indicator tick)
const audio = {
  ctx: null,
  start() {
    if (this.ctx) return this.ctx.resume();
    try {
      this.ctx = new AudioContext();
      this.osc = this.ctx.createOscillator(); this.osc.type = 'sawtooth';
      this.filter = this.ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 400;
      this.gain = this.ctx.createGain(); this.gain.gain.value = 0.0;
      this.osc.connect(this.filter).connect(this.gain).connect(this.ctx.destination); this.osc.start();
    } catch { this.ctx = null; }
  },
  engine(rpm, load, on) { if (!this.ctx) return; this.osc.frequency.value = rpm / 60 * 2; this.gain.gain.value = on ? 0.03 + load * 0.03 : 0; this.filter.frequency.value = 300 + load * 900; },
  tick(hi) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = hi ? 1800 : 1300; g.gain.value = 0.05;
    g.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.04);
    o.connect(g).connect(this.ctx.destination); o.start(); o.stop(this.ctx.currentTime + 0.05);
  },
};

// ---------------------------------------------------------------- minimap
const mm = $('minimap').getContext('2d');
function drawMinimap() {
  const W = 220, sc = 1.6;
  mm.clearRect(0, 0, W, W);
  mm.save(); mm.translate(W / 2, W / 2);
  mm.rotate(car.h + Math.PI); // car forward points up
  mm.translate(-car.x * sc, -car.z * sc);
  mm.strokeStyle = '#59616b'; mm.lineCap = 'butt';
  mm.lineWidth = GEO.laneW * 2 * sc;
  for (const a of ARMS) { mm.beginPath(); mm.moveTo(a.d.x * GEO.armStart * sc, a.d.z * GEO.armStart * sc); mm.lineTo(a.d.x * 220 * sc, a.d.z * 220 * sc); mm.stroke(); }
  mm.lineWidth = (GEO.ringOuterR - GEO.islandR) * sc;
  mm.beginPath(); mm.arc(0, 0, (GEO.ringOuterR + GEO.islandR) / 2 * sc, 0, Math.PI * 2); mm.stroke();
  mm.fillStyle = '#4d7a3a'; mm.beginPath(); mm.arc(0, 0, GEO.islandR * sc, 0, Math.PI * 2); mm.fill();
  // Hill practice area: apron and the three ramp lanes
  mm.fillStyle = '#59616b';
  mm.fillRect(HILL.apron.x0 * sc, HILL.apron.z0 * sc, (HILL.apron.x1 - HILL.apron.x0) * sc, (HILL.apron.z1 - HILL.apron.z0) * sc);
  for (const l of HILL.lanes) mm.fillRect((l.x - HILL.laneW / 2) * sc, (HILL.startZ - HILL.laneLen) * sc, HILL.laneW * sc, HILL.laneLen * sc);
  // Target exit highlight
  if (scn?.to != null) { const a = ARMS[scn.to]; mm.strokeStyle = 'rgba(245,197,24,.55)'; mm.lineWidth = GEO.laneW * sc; const l = leftOf(a.d); mm.beginPath(); mm.moveTo((a.d.x * 24 + l.x * 1.8) * sc, (a.d.z * 24 + l.z * 1.8) * sc); mm.lineTo((a.d.x * 120 + l.x * 1.8) * sc, (a.d.z * 120 + l.z * 1.8) * sc); mm.stroke(); }
  mm.fillStyle = '#e8edf2';
  for (const c of traffic.cars) { mm.save(); mm.translate(c.x * sc, c.z * sc); mm.rotate(-c.h); mm.fillRect(-CAR.width / 2 * sc, -CAR.length / 2 * sc, CAR.width * sc, CAR.length * sc); mm.restore(); }
  mm.restore();
  mm.fillStyle = '#f5c518'; mm.beginPath(); mm.moveTo(W / 2, W / 2 - 8); mm.lineTo(W / 2 - 5, W / 2 + 6); mm.lineTo(W / 2 + 5, W / 2 + 6); mm.fill();
}

// ---------------------------------------------------------------- collisions
function carCircles(x, z, h) { const fx = Math.sin(h), fz = Math.cos(h); return [[x + fx * 1.25, z + fz * 1.25], [x - fx * 1.25, z - fz * 1.25], [x, z]]; }
function checkCollision() {
  const pc = carCircles(car.x, car.z, car.h);
  for (const c of traffic.cars) {
    if (Math.hypot(c.x - car.x, c.z - car.z) > 6) continue;
    const oc = carCircles(c.x, c.z, c.h);
    for (const a of pc) for (const b of oc) if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.85) {
      const rx = c.x - car.x, rz = c.z - car.z;
      const side = rx * Math.cos(car.h) - rz * Math.sin(car.h); // >0 = other car on our left
      return { c, side };
    }
  }
  return null;
}

// ---------------------------------------------------------------- drivetrain glue
const EVENT_WARN = {
  grind: 'Gigi bergesekan, injak kopling penuh dulu',
  startRefused: 'Injak kopling atau pindah ke N untuk menyalakan mesin',
  stall: 'Mesin mati',
};

// Gear keys / G29 gear buttons and the start key, using this frame's clutch (null = auto clutch)
function applyDriverActions(a, clutch) {
  const d = car.drivetrain;
  if (a.gear === 'up') d.shiftUp(clutch);
  else if (a.gear === 'down') d.shiftDown(clutch);
  else if (a.gear != null) d.requestGear(a.gear, clutch);
  if (a.start) d.start(clutch);
}

function clearWarn() { warnT = 0; $('warn').classList.remove('on'); }

function showDrivetrainEvents() {
  for (const ev of car.drivetrain.drainEvents()) {
    if (ev === 'started') clearWarn();   // engine is running again, the stall / refused hint is stale
    else if (EVENT_WARN[ev]) warn(EVENT_WARN[ev], EVENT_WARN_HOLD_S);
  }
}

// Rev LEDs and engine sound follow the real engine rpm
function updateEngineOutputs(throttle) {
  const d = car.drivetrain;
  ffb.setRevLeds(Math.max(0, (d.rpm - 2500) / 3200));
  audio.engine(d.rpm, throttle, d.engineOn);
}

// ---------------------------------------------------------------- HUD
// Fixed "engine off" banner; touches the DOM only when the state flips. Re-inserting the text
// on each stall lets the aria-live region announce it again.
function setEngineBanner(engineOn) {
  if (engineOn === bannerEngineOn) return;
  bannerEngineOn = engineOn;
  const el = $('engineOff');
  if (!engineOn) {
    const head = document.createElement('b'); head.textContent = 'MESIN MATI';
    const hint = document.createElement('span'); hint.textContent = 'tekan I atau tombol start';
    el.replaceChildren(head, hint);
  }
  el.classList.toggle('on', !engineOn);
  el.setAttribute('aria-hidden', String(engineOn));
}

const clamp01 = x => Math.min(1, Math.max(0, x));
// Clutch bar = how far the clutch is pressed: the pedal itself, or (auto clutch) 1 - engage
function clutchBarLevel(clutch) { return clamp01(clutch ?? 1 - car.drivetrain.engage); }

function renderDash(inp) {
  const d = car.drivetrain;
  const kmh = car.speed * 3.6;
  $('gear').textContent = d.gear;
  $('spd').textContent = settings.units === 'mph' ? Math.round(car.speed * MPH) : Math.round(kmh);
  $('unit').textContent = settings.units === 'mph' ? 'mph' : 'km/j';
  $('rpm').textContent = Math.round(d.rpm / 10) * 10;
  $('pC').style.height = (clutchBarLevel(inp.clutch) * 100) + '%';
  $('pB').style.height = (inp.brake * 100) + '%';
  $('pT').style.height = (inp.throttle * 100) + '%';
  $('src').textContent = inp.source === 'pad' ? (ffb.connected ? 'G29 + FFB' : 'setir/gamepad') : 'keyboard';
  setEngineBanner(d.engineOn);
}

function renderHud(inp, dt) {
  const blink = (t * 2.6) % 1 < 0.5;
  if (indicator && blink !== tickPhase) audio.tick(blink);
  tickPhase = blink;
  $('indL').classList.toggle('on', indicator === 'L' && blink);
  $('indR').classList.toggle('on', indicator === 'R' && blink);
  renderDash(inp);
  $('instr').textContent = exam.instruction();
  warnT -= dt; if (warnT <= 0) $('warn').classList.remove('on');
  drawMinimap();
}

// ---------------------------------------------------------------- main loop
// One simulation step while a scenario is running: controls, physics, collisions, exam, outputs
const SURFACE_DRAG = { verge: 0.5, offroad: 1.0, 'hill-verge': 0.5, 'hill-grass': 1.0 };
function simulate(inp, dt) {
  const a = inp.actions;
  if (a.indLeft) { indicator = indicator === 'L' ? null : 'L'; indMaxSteer = 0; }
  if (a.indRight) { indicator = indicator === 'R' ? null : 'R'; indMaxSteer = 0; }
  if (a.reset) { const p = startPose(scn); car.reset(p.x, p.z, p.h); clearWarn(); }
  applyDriverActions(a, inp.clutch);
  // Self-cancelling indicator: turn in the signalled direction past ~110°, then unwind
  if (indicator) {
    const inDir = indicator === 'R' ? inp.steer : -inp.steer;
    indMaxSteer = Math.max(indMaxSteer, inDir * settings.range / 2);
    if (indMaxSteer > 110 && inDir * settings.range / 2 < 20) indicator = null;
  }

  const q = roadQuery(car.x, car.z);
  const drag = SURFACE_DRAG[q.zone] ?? 0;
  car.update(dt, { ...inp, wheelRangeDeg: settings.range }, drag);
  showDrivetrainEvents();

  // Central island: push the car back out
  const r = Math.hypot(car.x, car.z);
  let kerb = false;
  if (r < GEO.islandR + 0.9) { const k = (GEO.islandR + 0.9) / r; car.x *= k; car.z *= k; car.v *= 0.6; kerb = true; car.sync(); }

  const hit = checkCollision();
  if (hit) {
    car.v *= -0.2; jolt = 0.9; joltDir = hit.side > 0 ? -1 : 1;
    const rx = hit.c.x - car.x, rz = hit.c.z - car.z, d = Math.hypot(rx, rz) || 1;
    car.x -= rx / d * 0.25; car.z -= rz / d * 0.25; car.sync();
  }
  traffic.update(dt, car);
  exam.update(dt, car, indicator, traffic, !!hit);

  // Force feedback + rev LEDs
  jolt = Math.max(0, jolt - dt * 5);
  // Keyboard steering: the wheel isn't being used, so don't push it around (inp.steer is kbSteer).
  ffb.setForce(inp.source !== 'pad' ? 0 : computeForce(car, inp, { rumble: SURFACE_DRAG[q.zone] > 0, kerb, jolt, joltDir, rangeDeg: settings.range }, t));
  updateEngineOutputs(inp.throttle);
  renderHud(inp, dt);
}

let last = performance.now();
let tickPhase = false;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
  const inp = input.poll(dt);
  if (calib.active) calib.tick();
  if (!$('menu').classList.contains('hidden')) renderAxesMonitor();

  if (running && !paused) simulate(inp, dt);

  // Head look (keyboard Z / C) for checking right at the give-way line
  const lookTarget = input.keys.has('KeyZ') ? 1 : input.keys.has('KeyC') ? -1 : 0;
  look += (lookTarget - look) * Math.min(1, dt * 8);
  camera.rotation.y = Math.PI + look * 1.1;

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// Idle background: show the roundabout with traffic behind the menu
traffic.setDensity(8);
{ const p = startPose(SCENARIOS[0]); car.reset(p.x, p.z * 0.45, p.h); }
requestAnimationFrame(frame);
// Keep the idle scene alive behind the menu
setInterval(() => { if (!running) traffic.update(1 / 30, car); }, 1000 / 30);

window.__sim = { car, traffic, input, ffb, startScenario, SCENARIOS, get exam() { return exam; } };
