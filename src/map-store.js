// Map packs and live tiles kept in the browser (IndexedDB). Browser only: every call opens the
// database, so importing this module in Node is safe but calling it is not.
//   packs      {id, name, created, tiles}   what the saved list shows (tiles = tile count)
//   packFiles  {id, files}                  the unzipped pack, read back with readPack
//   tiles      Tile, keyed by tile.key      live tile cache (Task 11)
import { readPack } from '../vendor/peta-inti/index.js';
import { packMeta } from './map-pack.js';

const DB_NAME = 'setengah-kopling.peta';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('packs', { keyPath: 'id' });
      db.createObjectStore('packFiles', { keyPath: 'id' });
      db.createObjectStore('tiles', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked by another tab'));
  });
  dbPromise.catch(() => { dbPromise = null; });   // a later call may try again
  return dbPromise;
}

const result = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

/** Runs `work(stores)` in one transaction; resolves with its value once the transaction commits. */
async function inTx(names, mode, work) {
  const db = await openDb();
  const tx = db.transaction(names, mode);
  const stores = Object.fromEntries(names.map(n => [n, tx.objectStore(n)]));
  const value = work(stores);
  value?.catch?.(() => {});   // a failed request also fails the transaction, which is what we report
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
  return value;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);   // randomUUID needs a secure context; LAN http is not one
const sameMeta = (a, b) => a.name === b.name && a.created === b.created && a.created !== '';

/**
 * Saves a pack. It is checked with readPack first, so a broken pack never reaches the store
 * (readPack's Indonesian message is thrown as is). Opening the same pack again (same name and
 * created time) replaces the saved copy instead of adding a second row.
 * @returns {Promise<string>} the pack id
 */
export async function savePack(name, files) {
  const { index } = readPack(files);
  const meta = packMeta(index, name);
  const existing = (await listPacks()).find(p => sameMeta(p, meta));
  const id = existing?.id ?? newId();
  await inTx(['packs', 'packFiles'], 'readwrite', s => {
    s.packs.put({ id, ...meta });
    s.packFiles.put({ id, files });
  });
  return id;
}

/** Saved packs, newest pack first. @returns {Promise<{id, name, created, tiles}[]>} */
export async function listPacks() {
  const rows = await inTx(['packs'], 'readonly', s => result(s.packs.getAll()));
  return rows.sort((a, b) => b.created.localeCompare(a.created));
}

/** @returns {Promise<{index: object, tiles: Map<string, object>}>} */
export async function loadPack(id) {
  const row = await inTx(['packFiles'], 'readonly', s => result(s.packFiles.get(id)));
  if (!row) throw new Error('Peta tersimpan ini tidak ditemukan.');
  return readPack(row.files);
}

/** Caches a live tile under tile.key. */
export async function putTile(tile) {
  if (typeof tile?.key !== 'string' || tile.key === '') throw new Error('putTile needs a tile with a key');
  await inTx(['tiles'], 'readwrite', s => { s.tiles.put(tile); });
}

/** @returns {Promise<object|null>} */
export async function getTile(key) {
  const tile = await inTx(['tiles'], 'readonly', s => result(s.tiles.get(key)));
  return tile ?? null;
}

export const mapStore = { savePack, listPacks, loadPack, putTile, getTile };
