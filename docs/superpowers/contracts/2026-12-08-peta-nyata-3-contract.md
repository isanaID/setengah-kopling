# Peta nyata sprint 3 — Sprint Contract

**Plan:** `docs/superpowers/plans/2026-12-08-peta-nyata-3.md`
**Spec:** `docs/superpowers/specs/2026-12-08-peta-nyata-3-design.md`
**Date:** 2026-12-08

Semua verifikasi browser: serve repo dengan `bunx serve`, buka menu → Buka peta… → `assets/maps/dago.peta.zip`
→ Mulai. Hook `window.__sim` (`mapTraffic`, `world`, `car`, `topView`) dipakai untuk membaca state.

---

### Sprint A: Lalu lintas AI di peta nyata

**Tasks covered:** Task 0–6

**Behaviors:**

- [ ] `MUST` **AI muncul**: Pemain yang memulai sesi Dago dengan pilihan Sedang melihat mobil AI di jalan sekitarnya
  - **Verify:** Mulai Dago; tunggu 5 s; baca `__sim.mapTraffic.cars`
  - **Expected:** 8 mobil, tiap mobil ≤ 350 m dari pemain dan `__sim.world.hasGroundAt(x, z)` true
  - **Playwright:** yes
  - **Diubah (pemilik 2026-12-10, temuan F2 final QA):** angka semula ≤ 300 m. Mobil disebar sampai 300 m dan baru dibuang di atas 350 m (`src/traffic-spawner.js:26`), jadi 5 s sesudah mulai sebuah mobil bisa sedikit melewati 300 m; final QA mencatat 302,4 m dan 313,4 m. Kodenya tidak berubah.

- [ ] `MUST` **AI mengikuti jalan di lajur kiri**: Mobil AI berjalan di jalan OSM, di kiri garis tengah jalan dua arah
  - **Verify:** Biarkan 30 s; tiap 1 s baca posisi mobil dan `__sim.world.roadQuery(x, z)`
  - **Expected:** `zone` 'road' (atau simpang) di ≥ 98 % sampel; di jalan dua arah `lat` > 0 (kiri) di ≥ 95 % sampel; mobil berpindah posisi
  - **Playwright:** yes
  - **Diterima dengan batas (pemilik 2026-12-09 13:15, Task 4 opsi 1, `433dcb2`):** off-road rata-rata 2,18 % pada probe seed 1–10 (≈ 97,8 % di jalan, ambang 98 %); selisih dari garis dasar 2,14 % adalah derau (task-4-rereview-4.md). Final QA mengukur terhadap sisa ini, bukan terhadap 98 %.

- [ ] `MUST` **Oneway dihormati**: Mobil AI tidak pernah melaju melawan arah jalan `oneway`
  - **Verify:** 60 s sampel; untuk mobil di jalan `oneway`, bandingkan arah mobil dengan `h` dari `roadQuery`
  - **Expected:** beda arah < 90° di semua sampel jalan oneway
  - **Playwright:** yes

- [ ] `MUST` **Tidak saling tembus**: Mobil AI tidak saling tumpang, termasuk di simpang
  - **Verify:** 60 s sampel tiap frame-ish (100 ms)
  - **Expected:** kotak berarah tiap pasang mobil (4,3 × 1,8 m) tidak pernah beririsan; termasuk mobil yang berbelok di simpang
  - **Playwright:** yes
  - **Diterima dengan batas (pemilik 2026-12-09 13:15, Task 4 opsi 1, `433dcb2`):** 38 pasang tumpang pada probe Dago seed 1–10 (gerbang putaran 4 ≤ 39), terutama di gabungan 31° dan kunci ikut-mobil. Final QA melaporkan pasang tumpang dengan kotak berarah (probe `t4-probes/dago-sim.mjs`) dan membandingkannya dengan sisa ini.

