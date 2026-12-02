// World geometry: a 4-arm UK roundabout (traffic keeps LEFT, circulates clockwise seen from above).
// Coordinates: x = east, z = south, y = up. Heading h: forward = (sin h, cos h) in (x, z).
// Ring angle a: point = (r cos a, r sin a). UK circulation = increasing a.
import * as THREE from 'three';
import { HILL, heightAt, hillQuery } from './hills.js';

export const GEO = {
  islandR: 10,
  ringOuterR: 20,
  ringLaneR: 15.5,      // AI circulating path radius
  laneW: 3.6,
  armLen: 260,
  armStart: 18,         // arm road mesh starts here (overlaps ring)
  giveWayS: 21.5,       // give-way line distance from centre
  entryJoin: 0.42,      // rad offset where entry/exit curves meet the ring
};

// Arms: name, outbound direction d (unit, away from centre), ring angle.
export const ARMS = [
  { id: 0, name: 'East',  town: 'Marlow',   a: 0 },
  { id: 1, name: 'South', town: 'Henley',   a: Math.PI / 2 },
  { id: 2, name: 'West',  town: 'Thame',    a: Math.PI },
  { id: 3, name: 'North', town: 'Oakham',   a: 3 * Math.PI / 2 },
].map(arm => ({ ...arm, d: { x: Math.cos(arm.a), z: Math.sin(arm.a) } }));

export const leftOf = f => ({ x: f.z, z: -f.x });          // left of a travel direction
export const wrapAngle = a => { a %= Math.PI * 2; return a < 0 ? a + Math.PI * 2 : a; };
export const angDiff = (a, b) => { let d = wrapAngle(a - b); return d > Math.PI ? d - Math.PI * 2 : d; };

// Centre-line point of a lane on an arm at distance s from centre.
export function armLanePoint(arm, s, inbound) {
  const f = inbound ? { x: -arm.d.x, z: -arm.d.z } : arm.d;
  const l = leftOf(f);
  const off = GEO.laneW / 2;
  return { x: arm.d.x * s + l.x * off, z: arm.d.z * s + l.z * off };
}

// Number of exits counted clockwise from entry arm i to exit arm j (1 = first exit / left turn).
export const exitNumber = (i, j) => ((j - i + 4) % 4) || 4;

// Build a polyline path for AI: enter at arm i, leave at arm j.
export function buildPath(i, j, step = 1.0) {
  const ai = ARMS[i], aj = ARMS[j];
  const pts = [];
  const push = p => {
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.05) pts.push({ x: p.x, z: p.z });
  };
  // Inbound straight
  for (let s = GEO.armLen - 5; s >= 30; s -= step) push(armLanePoint(ai, s, true));
  // Entry Bezier to ring
  const p0 = armLanePoint(ai, 30, true), c = armLanePoint(ai, 19, true);
  const aEnter = ai.a + GEO.entryJoin;
  const p2 = { x: Math.cos(aEnter) * GEO.ringLaneR, z: Math.sin(aEnter) * GEO.ringLaneR };
  for (let t = 0; t <= 1; t += 0.05) push(bez(p0, c, p2, t));
  const entryIndex = pts.length - 1;
  // Ring arc (increasing a)
  let aExit = aj.a - GEO.entryJoin;
  while (aExit <= aEnter + 0.05) aExit += Math.PI * 2;
  const arcStep = step / GEO.ringLaneR;
  for (let a = aEnter; a <= aExit; a += arcStep) push({ x: Math.cos(a) * GEO.ringLaneR, z: Math.sin(a) * GEO.ringLaneR });
  const exitIndex = pts.length - 1;
  // Exit Bezier
  const q0 = { x: Math.cos(aExit) * GEO.ringLaneR, z: Math.sin(aExit) * GEO.ringLaneR };
  const qc = armLanePoint(aj, 19, false), q2 = armLanePoint(aj, 30, false);
  for (let t = 0; t <= 1; t += 0.05) push(bez(q0, qc, q2, t));
  for (let s = 30; s <= GEO.armLen - 5; s += step) push(armLanePoint(aj, s, false));

  const cum = [0];
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
  // Distance along path of the give-way line (where inbound lane crosses giveWayS)
  let giveWayDist = 0;
  for (let k = 0; k < pts.length; k++) if (Math.hypot(pts[k].x, pts[k].z) <= GEO.giveWayS + 0.5) { giveWayDist = cum[k]; break; }
  return { pts, cum, length: cum[cum.length - 1], entryDist: cum[entryIndex], exitDist: cum[exitIndex], giveWayDist, from: i, to: j, aEnter };
}

