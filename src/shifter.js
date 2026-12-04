// Shifter layer: turns raw shifter state (buttons, keys or an analog grid) into a lever position,
// and applies the "return to neutral first" rule when the lever moves without the clutch.
// Pure logic: no DOM, no THREE, no browser globals, so it runs under node:test.

/**
 * Lever position: 1..6, 'R', or null for neutral.
 * @typedef {1|2|3|4|5|6|'R'|null} Lever
 */

/**
 * Raw shifter state for one frame. null/undefined means the device is not connected.
 * @typedef {object} ShifterSample
 * @property {boolean[]} [buttons]   gamepad button states (buttons mode)
 * @property {Set<string>} [heldKeys] KeyboardEvent.code values held down (keys mode)
 * @property {Set<string>} [keyDowns] KeyboardEvent.code values pressed this frame, in order (momentary keys)
 * @property {number[]} [axes]        gamepad axis values (axes mode)
 */

const GEAR_KEYS = ['1', '2', '3', '4', '5', '6', 'R'];
const MODES = ['buttons', 'keys', 'axes'];

/**
 * Mapping key to drivetrain gear: 'R' stays 'R', '3' becomes 3.
 * @param {string} key
 * @returns {1|2|3|4|5|6|'R'}
 */
export function gearValue(key) {
  return key === 'R' ? 'R' : Number(key);
}

/**
 * Keyboard codes the shifter owns: every gear key in keys mode, plus a keyboard handbrake
 * (`handbrake.kind === 'key'`) in any mode. Empty for a null config.
 * @param {object|null} shifterCfg
 * @returns {Set<string>}
 */
export function shifterKeyCodes(shifterCfg) {
  const codes = new Set();
  if (shifterCfg?.mode === 'keys') for (const code of Object.values(shifterCfg.gears ?? {})) codes.add(code);
  if (shifterCfg?.handbrake?.kind === 'key') codes.add(shifterCfg.handbrake.code);
  return codes;
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Fail fast on a shifter config that would otherwise break every frame inside read(). */
function validateConfig(cfg) {
  if (!MODES.includes(cfg.mode)) throw new RangeError(`unknown shifter mode: ${String(cfg.mode)}`);
  if (!isObject(cfg.gears)) throw new TypeError('shifter.gears must be an object');
  if (cfg.mode !== 'axes') return;
  const { axes } = cfg;
  if (!isObject(axes)) throw new TypeError('shifter.axes must be an object');
  for (const field of ['x', 'y']) {
    if (!Number.isInteger(axes[field]) || axes[field] < 0) {
      throw new TypeError(`shifter.axes.${field} must be a non-negative integer`);
    }
  }
  if (!Number.isFinite(axes.radius) || axes.radius <= 0) {
    throw new TypeError('shifter.axes.radius must be a positive number');
  }
}

export class LeverReader {
  #cfg;
  #position = null;
  #prevActive = new Set();

  /** True only in the frame where a momentary keyboard shifter accepted a gear tap. */
  tapped = false;

  /**
   * @param {object|null} shifterCfg the `shifter` object of the v2 mapping
   * @throws {RangeError} unknown mode
   * @throws {TypeError} malformed gears or axes (the caller decides how to recover)
   */
  constructor(shifterCfg) {
    if (shifterCfg) validateConfig(shifterCfg);
    this.#cfg = shifterCfg ?? null;
  }

  /**
   * @param {ShifterSample|null|undefined} sample
   * @returns {Lever}
   */
  read(sample) {
    this.tapped = false;
    if (!this.#cfg || !sample) return this.#disconnect();
    const { mode, momentary } = this.#cfg;
    if (mode === 'axes') return this.#remember(this.#readGrid(sample.axes));
    if (mode === 'keys' && momentary) return this.#readMomentary(sample.keyDowns);
    return this.#readHeld(this.#activeGears(sample));
  }

  #disconnect() {
    this.#prevActive = new Set();
    this.#position = null;
    return null;
  }

  #remember(position) {
    this.#position = position;
    return position;
  }

  /** Gear keys ('1'..'R') whose button or key is active in this sample. */
  #activeGears(sample) {
    const { mode, gears } = this.#cfg;
    const active = new Set();
    for (const key of GEAR_KEYS) {
      if (!(key in gears)) continue;
      const on = mode === 'buttons' ? sample.buttons?.[gears[key]] : sample.heldKeys?.has(gears[key]);
      if (on) active.add(key);
    }
    return active;
  }

  /** Held buttons/keys: none = neutral, one = that gear, several = the one that just became active. */
  #readHeld(active) {
    const fresh = [...active].filter((k) => !this.#prevActive.has(k));
    this.#prevActive = active;
    if (active.size === 0) return this.#remember(null);
    if (active.size === 1) return this.#remember(gearValue([...active][0]));
    if (fresh.length === 1) return this.#remember(gearValue(fresh[0]));
    return this.#position;
  }

  /** Momentary keys: the last gear tapped this frame, otherwise where the lever already was. */
  #readMomentary(keyDowns) {
    const { gears } = this.#cfg;
    let tappedKey = null;
    for (const code of keyDowns ?? []) {
      const key = GEAR_KEYS.find((k) => k in gears && gears[k] === code);
      if (key) tappedKey = key;
    }
    if (tappedKey === null) return this.#position;
    this.tapped = true;
    return this.#remember(gearValue(tappedKey));
  }

  /** Analog grid: nearest gear point, if it is closer than `radius`; otherwise neutral. */
  #readGrid(axes) {
    const { gears, axes: grid } = this.#cfg;
    const x = axes?.[grid.x];
    const y = axes?.[grid.y];
    let best = null;
    let bestDist = Infinity;
    for (const key of GEAR_KEYS) {
      if (!(key in gears)) continue;
      const dist = Math.hypot(x - gears[key][0], y - gears[key][1]);
      if (dist < bestDist) { best = key; bestDist = dist; }
    }
    return best !== null && bestDist < grid.radius ? gearValue(best) : null;
  }
}

