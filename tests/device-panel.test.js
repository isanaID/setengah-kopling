import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  roleOwners, describeDevices, devicesHtml, axisText, shifterName, escapeHtml, NO_PAD_TEXT,
  uncalibratedShifterPad,
} from '../src/device-panel.js';

// Ids as the owner's devices report them (spec §5). A7 data may live in tests, never in src/.
const G29_ID = 'G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)';
const A7_ID = 'A7 Gear Shift (Vendor: 11ff Product: b772)';

/** Fake gamepad: `pressed` lists the button indices held down. */
const pad = (id, axes, buttonCount, pressed = []) => ({
  id,
  axes,
  buttons: Array.from({ length: buttonCount }, (_, k) => ({ pressed: pressed.includes(k), value: pressed.includes(k) ? 1 : 0 })),
});
const g29 = (pressed = []) => pad(G29_ID, [0.02, 1, 1, 0, 0, 1, 0, 0, 0, 0], 25, pressed);
const a7 = (pressed = []) => pad(A7_ID, [0, 0], 10, pressed);

/** Mapping as defaultMapping() / the .v1 migration write it: every wheel role on `device: null`. */
const wheelMap = (shifter = null) => ({
  v: 2,
  steer: { device: null, axis: 0, invert: false, deadzone: 0 },
  throttle: { device: null, axis: 2, released: 1, pressed: -1 },
  brake: { device: null, axis: 5, released: 1, pressed: -1 },
  clutch: { device: null, axis: 1, released: 1, pressed: -1 },
  buttons: { indLeft: { device: null, index: 5 }, indRight: { device: null, index: 4 }, reset: { device: null, index: 9 } },
  shifter,
});
const A7_SHIFTER = {
  mode: 'buttons', device: A7_ID,
  gears: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, R: 7 },
  handbrake: { kind: 'button', device: A7_ID, index: 8 },
};
const KEY_SHIFTER = {
  mode: 'keys', device: null, momentary: false,
  gears: { 1: 'Digit1', 2: 'Digit2', 3: 'Digit3' },
  handbrake: null,
};

/** padFor stand-in: `device: null` → the wheel (never the shifter), else the pad with that id. */
const padForAmong = pads => role => (role.device == null
  ? pads.find(p => p.id === G29_ID) ?? null
  : pads.find(p => p.id === role.device) ?? null);

/** describeDevices with owners worked out the way main.js does it. */
function describe(pads, map, { lever = null, handbrake = false } = {}) {
  return describeDevices({ pads, map, owners: roleOwners(map, padForAmong(pads)), lever, handbrake });
}
const titles = d => d.blocks.map(b => b.title);

// ---------------------------------------------------------------- texts pinned by spec §7.7

test('no gamepad: the no-pad status text and the uncalibrated shifter line', () => {
  const d = describe([], wheelMap());
  assert.equal(d.noPad, true);
  assert.equal(NO_PAD_TEXT, 'Setir/gamepad belum terdeteksi. Tekan tombol apa pun di G29 (browser baru melihat gamepad setelah ada input).');
  assert.deepEqual(titles(d), ['Shifter belum dikalibrasi. Hubungkan shifter lalu klik Kalibrasi shifter.']);
  assert.equal(d.blocks[0].ok, false);
});

test('G29 from a .v1-style mapping (device: null) shows its roles without recalibration', () => {
  const d = describe([g29()], wheelMap());
  assert.equal(d.noPad, false);
  const [wheel, shifter] = d.blocks;
  assert.equal(wheel.title, 'Terdeteksi: G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)');
  assert.equal(wheel.ok, true);
  assert.equal(wheel.detail, 'setir, gas, rem, kopling, tombol');
  assert.equal(shifter.title, 'Shifter belum dikalibrasi. Hubungkan shifter lalu klik Kalibrasi shifter.');
});

test('G29 and A7 connected: two blocks, the A7 one shows the lever in neutral', () => {
  const pads = [g29(), a7()];
  const d = describe(pads, wheelMap(A7_SHIFTER));
  assert.deepEqual(titles(d), [
    'Terdeteksi: G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)',
    'Terdeteksi: A7 Gear Shift (Vendor: 11ff Product: b772)',
  ]);
  assert.equal(d.blocks[0].detail, 'setir, gas, rem, kopling, tombol');
  assert.equal(d.blocks[1].detail, 'shifter · tuas: netral · rem tangan: lepas');
  assert.equal(d.blocks[1].ok, true);
});

test('lever position and shifter handbrake show in the A7 line', () => {
  const pads = [g29(), a7([2])];
  assert.equal(describe(pads, wheelMap(A7_SHIFTER), { lever: 3 }).blocks[1].detail, 'shifter · tuas: 3 · rem tangan: lepas');
  assert.equal(describe(pads, wheelMap(A7_SHIFTER), { lever: 'R', handbrake: true }).blocks[1].detail, 'shifter · tuas: R · rem tangan: aktif');
});

test('a shifter without a handbrake has no handbrake part', () => {
  const d = describe([a7()], wheelMap({ ...A7_SHIFTER, handbrake: null }), { lever: 1 });
  assert.equal(d.blocks[0].detail, 'shifter · tuas: 1');
});

