// salinan dari kemudipeta f5f37e9
// OpenStreetMap roads for the shared map core: read an Overpass answer into
// plain road records, then cut them to one tile in local metres.
// Pure: no DOM, no three.js, relative imports only.
import { MARGIN_M, ROAD_STEP_M, clipSegment } from './tiles.js';

/** Highway classes kept: the same list roadsInBox asks Overpass for (builder/services.js). */
export const ROAD_KINDS = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
  'living_street', 'service', 'track', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link',
]);

/** Road width in metres per class, copied from builder/track/ac-track.js. */
export const ROAD_WIDTH = {
  motorway: 12, trunk: 11, primary: 9, secondary: 8, tertiary: 7.5, unclassified: 6.5, residential: 6.5,
  living_street: 5, service: 4.5, track: 3.5, motorway_link: 7, trunk_link: 7, primary_link: 6.5, secondary_link: 6.5, tertiary_link: 6,
};
const FALLBACK_WIDTH_M = 5; // same fallback ac-track uses for a class missing from the table

const LANES_RANGE = [1, 8];
const WIDTH_RANGE_M = [2, 30];
const LANES_TAG = /^\s*\d+\s*$/;                 // "3"; "2;3" and "1.5" fall back
const WIDTH_TAG = /^\s*\d+(\.\d+)?\s*m?\s*$/;    // "7.5", "6 m"; feet, "6,5" and lists fall back
const LAYER_RANGE = [-5, 5];
const LAYER_TAG = /^\s*-?\d+\s*$/;               // "1", "-2"; "1.5" and lists fall back to 0
const ONEWAY_FORWARD = new Set(['yes', '1', 'true']);
const ONEWAY_BACKWARD = '-1';                    // one-way against the order of the way's points

// Rounding both ends of a gap to 0.1 m can stretch it by up to 0.1·√2 m,
// so roads are cut a little finer than ROAD_STEP_M to stay within it after rounding.
const ROUNDING_SLACK_M = 0.15;
const CUT_STEP_M = ROAD_STEP_M - ROUNDING_SLACK_M;

export function defaultLanes(kind) {
  if (kind === 'motorway' || kind === 'trunk') return 4;
  if (kind === 'track') return 1;
  return 2;
}

/** A number from a tag when the whole value matches `pattern` and falls in [lo, hi], else null. */
function tagNumber(value, pattern, [lo, hi]) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value);
  if (!pattern.test(text)) return null;
  const n = parseFloat(text);
  return n >= lo && n <= hi ? n : null;
}

const isTunnel = (tags) => tags.tunnel != null && tags.tunnel !== 'no';
const isBridge = (tags) => tags.bridge != null && tags.bridge !== 'no';
const isLonLat = (p) => p != null && Number.isFinite(p.lon) && Number.isFinite(p.lat);

function toRoad(el) {
  if (el?.type !== 'way' || !Array.isArray(el.geometry)) return null;
  const tags = el.tags ?? {};
  const kind = tags.highway;
  if (!ROAD_KINDS.has(kind) || isTunnel(tags)) return null;
  const pts = el.geometry.filter(isLonLat).map((p) => [p.lon, p.lat]);
  if (pts.length < 2) return null;
  const backward = tags.oneway === ONEWAY_BACKWARD;
  return {
    id: el.id,
    kind,
    name: tags.name ?? null,
    lanes: tagNumber(tags.lanes, LANES_TAG, LANES_RANGE) ?? defaultLanes(kind),
    width: tagNumber(tags.width, WIDTH_TAG, WIDTH_RANGE_M) ?? ROAD_WIDTH[kind] ?? FALLBACK_WIDTH_M,
    oneway: backward || ONEWAY_FORWARD.has(tags.oneway),
    bridge: isBridge(tags),
    layer: tagNumber(tags.layer, LAYER_TAG, LAYER_RANGE) ?? 0,
    pts: backward ? pts.toReversed() : pts,
  };
}

/**
 * Roads from an Overpass `out geom tags` answer. Tunnels are skipped (sprint 1);
 * oneway=-1 roads come back one-way with their points reversed. `bridge` is any bridge
 * tag but "no"; `layer` is a whole number -5..5 from the tag, else 0.
 * @returns {Array<{id, kind, name, lanes, width, oneway: boolean, bridge: boolean, layer: number, pts: number[][]}>}
 */
export function parseOverpass(json) {
  const elements = Array.isArray(json?.elements) ? json.elements : [];
  return elements.map(toRoad).filter(Boolean);
}

const round1 = (v) => Math.round(v * 10) / 10;
const floor1 = (v) => Math.floor(v * 10) / 10;
const roundPoint = ([x, z]) => [round1(x), round1(z)];

/** The margin box, with its far edges on the 0.1 m grid so rounded points never land outside it. */
function marginBox(frame) {
  return { minX: -MARGIN_M, minZ: -MARGIN_M, maxX: floor1(frame.w + MARGIN_M), maxZ: floor1(frame.h + MARGIN_M) };
}

/** Append points from a (already in piece) to b, no gap wider than ROAD_STEP_M after rounding. */
function cutInto(piece, a, b) {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CUT_STEP_M);
  for (let k = 1; k <= steps; k++) {
    const p = roundPoint([a[0] + ((b[0] - a[0]) * k) / steps, a[1] + ((b[1] - a[1]) * k) / steps]);
    const last = piece.at(-1);
    if (p[0] !== last[0] || p[1] !== last[1]) piece.push(p);
  }
}

/** Runs of a road's points inside the box; a road that leaves and comes back gives several runs. */
function piecesInBox(xz, box) {
  const pieces = [];
  let piece = null;
  for (let i = 1; i < xz.length; i++) {
    const cut = clipSegment(xz[i - 1], xz[i], box);
    if (!cut) {
      piece = null;
      continue;
    }
    if (!piece || cut.t0 > 0) {
      piece = [roundPoint(cut.a)];
      pieces.push(piece);
    }
    cutInto(piece, cut.a, cut.b);
    if (cut.t1 < 1) piece = null;
  }
  return pieces.filter((p) => p.length >= 2);
}

/**
 * Roads cut to one tile plus MARGIN_M, in the tile's local metres, as flat
 * [x0, z0, x1, z1, ...] lists rounded to 0.1 m. Roads wholly outside are dropped.
 * @returns {Array<{id, kind, name, lanes, width, oneway: boolean, bridge: boolean, layer: number, pts: number[]}>}
 */
export function clipToTile(roads, frame) {
  const box = marginBox(frame);
  return roads.flatMap((road) => {
    const { pts, ...fields } = road;
    return piecesInBox(pts.map(frame.toXZ), box).map((piece) => ({ ...fields, pts: piece.flat() }));
  });
}
