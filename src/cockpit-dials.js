// Speedometer and tachometer faces for the cockpit (three.js + Canvas 2D): a near-black disc with white
// ticks and numerals drawn once onto a CanvasTexture, an orange needle on top, and on the speedo a
// running odometer. What goes where comes from dial-face.js (pure, tested in Node).
//
// The disc covers the dial art printed on ClusterFaces in cockpit.glb (Ruling 26: Canvas faces, km/h
// only, no mph ring). Faces and needles are lit by nothing: MeshBasicMaterial, no env map, no shadows.
import * as THREE from 'three';
import { DIAL_SWEEP } from './cockpit-pose.js';
import { dialTicks, dialUnitText, redArc, odoText } from './dial-face.js';

// --- placement against cockpit.glb (measured along each dial's normal, mm from layout dials.*.center) ---
// ClusterFaces: the big-dial art is flat at 0.00 within r 46 mm (verts out to r 44.1); its gloss and lamp
//   pieces start at r 46.7 mm and span -1.69..+0.09 mm; the small gauge faces (r >= 51.9 mm) rise to +0.65.
// Cluster ring and housing reach +17.3 mm; ClusterGlass sits at +18.5..+23.7 mm.
// So: disc just in front of the art, needle just in front of the disc, all far behind the glass. Depth
// precision at 0.9 m with near 0.05 is about 1 micrometre, so 0.3 mm gaps are safe at FOV 50..95.
/** Disc in front of the printed art (m). */
export const DISC_OFFSET = 0.0003;
/** Needle in front of the disc (m). */
export const NEEDLE_OFFSET = 0.0008;
/** Hub in front of the needle (m). */
export const HUB_OFFSET = 0.0012;
/** Disc radius beyond layout dials.*.radius (m): covers the art's flat edge, stops short of the gloss at r 46.7 mm. */
export const DISC_RADIUS_PAD = 0.0012;

// --- needle, in metres, pointing at 12 o'clock before it is turned ---
const NEEDLE_LENGTH = 0.0375;
const NEEDLE_TAIL = 0.007;
const NEEDLE_BASE_HALF_WIDTH = 0.0012;
const NEEDLE_TIP_HALF_WIDTH = 0.00025;
const HUB_RADIUS = 0.0042;
const NEEDLE_COLOR = 0xff7a1a;

// --- canvas, in pixels of the 512 x 512 texture ---
const SIZE = 512;
const C = SIZE / 2;
const FACE_COLOR = '#0b0c0e';
const INK = '#f4f4f2';
const RED = '#e2231a';
const FONT = 'Arial, Helvetica, sans-serif';
// The cluster bezel is a D-shaped window (seen in the game): it hides the disc beyond about r 226 px on
// the right and below about +136 px, so nothing is drawn past r 226.
const TICK_OUTER = 214;
const MAJOR_LEN = 30;
const MINOR_LEN = 16;
const MAJOR_WIDTH = 8;
const MINOR_WIDTH = 4;
const RED_ARC_R = 221;
const RED_ARC_WIDTH = 8;
// Labels sit inside LABEL_EDGE_R: each one's centre is pulled in by its own half extent along its
// direction, so wide three-digit speedo labels near 3 and 9 o'clock clear the ticks (Ruling 29).
// Measured in Chrome on the live texture (task-9-qa-r1, 2026-12-05): the closest speedo label is "80",
// 7 px from its tick, and "200" is 12 px from the odometer frame; the rpm "4" is 2 px from its tick.
const LABEL_GAP = 8;
const LABEL_EDGE_R = TICK_OUTER - MAJOR_LEN - LABEL_GAP;
/** Height of a bold digit as a share of the font size (Arial cap height is about 0.72 em). */
const DIGIT_HEIGHT = 0.72;
const LABEL_STYLE = {
  speedo: { px: 60, squeeze: 0.86 },
  rpm: { px: 70, squeeze: 1 },
};
const UNIT_Y = 62;
const UNIT_PX = 26;
const ODO = { y: 96, h: 32, cell: 22, cells: 7, px: 26 };
const ANISOTROPY = 4;

/** Canvas point at `angle` (rad clockwise from the zero mark) and radius `r` (px). */
function pointAt(angle, r) {
  const theta = angle - DIAL_SWEEP / 2;
  return [C + r * Math.sin(theta), C - r * Math.cos(theta)];
}

function drawTicks(ctx, ticks) {
  ctx.strokeStyle = INK;
  ctx.lineCap = 'butt';
  for (const t of ticks) {
    const major = t.size === 'major';
    ctx.lineWidth = major ? MAJOR_WIDTH : MINOR_WIDTH;
    ctx.beginPath();
    ctx.moveTo(...pointAt(t.angle, TICK_OUTER));
    ctx.lineTo(...pointAt(t.angle, TICK_OUTER - (major ? MAJOR_LEN : MINOR_LEN)));
    ctx.stroke();
  }
}

