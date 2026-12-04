// Driving warnings for #warn: the car moving against its gear (rolling back on a hill, or forwards
// in R), and driving off with the handbrake still on. No DOM: main.js shows the text.

/** Below this speed (m/s) the car counts as still (numeric jitter). */
export const ROLL_MIN_SPEED = 0.005;
/** The car must roll this far (m) against its gear without stopping before the warning shows: the
 * warning waits until the movement can be seen. A quick roll gets there fast (0.5 m/s: 0.5 s); the
 * slow stall creep only after a while (12%: ~18 s), and a collision bounce not at all. */
export const ROLL_WARN_DIST = 0.25;

export const ROLL_BACK_TEXT = 'Mobil mundur! Injak rem';
export const ROLL_FORWARD_TEXT = 'Mobil meluncur maju! Injak rem';

/**
 * Direction the car rolls against its gear, or null.
 * @param {'N'|1|2|3|4|5|6|'R'} gear
 * @param {number} v m/s, positive = forward
 * @returns {'back' | 'forward' | null}
 */
export function rollAgainstGear(gear, v) {
  if (gear === 'R') return v > ROLL_MIN_SPEED ? 'forward' : null;
  return v < -ROLL_MIN_SPEED ? 'back' : null;
}

/** Adds up how far the car has rolled against its gear and gives the warning text once it is far enough. */
export class RollWatch {
  #dist = 0;
  #dir = null;

  /**
   * @param {'N'|1|2|3|4|5|6|'R'} gear
   * @param {number} v m/s
   * @param {number} dt s
   * @returns {string | null} warning text, null while not rolling (or not far enough yet)
   */
  update(gear, v, dt) {
    const dir = rollAgainstGear(gear, v);
    this.#dist = !dir ? 0 : (dir === this.#dir ? this.#dist : 0) + Math.abs(v) * dt;
    this.#dir = dir;
    if (!dir || this.#dist < ROLL_WARN_DIST - 1e-9) return null;
    return dir === 'back' ? ROLL_BACK_TEXT : ROLL_FORWARD_TEXT;
  }

  reset() { this.#dist = 0; this.#dir = null; }
}

/** Clutch engage at or above this counts as driving off. The hill-hold bite window is ~0.16-0.35. */
export const HANDBRAKE_DRIVE_ENGAGE = 0.6;
/** Throttle at or above this counts as driving off. */
export const HANDBRAKE_DRIVE_THROTTLE = 0.1;
/** Driving off against the handbrake must last this long (s) before the warning shows. Short: the
 * handbrake usually stalls the engine within a second. */
export const HANDBRAKE_WARN_AFTER_S = 0.1;
/** A stall this soon (s) after driving against the handbrake is blamed on the handbrake. */
export const HANDBRAKE_STALL_WINDOW_S = 0.5;
export const HANDBRAKE_TEXT = 'Rem tangan masih aktif! Lepas rem tangan';
export const HANDBRAKE_STALL_TEXT = 'Mesin mati, rem tangan masih aktif';

/**
 * True while the player drives off against the handbrake: handbrake on, engine running, in gear,
 * throttle pressed and the clutch well past the bite point. Holding the bite point with the
 * handbrake on (the hill-start method) stays below HANDBRAKE_DRIVE_ENGAGE.
 * @param {{ handbrake: boolean, engineOn: boolean, gear: 'N'|1|2|3|4|5|6|'R', throttle: number, engage: number }} s
 * @returns {boolean}
 */
export function drivingAgainstHandbrake({ handbrake, engineOn, gear, throttle, engage }) {
  return !!handbrake && engineOn && gear !== 'N'
    && throttle >= HANDBRAKE_DRIVE_THROTTLE && engage >= HANDBRAKE_DRIVE_ENGAGE;
}

/** Times driving against the handbrake: a warning while it lasts, and the cause of a stall it leads to. */
export class HandbrakeWatch {
  #t = 0;
  #since = Infinity;   // s since the last frame that drove against the handbrake

  /**
   * @param {Parameters<typeof drivingAgainstHandbrake>[0]} s
   * @param {number} dt s
   * @returns {string | null}
   */
  update(s, dt) {
    const on = drivingAgainstHandbrake(s);
    this.#t = on ? this.#t + dt : 0;
    this.#since = on ? 0 : this.#since + dt;
    return this.#t >= HANDBRAKE_WARN_AFTER_S - 1e-9 ? HANDBRAKE_TEXT : null;
  }

  /** Text for a stall that just happened: HANDBRAKE_STALL_TEXT when the handbrake caused it, else null. */
  stallText() {
    return this.#since <= HANDBRAKE_STALL_WINDOW_S + 1e-9 ? HANDBRAKE_STALL_TEXT : null;
  }

  reset() { this.#t = 0; this.#since = Infinity; }
}