- [ ] `MUST` **Memberi jalan di simpang**: Di simpang, mobil di jalan kelas lebih kecil berhenti untuk mobil di jalan lebih besar; sesama kelas, untuk yang dari kanan
  - **Verify:** uji Node `tests/junction-yield.test.js` + `tests/map-traffic.test.js`; di browser, `topView` di atas simpang ramai saat Ramai, tangkapan layar
  - **Expected:** uji hijau; di layar mobil menunggu lalu lewat bergantian, tidak macet selamanya > 10 s
  - **Playwright:** yes (tangkapan layar), sisanya node
  - **Diterima dengan batas (pemilik 2026-12-09 13:15, Task 4 opsi 1, `433dcb2`):** siklus R33 tanpa pemenang dan kunci ikut-mobil menyisakan 3 mobil diam > 60 s pada seed 8 (probe tanpa despawn). Di sesi nyata Task 5 membuang mobil macet di luar pandangan (QA T5: macet 3 → 0); R26 membaca "tidak macet selamanya" sebagai lalu lintas tetap lewat.

- [ ] `MUST` **Berhenti untuk pemain**: Mobil AI yang mendekati pemain dari belakang atau dari depan (pemain melawan arah) berhenti sebelum menabrak
  - **Verify:** Parkir pemain di tengah jalan yang dilalui AI; tunggu mobil datang
  - **Expected:** mobil berhenti dengan jarak ≥ 4 m dari pusat pemain; tidak ada tabrakan
  - **Playwright:** yes

- [ ] `MUST` **Muncul/hilang tak terlihat**: Mobil tidak muncul atau hilang di depan mata pemain
  - **Verify:** 60 s; catat tiap mobil baru (id baru) dan tiap mobil yang hilang dengan posisi relatif terhadap kamera
  - **Expected:** tidak ada yang muncul/hilang dalam ±60° arah kamera dan < 250 m
  - **Playwright:** yes

- [ ] `MUST` **AI berdiri di aspal di lereng**: Mobil AI tidak melayang atau tenggelam di tanjakan Dago
  - **Verify:** tiap mobil, bandingkan `y` dengan `heightAt(x, z) + contactLift`; tangkapan layar dari kursi di jalan menanjak dengan AI
  - **Expected:** selisih ≤ 0,1 m; badan mobil miring mengikuti tanjakan
  - **Playwright:** yes

- [ ] `MUST` **Kepadatan dari menu**: Pemain bisa memilih Lalu lintas Mati / Sedang / Ramai di menu peta, dan pilihan diingat
  - **Verify:** pilih Ramai → Mulai; kembali ke menu → pilih Mati → Mulai; muat ulang halaman
  - **Expected:** Ramai = 12 mobil, Mati = 0; sesudah muat ulang pilihan terakhir masih terpilih
  - **Playwright:** yes

- [ ] `MUST` **Bundaran tidak berubah**: Menu bundaran dan skenario bundaran tetap memakai lalu lintas lama
  - **Verify:** menu idle: `__sim.traffic.cars.length`; mulai skenario "Bundaran ramai"; `tests/scenario.test.js`
  - **Expected:** menu 8 mobil, skenario 16; uji skenario hijau
  - **Playwright:** yes

- [ ] `SHOULD` **Sein AI**: Mobil AI menyalakan sein sebelum belok tajam
  - **Verify:** `topView` di simpang; amati `lamps.left/right` mobil yang berbelok
  - **Expected:** sein menyala ±30 m sebelum belok > 30°
  - **Playwright:** yes

- [ ] `MUST` **Petak dimuat/dibuang tidak merusak**: Menyetir 1 km lurus melewati beberapa batas petak tidak menghasilkan galat
  - **Verify:** setir otomatis (atau teleport bertahap) 1 km; baca console
  - **Expected:** nol page error; mobil AI tetap ≥ 1 sepanjang jalan; tidak ada mobil di petak kosong
  - **Playwright:** yes

- [ ] `MUST` **Pengaturan rusak**: `mapTraffic` tidak valid di localStorage jatuh ke Sedang
  - **Verify:** set `localStorage` settings dengan `mapTraffic: "abc"`, muat ulang, Mulai
  - **Expected:** 8 mobil, select menampilkan Sedang
  - **Playwright:** yes

