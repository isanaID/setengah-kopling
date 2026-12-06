// salinan dari kemudipeta 62157c5
// Outline of one junction: the asphalt polygon where its arms meet, how far from the meeting
// point each arm's own ribbon should start (its mouth), and the kerb line between neighbours.
// The polygon is the outer boundary of a union: one stub per arm (its strip from the member point
// to its mouth), the cluster's internal stretches, a core hull at each member and a miter on the
// outside of a bend; kerb returns are then rounded into the true corners.
// Pure: one node from junctionGraph plus the tile's roads in, plain data out. Relative imports only.
import { MARGIN_M } from './tiles.js';
import { unionOutline, convexHull, clipToConvex, insideConvex, segmentsCross } from './polygon-union.js';

/** Shortest mouth (m): even arms that meet at a straight angle leave this much to the junction. */
export const MOUTH_MIN_M = 1;
/** Longest mouth (m): no arm's ribbon starts farther than this from its member point. */
export const MOUTH_MAX_M = 8;
/** How far (m) an arm's ribbon may reach back past its mouth into the junction polygon. */
export const MOUTH_OVERLAP_M = 0.3;
/** Kerb return radius (m) at a right-angle corner (controller ruling R11). */
export const KERB_RADIUS_M = 1.5;

const KERB_STEPS = 4;            // arc segments per corner: 5 points, inside the 6 allowed
const FAR_M = 40;                // arms are ordered by where they are this far out, seen from the centre
const MITER_BACK_M = 4;          // outer crossing of a bend kept when at most this far behind both arms
const RING_MAX_M = MARGIN_M - 1; // no ring or kerb point farther than this from the centre
const SAME_M = 1e-6;
const TWO_PI = 2 * Math.PI;

const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
const len = (p) => Math.hypot(p[0], p[1]);
const same = (p, q) => Math.abs(p[0] - q[0]) <= SAME_M && Math.abs(p[1] - q[1]) <= SAME_M;
const keyOf = ([x, z]) => `${Math.round(x * 10)}:${Math.round(z * 10)}`; // junctions.js node ids
const pointAt = (road, k) => [road.pts[2 * k], road.pts[2 * k + 1]];

/** One arm as geometry: member point, forward and left unit vectors, half width. */
function armFrame(arm, roads) {
  const h = arm.heading;
  const origin = pointAt(roads[arm.road], arm.at);
  return { origin, key: keyOf(origin), forward: [Math.sin(h), Math.cos(h)], left: [Math.cos(h), -Math.sin(h)], half: arm.width / 2, heading: h };
}
const leftEdge = (a, s) => add(add(a.origin, a.forward, s), a.left, a.half);
const rightEdge = (a, s) => add(add(a.origin, a.forward, s), a.left, -a.half);
/** The arm's strip from its member point out to `s`, edges tagged for the outline. */
const stub = (a, s, arm) => ({
  pts: [rightEdge(a, 0), rightEdge(a, s), leftEdge(a, s), leftEdge(a, 0)],
  tags: [{ arm, side: 'right' }, { arm, side: 'end' }, { arm, side: 'left' }, { arm, side: 'base' }],
});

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
  return { s: (d[1] * b.forward[0] - d[0] * b.forward[1]) / det, t: (a.forward[0] * d[1] - a.forward[1] * d[0]) / det };
}

/**
 * The corner between neighbouring arms a (on the right) and b (on its left):
 * - 'kerb': a sidewalk corner; the edges cross at c within MOUTH_MAX_M, in front of both arms or,
 *   in a cluster, on the cluster's own asphalt; a kerb return of `tangent` m is rounded in there.
 * - 'miter': the outside of a bend (gap past a straight angle); c is the edges' crossing behind both.
 * - 'overlap': the two ribbons still overlap at MOUTH_MAX_M (a narrow Y); there is no kerb between them.
 * - 'plain': anything else (the flat side of a T, a width step); the union outline alone gives the edge.
 * reachA / reachB: how far along each arm the corner needs that arm's stub to reach.
 */
function corner(a, b, onClusterAsphalt) {
  const gap = (((b.heading - a.heading) % TWO_PI) + TWO_PI) % TWO_PI;
  const x = edgeCrossing(a, b);
  const plain = { kind: 'plain', reachA: 0, reachB: 0 };
  if (gap >= Math.PI - 1e-9) {
    const behind = x && x.s <= 0 && x.t <= 0 && x.s >= -MITER_BACK_M && x.t >= -MITER_BACK_M && a.key === b.key;
    return behind ? { ...plain, kind: 'miter', c: leftEdge(a, x.s) } : plain;
  }
  if (!x) return gap < Math.PI / 2 ? { ...plain, kind: 'overlap' } : plain;
  if (x.s > MOUTH_MAX_M || x.t > MOUTH_MAX_M) return x.s > 0 && x.t > 0 ? { ...plain, kind: 'overlap' } : plain;
  const c = leftEdge(a, x.s);
  const backOk = (v) => v >= -SAME_M || (v >= -MOUTH_MAX_M && onClusterAsphalt(c));
  if (!backOk(x.s) || !backOk(x.t)) return plain;
  const tangent = Math.max(0, Math.min(KERB_RADIUS_M / Math.tan(gap / 2), MOUTH_MAX_M - x.s, MOUTH_MAX_M - x.t));
  return { kind: 'kerb', c, gap, tangent, fa: a.forward, fb: b.forward, reachA: x.s + tangent, reachB: x.t + tangent };
}

