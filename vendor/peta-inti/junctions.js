// salinan dari kemudipeta e3b0e55
// Junction graph for one tile: where roads meet, which way each arm leaves the
// meeting point, and which nearby junctions merge into one cluster.
// Pure: tile.roads (flat local metres, already on the 0.1 m grid) in, plain data out.
// Relative imports only.
// Rule (R20): do not edit a roads array in place after the first call with it (no pushed, removed or
// moved points): the touch index is kept per array (WeakMap) and would go stale without notice. Build
// a new array for changed roads instead.

/** Largest cluster diameter (m): member points never sit farther apart than this. */
export const CLUSTER_MAX_M = 10;
/** A stretch merges its two junctions when shorter than the widest arm there plus this (m). */
export const CLUSTER_GAP_PAD_M = 2;

const GRID = 10; // clipToTile rounds to 0.1 m, so equal points have equal keys
const nodeId = (x, z) => `${Math.round(x * GRID)}:${Math.round(z * GRID)}`;
const pointCount = (road) => road.pts.length / 2;
const pointOf = (road, k) => [road.pts[2 * k], road.pts[2 * k + 1]];
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byArm = (a, b) => a.road - b.road || a.at - b.at || a.dir - b.dir;
const armKey = (road, at, dir) => `${road}:${at}:${dir}`;

const touchIndex = new WeakMap(); // roads array → {byId, road, at}: its touch index as far as built

function touchState(roads) {
  let state = touchIndex.get(roads);
  if (!state) {
    state = { byId: new Map(), road: 0, at: 0 };
    touchIndex.set(roads, state);
  }
  return state;
}

/**
 * Adds up to `budget` road points to the tile's touch index: grid key → every place a road touches
 * that point, as {road, at}, in road then point order. The index is kept per roads array, so a
 * time-boxed queue can build it over several steps (junction-shape.js, prepareJunctionShapes).
 * Returns the budget left unused.
 */
export function growRoadTouches(roads, budget = Infinity) {
  const state = touchState(roads);
  while (state.road < roads.length) {
    const road = roads[state.road];
    if (state.at >= pointCount(road)) {
      state.road += 1;
      state.at = 0;
      continue;
    }
    if (budget <= 0) break;
    const id = nodeId(...pointOf(road, state.at));
    const touch = { road: state.road, at: state.at };
    const list = state.byId.get(id);
    if (list) list.push(touch);
    else state.byId.set(id, [touch]);
    state.at += 1;
    budget -= 1;
  }
  return budget;
}

/** Is the tile's touch index complete? */
export const roadTouchesDone = (roads) => touchState(roads).road >= roads.length;

/** The tile's touch index (see growRoadTouches), completed first where a queue left it part built. Do not change it. */
export function roadTouches(roads) {
  growRoadTouches(roads);
  return touchState(roads).byId;
}

/** The arm leaving point `at` of road `r` toward point `at + dir`, seen from the node. */
function makeArm(roads, r, at, dir, node) {
  const road = roads[r];
  const [x0, z0] = pointOf(road, at);
  const [x1, z1] = pointOf(road, at + dir);
  const oneway = road.oneway === true;
  return {
    node, road: r, at, dir,
    heading: Math.atan2(x1 - x0, z1 - z0),
    width: road.width, lanes: road.lanes, oneway,
    canEnter: !oneway || dir === -1, // one-way points running into the node: traffic arrives
    canExit: !oneway || dir === 1,
    layer: road.layer ?? 0,          // tiles packed before sprint 2 carry neither field
    bridge: road.bridge ?? false,
  };
}

/** An end point gives one arm, a point the road passes through gives two. */
function armsAt(roads, { road, at }, node) {
  const arms = [];
  if (at > 0) arms.push(makeArm(roads, road, at, -1, node));
  if (at < pointCount(roads[road]) - 1) arms.push(makeArm(roads, road, at, 1, node));
  return arms;
}

/** Points touched twice or more (by two roads, or one road meeting itself), before clustering. */
function pointNodes(roads) {
  const nodes = [];
  for (const [id, touches] of roadTouches(roads)) {
    if (touches.length < 2) continue;
    const arms = touches.flatMap((t) => armsAt(roads, t, id));
    const [x, z] = pointOf(roads[touches[0].road], touches[0].at);
    nodes.push({ id, x, z, kind: arms.length >= 3 ? 'junction' : 'join', touches, arms });
  }
  return nodes;
}

function arcLength(road, from, to) {
  let sum = 0;
  for (let k = from; k < to; k++) {
    const [ax, az] = pointOf(road, k);
    const [bx, bz] = pointOf(road, k + 1);
    sum += Math.hypot(bx - ax, bz - az);
  }
  return sum;
}