function drawLabels(ctx, kind, ticks) {
  const { px, squeeze } = LABEL_STYLE[kind];
  ctx.fillStyle = INK;
  ctx.font = `bold ${px}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const t of ticks) {
    if (t.label === null) continue;
    const halfW = (ctx.measureText(t.label).width * squeeze) / 2;
    const halfH = (px * DIGIT_HEIGHT) / 2;
    const theta = t.angle - DIAL_SWEEP / 2;
    const r = LABEL_EDGE_R - (Math.abs(Math.sin(theta)) * halfW + Math.abs(Math.cos(theta)) * halfH);
    const [x, y] = pointAt(t.angle, r);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(squeeze, 1);
    ctx.fillText(t.label, 0, 0);
    ctx.restore();
  }
}

function drawRedArc(ctx, redlineRpm) {
  const { from, to } = redArc(redlineRpm);
  if (to <= from) return;
  const quarter = Math.PI / 2;
  ctx.strokeStyle = RED;
  ctx.lineWidth = RED_ARC_WIDTH;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(C, C, RED_ARC_R, from - DIAL_SWEEP / 2 - quarter, to - DIAL_SWEEP / 2 - quarter);
  ctx.stroke();
}

function drawUnit(ctx, kind) {
  ctx.fillStyle = INK;
  ctx.font = `bold ${UNIT_PX}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(dialUnitText(kind), C, C + UNIT_Y);
}

/** Odometer window: whole digits light on dark, the tenth digit inverted. Redrawn whole each time. */
function drawOdometer(ctx, { whole, tenth }) {
  const width = ODO.cell * ODO.cells;
  const x0 = C - width / 2;
  ctx.fillStyle = FACE_COLOR;
  ctx.fillRect(x0 - 4, C + ODO.y - 4, width + 8, ODO.h + 8);
  ctx.fillStyle = '#25272b';
  ctx.fillRect(x0, C + ODO.y, ODO.cell * 6, ODO.h);
  ctx.fillStyle = INK;
  ctx.fillRect(x0 + ODO.cell * 6, C + ODO.y, ODO.cell, ODO.h);
  ctx.font = `bold ${ODO.px}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [...whole, tenth].forEach((digit, i) => {
    ctx.fillStyle = i === ODO.cells - 1 ? FACE_COLOR : INK;
    ctx.fillText(digit, x0 + ODO.cell * (i + 0.5), C + ODO.y + ODO.h / 2 + 2);
  });
}

function makeCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  return canvas;
}

/** Draw the static face (everything except the odometer) once. */
function drawFace(ctx, kind, redlineRpm) {
  ctx.fillStyle = FACE_COLOR;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const ticks = dialTicks(kind);
  if (kind === 'rpm') drawRedArc(ctx, redlineRpm);
  drawTicks(ctx, ticks);
  drawLabels(ctx, kind, ticks);
  drawUnit(ctx, kind);
}

function needleGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-NEEDLE_BASE_HALF_WIDTH, -NEEDLE_TAIL);
  s.lineTo(NEEDLE_BASE_HALF_WIDTH, -NEEDLE_TAIL);
  s.lineTo(NEEDLE_TIP_HALF_WIDTH, NEEDLE_LENGTH);
  s.lineTo(-NEEDLE_TIP_HALF_WIDTH, NEEDLE_LENGTH);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

/** Quaternion that turns local +z to `normal` and local +y to the car's +y projected onto the dial plane. */
function dialOrientation(normal) {
  const n = new THREE.Vector3().fromArray(normal).normalize();
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
  const right = new THREE.Vector3().crossVectors(up, n);   // up x normal: the driver's right, looking at the face
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, n));
}

/**
 * One dial face with its needle.
 * @param {'speedo'|'rpm'} kind
 * @param {{ center: number[], normal: number[], radius: number }} dial layout.dials entry (car frame, m)
 * @param {{ redlineRpm: number }} options
 * @returns {{ group: THREE.Group, setAngle: (rad: number) => void, setOdometer?: (km: number) => void }}
 *   setAngle takes the needle angle clockwise from the zero mark (speedoAngle / rpmAngle);
 *   setOdometer exists on the speedo only and redraws the texture only when the digits change
 */
export function makeDial(kind, dial, { redlineRpm }) {
  const canvas = makeCanvas();
  const ctx = canvas.getContext('2d');
  drawFace(ctx, kind, redlineRpm);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = ANISOTROPY;
  const discRadius = dial.radius + DISC_RADIUS_PAD;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(discRadius, 64), new THREE.MeshBasicMaterial({ map: texture }));
  disc.name = `${kind}Face`;
  disc.position.z = DISC_OFFSET;

  const needleMaterial = new THREE.MeshBasicMaterial({ color: NEEDLE_COLOR });
  const pivot = new THREE.Group();
  pivot.name = `${kind}Needle`;
  const needle = new THREE.Mesh(needleGeometry(), needleMaterial);
  needle.position.z = NEEDLE_OFFSET;
  const hub = new THREE.Mesh(new THREE.CircleGeometry(HUB_RADIUS, 24), needleMaterial);
  hub.position.z = HUB_OFFSET;
  pivot.add(needle, hub);

  const group = new THREE.Group();
  group.name = `${kind}Dial`;
  group.position.fromArray(dial.center);
  group.quaternion.copy(dialOrientation(dial.normal));
  group.add(disc, pivot);

  // The needle points at 12 o'clock at rotation 0 and the zero mark is at -DIAL_SWEEP/2; a positive
  // rotation about +z (toward the driver) is counter-clockwise, so the needle turns by -(angle - half).
  function setAngle(rad) {
    pivot.rotation.z = DIAL_SWEEP / 2 - rad;
  }
  setAngle(0);

  const dialApi = { group, setAngle };
  if (kind === 'speedo') {
    let shown = null;
    dialApi.setOdometer = (km) => {
      const text = odoText(km);
      const key = text.whole + text.tenth;
      if (key === shown) return;
      shown = key;
      drawOdometer(ctx, text);
      texture.needsUpdate = true;
    };
    dialApi.setOdometer(0);
  }
  return dialApi;
}
