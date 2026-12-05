# Peta Nyata (sprint 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pemilik membuat rute A→B plus jalan cabang di kemudipeta, mengunduhnya sebagai paket petak, lalu menyetirnya di Setengah Kopling dengan ketinggian nyata, petak yang dimuat bertahap, panduan rute, dan petak live di luar paket.

**Architecture:** Satu "inti peta" JS murni di repo kemudipeta (`app/src/js/peta-inti/`) mendefinisikan petak global (slippy z16), format petak/paket v1, dan pembangunan petak dari OSM + ubin Terrarium. Inti disalin ke `vendor/peta-inti/` Setengah Kopling. Setengah Kopling mendapat "dunia aktif" yang bisa diganti: dunia bundaran (sekarang) atau `RealWorld` yang menjawab `roadQuery`/`heightAt` dari petak termuat; tampilan membangun mesh per petak.

**Tech Stack:** ES module tanpa build (Setengah Kopling), three.js r187 di `vendor/`, fflate (ESM, disalin ke `vendor/`), Vite (kemudipeta), `node --test`, Playwright MCP.

**Spec:** `docs/superpowers/specs/2026-12-05-peta-nyata-design.md` (kartu: `docs/superpowers/intents/2026-12-05-peta-nyata-intent.md`)

## Global Constraints

- Setengah Kopling tanpa build step; pustaka pihak ketiga disalin ke `vendor/`. Inti peta di `vendor/` tanpa import nama polos (hanya path relatif).
- Berkas fisika/logika tidak mengimpor three.js dan lulus di Node (`tests/render-split.test.js`). Berkas ≤ 800 baris, fungsi < 50 baris.
- Koordinat: x = timur, z = selatan, y = atas; arah maju (sin h, cos h). Lajur kiri.
- Teks UI Setengah Kopling bahasa Indonesia; teks UI kemudipeta bahasa Inggris (mengikuti situsnya).
- Petak = slippy z16, kunci `"16/<x>/<y>"`; geometri petak dalam meter relatif pojok barat-laut petak.
- Jalan dipotong dengan margin tumpang 20 m di luar batas petak; titik jalan tiap 4 m.
- Kisi ketinggian global: tiap petak 32×32 sel (33×33 titik) di koordinat ubin pecahan `(x + i/32, y + j/32)`; titik tepi dua petak bertetangga identik.
- Ketinggian dari Terrarium (`h = R·256 + G + B/256 − 32768`); Open-Meteo hanya cadangan.
- Layanan publik: satu permintaan Overpass berjalan pada satu waktu, jeda ≥ 1 s; kegagalan yang layak dicoba ulang (429, 5xx, remark "runtime error") langsung pindah ke endpoint berikutnya; jeda 2, 4, 8 s hanya di antara putaran penuh atas semua endpoint (maks 4 putaran), lalu gagal; tiap permintaan mulai dari endpoint terakhir yang menjawab (ruling R7, 2026-12-05).
- Atribusi wajib: "© OpenStreetMap contributors (ODbL)" dan sumber ketinggian, di menu simulator dan di `index.json` paket.
- Bundaran, area tanjakan, kokpit, input, FFB: perilaku tidak berubah (suite lama tetap hijau).
- Repo kemudipeta: tanpa remote baru; berkas besar tidak masuk git.
- Gerbang utama (spec §6): rata-rata FPS di peta nyata ≥ 90% dari dasar bundaran, dan tidak ada frame > 33 ms saat melintas batas petak, putaran 5 km pada 80 km/j, diukur pemilik di PC Windows. Tanpa itu sprint hanya `peta-nyata-code-complete`.

## Review Focus

1. **Mobil tepat di batas dua petak** → `heightAt` sama dari kedua sisi, tanpa tangga (test di Task 2 dan Task 7).
2. **Paket rusak**: `index.json` hilang, versi ≠ 1, atau petak yang terdaftar tidak ada di zip → galat berbahasa jelas, menu tetap jalan, dunia bundaran tidak rusak (Task 3, Task 8).
3. **Jaringan putus / 429 di tengah menyetir** → petak live gagal tanpa membekukan frame; mobil berhenti lembut di `edge`; dicoba lagi nanti (Task 11).
4. **Dua jalan menumpang di persimpangan** → `roadQuery` memilih zona `road`, bukan `verge`/`offroad` dari jalan lain (Task 7).
5. **Tag OSM tidak lengkap atau aneh**: tanpa `lanes`/`width`/`name`, `oneway=-1`, `tunnel=yes` → nilai bawaan per kelas, terowongan dilewati, `oneway=-1` dibalik arahnya (Task 2).

---

## Tahap 1a: kemudipeta dan inti peta

### Task 0: Ukur layanan dan data (tanpa kode produk)