---

### Sprint B: Jalan rata melintang dan peringatan layar sempit

**Tasks covered:** Task 7 (Task 8 dikeluarkan dari sprint oleh pemilik 2026-12-08, ruling R20; R42 menjadi sprint sendiri)

**Behaviors:**

- [ ] ~~`MUST`~~ `DIKELUARKAN (R20)` **R42 mobil tidak miring di jalan lurus**: Di jalan lurus Djuanda yang melintang di lereng, mobil pemain tidak miring
  - **Verify:** letakkan mobil di titik miring terbesar Task 0 (garis dasar 10,06°), baca `__sim.car.roll`
  - **Expected:** |roll| < 2°
  - **Playwright:** yes

- [ ] ~~`MUST`~~ `DIKELUARKAN (R20)` **R42 aspal digambar rata, roda di permukaan**: Aspal yang terlihat rata melintang; roda tidak tenggelam/melayang; tanah tidak menembus aspal
  - **Verify:** tangkapan layar kursi dan `topView` dekat di Djuanda sebelum/sesudah; uji `tests/road-surface.test.js`
  - **Expected:** tidak ada tanah menembus aspal; selisih aspal vs `heightAt + ASPHALT_LIFT` ≤ 3 cm (uji)
  - **Playwright:** yes

- [ ] ~~`MUST`~~ `DIKELUARKAN (R20)` **R42 tidak merusak simpang dan sambungan**: Simpang sprint 2 dan sambungan antarpetak tetap rapi
  - **Verify:** `tests/smoke-peta-nyata-2.mjs` + tangkapan layar simpang Dago
  - **Expected:** 20/20 cek lulus; tidak ada celah/baji baru
  - **Playwright:** yes

- [ ] `MUST` **W1 peringatan muat**: Di 375×667, dengan rem tangan terkunci, peringatan tidak menutupi dasbor maupun minimap
  - **Verify:** viewport 375×667, Mulai Dago (rem tangan terkunci), injak gas sampai peringatan muncul; ukur kotak `#warn`, `#dash`, `#minimap`
  - **Expected:** tumpang 0 px; teks ≤ 2 baris; di 1280×800 ukuran huruf `#warn` sama seperti sebelum sprint
  - **Playwright:** yes

---

### Gerbang akhir

- [ ] `MUST` **Suite hijau**: `npm test`, suite `app` kemudipeta, `tests/smoke-peta-nyata.mjs`, `tests/smoke-peta-nyata-2.mjs`, `tests/smoke-peta-nyata-3.mjs`
  - **Expected:** semua lulus
  - **Playwright:** smoke yes
- [ ] `MUST` **Gerbang FPS Windows pemilik** pada Ramai
  - **Verify:** pemilik menyetir Dago dengan G29 di PC Windows
  - **Expected:** pemilik melapor lulus; tanpa laporan → tag `peta-nyata-3-code-complete` saja
  - **Playwright:** no

## Cakupan spec

| Spec | Perilaku |
|------|----------|
| §2 tujuan 1, §5.5 | AI muncul; muncul/hilang tak terlihat; petak dimuat/dibuang |
| §2 tujuan 2, §5.4 | AI mengikuti jalan di lajur kiri |
| §2 tujuan 3, §5.1 | Oneway dihormati |
| §2 tujuan 4, §5.3 | Memberi jalan; tidak saling tembus |
| §2 tujuan 5, §5.2 | Berhenti untuk pemain |
| §2 tujuan 7, §5.7 | Kepadatan dari menu; pengaturan rusak |
| §2 tujuan 8, §5.6 | R42 tiga perilaku |
| §2 tujuan 9, §5.8 | W1 |
| §2 anti-tujuan | Bundaran tidak berubah; AI di aspal di lereng; gerbang FPS |
| §7 | Gerbang akhir |
