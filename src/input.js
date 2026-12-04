// Input layer: keyboard + Gamepad API (Logitech G29 or any wheel/controller), with a saved calibration.
// Axis/button indices for the G29 differ by OS, browser and the PS3/PS4 switch, so a calibration
// wizard captures the real indices and pedal ranges instead of trusting a hard-coded map.

import { listPads, padById, findWheel, isWheelId } from './devices.js';
import { loadMapping, saveMapping, resetMapping, migrateKey, needsGearButtonsHint } from './mapping.js';
import { LeverReader, shifterKeyCodes } from './shifter.js';
import { shifterButtonKeys, assignButton } from './button-map.js';

// main.js imports these from here; mapping.js owns them (and the old-key migration) now.
export { loadMapping, saveMapping, resetMapping, migrateKey };

/**
 * Gamepad ids findWheel() skips: the mapped shifter's pad, unless its id looks like a wheel. A
 * shifter that reports as buttons on the wheel's own gamepad (spec §10 no. 2) keeps that pad the
 * wheel; a separate shifter pad such as the A7 is never picked as the wheel.
 */
function shifterIds(map) {
  const id = map?.shifter?.device;
  return new Set(id && !isWheelId(id) ? [id] : []);
}

const clamp01 = v => Math.min(1, Math.max(0, v));

const CLUTCH_PRESS_S = 0.15;    // Shift held: keyboard clutch 0 → 1 in this time
const CLUTCH_RELEASE_S = 2.0;   // Shift released: keyboard clutch 1 → 0 in this time
const KEY_GEARS = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5, Digit6: 6, KeyN: 'N', KeyR: 'R' };
const PAD_EDGE_ACTIONS = ['indLeft', 'indRight', 'reset', 'start', 'pause'];   // old buttons.reverse is ignored
const OVERRIDE_KEYS = ['throttle', 'brake', 'clutch'];
const HANDBRAKE_AXIS_ON = 0.5;  // axis handbrake: on past this share of its travel

/**
 * Keyboard actions from this frame's keydown edges.
 * @param {Record<string, boolean>} ev keyboard edges since the last poll
 * @returns {{indLeft: boolean, indRight: boolean, reset: boolean, start: boolean, pause: boolean, gear: ('N'|1|2|3|4|5|6|'R'|'up'|'down'|null)}}
 */
function keyboardActions(ev) {
  let gear = null;
  for (const code of Object.keys(KEY_GEARS)) if (ev[code]) gear = KEY_GEARS[code];
  return { indLeft: !!ev.KeyQ, indRight: !!ev.KeyE, reset: !!ev.Backspace, start: !!ev.KeyI, pause: false, gear };   // Esc is handled in main.js
}

/** Pressed state of every button of a pad. */
const pressedButtons = pad => pad.buttons.map(b => b.pressed);

export class Input {
  constructor() {
    this.keys = new Set();
    this.setMap(loadMapping());
    this.state = { steer: 0, throttle: 0, brake: 0, clutch: 0, handbrake: false, source: 'keyboard', steerVel: 0 };
    /** Test hook (spec §9.2): `{ throttle?, brake?, clutch? }` replaces those state values at the end of poll(). */
    this.override = null;
    this.kbClutch = 0;            // Shift ramp, 0..1
    this.wasAutoClutch = true;    // last pad clutch value was null (auto); a Shift press then starts at 1
    this.edges = {};              // button edge events this frame
    /** Keyboard codes that went down since the previous poll (new Set every poll). */
    this.frameKeyDowns = new Set();
    /** Pressed buttons of every pad at the previous poll, by gamepad id. */
    this.prevButtons = new Map();
    this.pedalSeen = { throttle: false, brake: false, clutch: false, handbrake: false };
    this.kbSteer = 0;
    addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.edges[e.code] = true;
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('gamepadconnected', e => console.log('[input] gamepad connected:', e.gamepad.id, 'axes', e.gamepad.axes.length, 'buttons', e.gamepad.buttons.length));
  }