/**
 * Stretches of one road between two neighbouring junctions short enough to merge them:
 * length < widest arm at either end (the stretch itself included) + CLUSTER_GAP_PAD_M.
 * Shortest first, ties broken by ids, so the merge order is fixed.
 */
function mergeCandidates(roads, nodes) {
  const stops = roads.map(() => []);
  for (const n of nodes) for (const t of n.touches) stops[t.road].push({ at: t.at, node: n });
  const found = [];
  stops.forEach((list, r) => {
    list.sort((a, b) => a.at - b.at);
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [list[i - 1], list[i]];
      if (a.node === b.node || a.node.kind !== 'junction' || b.node.kind !== 'junction') continue;
      const length = arcLength(roads[r], a.at, b.at);
      const widest = Math.max(...a.node.arms.map((m) => m.width), ...b.node.arms.map((m) => m.width));
      if (length < widest + CLUSTER_GAP_PAD_M) found.push({ road: r, from: a.at, to: b.at, a: a.node.id, b: b.node.id, length });
    }
  });
  return found.sort((p, q) => p.length - q.length || byText(p.a, q.a) || byText(p.b, q.b) || p.road - q.road);
}

/** Union-find over node ids that refuses any merge wider than CLUSTER_MAX_M. */
function clusterIds(nodes, candidates) {
  const at = new Map(nodes.map((n) => [n.id, n]));
  const group = new Map(nodes.map((n) => [n.id, [n.id]])); // root id → member ids
  const root = new Map(nodes.map((n) => [n.id, n.id]));
  const fits = (g, h) => g.every((p) => h.every((q) => Math.hypot(at.get(p).x - at.get(q).x, at.get(p).z - at.get(q).z) <= CLUSTER_MAX_M));
  for (const c of candidates) {
    const [ra, rb] = [root.get(c.a), root.get(c.b)];
    if (ra === rb || !fits(group.get(ra), group.get(rb))) continue;
    const merged = [...group.get(ra), ...group.get(rb)];
    group.delete(rb);
    group.set(ra, merged);
    for (const id of merged) root.set(id, ra);
  }
  return { groups: [...group.values()], root };
}

/** One output node from its members: arms that leave the cluster, stretches inside it. */
function clusterNode(members, internal) {
  const inside = new Set(internal.flatMap((s) => [armKey(s.road, s.from, 1), armKey(s.road, s.to, -1)]));
  const ids = members.map((m) => m.id).sort(byText);
  return {
    id: ids[0],
    x: members.reduce((s, m) => s + m.x, 0) / members.length,
    z: members.reduce((s, m) => s + m.z, 0) / members.length,
    kind: members[0].kind, // a cluster of two or more is always made of junctions
    members: ids,
    arms: members.flatMap((m) => m.arms).filter((a) => !inside.has(armKey(a.road, a.at, a.dir))).sort(byArm),
    internal: internal.map(({ road, from, to }) => ({ road, from, to })).sort((p, q) => p.road - q.road || p.from - q.from),
  };
}

/**
 * The junction graph of one tile's roads.
 * Node id = `${round(x·10)}:${round(z·10)}`; a cluster takes its smallest member id (string
 * order) and the mean of its members' points. A node with two arms is a 'join' (two ways
 * end to end, or a closed loop's ends); three or more make a 'junction'. Junctions linked by
 * a short stretch merge into one cluster no wider than CLUSTER_MAX_M; its arms are only the
 * ones leaving the cluster, and the stretches inside are listed in `internal`.
 * The touch index it reads is kept per roads array and shared with junctionShape (roadTouches).
 * @param {Array<{width: number, lanes: number, oneway: boolean, bridge?: boolean, layer?: number, pts: number[]}>} roads
 * @returns {{nodes: Array<{id: string, x: number, z: number, kind: 'join'|'junction', members: string[], arms: object[], internal: Array<{road: number, from: number, to: number}>}>}}
 */
export function junctionGraph(roads) {
  const points = pointNodes(roads);
  const candidates = mergeCandidates(roads, points);
  const { groups, root } = clusterIds(points, candidates);
  const byId = new Map(points.map((n) => [n.id, n]));
  const inside = candidates.filter((c) => root.get(c.a) === root.get(c.b));
  const nodes = groups.map((ids) => {
    const r = root.get(ids[0]);
    return clusterNode(ids.map((id) => byId.get(id)), inside.filter((c) => root.get(c.a) === r));
  });
  return { nodes: nodes.sort((p, q) => byText(p.id, q.id)) };
}