**Files:**
- Create: `docs/superpowers/evaluations/2026-12-05-peta-nyata-task0.md`

- [ ] **Step 1:** Ukur CORS dan latensi, dengan `timeout -k 10s 60s`:
  - `curl -sI -H 'Origin: http://localhost:8765' https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/6544/4246.png` → catat status, `access-control-allow-origin`, waktu.
  - Overpass POST satu petak z16 di Dago dengan header Origin yang sama → catat CORS, waktu, jumlah `way`.
  - OSRM rute Simpang Dago → Terminal Dago → catat CORS, panjang.
- [ ] **Step 2:** Dari jawaban Overpass, hitung persentase way yang punya `lanes`, `width`, `name`, `oneway`, `tunnel`, `bridge`.
- [ ] **Step 3:** Tulis hasil ke berkas evaluasi, dengan satu baris keputusan per temuan. Contoh: "Terrarium tanpa CORS → pakai proxy X", atau "lanes 12% → bawaan per kelas dominan". **Berhenti dan lapor ke pemilik** kalau Terrarium atau Overpass menolak CORS dari browser. Pendekatan C bergantung pada keduanya.
- [ ] **Step 4:** Commit berkas evaluasi.

### Task 1: Rapikan repo kemudipeta dan tambah test runner

**Files (repo kemudipeta):**
- Create: `/Users/isana/orca/projects/kemudipeta/.gitignore`
- Modify: `app/package.json` (script `test`)
- Create: `app/tests/smoke.test.js`

- [ ] **Step 1:** Isi `.gitignore`: `agent-session.jsonl`, `build-activity.log`, `usage.json`, `feed.json`, `investigation.cany/`, `capture/`, `checks/`, `inbox/`, `app/node_modules/`, `app/dist/`, `.DS_Store`. Simpan `craft.json` dan `app/`.
- [ ] **Step 2:** Tambah `"test": "node --test \"tests/**/*.test.js\""` di `app/package.json`. Tulis `app/tests/smoke.test.js` yang mengimpor `../src/js/builder/geo.js` dan menegaskan `haversine([0,0],[0,1])` ≈ 111 195 m (±200).
- [ ] **Step 3:** `cd app && timeout -k 10s 60s npm test` → 1 pass.
- [ ] **Step 4:** `git status` hanya memuat `.gitignore`, `craft.json`, `app/` (tanpa `node_modules`/`dist`). Commit awal `chore: track kemudipeta source and add a node test runner`. Jangan tambah remote.

### Task 2: Inti peta, petak dan ketinggian (murni)

**Files (repo kemudipeta):**
- Create: `app/src/js/peta-inti/tiles.js`, `app/src/js/peta-inti/terrain.js`, `app/src/js/peta-inti/roads.js`
- Test: `app/tests/peta-inti/tiles.test.js`, `terrain.test.js`, `roads.test.js`

**Interfaces:**
- Produces (`tiles.js`):
  - `TILE_Z = 16`, `HEIGHT_CELLS = 32`, `MARGIN_M = 20`, `ROAD_STEP_M = 4`
  - `tileKey(z, x, y) → string` dan `parseKey(key) → {z, x, y}`
  - `lonLatToTile(lon, lat, z) → {x, y}` (pecahan)
  - `tileToLonLat(x, y, z) → [lon, lat]` (x, y boleh pecahan)
  - `tileFrame(key) → {origin: [lon, lat], w: number, h: number, toXZ([lon, lat]) → [x, z], toLonLat([x, z]) → [lon, lat]}`: meter relatif pojok barat-laut
  - `tilesAlong(lonLatLine, corridorM) → string[]`: kunci z16 yang bersinggungan dengan garis yang dipertebal `corridorM` (urut sepanjang rute, tanpa duplikat)
  - `makeProjection(lon0, lat0)`: salinan dari `builder/track/mesh.js`
- Produces (`terrain.js`):
  - `decodeTerrarium(rgba: Uint8ClampedArray, w, h) → Float32Array` meter
  - `TERRAIN_Z = 13`
  - `heightGrid(key, sampleAt: (lon, lat) → number) → {cells: 32, data: number[] /*33×33, dibulatkan 0,1 m*/}`
  - `gridHeight(grid, frame, x, z) → number` bilinear
- Produces (`roads.js`):
  - `ROAD_WIDTH` dan `defaultLanes(kind)` (tabel lebar dari `ac-track.js`)
  - `parseOverpass(json) → Road[]`, dengan `Road = {id, kind, name, lanes, width, oneway: boolean, pts: [lon, lat][]}`
  - `clipToTile(roads, frame) → TileRoad[]`, dengan `TileRoad = {id, kind, name, lanes, width, oneway, pts: number[] /*x,z berselang, 0,1 m*/}`

- [ ] **Step 1: Test yang gagal**

