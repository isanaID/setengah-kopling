// salinan dari kemudipeta 62157c5
// Small plane-geometry helpers for junction outlines: the outer boundary of a union of simple
// polygons, convex hulls, and clipping a segment against a convex polygon.
// Points are [x, z] pairs in local metres. Pure, relative imports only.

const MERGE_M = 1e-6;   // endpoints closer than this are the same point
const GAP_M = 1e-4;     // a loop may jump a gap this small: a sliver too short for the probes to judge
const PROBE_M = 1e-7;   // side probes for "is this edge on the union boundary"
const PARAM_EPS = 1e-9;

const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
const near = (p, q) => Math.abs(p[0] - q[0]) <= MERGE_M && Math.abs(p[1] - q[1]) <= MERGE_M;

/** Shoelace Σ(x_i·z_{i+1} − x_{i+1}·z_i) / 2 over a closed list of points. */
export function signedArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) sum += cross(points[i], points[(i + 1) % points.length]);
  return sum / 2;
}

/** Convex hull (monotone chain), positive shoelace; fewer than 3 distinct corners gives []. */
export function convexHull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => cross(sub(a, o), sub(b, o));
  const half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length >= 2 && turn(h[h.length - 2], h[h.length - 1], q) <= 1e-12) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  const hull = [...half(p), ...half([...p].reverse())];
  return hull.length >= 3 && signedArea(hull) > 1e-9 ? hull : [];
}

/**
 * Part of segment p0 + s·dir (dir a unit vector, s in [0, len]) inside a convex polygon of either
 * winding, as [sFrom, sTo], or null. Points within `tol` of an edge count as inside.
 */
export function clipToConvex(p0, dir, len, poly, tol = MERGE_M) {
  const sign = signedArea(poly) > 0 ? 1 : -1;
  let lo = 0;
  let hi = len;
  for (let i = 0; i < poly.length; i++) {
    const v = poly[i];
    const e = sub(poly[(i + 1) % poly.length], v);
    const el = Math.hypot(...e);
    if (el < MERGE_M) continue;
    const a = (sign * cross(e, sub(p0, v))) / el + tol; // ≥ 0 inside at s = 0
    const b = (sign * cross(e, dir)) / el;
    if (Math.abs(b) < 1e-12) {
      if (a < 0) return null;
    } else if (b > 0) lo = Math.max(lo, -a / b);
    else hi = Math.min(hi, -a / b);
    if (lo > hi) return null;
  }
  return [lo, hi];
}

/** Is p inside (or within tol of) a convex polygon of either winding? */
export const insideConvex = (p, poly, tol = MERGE_M) => clipToConvex(p, [1, 0], 0, poly, tol) !== null;

/** Even-odd point in a simple polygon. */
function insidePolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Do segments ab and cd cross at a point inside both (not at an end)? */
export function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign(cross(sub(q, p), sub(r, p)));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

function edgesOf(polys) {
  const edges = [];
  polys.forEach((poly, pi) => poly.pts.forEach((a, k) => {
    const b = poly.pts[(k + 1) % poly.pts.length];
    if (near(a, b)) return;
    const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    edges.push({ a, b, pi, tag: poly.tags?.[k] ?? null, box });
  }));
  return edges;
}

const boxesMeet = (p, q) => p[0] <= q[2] + MERGE_M && q[0] <= p[2] + MERGE_M && p[1] <= q[3] + MERGE_M && q[1] <= p[3] + MERGE_M;

/** Parameters along e where f crosses or touches it, including collinear overlap ends. */
function splitParams(e, f, out) {
  const d1 = sub(e.b, e.a);
  const d2 = sub(f.b, f.a);
  const den = cross(d1, d2);
  const l1 = Math.hypot(...d1);
  const w = sub(f.a, e.a);
  if (Math.abs(den) > 1e-12 * l1 * Math.hypot(...d2)) {
    const t = cross(w, d2) / den;
    const u = cross(w, d1) / den;
    const eps = MERGE_M / l1;
    if (t > -eps && t < 1 + eps && u > -MERGE_M / Math.hypot(...d2) && u < 1 + MERGE_M / Math.hypot(...d2)) out.push(t);
    return;
  }
  if (Math.abs(cross(d1, w)) / l1 > MERGE_M) return; // parallel, apart
  out.push(dot(w, d1) / (l1 * l1), dot(sub(f.b, e.a), d1) / (l1 * l1));
}

const lerp = (a, b, t) => (t <= 0 ? a : t >= 1 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);

