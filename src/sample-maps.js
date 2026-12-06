// Built-in sample map packs (Task 12): shipped under assets/maps/, listed before the saved packs even
// when IndexedDB is empty, and fetched from the page's own server when started. They are never
// written to IndexedDB. withSamplePacks wraps the map store so the menu and the launcher see one list.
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

/** True for the id of a built-in sample (saved packs get ids from map-store.js newId, never with a colon). */
export const isSamplePackId = id => typeof id === 'string' && id.startsWith(SAMPLE_PREFIX);

const fileNameOf = url => url.slice(url.lastIndexOf('/') + 1);

/** The sample's bytes; a network or HTTP failure gets an Indonesian message for the toast. */
async function fetchBytes(fetch, sample) {
  let res;
  try {
    res = await fetch(sample.url);
  } catch (e) {
    console.error(e);
    throw new Error(`Peta contoh ${sample.name} tidak bisa diambil dari server.`);
  }
  if (!res.ok) throw new Error(`Peta contoh ${sample.name} tidak bisa diambil (HTTP ${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Fetched and read with openPack (readPack); its messages are already Indonesian. */
async function loadSample(fetch, sample) {
  const { index, tiles } = openPack(await fetchBytes(fetch, sample), fileNameOf(sample.url));
  return { index, tiles };
}

const sampleRow = s => ({ id: s.id, name: s.name, created: '', tiles: s.tiles, sample: true });

/**
 * The map store with the samples added: listPacks puts them first, loadPack fetches a sample id and
 * hands any other id to the store. putTile, getTile and savePack stay the store's own.
 * @param {{ listPacks: () => Promise<object[]>, loadPack: (id: string) => Promise<object> }} store
 * @param {{ fetch: (url: string) => Promise<{ok: boolean, status: number, arrayBuffer(): Promise<ArrayBuffer>}>,
 *   samples?: readonly {id: string, name: string, tiles: number, url: string}[] }} deps
 */
export function withSamplePacks(store, { fetch, samples = SAMPLE_PACKS }) {
  const byId = new Map(samples.map(s => [s.id, s]));
  return {
    ...store,
    listPacks: async () => [...samples.map(sampleRow), ...await store.listPacks()],
    loadPack: id => (byId.has(id) ? loadSample(fetch, byId.get(id)) : store.loadPack(id)),
  };
}