export class LeverGate {
  /** Last lever position seen. @type {Lever} */
  lever = null;
  /** Lever position that was refused or synced in gear, null when not blocked. @type {Lever} */
  blocked = null;

  get isBlocked() {
    return this.blocked !== null;
  }

  /**
   * Apply one frame of lever input. A change of position (including gear to gear without a
   * neutral in between) releases the old block and requests the new gear; a refused request
   * leaves the car in N and blocks that position until the lever moves again.
   * @param {Lever} lever
   * @param {(g: 'N'|1|2|3|4|5|6|'R') => boolean} request calls drivetrain.requestGear
   * @param {boolean} [tapped] momentary keyboard tap: treat as a new lever movement
   */
  update(lever, request, tapped = false) {
    if (lever === this.lever && !tapped) return;
    this.lever = lever;
    this.blocked = null;
    if (lever === null) { request('N'); return; }
    if (!request(lever)) { request('N'); this.blocked = lever; }
  }

  /**
   * Re-align with the lever after the car was reset to N: a lever sitting in gear is blocked
   * right away, with no request and so no grind.
   * @param {Lever} lever
   */
  sync(lever) {
    this.lever = lever;
    this.blocked = lever;
  }
}

/** Seconds of simulation time the gate is synced (not updated) after the shifter comes back. */
export const SHIFTER_RESYNC_S = 0.25;
const RESYNC_EPS = 1e-9;   // float slack, so 0.25 s at 60 Hz is 15 frames, not 16

/**
 * Tells, frame by frame, whether the gate should be synced instead of updated because the shifter
 * was plugged back in (spec §10 no. 4). Right after a reconnect a lever in R can report the 6th gear
 * button too for a moment, so a single sync frame would let R arrive later as a new movement and
 * grind; the sync lasts SHIFTER_RESYNC_S of `dt` time instead. A real lever move inside that window
 * only ends up blocked, and the player goes to neutral first.
 */
export class ReconnectSync {
  #wasConnected = null;   // null: no frame seen since construction or reset()
  #left = 0;

  /**
   * @param {boolean} connected the shifter's device is connected this frame
   * @param {number} dt seconds of this frame
   * @returns {boolean} true while this frame should call gate.sync() instead of gate.update()
   */
  step(connected, dt) {
    if (connected && this.#wasConnected === false) this.#left = SHIFTER_RESYNC_S;
    if (!connected) this.#left = 0;
    this.#wasConnected = connected;
    if (this.#left <= RESYNC_EPS) return false;
    this.#left -= dt;
    return true;
  }

  /** Forgets the connection state and any running window (a new scenario). */
  reset() {
    this.#wasConnected = null;
    this.#left = 0;
  }
}
