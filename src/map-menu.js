// "Peta nyata" section of the menu: open a .peta.zip (button or drop), keep it, list saved packs.
// DOM and IndexedDB: browser only, kept out of the Node tests (the pure parts are in map-pack.js).
// Mulai calls `onStart(id)`; without it (no driving yet) the Mulai buttons stay disabled.
import { openPack, isPackFileName, tileCountLabel } from './map-pack.js';
import { mapStore } from './map-store.js';

const STORE_FAILED = 'Peta tidak bisa disimpan atau dibaca di browser ini.';
const hasFiles = e => [...(e.dataTransfer?.types ?? [])].includes('Files');

/**
 * The error line stays until the next successful open; the toast tells the player right away.
 * Severity 'alert' (red edge) rather than 'serious': a broken pack is not an exam fault, so the
 * toast carries no "Fatal: " prefix and shows the message as is.
 */
function showError(ui, message) {
  ui.errorLine.textContent = message;
  ui.errorLine.classList.remove('hidden');
  ui.toast(message, 'alert');
}

/** The file's bytes; a failed read (file moved, permission lost) gets an Indonesian message. */
async function readBytes(file) {
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch (e) {
    console.error(e);
    throw new Error(`Berkas ${file.name} tidak bisa dibaca.`);
  }
}

function packRow(p, onStart) {
  const li = document.createElement('li');
  const name = document.createElement('b'); name.textContent = p.name;   // textContent: the name comes from the file
  const count = document.createElement('span');
  count.textContent = p.sample ? `${tileCountLabel(p.tiles)} · contoh` : tileCountLabel(p.tiles);   // built-in (sample-maps.js)
  const start = document.createElement('button');
  start.textContent = 'Mulai';
  start.setAttribute('aria-label', `Mulai ${p.name}`);
  start.dataset.id = p.id;
  start.disabled = !onStart;
  li.append(name, count, start);
  return li;
}

/** The store's list as {rows, error}: listAll keeps the samples listed when IndexedDB fails (sample-maps.js). */
async function listRows(store) {
  if (store.listAll) return store.listAll();
  return { rows: await store.listPacks(), error: null };
}

/** Draws every row it got, then throws a store error so the caller shows it under the list. */
async function renderList(ui) {
  const { rows, error } = await listRows(ui.store);
  ui.list.replaceChildren(...rows.map(p => packRow(p, ui.onStart)));
  ui.list.classList.toggle('hidden', rows.length === 0);
  if (error) throw error;
}

/** Reads, checks and saves one file. The roundabout keeps running whatever happens here. */
async function openFile(ui, file) {
  if (!isPackFileName(file.name)) return showError(ui, `Berkas ${file.name} bukan paket peta (.peta.zip).`);
  let pack;
  try {
    pack = openPack(await readBytes(file), file.name);
  } catch (e) {
    return showError(ui, e.message);   // readBytes / openPack / readPack messages are all Indonesian
  }
  try {
    await ui.store.savePack(pack.name, pack.files);
    await renderList(ui);
  } catch (e) {
    console.error(e);
    return showError(ui, STORE_FAILED);
  }
  ui.errorLine.classList.add('hidden');
  ui.toast(`Peta tersimpan: ${pack.name}`);
}

async function openFirst(ui, files) {
  if (!files?.length) return;
  ui.button.disabled = true;
  try { await openFile(ui, files[0]); } finally { ui.button.disabled = false; }
}

/** The whole section takes a dropped file; a file dropped anywhere else on the page is ignored. */
function wireDrop(section, onFiles) {
  let depth = 0;   // dragenter/dragleave fire for every child; the zone is hot while depth > 0
  const setHot = hot => section.classList.toggle('dragging', hot);
  section.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; setHot(true); });
  section.addEventListener('dragleave', e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (depth === 0) setHot(false); });
  section.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  section.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; setHot(false);
    onFiles(e.dataTransfer.files);
  });
  // Without this the browser would download or open a zip dropped outside the section.
  const outside = e => hasFiles(e) && !section.contains(e.target);
  addEventListener('dragover', e => { if (outside(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } });
  addEventListener('drop', e => { if (outside(e)) e.preventDefault(); });
}

/**
 * @param {{ toast: (text: string, sev?: string) => void, store?: typeof mapStore,   // main.js adds the samples (sample-maps.js)
 *           onStart?: ((id: string) => void | Promise<void>) | null }} deps
 * @returns {{ focusOpenButton(): void, renderList(): Promise<void> }}
 */
export function initMapMenu({ toast, store = mapStore, onStart = null }) {
  const $ = id => document.getElementById(id);
  const ui = {
    toast, store, onStart,
    button: $('btnOpenMap'), input: $('mapFile'), errorLine: $('mapError'), list: $('mapList'),
  };
  ui.button.onclick = () => ui.input.click();
  ui.input.onchange = () => { openFirst(ui, ui.input.files).finally(() => { ui.input.value = ''; }); };
  // The button stays disabled while its map starts, so a double click cannot start it twice.
  ui.list.addEventListener('click', e => {
    const b = e.target.closest('button[data-id]');
    if (!b || !onStart || b.disabled) return;
    b.disabled = true;
    Promise.resolve(onStart(b.dataset.id)).finally(() => { b.disabled = false; });
  });
  wireDrop($('mapSection'), files => openFirst(ui, files));
  renderList(ui).catch(e => { console.error(e); ui.errorLine.textContent = STORE_FAILED; ui.errorLine.classList.remove('hidden'); });
  return {
    /** ?map=pick: focus on Buka peta… (a file chooser needs a user gesture, so it is not opened). */
    focusOpenButton: () => ui.button.focus(),
    renderList: () => renderList(ui),
  };
}