```js
test('tile edges share exact height samples', () => {
  const sample = (lon, lat) => lon * 1000 + lat * 10;      // deterministic field
  const a = heightGrid('16/52345/34000', sample);
  const b = heightGrid('16/52346/34000', sample);
  for (let j = 0; j <= 32; j++) assert.equal(a.data[j * 33 + 32], b.data[j * 33 + 0]);
});
test('tileKey/parseKey round-trip and z16 tile near Simpang Dago', () => {
  const t = lonLatToTile(107.6133, -6.8936, 16);
  assert.deepEqual(parseKey(tileKey(16, Math.floor(t.x), Math.floor(t.y))), { z: 16, x: Math.floor(t.x), y: Math.floor(t.y) });
});
test('tileFrame width is ~610 m at Bandung', () => { const f = tileFrame('16/52345/34000'); assert.ok(Math.abs(f.w - 607) < 10); });
test('tilesAlong covers a 2 km line with a 300 m corridor without duplicates', () => {
  const keys = tilesAlong([[107.6133, -6.8936], [107.6133, -6.8756]], 300);
  assert.equal(new Set(keys).size, keys.length); assert.ok(keys.length >= 4);
});
test('decodeTerrarium: 128,0,0 → 0 m', () => { assert.equal(decodeTerrarium(new Uint8ClampedArray([128, 0, 0, 255]), 1, 1)[0], 0); });
test('parseOverpass skips tunnels, flips oneway=-1, fills defaults', () => {
  const roads = parseOverpass({ elements: [
    { type: 'way', id: 1, tags: { highway: 'residential' }, geometry: [{ lon: 0, lat: 0 }, { lon: 0.001, lat: 0 }] },
    { type: 'way', id: 2, tags: { highway: 'primary', tunnel: 'yes' }, geometry: [{ lon: 0, lat: 0 }, { lon: 0.001, lat: 0 }] },
    { type: 'way', id: 3, tags: { highway: 'secondary', oneway: '-1' }, geometry: [{ lon: 0, lat: 0 }, { lon: 0.001, lat: 0 }] },
  ] });
  assert.deepEqual(roads.map(r => r.id), [1, 3]);
  assert.equal(roads[0].width, 6.5); assert.equal(roads[0].lanes, 2); assert.equal(roads[0].name, null);
  assert.equal(roads[1].oneway, true); assert.equal(roads[1].pts[0][0], 0.001);
});
test('clipToTile keeps points within the 20 m margin and resamples at 4 m', () => { /* road crossing the tile: all pts within [-20, w+20]×[-20, h+20]; consecutive spacing ≤ 4.01 m */ });
```

- [ ] **Step 2:** `cd app && npm test` → FAIL (modul tidak ada).
- [ ] **Step 3:** Implementasi. `defaultLanes`: motorway/trunk 4; primary/secondary 2; lainnya 2; track 1. `lanes` dari tag kalau angka. `width` dari tag kalau angka; kalau tidak, `ROAD_WIDTH[kind]`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: add peta-inti tile keys, terrain grid and road parsing`.

### Task 3: Inti peta, bangun petak dan paket (murni) serta sumber browser

**Files (repo kemudipeta):**
- Create: `app/src/js/peta-inti/tile.js`, `app/src/js/peta-inti/pack.js`, `app/src/js/peta-inti/sources.js`, `app/src/js/peta-inti/index.js` (re-export)
- Test: `app/tests/peta-inti/tile.test.js`, `pack.test.js`, `sources.test.js`

**Interfaces:**
- Consumes: semua dari Task 2.
- Produces:
  - `FORMAT_VERSION = 1`
  - `buildTile(key, {roadsJson, sampleAt}) → Tile`, dengan `Tile = {v: 1, key, origin: [lon, lat], w, h, heights: {cells, data}, roads: TileRoad[], extras: {}}`
  - `makeIndex({name, route: [lon, lat][], a, b, lengthM, tiles: string[], baseHeight}) → Index`, dengan `Index = {v: 1, kind: 'peta-pack', name, created, origin: [lon, lat] /*titik tengah rute*/, tiles, route: {lonlat, a, b, lengthM}, baseHeight, attribution: string[]}`
  - `packFiles(index, tiles: Tile[]) → Record<string, Uint8Array>` (`index.json`, `tiles/16/<x>/<y>.json`)
  - `readPack(files: Record<string, Uint8Array>) → {index, tiles: Map<string, Tile>}`; melempar `Error` dengan pesan Indonesia untuk index hilang, versi ≠ 1, atau petak terdaftar tapi tidak ada
  - `overpassQuery(bbox) → string` (kelas jalan dari `roadsInBox`, ditambah tag `lanes|width|name|oneway|tunnel`)
  - `createSources({fetch, decodeImage, sleep}) → {roadsJson(bbox), sampler(keys) → (lon, lat) → h, route(points)}`: antrean satu Overpass dalam satu waktu, jeda 1 s, coba ulang 2/4/8 s pada 429/5xx. `decodeImage(blob) → {rgba, w, h}` disuntikkan; versi browser `browserDecodeImage` memakai `createImageBitmap` + `OffscreenCanvas`, di berkas yang sama.

- [ ] **Step 1: Test yang gagal**

```js
test('buildTile is deterministic for the same inputs', () => { assert.deepEqual(buildTile(K, I), buildTile(K, I)); });
test('pack round-trip keeps index and tiles', () => { const { index, tiles } = readPack(packFiles(idx, [t1, t2])); assert.equal(index.v, 1); assert.deepEqual(tiles.get(t1.key), t1); });
test('readPack rejects a pack with a listed tile missing', () => {
  const files = packFiles(idx, [t1]);   // idx lists t1 and t2
  assert.throws(() => readPack(files), /Petak .* tidak ada di paket/);
});
test('readPack rejects version 2', () => { assert.throws(() => readPack(v2files), /versi paket 2 belum didukung/); });
test('index carries OSM attribution', () => { assert.ok(makeIndex(args).attribution.some(s => s.includes('OpenStreetMap'))); });
test('sources: one Overpass request at a time, retries 429 then succeeds', async () => {
  /* fake fetch: first call 429, second 200; record concurrency max = 1; sleeps recorded [1000?, 2000] */
});
test('sources: three 429s in a row → rejects with Error', async () => { /* ... */ });
```

- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implementasi. `buildTile` memakai bbox petak + margin 20 m untuk `roadsJson`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: build peta-inti tiles and packs with polite map sources`.