/** Pieces of every edge that lie on the union boundary, each turned so the union is on its left. */
function boundaryPieces(polys) {
  const edges = edgesOf(polys);
  const inUnion = (p) => polys.some((poly) => insidePolygon(p, poly.pts));
  const pieces = [];
  for (const e of edges) {
    const ts = [0, 1];
    for (const f of edges) if (f.pi !== e.pi && boxesMeet(e.box, f.box)) splitParams(e, f, ts);
    const sorted = ts.filter((t) => t > PARAM_EPS && t < 1 - PARAM_EPS).sort((x, y) => x - y);
    const cuts = [0, ...sorted, 1];
    for (let k = 1; k < cuts.length; k++) {
      const p = lerp(e.a, e.b, cuts[k - 1]);
      const q = lerp(e.a, e.b, cuts[k]);
      if (near(p, q)) continue;
      const d = sub(q, p);
      const len = Math.hypot(...d);
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const n = [(-d[1] / len) * PROBE_M, (d[0] / len) * PROBE_M]; // left of p → q (cross(d, n) > 0)
      const left = inUnion([mid[0] + n[0], mid[1] + n[1]]);
      const right = inUnion([mid[0] - n[0], mid[1] - n[1]]);
      if (left === right) continue;
      pieces.push(left ? { a: p, b: q, tag: e.tag } : { a: q, b: p, tag: e.tag });
    }
  }
  return dedupe(pieces);
}

function dedupe(pieces) {
  const out = [];
  for (const p of pieces) {
    const twin = out.find((q) => near(q.a, p.a) && near(q.b, p.b));
    if (!twin) out.push(p);
    else if (!twin.tag && p.tag) twin.tag = p.tag;
  }
  return out;
}

/**
 * Chain pieces into loops; at a shared vertex take the rightmost turn, so touching parts join one loop.
 * With no piece starting at the vertex, the loop jumps to the nearest start (or back to its own start)
 * within GAP_M: a sliver that short can be dropped by the side probes, which would leave the loop open.
 */
function loopsOf(pieces) {
  const used = pieces.map(() => false);
  const loops = [];
  for (let start = 0; start < pieces.length; start++) {
    if (used[start]) continue;
    const loop = [];
    let cur = start;
    while (cur !== -1 && !used[cur]) {
      used[cur] = true;
      loop.push(pieces[cur]);
      const from = pieces[cur];
      cur = nextPiece(pieces, used, from);
      if (cur === -1) cur = acrossGap(pieces, used, from, loop[0]);
    }
    if (loop.length >= 3 && gapTo(loop[loop.length - 1].b, loop[0].a) <= GAP_M) loops.push(loop);
  }
  return loops;
}

const gapTo = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** Nearest unused piece starting within GAP_M of from.b, or -1 (also when the loop's own start is nearer). */
function acrossGap(pieces, used, from, first) {
  let best = -1;
  let bestGap = Math.min(GAP_M, gapTo(from.b, first.a));
  pieces.forEach((p, i) => {
    const g = gapTo(from.b, p.a);
    if (!used[i] && g < bestGap) [best, bestGap] = [i, g];
  });
  return best;
}

function nextPiece(pieces, used, from) {
  const din = sub(from.b, from.a);
  let best = -1;
  let bestTurn = Infinity;
  pieces.forEach((p, i) => {
    if (used[i] || !near(p.a, from.b)) return;
    const dout = sub(p.b, p.a);
    let turn = Math.atan2(cross(din, dout), dot(din, dout)); // < 0 = right turn
    if (turn > Math.PI - 1e-9) turn = -Math.PI; // a straight reversal ranks last among right turns
    if (turn < bestTurn) [best, bestTurn] = [i, turn];
  });
  return best;
}

/**
 * Outer boundary of the union of simple polygons ({pts, tags?}, tags one per edge), as
 * {points, tags}: points wound with a NEGATIVE shoelace, tags[i] = tag of the edge from
 * points[i] to points[i + 1]. Holes are dropped. Empty input or no loop gives {points: [], tags: []}.
 */
export function unionOutline(polys) {
  const loops = loopsOf(boundaryPieces(polys.filter((p) => p.pts.length >= 3)));
  let best = null;
  let bestArea = 0;
  for (const loop of loops) {
    const area = signedArea(loop.map((p) => p.a));
    if (area > bestArea) [best, bestArea] = [loop, area];
  }
  if (!best) return { points: [], tags: [] };
  const reversed = [...best].reverse();
  return { points: reversed.map((p) => p.b), tags: reversed.map((p) => p.tag) };
}
