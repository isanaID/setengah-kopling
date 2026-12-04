// Gamepad registry: every connected pad, looked up by `id` (not `index`, which can change
// between sessions). No DOM: only the global `navigator`.

const WHEEL_ID = /g29|g920|g923|logitech|046d/i;

/**
 * All connected gamepads (empty slots dropped).
 * @returns {Gamepad[]}
 */
export function listPads() {
  return [...(navigator.getGamepads?.() || [])].filter(Boolean);
}

/**
 * The connected pad whose `id` is exactly `id`.
 * @param {string | null | undefined} id
 * @returns {Gamepad | null}
 */
export function padById(id) {
  if (!id) return null;
  return listPads().find(p => p.id === id) || null;
}

/**
 * True when a gamepad id looks like a Logitech wheel (the pads findWheel() prefers).
 * @param {string} id
 * @returns {boolean}
 */
export function isWheelId(id) {
  return WHEEL_ID.test(id);
}

/**
 * The steering wheel for roles saved with `device: null`: the first pad that looks like a
 * Logitech wheel, else the first pad, skipping any pad in `excludeIds` (e.g. the mapped shifter).
 * @param {Set<string>} [excludeIds]
 * @returns {Gamepad | null}
 */
export function findWheel(excludeIds = new Set()) {
  const pads = listPads().filter(p => !excludeIds.has(p.id));
  return pads.find(p => WHEEL_ID.test(p.id)) || pads[0] || null;
}
