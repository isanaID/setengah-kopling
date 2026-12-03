// Shifter calibration wizard: maps an H-pattern shifter (gamepad buttons, keyboard keys or an
// analog grid) to the `shifter` object of the v2 mapping. No DOM: the overlay talks to it through
// `ui` ({ calibStep, calibMsg, calibDone }), the same shape as the wheel wizard in input.js.

import { listPads, isWheelId } from './devices.js';
import { saveMapping } from './mapping.js';
import { LeverReader } from './shifter.js';

const PAUSE_MS = 350;        // pause after each step; tick(), confirm() and skip() are idle meanwhile
const AXIS_MOVED = 0.5;      // an axis this far from its neutral value counts as moved
const POINT_TAKEN = 0.2;     // a grid point closer than this to a recorded gear is that gear
const RADIUS_SHARE = 0.4;    // grid radius = this share of the shortest gear-to-gear distance
const IGNORED_KEYS = new Set(['Escape', 'Tab', 'Enter']);

const gearStep = (key, label, optional) => ({ key, optional, text: `Masukkan tuas ke ${label}.` });
const STEPS = [
  { key: 'neutral', optional: false, text: 'Biarkan tuas di NETRAL, lalu klik Lanjut.' },
  gearStep('1', 'GIGI 1', false),
  ...['2', '3', '4', '5', '6'].map(g => gearStep(g, `GIGI ${g}`, true)),
  gearStep('R', 'R', true),
  { key: 'handbrake', optional: true, text: 'Opsional: pasang REM TANGAN (posisi P di shifter), atau klik Lewati.' },
];

// Wheel roles whose inputs are never a gear or the handbrake, with their names for the player.
const AXIS_ROLE_NAMES = { steer: 'setir', throttle: 'gas', brake: 'rem', clutch: 'kopling' };
const BUTTON_ROLE_NAMES = {
  indLeft: 'sein kiri', indRight: 'sein kanan', reset: 'reset',
  gearUp: 'gigi naik', gearDown: 'gigi turun', start: 'start',
};

const pressedButtons = pad => pad.buttons.map(b => b.pressed);
/** Euclidean distance; components that are not finite numbers (NaN axes) are left out. */
const distance = (a, b) => Math.hypot(...a.map((v, i) => {
  const d = v - (b[i] ?? 0);
  return Number.isFinite(d) ? d : 0;
}));
const takenMsg = (what, gear) => `${what} sudah dipakai gigi ${gear}, menunggu yang lain`;
const roleMsg = (what, role) => `${what} dipakai ${role}, menunggu yang lain`;
const axisKey = (padId, axis) => `${padId}#a${axis}`;
const buttonKey = (padId, index) => `${padId}#b${index}`;

/**
 * The two axes with the biggest spread among the gear points, lowest index first. Ties go to
 * the spread with the neutral point included, so a single gear point still picks the axis it moved.
 * An axis with a value that is not a finite number, or one `skip(k)` names, is never picked.
 * @param {number[][]} points full axis vectors of the gears
 * @param {number[]} neutral full axis vector at neutral
 * @param {(k: number) => boolean} [skip] axes left out (those a wheel role owns)
 * @returns {[number, number]}
 */
function pickGridAxes(points, neutral, skip = () => false) {
  const spread = (list, k) => Math.max(...list.map(p => p[k])) - Math.min(...list.map(p => p[k]));
  const withNeutral = [...points, neutral];
  const usable = k => !skip(k) && withNeutral.every(p => Number.isFinite(p[k]));
  const ranked = neutral.map((_, k) => k).filter(usable)
    .map(k => ({ k, gears: spread(points, k), all: spread(withNeutral, k) }))
    .sort((a, b) => b.gears - a.gears || b.all - a.all || a.k - b.k);
  const [a, b = a] = ranked.map(r => r.k);
  return a < b ? [a, b] : [b, a];
}

/**
 * RADIUS_SHARE of the shortest distance between two gear points (zero distances left out).
 * With a single gear point, the distance from that point to neutral is used instead.
 * @param {number[][]} points [x, y] of each gear
 * @param {number[]} neutral [x, y]
 * @returns {number}
 */
