// Device panel of the menu ("Setir & pedal"): turns the connected pads, the mapping and the lever
// state into plain block descriptions and their HTML. No DOM: main.js only writes the string.
// Texts pinned by spec §7.7 live here so node:test can check them.

import { isWheelId } from './devices.js';

/** #padStatus text when no gamepad is listed. */
export const NO_PAD_TEXT = 'Setir/gamepad belum terdeteksi. Tekan tombol apa pun di G29 (browser baru melihat gamepad setelah ada input).';
const SHIFTER_UNCALIBRATED = 'Shifter belum dikalibrasi. Hubungkan shifter lalu klik Kalibrasi shifter.';
/** In-game toast when an uncalibrated shifter is used (see uncalibratedShifterPad). */
export const SHIFTER_UNCALIBRATED_TOAST = 'Shifter terdeteksi tapi belum dikalibrasi. Tekan Esc, lalu klik Kalibrasi shifter.';
const NO_ROLE = 'belum dipetakan';
const AXIS_ROLES = [['steer', 'setir'], ['throttle', 'gas'], ['brake', 'rem'], ['clutch', 'kopling']];
const ZERO_BELOW = 0.005;   // |v| below this shows 0.00, never -0.00

/**
 * @typedef {{ id: string, axes: number[], buttons: { pressed: boolean }[] }} PadLike
 * @typedef {{ axes: { id: string, axis: number, name: string }[], buttons: string[] }} RoleOwners
 *   axes: the pad id and axis of each wheel axis role; buttons: pad id of each button role
 * @typedef {{ label: string, value: string, left: number, width: number }} AxisCell
 * @typedef {{ ok: boolean, title: string, detail: string | null, axes: AxisCell[] | null,
 *   buttons: string | null }} Block  axes/buttons are null for a status-only block
 */

/**
 * Which pad each role reads, through `padFor` (Input#padFor: a saved id, or findWheel() for
 * `device: null`). Null roles, roles without a numeric axis/index and roles whose pad is not
 * connected are left out.
 * @param {object} map MappingV2
 * @param {(role: object) => PadLike | null} padFor
 * @returns {RoleOwners}
 */
export function roleOwners(map, padFor) {
  const axes = [];
  for (const [key, name] of AXIS_ROLES) {
    const role = map[key];
    const id = role && typeof role.axis === 'number' && padFor(role)?.id;
    if (id) axes.push({ id, axis: role.axis, name });
  }
  const buttons = [];
  for (const role of Object.values(map.buttons ?? {})) {
    const id = role && typeof role.index === 'number' && padFor(role)?.id;
    if (id) buttons.push(id);
  }
  return { axes, buttons };
}

/**
 * A pad that is probably an uncalibrated shifter being used: no shifter is mapped, the pad holds
 * no wheel role, its id does not look like a Logitech wheel, and one of its buttons is pressed.
 * A spare gamepad with a button down also matches; main.js shows the toast once per scenario.
 * @param {{ pads: PadLike[], map: object, owners: RoleOwners }} data
 * @returns {PadLike | null}
 */
export function uncalibratedShifterPad({ pads, map, owners }) {
  if (map.shifter) return null;
  const owned = new Set([...owners.axes.map(a => a.id), ...owners.buttons]);
  return pads.find(p => !owned.has(p.id) && !isWheelId(p.id) && p.buttons.some(b => b.pressed)) ?? null;
}

/**
 * Axis value with two decimals; anything closer to zero than ZERO_BELOW (or not a number) is 0.00.
 * @param {number} v
 * @returns {string}
 */
export function axisText(v) {
  return Number.isFinite(v) && Math.abs(v) >= ZERO_BELOW ? v.toFixed(2) : '0.00';
}

/**
 * Display name of a saved shifter id: the id without a bracket part at its end
 * ("Some Shifter (Vendor: …)" → "Some Shifter"). An id with no such part, or nothing before it,
 * is used whole.
 * @param {string} id
 * @returns {string}
 */
export function shifterName(id) {
  return id.replace(/\s*\([^()]*\)\s*$/, '') || id;
}

/** @param {string} s @returns {string} `s` safe inside HTML text and attribute values */
export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** "tuas: 3", plus "rem tangan: …" when the shifter has a handbrake. */
function leverParts(shifter, lever, handbrake) {
  const parts = [`tuas: ${lever ?? 'netral'}`];
  if (shifter.handbrake) parts.push(`rem tangan: ${handbrake ? 'aktif' : 'lepas'}`);
  return parts;
}

/** The mapped shifter is this pad (button or grid shifter). */
const isShifterPad = (shifter, pad) => !!shifter && shifter.mode !== 'keys' && shifter.device === pad.id;

