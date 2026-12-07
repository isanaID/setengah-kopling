// Engine vibration for force feedback: what a driver feels through the wheel before the engine
// stalls. Pure module (no DOM), so Node tests and the browser share it.
//
// Three signals, all added to the steering force by computeForce (ffb.js):
// - bite: a light tremor while the clutch slips in gear, so the bite point can be felt
// - lug: in gear with the clutch engaged and rpm below LUG_START_RPM, a coarse shake that grows
//   as rpm falls toward the stall point. It starts well above stall on purpose: on a hill the car
//   slows and drags rpm under the stall point in under a second, so the warning must come first.
// - stall: one decaying lurch when the engine dies
//
// The force is sent once per frame (~60 Hz), so the shake runs at crank frequency (rpm / 60:
// 8-17 Hz in the lug range), slower and heavier as rpm drops, like a real lugging engine.

import { PARAMS } from './drivetrain.js';

export const LUG_START_RPM = 1000;   // shake begins below this rpm, in gear with the clutch engaged
export const STALL_RPM = PARAMS.stallRpm;   // the shake is strongest here
const LUG_MAX = 0.3;                 // force amplitude at the stall point
const LUG_ENGAGE_MIN = 0.5;          // clutch engage from which the engine is loaded by the car
const BITE_MAX = 0.06;               // force amplitude at half engage while the clutch slips
const BITE_HZ = 20;                  // bite tremor: finer than the lug shake
const STALL_KICK = 0.5;              // force of the lurch when the engine dies
const STALL_S = 0.35;                // lurch duration
const STALL_HZ = 4;
const AMP_MAX = 0.4;

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * How strongly the engine shakes from lugging, 0..1: 0 at LUG_START_RPM and above, 1 at STALL_RPM.
 * Squared, so it stays faint near idle and builds quickly near the stall point.
 * @param {number} rpm
 */
export function lugLevel(rpm) {
  const x = clamp01((LUG_START_RPM - rpm) / (LUG_START_RPM - STALL_RPM));
  return x * x;
}

export class EngineShake {
  constructor() { this.reset(); }

  reset() {
    this.phase = 0;       // crank oscillator, radians
    this.bitePhase = 0;
    this.stallT = 0;      // seconds left of the stall lurch
    this.stallAge = 0;
  }

  /** The engine just stalled: start the lurch. */
  stall() { this.stallT = STALL_S; this.stallAge = 0; }

  /**
   * Force to add this frame (-AMP_MAX..AMP_MAX, plus the stall lurch).
   * @param {number} dt seconds
   * @param {{ engineOn: boolean, gear: string|number, engage: number, locked: boolean, rpm: number }} s
   * @returns {number}
   */
  update(dt, s) {
    let f = 0;
    if (this.stallT > 0) {
      this.stallAge += dt;
      this.stallT = Math.max(0, this.stallT - dt);
      f += STALL_KICK * (this.stallT / STALL_S) * Math.cos(2 * Math.PI * STALL_HZ * this.stallAge);
    }
    if (!s.engineOn || s.gear === 'N') return f;

    const crankHz = Math.max(0, s.rpm) / 60;
    this.phase = (this.phase + 2 * Math.PI * crankHz * dt) % (2 * Math.PI);
    this.bitePhase = (this.bitePhase + 2 * Math.PI * BITE_HZ * dt) % (2 * Math.PI);

    const lug = s.engage >= LUG_ENGAGE_MIN ? LUG_MAX * lugLevel(s.rpm) : 0;
    const e = clamp01(s.engage);
    const bite = !s.locked && e > 0 && e < 1 ? BITE_MAX * 4 * e * (1 - e) : 0;
    const shake = lug * Math.sin(this.phase) + bite * Math.sin(this.bitePhase);
    return f + Math.max(-AMP_MAX, Math.min(AMP_MAX, shake));
  }
}
