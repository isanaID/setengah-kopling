// World geometry: a 4-arm UK roundabout (traffic keeps LEFT, circulates clockwise seen from above).
// Coordinates: x = east, z = south, y = up. Heading h: forward = (sin h, cos h) in (x, z).
// Ring angle a: point = (r cos a, r sin a). UK circulation = increasing a.
// Logic only, no three.js: the scene built from this layout lives in world-scene.js.
import { hillQuery } from './hills.js';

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