### Task 4: Mode Drive di builder kemudipeta

**Files (repo kemudipeta):**
- Modify: `app/app.html:51-66` (radio ketiga dan panel), `app/src/js/builder/main.js` (`buildBtn`, `mode: 'drive'`), `app/src/js/builder/draw.js` (mode `drive` = gambar rute + koridor seperti `route`), `app/src/js/builder/jobs.js` (`run()` cabang `drive`), `app/src/js/builder/jobs-view.js` (dua tombol)
- Create: `app/src/js/builder/drive-pack.js`

**Interfaces:**
- Consumes: `tilesAlong`, `buildTile`, `makeIndex`, `packFiles`, `createSources`, `browserDecodeImage` dari `peta-inti/index.js`; `zipSync` dari `fflate`.
- Produces:
  - `buildDrivePack(job, onStep) → Promise<{blob, name, index}>` (zip `<slug>.peta.zip`)
  - `SK_URL = 'http://localhost:8765/'`

- [ ] **Step 1:** Radio "Drive (Setengah Kopling)" memakai gambar rute dan slider koridor yang sama (bawaan 300 m). Harga untuk mode ini ditampilkan "Free".
- [ ] **Step 2:** `run()` untuk `drive` memanggil `buildDrivePack`. Progres per petak memakai label "Building tile n of N".
- [ ] **Step 3:** Di My maps, job `drive` yang selesai punya tombol **Download map pack** (`saveBlob`) dan **Drive in Setengah Kopling** (unduh, lalu `window.open(SK_URL + '?map=pick')`).
- [ ] **Step 4:** QA Playwright di `npm run dev`: gambar A→B ±1 km di Dago, Build, tunggu selesai. Unduhan berisi `index.json` dengan `tiles.length` > 0 dan setiap petak terdaftar ada. Bukti: screenshot dan isi index.
- [ ] **Step 5:** Commit `feat: add a Drive mode that downloads a Setengah Kopling map pack`.

### Task 5: Zip Assetto Corsa dari paket (mode Drive), mode lama tidak berubah

**Files (repo kemudipeta):**
- Create: `app/src/js/builder/track/ac-from-pack.js`
- Modify: `app/src/js/builder/jobs.js` (`downloadTrack` untuk `drive`), `app/src/js/builder/jobs-view.js`
- Test: `app/tests/ac-regression.test.js`, `app/tests/ac-from-pack.test.js`

**Interfaces:**
- Consumes: `readPack`/`Tile`, `writeKn5`, `placement`, `MeshBuilder`, `ribbon`, `grid`.
- Produces: `buildAcFromPack({index, tiles}) → Promise<{blob, id}>`, dengan isi berkas zip sama seperti `buildAcTrack`.