test('mapped shifter that is unplugged: plain status "Shifter A7 Gear Shift tidak terhubung"', () => {
  const d = describe([g29()], wheelMap(A7_SHIFTER));
  assert.deepEqual(titles(d), [
    'Terdeteksi: G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)',
    'Shifter A7 Gear Shift tidak terhubung',
  ]);
  assert.equal(d.blocks[1].ok, false);
  assert.equal(d.blocks[1].axes, null);
});

test('keyboard shifter: block "Shifter (keyboard) · tuas: 3"', () => {
  const d = describe([], wheelMap(KEY_SHIFTER), { lever: 3 });
  assert.deepEqual(titles(d), ['Shifter (keyboard) · tuas: 3']);
  assert.equal(d.blocks[0].ok, false);
  const withHandbrake = wheelMap({ ...KEY_SHIFTER, handbrake: { kind: 'key', code: 'KeyP' } });
  assert.deepEqual(titles(describe([], withHandbrake, { lever: null })), ['Shifter (keyboard) · tuas: netral · rem tangan: lepas']);
});

test('a connected button shifter adds no extra status block', () => {
  const d = describe([a7()], wheelMap(A7_SHIFTER));
  assert.equal(d.blocks.length, 1);
});

// ---------------------------------------------------------------- roles

test('a pad no role points at says "belum dipetakan"', () => {
  const d = describe([g29(), a7()], wheelMap());
  assert.equal(d.blocks[1].detail, 'belum dipetakan');
  assert.equal(d.blocks[1].ok, true);
});

test('roles saved on an id go to that pad only; an automatic clutch is not a role', () => {
  const map = {
    ...wheelMap(),
    steer: { device: A7_ID, axis: 0, invert: false, deadzone: 0 },
    clutch: { device: null, axis: null, released: 0, pressed: 1 },
    buttons: { indLeft: null },
  };
  const d = describe([g29(), a7()], map);
  assert.equal(d.blocks[0].detail, 'gas, rem');
  assert.equal(d.blocks[1].detail, 'setir');
});

test('roleOwners resolves each role through padFor and skips null or auto roles', () => {
  const pads = [g29(), a7()];
  const map = { ...wheelMap(), clutch: { device: null, axis: null, released: 0, pressed: 1 }, buttons: { indLeft: null, reset: { device: A7_ID, index: 9 } } };
  const owners = roleOwners(map, padForAmong(pads));
  assert.deepEqual(owners.axes, [
    { id: G29_ID, axis: 0, name: 'setir' },
    { id: G29_ID, axis: 2, name: 'gas' },
    { id: G29_ID, axis: 5, name: 'rem' },
  ]);
  assert.deepEqual(owners.buttons, [A7_ID]);
});

test('roleOwners leaves out a role whose pad is not connected', () => {
  const owners = roleOwners(wheelMap(), () => null);
  assert.deepEqual(owners, { axes: [], buttons: [] });
});

// ---------------------------------------------------------------- axes grid

test('axis labels carry the role names of that pad', () => {
  const [wheel] = describe([g29()], wheelMap()).blocks;
  assert.deepEqual(wheel.axes.slice(0, 6).map(a => a.label), ['a0 setir', 'a1 kopling', 'a2 gas', 'a3', 'a4', 'a5 rem']);
  assert.equal(wheel.axes.length, 10);
});

test('grid shifter axes are labelled "tuas", an axis handbrake "rem tangan"', () => {
  const grid = {
    mode: 'axes', device: A7_ID, gears: { 1: [-1, -1], 2: [-1, 1] },
    axes: { x: 0, y: 1, neutral: [0, 0], radius: 0.3 },
    handbrake: { kind: 'axis', device: G29_ID, axis: 3, released: 0, pressed: 1 },
  };
  const d = describe([g29(), a7()], wheelMap(grid));
  assert.deepEqual(d.blocks[1].axes.map(a => a.label), ['a0 tuas', 'a1 tuas']);
  assert.equal(d.blocks[0].axes[3].label, 'a3 rem tangan');
});

test('axisText: two decimals, and nothing below 0.005 shows a minus sign', () => {
  assert.equal(axisText(0.02), '0.02');
  assert.equal(axisText(-0.5), '-0.50');
  assert.equal(axisText(1), '1.00');
  assert.equal(axisText(-0.004), '0.00');
  assert.equal(axisText(0.004), '0.00');
  assert.equal(axisText(-0), '0.00');
  assert.equal(axisText(0), '0.00');
});

test('axisText: from 0.005 up a value shows its own two decimals', () => {
  assert.equal(axisText(0.005), '0.01');
  assert.equal(axisText(-0.006), '-0.01');
});

test('axis bar: centre-anchored, half width per unit, clamped to the track', () => {
  const pads = [pad('Pad X', [-0.5, 0.5, 2, Number.NaN], 0)];
  const [blk] = describe(pads, wheelMap()).blocks;
  assert.deepEqual(blk.axes.map(a => [a.left, a.width]), [[25, 25], [50, 25], [50, 50], [50, 0]]);
});

