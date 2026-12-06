// salinan dari kemudipeta 98f9aba
// Terrain heights for one map tile: decode Terrarium pixels and sample a
// 33×33 grid whose edge samples are shared exactly with the neighbouring tiles.
// Pure: no DOM, no three.js, relative imports only.
import { HEIGHT_CELLS, parseKey, tileToLonLat } from './tiles.js';

export const TERRAIN_Z = 13; // Terrarium zoom used for sampling (XYZ scheme, measured in Task 0)

const round1 = (v) => Math.round(v * 10) / 10;

/**
 * Terrarium RGBA pixels (four bytes per pixel, as canvas getImageData gives them) to metres:
 * (R * 256 + G + B / 256) - 32768.
 */
export function decodeTerrarium(rgba, w, h) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) throw new Error(`Bad image size: ${w}×${h}`);
  if (!rgba || rgba.length < w * h * 4) throw new Error(`Terrarium image needs ${w * h * 4} RGBA bytes, got ${rgba?.length}`);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    const k = i * 4;
    out[i] = rgba[k] * 256 + rgba[k + 1] + rgba[k + 2] / 256 - 32768;
  }
  return out;
}

/**
 * Heights on a (cells + 1)² grid over the tile, row-major from the north-west corner
 * (data[j * 33 + i], i east, j south), rounded to 0.1 m.
 * Sample positions come from tile coordinates, so a shared edge gets identical samples.
 * @param {string} key z/x/y tile key
 * @param {(lon: number, lat: number) => number} sampleAt height in metres
 */
export function heightGrid(key, sampleAt) {
  const { z, x, y } = parseKey(key);
  const n = HEIGHT_CELLS + 1;
  const data = new Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const [lon, lat] = tileToLonLat(x + i / HEIGHT_CELLS, y + j / HEIGHT_CELLS, z);
      const v = sampleAt(lon, lat);
      if (!Number.isFinite(v)) throw new Error(`No height at ${lon}, ${lat} (tile ${key})`);
      data[j * n + i] = round1(v);
    }
  }
  return { cells: HEIGHT_CELLS, data };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Bilinear height at local metres x (east), z (south) of the tile frame.
 * Points in the margin outside the tile take the nearest edge height.
 */
export function gridHeight(grid, frame, x, z) {
  const n = grid.cells;
  const s = n + 1;
  const u = clamp((x / frame.w) * n, 0, n);
  const v = clamp((z / frame.h) * n, 0, n);
  const i = Math.min(Math.floor(u), n - 1);
  const j = Math.min(Math.floor(v), n - 1);
  const fu = u - i;
  const fv = v - j;
  const d = grid.data;
  const top = d[j * s + i] * (1 - fu) + d[j * s + i + 1] * fu;
  const bottom = d[(j + 1) * s + i] * (1 - fu) + d[(j + 1) * s + i + 1] * fu;
  return top * (1 - fv) + bottom * fv;
}
