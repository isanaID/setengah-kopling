// salinan dari kemudipeta 8a2ccdc
// Outline of one junction: the asphalt polygon where its arms meet, how far from the meeting
// point each arm's own ribbon should start (its mouth), and the kerb line between neighbours.
// Pure: one node from junctionGraph plus the tile's roads in, plain data out.
// Relative imports only.
import { MARGIN_M } from './tiles.js';

/** Shortest mouth (m): even arms that meet at a straight angle leave this much to the junction. */
export const MOUTH_MIN_M = 1;
/** Longest mouth (m): a corner farther out than this is replaced by a point at this distance. */
export const MOUTH_MAX_M = 8;
/** How far (m) an arm's ribbon may reach back past its mouth into the junction polygon. */
export const MOUTH_OVERLAP_M = 0.3;

const KERB_RADIUS_M = 0.45; // kerb return radius at a right-angle corner (keeps a + mouth within 0.5 m of half width)
const KERB_STEPS = 4;       // arc segments per corner: 5 points, inside the 6 allowed
const FAR_M = 40;           // arms are ordered by where they are this far out, seen from the centre
const RING_MAX_M = MARGIN_M - 1; // no ring or kerb point farther than this from the centre
const EPS = 1e-9;

const TWO_PI = 2 * Math.PI;
const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];

/** One arm as geometry: member point, forward and left unit vectors, half width. */
function armFrame(arm, roads) {
  const pts = roads[arm.road].pts;
  const h = arm.heading;
  return {
    origin: [pts[2 * arm.at], pts[2 * arm.at + 1]],
    forward: [Math.sin(h), Math.cos(h)],
    left: [Math.cos(h), -Math.sin(h)], // heading grows toward this side
    half: arm.width / 2,
    heading: h,
  };
}
const leftEdge = (a, s) => add(add(a.origin, a.forward, s), a.left, a.half);
const rightEdge = (a, s) => add(add(a.origin, a.forward, s), a.left, -a.half);
const along = (a, p) => dot(sub(p, a.origin), a.forward);

/** Arm indices in ring order: by the bearing of a point FAR_M out on each arm, seen from the centre. */
function ringOrder(frames, centre) {
  const bearing = (a) => {
    const [x, z] = sub(add(a.origin, a.forward, FAR_M), centre);
    return Math.atan2(x, z);
  };
  return frames.map((a, i) => ({ i, b: bearing(a) })).sort((p, q) => p.b - q.b || p.i - q.i).map((e) => e.i);
}

/** Where the left edge of arm a meets the right edge of arm b: {s, t} along each, or null if parallel. */
function edgeCrossing(a, b) {
  const d = sub(add(b.origin, b.left, -b.half), add(a.origin, a.left, a.half));
  const det = a.forward[1] * b.forward[0] - a.forward[0] * b.forward[1]; // solve s·fa − t·fb = d
  if (Math.abs(det) < 1e-6) return null;
  const s = (d[1] * b.forward[0] - d[0] * b.forward[1]) / det;
  const t = (a.forward[0] * d[1] - a.forward[1] * d[0]) / det;
  return { s, t };
}

/** Kerb return at corner c between outward edge directions fa and fb (gap angle `gap`). */
function kerbArc(c, a, b, s, t, gap) {
  const tangent = Math.max(0, Math.min(KERB_RADIUS_M / Math.tan(gap / 2), MOUTH_MAX_M - s, MOUTH_MAX_M - t));
  if (tangent < 1e-6) return { points: [c], sa: s, sb: t };
  const bis = add(a.forward, b.forward);
  const len = Math.hypot(...bis);
  const centre = add(c, bis, tangent / Math.cos(gap / 2) / len);
  const ta = add(c, a.forward, tangent);
  const tb = add(c, b.forward, tangent);
  const a0 = Math.atan2(ta[0] - centre[0], ta[1] - centre[1]);
  const a1 = Math.atan2(tb[0] - centre[0], tb[1] - centre[1]);
  const sweep = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
  const radius = Math.hypot(...sub(ta, centre));
  const points = [];
  for (let k = 0; k <= KERB_STEPS; k++) {
    const ang = a0 + (sweep * k) / KERB_STEPS;
    points.push(k === 0 ? ta : k === KERB_STEPS ? tb : [centre[0] + radius * Math.sin(ang), centre[1] + radius * Math.cos(ang)]);
  }
  return { points, sa: s + tangent, sb: t + tangent };
}

