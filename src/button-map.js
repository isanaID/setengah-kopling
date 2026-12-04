// Button functions of the "Tombol G29" screen: the list of actions a wheel or pad button can do,
// a recorder that waits for the next button press, and the rule that one button does one action.
// No DOM: main.js draws the screen from these values.

/**
 * Every action a button can be mapped to. `kind`: edge = once per press, held = active while
 * the button is down. `kbd` is the keyboard key that does the same, shown next to it.
 * @type {ReadonlyArray<{ key: string, label: string, kind: 'edge' | 'held', kbd: string }>}
 */
export const BUTTON_ACTIONS = Object.freeze([
  { key: 'indLeft', label: 'Sein kiri', kind: 'edge', kbd: 'Q' },
  { key: 'indRight', label: 'Sein kanan', kind: 'edge', kbd: 'E' },
  { key: 'gearUp', label: 'Gigi naik', kind: 'edge', kbd: '' },
  { key: 'gearDown', label: 'Gigi turun', kind: 'edge', kbd: '' },
  { key: 'neutral', label: 'Gigi netral (N)', kind: 'edge', kbd: 'N' },
  { key: 'start', label: 'Start mesin', kind: 'edge', kbd: 'I' },
  { key: 'handbrake', label: 'Rem tangan (tahan)', kind: 'held', kbd: 'Spasi' },
  { key: 'lookLeft', label: 'Lihat kiri (tahan)', kind: 'held', kbd: 'Z' },
  { key: 'lookRight', label: 'Lihat kanan (tahan)', kind: 'held', kbd: 'C' },
  { key: 'reset', label: 'Reset posisi mobil', kind: 'edge', kbd: 'Backspace' },
  { key: 'pause', label: 'Jeda / menu', kind: 'edge', kbd: 'Esc' },
]);

/**
 * `id#index` keys of the buttons the shifter owns (button-mode gears and a button handbrake).
 * @param {object | null | undefined} shifter ShifterConfig
 * @returns {Set<string>}
 */
export function shifterButtonKeys(shifter) {
  const keys = new Set();
  if (!shifter) return keys;
  if (shifter.mode === 'buttons') for (const idx of Object.values(shifter.gears ?? {})) keys.add(`${shifter.device}#${idx}`);
  if (shifter.handbrake?.kind === 'button') keys.add(`${shifter.handbrake.device}#${shifter.handbrake.index}`);
  return keys;
}

/**
 * Sets `key` to `binding` and takes the same button away from every other action, so one press
 * never does two things. Two roles are the same button when `resolve` gives them the same pad id
 * (it turns `device: null` into the wheel's id) and they have the same index.
 * @param {Record<string, { device: string | null, index: number } | null>} buttons ButtonsMap, not changed
 * @param {string} key
 * @param {{ device: string, index: number }} binding
 * @param {(role: { device: string | null }) => string | null} resolve
 * @returns {{ buttons: object, moved: string[] }} new ButtonsMap and the keys that lost the button (set to null)
 */
export function assignButton(buttons, key, binding, resolve) {
  const out = { ...buttons };
  const moved = [];
  const id = resolve(binding) ?? binding.device;
  for (const [k, role] of Object.entries(out)) {
    if (k === key || !role || role.index !== binding.index) continue;
    if ((resolve(role) ?? role.device) !== id) continue;
    out[k] = null;
    moved.push(k);
  }
  out[key] = { device: binding.device, index: binding.index };
  return { buttons: out, moved };
}

/** Label of an action key (the key itself when unknown). */
export function actionLabel(key) {
  return BUTTON_ACTIONS.find(a => a.key === key)?.label ?? key;
}

/**
 * Text of one row's binding.
 * @param {{ device: string | null, index: number } | null | undefined} role
 * @param {{ id: string } | null} pad the pad the role reads now (Input#padFor), null when not connected
 * @param {boolean} isWheel the pad looks like the wheel (its name is then left out)
 * @returns {string}
 */
export function bindingText(role, pad, isWheel) {
  if (!role || typeof role.index !== 'number') return 'belum diatur';
  if (!pad) return `Tombol #${role.index} (perangkat tidak terhubung)`;
  if (isWheel) return `Tombol #${role.index}`;
  return `Tombol #${role.index} · ${pad.id.replace(/\s*\([^()]*\)\s*$/, '')}`;
}

/**
 * Waits for the next button that goes down on any pad. Buttons already down when start() ran
 * count only after they are released and pressed again.
 */
export class ButtonBinder {
  /** Action being recorded, null when idle. @type {string | null} */
  key = null;
  #base = new Map();

  get active() { return this.key !== null; }

  /**
   * @param {string} key action to record
   * @param {{ id: string, buttons: { pressed: boolean }[] }[]} pads
   */
  start(key, pads) {
    this.key = key;
    this.#base = new Map(pads.map(p => [p.id, p.buttons.map(b => b.pressed)]));
  }

  cancel() { this.key = null; }

  /**
   * One frame. A shifter-owned button is reported once per press as `owned` and not recorded.
   * @param {{ id: string, buttons: { pressed: boolean }[] }[]} pads
   * @param {Set<string>} owned `id#index` keys that may not be used (shifterButtonKeys)
   * @returns {null | { key: string, binding: { device: string, index: number } }
   *   | { owned: { device: string, index: number } }}
   */
  tick(pads, owned = new Set()) {
    if (!this.active) return null;
    for (const pad of pads) {
      let base = this.#base.get(pad.id);
      if (!base) { this.#base.set(pad.id, pad.buttons.map(b => b.pressed)); continue; }
      let hit = -1;
      pad.buttons.forEach((b, i) => {
        if (!b.pressed) { base[i] = false; return; }
        if (!base[i] && hit < 0) hit = i;
      });
      if (hit < 0) continue;
      base[hit] = true;
      if (owned.has(`${pad.id}#${hit}`)) return { owned: { device: pad.id, index: hit } };
      const key = this.key;
      this.key = null;
      return { key, binding: { device: pad.id, index: hit } };
    }
    return null;
  }
}
