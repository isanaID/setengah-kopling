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

const REQUEST_FAILED = 'IndexedDB request failed';

export const result = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error ?? new Error(REQUEST_FAILED));
});

/**
 * Runs `work(stores)` in one transaction of `db`; resolves with its value once the transaction
 * commits. Rejects with a real Error, never null: a failed request's error reaches tx.onerror
 * while it bubbles, before tx.error is set, so the error is read from the request. A synchronous
 * throw inside `work` aborts the transaction, so nothing queued before it commits.
 */
export async function runTx(db, names, mode, work) {
  const tx = db.transaction(names, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = e => reject(e?.target?.error ?? tx.error ?? new Error(REQUEST_FAILED));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
  let value;
  try {
    value = work(Object.fromEntries(names.map(n => [n, tx.objectStore(n)])));
  } catch (e) {
    done.catch(() => {});   // the abort below rejects `done`; the thrown error is what we report
    try { tx.abort(); } catch { /* already finished */ }
    throw e;
  }
  value?.catch?.(() => {});   // the same failure rejects `done`, which is awaited first
  await done;
  return value;
}

const inTx = async (names, mode, work) => runTx(await openDb(), names, mode, work);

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
    s.packFiles.put({ id, files });   // files first: the visible row is queued last
    s.packs.put({ id, ...meta });
  });
  return id;
}

/** Saved packs, newest pack first. @returns {Promise<{id, name, created, tiles}[]>} */
export async function listPacks() {
  const rows = await inTx(['packs'], 'readonly', s => result(s.packs.getAll()));
  return rows.sort((a, b) => b.created.localeCompare(a.created));
}

/** The toast text when IndexedDB itself fails while a saved pack is read. */
export const STORE_READ_FAILED = 'Peta tersimpan tidak bisa dibaca dari browser ini.';

/**
 * Runs an IndexedDB read; any failure (open, blocked, request) becomes STORE_READ_FAILED, and the
 * browser's own (English) error goes to the console.
 */
async function storeRead(read) {
  try {
    return await read();
  } catch (err) {
    console.error('IndexedDB read failed', err);
    throw new Error(STORE_READ_FAILED, { cause: err });
  }
}

/**
 * A saved pack. Only the IndexedDB read is mapped to STORE_READ_FAILED; "tidak ditemukan" and
 * readPack's pack-format messages are already Indonesian and pass through as they are.
 * @returns {Promise<{index: object, tiles: Map<string, object>}>}
 */
export async function loadPack(id) {
  const row = await storeRead(() => inTx(['packFiles'], 'readonly', s => result(s.packFiles.get(id))));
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
