// Opening a map pack file (.peta.zip from kemudipeta) and the labels the menu shows for it.
// Pure: no DOM, no IndexedDB, no three.js, so it runs in the Node tests.
import { unzipSync } from '../vendor/fflate.module.js';
import { readPack } from '../vendor/peta-inti/index.js';

const ZIP_RE = /\.zip$/i;
const PACK_SUFFIX_RE = /(\.peta)?\.zip$/i;

/** True for a file name the pack opener accepts (drops skip the file chooser's accept filter). */
export const isPackFileName = name => typeof name === 'string' && ZIP_RE.test(name);

/** Display name: the index's own name, else the file name without .peta.zip / .zip. */
export function packName(index, fileName) {
  const own = typeof index?.name === 'string' ? index.name.trim() : '';
  return own || String(fileName ?? '').replace(PACK_SUFFIX_RE, '');
}

/** What the saved list keeps about a pack; `tiles` is the tile count from index.tiles. */
export function packMeta(index, name) {
  return { name, created: typeof index.created === 'string' ? index.created : '', tiles: index.tiles.length };
}

export const tileCountLabel = n => `${n} petak`;

function unzip(bytes, fileName) {
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new Error('empty');
    return unzipSync(bytes);
  } catch {
    throw new Error(`Berkas ${fileName} bukan zip yang bisa dibuka.`);
  }
}

/**
 * Unzips and checks a pack. Throws an Error with an Indonesian message for the player:
 * our own for bytes that are not a zip, readPack's for a broken pack.
 * @param {Uint8Array} bytes
 * @param {string} fileName
 * @returns {{ name: string, files: Record<string, Uint8Array>, index: object, tiles: Map<string, object> }}
 */
export function openPack(bytes, fileName) {
  const files = unzip(bytes, fileName);
  const { index, tiles } = readPack(files);
  return { name: packName(index, fileName), files, index, tiles };
}