  /**
   * Replaces the mapping and rebuilds the lever reader and the keyboard codes the shifter owns.
   * A `shifter` equal (as JSON) to the one the current reader was built from keeps that reader,
   * so a momentary lever does not drop back to neutral. A malformed `shifter` object
   * (TypeError/RangeError) is treated as no shifter, with one console.warn. Any other error
   * propagates. The shifter object is first read inside the try block, so that rule covers it.
   * @param {object} map MappingV2
   */
  setMap(map) {
    const { lever, shifterKeys, shifterJson } = this;
    this.map = map;
    this.lever = null;
    this.shifterKeys = new Set();
    this.shifterJson = null;
    if (!map.shifter) return;
    try {
      const json = JSON.stringify(map.shifter);
      const same = lever && json === shifterJson;
      this.lever = same ? lever : new LeverReader(map.shifter);
      this.shifterKeys = same ? shifterKeys : shifterKeyCodes(map.shifter);
      this.shifterJson = json;
    } catch (err) {
      if (!(err instanceof TypeError || err instanceof RangeError)) throw err;
      this.lever = null;
      this.shifterKeys = new Set();
      this.shifterJson = null;
      console.warn(`[input] shifter mapping ignored: ${err.message}`);
    }
  }

  /**
   * The pad a role reads: the one with that `id`, or the wheel (never the shifter) for `device: null`.
   * A saved id that is not connected gives null.
   * @param {{ device?: string|null }} role
   * @returns {Gamepad|null}
   */
  padFor(role) {
    if (role?.device == null) return findWheel(shifterIds(this.map));
    return padById(role.device);
  }

  // Pedal value 0..1 from raw axis using calibrated released/pressed values.
  pedal(pad, cfg, name) {
    if (!pad || cfg?.axis == null || cfg.axis >= pad.axes.length) return 0;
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
    const m = this.map;
    const wheel = this.padFor(m.steer);
    const s = this.state;
    const prevSteer = s.steer;
    const kb = this.readKeyboard(dt);
    const { actions } = kb;
    let { steer, throttle, brake, clutch } = kb;
    let source = 'keyboard';

    if (wheel && wheel.axes.length) {
      let st = wheel.axes[m.steer.axis] ?? 0;
      if (m.steer.invert) st = -st;
      if (Math.abs(st) < m.steer.deadzone) st = 0;
      const pT = this.pedal(this.padFor(m.throttle), m.throttle, 'throttle');
      const pB = this.pedal(this.padFor(m.brake), m.brake, 'brake');
      const usingPad = Math.abs(st) > 0.01 || pT > 0 || pB > 0 || this.lastSource === 'pad';
      if (usingPad && !kb.driving) {
        steer = st; throttle = pT; brake = pB; source = 'pad';
        this.lastSource = 'pad';
      }
      clutch = this.padClutch(kb.shiftHeld);
      s.padId = wheel.id;
    } else {
      s.padId = null;
      this.lastSource = null;
    }
    this.padButtonActions(actions);
    this.readShifter(s);

    s.steer = Math.max(-1, Math.min(1, steer));
    s.steerVel = (s.steer - prevSteer) / Math.max(dt, 1e-3);
    s.throttle = throttle; s.brake = brake; s.clutch = clutch; s.source = source;
    s.handbrake = this.keys.has('Space') || this.shifterHandbrake() || this.padHeld('handbrake');
    s.look = this.lookTarget();
    s.actions = actions;
    this.applyOverride();
    return s;
  }

  /**
   * Keyboard part of a frame. Takes the key edges since the last poll (and refreshes
   * frameKeyDowns), steps the keyboard steering and the Shift clutch ramp. Codes the shifter
   * owns are left out of every keyboard role.
   * @param {number} dt seconds
   * @returns {{steer: number, throttle: number, brake: number, clutch: number, shiftHeld: boolean,
   *   driving: boolean, actions: object}} `driving` is true while a steer, throttle or brake key is held
   */
  readKeyboard(dt) {
    const ev = { ...this.edges };
    this.edges = {};
    this.frameKeyDowns = new Set(Object.keys(ev));
    const held = code => this.keys.has(code) && !this.shifterKeys.has(code);
    const keyEdges = {};
    for (const code of Object.keys(ev)) if (!this.shifterKeys.has(code)) keyEdges[code] = true;
    const kL = held('KeyA') || held('ArrowLeft');
    const kR = held('KeyD') || held('ArrowRight');
    const kT = held('KeyW') || held('ArrowUp');
    const kB = held('KeyS') || held('ArrowDown');
    const target = (kR ? 1 : 0) - (kL ? 1 : 0);
    const rate = target === 0 ? 2.2 : 1.1;           // self-centre faster than turn-in
    this.kbSteer += Math.sign(target * 0.35 - this.kbSteer) * Math.min(Math.abs(target * 0.35 - this.kbSteer), rate * dt);
    const shiftHeld = held('ShiftLeft') || held('ShiftRight');
    this.stepClutchRamp(shiftHeld, dt);
    return {
      steer: this.kbSteer, throttle: kT ? 1 : 0, brake: kB ? 1 : 0, clutch: this.kbClutch, shiftHeld,
      driving: kL || kR || kT || kB, actions: keyboardActions(keyEdges),
    };
  }