function gridRadius(points, neutral) {
  const pairs = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) pairs.push(distance(points[i], points[j]));
  }
  if (!pairs.length) pairs.push(distance(points[0], neutral));
  return RADIUS_SHARE * Math.min(...pairs.filter(d => d > 0));
}

export class ShifterCalibrator {
  /**
   * @param {import('./input.js').Input} input reads `map`, `keys`, `frameKeyDowns`; finishes with `setMap`
   * @param {{ calibStep(n: number, total: number, text: string, optional: boolean): void,
   *   calibMsg(text: string): void, calibDone(map: object): void }} ui
   */
  constructor(input, ui) {
    this.input = input;
    this.ui = ui;
    this.active = false;
    this.pauseTimer = null;
    this.roles = new Map();
    this.roleIds = new Set();  // pad ids seen when this.roles was last computed
  }

  /** Starts (or restarts) at the neutral step. A keyboard shifter needs no gamepad, so always true. */
  start() {
    this.stopPause();
    this.i = 0;
    this.mode = null;          // 'buttons' | 'keys' | 'axes', locked by the first gear found
    this.device = null;        // gamepad id of the locked pad, null in keys mode
    this.gears = {};           // gear key → button index, key code, or full axis vector (grid)
    this.momentary = null;     // keys mode: decided when the first gear's pause ends
    this.handbrake = null;
    this.baseButtons = new Map();
    this.baseAxes = new Map();
    this.baseKeys = new Set();
    this.roleIds = new Set();
    this.refreshRoles(listPads());
    this.active = true;
    this.begin();
    return true;
  }

  /** Stops without touching input.map or the saved mapping; a pending pause never fires. */
  cancel() {
    this.active = false;
    this.stopPause();
  }

  /** One frame, after input.poll(). */
  tick() {
    if (!this.active || this.pauseTimer != null) return;
    const { key } = STEPS[this.i];
    if (key === 'neutral') return;
    const pads = listPads();
    if (pads.some(pad => !this.roleIds.has(pad.id))) this.refreshRoles(pads);
    pads.forEach(pad => this.trackPad(pad));
    if (key === 'handbrake') this.tickHandbrake(pads);
    else this.tickGear(pads, key);
  }

  /** Lanjut: records neutral, a grid gear point, or an axis handbrake. */
  confirm() {
    if (!this.active || this.pauseTimer != null) return;
    const { key } = STEPS[this.i];
    if (key === 'neutral') { this.recordNeutral(); this.next(); return; }
    const c = this.candidate;
    if (!c) return;
    if (key === 'handbrake') { this.handbrake = c.handbrake; this.next(); return; }
    this.lock('axes', c.device);
    this.recordGear(key, c.point);
  }

  /** Lewati: optional steps only (gears 2-6, R, handbrake). */
  skip() {
    if (!this.active || this.pauseTimer != null) return;
    if (!STEPS[this.i].optional) return;
    this.next();
  }

  // ---------------------------------------------------------------- steps

  /** Shows the current step and starts its axis tracking. */
  begin() {
    this.candidate = null;
    this.min = new Map();
    this.max = new Map();
    const step = STEPS[this.i];
    this.ui.calibStep(this.i + 1, STEPS.length, step.text, step.optional);
  }

