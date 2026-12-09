import { GEO } from './world.js';
import { roadQuery, getWorld, setWorld, ROUNDABOUT_WORLD, heightAt, pitchAt, rollAt, contactLift } from './active-world.js';
import { PlayerCar } from './car.js';
import { Traffic } from './traffic.js';
import { createView } from './render.js';
import { Input, Calibrator, resetMapping, saveMapping, migrateKey } from './input.js';
import { listPads, isWheelId } from './devices.js';
import { BUTTON_ACTIONS, ButtonBinder, assignButton, bindingText, shifterButtonKeys, actionLabel } from './button-map.js';
import { LeverGate, ReconnectSync } from './shifter.js';
import { RollWatch, HandbrakeWatch } from './drive-warnings.js';
import { ShifterCalibrator } from './shifter-calib.js';
import { roleOwners, describeDevices, devicesHtml, NO_PAD_TEXT, uncalibratedShifterPad, SHIFTER_UNCALIBRATED_TOAST, escapeHtml } from './device-panel.js';
import { G29FFB, computeForce } from './ffb.js';
import { EngineShake } from './engine-shake.js';
import { SCENARIOS, Examiner, HABIT_TEXT, startPose, menuPose, MPH } from './scenario.js';
import { clutchPedalLevel } from './cockpit-pose.js';
import { createFpsMeter } from './fps-meter.js';
import { createFpsOverlay } from './fps-overlay.js';
import { initMapMenu } from './map-menu.js';
import { mapStore } from './map-store.js';
import { withSamplePacks } from './sample-maps.js';
import { createMapLauncher, createStartHold } from './map-session.js';
import { createHandbrakeLatch } from './handbrake-latch.js';
import { haltMessage, createPoseKeeper, simulateOrHalt } from './sim-halt.js';
import { drawMinimap } from './minimap.js';
import { createRouteHud } from './route-hud.js';
import { createLiveTileLoader } from './live-tiles.js';
import { edgeGuard } from './map-edge.js';
import { DriveGraph } from './drive-graph.js';
import { createDriveIndexLayer } from './drive-index-layer.js';
import { MapTraffic } from './map-traffic.js';
import { trafficCount, trafficLevel } from './map-traffic-setting.js';
import { createSources, browserDecodeImage } from '../vendor/peta-inti/index.js';

const $ = id => document.getElementById(id);
const SETTINGS_KEY = 'setengah-kopling.settings.v1';
migrateKey('leftlane-g29.settings.v1', SETTINGS_KEY);
const storedSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
// Old builds saved units: 'mph' with any setting change; only a pick in the unit menu counts (Ruling 29).
if (!storedSettings.unitsPicked) delete storedSettings.units;
const settings = Object.assign({ ffbGain: 100, ffbInvert: false, range: 900, fov: 68, units: 'kmh', mapTraffic: 'medium' }, storedSettings);
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------------------------------------------------------------- view (three.js lives in render.js) and state
const view = createView($('view'), settings.fov);
view.ready.catch(e => { console.error(e); toast('Kokpit gagal dimuat: ' + e.message, 'serious'); });   // game runs on without it
const car = new PlayerCar();
const traffic = new Traffic();
const input = new Input();
const ffb = new G29FFB();
ffb.gain = settings.ffbGain / 100; ffb.invert = settings.ffbInvert;

// ---------------------------------------------------------------- game state
let scn = null, exam = null, running = false, paused = true;
let indicator = null, indMaxSteer = 0;
let jolt = 0, joltDir = 0, warnT = 0, t = 0, look = 0, down = 0;
let gearHintShown = false, bannerEngineOn = true;
let shifterHintShown = false;   // uncalibrated-shifter toast, once per scenario start

// Shifter lever rules (spec §7.4): one gate for the whole page, synced on every car reset
const gate = new LeverGate();
const leverResync = new ReconnectSync();
const rollWatch = new RollWatch();   // "Mobil mundur" warning while the car rolls against its gear
const engineShake = new EngineShake();   // engine vibration through the wheel: bite, lugging, stall lurch
const handbrakeWatch = new HandbrakeWatch();   // "Rem tangan masih aktif" while driving off against it
const LEVER_WARN = 'Tuas ke netral, injak kopling, masukkan lagi';

