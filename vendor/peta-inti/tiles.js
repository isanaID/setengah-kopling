// salinan dari kemudipeta 98f9aba
// Map tiles for the shared map core: z/x/y keys (XYZ scheme, y counted from
// the north, the same scheme as the Terrarium terrain URLs), the local metre
// frame of one tile, and which tiles a route needs.
// Pure: no DOM, no three.js, relative imports only.

export const TILE_Z = 16;        // zoom of the driving tiles (~607 m wide at Bandung)
export const HEIGHT_CELLS = 32;  // height grid cells per tile side (33×33 samples)
export const MARGIN_M = 20;      // road geometry kept this far past each tile edge
export const ROAD_STEP_M = 4;    // largest gap between consecutive road points

const MAX_Z = 30;

/** Flat-earth projection around a centre point: good to a few cm over 20 km.
 *  Copied from builder/track/mesh.js (x = east, z = south, metres). */
export function makeProjection(lon0, lat0) {
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const kz = 110574;
  return {
    toXZ: ([lon, lat]) => [(lon - lon0) * kx, -(lat - lat0) * kz],
    toLonLat: ([x, z]) => [lon0 + x / kx, lat0 - z / kz],
  };
}

function checkTile(z, x, y) {
  const ok = Number.isInteger(z) && z >= 0 && z <= MAX_Z
    && Number.isInteger(x) && Number.isInteger(y)
    && x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z;
  if (!ok) throw new Error(`Not a map tile: ${z}/${x}/${y}`);
}

export function tileKey(z, x, y) {
  checkTile(z, x, y);
  return `${z}/${x}/${y}`;
}

export function parseKey(key) {
  const m = /^(\d+)\/(\d+)\/(\d+)$/.exec(String(key));
  if (!m) throw new Error(`Not a tile key: "${key}"`);
  const [z, x, y] = m.slice(1).map(Number);
  checkTile(z, x, y);
  return { z, x, y };
}

/** Fractional tile coordinates of a point. */
export function lonLatToTile(lon, lat, z) {
  const n = 2 ** z;
  const latRad = (lat * Math.PI) / 180;
  return {
    x: ((lon + 180) / 360) * n,
    y: ((1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2) * n,
  };
}

/** [lon, lat] of a (possibly fractional) tile coordinate; whole numbers give the north-west corner. */
export function tileToLonLat(x, y, z) {
  const n = 2 ** z;
  const lon = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lon, lat];
}

/** Local metres of one tile: origin at its north-west corner, x east, z south. */
export function tileFrame(key) {
  const { z, x, y } = parseKey(key);
  const origin = tileToLonLat(x, y, z);
  const proj = makeProjection(origin[0], origin[1]);
  const [w, h] = proj.toXZ(tileToLonLat(x + 1, y + 1, z));
  return { origin, w, h, toXZ: proj.toXZ, toLonLat: proj.toLonLat };
}

/**
 * Liang–Barsky: the part of segment a→b inside an axis-aligned box.
 * @returns {{a: number[], b: number[], t0: number, t1: number} | null}
 */
export function clipSegment(a, b, box) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const edges = [[-dx, a[0] - box.minX], [dx, box.maxX - a[0]], [-dz, a[1] - box.minZ], [dz, box.maxZ - a[1]]];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return null;
  }
  const at = (t) => [a[0] + dx * t, a[1] + dz * t];
  return { a: at(t0), b: at(t1), t0, t1 };
}

function pointToSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t));
}

function pointToBox(p, box) {
  const dx = Math.max(box.minX - p[0], 0, p[0] - box.maxX);
  const dz = Math.max(box.minZ - p[1], 0, p[1] - box.maxZ);
  return Math.hypot(dx, dz);
}

function segmentToBox(a, b, box) {
  if (clipSegment(a, b, box)) return 0;
  const corners = [[box.minX, box.minZ], [box.maxX, box.minZ], [box.minX, box.maxZ], [box.maxX, box.maxZ]];
  return Math.min(pointToBox(a, box), pointToBox(b, box), ...corners.map((c) => pointToSegment(c, a, b)));
}

/** Position (0..1) of a point projected onto segment a→b. */
function along(p, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  return len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2));
}

function checkLine(lonLatLine, corridorM) {
  if (!Array.isArray(lonLatLine)) throw new Error('tilesAlong needs an array of [lon, lat] points');
  if (!Number.isFinite(corridorM) || corridorM < 0) throw new Error(`Bad corridor width: ${corridorM}`);
  for (const p of lonLatLine) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error(`Bad route point: ${p}`);
  }
}

/** Tiles of zoom z whose rectangle comes within corridorM of segment a→b, in the order the segment meets them. */
function tilesNearSegment(a, b, corridorM, proj, z) {
  const nw = lonLatToTile(...proj.toLonLat([Math.min(a[0], b[0]) - corridorM, Math.min(a[1], b[1]) - corridorM]), z);
  const se = lonLatToTile(...proj.toLonLat([Math.max(a[0], b[0]) + corridorM, Math.max(a[1], b[1]) + corridorM]), z);
  const last = 2 ** z - 1;
  const clampT = (v) => Math.min(last, Math.max(0, Math.floor(v)));
  const found = [];
  for (let ty = clampT(nw.y); ty <= clampT(se.y); ty++) {
    for (let tx = clampT(nw.x); tx <= clampT(se.x); tx++) {
      const [minX, minZ] = proj.toXZ(tileToLonLat(tx, ty, z));
      const [maxX, maxZ] = proj.toXZ(tileToLonLat(tx + 1, ty + 1, z));
      const box = { minX, minZ, maxX, maxZ };
      if (segmentToBox(a, b, box) > corridorM) continue;
      const centre = [(minX + maxX) / 2, (minZ + maxZ) / 2];
      found.push({ key: tileKey(z, tx, ty), t: along(centre, a, b), d: pointToBox(a, box) });
    }
  }
  return found.sort((p, q) => p.t - q.t || p.d - q.d).map((f) => f.key);
}

/**
 * z16 tile keys touching the route widened by corridorM metres on each side,
 * in the order the route reaches them, without duplicates.
 */
export function tilesAlong(lonLatLine, corridorM) {
  checkLine(lonLatLine, corridorM);
  if (lonLatLine.length === 0) return [];
  const proj = makeProjection(lonLatLine[0][0], lonLatLine[0][1]);
  const xz = lonLatLine.map(proj.toXZ);
  const segments = xz.length === 1 ? [[xz[0], xz[0]]] : xz.slice(1).map((b, i) => [xz[i], b]);
  const seen = new Set();
  for (const [a, b] of segments) {
    for (const key of tilesNearSegment(a, b, corridorM, proj, TILE_Z)) seen.add(key);
  }
  return [...seen];
}
