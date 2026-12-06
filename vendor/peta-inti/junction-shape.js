// salinan dari kemudipeta f5f37e9
// Outline of one junction: the asphalt polygon where its arms meet, how far along each arm's road
// its own ribbon should start (its mouth), and the kerb line between neighbours.
// The polygon is the outer boundary of a union: one stub per arm (its strip along the road from the
// member point to its mouth), the cluster's internal stretches, a core hull at each member and a miter
// on the outside of a bend; kerb returns are then rounded into the true corners.
// Pure: one node from junctionGraph plus the tile's roads in, plain data out. Relative imports only.
import { MARGIN_M } from './tiles.js';
import { unionOutline, convexHull, insideConvex, segmentsCross, prepareConvex } from './polygon-union.js';
import { armPath, arcOf, edgeAt, snapToJoint, fitMouth, stubParts, stubOutline, stripOutline, exitAlong, pathCrossing } from './arm-path.js';

/** Shortest mouth (m): even arms that meet at a straight angle leave this much to the junction. */
export const MOUTH_MIN_M = 1;
/** Longest mouth (m): no arm's ribbon starts farther than this along its road from its member point. */
export const MOUTH_MAX_M = 8;
/** How far (m) an arm's ribbon may reach back past its mouth into the junction polygon. */
export const MOUTH_OVERLAP_M = 0.3;
/** Kerb return radius (m) at a right-angle corner (controller ruling R11). */
export const KERB_RADIUS_M = 1.5;

const KERB_STEPS = 4;            // arc segments per corner: 5 points, inside the 6 allowed
const FAR_M = 40;                // arms are ordered by where they are this far out, seen from the centre
const MITER_BACK_M = 4;          // outer crossing of a bend kept when at most this far behind both arms
const RING_MAX_M = MARGIN_M - 1; // no ring or kerb point farther than this from the centre
const STEP_M = 0.5;              // a shorter piece of mouth line on the outline is a width step, not a mouth
const SAME_M = 1e-6;
const TWO_PI = 2 * Math.PI;

const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
const len = (p) => Math.hypot(p[0], p[1]);
const same = (p, q) => Math.abs(p[0] - q[0]) <= SAME_M && Math.abs(p[1] - q[1]) <= SAME_M;
const headingOf = (f) => Math.atan2(f[0], f[1]);
const turn = (ha, hb) => (((hb - ha) % TWO_PI) + TWO_PI) % TWO_PI;

/** One arm as geometry: its road from the member point out to MOUTH_MAX_M (see arm-path.js). */
const armFrame = (arm, roads) => armPath(arm, roads, MOUTH_MAX_M);
/** Longest stub the arm may have: MOUTH_MAX_M, or its road's end when that comes sooner. */
const stubCap = (a) => Math.min(MOUTH_MAX_M, Math.max(MOUTH_MIN_M, a.length));

/** Arm indices in ring order: by the bearing of a point FAR_M out on each arm, seen from the centre. */
function ringOrder(frames, centre) {
  const bearing = (a) => {
    const [x, z] = sub(add(a.origin, a.forward, FAR_M), centre);
    return Math.atan2(x, z);
  };
  return frames.map((a, i) => ({ i, b: bearing(a) })).sort((p, q) => p.b - q.b || p.i - q.i).map((e) => e.i);
}

/** Where the lines of arm a's left edge and arm b's right edge (first segments) meet: {s, t}, or null. */
function edgeCrossing(a, b) {
  const d = sub(add(b.origin, b.left, -b.half), add(a.origin, a.left, a.half));
  const det = a.forward[1] * b.forward[0] - a.forward[0] * b.forward[1]; // solve s·fa − t·fb = d
  if (Math.abs(det) < 1e-6) return null;
  return { s: (d[1] * b.forward[0] - d[0] * b.forward[1]) / det, t: (a.forward[0] * d[1] - a.forward[1] * d[0]) / det };
}

/**
 * The corner between neighbouring arms a (on the right) and b (on its left):
 * - 'kerb': a sidewalk corner; the edges cross at c within MOUTH_MAX_M along both roads, in front of
 *   both arms or, in a cluster, on the cluster's own asphalt; a kerb return of `tangent` m goes there.
 * - 'miter': the outside of a bend (gap past a straight angle); c is the edges' crossing behind both.
 * - 'overlap': the edges meet beyond MOUTH_MAX_M along both roads (or never) and the two stubs still
 *   overlap at their full length (a narrow Y); there is no kerb between them.
 * - 'plain': anything else (the flat side of a T, a width step); the union outline alone gives the edge.
 * reachA / reachB: how far along each arm's road the corner needs that arm's stub to reach.
 */