/** Rectangles along the cluster's internal stretches, hulls at their bends, and the corners at each end. */
function internalParts(node, roads) {
  const polys = [];
  const ends = [];
  for (const { road, from, to } of node.internal ?? []) {
    const r = roads[road];
    const half = r.width / 2;
    const corners = [];
    for (let k = from; k < to; k++) {
      const p = pointAt(r, k);
      const q = pointAt(r, k + 1);
      const d = sub(q, p);
      const n = [d[1] / len(d), -d[0] / len(d)];
      const quad = [add(p, n, half), add(q, n, half), add(q, n, -half), add(p, n, -half)];
      polys.push(quad);
      corners.push(quad);
    }
    for (let k = 1; k < corners.length; k++) {
      const joint = convexHull([corners[k - 1][1], corners[k - 1][2], corners[k][0], corners[k][3]]);
      if (joint.length) polys.push(joint);
    }
    ends.push({ key: keyOf(pointAt(r, from)), pts: [corners[0][0], corners[0][3]] });
    ends.push({ key: keyOf(pointAt(r, to)), pts: [corners[corners.length - 1][1], corners[corners.length - 1][2]] });
  }
  return { polys, ends };
}

/** One hull per member point over the base corners of everything that starts there. */
function cores(frames, ends) {
  const byKey = new Map();
  const put = (key, pts) => byKey.set(key, [...(byKey.get(key) ?? []), ...pts]);
  for (const a of frames) put(a.key, [leftEdge(a, 0), rightEdge(a, 0)]);
  for (const e of ends) put(e.key, e.pts);
  return [...byKey.values()].map(convexHull).filter((h) => h.length);
}

/** How far out from s = 0 the edge p0 + s·dir stays on other asphalt without a break. */
function exitAlong(p0, dir, obstacles) {
  const spans = obstacles.map((poly) => clipToConvex(p0, dir, MOUTH_MAX_M, poly)).filter(Boolean);
  let reach = 0;
  for (let grown = true; grown;) {
    grown = false;
    for (const [lo, hi] of spans) if (lo <= reach + SAME_M && hi > reach + SAME_M) [reach, grown] = [hi, true];
  }
  return reach;
}

function mouthsOf(frames, order, corners, inner) {
  const far = frames.map((a, i) => stub(a, MOUTH_MAX_M, i).pts);
  const n = order.length;
  const mouths = frames.map(() => MOUTH_MIN_M);
  order.forEach((i, j) => {
    const a = frames[i];
    const obstacles = [...far.filter((_, k) => k !== i), ...inner];
    const exits = [exitAlong(leftEdge(a, 0), a.forward, obstacles), exitAlong(rightEdge(a, 0), a.forward, obstacles)];
    const reach = Math.max(...exits, corners[j].reachA, corners[(j + n - 1) % n].reachB);
    mouths[i] = Math.min(MOUTH_MAX_M, Math.max(MOUTH_MIN_M, reach));
  });
  return mouths;
}

/** Drop points equal to the one before, and points on a straight line between their neighbours. */
function simplify(points, closed) {
  const out = [];
  for (const p of points) if (!out.length || !same(p, out[out.length - 1])) out.push(p);
  if (closed && out.length > 1 && same(out[0], out[out.length - 1])) out.pop();
  const straight = (p, q, r) => {
    const u = sub(q, p);
    const v = sub(r, q);
    return Math.abs(u[0] * v[1] - u[1] * v[0]) <= 1e-9 * len(u) * len(v) && dot(u, v) > 0;
  };
  return out.filter((q, i) => {
    if (!closed && (i === 0 || i === out.length - 1)) return true;
    return !straight(out[(i + out.length - 1) % out.length], q, out[(i + 1) % out.length]);
  });
}

/** The outline from arm a's left mouth corner forward to arm b's right mouth corner, or [] if none. */
function kerbPath(outline, from, to, kind) {
  if (kind === 'overlap') return [];
  const { points, tags } = outline;
  const ia = points.findIndex((p) => same(p, from));
  const ib = points.findIndex((p) => same(p, to));
  if (ia < 0 || ib < 0 || ia === ib) return [];
  const path = [points[ia]];
  for (let k = ia; k !== ib; k = (k + 1) % points.length) {
    if (tags[k]?.side === 'end') return []; // would run across some arm's mouth
    path.push(points[(k + 1) % points.length]);
  }
  return simplify(path, false);
}

