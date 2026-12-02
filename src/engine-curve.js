// Kurva torsi mesin. Tanpa import supaya jalan di Node (test) dan browser.

/**
 * Kurva torsi mesin pada gas penuh: pasangan [rpm, Nm], diinterpolasi linear.
 * 96-100 Nm di 800-1000 rpm, puncak 130 Nm di 4000 rpm, nol di atas redline 6500.
 * Di bawah ~650 rpm jatuh curam ke dataran lemah ~16-20 Nm (450-560 rpm): cukup untuk gigi 1
 * pulih ke idle, tidak cukup untuk gigi 3 di ~10 km/j (mesin ngempos lalu mati).
 */
export const TORQUE_CURVE = Object.freeze([
  [0, 0],
  [400, 10],
  [450, 16],
  [560, 20],
  [650, 80],
  [700, 90],
  [800, 96],
  [1000, 100],
  [2000, 112],
  [4000, 130],
  [5500, 118],
  [6500, 95],
  [6501, 0],
])

/**
 * Torsi mesin pada gas penuh.
 * @param {number} rpm
 * @returns {number} Nm, 0 di luar kurva (rpm <= 0 atau di atas titik terakhir)
 */
export function torqueAt(rpm) {
  if (!(rpm > 0)) return 0
  for (let i = 1; i < TORQUE_CURVE.length; i++) {
    const [r1, t1] = TORQUE_CURVE[i]
    if (rpm > r1) continue
    const [r0, t0] = TORQUE_CURVE[i - 1]
    return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0)
  }
  return 0
}
