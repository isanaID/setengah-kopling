// Input layer: keyboard + Gamepad API (Logitech G29 or any wheel/controller), with a saved calibration.
// Axis/button indices for the G29 differ by OS, browser and the PS3/PS4 switch, so a calibration
// wizard captures the real indices and pedal ranges instead of trusting a hard-coded map.

const STORE_KEY = 'setengah-kopling.mapping.v1';

/**
 * Moves a value saved under the project's old name (LeftLane G29) to its new key, once.
 * @param {string} oldKey
 * @param {string} newKey
 */
export function migrateKey(oldKey, newKey) {
  const old = localStorage.getItem(oldKey);
  if (old !== null && localStorage.getItem(newKey) === null) localStorage.setItem(newKey, old);
  localStorage.removeItem(oldKey);
}
migrateKey('leftlane-g29.mapping.v1', STORE_KEY);

// Starting guess only. The wizard overwrites it. (Commonly reported Chrome layout for the G29;
// not verified on every platform.)
const DEFAULT_MAP = {
  steer: { axis: 0, invert: false, deadzone: 0.0 },
  throttle: { axis: 2, released: 1, pressed: -1 },
  brake: { axis: 5, released: 1, pressed: -1 },
  clutch: { axis: 1, released: 1, pressed: -1 },
  buttons: { indLeft: 5, indRight: 4, reset: 9 },   // gearUp/gearDown/start: optional, set by the wizard
};

export function loadMapping() {
  try { const m = JSON.parse(localStorage.getItem(STORE_KEY)); if (m?.steer) return m; } catch {}
  return structuredClone(DEFAULT_MAP);
}
export function saveMapping(m) { localStorage.setItem(STORE_KEY, JSON.stringify(m)); }
export function resetMapping() { localStorage.removeItem(STORE_KEY); return structuredClone(DEFAULT_MAP); }

const GEAR_BUTTON_KEYS = ['gearUp', 'gearDown', 'start'];

/**
 * True when a mapping is saved in localStorage but was made before the wizard asked for the
 * gear-up / gear-down / start buttons (none of the three keys exist). A wizard step the player
 * skipped stores the key as null, so a fresh calibration never triggers the hint.
 * The default mapping (nothing saved) returns false.
 * @returns {boolean}
 */
export function needsGearButtonsHint() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch { return false; }
  if (!saved?.steer) return false;
  const buttons = saved.buttons ?? {};
  return GEAR_BUTTON_KEYS.every(k => !(k in buttons));
}

export function findPad() {
  const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean);
  return pads.find(p => /g29|g920|g923|logitech|046d/i.test(p.id)) || pads[0] || null;
}

const clamp01 = v => Math.min(1, Math.max(0, v));

const CLUTCH_PRESS_S = 0.15;    // Shift held: keyboard clutch 0 → 1 in this time
const CLUTCH_RELEASE_S = 2.0;   // Shift released: keyboard clutch 1 → 0 in this time
const KEY_GEARS = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, KeyN: 'N', KeyR: 'R' };
const PAD_EDGE_ACTIONS = ['indLeft', 'indRight', 'reset', 'start'];   // old buttons.reverse is ignored
const OVERRIDE_KEYS = ['throttle', 'brake', 'clutch'];

/**
 * Keyboard actions from this frame's keydown edges.
 * @param {Record<string, boolean>} ev keyboard edges since the last poll
 * @returns {{indLeft: boolean, indRight: boolean, reset: boolean, start: boolean, gear: ('N'|1|2|3|4|5|6|'R'|'up'|'down'|null)}}
 */
function keyboardActions(ev) {
  let gear = null;
  for (const code of Object.keys(KEY_GEARS)) if (ev[code]) gear = KEY_GEARS[code];
  return { indLeft: !!ev.KeyQ, indRight: !!ev.KeyE, reset: !!ev.Backspace, start: !!ev.KeyI, gear };
}

