// Built-in sample map packs (Task 12): shipped under assets/maps/, listed before the saved packs even
// when IndexedDB is empty or cannot be read, and fetched from the page's own server when started.
// They are never written to IndexedDB. withSamplePacks wraps the map store so the menu (listAll) and
// the launcher (loadPack) see the samples too.
// Pure: fetch is passed in, no DOM and no three.js, so it runs in the Node tests.
import { openPack } from './map-pack.js';

const SAMPLE_PREFIX = 'contoh:';

/**
 * name and tiles are what the list shows before the zip is fetched; tests/sample-maps.test.js checks
 * them against the shipped file. url is relative to the page, so any static server of the repo works.
 */
export const SAMPLE_PACKS = Object.freeze([
  Object.freeze({ id: `${SAMPLE_PREFIX}dago`, name: 'Dago', tiles: 18, url: 'assets/maps/dago.peta.zip' }),
]);

const fileNameOf = url => url.slice(url.lastIndexOf('/') + 1);

const unreachable = sample => new Error(`Peta contoh ${sample.name} tidak bisa diambil dari server.`);

/**
 * The sample's bytes. A network failure, before the headers or while the body arrives, and an HTTP
 * error each get an Indonesian message for the toast; the browser's own error goes to the console.
 */
async function fetchBytes(fetch, sample) {
  let res;
  try {
    res = await fetch(sample.url);
  } catch (e) {
    console.error(e);
    throw unreachable(sample);
  }
  if (!res.ok) throw new Error(`Peta contoh ${sample.name} tidak bisa diambil (HTTP ${res.status}).`);
  try {
    return new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    console.error(e);
    throw unreachable(sample);
  }
}

/** Fetched and read with openPack (readPack); its messages are already Indonesian. */
async function loadSample(fetch, sample) {
  const { index, tiles } = openPack(await fetchBytes(fetch, sample), fileNameOf(sample.url));
  return { index, tiles };
}

const sampleRow = s => ({ id: s.id, name: s.name, created: '', tiles: s.tiles, sample: true });

/**
 * The samples, then the saved packs. A store that cannot be read still leaves the samples listed:
 * its error comes back as `error` for the menu to show, instead of rejecting the whole list.
 * @returns {Promise<{rows: object[], error: Error|null}>}
 */
async function listAll(store, samples) {
  const rows = samples.map(sampleRow);
  try {
    return { rows: [...rows, ...await store.listPacks()], error: null };
  } catch (error) {
    return { rows, error };
  }
}

/**
 * The map store with the samples added: listAll lists them first, loadPack fetches a sample id and
 * hands any other id to the store. listPacks, putTile, getTile and savePack stay the store's own.
 * @param {{ listPacks: () => Promise<object[]>, loadPack: (id: string) => Promise<object> }} store
 * @param {{ fetch: (url: string) => Promise<{ok: boolean, status: number, arrayBuffer(): Promise<ArrayBuffer>}>,
 *   samples?: readonly {id: string, name: string, tiles: number, url: string}[] }} deps
 */
export function withSamplePacks(store, { fetch, samples = SAMPLE_PACKS }) {
  const byId = new Map(samples.map(s => [s.id, s]));
  return {
    ...store,
    listAll: () => listAll(store, samples),
    loadPack: id => (byId.has(id) ? loadSample(fetch, byId.get(id)) : store.loadPack(id)),
  };
}