function corner(a, b, onClusterAsphalt) {
  const gap = turn(a.heading, b.heading);
  const x = edgeCrossing(a, b);
  const plain = { kind: 'plain', reachA: 0, reachB: 0 };
  if (gap >= Math.PI - 1e-9) {
    const behind = x && x.s <= 0 && x.t <= 0 && x.s >= -MITER_BACK_M && x.t >= -MITER_BACK_M && a.key === b.key;
    return behind ? { ...plain, kind: 'miter', c: edgeAt(a, x.s, 1) } : plain;
  }
  const overlap = () => (stillOverlap(a, b) ? { ...plain, kind: 'overlap' } : plain);
  if (!x) return gap < Math.PI / 2 ? overlap() : plain;
  if (x.s > 0 && x.t > 0 && (x.s > a.segs[0].s1 || x.t > b.segs[0].s1)) {
    const y = pathCrossing(a, b, MOUTH_MAX_M); // the roads bend before the lines meet: follow them
    if (y) return kerbAt(y, turn(headingOf(y.fa), headingOf(y.fb)), plain);
    return x.s > MOUTH_MAX_M && x.t > MOUTH_MAX_M ? overlap() : plain;
  }
  if (x.s > MOUTH_MAX_M || x.t > MOUTH_MAX_M) return x.s > MOUTH_MAX_M && x.t > MOUTH_MAX_M ? overlap() : plain;
  const c = edgeAt(a, x.s, 1);
  const backOk = (v) => v >= -SAME_M || (v >= -MOUTH_MAX_M && onClusterAsphalt(c));
  if (!backOk(x.s) || !backOk(x.t)) return plain;
  const roomA = a.segs.length > 1 ? a.segs[0].s1 - Math.max(x.s, 0) : Infinity;
  const roomB = b.segs.length > 1 ? b.segs[0].s1 - Math.max(x.t, 0) : Infinity;
  return kerbAt({ ...x, c, fa: a.forward, fb: b.forward, roomA, roomB }, gap, plain);
}

/**
 * Do the two arms still overlap where their stubs end: a's left edge there on b's road, or b's right
 * edge on a's (a road that goes on is followed past its own stub's end).
 */
function stillOverlap(a, b) {
  const on = (p, arm) => {
    const reach = arm.length === Infinity ? 2 * MOUTH_MAX_M : stubCap(arm);
    return stubParts(arm, reach, 0).some((part) => insideConvex(p, part.pts));
  };
  return on(edgeAt(a, stubCap(a), 1), b) || on(edgeAt(b, stubCap(b), -1), a);
}

/** A kerb corner at crossing {s, t, c, fa, fb} with outward edge directions fa, fb, gap between them. */
function kerbAt({ s, t, c, fa, fb, roomA, roomB }, gap, plain) {
  if (gap <= 1e-9 || gap >= Math.PI - 1e-9) return plain;
  const tangent = Math.max(0, Math.min(KERB_RADIUS_M / Math.tan(gap / 2), MOUTH_MAX_M - s, MOUTH_MAX_M - t, roomA, roomB));
  return { kind: 'kerb', c, gap, tangent, fa, fb, reachA: s + tangent, reachB: t + tangent };
}

/**
 * One internal stretch as few polygons for the union: one strip where it fits, else the outline of its
 * own pieces (its holes do not matter: the junction keeps only its outer boundary), else the pieces.
 */
function stretchOutline(points, half, pieces) {
  const strip = stripOutline(points, half);
  if (strip) return [strip.pts];
  const own = unionOutline(pieces.map((pts) => ({ pts }))).points;
  return own.length >= 3 ? [own] : pieces;
}

/**
 * The cluster's internal stretches: convex pieces (a rectangle per segment, a hull at each bend), the
 * same asphalt as one polygon per stretch where it fits (strips, for the union), and the corners at
 * each end.
 */