test('axis bar: two values with the same text give the same panel HTML', () => {
  const html = v => devicesHtml(describe([pad('Pad X', [v], 0)], wheelMap()).blocks);
  assert.equal(axisText(0.0209), axisText(0.0211));
  assert.equal(html(0.0209), html(0.0211));
  assert.equal(html(-0.0209), html(-0.0211));
});

test('active buttons line', () => {
  assert.equal(describe([a7()], wheelMap()).blocks[0].buttons, 'tombol aktif: -');
  assert.equal(describe([a7([2])], wheelMap()).blocks[0].buttons, 'tombol aktif: 2');
  assert.equal(describe([a7([2, 9])], wheelMap()).blocks[0].buttons, 'tombol aktif: 2, 9');
});

// ---------------------------------------------------------------- names

test('shifterName drops only a trailing bracket part of the id', () => {
  assert.equal(shifterName('A7 Gear Shift (Vendor: 11ff Product: b772)'), 'A7 Gear Shift');
  assert.equal(shifterName('Plain Shifter'), 'Plain Shifter');
  assert.equal(shifterName('Box (v2) Shifter'), 'Box (v2) Shifter');
  assert.equal(shifterName('(Vendor: 1234 Product: 5678)'), '(Vendor: 1234 Product: 5678)');
});

test('an unplugged shifter whose id has no trailing bracket is named in full', () => {
  const d = describe([], wheelMap({ ...A7_SHIFTER, device: 'Plain Shifter' }));
  assert.deepEqual(titles(d), ['Shifter Plain Shifter tidak terhubung']);
});

// ---------------------------------------------------------------- HTML

test('escapeHtml escapes & < > " \'', () => {
  assert.equal(escapeHtml(`a&b<c>d"e'f`), 'a&amp;b&lt;c&gt;d&quot;e&#39;f');
});

test('devicesHtml escapes a hostile pad id and holds no interactive element', () => {
  const evil = '<img src=x onerror="alert(1)">';
  const html = devicesHtml(describe([pad(evil, [0], 1)], wheelMap()).blocks);
  assert.ok(html.includes('Terdeteksi: &lt;img src=x onerror=&quot;alert(1)&quot;&gt;'));
  assert.ok(!html.includes('<img'));
  assert.ok(!/<(button|input|select|a|textarea)\b/i.test(html));
});

test('devicesHtml: one .dev per block, status box with the role line, fixed-width values', () => {
  const html = devicesHtml(describe([g29(), a7()], wheelMap(A7_SHIFTER), { lever: 3 }).blocks);
  assert.equal(html.match(/<div class="dev">/g).length, 2);
  assert.ok(html.includes('<div class="status ok"><div>Terdeteksi: A7 Gear Shift (Vendor: 11ff Product: b772)</div><div>shifter · tuas: 3 · rem tangan: lepas</div></div>'));
  assert.ok(html.includes('<div class="ax">a0 setir<div class="bar"><i style="left:50%;width:1%"></i></div><span class="v">0.02</span></div>'));
  assert.ok(html.includes('<div class="btns">tombol aktif: -</div>'));
});

test('devicesHtml: a status-only block has a plain .status and no axes grid', () => {
  const html = devicesHtml(describe([], wheelMap(A7_SHIFTER)).blocks);
  assert.equal(html, '<div class="dev"><div class="status"><div>Shifter A7 Gear Shift tidak terhubung</div></div></div>');
});

// In-game toast for a shifter that is used before "Kalibrasi shifter"
const hintFor = (pads, map) => uncalibratedShifterPad({ pads, map, owners: roleOwners(map, padForAmong(pads)) });

test('uncalibratedShifterPad: the A7 with a gear button down and no shifter mapped', () => {
  assert.equal(hintFor([g29(), a7([0])], wheelMap())?.id, A7_ID);
});

test('uncalibratedShifterPad: no hint while the A7 has no button down (lever in neutral)', () => {
  assert.equal(hintFor([g29(), a7()], wheelMap()), null);
});

test('uncalibratedShifterPad: no hint once a shifter is mapped, button or keyboard', () => {
  assert.equal(hintFor([g29(), a7([0])], wheelMap(A7_SHIFTER)), null);
  assert.equal(hintFor([g29(), a7([0])], wheelMap(KEY_SHIFTER)), null);
});

test('uncalibratedShifterPad: buttons on the wheel itself never hint', () => {
  assert.equal(hintFor([g29([3])], wheelMap()), null);
});

test('uncalibratedShifterPad: a Logitech-looking pad without roles is not taken for a shifter', () => {
  const dfs = pad('Logitech Driving Force Shifter (Vendor: 046d Product: c2ff)', [], 8, [0]);
  assert.equal(hintFor([g29(), dfs], wheelMap()), null);
});

test('uncalibratedShifterPad: a pad that holds a wheel role is not a shifter', () => {
  const map = { ...wheelMap(), clutch: { device: A7_ID, axis: 0, released: 1, pressed: -1 } };
  assert.equal(hintFor([g29(), a7([0])], map), null);
});
