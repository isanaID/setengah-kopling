// salinan dari kemudipeta 2f41418
// Polite map sources for building tiles: OSM roads (Overpass), terrain
// heights (Terrarium PNG tiles) and a driving route (OSRM).
// fetch, decodeImage and sleep are injected so the core stays testable;
// browserDecodeImage is the browser decoder. Relative imports only.
import { ROAD_KINDS } from './roads.js';
import { parseKey, lonLatToTile } from './tiles.js';
import { TERRAIN_Z, decodeTerrarium } from './terrain.js';

/** Tried in order; the first answered 502 when measured on 2026-12-05, the other two answered 200. */
export const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving/';

const OVERPASS_GAP_MS = 1000;               // least wait between two Overpass requests
const RETRY_DELAYS_MS = [2000, 4000, 8000]; // back-off on 429/5xx before moving to the next server
const OVERPASS_TIMEOUT_MS = 90000;          // same as roadsInBox
const OSRM_TIMEOUT_MS = 12000;              // same as builder/services.js getJson
const TERRARIUM_TIMEOUT_MS = 30000;
const TERRARIUM_SIZE = 256;                 // pixels per Terrarium tile side (measured)

const isLonLat = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);

function checkBbox(bbox) {
  const ok = Array.isArray(bbox) && bbox.length === 4 && bbox.every(Number.isFinite)
    && bbox[0] < bbox[2] && bbox[1] < bbox[3];
  if (!ok) throw new Error(`Bad bbox ${JSON.stringify(bbox)}: expected [west, south, east, north]`);
}

/**
 * Overpass QL for the roads in a box: the highway classes of roadsInBox.
 * `out geom tags` returns every tag, lanes/width/name/oneway/tunnel included.
 * @param {number[]} bbox [west, south, east, north]
 */
export function overpassQuery(bbox) {
  checkBbox(bbox);
  const [w, s, e, n] = bbox;
  return `[out:json][timeout:60];way["highway"~"^(${[...ROAD_KINDS].join('|')})$"](${s},${w},${n},${e});out geom tags;`;
}

/**
 * fetch, then read(res), with one deadline over both: a body that stalls
 * rejects at `ms` too. The abort frees the connection; the race settles even
 * when a body ignores the abort.
 */