- [ ] **Step 1 (sebelum mengubah apa pun):** Tulis `ac-regression.test.js`. Stub `globalThis.fetch` untuk Open-Meteo (tinggi tetap), stub `OffscreenCanvas` sesuai yang dibutuhkan `textures.js` (atau ganti modul textures lewat parameter kalau stubbing tidak mungkin; catat pilihannya). Bangun `buildAcTrack` untuk satu job `route` dan satu job `area` tetap, lalu simpan SHA-256 isi `.kn5` sebagai golden. Test lulus di kode sekarang.
- [ ] **Step 2:** `ac-from-pack.test.js` (gagal): paket 2 petak → zip memuat `<id>/<id>.kn5`, `data/map.ini`, `ui/ui_track.json` dengan `run: 'point to point'`, dan satu `AC_START_0` di titik A.
- [ ] **Step 3:** Implementasi. Jalan dari semua petak, ditranslasi ke frame `index.origin`, digabung. Batas 60 000 titik jalan seperti `MAX_AREA_ROAD_POINTS`.
- [ ] **Step 4:** `npm test` → kedua test hijau, golden tidak berubah.
- [ ] **Step 5:** Commit `feat: export Assetto Corsa tracks from Drive map packs`.

## Tahap 1b: Setengah Kopling memuat dan menyetir paket

### Task 6: Salin inti ke vendor dan tambah dunia aktif

**Files:**
- Create: `scripts/sync-peta-inti.sh`, `vendor/peta-inti/*` (salinan), `vendor/fflate.module.js` (salinan ESM browser fflate 0.8.x dari `kemudipeta/app/node_modules/fflate/esm/browser.js`), `src/active-world.js`
- Modify: `src/car.js:4,69-70` (impor dari `active-world.js`), `src/main.js:1,377,386` (roadQuery dan pulau bundaran lewat dunia aktif), `index.html` import map (`fflate`, tidak wajib kalau diimpor dengan path)
- Test: `tests/active-world.test.js`, `tests/render-split.test.js` (tambah `active-world.js`, `vendor/peta-inti/index.js`)

**Interfaces:**
- Produces (`src/active-world.js`):
  - `setWorld(w)`, `getWorld()`
  - `roadQuery(x, z)`, `heightAt(x, z)`, `pitchAt(x, z, h, wheelbase)`
  - `ROUNDABOUT_WORLD = {id: 'roundabout', roadQuery, heightAt, hasIsland: true}` (dari `world.js` + `hills.js`)
  - Kontrak dunia: `{id, roadQuery(x, z) → {zone, ...}, heightAt(x, z) → number, hasIsland: boolean}`

- [ ] **Step 1:** `sync-peta-inti.sh` menyalin `../kemudipeta/app/src/js/peta-inti/*.js` ke `vendor/peta-inti/`, menambah baris kepala `// salinan dari kemudipeta <git short sha>`, dan gagal keras kalau ada `from '` tanpa `./`/`../`.
- [ ] **Step 2: Test yang gagal**

```js
test('default world is the roundabout and answers like world.js', () => {
  assert.equal(getWorld().id, 'roundabout');
  assert.deepEqual(roadQuery(0, 0), worldRoadQuery(0, 0));
  assert.equal(heightAt(150, 150), hillsHeightAt(150, 150));
});
test('setWorld swaps roadQuery and heightAt', () => {
  setWorld({ id: 'flat', roadQuery: () => ({ zone: 'road' }), heightAt: () => 7, hasIsland: false });
  assert.equal(heightAt(0, 0), 7); assert.equal(roadQuery(0, 0).zone, 'road');
  setWorld(ROUNDABOUT_WORLD);
});
```

- [ ] **Step 3:** Implementasi. Pendorong pulau di `main.js` hanya jalan kalau `getWorld().hasIsland`.
- [ ] **Step 4:** `timeout -k 10s 600s npm test </dev/null >/tmp/sk-t6.log 2>&1` → semua suite lama dan baru hijau.
- [ ] **Step 5:** Commit `feat: vendor peta-inti and route roads and heights through an active world`.

### Task 7: RealWorld, roadQuery dan heightAt dari petak

**Files:**
- Create: `src/real-world.js`
- Test: `tests/real-world.test.js`

**Interfaces:**
- Consumes: `Tile`, `Index`, `tileFrame`, `makeProjection`, `gridHeight` dari `vendor/peta-inti/index.js`.
- Produces: `class RealWorld` dengan:
  - `constructor(index)`: frame sesi = `makeProjection(...index.origin)`, dan `baseHeight` diambil dari index
  - `addTile(tile)`, `removeTile(key)`, `hasTile(key)`, `get loadedKeys`
  - `tileKeyAt(x, z) → string`
  - `heightAt(x, z) → number` (meter dikurangi `baseHeight`; 0 kalau tidak ada petak)
  - `roadQuery(x, z) → {zone: 'road'|'verge'|'offroad'|'edge', road?: {id, kind, name, lanes, oneway}, lat?: number /*+ = kiri arah titik jalan*/, h?: number /*arah jalan*/}`
  - `toSession([lon, lat]) → [x, z]`
  - `id = 'real'`, `hasIsland = false`
  - Indeks spasial dalam sel 16 m per petak (pilihan builder kalau test tetap hijau).