function bez(a, c, b, t) {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, z: u * u * a.z + 2 * u * t * c.z + t * t * b.z };
}

export function samplePath(path, s) {
  const { pts, cum } = path;
  if (s <= 0) return { ...pts[0], h: headingOf(pts[0], pts[1]) };
  if (s >= path.length) { const n = pts.length; return { ...pts[n - 1], h: headingOf(pts[n - 2], pts[n - 1]) }; }
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
  const a = pts[lo], b = pts[hi];
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, h: headingOf(a, b) };
}
const headingOf = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);

// Where is a point? Used for keep-left, off-road and roundabout checks.
// Inside HILL.box the hill practice area answers (zones 'hill' | 'hill-verge' | 'hill-grass');
// everywhere else the roundabout result is unchanged.
export function roadQuery(x, z) {
  const hill = hillQuery(x, z);
  if (hill) return hill;
  const r = Math.hypot(x, z);
  if (r < GEO.islandR) return { zone: 'island', r };
  if (r <= GEO.ringOuterR) return { zone: 'ring', r, a: wrapAngle(Math.atan2(z, x)) };
  for (const arm of ARMS) {
    const s = x * arm.d.x + z * arm.d.z;
    const lat = x * leftOf(arm.d).x + z * leftOf(arm.d).z; // >0 = outbound-lane side
    const halfW = s < 26 ? GEO.laneW + 3 : GEO.laneW;   // flared entry/exit near the ring
    if (s > GEO.armStart - 1 && s < GEO.armLen && Math.abs(lat) <= halfW) return { zone: 'arm', arm, s, lat, r };
    if (s > GEO.armStart - 1 && s < GEO.armLen && Math.abs(lat) <= halfW + 1.2) return { zone: 'verge', arm, s, lat, r };
  }
  return { zone: 'offroad', r };
}

