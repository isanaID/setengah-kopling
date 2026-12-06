// salinan dari kemudipeta f5f37e9
// One junction arm as geometry along its road polyline (ruling R12): the road from the arm's member
// point outward, its edges at an arc length, the stub strip out to a mouth, where an edge stays on
// other asphalt, and where two arms' facing edges cross.
// Pure: plain data in and out. Relative imports only.
import { convexHull, clipPrepared, segmentsCross } from './polygon-union.js';

const SAME_M = 1e-6;
const FIT_SLACK_M = 1e-3; // past the inner cut, so the last piece keeps some length

const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
const keyOf = ([x, z]) => `${Math.round(x * 10)}:${Math.round(z * 10)}`; // junctions.js node ids
const pointAt = (road, k) => [road.pts[2 * k], road.pts[2 * k + 1]];

const touchCache = new WeakMap();

/** Grid key → every {road, at} that touches that point (junctions.js's own index), cached per roads array. */
function touchesOf(roads) {
  let byKey = touchCache.get(roads);
  if (byKey) return byKey;
  byKey = new Map();
  roads.forEach((road, r) => {
    for (let k = 0; k < road.pts.length / 2; k++) {
      const key = keyOf(pointAt(road, k));
      const list = byKey.get(key) ?? [];
      list.push({ road: r, at: k });
      byKey.set(key, list);
    }
  });
  touchCache.set(roads, byKey);
  return byKey;
}

/**
 * Where a road that ends at point `at` goes on: at a join (the point has two arms in all, as
 * junctions.js counts them), the other way's end and the direction leaving it; else null.
 */
function joinedWay(roads, road, at) {
  const touches = touchesOf(roads).get(keyOf(pointAt(roads[road], at))) ?? [];
  const armCount = (t) => (t.at > 0 ? 1 : 0) + (t.at < roads[t.road].pts.length / 2 - 1 ? 1 : 0);
  if (touches.reduce((n, t) => n + armCount(t), 0) !== 2) return null;
  const other = touches.find((t) => t.road !== road || t.at !== at);
  if (!other) return null;
  return { road: other.road, at: other.at, dir: other.at === 0 ? 1 : -1 };
}

/** Segments of one road from point `at` in direction `dir`, appended to segs until arc length `reach`. */
function walkRoad(road, at, dir, segs, s0, reach) {
  let k = at;
  for (; s0 < reach && k + dir >= 0 && k + dir < road.pts.length / 2; k += dir) {
    const p = pointAt(road, k);
    const d = sub(pointAt(road, k + dir), p);
    const l = Math.hypot(d[0], d[1]);
    if (l < SAME_M) continue;
    const f = [d[0] / l, d[1] / l];
    segs.push({ p, f, left: [f[1], -f[0]], s0, s1: s0 + l });
    s0 += l;
  }
  return { s0, end: k };
}

const MAX_JOINS = 8; // a run of very short joined ways still ends; reach ends a normal one first

/**
 * The arm's road from its member point out to `reach` m of arc length, as segments
 * {p, f, left, s0, s1} (start point, unit forward, unit left, arc length at start and end).
 * Where the arm's way ends at a join (a plain split of one street into two ways), the path goes on
 * along the joined way, its arc length continuing (re-review 2, I1); never onto a way it has
 * already walked, so a closed loop ends where it began.
 * `length` is the arc length where the run ends at a road end or another junction before `reach`,
 * else Infinity. The first segment's frame also sits on the arm as origin/forward/left, as
 * junctions.js gives it.
 */