- [ ] **Step 1: Test yang gagal**

```js
test('heightAt is continuous across a tile border', () => {
  const w = new RealWorld(idx); w.addTile(tA); w.addTile(tB);          // tA, tB neighbours built with one sampler
  const [x, z] = borderPointBetween(w, tA, tB);
  assert.ok(Math.abs(w.heightAt(x - 0.01, z) - w.heightAt(x + 0.01, z)) < 0.01);
});
test('zones across a 6.5 m residential road: road at 3.0 m, verge at 4.0 m, offroad at 6 m', () => {});
test('overlapping roads at a junction: a point on road B inside road A verge → road', () => {});
test('point in an unloaded tile → edge; after removeTile → edge', () => {});
test('road answer carries OSM name and lanes', () => { assert.equal(w.roadQuery(...onRoad).road.name, 'Jalan Ir. H. Juanda'); });
```

- [ ] **Step 2:** `node --test tests/real-world.test.js` → FAIL.
- [ ] **Step 3:** Implementasi. `SURFACE_DRAG` di `main.js` sudah mengenal `verge`/`offroad`. `edge` ditangani di Task 11.
- [ ] **Step 4:** PASS. Tambah `real-world.js` ke `tests/render-split.test.js`.
- [ ] **Step 5:** Commit `feat: answer road zones and heights from loaded map tiles`.

### Task 8: Simpan paket, menu Peta nyata, dan meter FPS

UI: invoke `emil-design-eng`, `ui-ux-pro-max:ui-ux-pro-max`, dan `impeccable` di sesi utama. Brief membawa arahannya: bagian baru di menu yang sudah ada, gaya `style.css` sekarang, tanpa mockup FigCraft (perubahan kecil pada layar yang ada).

**Files:**
- Create: `src/map-store.js` (IndexedDB, browser), `src/fps-meter.js` (murni)
- Modify: `index.html` (menu: bagian "Peta nyata": tombol **Buka peta…** dengan `<input type=file accept=".zip">`, area seret, daftar paket tersimpan, atribusi OSM; overlay FPS), `src/main.js` (wiring, `?map=pick` membuka pemilih berkas), `src/style.css`
- Test: `tests/fps-meter.test.js`

**Interfaces:**
- Consumes: `readPack` (`vendor/peta-inti`), `unzipSync` (`vendor/fflate.module.js`).
- Produces:
  - `mapStore.savePack(name, files) → Promise<string /*id*/>`, `listPacks() → Promise<{id, name, created, tiles}[]>`, `loadPack(id) → Promise<{index, tiles}>`, `putTile(tile)`, `getTile(key) → Promise<Tile|null>` (cache petak live, juga dipakai Task 11)
  - `createFpsMeter(windowS = 5) → {frame(dtMs), stats() → {avgFps, maxFrameMs, over33}}`
  - Overlay FPS ditoggle dengan tombol `F`

- [ ] **Step 1:** Test `fps-meter` (gagal → lulus): 300 frame 16,7 ms plus satu frame 40 ms → `avgFps` ≈ 59, `maxFrameMs` = 40, `over33` = 1.
- [ ] **Step 2:** Implementasi store dan menu. Paket rusak menampilkan pesan galat `readPack` di menu (toast `serious`), dan dunia tetap bundaran.
- [ ] **Step 3:** QA Playwright (`bunx serve .`): buka paket dari Task 4. Paket muncul di daftar dan tetap ada sesudah reload. Unggah zip tanpa `index.json` → pesan "index.json tidak ada di paket" dan bundaran masih bisa dimainkan.
- [ ] **Step 4:** Pemilik mengukur **FPS dasar** di bundaran di PC Windows (tekan `F`, putaran 2 menit). Angkanya dicatat di `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md`. Task berikutnya boleh jalan tanpa menunggu, tapi gerbang Task 12 membutuhkan angka ini.
- [ ] **Step 5:** Commit `feat: open, keep and list map packs, and show an FPS meter`.

### Task 9: Muat petak bertahap, mesh petak, minimap

UI/grafis: sama dengan Task 8 (ketiga skill disebut di brief).

**Files:**
- Create: `src/tile-streamer.js` (murni), `src/tile-mesh.js` (three.js), `src/minimap.js`
- Modify: `src/world-scene.js` (`buildScene` juga mengembalikan `roundabout: THREE.Group` berisi semua objek bundaran/tanjakan termasuk tanah 1400 m), `src/render.js` (`view.setWorld('roundabout'|'real', {streamer})`, antrean mesh), `src/main.js` (mulai peta: `setWorld(realWorld)`, traffic `setDensity(0)`, penguji tidak dibuat, `car.reset` di titik A menghadap rute; minimap dipindah ke `minimap.js`)
- Test: `tests/tile-streamer.test.js`