// ---------------------------------------------------------------- scene construction
export function buildScene(scene) {
  scene.background = new THREE.Color(0xa9c9e8);
  scene.fog = new THREE.Fog(0xa9c9e8, 120, 420);

  scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a5a3a, 1.1));
  const sun = new THREE.DirectionalLight(0xfff3df, 1.6);
  sun.position.set(-80, 120, -40);
  scene.add(sun);

  const grass = new THREE.MeshLambertMaterial({ color: 0x5f8a45 });
  const asphalt = new THREE.MeshLambertMaterial({ color: 0x3c3f44 });
  const white = new THREE.MeshBasicMaterial({ color: 0xf2f2f2 });
  const kerbMat = new THREE.MeshLambertMaterial({ color: 0xbfbfbf });

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), grass);
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const flat = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; scene.add(m); return m; };

  // Ring and island
  flat(new THREE.RingGeometry(GEO.islandR, GEO.ringOuterR, 96), asphalt, 0.02);
  const island = new THREE.Mesh(new THREE.CylinderGeometry(GEO.islandR, GEO.islandR, 0.18, 64), grass);
  island.position.y = 0.09; scene.add(island);
  const kerb = new THREE.Mesh(new THREE.TorusGeometry(GEO.islandR, 0.15, 6, 96), kerbMat);
  kerb.rotation.x = Math.PI / 2; kerb.position.y = 0.1; scene.add(kerb);
  // Island centrepiece
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 1.2, 24), new THREE.MeshLambertMaterial({ color: 0x9c8c74 }));
  plinth.position.y = 0.7; scene.add(plinth);
  addTree(scene, 4.5, 3.5, 1.3); addTree(scene, -5, -2.5, 1.1); addTree(scene, 1, -6, 1.2);

  // Ring markings: dashed outer edge circle
  for (let a = 0; a < Math.PI * 2; a += 0.12) {
    const m = flat(new THREE.PlaneGeometry(0.15, 1.2), white, 0.035);
    m.position.x = Math.cos(a) * (GEO.ringOuterR - 0.4); m.position.z = Math.sin(a) * (GEO.ringOuterR - 0.4);
    m.rotation.z = -a;
  }

  for (const arm of ARMS) {
    const len = GEO.armLen - GEO.armStart;
    const mid = GEO.armStart + len / 2;
    const road = flat(new THREE.PlaneGeometry(GEO.laneW * 2, len), asphalt, 0.021);
    road.position.set(arm.d.x * mid, 0.021, arm.d.z * mid);
    road.rotation.z = -arm.a + Math.PI / 2; // align plane's length with arm

    const flare = flat(new THREE.PlaneGeometry((GEO.laneW + 3) * 2, 9), asphalt, 0.019);
    flare.position.set(arm.d.x * 21.5, 0.019, arm.d.z * 21.5); flare.rotation.z = road.rotation.z;

    const l = leftOf(arm.d);
    // Centre dashes
    for (let s = GEO.ringOuterR + 4; s < GEO.armLen; s += 9) {
      const m = flat(new THREE.PlaneGeometry(0.15, 4), white, 0.04);
      m.position.set(arm.d.x * s, 0.04, arm.d.z * s); m.rotation.z = road.rotation.z;
    }
    // Edge lines
    for (const side of [-1, 1]) {
      const e = flat(new THREE.PlaneGeometry(0.12, len - 6), white, 0.04);
      const s = mid + 3;
      e.position.set(arm.d.x * s + l.x * side * (GEO.laneW - 0.2), 0.04, arm.d.z * s + l.z * side * (GEO.laneW - 0.2));
      e.rotation.z = road.rotation.z;
    }
    // Give-way double dashed line across the inbound lane (UK: inbound lane is on lat < 0)
    for (const ds of [0, 0.5]) {
      for (let w = 0.3; w < GEO.laneW; w += 0.9) {
        const m = flat(new THREE.PlaneGeometry(0.6, 0.25), white, 0.045);
        const s = GEO.giveWayS + ds;
        m.position.set(arm.d.x * s - l.x * w, 0.045, arm.d.z * s - l.z * w);
        m.rotation.z = road.rotation.z;
      }
    }
    // Give-way triangle on approach
    const tri = flat(new THREE.CircleGeometry(1.1, 3), white, 0.045);
    const ts = GEO.giveWayS + 10, tw = GEO.laneW / 2;
    tri.position.set(arm.d.x * ts - l.x * tw, 0.045, arm.d.z * ts - l.z * tw);
    tri.rotation.z = -arm.a - Math.PI / 2;

    // Roadside: trees, houses, a roundabout sign
    for (let s = 40; s < GEO.armLen; s += 14 + Math.random() * 16) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const off = GEO.laneW + 4 + Math.random() * 10;
      const px = arm.d.x * s + l.x * side * off, pz = arm.d.z * s + l.z * side * off;
      if (Math.random() < 0.3 && off > 8) addHouse(scene, px + l.x * side * 6, pz + l.z * side * 6, arm.a);
      else addTree(scene, px, pz, 0.8 + Math.random() * 0.8);
    }
    addSign(scene, arm, l);
  }

  buildHillArea(scene, { grass, asphalt, white });
}

// ---------------------------------------------------------------- hill practice area
// Every surface height comes from heightAt() in hills.js, the same function the car's
// ride height and pitch use, so wheels and road cannot disagree.
const HILL_STEP = 0.5;      // m between rows along a lane (brief: <= 0.5 m)
const BANK_GRID = 1;        // m grass embankment grid (brief: <= 1 m)
const ASPHALT_LIFT = 0.02;  // m above heightAt, same lift as the roundabout asphalt
const LINE_LIFT = 0.04;     // m above heightAt for painted lines
const EDGE_LINE_W = 0.12;   // m, matches the roundabout edge lines
const ROAD_HALF = HILL.laneW / 2 + HILL.shoulder;