/**
 * The corner between neighbouring arms a (on the right) and b (on its left), as one of:
 * - 'none': the gap is a straight angle or wider, the two edges just join (the flat side of a T);
 * - 'kerb': the edges cross within MOUTH_MAX_M; points = the kerb return around that crossing;
 * - 'point': they cross too far out or never; points = one point between both edges at MOUTH_MAX_M.
 * `reachA`/`reachB` = how far along each arm the corner reaches (its share of that arm's mouth).
 */
function corner(a, b) {
  const gap = (((b.heading - a.heading) % TWO_PI) + TWO_PI) % TWO_PI;
  if (gap >= Math.PI - EPS) return { kind: 'none', points: [], reachA: 0, reachB: 0 };
  const cross = edgeCrossing(a, b);
  const near = cross && Math.abs(cross.s) <= MOUTH_MAX_M && Math.abs(cross.t) <= MOUTH_MAX_M;
  if (!near) {
    const p = add(leftEdge(a, MOUTH_MAX_M), sub(rightEdge(b, MOUTH_MAX_M), leftEdge(a, MOUTH_MAX_M)), 0.5);
    return { kind: 'point', points: [p], reachA: along(a, p), reachB: along(b, p) };
  }
  const arc = kerbArc(leftEdge(a, cross.s), a, b, cross.s, cross.t, gap);
  return { kind: 'kerb', points: arc.points, reachA: arc.sa, reachB: arc.sb };
}

const clampMouth = (m) => Math.min(MOUTH_MAX_M, Math.max(MOUTH_MIN_M, m));

/** Pull a point onto the circle of RING_MAX_M around the centre when it lies outside. */
function clampToMargin(p, centre) {
  const d = Math.hypot(...sub(p, centre));
  return d <= RING_MAX_M ? p : add(centre, sub(p, centre), RING_MAX_M / d);
}

/** Flatten, dropping a point equal to the one before it (and, for a ring, the last equal to the first). */
function flatten(points, closed) {
  const out = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(...sub(p, last)) > 1e-6) out.push(p);
  }
  if (closed && out.length > 1 && Math.hypot(...sub(out[0], out[out.length - 1])) <= 1e-6) out.pop();
  return out.flat();
}

/**
 * Outline of one junction node from junctionGraph, in the tile's local metres.
 * - ring: the junction polygon [x0, z0, x1, z1, …], wound like pushRibbon's upward quads
 *   (negative shoelace Σ(x_i·z_{i+1} − x_{i+1}·z_i)); every point within MARGIN_M − 1 of (node.x, node.z).
 * - mouths[i]: how far along node.arms[i] from its own member point its ribbon starts,
 *   within [MOUTH_MIN_M, MOUTH_MAX_M].
 * - kerbs: one flat polyline per pair of neighbouring arms in ring order, from the right arm's
 *   left edge at its mouth, round the corner, to the left arm's right edge at its mouth.
 * A 'join' has no junction asphalt: {ring: [], mouths: [0, 0], kerbs: []}.
 * @param {{kind: 'join'|'junction', x: number, z: number, arms: Array<{road: number, at: number, heading: number, width: number}>}} node
 * @param {Array<{width: number, pts: number[]}>} roads
 * @returns {{ring: number[], mouths: number[], kerbs: number[][]}}
 */
export function junctionShape(node, roads) {
  if (node.kind === 'join' || node.arms.length < 2) return { ring: [], mouths: node.arms.map(() => 0), kerbs: [] };
  const centre = [node.x, node.z];
  const frames = node.arms.map((arm) => armFrame(arm, roads));
  const order = ringOrder(frames, centre);
  const n = order.length;
  const corners = order.map((i, j) => corner(frames[i], frames[order[(j + 1) % n]]));
  const mouths = frames.map(() => MOUTH_MIN_M);
  order.forEach((i, j) => {
    const prev = corners[(j + n - 1) % n];
    mouths[i] = clampMouth(Math.max(corners[j].reachA, prev.reachB));
  });
  const ring = [];
  const kerbs = [];
  order.forEach((i, j) => {
    const a = frames[i];
    const next = order[(j + 1) % n];
    const c = corners[j];
    if (corners[(j + n - 1) % n].kind !== 'point') ring.push(rightEdge(a, mouths[i]));
    if (c.kind !== 'point') ring.push(leftEdge(a, mouths[i]));
    ring.push(...c.points);
    const kerb = [leftEdge(a, mouths[i]), ...c.points, rightEdge(frames[next], mouths[next])];
    kerbs.push(flatten(kerb.map((p) => clampToMargin(p, centre)), false));
  });
  return { ring: flatten(ring.map((p) => clampToMargin(p, centre)), true), mouths, kerbs };
}