export function armPath(arm, roads, reach) {
  const origin = pointAt(roads[arm.road], arm.at);
  const segs = [];
  let way = { road: arm.road, at: arm.at, dir: arm.dir };
  const walkedRoads = new Set();
  let s0 = 0;
  for (let joins = 0; way && joins <= MAX_JOINS; joins++) {
    walkedRoads.add(way.road);
    const walked = walkRoad(roads[way.road], way.at, way.dir, segs, s0, reach);
    s0 = walked.s0;
    way = s0 < reach ? joinedWay(roads, way.road, walked.end) : null;
    if (way && walkedRoads.has(way.road)) way = null; // a closed loop leads back to where it began
  }
  const ended = s0 < reach;
  const h = arm.heading;
  if (!segs.length) segs.push({ p: origin, f: [Math.sin(h), Math.cos(h)], left: [Math.cos(h), -Math.sin(h)], s0: 0, s1: reach });
  return {
    origin, key: keyOf(origin), half: arm.width / 2, heading: h, segs,
    forward: segs[0].f, left: segs[0].left, length: ended ? s0 : Infinity,
  };
}

/** The segment holding arc length s: the first whose end is at or past s; the ends extend straight. */
export const segAt = (a, s) => a.segs.find((g) => s <= g.s1) ?? a.segs[a.segs.length - 1];

const onSeg = (a, g, s, side) => add(add(g.p, g.f, s - g.s0), g.left, side * a.half);
/** Point on the arm's left (side 1) or right (side −1) edge at arc length s. */
export const edgeAt = (a, s, side) => onSeg(a, segAt(a, s), s, side);

/** Arc length s moved onto a segment boundary when it lies within SAME_M of one. */
export function snapToJoint(a, s) {
  const g = a.segs.find((q) => Math.abs(q.s1 - s) <= SAME_M);
  return g ? g.s1 : s;
}

/**
 * The arm's strip from its member point out to arc length m: one quad per road segment it covers
 * and a hull over each bend, as {pts, tags} for unionOutline. Quad edges are tagged right/left along
 * the road, 'base' at the member point and 'end' on the mouth line. Each part also carries the arc
 * lengths it spans along the road: [from, to] and its segment for a quad, the bend's arc for a hull.
 */
export function stubParts(a, m, arm) {
  const live = a.segs.filter((g, k) => k === 0 || g.s0 < m);
  const parts = [];
  live.forEach((g, k) => {
    const last = k === live.length - 1;
    const from = Math.max(g.s0, 0);
    const to = last ? m : Math.min(g.s1, m);
    const tag = (side) => ({ arm, side });
    parts.push({
      pts: [onSeg(a, g, from, -1), onSeg(a, g, to, -1), onSeg(a, g, to, 1), onSeg(a, g, from, 1)],
      tags: [tag('right'), last ? tag('end') : null, tag('left'), k === 0 ? tag('base') : null],
      seg: g, from, to,
    });
    if (!last) parts.push(...bendHull(a, g, live[k + 1], arm));
  });
  return parts;
}

/**
 * The arm's strip out to arc length m as polygons {pts, tags} for unionOutline: one polygon along the
 * road (see stripOutline), or the quads and bend hulls of stubParts where the road bends too sharply.
 */
export function stubOutline(a, m, arm) {
  const strip = stripTo(a, m);
  if (!strip) return stubParts(a, m, arm);
  return [{ pts: strip.pts, tags: strip.sides.map((side) => ({ arm, side })) }];
}

/** stripOutline of the arm's road from its member point out to arc length m, or null. */
function stripTo(a, m) {
  const live = a.segs.filter((g, k) => k === 0 || g.s0 < m);
  const last = live[live.length - 1];
  return stripOutline([...live.map((g) => g.p), add(last.p, last.f, m - last.s0)], a.half);
}

/**
 * The mouth moved forward to where the strip can miter the bend just before it (D5): a mouth a little
 * past a sharp bend leaves a last piece shorter than the inner-side cut, and the quads and hull that
 * replace the strip then poke past the mouth line into the road, where the kerb would follow them.
 * m itself when the strip fits, or when no point up to `cap` on that segment makes it fit.
 */