  /** Moves to the next step after PAUSE_MS (or finishes after the last one). */
  next(onPauseEnd) {
    this.candidate = null;
    this.i++;
    if (this.i >= STEPS.length) { this.finish(); return; }
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      if (!this.active) return;
      onPauseEnd?.();
      this.begin();
    }, PAUSE_MS);
  }

  stopPause() {
    clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
  }

  /** Copies the resting state: pressed buttons and axes per pad, and the held keys. */
  recordNeutral() {
    this.baseKeys = new Set(this.input.keys);
    for (const pad of listPads()) {
      this.baseButtons.set(pad.id, pressedButtons(pad));
      this.baseAxes.set(pad.id, [...pad.axes]);
    }
  }

  /** A pad first seen after neutral rests as it is now; min/max follow its axes for this step. */
  trackPad(pad) {
    if (!this.baseButtons.has(pad.id)) {
      this.baseButtons.set(pad.id, pressedButtons(pad));
      this.baseAxes.set(pad.id, [...pad.axes]);
    }
    if (!this.min.has(pad.id)) { this.min.set(pad.id, [...pad.axes]); this.max.set(pad.id, [...pad.axes]); }
    const lo = this.min.get(pad.id), hi = this.max.get(pad.id);
    pad.axes.forEach((v, k) => { lo[k] = Math.min(lo[k] ?? v, v); hi[k] = Math.max(hi[k] ?? v, v); });
  }

  /**
   * Recomputes the role inputs and remembers the pad ids seen, so a wheel pad that shows up after
   * start() (a `device: null` role finds it only once it is listed) gets its roles. Runs once per
   * new id: ids already seen stay in the set, even after their pad goes away.
   * @param {Gamepad[]} pads the pads listed now
   */
  refreshRoles(pads) {
    this.roleIds = new Set([...this.roleIds, ...pads.map(pad => pad.id)]);
    this.roles = this.roleInputs();
  }

  /**
   * Inputs the wheel roles of input.map own, as `${pad.id}#a${axis}` / `${pad.id}#b${index}` → the
   * role's name. A null or missing role, an axis or index that is not a number (automatic clutch)
   * and a `device: null` role with no wheel-looking pad are left out.
   * @returns {Map<string, string>}
   */
  roleInputs() {
    const { map } = this.input;
    const owned = new Map();
    for (const [role, name] of Object.entries(AXIS_ROLE_NAMES)) {
      const r = map[role];
      const id = r && typeof r.axis === 'number' && this.roleDevice(r);
      if (id) owned.set(axisKey(id, r.axis), name);
    }
    for (const [role, name] of Object.entries(BUTTON_ROLE_NAMES)) {
      const r = map.buttons?.[role];
      const id = r && typeof r.index === 'number' && this.roleDevice(r);
      if (id) owned.set(buttonKey(id, r.index), name);
    }
    return owned;
  }

  /**
   * Gamepad id a role reads: its saved id, or for `device: null` the findWheel() pad, but only
   * when that pad looks like a wheel (without one, findWheel() falls back to the first pad,
   * which may be the shifter being calibrated).
   */
  roleDevice(role) {
    if (role.device != null) return role.device;
    const pad = this.input.padFor(role);
    return pad && isWheelId(pad.id) ? pad.id : null;
  }

  lock(mode, device) {
    if (this.mode) return;
    this.mode = mode;
    this.device = device;
  }

  accepts(mode) { return this.mode === null || this.mode === mode; }

  recordGear(key, value, onPauseEnd) {
    this.gears = { ...this.gears, [key]: value };
    this.next(onPauseEnd);
  }

  /** Gear whose button index or key code is `value` (buttons and keys mode). */
  ownerOf(value) { return Object.keys(this.gears).find(k => this.gears[k] === value); }

  /**
   * Gear whose grid point is closer than POINT_TAKEN to `point`. Axes a wheel role owns on the
   * locked pad are left out, so a clutch or steering move alone never makes a new point.
   */
  ownerOfPoint(point) {
    const lever = p => p.map((v, k) => (this.roles.has(axisKey(this.device, k)) ? 0 : v));
    return Object.keys(this.gears).find(k => distance(lever(this.gears[k]), lever(point)) < POINT_TAKEN);
  }

  // ---------------------------------------------------------------- gear steps

  tickGear(pads, key) {
    if (this.accepts('buttons') && this.tickGearButton(pads, key)) return;
    if (this.accepts('keys') && this.tickGearKey(key)) return;
    if (this.accepts('axes')) this.tickGearAxes(pads);
  }

  /** New pressed buttons (not pressed at neutral); one a gear already owns is refused. */
  newButtons(pad) {
    const base = this.baseButtons.get(pad.id);
    return pad.buttons.flatMap((b, k) => (b.pressed && !base[k] ? [k] : []));
  }

  /** @returns {boolean} true when a button was taken or refused */
  tickGearButton(pads, key) {
    let refused = null;
    for (const pad of pads) {
      if (this.device && pad.id !== this.device) continue;
      for (const k of this.newButtons(pad)) {
        const role = this.roles.get(buttonKey(pad.id, k));
        if (role) { refused ??= roleMsg(`Tombol #${k}`, role); continue; }
        const owner = this.ownerOf(k);
        if (owner) { refused ??= takenMsg(`Tombol #${k}`, owner); continue; }
        this.lock('buttons', pad.id);
        this.ui.calibMsg(`Tombol #${k} dipilih.`);
        this.recordGear(key, k);
        return true;
      }
    }
    if (refused) this.ui.calibMsg(refused);
    return refused !== null;
  }

  /** Key codes that went down this frame and may be a gear or handbrake. */
  newKeys() {
    return [...this.input.frameKeyDowns].filter(code => !IGNORED_KEYS.has(code) && !this.baseKeys.has(code));
  }

  /** @returns {boolean} true when a key was taken or refused */
  tickGearKey(key) {
    let refused = null;
    for (const code of this.newKeys()) {
      const owner = this.ownerOf(code);
      if (owner) { refused ??= takenMsg(`Tombol ${code}`, owner); continue; }
      this.lock('keys', null);
      this.ui.calibMsg(`Tombol ${code} dipilih.`);
      this.recordGear(key, code, () => { this.momentary ??= !this.input.keys.has(code); });
      return true;
    }
    if (refused) this.ui.calibMsg(refused);
    return refused !== null;
  }

  /** Grid: a pad with a free axis moved past AXIS_MOVED is the candidate point until Lanjut. */
  tickGearAxes(pads) {
    this.candidate = null;
    const pad = pads.find(p => (!this.device || p.id === this.device) && this.freeMovedAxes(p).length);
    if (!pad) { this.refuseRoleAxis(pads); return; }
    const point = [...pad.axes];
    const owner = this.ownerOfPoint(point);
    if (owner) { this.ui.calibMsg(takenMsg('Titik ini', owner)); return; }
    this.candidate = { device: pad.id, point };
    this.ui.calibMsg('Tuas terdeteksi. Klik Lanjut selagi tuas di gigi ini.');
  }

  /** Axis indices of a pad now farther than AXIS_MOVED from neutral (finite values only). */
  movedAxes(pad) {
    const base = this.baseAxes.get(pad.id);
    return pad.axes.flatMap((v, k) => {
      const d = v - base[k];
      return Number.isFinite(d) && Math.abs(d) > AXIS_MOVED ? [k] : [];
    });
  }

  /** Moved axes of a pad that no wheel role owns. */
  freeMovedAxes(pad) {
    return this.movedAxes(pad).filter(k => !this.roles.has(axisKey(pad.id, k)));
  }

  /** Grid step with no free axis moved: names the role of a moved axis it owns, if any. */
  refuseRoleAxis(pads) {
    for (const pad of pads) {
      if (this.device && pad.id !== this.device) continue;
      const k = this.movedAxes(pad).find(a => this.roles.has(axisKey(pad.id, a)));
      if (k === undefined) continue;
      this.ui.calibMsg(roleMsg(`Axis #${k}`, this.roles.get(axisKey(pad.id, k))));
      return;
    }
  }

  // ---------------------------------------------------------------- handbrake step

  /** Any pad, key or axis; inputs a gear already owns are refused. */
  tickHandbrake(pads) {
    if (this.tickHandbrakeButton(pads)) return;
    if (this.tickHandbrakeKey()) return;
    this.tickHandbrakeAxis(pads);
  }

  tickHandbrakeButton(pads) {
    let refused = null;
    for (const pad of pads) {
      const shifterPad = this.mode === 'buttons' && pad.id === this.device;
      for (const k of this.newButtons(pad)) {
        const role = this.roles.get(buttonKey(pad.id, k));
        if (role) { refused ??= roleMsg(`Tombol #${k}`, role); continue; }
        const owner = shifterPad && this.ownerOf(k);
        if (owner) { refused ??= takenMsg(`Tombol #${k}`, owner); continue; }
        this.handbrake = { kind: 'button', device: pad.id, index: k };
        this.ui.calibMsg(`Tombol #${k} dipilih.`);
        this.next();
        return true;
      }
    }
    if (refused) this.ui.calibMsg(refused);
    return refused !== null;
  }

  tickHandbrakeKey() {
    let refused = null;
    for (const code of this.newKeys()) {
      const owner = this.mode === 'keys' && this.ownerOf(code);
      if (owner) { refused ??= takenMsg(`Tombol ${code}`, owner); continue; }
      this.handbrake = { kind: 'key', code };
      this.ui.calibMsg(`Tombol ${code} dipilih.`);
      this.next();
      return true;
    }
    if (refused) this.ui.calibMsg(refused);
    return refused !== null;
  }

  /**
   * The axis with the biggest travel from neutral this step, pedal-style. The grid lever's axes
   * are left out, and an axis a wheel role owns is refused with the role's name.
   */
  tickHandbrakeAxis(pads) {
    const lever = this.mode === 'axes' ? this.leverAxes() : new Set();
    let best = null;
    let refused = null;
    for (const pad of pads) {
      const base = this.baseAxes.get(pad.id);
      const lo = this.min.get(pad.id), hi = this.max.get(pad.id);
      pad.axes.forEach((_, k) => {
        if (pad.id === this.device && lever.has(k)) return;
        const released = base[k];
        const pressed = Math.abs(hi[k] - released) >= Math.abs(lo[k] - released) ? hi[k] : lo[k];
        const travel = Math.abs(pressed - released);
        if (!(travel > AXIS_MOVED)) return;
        const role = this.roles.get(axisKey(pad.id, k));
        if (role) { refused ??= roleMsg(`Axis #${k}`, role); return; }
        if (best && travel <= best.travel) return;
        best = { travel, handbrake: { kind: 'axis', device: pad.id, axis: k, released, pressed } };
      });
    }
    this.candidate = best && { handbrake: best.handbrake };
    if (best) this.ui.calibMsg(`Axis #${best.handbrake.axis} terdeteksi. Klik Lanjut.`);
    else if (refused) this.ui.calibMsg(refused);
  }

  /** Axes of the grid pad that some gear point moved past AXIS_MOVED. */
  leverAxes() {
    const base = this.baseAxes.get(this.device);
    const axes = new Set();
    for (const point of Object.values(this.gears)) {
      point.forEach((v, k) => { if (Math.abs(v - base[k]) > AXIS_MOVED) axes.add(k); });
    }
    return axes;
  }

  // ---------------------------------------------------------------- finish

  /**
   * New shifter through input.setMap (every wheel role kept), then save and report. A result
   * LeverReader refuses stops the wizard with a message instead: nothing is set, saved or reported.
   */
  finish() {
    this.active = false;
    const shifter = this.buildShifter();
    try {
      new LeverReader(shifter);
    } catch (err) {
      this.ui.calibMsg(`Kalibrasi shifter gagal: ${err.message}. Klik Batal lalu coba lagi.`);
      return;
    }
    this.input.setMap({ ...this.input.map, shifter });
    saveMapping(this.input.map);
    this.ui.calibDone(this.input.map);
  }

  buildShifter() {
    const { mode, device, gears, handbrake } = this;
    if (mode === 'keys') {
      return { mode, device: null, gears: { ...gears }, momentary: this.momentary ?? false, handbrake };
    }
    if (mode === 'axes') return this.gridShifter();
    return { mode, device, gears: { ...gears }, handbrake };
  }

  /** Grid: the two widest axes become x and y; gears and neutral are projected onto them. */
  gridShifter() {
    const { device, handbrake } = this;
    const neutralFull = this.baseAxes.get(device);
    const roleAxis = k => this.roles.has(axisKey(device, k));
    const [x, y] = pickGridAxes(Object.values(this.gears), neutralFull, roleAxis);
    const project = p => [p[x], p[y]];
    const gears = Object.fromEntries(Object.entries(this.gears).map(([k, p]) => [k, project(p)]));
    const neutral = project(neutralFull);
    const radius = gridRadius(Object.values(gears), neutral);
    return { mode: 'axes', device, gears, axes: { x, y, neutral, radius }, handbrake };
  }
}