export class Input {
  constructor() {
    this.keys = new Set();
    this.map = loadMapping();
    this.state = { steer: 0, throttle: 0, brake: 0, clutch: 0, handbrake: false, source: 'keyboard', steerVel: 0 };
    /** Test hook (spec §9.2): `{ throttle?, brake?, clutch? }` replaces those state values at the end of poll(). */
    this.override = null;
    this.kbClutch = 0;            // Shift ramp, 0..1
    this.wasAutoClutch = true;    // last pad clutch value was null (auto); a Shift press then starts at 1
    this.edges = {};              // button edge events this frame
    this.prevButtons = [];
    this.pedalSeen = { throttle: false, brake: false, clutch: false };
    this.kbSteer = 0;
    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.edges[e.code] = true;
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('gamepadconnected', e => console.log('[input] gamepad connected:', e.gamepad.id, 'axes', e.gamepad.axes.length, 'buttons', e.gamepad.buttons.length));
  }

  // Pedal value 0..1 from raw axis using calibrated released/pressed values.
  pedal(pad, cfg, name) {
    if (cfg?.axis == null || cfg.axis >= pad.axes.length) return 0;
    const raw = pad.axes[cfg.axis];
    // Some browsers report 0 for G29 pedals until they are first pressed; ignore until it moves to the released value or beyond
    if (!this.pedalSeen[name]) {
      if (raw === 0 && cfg.released !== 0) return 0;
      this.pedalSeen[name] = true;
    }
    const span = cfg.pressed - cfg.released;
    if (Math.abs(span) < 1e-3) return 0;
    const v = clamp01((raw - cfg.released) / span);
    return v < 0.03 ? 0 : v;
  }

  poll(dt) {
    const pad = findPad();
    const ev = { ...this.edges };   // keyboard edges since last poll
    this.edges = {};
    const s = this.state;
    const prevSteer = s.steer;

    // Keyboard
    const kL = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const kR = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const kT = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const kB = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const target = (kR ? 1 : 0) - (kL ? 1 : 0);
    const rate = target === 0 ? 2.2 : 1.1;           // self-centre faster than turn-in
    this.kbSteer += Math.sign(target * 0.35 - this.kbSteer) * Math.min(Math.abs(target * 0.35 - this.kbSteer), rate * dt);
    let steer = this.kbSteer, throttle = kT ? 1 : 0, brake = kB ? 1 : 0, handbrake = this.keys.has('Space');
    let source = 'keyboard';
    const actions = keyboardActions(ev);
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    this.stepClutchRamp(shiftHeld, dt);
    let clutch = this.kbClutch;

    if (pad && pad.axes.length) {
      const m = this.map;
      let st = pad.axes[m.steer.axis] ?? 0;
      if (m.steer.invert) st = -st;
      if (Math.abs(st) < m.steer.deadzone) st = 0;
      const pT = this.pedal(pad, m.throttle, 'throttle');
      const pB = this.pedal(pad, m.brake, 'brake');
      const usingPad = Math.abs(st) > 0.01 || pT > 0 || pB > 0 || this.lastSource === 'pad';
      if (usingPad && !kL && !kR && !kT && !kB) {
        steer = st; throttle = pT; brake = pB; source = 'pad';
        this.lastSource = 'pad';
      }
      clutch = this.padClutch(pad, shiftHeld);
      this.padButtonActions(pad, actions);
      s.padId = pad.id;
    } else {
      s.padId = null;
      this.lastSource = null;
    }

    s.steer = Math.max(-1, Math.min(1, steer));
    s.steerVel = (s.steer - prevSteer) / Math.max(dt, 1e-3);
    s.throttle = throttle; s.brake = brake; s.clutch = clutch; s.handbrake = handbrake; s.source = source;
    s.actions = actions;
    this.applyOverride();
    return s;
  }

  /**
   * True when a saved mapping predates the gear-up / gear-down / start wizard steps
   * (see the module function of the same name). main.js shows the recalibration toast once.
   * @returns {boolean}
   */
  needsGearButtonsHint() { return needsGearButtonsHint(); }

  /**
   * Keyboard clutch ramp: rises to 1 in CLUTCH_PRESS_S while Shift is held, falls to 0 in
   * CLUTCH_RELEASE_S after it is released, so a keyboard player can feather the bite point.
   * @param {boolean} held
   * @param {number} dt seconds
   */
  stepClutchRamp(held, dt) {
    const v = held ? this.kbClutch + dt / CLUTCH_PRESS_S : this.kbClutch - dt / CLUTCH_RELEASE_S;
    this.kbClutch = clamp01(v);
  }

