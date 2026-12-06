// salinan dari kemudipeta 62157c5
// Map packs: an index.json plus one JSON file per tile, as a flat
// { path: bytes } record (the shape fflate's zipSync takes and unzipSync gives).
// Pure: no DOM, no three.js, relative imports only.
import { makeProjection, parseKey } from './tiles.js';
import { FORMAT_VERSION } from './tile.js';

const PACK_KIND = 'peta-pack';
const INDEX_PATH = 'index.json';

/** Shown in the simulator menu; the road data licence (ODbL) asks for this credit. */
export const ATTRIBUTION = [
  'Road data © OpenStreetMap contributors (ODbL)',
  'Terrain: Terrarium tiles from the AWS Terrain Tiles open dataset (Mapzen, SRTM)',
];

const isLonLat = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** The point halfway along the route, measured in metres. */
function routeMidpoint(route) {
  const proj = makeProjection(route[0][0], route[0][1]);
  const xz = route.map(proj.toXZ);
  const legs = xz.slice(1).map((b, i) => Math.hypot(b[0] - xz[i][0], b[1] - xz[i][1]));
  let left = legs.reduce((sum, d) => sum + d, 0) / 2;
  for (let i = 0; i < legs.length; i++) {
    if (legs[i] > 0 && left <= legs[i]) {
      const t = left / legs[i];
      return proj.toLonLat([xz[i][0] + (xz[i + 1][0] - xz[i][0]) * t, xz[i][1] + (xz[i + 1][1] - xz[i][1]) * t]);
    }
    left -= legs[i];
  }
  return [...route[0]];
}

function checkIndexArgs({ name, route, a, b, lengthM, tiles, baseHeight }) {
  if (typeof name !== 'string' || name.trim() === '') throw new Error('makeIndex needs a name');
  if (!Array.isArray(route) || route.length === 0 || !route.every(isLonLat)) throw new Error('makeIndex needs a route of [lon, lat] points');
  if (!isLonLat(a) || !isLonLat(b)) throw new Error('makeIndex needs points a and b as [lon, lat]');
  if (!Number.isFinite(lengthM) || lengthM < 0) throw new Error(`Bad route lengthM: ${lengthM}`);
  if (!Array.isArray(tiles)) throw new Error('makeIndex needs a list of tile keys');
  tiles.forEach(parseKey);
  if (!Number.isFinite(baseHeight)) throw new Error(`Bad baseHeight: ${baseHeight}`);
}

/**
 * The pack's index.json. origin is the point halfway along the route; the
 * simulator uses it as the session frame.
 */
export function makeIndex(args) {
  checkIndexArgs(args);
  const { name, route, a, b, lengthM, tiles, baseHeight } = args;
  return {
    v: FORMAT_VERSION,
    kind: PACK_KIND,
    name,
    created: new Date().toISOString(),
    origin: routeMidpoint(route),
    tiles: [...tiles],
    route: { lonlat: route.map((p) => [p[0], p[1]]), a: [a[0], a[1]], b: [b[0], b[1]], lengthM },
    baseHeight,
    attribution: [...ATTRIBUTION],
  };
}

export function tilePath(key) {
  const { z, x, y } = parseKey(key);
  return `tiles/${z}/${x}/${y}.json`;
}

const toBytes = (value) => new TextEncoder().encode(JSON.stringify(value));

/** Files of a pack. Tiles must be listed in the index; a listed tile may be left out (readPack then refuses the pack). */
export function packFiles(index, tiles) {
  const listed = new Set(index.tiles);
  const files = { [INDEX_PATH]: toBytes(index) };
  for (const tile of tiles) {
    if (!listed.has(tile.key)) throw new Error(`Tile ${tile.key} is not listed in the pack index`);
    const path = tilePath(tile.key);
    if (files[path]) throw new Error(`Tile ${tile.key} is in the pack twice`);
    files[path] = toBytes(tile);
  }
  return files;
}

function readJson(bytes, brokenMessage) {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    throw new Error(`${brokenMessage} (${err.message})`);
  }
}

function readIndex(files) {
  if (!files?.[INDEX_PATH]) throw new Error('Paket peta ini tidak punya index.json.');
  const index = readJson(files[INDEX_PATH], 'index.json di paket peta rusak');
  if (index?.kind !== PACK_KIND) throw new Error('Berkas ini bukan paket peta.');
  if (index.v !== FORMAT_VERSION) throw new Error(`Maaf, versi paket ${index.v} belum didukung. Yang didukung versi ${FORMAT_VERSION}.`);
  if (!Array.isArray(index.tiles)) throw new Error('index.json tidak memuat daftar petak.');
  return index;
}

function readTile(files, key) {
  let path;
  try {
    path = tilePath(key);
  } catch {
    throw new Error(`Petak "${key}" di index.json bukan kunci petak yang sah.`);
  }
  if (!files[path]) throw new Error(`Petak ${key} tidak ada di paket.`);
  const tile = readJson(files[path], `Petak ${key} rusak`);
  if (tile?.key !== key) throw new Error(`Petak ${key} memuat kunci lain (${tile?.key}).`);
  if (tile.v !== FORMAT_VERSION) throw new Error(`Petak ${key} memakai versi ${tile.v} yang belum didukung.`);
  return tile;
}

/**
 * Read a pack back. Throws an Error with a message for the player (Indonesian)
 * when index.json is missing or broken, the version is not 1, or a listed tile is missing or broken.
 * @returns {{index: object, tiles: Map<string, object>}} tiles in index order
 */
export function readPack(files) {
  const index = readIndex(files);
  const tiles = new Map(index.tiles.map((key) => [key, readTile(files, key)]));
  return { index, tiles };
}
