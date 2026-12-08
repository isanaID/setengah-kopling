// salinan dari kemudipeta e3b0e55
// One map tile in format v1: heights on the shared grid plus OSM roads cut to
// the tile and its margin, in the tile's local metres.
// Pure: no DOM, no three.js, relative imports only.
import { MARGIN_M, tileFrame } from './tiles.js';
import { heightGrid } from './terrain.js';
import { parseOverpass, clipToTile } from './roads.js';

export const FORMAT_VERSION = 1;

/**
 * [west, south, east, north] of a tile widened by marginM metres on every side:
 * the box to ask Overpass for, so roads reach MARGIN_M past the tile edges.
 */
export function tileBbox(key, marginM = MARGIN_M) {
  if (!Number.isFinite(marginM) || marginM < 0) throw new Error(`Bad tile margin: ${marginM}`);
  const frame = tileFrame(key);
  const [west, north] = frame.toLonLat([-marginM, -marginM]);
  const [east, south] = frame.toLonLat([frame.w + marginM, frame.h + marginM]);
  return [west, south, east, north];
}

/**
 * Build one tile. Same key and inputs give the same tile.
 * @param {string} key z/x/y tile key
 * @param {{roadsJson: object, sampleAt: (lon: number, lat: number) => number}} input
 *   roadsJson: the Overpass `out geom tags` answer for tileBbox(key);
 *   sampleAt: terrain height in metres (createSources().sampler gives one).
 * @returns {{v: 1, key: string, origin: number[], w: number, h: number,
 *   heights: {cells: number, data: number[]}, roads: object[], extras: {}}}
 *   One OSM way can give several roads with the same id (it left the margin and came back).
 */
export function buildTile(key, { roadsJson, sampleAt } = {}) {
  const frame = tileFrame(key);
  if (typeof sampleAt !== 'function') throw new Error(`buildTile ${key} needs a sampleAt(lon, lat) function`);
  return {
    v: FORMAT_VERSION,
    key,
    origin: frame.origin,
    w: frame.w,
    h: frame.h,
    heights: heightGrid(key, sampleAt),
    roads: clipToTile(parseOverpass(roadsJson), frame),
    extras: {},
  };
}