  /**
   * Lever fields of the state: `lever` is undefined without a shifter (also when `this.map` was
   * replaced without setMap and has none), null for neutral or an unplugged shifter. The reader
   * gets copies, never this.keys or other internal objects.
   * @param {object} s state, mutated
   */
  readShifter(s) {
    const cfg = this.map.shifter;
    if (!this.lever || !cfg) { s.lever = undefined; s.leverTapped = false; s.shifterConnected = true; return; }
    const pad = cfg.mode === 'keys' ? null : padById(cfg.device);
    let sample = null;
    if (cfg.mode === 'keys') sample = { heldKeys: new Set(this.keys), keyDowns: new Set(this.frameKeyDowns) };
    else if (pad && cfg.mode === 'buttons') sample = { buttons: pressedButtons(pad) };
    else if (pad) sample = { axes: [...pad.axes] };
    s.lever = this.lever.read(sample);
    s.leverTapped = this.lever.tapped;
    s.shifterConnected = cfg.mode === 'keys' || !!pad;
  }

  /**
   * True while the button mapped to `key` (map.buttons) is down. A role whose pad is not
   * connected is not down.
   * @param {string} key
   * @returns {boolean}
   */
  padHeld(key) {
    const role = this.map.buttons?.[key];
    if (!role || role.index == null) return false;
    return !!this.padFor(role)?.buttons[role.index]?.pressed;
  }

  /** Head look: 1 = left (Z or the lookLeft button), -1 = right (C or lookRight), 0 = ahead. */
  lookTarget() {
    if (this.keys.has('KeyZ') || this.padHeld('lookLeft')) return 1;
    if (this.keys.has('KeyC') || this.padHeld('lookRight')) return -1;
    return 0;
  }