/** Kerb return between outward edge directions fa and fb around corner c. */
function kerbArc({ c, fa, fb, tangent, gap }) {
  const bis = add(fa, fb);
  const centre = add(c, bis, tangent / Math.cos(gap / 2) / len(bis));
  const ta = add(c, fa, tangent);
  const tb = add(c, fb, tangent);
  const a0 = Math.atan2(ta[0] - centre[0], ta[1] - centre[1]);
  const a1 = Math.atan2(tb[0] - centre[0], tb[1] - centre[1]);
  const sweep = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
  const radius = len(sub(ta, centre));
  const arc = [ta];
  for (let k = 1; k < KERB_STEPS; k++) {
    const ang = a0 + (sweep * k) / KERB_STEPS;
    arc.push([centre[0] + radius * Math.sin(ang), centre[1] + radius * Math.cos(ang)]);
  }
  return [...arc, tb];
}

/** Replace corner point c by its kerb return when both neighbours run along the arm edges far enough. */
function filleted(points, closed, k) {
  const i = points.findIndex((p) => same(p, k.c));
  if (i < 0 || (!closed && (i === 0 || i === points.length - 1))) return null;
  const n = points.length;
  const prev = points[(i + n - 1) % n];
  const next = points[(i + 1) % n];
  const along = (p, f) => { const d = sub(p, k.c); return len(d) >= k.tangent - SAME_M && dot(d, f) >= len(d) * (1 - 1e-9); };
  if (!along(prev, k.fa) || !along(next, k.fb)) return null;
  const out = simplify([...points.slice(0, i), ...kerbArc(k), ...points.slice(i + 1)], closed);
  return closed && crossesItself(out) ? null : out;
}

function crossesItself(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsCross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Pull a point onto the circle of RING_MAX_M around the centre when it lies outside. */
function clampToMargin(p, centre) {
  const d = len(sub(p, centre));
  return d <= RING_MAX_M ? p : add(centre, sub(p, centre), RING_MAX_M / d);
}

/**
 * Outline of one junction node from junctionGraph, in the tile's local metres.
 * - ring: the junction polygon [x0, z0, x1, z1, …], a simple polygon wound like pushRibbon's upward
 *   quads (negative shoelace Σ(x_i·z_{i+1} − x_{i+1}·z_i)); every point within MARGIN_M − 1 of (node.x, node.z).
 *   It covers each arm's strip up to its mouth, the cluster's internal stretches, and the kerb returns.
 * - mouths[i]: how far along node.arms[i] from its own member point its ribbon starts,
 *   within [MOUTH_MIN_M, MOUTH_MAX_M].
 * - kerbs: one flat polyline per pair of neighbouring arms in ring order, along the ring from the
 *   right arm's left mouth corner to the left arm's right mouth corner; [] where the two ribbons
 *   overlap (narrow Y) or no such edge exists.
 * A 'join' has no junction asphalt: {ring: [], mouths: [0, 0], kerbs: []}.
 * @param {{kind: 'join'|'junction', x: number, z: number, arms: Array<{road: number, at: number, heading: number, width: number}>, internal?: Array<{road: number, from: number, to: number}>}} node
 * @param {Array<{width: number, pts: number[]}>} roads
 * @returns {{ring: number[], mouths: number[], kerbs: number[][]}}
 */
export function junctionShape(node, roads) {
  if (node.kind === 'join' || node.arms.length < 2) return { ring: [], mouths: node.arms.map(() => 0), kerbs: [] };
  const centre = [node.x, node.z];
  const frames = node.arms.map((arm) => armFrame(arm, roads));
  const order = ringOrder(frames, centre);
  const n = order.length;
  const inner = internalParts(node, roads);
  const onClusterAsphalt = (p) => inner.polys.some((poly) => insideConvex(p, poly));
  const corners = order.map((i, j) => corner(frames[i], frames[order[(j + 1) % n]], onClusterAsphalt));
  const mouths = mouthsOf(frames, order, corners, inner.polys);
  const miters = order.flatMap((i, j) => (corners[j].kind === 'miter'
    ? [{ pts: [leftEdge(frames[i], 0), corners[j].c, rightEdge(frames[order[(j + 1) % n]], 0)] }] : []));
  const outline = unionOutline([
    ...frames.map((a, i) => stub(a, mouths[i], i)),
    ...inner.polys.map((pts) => ({ pts })),
    ...cores(frames, inner.ends).map((pts) => ({ pts })),
    ...miters,
  ]);
  let ring = simplify(outline.points, true);
  const kerbs = order.map((i, j) => {
    const b = order[(j + 1) % n];
    return kerbPath(outline, leftEdge(frames[i], mouths[i]), rightEdge(frames[b], mouths[b]), corners[j].kind);
  });
  corners.forEach((k, j) => {
    if (k.kind !== 'kerb' || k.tangent < SAME_M) return;
    const rounded = filleted(ring, true, k);
    if (!rounded) return;
    ring = rounded;
    kerbs[j] = filleted(kerbs[j], false, k) ?? kerbs[j];
  });
  const flat = (pts, closed) => simplify(pts.map((p) => clampToMargin(p, centre)), closed).flat();
  return { ring: flat(ring, true), mouths, kerbs: kerbs.map((k) => (k.length ? flat(k, false) : [])) };
}