function buildHillArea(scene, { grass, asphalt, white }) {
  const { apron, lanes, startZ, laneLen } = HILL;
  const apronMesh = new THREE.Mesh(new THREE.PlaneGeometry(apron.x1 - apron.x0, apron.z1 - apron.z0), asphalt);
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.position.set((apron.x0 + apron.x1) / 2, ASPHALT_LIFT, (apron.z0 + apron.z1) / 2);
  scene.add(apronMesh);

  const zTop = startZ - laneLen;
  const lines = { pos: [], idx: [] };
  for (const lane of lanes) {
    const road = { pos: [], idx: [] };
    addLaneStrip(road, lane.x - ROAD_HALF, lane.x + ROAD_HALF, startZ, zTop, ASPHALT_LIFT);
    scene.add(new THREE.Mesh(toGeometry(road), asphalt));
    for (const side of [-1, 1]) {
      const xc = lane.x + side * (HILL.laneW / 2 - EDGE_LINE_W / 2);
      addLaneStrip(lines, xc - EDGE_LINE_W / 2, xc + EDGE_LINE_W / 2, startZ, zTop, LINE_LIFT);
    }
    addGradeSign(scene, lane);
  }
  scene.add(new THREE.Mesh(toGeometry(lines), white));
  scene.add(new THREE.Mesh(toGeometry(bankGrid()), grass));
}

// Strip between z0 and z1 (any order) and between x0 < x1, rows every <= HILL_STEP m, each
// vertex at heightAt + lift. Rows run toward +z so pushQuad's winding faces up. Appends to
// { pos, idx } so several strips share one geometry.
function addLaneStrip(buf, x0, x1, z0, z1, lift) {
  const zA = Math.min(z0, z1), zB = Math.max(z0, z1);
  const rows = Math.ceil((zB - zA) / HILL_STEP);
  const base = buf.pos.length / 3;
  for (let i = 0; i <= rows; i++) {
    const z = zA + (zB - zA) * (i / rows);
    buf.pos.push(x0, heightAt(x0, z) + lift, z, x1, heightAt(x1, z) + lift, z);
  }
  for (let i = 0; i < rows; i++) pushQuad(buf.idx, base + 2 * i, base + 2 * i + 1, base + 2 * i + 2, base + 2 * i + 3);
}

// Grass grid over HILL.box. Cells that are flat (all corners at 0) are left to the base
// ground plane, and cells under a lane strip are skipped so grass never pokes through asphalt.
function bankGrid() {
  const { box } = HILL;
  const x0 = Math.floor(box.x0), z0 = Math.floor(box.z0);
  const nx = Math.ceil(box.x1) - x0, nz = Math.ceil(box.z1) - z0;
  const pos = [], idx = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) pos.push(x0 + i * BANK_GRID, heightAt(x0 + i * BANK_GRID, z0 + j * BANK_GRID), z0 + j * BANK_GRID);
  }
  const at = (i, j) => j * (nx + 1) + i;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const c = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
      if (c.every(k => pos[k * 3 + 1] === 0)) continue;
      if (underRoad(x0 + (i + 0.5) * BANK_GRID, z0 + (j + 0.5) * BANK_GRID)) continue;
      pushQuad(idx, c[0], c[1], c[2], c[3]);
    }
  }
  return { pos, idx };
}

function underRoad(x, z) {
  const s = HILL.startZ - z;
  return s >= 0 && s <= HILL.laneLen && HILL.lanes.some(l => Math.abs(x - l.x) < ROAD_HALF);
}

// Quad with a -> b toward +x and a -> c toward +z: triangles (a, c, b) and (b, c, d) are
// counter-clockwise seen from +y, so the face normals point up.
function pushQuad(idx, a, b, c, d) {
  idx.push(a, c, b, b, c, d);
}