/** Every in-scenario reset goes through here: car back to the pose in N, gate re-aligned with the lever. */
function resetCar(p) {
  car.reset(p.x, p.z, p.h);
  gate.sync(input.state.lever ?? null);
  poses.remember(car);
  rollWatch.reset();
  handbrakeWatch.reset();
  engineShake.reset();
}

function startScenario(s) {
  endMap();
  scn = s;
  resetCar(startPose(s));
  leverResync.reset();
  traffic.setDensity(s.traffic, s.from ?? -1);
  indicator = null;
  clearWarn();   // a stall / grind warning from the previous run is stale in the new one
  shifterHintShown = false;
  exam = new Examiner(s, { toast, warn, finish: showResult });
  showDriveHud();
}

/** Run the simulation and swap the menu for the HUD (scenario or real map). */
function showDriveHud() {
  running = true; paused = false;
  fpsMeter.mark();   // the overlay's "sejak mulai" count starts with each drive (FPS gate, tests/smoke-peta-nyata.md)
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
// Instruction banner: the exam instruction, or on a real map the road name and the route guide
const routeHud = createRouteHud({ main: $('instrMain'), sub: $('instrSub'), arrow: $('routeArrow'), text: $('routeText') }, { toast });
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
function openMenu() {
  // Back to the menu ends a map drive, which cannot resume: its HUD and minimap go too.
  if (maps.session) { endMap(); running = false; showIdleRoundabout(); $('hud').classList.add('hidden'); }
  paused = true; ffb.setForce(0); ffb.setRevLeds(0); $('result').classList.add('hidden'); $('menu').classList.remove('hidden');
}
/** Esc or the mapped pause button: open the menu, or close it and play on when a scenario runs. */
function togglePause() {
  if ($('menu').classList.contains('hidden')) openMenu(); else if (running) { $('menu').classList.add('hidden'); paused = false; }
}
addEventListener('keydown', e => {
  if (e.code !== 'Escape' || e.repeat) return;   // a held Esc acts once, like the keys in input.js
  if (btnmapOpen) { if (binder.active) cancelBinding(); else closeButtonMap(); return; }
  if (wizard) { cancelWizard(); return; }   // Esc in a wizard = Batal; the menu stays open
  togglePause();
});

const bindRange = (id, key, fmt, apply) => {
  const el = $(id); el.value = settings[key]; $(id + 'V') && ($(id + 'V').textContent = fmt(settings[key]));
  el.oninput = () => { settings[key] = +el.value; $(id + 'V') && ($(id + 'V').textContent = fmt(settings[key])); apply?.(); saveSettings(); };
};
bindRange('ffbGain', 'ffbGain', v => v + '%', () => { ffb.gain = settings.ffbGain / 100; });
bindRange('fov', 'fov', v => v + '°', () => { view.setFov(settings.fov); });
view.setFov(settings.fov);
$('ffbInvert').checked = settings.ffbInvert;
$('ffbInvert').onchange = e => { settings.ffbInvert = ffb.invert = e.target.checked; saveSettings(); };
$('steerInvert').checked = !!input.map.steer.invert;
$('steerInvert').onchange = e => { input.setMap({ ...input.map, steer: { ...input.map.steer, invert: e.target.checked } }); saveMapping(input.map); };
$('range').value = settings.range;
$('range').onchange = e => { settings.range = +e.target.value; saveSettings(); ffb.setRange(settings.range); };
$('units').value = settings.units;
$('units').onchange = e => { settings.units = e.target.value; settings.unitsPicked = true; saveSettings(); };
$('mapTraffic').value = trafficLevel(settings.mapTraffic);   // read when a map session starts (driveMap)
$('mapTraffic').onchange = e => { settings.mapTraffic = e.target.value; saveSettings(); };
$('btnResetMap').onclick = () => { input.setMap(resetMapping()); $('steerInvert').checked = false; toast('Mapping dikembalikan ke default'); };

// ---------------------------------------------------------------- real map (Peta nyata)
// Open, keep and list map packs; Mulai drives one. ?map=pick lands on Buka peta…
const MENU_TRAFFIC = 8;   // AI cars behind the idle menu
const poses = createPoseKeeper();   // last finite car pose, to put the car back after a frame error

/** Idle background behind the menu: the roundabout with traffic. */
function showIdleRoundabout() {
  traffic.setDensity(MENU_TRAFFIC);
  const p = menuPose(); car.reset(p.x, p.z, p.h);
}

/** A map session is driven: from route A, no examiner, AI traffic on the map's own roads (map-traffic.js). */
function driveMap(session) {
  dropMapTraffic();   // maps.start() can end the previous session without endMap
  scn = null; exam = null;
  resetCar(session.start);
  leverResync.reset();
  traffic.setDensity(0);
  startMapTraffic(session);
  indicator = null;
  clearWarn();
  routeHud.start(session);
  handbrakeLatch.engage();   // the car is placed at A with the handbrake on (real maps only)
  showDriveHud();
}

// Tiles beyond the pack: cache (mapStore), then live from Overpass + Terrarium, saved to the cache.
// One sources object for the page, so its Overpass queue (one request at a time, ≥ 1 s apart) and
// Terrarium cache are shared by every map session.
const liveTile = createLiveTileLoader(createSources({ fetch, decodeImage: browserDecodeImage }));

// Saved packs (IndexedDB) plus the built-in samples under assets/maps/, fetched from this server on Mulai.
const packStore = withSamplePacks(mapStore, { fetch: url => fetch(url) });

// The latest choice wins: a scenario or another map started while a pack or its first tile is
// still loading makes the pending map start give up (map-session.js).
const maps = createMapLauncher({
  loadPack: packStore.loadPack, getTile: mapStore.getTile, putTile: mapStore.putTile, liveTile,
  setWorld, roundabout: ROUNDABOUT_WORLD, view, onDrive: driveMap,
});

// A map reset far from A waits, car still at A, until A's tile is loaded again (map-session.js).
const startHold = createStartHold();

// Real maps: the handbrake is latched on whenever the car is placed at A (handbrake-latch.js).
// The roundabout never engages it, and outside a map session the raw handbrake goes straight through.
const handbrakeLatch = createHandbrakeLatch();

/** Effective handbrake for this step: the latch on a real map, the raw input elsewhere. */
function effectiveHandbrake(raw) {
  if (!maps.session) return raw;
  const kind = input.map.shifter?.handbrake?.kind === 'axis' ? 'axis' : 'button';
  return handbrakeLatch.update(raw, kind);
}

/** Map edge guard for a step of dt s (map-edge.js): brake to rest before a tile that is not ready. */
function mapEdge(dt) {
  const s = maps.session;
  return s ? edgeGuard(s.world, key => s.streamer.hudStatus(key), car, dt) : null;
}

/** Back to the roundabout world: drop any map session, its tile meshes and its AI traffic. */
function endMap() { maps.end(); routeHud.stop(); dropMapTraffic(); }

// ---------------------------------------------------------------- map AI traffic (map-traffic.js)
// Each map session gets its own road graph, filled tile by tile by an index queue (one step per
// frame), and its own MapTraffic. The roundabout `traffic` stays for scenarios and the idle menu.
let mapTraffic = null, driveLayer = null, scatterPending = false;
const ground = { heightAt, pitchAt, rollAt, contactLift };   // the player's ground (car.js)
const playerPose = () => ({ x: car.x, z: car.z, h: car.h, speed: car.speed });

function startMapTraffic(session) {
  const graph = new DriveGraph(session.world);
  driveLayer = createDriveIndexLayer(graph);
  driveLayer.attach(session.streamer);
  mapTraffic = new MapTraffic({ graph, ground });
  scatterPending = true;   // no tile is indexed yet: updateTraffic scatters once the player's tile is
}

function dropMapTraffic() { driveLayer?.detach(); driveLayer = null; mapTraffic = null; scatterPending = false; }

/** AI traffic of the world being driven: the map's while a map session runs, else the roundabout's. */
function activeTraffic() { return maps.session && mapTraffic ? mapTraffic : traffic; }

/** One traffic step. The cockpit camera looks along the car heading; a head glance is ignored. */
/** Horizontal half-angle of the cockpit camera plus a car's width of margin (rad), for the spawn/despawn view cone. */
const VIEW_MARGIN_RAD = 5 * Math.PI / 180;
function viewHalfRad() { return Math.atan(Math.tan(settings.fov * Math.PI / 360) * innerWidth / innerHeight) + VIEW_MARGIN_RAD; }
function updateTraffic(dt) {
  if (!maps.session || !mapTraffic) { traffic.update(dt, car); return; }
  const player = playerPose();
  if (scatterPending && mapTraffic.graph.isIndexed(maps.session.world.tileKeyAt(car.x, car.z))) {
    mapTraffic.setDensity(trafficCount(settings.mapTraffic), player);
    scatterPending = false;
  }
  mapTraffic.update(dt, player, { x: car.x, z: car.z, h: car.h, halfRad: viewHalfRad() });
}

/** Mulai on a saved pack or a built-in sample. */
async function startMap(id) {
  dropMapTraffic();   // maps.start() may end the running session without endMap (review T6 #1)
  try {
    await maps.start(id);
  } catch (e) {
    console.error(e);
    dropMapTraffic();
    toast(`Peta tidak bisa dimulai. ${e.message}`, 'alert');
  }
}

/**
 * An error inside a frame (NaN or an off-map position, or any simulate bug) stops the car instead
 * of the frame loop: the wheel lets go and the scene keeps drawing. A broken pose goes back to the
 * last finite one so the cockpit stays in view. The map edge itself is not an error: mapEdge()
 * stops the car before a tile that is not ready.
 */
function haltOnWorldError(e) {
  console.error(e);
  running = false;
  const back = poses.restoreFor(car);
  if (back) {
    try { resetCar(back); } catch (e2) { console.error(e2); }   // a world that still throws keeps the pose
  }
  car.v = 0;
  ffb.setForce(0);
  toast(haltMessage(getWorld().id), 'alert');
}

const mapMenu = initMapMenu({ toast, store: packStore, onStart: startMap });
if (new URLSearchParams(location.search).get('map') === 'pick') { openMenu(); mapMenu.focusOpenButton(); }

// FPS overlay on F. Skipped with Ctrl/Cmd/Alt (browser find), while a wizard is open, or when a
// keyboard shifter owns F.
const fpsMeter = createFpsMeter();
const fpsOverlay = createFpsOverlay($('fps'), fpsMeter);
addEventListener('keydown', e => {
  if (e.code !== 'KeyF' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (wizard || input.shifterKeys.has('KeyF')) return;
  fpsOverlay.toggle();
});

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

// Calibration: the wheel or the shifter wizard, one at a time, in the #calib overlay
const calibPanel = $('calib').querySelector('.panel');
/** #calibMsg is aria-live: write only when the text changes, or the same message is read again. */
function setCalibMsg(m) { if ($('calibMsg').textContent !== m) $('calibMsg').textContent = m; }
/** Step header of either wizard; `msg` goes to #calibMsg. */
function showCalibStep(n, total, text, optional, msg) { $('calibN').textContent = `${n}/${total}`; $('calibText').textContent = text; setCalibMsg(msg); $('calibSkip').classList.toggle('hidden', !optional); }
const calibSteps = {
  calibStep(n, total, text, optional) { showCalibStep(n, total, text, optional, 'Menunggu gerakan…'); },
  calibMsg: setCalibMsg,
};
// Step 1 of the shifter wizard is neutral (the first entry of STEPS in shifter-calib.js): the lever
// stays still there, so #calibMsg is cleared instead of asking for a move.
const shifterSteps = {
  ...calibSteps,
  calibStep(n, total, text, optional) { showCalibStep(n, total, text, optional, n === 1 ? '' : 'Menunggu gerakan…'); },
};
const calib = new Calibrator(input, { ...calibSteps, calibDone(map) { closeWizard(); $('steerInvert').checked = !!map.steer.invert; toast('Kalibrasi tersimpan'); } });
const shifterCalib = new ShifterCalibrator(input, { ...shifterSteps, calibDone() { closeWizard(); toast('Kalibrasi shifter tersimpan'); } });
let wizard = null;         // the wizard whose overlay is open (it may have stopped, e.g. a failed shifter result)
let wizardOpener = null;   // the button that opened it; focus goes back there
// Focus goes to the panel, not a button: a keyboard shifter can record Space, which would click a focused button.
function openWizard(w, title, opener) {
  wizard = w; wizardOpener = opener;
  $('calibTitle').textContent = title;
  $('calib').classList.remove('hidden');
  calibPanel.focus();
}
function closeWizard() {
  wizard = null;
  $('calib').classList.add('hidden');
  wizardOpener?.focus(); wizardOpener = null;
}
function cancelWizard() {
  if (wizard === shifterCalib) shifterCalib.cancel();   // also drops a pending step pause
  else calib.active = false;
  closeWizard();
}
/** After Lanjut / Lewati the shifter wizard takes the focus back for the same reason as openWizard. */
function refocusShifterWizard() { if (wizard === shifterCalib) calibPanel.focus(); }
const PAD_ALERT_S = 2.5;   // how long #padStatus stays red after Kalibrasi setir finds no pad
let padAlertTimer = 0;
function flagPadStatus() {
  $('padStatus').classList.add('alert');
  clearTimeout(padAlertTimer);
  padAlertTimer = setTimeout(() => $('padStatus').classList.remove('alert'), PAD_ALERT_S * 1000);
}
$('btnCalib').onclick = () => {
  if (wizard || btnmapOpen) return;
  if (calib.start()) { openWizard(calib, 'Kalibrasi setir', $('btnCalib')); return; }
  toast('Setir tidak terdeteksi');
  flagPadStatus();
};
$('btnCalibShifter').onclick = () => {
  if (wizard) return;
  shifterCalib.start();   // always true: a keyboard shifter needs no gamepad
  openWizard(shifterCalib, 'Kalibrasi shifter', $('btnCalibShifter'));
};
$('calibNext').onclick = () => { wizard?.confirm(); refocusShifterWizard(); };
$('calibSkip').onclick = () => { wizard?.skip(); refocusShifterWizard(); };
$('calibCancel').onclick = () => cancelWizard();

// "Tombol G29" screen: one row per button action (button-map.js), Ubah records the next press
const binder = new ButtonBinder();
let btnmapOpen = false, btnmapShown = null;
const resolvePad = role => input.padFor(role)?.id ?? role.device;
function setBtnmapMsg(m) { if ($('btnmapMsg').textContent !== m) $('btnmapMsg').textContent = m; }
function renderButtonMap() {
  const buttons = input.map.buttons ?? {};
  const html = BUTTON_ACTIONS.map(a => {
    const role = buttons[a.key];
    const pad = role ? input.padFor(role) : null;
    const waiting = binder.key === a.key;
    const text = waiting ? 'Tekan tombol… (Esc batal)' : bindingText(role, pad, !!pad && isWheelId(pad.id));
    return `<tr data-key="${a.key}"><td>${a.label}</td><td class="kbd">${a.kbd}</td>`
      + `<td class="bind${waiting ? ' wait' : ''}">${escapeHtml(text)}</td>`
      + `<td class="ops"><button data-op="set" data-key="${a.key}">Ubah</button>`
      + `<button class="ghost" data-op="clear" data-key="${a.key}"${role ? '' : ' disabled'}>Hapus</button></td></tr>`;
  }).join('');
  if (html !== btnmapShown) { $('btnmapRows').innerHTML = html; btnmapShown = html; }
  for (const tr of $('btnmapRows').rows) tr.classList.toggle('on', isBound(buttons[tr.dataset.key]));
}
/** The mapped button is down right now. */
function isBound(role) { return !!role && role.index != null && !!input.padFor(role)?.buttons[role.index]?.pressed; }
function saveButtons(buttons) {
  input.setMap({ ...input.map, buttons });
  saveMapping(input.map);
}
function cancelBinding() { binder.cancel(); setBtnmapMsg('Dibatalkan.'); }
function openButtonMap() {
  if (wizard) return;
  btnmapOpen = true; btnmapShown = null;
  setBtnmapMsg(listPads().length ? 'Pilih fungsi yang mau diubah.' : NO_PAD_TEXT);
  $('btnmap').classList.remove('hidden');
  renderButtonMap();
  $('btnmap').querySelector('.panel').focus();
}
function closeButtonMap() {
  binder.cancel(); btnmapOpen = false;
  $('btnmap').classList.add('hidden');
  $('btnButtons').focus();
}
function tickButtonMap() {
  const r = binder.tick(listPads(), shifterButtonKeys(input.map.shifter));
  if (r?.owned) setBtnmapMsg(`Tombol #${r.owned.index} dipakai shifter, pilih tombol lain.`);
  else if (r) {
    const { buttons, moved } = assignButton(input.map.buttons ?? {}, r.key, r.binding, resolvePad);
    saveButtons(buttons);
    const from = moved.length ? ` (dilepas dari ${moved.map(actionLabel).join(', ')})` : '';
    setBtnmapMsg(`Tombol #${r.binding.index} sekarang untuk ${actionLabel(r.key)}${from}.`);
  }
  renderButtonMap();
}
$('btnButtons').onclick = () => openButtonMap();
$('btnmapDone').onclick = () => closeButtonMap();
$('btnmapRows').onclick = e => {
  const b = e.target.closest('button[data-op]');
  if (!b) return;
  const key = b.dataset.key;
  if (b.dataset.op === 'set') {
    if (!listPads().length) { setBtnmapMsg(NO_PAD_TEXT); return; }
    binder.start(key, listPads());
    setBtnmapMsg(`Tekan tombol untuk ${actionLabel(key)}.`);
  } else {
    binder.cancel();
    saveButtons({ ...(input.map.buttons ?? {}), [key]: null });
    setBtnmapMsg(`${actionLabel(key)} tidak lagi memakai tombol.`);
  }
  renderButtonMap();
  $('btnmap').querySelector('.panel').focus();   // Space on a focused Ubah would click it again
};

// Device panel: one block per pad. Rewritten only when its HTML changes; it holds no buttons.
let devicesShown = null;
function renderDevicesMonitor() {
  const pads = listPads();
  const { noPad, blocks } = describeDevices({
    pads,
    map: input.map,
    owners: roleOwners(input.map, role => input.padFor(role)),
    lever: input.state.lever,
    handbrake: input.shifterHandbrake(),
  });
  const status = $('padStatus');
  if (noPad && status.textContent !== NO_PAD_TEXT) status.textContent = NO_PAD_TEXT;
  status.classList.toggle('hidden', !noPad);
  const html = devicesHtml(blocks);
  if (html !== devicesShown) { $('devices').innerHTML = html; devicesShown = html; }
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

// ---------------------------------------------------------------- minimap (minimap.js)
const mm = $('minimap').getContext('2d');

// ---------------------------------------------------------------- collisions
function carCircles(x, z, h) { const fx = Math.sin(h), fz = Math.cos(h); return [[x + fx * 1.25, z + fz * 1.25], [x - fx * 1.25, z - fz * 1.25], [x, z]]; }
function checkCollision() {
  const pc = carCircles(car.x, car.z, car.h);
  for (const c of activeTraffic().cars) {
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

// Gear keys / G29 gear buttons, then the shifter lever (it wins in the same frame), then the start
// key, using this frame's clutch (null = auto clutch)
function applyDriverActions(a, clutch, inp, dt) {
  const d = car.drivetrain;
  if (a.gear === 'up') d.shiftUp(clutch);
  else if (a.gear === 'down') d.shiftDown(clutch);
  else if (a.gear != null) d.requestGear(a.gear, clutch);
  const resyncing = leverResync.step(inp.shifterConnected, dt);
  if (inp.lever === undefined) gate.sync(null);   // no shifter mapped (or its mapping was reset)
  else if (resyncing) gate.sync(inp.lever);   // shifter just plugged back in (spec §10 no. 4)
  else gate.update(inp.lever, g => d.requestGear(g, clutch), inp.leverTapped);
  if (a.start) d.start(clutch);
}

// A shifter the browser sees but the mapping does not know moves no gear: say so the first time
// one of its buttons is pressed in a scenario.
function hintUncalibratedShifter() {
  if (shifterHintShown || input.map.shifter) return;   // mapped shifter: nothing to hint, skip the scan
  const owners = roleOwners(input.map, role => input.padFor(role));
  if (!uncalibratedShifterPad({ pads: listPads(), map: input.map, owners })) return;
  shifterHintShown = true;
  toast(SHIFTER_UNCALIBRATED_TOAST);
}

function clearWarn() { warnT = 0; $('warn').classList.remove('on'); }

function showDrivetrainEvents() {
  for (const ev of car.drivetrain.drainEvents()) {
    if (ev === 'started') clearWarn();   // engine is running again, the stall / refused hint is stale
    else if (ev === 'grind' && gate.isBlocked) continue;   // the lever warning says how to fix it
    else if (ev === 'stall') { engineShake.stall(); warn(handbrakeWatch.stallText() ?? EVENT_WARN.stall, EVENT_WARN_HOLD_S); }   // lurch the wheel, name the cause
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

// "Handbrake latched" tag at A on a real map; touches the DOM only when the state flips. Like the
// engine-off banner, it re-inserts its text when it turns on so the aria-live region announces it.
// The text goes in after the tag is shown, because the tag is display: none while off.
let handbrakeTagOn = false;
function setHandbrakeTag(on) {
  if (on === handbrakeTagOn) return;
  handbrakeTagOn = on;
  const el = $('handbrakeTag');
  el.classList.toggle('on', on);
  el.setAttribute('aria-hidden', String(!on));
  if (on) el.replaceChildren(el.textContent);
}

// Clutch bar = how far the clutch is pressed: the pedal itself, or (auto clutch) 1 - engage
function clutchBarLevel(clutch) { return clutchPedalLevel(clutch, car.drivetrain.engage); }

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
  $('hbLamp').classList.toggle('on', !!inp.handbrake || (Boolean(maps.session) && handbrakeLatch.latched));   // Space, P, the mapped button, or the start latch
  $('src').textContent = inp.source === 'pad' ? (ffb.connected ? 'G29 + FFB' : 'setir/gamepad') : 'keyboard';
  setEngineBanner(d.engineOn);
  setHandbrakeTag(Boolean(maps.session) && handbrakeLatch.latched);
}

function renderHud(inp, dt, road) {
  const blink = (t * 2.6) % 1 < 0.5;
  if (indicator && blink !== tickPhase) audio.tick(blink);
  tickPhase = blink;
  $('indL').classList.toggle('on', indicator === 'L' && blink);
  $('indR').classList.toggle('on', indicator === 'R' && blink);
  renderDash(inp);
  routeHud.render({ instruction: exam ? exam.instruction() : null, car, road });
  warnT -= dt; if (warnT <= 0) $('warn').classList.remove('on');
  drawMinimap(mm, { car, world: getWorld(), route: maps.session?.route, traffic: activeTraffic(), scn, tileRoads: maps.session?.roads });
}

// ---------------------------------------------------------------- main loop
// One simulation step while a scenario is running: controls, physics, collisions, exam, outputs
const SURFACE_DRAG = { verge: 0.5, offroad: 1.0, 'hill-verge': 0.5, 'hill-grass': 1.0 };
function simulate(inp, dt) {
  const a = inp.actions;
  if (a.indLeft) { indicator = indicator === 'L' ? null : 'L'; indMaxSteer = 0; }
  if (a.indRight) { indicator = indicator === 'R' ? null : 'R'; indMaxSteer = 0; }
  if (a.reset) {
    if (maps.session) { startHold.reset(car, maps.session, resetCar); handbrakeLatch.engage(); } else resetCar(startPose(scn));
    clearWarn();
    if (maps.session) routeHud.start(maps.session);
  }
  applyDriverActions(a, inp.clutch, inp, dt);
  hintUncalibratedShifter();
  // Self-cancelling indicator: turn in the signalled direction past ~110°, then unwind
  if (indicator) {
    const inDir = indicator === 'R' ? inp.steer : -inp.steer;
    indMaxSteer = Math.max(indMaxSteer, inDir * settings.range / 2);
    if (indMaxSteer > 110 && inDir * settings.range / 2 < 20) indicator = null;
  }

  const handbrake = effectiveHandbrake(inp.handbrake);
  const q = roadQuery(car.x, car.z);
  const edge = mapEdge(dt);   // null off the map
  const drag = Math.max(SURFACE_DRAG[q.zone] ?? 0, edge?.drag ?? 0);
  if (!startHold.holds(car, maps.session)) car.update(dt, { ...inp, handbrake, wheelRangeDeg: settings.range }, drag, edge);
  maps.session?.streamer.update(car.x, car.z);   // async loads; meshes are built one per frame in render.js
  showDrivetrainEvents();
  if (edge?.message) warn(edge.message);   // re-armed every frame at the map edge
  if (gate.isBlocked) warn(LEVER_WARN);   // re-armed every frame while the lever sits in a refused gear
  const d = car.drivetrain;
  const hb = handbrakeWatch.update({ handbrake, engineOn: d.engineOn, gear: d.gear, throttle: inp.throttle, engage: d.engage }, dt);
  if (hb) warn(hb);
  const roll = rollWatch.update(d.gear, d.v, dt);
  if (roll) warn(roll);   // last: rolling away is the most urgent warning

  // Central island: push the car back out (only worlds that have the roundabout island)
  const r = Math.hypot(car.x, car.z);
  let kerb = false;
  if (getWorld().hasIsland && r < GEO.islandR + 0.9) { const k = (GEO.islandR + 0.9) / r; car.x *= k; car.z *= k; car.v *= 0.6; kerb = true; car.sync(); }

  const hit = checkCollision();
  if (hit) {
    car.v *= -0.2; jolt = 0.9; joltDir = hit.side > 0 ? -1 : 1;
    const rx = hit.c.x - car.x, rz = hit.c.z - car.z, d = Math.hypot(rx, rz) || 1;
    car.x -= rx / d * 0.25; car.z -= rz / d * 0.25; car.sync();
  }
  updateTraffic(dt);
  exam?.update(dt, car, indicator, traffic, !!hit);

  // Force feedback + rev LEDs
  jolt = Math.max(0, jolt - dt * 5);
  // Keyboard steering: the wheel isn't being used, so don't push it around (inp.steer is kbSteer).
  const engine = engineShake.update(dt, { engineOn: d.engineOn, gear: d.gear, engage: d.engage, locked: d.locked, rpm: d.rpm });
  ffb.setForce(inp.source !== 'pad' ? 0 : computeForce(car, inp, { rumble: SURFACE_DRAG[q.zone] > 0, kerb, jolt, joltDir, engine, rangeDeg: settings.range }, t));
  updateEngineOutputs(inp.throttle);
  renderHud(inp, dt, q.road);
}

let last = performance.now();
let tickPhase = false;
function frame(now) {
  // The first frame's timestamp can be earlier than `last` (taken when the module loaded), and a
  // negative dt would run the keyboard clutch ramp backwards, so dt never goes below 0.
  fpsMeter.frame(now - last);   // real frame time, before the 50 ms simulation clamp
  fpsOverlay.update(now);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now; t += dt;
  const inp = input.poll(dt);
  if (wizard?.active) wizard.tick();
  if (btnmapOpen) tickButtonMap();
  else if (inp.actions.pause && !wizard) togglePause();   // mapped pause button, like Esc
  if (!$('menu').classList.contains('hidden')) renderDevicesMonitor();

  driveLayer?.step();   // index map tiles for AI traffic, ~1 ms a frame, also while halted
  // A halt redraws the speed panel once (0 km/j); a pause leaves the HUD as it was (sim-halt.js)
  simulateOrHalt({ running, paused }, {
    simulate: () => { simulate(inp, dt); poses.remember(car); },
    halt: haltOnWorldError,
    renderDash: () => renderDash(inp),
  });

  // Head look (Z / C or the mapped look buttons) for checking right at the give-way line, X glances down at the dials
  look += (inp.look - look) * Math.min(1, dt * 8);
  down += ((input.keys.has('KeyX') ? 1 : 0) - down) * Math.min(1, dt * 8);
  const pedals = { clutch: clutchBarLevel(inp.clutch), brake: inp.brake, throttle: inp.throttle };

  view.render(car, activeTraffic(), { look, down, pedals, dt });   // syncs the car, cockpit and traffic meshes, places the head, draws
  requestAnimationFrame(frame);
}

// Idle background: show the roundabout with traffic behind the menu
showIdleRoundabout();
requestAnimationFrame(frame);
// Keep the idle scene alive behind the menu
setInterval(() => { if (!running) traffic.update(1 / 30, car); }, 1000 / 30);

window.__sim = {
  car, traffic, input, ffb, gate, startScenario, startMap, SCENARIOS, view,
  get exam() { return exam; }, get map() { return maps.session; }, get world() { return getWorld(); },
  get mapTraffic() { return mapTraffic; },
  /** QA debug hook: topView(x, z, heightM) looks straight down at session point (x, z); topView(null) is the cockpit again. */
  topView: (x, z, heightM) => view.setTopView(x == null ? null : { x, z, h: heightM }, (px, pz) => getWorld().heightAt(px, pz)),
};