  /**
   * Clutch value while a pad is connected.
   * Calibrated clutch pedal → pedal, or the Shift ramp if that is pressed further.
   * No clutch pedal (auto clutch): null, or 1 while Shift is held. Pressing Shift out of auto mode
   * jumps straight to 1 (a ramp from 0 would engage the clutch for a few frames and stall the
   * engine); releasing it returns to null at once, so the auto clutch takes over again.
   * @param {Gamepad} pad
   * @param {boolean} shiftHeld
   * @returns {number|null}
   */
  padClutch(pad, shiftHeld) {
    const cfg = this.map.clutch;
    if (cfg?.axis != null) {
      this.wasAutoClutch = false;
      return Math.max(this.pedal(pad, cfg, 'clutch'), this.kbClutch);
    }
    if (!shiftHeld) { this.kbClutch = 0; this.wasAutoClutch = true; return null; }
    if (this.wasAutoClutch) this.kbClutch = 1;
    this.wasAutoClutch = false;
    return this.kbClutch;
  }

  /**
   * Adds this frame's calibrated pad button presses (rising edges) to `actions`.
   * gearUp / gearDown become `actions.gear = 'up' | 'down'`.
   * @param {Gamepad} pad
   * @param {object} actions mutated in place (built fresh by poll() each frame)
   */
  padButtonActions(pad, actions) {
    const mb = this.map.buttons ?? {};
    const b = pad.buttons.map(x => x.pressed);
    const edge = idx => idx != null && b[idx] && !this.prevButtons[idx];
    for (const k of PAD_EDGE_ACTIONS) if (edge(mb[k])) actions[k] = true;
    if (edge(mb.gearUp)) actions.gear = 'up';
    if (edge(mb.gearDown)) actions.gear = 'down';
    this.prevButtons = b;
  }

  /** Test hook: copies each defined key of `this.override` over `this.state` (null clutch = auto). */
  applyOverride() {
    const o = this.override;
    if (!o) return;
    for (const k of OVERRIDE_KEYS) if (o[k] !== undefined) this.state[k] = o[k];
  }
}

// ------------------------------------------------------------- calibration wizard
// Steps capture: steering axis, throttle, brake, (optional clutch), and buttons.
export class Calibrator {
  constructor(input, ui) {
    this.input = input; this.ui = ui;
    this.steps = [
      { key: 'steer', kind: 'axis', text: 'Putar setir penuh ke KIRI lalu penuh ke KANAN, kemudian kembalikan ke tengah.' },
      { key: 'throttle', kind: 'pedal', text: 'Injak pedal GAS sampai penuh, lalu lepas.' },
      { key: 'brake', kind: 'pedal', text: 'Injak pedal REM sampai penuh, lalu lepas.' },
      { key: 'clutch', kind: 'pedal', optional: true, text: 'Opsional: injak pedal KOPLING penuh lalu lepas (atau klik Lewati).' },
      { key: 'indLeft', kind: 'button', text: 'Tekan tombol untuk LAMPU SEIN KIRI (saran: paddle kiri).' },
      { key: 'indRight', kind: 'button', text: 'Tekan tombol untuk LAMPU SEIN KANAN (saran: paddle kanan).' },
      { key: 'gearUp', kind: 'button', optional: true, text: 'Opsional: tombol GIGI NAIK.' },
      { key: 'gearDown', kind: 'button', optional: true, text: 'Opsional: tombol GIGI TURUN.' },
      { key: 'start', kind: 'button', optional: true, text: 'Opsional: tombol START MESIN.' },
      { key: 'reset', kind: 'button', optional: true, text: 'Opsional: tombol untuk reset posisi mobil.' },
    ];
  }

  start() {
    this.pad = findPad();
    if (!this.pad) { this.ui.calibMsg('Setir tidak terdeteksi. Hubungkan G29, tekan salah satu tombolnya, lalu coba lagi.'); return false; }
    this.newMap = structuredClone(this.input.map);
    this.newMap.buttons ??= {};
    delete this.newMap.buttons.reverse;   // old D/R button, no longer used
    this.firstSign = null;
    this.steps.forEach(s => { s.skipped = false; });
    this.i = 0; this.begin();
    this.active = true;
    return true;
  }