export function fitMouth(a, m, cap) {
  if (stripTo(a, m)) return m;
  const k = a.segs.findIndex((g) => m <= g.s1);
  if (k <= 0) return m;
  const c = dot(a.segs[k - 1].f, a.segs[k].f);
  if (c <= SAME_M) return m;
  const fit = a.segs[k].s0 + a.half * Math.sqrt((1 - c) / (1 + c)) + FIT_SLACK_M;
  if (fit <= m || fit > cap || fit > a.segs[k].s1) return m;
  return stripTo(a, fit) ? fit : m;
}

/**
 * The strip of half width `half` along a polyline (two or more points) as one simple polygon, for
 * unionOutline: the right side out, the far end, the left side back, the near end. On the outside of
 * a bend both segment corners stay (with the chord between them, as a bend hull gives); on the inside
 * the two side lines meet. {pts, sides}: sides[k] names edge k ('right' | 'end' | 'left' | 'base').
 * null when a bend turns 90° or more, a segment is too short for the bends at its two ends, or the
 * strip would cross itself; the caller then unions the segments piece by piece.
 */
export function stripOutline(points, half) {
  const segs = [];
  for (let k = 1; k < points.length; k++) {
    const d = sub(points[k], points[k - 1]);
    const l = Math.hypot(d[0], d[1]);
    if (l < SAME_M) return null;
    const f = [d[0] / l, d[1] / l];
    segs.push({ p: points[k - 1], q: points[k], f, left: [f[1], -f[0]], l });
  }
  const cuts = segs.map(() => [0, 0]); // how far each inner corner reaches back along a segment, at its start and end
  for (let k = 1; k < segs.length; k++) {
    const c = dot(segs[k - 1].f, segs[k].f);
    if (c <= SAME_M) return null;
    const t = half * Math.sqrt((1 - c) / (1 + c)); // half · tan(θ/2)
    [cuts[k - 1][1], cuts[k][0]] = [t, t];
  }
  if (segs.some((g, k) => cuts[k][0] + cuts[k][1] > g.l - SAME_M)) return null;
  const side = (s) => {
    const out = [add(segs[0].p, segs[0].left, s * half)];
    for (let k = 1; k < segs.length; k++) {
      const [g, h] = [segs[k - 1], segs[k]];
      const turn = dot(h.f, g.left); // > 0: the road turns left here
      if (Math.abs(turn) < 1e-12) continue;
      if ((turn > 0) === (s > 0)) out.push(add(add(h.p, g.left, s * half), g.f, -cuts[k][0]));
      else out.push(add(h.p, g.left, s * half), add(h.p, h.left, s * half));
    }
    out.push(add(segs[segs.length - 1].q, segs[segs.length - 1].left, s * half));
    return out;
  };
  const right = side(-1);
  const left = side(1).reverse();
  const pts = [...right, ...left];
  const sides = [...right.slice(1).map(() => 'right'), 'end', ...left.slice(1).map(() => 'left'), 'base'];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if ((i === 0 && j === n - 1) || !segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) continue;
      return null;
    }
  }
  return { pts, sides };
}

/** Hull over the bend between segments g and h, its outer chords tagged as the side they continue. */
function bendHull(a, g, h, arm) {
  const ends = [[1, g], [1, h], [-1, g], [-1, h]].map(([side, q]) => ({ side, pt: add(h.p, q.left, side * a.half) }));
  const hull = convexHull(ends.map((e) => e.pt));
  if (!hull.length) return [];
  const sideOf = (pt) => ends.find((e) => e.pt === pt).side;
  const tags = hull.map((pt, i) => {
    const s = sideOf(pt);
    return s === sideOf(hull[(i + 1) % hull.length]) ? { arm, side: s > 0 ? 'left' : 'right' } : null;
  });
  return [{ pts: hull, tags, from: g.s1, to: g.s1 }];
}

/**
 * How far out from arc length 0 the arm's edge (side ±1) stays on the given convex obstacles (from
 * prepareConvex) without a break, following the road segment by segment, up to `max`.
 */
