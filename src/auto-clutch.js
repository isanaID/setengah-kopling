// Pengendali pedal kopling otomatis (pemain tanpa pedal). Fungsi murni, tanpa import.

/**
 * Satu langkah pedal kopling virtual (0 lepas .. 1 injak penuh).
 * Rpm yang sedang turun diproyeksikan `lookaheadS` ke depan sebelum dibandingkan dengan
 * `rpmFloor`: kopling sudah mulai diinjak sebelum rpm menembus ambang. Saat melepas, pedal
 * berhenti di `minPedal` (ujung zona gigit); pedal yang sudah di bawahnya tidak dinaikkan paksa.
 * @param {number} pedal pedal virtual sekarang
 * @param {number} rpm putaran mesin sekarang
 * @param {number} rpmRate laju perubahan rpm (rpm/s)
 * @param {number} dt detik
 * @param {{ rpmFloor: number, lookaheadS: number, releaseRate: number, pressRate: number,
 *   minPedal: number }} cfg
 * @returns {number} pedal virtual baru
 */
export function stepAutoPedal(pedal, rpm, rpmRate, dt, cfg) {
  const predicted = rpm + Math.min(0, rpmRate) * cfg.lookaheadS
  if (predicted > cfg.rpmFloor) {
    return pedal > cfg.minPedal ? Math.max(cfg.minPedal, pedal - cfg.releaseRate * dt) : pedal
  }
  return Math.min(1, pedal + cfg.pressRate * dt)
}