function toGeometry({ pos, idx }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// "8%" / "12%" / "18%" board at the foot of a lane, on the driver's left (west) when facing
// up the slope. Size and place were measured from HILL_START's cockpit camera at 1280x720:
// a 2.8 m board at z = startZ + 2 is ~44 px wide and clear of both A-pillars; closer to the
// start the right pillar covers the 18% board. The board stays 0.3 m off the shoulder edge
// and its bottom (2.3 m) clears a car. Front and back faces carry the same texture, so it
// reads correctly from the apron and from downhill.
const SIGN_W = 2.8, SIGN_H = 1.4, SIGN_Y = 3.0, SIGN_GAP = 0.3, SIGN_POST_R = 0.06;
function addGradeSign(scene, lane) {
  const x = lane.x - ROAD_HALF - SIGN_GAP - SIGN_W / 2, z = HILL.startZ + 2;
  const postH = SIGN_Y - SIGN_H / 2;
  const postGeo = new THREE.CylinderGeometry(SIGN_POST_R, SIGN_POST_R, postH, 6);
  const postMat = new THREE.MeshLambertMaterial({ color: 0x888888 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(x + side * (SIGN_W / 2 - 0.25), postH / 2, z); scene.add(post);
  }
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 128);
  c.strokeStyle = '#c00'; c.lineWidth = 12; c.strokeRect(6, 6, 244, 116);
  c.font = 'bold 92px sans-serif'; c.fillStyle = '#000'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(`${Math.round(lane.grade * 100)}%`, 128, 68);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) });
  const geo = new THREE.PlaneGeometry(SIGN_W, SIGN_H);
  const front = new THREE.Mesh(geo, mat); // PlaneGeometry faces +z: toward the apron
  front.position.set(x, SIGN_Y, z + 0.01); scene.add(front);
  const back = new THREE.Mesh(geo, mat); // faces −z: readable from the ramp, not mirrored
  back.rotation.y = Math.PI; back.position.set(x, SIGN_Y, z - 0.01); scene.add(back);
}

function addTree(scene, x, z, k) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * k, 0.25 * k, 2 * k, 6), new THREE.MeshLambertMaterial({ color: 0x6b4f33 }));
  trunk.position.set(x, k, z); scene.add(trunk);
  const top = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 * k, 0), new THREE.MeshLambertMaterial({ color: 0x3f6f35, flatShading: true }));
  top.position.set(x, 2.6 * k, z); scene.add(top);
}

function addHouse(scene, x, z, a) {
  const g = new THREE.Group();
  const colors = [0xd8cfc0, 0xb9876b, 0xe6dfcf, 0xa96b4f];
  const body = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 7), new THREE.MeshLambertMaterial({ color: colors[(Math.random() * 4) | 0] }));
  body.position.y = 2.5; g.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 3, 4), new THREE.MeshLambertMaterial({ color: 0x5b3a33, flatShading: true }));
  roof.position.y = 6.5; roof.rotation.y = Math.PI / 4; roof.scale.z = 0.85; g.add(roof);
  g.position.set(x, 0, z); g.rotation.y = -a; scene.add(g);
}

function addSign(scene, arm, l) {
  // Blue-on-white is fine for a prototype; UK map-type advance sign placeholder.
  const s = GEO.giveWayS + 45, side = GEO.laneW + 1.5;
  const x = arm.d.x * s - l.x * side, z = arm.d.z * s - l.z * side;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), new THREE.MeshLambertMaterial({ color: 0x888888 }));
  post.position.set(x, 1.2, z); scene.add(post);
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 192;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 192);
  c.strokeStyle = '#000'; c.lineWidth = 8; c.strokeRect(4, 4, 248, 184);
  c.beginPath(); c.arc(128, 100, 34, 0, Math.PI * 2); c.lineWidth = 12; c.stroke();
  c.font = 'bold 22px sans-serif'; c.fillStyle = '#000'; c.textAlign = 'center';
  const name = k => ARMS[(arm.id + k) % 4].town;
  c.fillText(name(2), 128, 40); // straight ahead (2nd exit)
  c.textAlign = 'left'; c.fillText(name(3), 166, 110); // right (3rd)
  c.textAlign = 'right'; c.fillText(name(1), 90, 110); // left (1st)
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.65), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) }));
  board.position.set(x, 2.8, z);
  board.rotation.y = Math.atan2(arm.d.x, arm.d.z); // face inbound traffic
  scene.add(board);
}