function internalParts(node, roads) {
  const polys = [];
  const strips = [];
  const ends = [];
  for (const { road, from, to } of node.internal ?? []) {
    const r = roads[road];
    const half = r.width / 2;
    const corners = [];
    const own = [];
    const at = (k) => [r.pts[2 * k], r.pts[2 * k + 1]];
    for (let k = from; k < to; k++) {
      const p = at(k);
      const d = sub(at(k + 1), p);
      const n = [d[1] / len(d), -d[0] / len(d)];
      const quad = [add(p, n, half), add(at(k + 1), n, half), add(at(k + 1), n, -half), add(p, n, -half)];
      own.push(quad);
      corners.push(quad);
    }
    for (let k = 1; k < corners.length; k++) {
      const joint = convexHull([corners[k - 1][1], corners[k - 1][2], corners[k][0], corners[k][3]]);
      if (joint.length) own.push(joint);
    }
    polys.push(...own);
    strips.push(...stretchOutline(Array.from({ length: to - from + 1 }, (_, k) => at(from + k)), half, own));
    const key = (p) => `${Math.round(p[0] * 10)}:${Math.round(p[1] * 10)}`;
    ends.push({ key: key(at(from)), pts: [corners[0][0], corners[0][3]] });
    ends.push({ key: key(at(to)), pts: [corners[corners.length - 1][1], corners[corners.length - 1][2]] });
  }
  return { polys, strips, ends };
}

/** One hull per member point over the base corners of everything that starts there. */
function cores(frames, ends) {
  const byKey = new Map();
  const put = (key, pts) => byKey.set(key, [...(byKey.get(key) ?? []), ...pts]);
  for (const a of frames) put(a.key, [edgeAt(a, 0, 1), edgeAt(a, 0, -1)]);
  for (const e of ends) put(e.key, e.pts);
  return [...byKey.values()].map(convexHull).filter((h) => h.length);
}

/**
 * How far along arm i's road the other arms' edges, followed from their member points, stay on its
 * stub: the farthest of where each edge starts, bends and leaves it.
 */
function intrusion(frames, far, i) {
  let reach = 0;
  frames.forEach((b, j) => {
    if (j === i) return;
    for (const side of [1, -1]) {
      const r = exitAlong(b, side, far[i], stubCap(b));
      if (r <= SAME_M) continue;
      const stops = [0, ...b.segs.map((g) => g.s1).filter((s) => s < r), r];
      for (const s of stops) reach = Math.max(reach, arcOf(frames[i], edgeAt(b, s, side)));
    }
  });
  return reach;
}

/** Where segments pq and uv meet (ends included), or null. */
function meet(p, q, u, v) {
  const d = sub(q, p);
  const e = sub(v, u);
  const den = d[0] * e[1] - d[1] * e[0];
  if (Math.abs(den) < 1e-12) return null;
  const w = sub(u, p);
  const s = (w[0] * e[1] - w[1] * e[0]) / den;
  const t = (w[0] * d[1] - w[1] * d[0]) / den;
  return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? add(p, d, s) : null;
}

const boxesMeet = (p, q) => p[0] <= q[2] + SAME_M && q[0] <= p[2] + SAME_M && p[1] <= q[3] + SAME_M && q[1] <= p[3] + SAME_M;
/** Is p inside (or within SAME_M of) a prepared convex polygon? */
const holds = (poly, p) => poly.edges.every((e) => poly.sign * (e.d[0] * (p[1] - e.p[1]) - e.d[1] * (p[0] - e.p[0])) >= -SAME_M * e.len);

/**
 * How far along its road an arm's stub parts (prepareConvex, with their arc spans) are overlapped by the
 * prepared convex pieces: the farthest arc of any corner of an overlap, measured along the part's own
 * segment (a bend hull counts at its bend). A piece none of whose corners projects past the reach so
 * far cannot add to it: every point of an overlap projects between its corners.
 */
function coverReach(parts, pieces) {
  let reach = 0;
  for (const part of parts) {
    const arcOn = (p) => (part.seg ? Math.min(part.to, Math.max(part.from, part.seg.s0 + dot(sub(p, part.seg.p), part.seg.f))) : part.to);
    for (const piece of pieces) {
      if (!boxesMeet(piece.box, part.poly.box) || !piece.pts.some((p) => arcOn(p) > reach)) continue;
      const see = (p) => { reach = Math.max(reach, arcOn(p)); };
      for (const p of piece.pts) if (holds(part.poly, p)) see(p);
      for (const p of part.poly.pts) if (holds(piece, p)) see(p);
      for (const e of piece.edges) for (const f of part.poly.edges) { const x = meet(e.p, e.q, f.p, f.q); if (x) see(x); }
    }
  }
  return reach;
}