async function timedFetch(fetchFn, url, init, ms, read) {
  const ctrl = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error(`${url} timed out after ${ms} ms`));
    }, ms);
  });
  try {
    return await Promise.race([fetchFn(url, { ...init, signal: ctrl.signal }).then(read), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

const isRetryable = (status) => status === 429 || status >= 500;
const RUNTIME_ERROR = 'runtime error'; // Overpass sends query timeouts and out-of-memory as status 200 plus this remark

/** What a 200 Overpass body means: {json}, or {retry, reason} when it is not a full answer. */
function judgeOverpassBody(url, text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return { retry: false, reason: `${url} answered 200 with a body that is not JSON` };
  }
  if (typeof json?.remark === 'string' && json.remark.includes(RUNTIME_ERROR)) return { retry: true, reason: `${url} reported "${json.remark}"` };
  if (!Array.isArray(json?.elements)) return { retry: false, reason: `${url} answered without an elements list` };
  return { json };
}

/** One Overpass request: {json} on success, else {retry, reason}. Never throws. */
async function askOverpass(fetchFn, url, query) {
  try {
    const init = { method: 'POST', body: new URLSearchParams({ data: query }) }; // a simple request: no CORS preflight
    const readBody = async (res) => ({ status: res.status, ok: res.ok, text: res.ok ? await res.text() : '' });
    const { status, ok, text } = await timedFetch(fetchFn, url, init, OVERPASS_TIMEOUT_MS, readBody);
    if (!ok) return { retry: isRetryable(status), reason: `${url} answered ${status}` };
    return judgeOverpassBody(url, text);
  } catch (err) {
    return { retry: false, reason: `${url} failed: ${err.message}` };
  }
}

/** Global z13 Terrarium pixel coordinate of a point; pixel centres sit on whole numbers. */
function pixelAt(lon, lat) {
  const t = lonLatToTile(lon, lat, TERRAIN_Z);
  return [t.x * TERRARIUM_SIZE - 0.5, t.y * TERRARIUM_SIZE - 0.5];
}

const LAST_PIXEL = 2 ** TERRAIN_Z * TERRARIUM_SIZE - 1;
const clampPixel = (i) => Math.min(LAST_PIXEL, Math.max(0, i));

/** Terrarium tiles holding every pixel a bilinear sample inside this map tile can touch (one pixel spare). */
function terrariumTilesFor(key) {
  const { z, x, y } = parseKey(key);
  if (z < TERRAIN_Z) throw new Error(`Tile ${key} is coarser than the terrain zoom ${TERRAIN_Z}`);
  const scale = TERRARIUM_SIZE / 2 ** (z - TERRAIN_Z);
  const range = (v) => [clampPixel(Math.floor(v * scale - 0.5) - 1), clampPixel(Math.floor((v + 1) * scale - 0.5) + 2)];
  const [x0, x1] = range(x).map((p) => Math.floor(p / TERRARIUM_SIZE));
  const [y0, y1] = range(y).map((p) => Math.floor(p / TERRARIUM_SIZE));
  const out = [];
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) out.push([tx, ty]);
  return out;
}

/** (lon, lat) → metres, bilinear between Terrarium pixel centres; the same point gives the same height whatever tiles asked. */
function makeSampleAt(loaded) {
  const pixel = (i, j, lon, lat) => {
    const ci = clampPixel(i);
    const cj = clampPixel(j);
    const tileName = `${TERRAIN_Z}/${Math.floor(ci / TERRARIUM_SIZE)}/${Math.floor(cj / TERRARIUM_SIZE)}`;
    const heights = loaded.get(tileName);
    if (!heights) throw new Error(`Terrarium tile ${tileName} is not loaded for ${lon}, ${lat}`);
    return heights[(cj % TERRARIUM_SIZE) * TERRARIUM_SIZE + (ci % TERRARIUM_SIZE)];
  };
  return (lon, lat) => {
    const [gx, gy] = pixelAt(lon, lat);
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const fx = gx - i;
    const fy = gy - j;
    const top = pixel(i, j, lon, lat) * (1 - fx) + pixel(i + 1, j, lon, lat) * fx;
    const bottom = pixel(i, j + 1, lon, lat) * (1 - fx) + pixel(i + 1, j + 1, lon, lat) * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

/**
 * Overpass roads for a box, politely: one request in flight, in call order,
 * OVERPASS_GAP_MS between requests (ruling R7). A request asks the endpoints
 * in cycles, starting at the one that last gave roads and wrapping around.
 * Any failure moves on to the next endpoint at once; RETRY_DELAYS_MS is the
 * back-off between whole cycles. An endpoint that failed for good (not 429,
 * 5xx or a runtime-error remark) is not asked again in this request.
 * @returns {(bbox: number[]) => Promise<object>}
 */
function createOverpassQueue({ fetchFn, sleep, endpoints }) {
  let queue = Promise.resolve();
  let askedBefore = false;
  let start = 0; // index of the endpoint that last answered with usable JSON

  async function politeAsk(url, query, waitMs) {
    if (askedBefore) await sleep(waitMs);
    askedBefore = true;
    return askOverpass(fetchFn, url, query);
  }

  /** One cycle: each endpoint still worth asking, once, from `start`. Roads JSON, or undefined. */
  async function askCycle(query, cycle, failed) {
    let waitMs = cycle === 0 ? OVERPASS_GAP_MS : RETRY_DELAYS_MS[cycle - 1];
    for (let k = 0; k < endpoints.length; k++) {
      const i = (start + k) % endpoints.length;
      if (failed.get(endpoints[i])?.retry === false) continue;
      const answer = await politeAsk(endpoints[i], query, waitMs);
      waitMs = OVERPASS_GAP_MS;
      if (answer.json !== undefined) {
        start = i;
        return answer.json;
      }
      failed.set(endpoints[i], answer);
    }
    return undefined;
  }

  async function fetchRoads(query) {
    const failed = new Map(); // endpoint → its latest failed answer, in the order first asked
    for (let cycle = 0; cycle <= RETRY_DELAYS_MS.length; cycle++) {
      const json = await askCycle(query, cycle, failed);
      if (json !== undefined) return json; // a cycle with nothing left to ask makes no request and no sleep
    }
    const reasons = [...failed.values()].map((answer) => answer.reason);
    throw new Error(`No Overpass server gave the roads: ${reasons.join('; ')}`);
  }

  return async function roadsJson(bbox) {
    const query = overpassQuery(bbox);
    const run = queue.then(() => fetchRoads(query));
    queue = run.catch(() => {});
    return run;
  };
}

/**
 * Terrarium tiles by 'z/x/y' name, each fetched once; a failed tile is fetched again next time.
 * @returns {(name: string) => Promise<Float32Array>}
 */
function createTerrariumCache({ fetchFn, decodeImage }) {
  const tiles = new Map(); // name → Promise<Float32Array>

  async function load(name) {
    const [z, x, y] = name.split('/');
    const url = TERRARIUM_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    const readBlob = async (res) => {
      if (!res.ok) throw new Error(`Terrarium tile ${name} answered ${res.status}`);
      return res.blob();
    };
    const { rgba, w, h } = await decodeImage(await timedFetch(fetchFn, url, {}, TERRARIUM_TIMEOUT_MS, readBlob));
    if (w !== TERRARIUM_SIZE || h !== TERRARIUM_SIZE) throw new Error(`Terrarium tile ${name} is ${w}×${h}, expected 256×256`);
    return decodeTerrarium(rgba, w, h);
  }

  return function terrariumTile(name) {
    if (!tiles.has(name)) {
      const loading = load(name);
      tiles.set(name, loading);
      loading.catch(() => tiles.delete(name));
    }
    return tiles.get(name);
  };
}

/** Road geometry between the points, read like routeAlongRoads (builder/services.js). */
async function osrmRoute(fetchFn, points) {
  if (!Array.isArray(points) || points.length < 2 || !points.every(isLonLat)) throw new Error('route needs two points or more, each [lon, lat]');
  const path = points.map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)}`).join(';');
  const readJson = async (res) => {
    if (!res.ok) throw new Error(`The routing service answered ${res.status}`);
    return res.json();
  };
  const data = await timedFetch(fetchFn, `${OSRM_URL}${path}?overview=full&geometries=geojson`, {}, OSRM_TIMEOUT_MS, readJson);
  const coords = data?.routes?.[0]?.geometry?.coordinates;
  if (data?.code !== 'Ok' || !Array.isArray(coords) || coords.length < 2) throw new Error('No road found between these points');
  return coords;
}

/**
 * @param {{fetch: Function, decodeImage: (blob: Blob) => Promise<{rgba, w, h}>,
 *   sleep?: (ms: number) => Promise<void>, overpassEndpoints?: string[]}} deps
 * @returns {{roadsJson(bbox: number[]): Promise<object>,
 *   sampler(keys: string[]): Promise<(lon: number, lat: number) => number>,
 *   route(points: number[][]): Promise<number[][]>}}
 */
export function createSources(deps = {}) {
  // Called as plain functions (not deps.fetch(...)): window.fetch throws "Illegal invocation" on another `this`.
  const { fetch: fetchFn, decodeImage, overpassEndpoints = OVERPASS_ENDPOINTS } = deps;
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  if (typeof fetchFn !== 'function') throw new Error('createSources needs fetch');
  if (typeof decodeImage !== 'function') throw new Error('createSources needs decodeImage');
  const terrariumTile = createTerrariumCache({ fetchFn, decodeImage });

  /** Height function for points inside the given map tiles; loads the Terrarium tiles they need. */
  async function sampler(keys) {
    const names = new Set(keys.flatMap(terrariumTilesFor).map(([tx, ty]) => `${TERRAIN_Z}/${tx}/${ty}`));
    const loaded = new Map(await Promise.all([...names].map(async (name) => [name, await terrariumTile(name)])));
    return makeSampleAt(loaded);
  }

  return {
    roadsJson: createOverpassQueue({ fetchFn, sleep, endpoints: overpassEndpoints }),
    sampler,
    route: (points) => osrmRoute(fetchFn, points),
  };
}

/**
 * Browser decoder for Terrarium PNGs: raw RGBA bytes, with no colour-space
 * conversion or premultiplication (either would change the heights).
 * The only function here that needs a browser; not unit-tested.
 */
export async function browserDecodeImage(blob) {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { rgba: data, w: bitmap.width, h: bitmap.height };
  } finally {
    bitmap.close();
  }
}