**Interfaces:**
- Consumes: `RealWorld` (Task 7), `mapStore` (Task 8), `tileKey`/`lonLatToTile`.
- Produces:
  - `class TileStreamer({world, loadTile: key → Promise<Tile|null>, loadRadiusM = 900, dropRadiusM = 1300})`
  - `update(x, z)`: meminta petak dalam radius, terdekat dulu, maksimal 2 pemuatan bersamaan; membuang petak di luar `dropRadiusM`
  - `onReady(cb(tile))`, `onDrop(cb(key))`
  - `status(key) → 'ready'|'loading'|'missing'`
  - `buildTileMesh(tile, offset: [x, z], baseHeight) → THREE.Group`: tanah dari kisi, pita aspal per jalan memakai lebar, garis tepi putih, garis tengah putus-putus kalau `!oneway && lanes >= 2`, sedikit lift supaya jalan lebar di atas
  - Antrean mesh di `render.js` membangun ≤ 1 petak per frame
  - `drawMinimap(ctx, {car, world, route, traffic, scn})`

- [ ] **Step 1: Test streamer (gagal)**

```js
test('loads nearest tiles first and never more than 2 at once', async () => {});
test('drops tiles beyond 1300 m and calls onDrop', async () => {});
test('loadTile returning null marks the tile missing (no retry storm within the same update)', async () => {});
```

- [ ] **Step 2:** Implementasi streamer, lalu test PASS. Pada tahap ini `loadTile` = paket, lalu `mapStore.getTile`, lalu `null`.
- [ ] **Step 3:** Implementasi mesh, adaptasi scene, dan minimap (jalan petak termuat abu-abu, rute kuning).
- [ ] **Step 4:** QA Playwright: muat paket Task 4, lalu panggil `__sim.startMap(id)` (tambahkan ke `window.__sim`). Teleport mobil 1 km sepanjang rute lewat `__sim.car.reset`. Petak baru muncul (`view.scene` bertambah), petak lama dibuang, `car.y` mengikuti `heightAt`. Screenshot kokpit di jalan. Kembali ke menu, mulai skenario bundaran → bundaran tampil normal.
- [ ] **Step 5:** `npm test` lengkap hijau. Commit `feat: stream map tiles around the car and draw roads and minimap`.

### Task 10: Panduan rute dan HUD

UI: sama dengan Task 8.

**Files:**
- Create: `src/route-guide.js` (murni)
- Modify: `src/main.js` (HUD), `index.html` (elemen HUD: nama jalan, jarak ke B / "Di luar rute" + panah), `src/style.css`, `src/minimap.js` (penanda finis B), `src/tile-mesh.js` (rute disorot di jalan: garis kuning tipis di atas aspal sepanjang `index.route`)
- Test: `tests/route-guide.test.js`

**Interfaces:**
- Produces: `createRouteGuide(routeXZ: [x, z][], {offRouteM = 15, finishM = 12}) → {update(x, z) → {onRoute: boolean, remainingM: number, nearest: {x, z, dist}, arrowH: number, finished: boolean}}`

- [ ] **Step 1: Test (gagal)**

```js
test('on route: remaining distance measured along the route', () => {});
test('20 m beside the route → onRoute false, nearest point and arrow heading toward it', () => {});
test('within 12 m of B → finished true, once', () => {});
```

- [ ] **Step 2:** Implementasi, lalu PASS.
- [ ] **Step 3:** HUD: nama jalan dari `roadQuery().road.name` (kalau kosong, kelas jalan dalam bahasa Indonesia). Di rute tampil "Sisa 3,2 km ke B". Di luar rute tampil "Di luar rute · 140 m" dengan panah. Saat finis tampil toast "Sampai di B" dan HUD rute berhenti.
- [ ] **Step 4:** QA Playwright: posisi di rute, di luar rute, dan di B. Ketiga tampilan HUD benar (screenshot).
- [ ] **Step 5:** Commit `feat: guide the driver along the map route to B`.

## Tahap 1c: petak live dan paket contoh

### Task 11: Petak live di luar paket dan ujung peta

**Files:**
- Modify: `src/tile-streamer.js` (`loadTile` berantai: paket, lalu cache, lalu live), `src/main.js` (sumber live dari `createSources` vendor dengan `fetch` + `browserDecodeImage`; penjaga tepi), `src/real-world.js` (`edgeAhead(x, z, h, lookM = 8) → boolean`)
- Test: `tests/tile-streamer.test.js` (tambahan), `tests/real-world.test.js` (tambahan)

