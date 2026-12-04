// Input mapping (v2): every role names the gamepad it reads by `id`, plus an optional shifter.
// A v1 mapping (one pad, plain button indices) is migrated when loaded. No DOM: only the
// global `localStorage`.

/**
 * @typedef {string | null} DeviceId  gamepad.id; null = the pad from findWheel()
 * @typedef {{ device: DeviceId, axis: number, invert: boolean, deadzone: number }} SteerRole
 * @typedef {{ device: DeviceId, axis: number | null, released: number, pressed: number }} PedalRole
 *   (clutch only: axis null = automatic clutch)
 * @typedef {{ device: DeviceId, index: number } | null} ButtonRole  null = step skipped
 * @typedef {{ indLeft?: ButtonRole, indRight?: ButtonRole, reset?: ButtonRole,
 *   gearUp?: ButtonRole, gearDown?: ButtonRole, start?: ButtonRole, neutral?: ButtonRole,
 *   handbrake?: ButtonRole, lookLeft?: ButtonRole, lookRight?: ButtonRole, pause?: ButtonRole }} ButtonsMap
 *   A key that is missing was never asked for (pre-wizard mapping), unlike a null key.
 *   neutral … pause are set only on the "Tombol G29" screen (BUTTON_ACTIONS in button-map.js).
 * @typedef {null
 *   | { kind: 'button', device: string, index: number }
 *   | { kind: 'key', code: string }
 *   | { kind: 'axis', device: string, axis: number, released: number, pressed: number }} Handbrake
 * @typedef {{
 *   mode: 'buttons' | 'keys' | 'axes',
 *   device: string | null,
 *   gears: Partial<Record<'1'|'2'|'3'|'4'|'5'|'6'|'R', number | string | [number, number]>>,
 *   momentary?: boolean,
 *   axes?: { x: number, y: number, neutral: [number, number], radius: number },
 *   handbrake: Handbrake,
 * }} ShifterConfig
 *   gears per mode: buttons = button index, keys = KeyboardEvent.code, axes = point [x, y].
 *   A gear the shifter does not have has no key. `device` is null in keys mode.
 * @typedef {{
 *   v: 2,
 *   steer: SteerRole,
 *   throttle: PedalRole,
 *   brake: PedalRole,
 *   clutch: PedalRole,
 *   buttons: ButtonsMap,
 *   shifter: ShifterConfig | null,
 * }} MappingV2
 */

export const STORE_KEY = 'setengah-kopling.mapping.v2';
export const STORE_KEY_V1 = 'setengah-kopling.mapping.v1';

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
migrateKey('leftlane-g29.mapping.v1', STORE_KEY_V1);

// Starting guess only. The wizard overwrites it. (Commonly reported Chrome layout for the G29;
// not verified on every platform.)
/** @type {MappingV2} */
const DEFAULT_MAP = {
  v: 2,
  steer: { device: null, axis: 0, invert: false, deadzone: 0.0 },
  throttle: { device: null, axis: 2, released: 1, pressed: -1 },
  brake: { device: null, axis: 5, released: 1, pressed: -1 },
  clutch: { device: null, axis: 1, released: 1, pressed: -1 },
  // gearUp/gearDown/start: optional, set by the wizard
  buttons: {
    indLeft: { device: null, index: 5 },
    indRight: { device: null, index: 4 },
    reset: { device: null, index: 9 },
  },
  shifter: null,
};

const AXIS_ROLES = ['steer', 'throttle', 'brake', 'clutch'];

/** @returns {MappingV2} */
export function defaultMapping() { return structuredClone(DEFAULT_MAP); }

/**
 * Converts a v1 mapping to v2 without touching storage or `old`. Steering/pedal roles get
 * `device: null` (fields missing from `old` come from the default, except a missing clutch,
 * which stays the auto clutch). Buttons are not filled from
 * the default: a number becomes `{ device: null, index }`, null stays null, and a missing key
 * stays missing, so needsGearButtonsHint() still sees a pre-wizard mapping.
 * @param {object} old
 * @returns {MappingV2}
 */
export function migrateV1(old) {
  const m = defaultMapping();
  for (const role of AXIS_ROLES) m[role] = { ...m[role], ...structuredClone(old?.[role] ?? {}), device: null };
  // v1 had no clutch pedal unless the wizard saved one: a missing clutch key was the auto clutch,
  // not the default pedal axis.
  if (!old?.clutch) m.clutch = { device: null, axis: null, released: 0, pressed: 1 };
  m.buttons = {};
  for (const [name, index] of Object.entries(old?.buttons ?? {})) {
    m.buttons[name] = typeof index === 'number' ? { device: null, index } : null;
  }
  return m;
}

/** Parsed JSON under `key`, or null when missing or corrupt. */
function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

/** A stored value counts as a v2 mapping only with `v: 2` and a steering role. */
const isV2 = m => m?.v === 2 && !!m.steer;
/** A stored value counts as a v1 mapping only with a steering role. */
const isV1 = m => !!m?.steer;

/**
 * The saved mapping without writing anything: the v2 mapping, else the v1 mapping migrated in
 * memory (`fromV1: true`), else null.
 * @returns {{ mapping: MappingV2, fromV1: boolean } | null}
 */
function savedMapping() {
  const v2 = readJson(STORE_KEY);
  if (isV2(v2)) return { mapping: v2, fromV1: false };
  const v1 = readJson(STORE_KEY_V1);
  if (isV1(v1)) return { mapping: migrateV1(v1), fromV1: true };
  return null;
}

/**
 * The saved mapping. A v1 mapping (no v2 saved yet) is migrated and written to the v2 key on
 * every call that finds one; the v1 key is left in place. A failed write (e.g. storage quota)
 * only warns: the migrated mapping is still returned and the write is tried again next load.
 * @returns {MappingV2}
 */
export function loadMapping() {
  const saved = savedMapping();
  if (!saved) return defaultMapping();
  if (saved.fromV1) {
    try {
      saveMapping(saved.mapping);
    } catch (err) {
      console.warn(`Could not write the migrated mapping to ${STORE_KEY}; it will be migrated again next load.`, err);
    }
  }
  return saved.mapping;
}

/** @param {MappingV2} m */
export function saveMapping(m) { localStorage.setItem(STORE_KEY, JSON.stringify(m)); }

/**
 * Forgets every saved mapping (v2 and v1, shifter included) and returns the default.
 * The v1 key goes too, or the next load would migrate it back.
 * @returns {MappingV2}
 */
export function resetMapping() {
  localStorage.removeItem(STORE_KEY);
  localStorage.removeItem(STORE_KEY_V1);
  return defaultMapping();
}

const GEAR_BUTTON_KEYS = ['gearUp', 'gearDown', 'start'];

/**
 * True when a mapping is saved but was made before the wizard asked for the gear-up /
 * gear-down / start buttons (none of the three keys exist). A wizard step the player skipped
 * stores the key as null, so a fresh calibration never triggers the hint.
 * Nothing saved returns false. Reads a v1 mapping without writing the migration.
 * @returns {boolean}
 */
export function needsGearButtonsHint() {
  const saved = savedMapping();
  if (!saved) return false;
  const buttons = saved.mapping.buttons ?? {};
  return GEAR_BUTTON_KEYS.every(k => !(k in buttons));
}