export function exitAlong(a, side, obstacles, max) {
  let reach = 0;
  for (const [k, g] of a.segs.entries()) {
    const end = k === a.segs.length - 1 ? max : Math.min(g.s1, max);
    if (end <= g.s0) break;
    const start = onSeg(a, g, g.s0, side);
    const stop = add(start, g.f, end - g.s0);
    const [x0, z0, x1, z1] = [Math.min(start[0], stop[0]), Math.min(start[1], stop[1]), Math.max(start[0], stop[0]), Math.max(start[1], stop[1])];
    const spans = [];
    for (const poly of obstacles) {
      const { box } = poly;
      if (box[0] > x1 + SAME_M || box[2] < x0 - SAME_M || box[1] > z1 + SAME_M || box[3] < z0 - SAME_M) continue;
      const span = clipPrepared(start, g.f, end - g.s0, poly);
      if (span) spans.push([span[0] + g.s0, span[1] + g.s0]);
    }
    for (let grown = true; grown;) {
      grown = false;
      for (const [lo, hi] of spans) if (lo <= reach + SAME_M && hi > reach + SAME_M) [reach, grown] = [hi, true];
    }
    if (reach < end - SAME_M) break;
  }
  return Math.min(reach, max);
}

/** Arc length along the arm's road of the road point nearest to p (the ends extend straight). */
export function arcOf(a, p) {
  let best = { d: Infinity, s: 0 };
  a.segs.forEach((g, k) => {
    const last = k === a.segs.length - 1;
    const v = sub(p, g.p);
    const u = Math.max(k === 0 ? -Infinity : 0, Math.min(last ? Infinity : g.s1 - g.s0, v[0] * g.f[0] + v[1] * g.f[1]));
    const d = Math.hypot(v[0] - g.f[0] * u, v[1] - g.f[1] * u);
    if (d < best.d) best = { d, s: g.s0 + u };
  });
  return best.s;
}

/** The arm's edge (side ±1) out to `max` as pieces {p, d, s0, s1, f}: segment edges plus bend chords. */
function edgePieces(a, side, max) {
  const out = [];
  a.segs.forEach((g, k) => {
    const last = k === a.segs.length - 1;
    const end = last ? Math.max(max, g.s1) : g.s1;
    if (g.s0 > max) return;
    const p = onSeg(a, g, g.s0, side);
    out.push({ p, d: sub(onSeg(a, g, end, side), p), s0: g.s0, s1: end, f: g.f, seg: g });
    if (!last) {
      const q = onSeg(a, g, g.s1, side);
      out.push({ p: q, d: sub(onSeg(a, a.segs[k + 1], g.s1, side), q), s0: g.s1, s1: g.s1, f: g.f, seg: g });
    }
  });
  return out;
}

/**
 * Where arm a's left edge first crosses arm b's right edge along both roads, within `max` m of arc
 * length on each: {s, t, c, fa, fb, roomA, roomB}: the crossing point, the edge directions there, how far each edge
 * runs on straight from the crossing (Infinity on a road's last segment), or null.
 */
export function pathCrossing(a, b, max) {
  let best = null;
  for (const pa of edgePieces(a, 1, max)) {
    for (const pb of edgePieces(b, -1, max)) {
      const den = cross(pa.d, pb.d);
      if (Math.abs(den) < 1e-12) continue;
      const w = sub(pb.p, pa.p);
      const u = cross(w, pb.d) / den;
      const v = cross(w, pa.d) / den;
      if (u < -1e-9 || u > 1 + 1e-9 || v < -1e-9 || v > 1 + 1e-9) continue;
      const s = pa.s0 + u * (pa.s1 - pa.s0);
      const t = pb.s0 + v * (pb.s1 - pb.s0);
      if (s > max || t > max || (best && s + t >= best.s + best.t)) continue;
      const room = (arm, pc, x) => (pc.seg === arm.segs[arm.segs.length - 1] ? Infinity : pc.seg.s1 - x);
      best = { s, t, c: add(pa.p, pa.d, u), fa: pa.f, fb: pb.f, roomA: room(a, pa, s), roomB: room(b, pb, t) };
    }
  }
  return best;
}