**Interfaces:**
- Consumes: `createSources`, `buildTile` (vendor), `mapStore.putTile/getTile`.
- Produces: petak live disimpan lewat `mapStore.putTile`, dan perilaku tepi dijalankan di `main.js`.

- [ ] **Step 1: Test (gagal)**

```js
test('live loader failure marks missing and retries no sooner than 30 s', async () => {});
test('live tile is cached and the second load comes from cache', async () => {});
test('edgeAhead is true when the point 8 m ahead is in a missing tile', () => {});
```

- [ ] **Step 2:** Implementasi. Saat `edgeAhead`, mobil diperlambat (drag 3,0 dan `v` dibatasi ke 2 m/s mendekat tepi), lalu muncul `warn('Ujung peta. Sambungkan internet untuk menjelajah lebih jauh.')`. Kalau `navigator.onLine` dan petak sedang `loading`, pesannya "Memuat jalan…".
- [ ] **Step 3:** PASS. QA Playwright: keluar koridor lewat teleport saat online, petak baru muncul. Matikan jaringan (`context.setOffline`), lalu ke petak lain: mobil berhenti dengan pesan ujung peta dan frame tidak membeku.
- [ ] **Step 4:** Commit `feat: fetch tiles beyond the pack when online and stop at the map edge`.

### Task 12: Paket contoh Dago, smoke integrasi, gerbang FPS

**Files:**
- Create: `assets/maps/dago.peta.zip`, `assets/maps/README.md` (sumber, tanggal, atribusi), `tests/smoke-peta-nyata.md` (langkah smoke manual pemilik)
- Modify: `src/main.js` (paket contoh muncul di daftar walau IndexedDB kosong), `HANDOFF.md` (status peta nyata, pemilik Mac/Windows untuk berkas baru), `docs/handoffs/2026-12-05-peta-nyata-*.md`

- [ ] **Step 1:** Bangun paket di kemudipeta mode Drive: A Simpang Dago (107.6133, −6.8936) → B Terminal Dago, koridor 300 m. Kalau panjangnya di luar 3–6 km, geser B dan catat alasannya.
- [ ] **Step 2: Smoke integrasi (Playwright, entry point nyata):** buka simulator, pilih "Dago" dari daftar, mulai. Lewat `__sim`, jalankan mobil sepanjang `index.route` dengan input tersimulasi selama 60 detik, atau teleport bertahap tiap 50 m. Tegaskan: (a) tiap titik di rute memberi zona `road`; (b) `car.y` berubah ≥ 20 m dari A ke B (tanjakan Dago); (c) jumlah petak termuat tidak pernah > 30; (d) HUD sampai "Sampai di B". Lalu mulai skenario bundaran pertama dan pastikan penguji berjalan seperti biasa.
- [ ] **Step 3:** `npm test` (Setengah Kopling) dan `npm test` (kemudipeta) hijau.
- [ ] **Step 4: Gerbang FPS (pemilik, Windows):** putaran 5 km di Dago pada 80 km/j dengan overlay `F` menyala. Lulus kalau `avgFps` ≥ 90% dasar Task 8 dan `over33` = 0 di batas petak. Kalau gagal, pembangunan mesh dipindah ke Web Worker (task tambahan, melewati review loop seperti biasa), bukan batasnya yang dinaikkan.
- [ ] **Step 5:** Commit. Tag `peta-nyata-complete` hanya kalau gerbang lulus. Kalau belum, tag `peta-nyata-code-complete`.

---

## Catatan eksekusi

- **Irisan berkas:** Task 1–5 hanya menyentuh repo kemudipeta, Task 6–11 hanya Setengah Kopling, tapi Task 6 butuh salinan inti dari Task 2–3. Task 4–5 (kemudipeta) dan Task 7 (Setengah Kopling, berkas baru) beririsan nol, jadi bisa paralel lewat worker Orca. Task 6, 8, 9, 10, dan 11 semuanya menyentuh `src/main.js`, jadi serial.
- **Klaim eksternal untuk verdict brief:** CORS dan batas laju Terrarium/Overpass/OSRM (Task 0 mengukurnya); kapasitas IndexedDB untuk puluhan MB; `fflate/esm/browser.js` bisa dimuat tanpa bundler.
- **Mutasi:** dilewati. Ini transformasi data dan UI, dan kegagalan terburuknya "jalan salah, ketahuan" (CLAUDE.md §2b). Pengecualian: tidak ada kode yang menghapus berkas, kecuali `removeTile`/drop cache di memori.
- **Penyimpangan kecil dari spec §5:** ketinggian jalan diambil langsung dari kisi ketinggian (bilinear, sekitar 19 m). Penghalusan terpisah per jalan tidak dilakukan, supaya sambungan antarpetak dijamin sama persis. Kalau terasa bergelombang, penghalusan kisi dengan margin masuk catatan lanjutan.
