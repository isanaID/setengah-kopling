// salinan dari kemudipeta e3b0e55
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
 * A convex polygon of either winding, ready for repeated tests: its corners, bounding box
 * [x0, z0, x1, z1], winding sign, and edges {p, q, d, len} (corner, next corner, q − p, |q − p|).
 */
export function prepareConvex(pts) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    if (p[0] < box[0]) box[0] = p[0];
    if (p[1] < box[1]) box[1] = p[1];
    if (p[0] > box[2]) box[2] = p[0];
    if (p[1] > box[3]) box[3] = p[1];
  }
  const edges = pts.map((p, k) => {
    const q = pts[(k + 1) % pts.length];
    const d = sub(q, p);
    return { p, q, d, len: Math.hypot(d[0], d[1]) };
  });
  return { pts, box, sign: signedArea(pts) > 0 ? 1 : -1, edges };
}

/**
 * Part of segment p0 + s·dir (dir a unit vector, s in [0, len]) inside a convex polygon of either
 * winding, as [sFrom, sTo], or null. Points within `tol` of an edge count as inside.
 */
export const clipToConvex = (p0, dir, len, poly, tol = MERGE_M) => clipPrepared(p0, dir, len, prepareConvex(poly), tol);

/** clipToConvex against a polygon from prepareConvex. */
export function clipPrepared(p0, dir, len, { sign, edges }, tol = MERGE_M) {
  let lo = 0;
  let hi = len;
  for (const { p: v, d: e, len: el } of edges) {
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

/** Even-odd test of point (x, z) in a simple polygon. */
function insidePolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Do segments ab and cd cross at a point inside both (not at an end)? */
export function segmentsCross(a, b, c, d) {
  const o = (p, q, r) => Math.sign(cross(sub(q, p), sub(r, p)));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

const boxOf = (pts) => {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    if (p[0] < box[0]) box[0] = p[0];
    if (p[1] < box[1]) box[1] = p[1];
    if (p[0] > box[2]) box[2] = p[0];
    if (p[1] > box[3]) box[3] = p[1];
  }
  return box;
};

/**
 * Each polygon with its bounding box, its winding sign and its edges ({a, b, tag, box}); polygons with
 * no area are dropped (they add nothing to the union).
 */
function shapesOf(polys) {
  return polys.map((poly) => {
    const edges = [];
    poly.pts.forEach((a, k) => {
      const b = poly.pts[(k + 1) % poly.pts.length];
      if (near(a, b)) return;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      edges.push({ a, b, dx, dz, len: Math.sqrt(dx * dx + dz * dz), tag: poly.tags?.[k] ?? null, box: boxOf([a, b]) });
    });
    const area = signedArea(poly.pts);
    const sign = area > 0 ? 1 : -1;
    const convex = edges.every((e, k) => sign * (e.dx * edges[(k + 1) % edges.length].dz - e.dz * edges[(k + 1) % edges.length].dx) >= 0);
    return { pts: poly.pts, box: boxOf(poly.pts), sign, area, edges, convex };
  }).filter((shape) => Math.abs(shape.area) > MERGE_M * MERGE_M);
}

/** Is (x, z) inside a convex shape by more than MERGE_M from each edge? */
const deepInside = (x, z, shape) => shape.edges.every((e) => (shape.sign * (e.dx * (z - e.a[1]) - e.dz * (x - e.a[0]))) / e.len > MERGE_M);

const boxesMeet = (p, q) => p[0] <= q[2] + MERGE_M && q[0] <= p[2] + MERGE_M && p[1] <= q[3] + MERGE_M && q[1] <= p[3] + MERGE_M;
const inBox = (x, z, box) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3];

/** Does a convex shape other than the edge's own hold the whole edge well inside it? */
const buried = (e, others) => others.some((o) => o.convex && inBox(e.a[0], e.a[1], o.box) && inBox(e.b[0], e.b[1], o.box)
  && deepInside(e.a[0], e.a[1], o) && deepInside(e.b[0], e.b[1], o));

/**
 * Record on both edges (their `ts`, parameters along each) where they cross or touch, including the
 * ends of a collinear overlap.
 */
function cutBoth(e, f) {
  const den = e.dx * f.dz - e.dz * f.dx;
  const wx = f.a[0] - e.a[0];
  const wz = f.a[1] - e.a[1];
  if (Math.abs(den) > 1e-12 * e.len * f.len) {
    const t = (wx * f.dz - wz * f.dx) / den;
    const u = (wx * e.dz - wz * e.dx) / den;
    const eps = MERGE_M / e.len;
    const epsF = MERGE_M / f.len;
    if (t > -eps && t < 1 + eps && u > -epsF && u < 1 + epsF) {
      e.ts.push(t);
      f.ts.push(u);
    }
    return;
  }
  collinear(e, f);
  collinear(f, e);
}

/** Parameters along e of f's ends, when f lies on e's line. */
function collinear(e, f) {
  const wx = f.a[0] - e.a[0];
  const wz = f.a[1] - e.a[1];
  if (Math.abs(e.dx * wz - e.dz * wx) / e.len > MERGE_M) return; // parallel, apart
  const l2 = e.len * e.len;
  e.ts.push((wx * e.dx + wz * e.dz) / l2, ((f.b[0] - e.a[0]) * e.dx + (f.b[1] - e.a[1]) * e.dz) / l2);
}

/** Sort numbers ascending in place: insertion sort, faster than Array#sort for the few cuts an edge gets. */
function sortSmall(ts) {
  for (let i = 1; i < ts.length; i++) {
    const t = ts[i];
    let j = i - 1;
    while (j >= 0 && ts[j] > t) {
      ts[j + 1] = ts[j];
      j--;
    }
    ts[j + 1] = t;
  }
}

const lerp = (a, b, t) => (t <= 0 ? a : t >= 1 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);

/**
 * Pieces of every edge that lie on the union boundary, each turned so the union is on its left. An edge's
 * own polygon lies on its inner side, so a piece is on the boundary when no other polygon holds a probe
 * just past its outer side. An edge buried deep inside another convex polygon has no boundary piece,
 * and where it crosses other edges, they are inside that polygon too, so it cuts nothing.
 */
function boundaryPieces(shapes) {
  cutEdges(shapes);
  return dedupe(probedPieces(shapes));
}

/** Give every edge its `others` (shapes whose box meets it) and `ts` (cut parameters; null when buried). */
function cutEdges(shapes) {
  shapes.forEach((shape, i) => { shape.index = i; });
  const nearby = shapes.map((shape) => shapes.filter((o) => o !== shape && boxesMeet(shape.box, o.box)));
  for (const shape of shapes) {
    for (const e of shape.edges) {
      e.others = nearby[shape.index].filter((o) => boxesMeet(e.box, o.box));
      e.ts = buried(e, e.others) ? null : [0, 1];
    }
  }
  for (const shape of shapes) {
    for (const e of shape.edges) {
      if (!e.ts) continue;
      for (const o of e.others) {
        if (o.index < shape.index) continue;
        for (const f of o.edges) if (f.ts && boxesMeet(e.box, f.box)) cutBoth(e, f);
      }
    }
  }
}

/** The pieces between an edge's cuts whose outer-side probe no other shape holds, each turned union-left. */
function probedPieces(shapes) {
  const pieces = [];
  let last = null; // the shape that last held a probe: neighbouring pieces usually lie in it too
  const covered = (x, z, own, others) => {
    if (last && last !== own && inBox(x, z, last.box) && insidePolygon(x, z, last.pts)) return true;
    for (const o of others) {
      if (o !== last && inBox(x, z, o.box) && insidePolygon(x, z, o.pts)) {
        last = o;
        return true;
      }
    }
    return false;
  };
  for (const shape of shapes) {
    for (const e of shape.edges) {
      if (!e.ts) continue;
      sortSmall(e.ts);
      const out = (shape.sign * PROBE_M) / e.len; // the outer side is right of a → b for a positive polygon
      let t0 = 0;
      for (const t of e.ts) {
        if (t <= t0 + PARAM_EPS || t > 1 + PARAM_EPS || (t < 1 && t > 1 - PARAM_EPS)) continue;
        const t1 = Math.min(t, 1);
        const from = t0;
        t0 = t1;
        if ((t1 - from) * Math.max(Math.abs(e.dx), Math.abs(e.dz)) <= MERGE_M) continue;
        const tm = (from + t1) / 2;
        if (covered(e.a[0] + e.dx * tm + e.dz * out, e.a[1] + e.dz * tm - e.dx * out, shape, e.others)) continue;
        const p = lerp(e.a, e.b, from);
        const q = lerp(e.a, e.b, t1);
        if (near(p, q)) continue;
        pieces.push(shape.sign > 0 ? { a: p, b: q, tag: e.tag } : { a: q, b: p, tag: e.tag });
      }
    }
  }
  return pieces;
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
  const loops = loopsOf(boundaryPieces(shapesOf(polys.filter((p) => p.pts.length >= 3))));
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