/**
 * Mouth per arm (arc length): far enough that both its edges leave other asphalt (the other arms'
 * stubs, the internal stretches and the core hulls), that the other arms' edges, the internal
 * stretches and the core hulls stay behind it inside its own strip, and that its kerb corners fit.
 */
function mouthsOf(frames, order, corners, inner, hubs) {
  const farParts = frames.map((a, i) => stubParts(a, stubCap(a), i).map((p) => ({ ...p, poly: prepareConvex(p.pts) })));
  const far = farParts.map((parts) => parts.map((p) => p.poly));
  const fixed = [...inner, ...hubs].map(prepareConvex);
  const n = order.length;
  const mouths = frames.map(() => MOUTH_MIN_M);
  order.forEach((i, j) => {
    const a = frames[i];
    const obstacles = [...far.filter((_, k) => k !== i).flat(), ...fixed];
    const exits = [exitAlong(a, 1, obstacles, MOUTH_MAX_M), exitAlong(a, -1, obstacles, MOUTH_MAX_M)];
    const covers = Math.max(intrusion(frames, far, i), coverReach(farParts[i], fixed));
    const reach = Math.max(...exits, covers, corners[j].reachA, corners[(j + n - 1) % n].reachB);
    mouths[i] = fitMouth(a, snapToJoint(a, Math.min(stubCap(a), Math.max(MOUTH_MIN_M, reach))), stubCap(a));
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

/** Runs of consecutive outline edges on one arm's mouth line: {arm, from, to, length} by vertex index. */
function mouthRuns({ points, tags }) {
  const n = points.length;
  const armAt = (k) => (tags[k]?.side === 'end' ? tags[k].arm : -1);
  let start = 0; // an edge that does not continue a run from the edge before it
  while (start < n && armAt(start) >= 0 && armAt(start) === armAt((start + n - 1) % n)) start++;
  if (start === n) return [];
  const runs = [];
  for (let j = 0; j < n; j++) {
    const k = (start + j) % n;
    if (armAt(k) < 0) continue;
    const step = len(sub(points[(k + 1) % n], points[k]));
    const last = runs[runs.length - 1];
    if (last && last.to === k && last.arm === armAt(k)) [last.to, last.length] = [(k + 1) % n, last.length + step];
    else runs.push({ arm: armAt(k), from: k, to: (k + 1) % n, length: step });
  }
  return runs;
}

/**
 * Kerbs along the outline between neighbouring mouths. A mouth is a run of one arm's mouth line on the
 * outline: its longest run, or any run of at least STEP_M (an overlapping Y cuts a mouth line in two).
 * Shorter runs are width steps of a third arm and stay inside the kerb. The kerb runs from the end of
 * one mouth to the start of the next; none runs between two pieces of one mouth or across an
 * overlapping narrow Y. kerbs[i] starts at arm i's mouth; it is [] when arm i has none on the outline.
 */
function kerbsOf(outline, count, overlapping) {
  const all = mouthRuns(outline);
  const longest = new Map();
  for (const r of all) if (!longest.has(r.arm) || r.length > longest.get(r.arm).length) longest.set(r.arm, r);
  const runs = all.filter((r) => r.length >= STEP_M || longest.get(r.arm) === r).sort((p, q) => p.from - q.from);
  const kerbs = Array.from({ length: count }, () => []);
  runs.forEach((r, j) => {
    const next = runs[(j + 1) % runs.length];
    if (runs.length < 2 || next.arm === r.arm || overlapping(r.arm, next.arm)) return;
    const path = [];
    for (let k = r.to; ; k = (k + 1) % outline.points.length) {
      path.push(outline.points[k]);
      if (k === next.from) break;
    }
    if (path.length >= 2 && path.length > kerbs[r.arm].length) kerbs[r.arm] = simplify(path, false);
  });
  return kerbs;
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

/** The union's outline, or, should it close no loop, the hull of its pieces (no tags, so no kerbs). */
function outlineOf(polys) {
  const outline = unionOutline(polys);
  if (outline.points.length >= 3) return outline;
  const hull = convexHull(polys.flatMap((p) => p.pts)).reverse();
  return { points: hull, tags: hull.map(() => null) };
}

/** A kerb point less than this deep inside another carriageway still sits on the asphalt edge (m). */
const KERB_INSET_M = 0.1;
const segmentCache = new WeakMap();

/** Every road segment of the tile as a rectangle {o, f, l, len, half, layer, box}, cached per roads array. */
function roadSegments(roads) {
  let segs = segmentCache.get(roads);
  if (segs) return segs;
  segs = [];
  roads.forEach((road) => {
    for (let k = 0; k + 1 < road.pts.length / 2; k++) {
      const o = [road.pts[2 * k], road.pts[2 * k + 1]];
      const d = sub([road.pts[2 * k + 2], road.pts[2 * k + 3]], o);
      const l = len(d);
      if (l <= 2 * KERB_INSET_M || road.width / 2 <= KERB_INSET_M) continue;
      const f = [d[0] / l, d[1] / l];
      const r = road.width / 2;
      const box = [Math.min(o[0], o[0] + d[0]) - r, Math.min(o[1], o[1] + d[1]) - r, Math.max(o[0], o[0] + d[0]) + r, Math.max(o[1], o[1] + d[1]) + r];
      segs.push({ o, f, l: [f[1], -f[0]], len: l, half: r, layer: road.layer ?? 0, box });
    }
  });
  segmentCache.set(roads, segs);
  return segs;
}

/** Parameter range [u0, u1] of segment p → q lying more than KERB_INSET_M inside rectangle c, or null. */
function insideRange(p, q, c) {
  const s0 = dot(sub(p, c.o), c.f);
  const t0 = dot(sub(p, c.o), c.l);
  const ds = dot(sub(q, p), c.f);
  const dt = dot(sub(q, p), c.l);
  const w = c.half - KERB_INSET_M;
  let lo = 0;
  let hi = 1;
  for (const [v, k] of [[KERB_INSET_M - s0, -ds], [s0 - c.len + KERB_INSET_M, ds], [t0 - w, dt], [-t0 - w, -dt]]) {
    if (Math.abs(k) < 1e-12) {
      if (v >= 0) return null;
    } else if (k > 0) hi = Math.min(hi, -v / k);
    else lo = Math.max(lo, -v / k);
  }
  return hi - lo > SAME_M ? [lo, hi] : null;
}

/** The runs of a kerb polyline that lie inside none of the rectangles. */
function kerbRuns(path, rects) {
  const runs = [];
  let run = [path[0]];
  for (let k = 1; k < path.length; k++) {
    const [p, q] = [path[k - 1], path[k]];
    const cuts = rects.map((c) => insideRange(p, q, c)).filter(Boolean).sort((x, y) => x[0] - y[0]);
    let u = 0;
    for (const [lo, hi] of cuts) {
      if (lo > u) run.push(add(p, sub(q, p), lo));
      if (hi > u) {
        if (run.length >= 2) runs.push(run);
        run = [add(p, sub(q, p), hi)];
        u = hi;
      }
    }
    if (u < 1) run.push(q);
  }
  if (run.length >= 2) runs.push(run);
  return runs;
}

function boxOfPoints(pts) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of pts) {
    if (x < box[0]) box[0] = x;
    if (z < box[1]) box[1] = z;
    if (x > box[2]) box[2] = x;
    if (z > box[3]) box[3] = z;
  }
  return box;
}

const CELL_M = 16; // grid cell of the segment index
const gridCache = new WeakMap();
const cellOf = (v) => Math.floor(v / CELL_M);

/** roadSegments by grid cell: each segment listed in every cell its box touches, cached per roads array. */
function segmentGrid(roads) {
  let grid = gridCache.get(roads);
  if (grid) return grid;
  grid = new Map();
  for (const c of roadSegments(roads)) {
    for (let i = cellOf(c.box[0]); i <= cellOf(c.box[2]); i++) {
      for (let j = cellOf(c.box[1]); j <= cellOf(c.box[3]); j++) {
        const key = `${i}:${j}`;
        const list = grid.get(key);
        if (list) list.push(c);
        else grid.set(key, [c]);
      }
    }
  }
  gridCache.set(roads, grid);
  return grid;
}

/** The road segments on one of `layers` whose box meets the points' box: the carriageways a kerb can lie in. */
function carriagewaysNear(roads, layers, pts) {
  const box = boxOfPoints(pts);
  const grid = segmentGrid(roads);
  const found = new Set();
  for (let i = cellOf(box[0]); i <= cellOf(box[2]); i++) {
    for (let j = cellOf(box[1]); j <= cellOf(box[3]); j++) {
      for (const c of grid.get(`${i}:${j}`) ?? []) if (layers.has(c.layer) && boxesMeet(c.box, box)) found.add(c);
    }
  }
  return [...found];
}

const pathLength = (pts) => pts.reduce((sum, p, k) => (k ? sum + len(sub(p, pts[k - 1])) : 0), 0);

/**
 * The kerb with every stretch more than KERB_INSET_M inside a carriageway of the same level removed
 * (QA D5): there the asphalt goes on into another road or the arm's own road further out, so there is
 * no edge to draw. One polyline per kerb stays: the longest run left, or [] when none is KERB_INSET_M long.
 */
function trimKerb(path, carriageways) {
  if (path.length < 2) return [];
  const box = boxOfPoints(path);
  const rects = carriageways.filter((c) => boxesMeet(c.box, box));
  let best = [];
  let bestLength = KERB_INSET_M;
  for (const run of kerbRuns(path, rects)) {
    const l = pathLength(run);
    if (l >= bestLength) [best, bestLength] = [run, l];
  }
  return best;
}

/**
 * Outline of one junction node from junctionGraph, in the tile's local metres.
 * - ring: the junction polygon [x0, z0, x1, z1, …], a simple polygon wound like pushRibbon's upward
 *   quads (negative shoelace Σ(x_i·z_{i+1} − x_{i+1}·z_i)); every point within MARGIN_M − 1 of (node.x, node.z).
 *   It covers each arm's road up to its mouth, the cluster's internal stretches, and the kerb returns.
 * - mouths[i]: arc length along node.arms[i]'s road polyline, from its own member point, where its
 *   ribbon starts, within [MOUTH_MIN_M, MOUTH_MAX_M]. Where the arm's way ends at a join (two ways
 *   meeting end to end), the polyline goes on along the joined way and the arc length runs on across
 *   the join, so a mouth can lie on the joined way. The mouth is no farther than where the run ends
 *   at a road end or another junction, unless that is under MOUTH_MIN_M. Ribbons, and runs joined
 *   to the arm's way, are trimmed at arc length mouths[i] − MOUTH_OVERLAP_M along that run.
 * - kerbs[i]: flat polyline along the ring, starting at node.arms[i]'s mouth line and running towards
 *   the next mouth line round the ring (the asphalt edge there, kerb return included). Stretches
 *   lying more than KERB_INSET_M inside any road's carriageway on the arms' layer are cut out, and
 *   the longest run left is kept. [] where the two ribbons overlap (narrow Y), where arm i's mouth
 *   line does not reach the ring, or where nothing is left after the cut. Draw kerbs as they come;
 *   do not pair them with arms by index.
 * A 'join' has no junction asphalt: {ring: [], mouths: [0, 0], kerbs: []}.
 * @param {{kind: 'join'|'junction', x: number, z: number, arms: Array<{road: number, at: number, dir: number, heading: number, width: number}>, internal?: Array<{road: number, from: number, to: number}>}} node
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
  const hubs = cores(frames, inner.ends);
  const mouths = mouthsOf(frames, order, corners, inner.polys, hubs);
  const miters = order.flatMap((i, j) => (corners[j].kind === 'miter'
    ? [{ pts: [edgeAt(frames[i], 0, 1), corners[j].c, edgeAt(frames[order[(j + 1) % n]], 0, -1)] }] : []));
  const outline = outlineOf([
    ...frames.flatMap((a, i) => stubOutline(a, mouths[i], i)),
    ...inner.strips.map((pts) => ({ pts })),
    ...hubs.map((pts) => ({ pts })),
    ...miters,
  ]);
  const overlapping = (p, q) => order.some((i, j) => i === p && order[(j + 1) % n] === q && corners[j].kind === 'overlap');
  let kerbs = kerbsOf(outline, n, overlapping);
  let ring = simplify(outline.points, true);
  for (const k of corners) {
    if (k.kind !== 'kerb' || k.tangent < SAME_M) continue;
    const rounded = filleted(ring, true, k);
    if (!rounded) continue;
    ring = rounded;
    kerbs = kerbs.map((path) => (path.length ? filleted(path, false, k) ?? path : path));
  }
  const clamped = (pts, closed) => simplify(pts.map((p) => clampToMargin(p, centre)), closed);
  const finalRing = clamped(ring, true);
  const carriageways = carriagewaysNear(roads, new Set(node.arms.map((arm) => arm.layer ?? 0)), finalRing);
  return { ring: finalRing.flat(), mouths, kerbs: kerbs.map((k) => (k.length ? trimKerb(clamped(k, false), carriageways).flat() : [])) };
}