  /** True while the shifter's own handbrake (button, key or axis past HANDBRAKE_AXIS_ON) is active. */
  shifterHandbrake() {
    const hb = this.map.shifter?.handbrake;
    if (!hb || !this.lever) return false;
    if (hb.kind === 'key') return this.keys.has(hb.code);
    const pad = padById(hb.device);
    if (hb.kind === 'button') return !!pad?.buttons[hb.index]?.pressed;
    if (hb.kind === 'axis') return this.pedal(pad, hb, 'handbrake') > HANDBRAKE_AXIS_ON;
    return false;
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
   * Clutch value while the wheel is connected.
   * Calibrated clutch pedal → pedal, or the Shift ramp if that is pressed further.
   * No clutch pedal (auto clutch): null, or 1 while Shift is held. Pressing Shift out of auto mode
   * jumps straight to 1 (a ramp from 0 would engage the clutch for a few frames and stall the
   * engine); releasing it returns to null at once, so the auto clutch takes over again.
   * @param {boolean} shiftHeld
   * @returns {number|null}
   */
  padClutch(shiftHeld) {
    const cfg = this.map.clutch;
    if (cfg?.axis != null) {
      this.wasAutoClutch = false;
      return Math.max(this.pedal(this.padFor(cfg), cfg, 'clutch'), this.kbClutch);
    }
    if (!shiftHeld) { this.kbClutch = 0; this.wasAutoClutch = true; return null; }
    if (this.wasAutoClutch) this.kbClutch = 1;
    this.wasAutoClutch = false;
    return this.kbClutch;
  }

  /**
   * Adds this frame's calibrated button presses (rising edges, tracked per device) to `actions`.
   * A role whose device is not connected stays dead. gearUp / gearDown / neutral become
   * `actions.gear = 'up' | 'down' | 'N'`.
   * @param {object} actions mutated in place (built fresh by poll() each frame)
   */
  padButtonActions(actions) {
    const mb = this.map.buttons ?? {};
    const now = new Map();
    for (const pad of listPads()) if (!now.has(pad.id)) now.set(pad.id, pressedButtons(pad));
    const edge = role => {
      const pad = role && this.padFor(role);
      if (!pad || role.index == null) return false;
      return !!now.get(pad.id)?.[role.index] && !this.prevButtons.get(pad.id)?.[role.index];
    };
    for (const k of PAD_EDGE_ACTIONS) if (edge(mb[k])) actions[k] = true;
    if (edge(mb.gearUp)) actions.gear = 'up';
    if (edge(mb.gearDown)) actions.gear = 'down';
    if (edge(mb.neutral)) actions.gear = 'N';
    this.prevButtons = now;
  }

  /** Test hook: copies each defined key of `this.override` over `this.state` (null clutch = auto). */
  applyOverride() {
    const o = this.override;
    if (!o) return;
    for (const k of OVERRIDE_KEYS) if (o[k] !== undefined) this.state[k] = o[k];
  }
}

// ------------------------------------------------------------- calibration wizard
// Steps capture: steering axis, throttle, brake, (optional clutch), and buttons, from any
// connected gamepad. Each recorded role stores the `id` of the pad it came from.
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
    if (!listPads().length) { this.ui.calibMsg('Setir tidak terdeteksi. Hubungkan G29, tekan salah satu tombolnya, lalu coba lagi.'); return false; }
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    this.newMap = structuredClone(this.input.map);
    this.newMap.v = 2;
    this.newMap.buttons ??= {};
    delete this.newMap.buttons.reverse;   // old D/R button, no longer used
    this.firstSign = null;
    this.steps.forEach(s => { s.skipped = false; });
    this.i = 0;
    this.active = true;
    this.begin();
    return true;
  }

  /**
   * Records the resting state of every connected pad (per `id`) for the current step.
   * Does nothing once the wizard is no longer active (main.js cancels it with `active = false`).
   */
  begin() {
    this.pauseTimer = null;
    if (!this.active) return;
    const step = this.steps[this.i];
    this.base = new Map(); this.min = new Map(); this.max = new Map(); this.baseButtons = new Map();
    listPads().forEach(pad => this.trackPad(pad));
    this.ui.calibStep(this.i + 1, this.steps.length, step.text, !!step.optional);
  }

  /** Starts tracking a pad the first time the step sees it (also one plugged in mid-step). */
  trackPad(pad) {
    if (this.base.has(pad.id)) return;
    this.base.set(pad.id, [...pad.axes]);
    this.min.set(pad.id, [...pad.axes]);
    this.max.set(pad.id, [...pad.axes]);
    this.baseButtons.set(pad.id, pressedButtons(pad));
  }

  /** `id#index` keys of the buttons the shifter already owns (gears and handbrake). */
  shifterButtonKeys() {
    return shifterButtonKeys(this.newMap.shifter);
  }

  /** One frame of the wizard. Idle during the pause between steps (see next()). */
  tick() {
    if (!this.active || this.pauseTimer != null) return;
    const pads = listPads(); if (!pads.length) return;
    const step = this.steps[this.i];
    pads.forEach(pad => {
      this.trackPad(pad);
      const lo = this.min.get(pad.id), hi = this.max.get(pad.id);
      pad.axes.forEach((v, k) => { lo[k] = Math.min(lo[k] ?? v, v); hi[k] = Math.max(hi[k] ?? v, v); });
    });
    if (step.kind === 'button') return this.tickButton(pads, step);
    this.tickAxis(pads, step);
  }

  tickButton(pads, step) {
    const owned = this.shifterButtonKeys();
    for (const pad of pads) {
      const base = this.baseButtons.get(pad.id);
      const k = pad.buttons.findIndex((b, idx) => b.pressed && !base[idx] && !owned.has(`${pad.id}#${idx}`));
      if (k < 0) continue;
      // One button, one action: a button chosen here leaves any other action that had it
      const resolve = role => this.input.padFor(role)?.id ?? role.device;
      this.newMap.buttons = assignButton(this.newMap.buttons, step.key, { device: pad.id, index: k }, resolve).buttons;
      this.ui.calibMsg(`Tombol #${k} dipilih.`);
      this.next();
      return;
    }
  }

  /** Axis steps: pick the axis, on any pad, with the biggest swing not already assigned. */
  tickAxis(pads, step) {
    const used = this.usedAxes();
    let best = null, swing = 0;
    for (const pad of pads) {
      pad.axes.forEach((_, k) => {
        const sw = this.max.get(pad.id)[k] - this.min.get(pad.id)[k];
        if (!used.has(`${pad.id}#${k}`) && sw > swing) { swing = sw; best = { pad, k }; }
      });
    }
    if (!best || swing < 0.6) { this.ui.calibMsg('Menunggu gerakan…'); return; }
    const { pad, k } = best;
    const base = this.base.get(pad.id)[k], now = pad.axes[k];
    // Steering direction: the user turns LEFT first, so the first big swing tells us the sign
    if (step.kind === 'axis' && this.firstSign == null && Math.abs(now - base) > 0.5) this.firstSign = { device: pad.id, axis: k, sign: Math.sign(now - base) };
    const settled = Math.abs(now - base) < 0.12 || (step.kind === 'axis' && Math.abs(now) < 0.1);
    this.ui.calibMsg(`Axis #${k} terdeteksi (rentang ${swing.toFixed(2)}). ${settled ? 'Klik Lanjut.' : 'Kembalikan ke posisi awal.'}`);
    this.candidate = { device: pad.id, best: k, settled };
  }

  /** `id#axis` keys of the axes earlier steps already took. */
  usedAxes() {
    const s = new Set();
    for (let j = 0; j < this.i; j++) {
      const st = this.steps[j];
      if (st.kind === 'button' || st.skipped) continue;
      const role = this.newMap[st.key];
      s.add(`${role.device}#${role.axis}`);
    }
    return s;
  }

  confirm() {
    const step = this.steps[this.i];
    if (step.kind === 'button') return;
    const c = this.candidate;
    if (!c) return;
    const k = c.best, device = c.device;
    if (step.kind === 'axis') {
      const invert = this.firstSign?.device === device && this.firstSign.axis === k && this.firstSign.sign > 0; // left produced + → invert
      this.newMap.steer = { device, axis: k, invert, deadzone: 0 };
    } else {
      const lo = this.min.get(device)[k], hi = this.max.get(device)[k];
      // Released = value at step start (pedal up); pressed = the extreme farthest from released
      let released = this.base.get(device)[k];
      if (released === 0 && (Math.abs(hi) > 0.9 || Math.abs(lo) > 0.9)) {
        // Pedal reported 0 until touched: infer released as the extreme opposite of the pressed one
        released = Math.abs(hi - 0) > Math.abs(lo - 0) ? lo : hi;
        if (released === 0) released = -Math.sign(hi + lo) || 1;
      }
      const pressed = Math.abs(hi - released) > Math.abs(lo - released) ? hi : lo;
      this.newMap[step.key] = { device, axis: k, released, pressed };
    }
    this.next();
  }

  /** Skips an optional step. Pedal → `{ axis: null }`; button → keeps an earlier role, else stores null (asked, none). */
  skip() {
    if (this.pauseTimer != null) return;   // a second click during the pause would skip the step not yet shown
    const st = this.steps[this.i];
    if (!st.optional) return;
    st.skipped = true;
    if (st.kind !== 'button') this.newMap[st.key] = { device: null, axis: null, released: 0, pressed: 1 };
    else if (!(st.key in this.newMap.buttons)) this.newMap.buttons[st.key] = null;
    this.next();
  }

  next() {
    this.candidate = null;
    this.i++;
    if (this.i >= this.steps.length) {
      this.active = false;
      this.input.setMap(this.newMap); saveMapping(this.newMap);
      this.input.pedalSeen = { ...this.input.pedalSeen, throttle: true, brake: true, clutch: true };
      this.ui.calibDone(this.newMap);
      return;
    }
    // Wait for buttons to be released before the next button step; tick() is idle meanwhile
    this.pauseTimer = setTimeout(() => this.begin(), 350);
  }
}