  begin() {
    const step = this.steps[this.i];
    const pad = findPad();
    this.base = [...pad.axes];
    this.min = [...pad.axes]; this.max = [...pad.axes];
    this.baseButtons = pad.buttons.map(b => b.pressed);
    this.ui.calibStep(this.i + 1, this.steps.length, step.text, !!step.optional);
  }

  tick() {
    if (!this.active) return;
    const pad = findPad(); if (!pad) return;
    const step = this.steps[this.i];
    pad.axes.forEach((v, k) => { this.min[k] = Math.min(this.min[k], v); this.max[k] = Math.max(this.max[k], v); });
    const used = this.usedAxes();
    if (step.kind === 'button') {
      const k = pad.buttons.findIndex((b, idx) => b.pressed && !this.baseButtons[idx]);
      if (k >= 0) { this.newMap.buttons[step.key] = k; this.ui.calibMsg(`Tombol #${k} dipilih.`); this.next(); }
      return;
    }
    // Axis steps: pick the axis with the biggest swing not already assigned
    let best = -1, swing = 0;
    pad.axes.forEach((_, k) => { const sw = this.max[k] - this.min[k]; if (!used.has(k) && sw > swing) { swing = sw; best = k; } });
    if (best < 0 || swing < 0.6) { this.ui.calibMsg('Menunggu gerakan…'); return; }
    const now = pad.axes[best];
    // Steering direction: the user turns LEFT first, so the first big swing tells us the sign
    if (step.kind === 'axis' && this.firstSign == null && Math.abs(now - this.base[best]) > 0.5) this.firstSign = { axis: best, sign: Math.sign(now - this.base[best]) };
    const settled = Math.abs(now - this.base[best]) < 0.12 || (step.kind === 'axis' && Math.abs(now) < 0.1);
    this.ui.calibMsg(`Axis #${best} terdeteksi (rentang ${swing.toFixed(2)}). ${settled ? 'Klik Lanjut.' : 'Kembalikan ke posisi awal.'}`);
    this.candidate = { best, settled };
  }

  usedAxes() {
    const s = new Set();
    for (let j = 0; j < this.i; j++) { const st = this.steps[j]; if (st.kind !== 'button' && !st.skipped) s.add(this.newMap[st.key].axis); }
    return s;
  }

  confirm() {
    const step = this.steps[this.i];
    if (step.kind === 'button') return;
    const c = this.candidate;
    if (!c) return;
    const k = c.best;
    if (step.kind === 'axis') {
      const invert = this.firstSign?.axis === k && this.firstSign.sign > 0; // left produced + → invert
      this.newMap.steer = { axis: k, invert, deadzone: 0 };
    } else {
      // Released = value at step start (pedal up); pressed = the extreme farthest from released
      let released = this.base[k];
      if (released === 0 && (Math.abs(this.max[k]) > 0.9 || Math.abs(this.min[k]) > 0.9)) {
        // Pedal reported 0 until touched: infer released as the extreme opposite of the pressed one
        released = Math.abs(this.max[k] - 0) > Math.abs(this.min[k] - 0) ? this.min[k] : this.max[k];
        if (released === 0) released = -Math.sign(this.max[k] + this.min[k]) || 1;
      }
      const pressed = Math.abs(this.max[k] - released) > Math.abs(this.min[k] - released) ? this.max[k] : this.min[k];
      this.newMap[step.key] = { axis: k, released, pressed };
    }
    this.next();
  }

  /** Skips an optional step. Pedal → `{ axis: null }`; button → keeps an earlier index, else stores null (asked, none). */
  skip() {
    const st = this.steps[this.i];
    if (!st.optional) return;
    st.skipped = true;
    if (st.kind !== 'button') this.newMap[st.key] = { axis: null, released: 0, pressed: 1 };
    else if (!(st.key in this.newMap.buttons)) this.newMap.buttons[st.key] = null;
    this.next();
  }

  next() {
    this.candidate = null;
    this.i++;
    if (this.i >= this.steps.length) {
      this.active = false;
      this.input.map = this.newMap; saveMapping(this.newMap);
      this.input.pedalSeen = { throttle: true, brake: true, clutch: true };
      this.ui.calibDone(this.newMap);
      return;
    }
    // Wait for buttons to be released before the next button step
    setTimeout(() => this.begin(), 350);
  }
}