/** Role names on an axis: wheel roles, the grid lever, an axis handbrake. */
function axisRoleNames(pad, k, owners, shifter) {
  const names = owners.axes.filter(o => o.id === pad.id && o.axis === k).map(o => o.name);
  if (isShifterPad(shifter, pad) && shifter.mode === 'axes' && (shifter.axes?.x === k || shifter.axes?.y === k)) names.push('tuas');
  const hb = shifter?.handbrake;
  if (hb?.kind === 'axis' && hb.device === pad.id && hb.axis === k) names.push('rem tangan');
  return names;
}

/** One grid cell: label, value text and the bar, anchored at the centre, half width per unit. */
function axisCell(pad, v, k, owners, shifter) {
  const x = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
  const width = Math.round(Math.abs(x) * 100) / 2;   // 0.5 % steps: one step per 0.01 of the value text
  return {
    label: [`a${k}`, ...axisRoleNames(pad, k, owners, shifter)].join(' '),
    value: axisText(v),
    left: x < 0 ? 50 - width : 50,
    width,
  };
}

/** Role line of a connected pad: wheel roles, then the shifter part. */
function padDetail(pad, owners, shifter, lever, handbrake) {
  const roles = owners.axes.filter(o => o.id === pad.id).map(o => o.name);
  if (owners.buttons.includes(pad.id)) roles.push('tombol');
  const parts = roles.length ? [roles.join(', ')] : [];
  if (isShifterPad(shifter, pad)) parts.push('shifter', ...leverParts(shifter, lever, handbrake));
  return parts.length ? parts.join(' · ') : NO_ROLE;
}

/** @returns {Block} */
function padBlock(pad, owners, shifter, lever, handbrake) {
  const pressed = pad.buttons.flatMap((b, k) => (b.pressed ? [k] : []));
  return {
    ok: true,
    title: `Terdeteksi: ${pad.id}`,
    detail: padDetail(pad, owners, shifter, lever, handbrake),
    axes: pad.axes.map((v, k) => axisCell(pad, v, k, owners, shifter)),
    buttons: `tombol aktif: ${pressed.join(', ') || '-'}`,
  };
}

const statusBlock = title => ({ ok: false, title, detail: null, axes: null, buttons: null });

/** Shifter line that no connected pad block carries: not calibrated, keyboard, or unplugged. */
function shifterStatus(shifter, pads, lever, handbrake) {
  if (!shifter) return statusBlock(SHIFTER_UNCALIBRATED);
  if (shifter.mode === 'keys') return statusBlock(['Shifter (keyboard)', ...leverParts(shifter, lever, handbrake)].join(' · '));
  if (pads.some(pad => pad.id === shifter.device)) return null;
  return statusBlock(`Shifter ${shifterName(String(shifter.device ?? ''))} tidak terhubung`);
}

/**
 * Blocks of the device panel: one per connected pad, then the shifter status when no pad block
 * shows the shifter.
 * @param {{ pads: PadLike[], map: object, owners: RoleOwners, lever: (1|2|3|4|5|6|'R'|null|undefined),
 *   handbrake: boolean }} data `handbrake` = the shifter's own handbrake is active
 * @returns {{ noPad: boolean, blocks: Block[] }}
 */
export function describeDevices({ pads, map, owners, lever, handbrake }) {
  const shifter = map.shifter ?? null;
  const blocks = pads.map(pad => padBlock(pad, owners, shifter, lever, handbrake));
  const status = shifterStatus(shifter, pads, lever, handbrake);
  return { noPad: pads.length === 0, blocks: status ? [...blocks, status] : blocks };
}

const cellHtml = c => `<div class="ax">${escapeHtml(c.label)}<div class="bar"><i style="left:${c.left}%;width:${c.width}%"></i></div><span class="v">${escapeHtml(c.value)}</span></div>`;

/** @param {Block} b @returns {string} */
function blockHtml(b) {
  const detail = b.detail ? `<div>${escapeHtml(b.detail)}</div>` : '';
  const status = `<div class="status${b.ok ? ' ok' : ''}"><div>${escapeHtml(b.title)}</div>${detail}</div>`;
  const grid = b.axes ? `<div class="axes">${b.axes.map(cellHtml).join('')}<div class="btns">${escapeHtml(b.buttons)}</div></div>` : '';
  return `<div class="dev">${status}${grid}</div>`;
}

/**
 * HTML for #devices. Every text (pad ids come from USB descriptors) is escaped, and there is no
 * interactive element: the container is rewritten whenever the string changes.
 * @param {Block[]} blocks
 * @returns {string}
 */
export function devicesHtml(blocks) {
  return blocks.map(blockHtml).join('');
}
