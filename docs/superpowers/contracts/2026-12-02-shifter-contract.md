# Input Multi-Perangkat dan Shifter Sprint Contract

**Plan:** `docs/superpowers/plans/2026-12-02-shifter.md`
**Spec:** `docs/superpowers/specs/2026-12-02-shifter-design.md`
**Date:** 2026-12-02

Cara verifikasi di browser:
- Server `http://localhost:8765` (`ccd start sk-dev python3 -m http.server 8765 --bind 127.0.0.1`).
- Playwright Chrome headless dengan `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.
- Gamepad tiruan disuntik lewat `addInitScript` (`.superpowers/sdd/shifter/fake-pads.js`):
  - **G29** `G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)`, 10 axis, 25 tombol;
  - **A7** `A7 Gear Shift (Vendor: 11ff Product: b772)`, 2 axis bernilai 0, 10 tombol.
- Tata letak tombol A7 (dari `HANDOFF.md` §4): 0–5 = gigi 1–6, 7 = R, 8 = P, 9 = Low/Hi.
- Kopling disimulasikan lewat `window.__sim.input.override = { clutch }`.

---

### Sprint 1: Modul murni (Node)

**Tasks covered:** Task 1, 2

- [ ] `MUST` **Migrasi mapping lama**: mapping `.v1` (lengkap atau hanya `steer`) dipindah ke `.v2` tanpa kehilangan peran setir/pedal/tombol, dan `.v1` tidak dihapus
  - **Verify:** `node --test tests/mapping.test.js`
  - **Expected:** semua lulus. Kunci tombol yang hilang tetap hilang, dan `needsGearButtonsHint()` sama seperti sebelum migrasi
  - **Playwright:** no
- [ ] `MUST` **Cari perangkat lewat nama**: gamepad dicari lewat `id`, tidak lewat urutan slot. Shifter tidak pernah dipilih sebagai setir kalau dikecualikan
  - **Verify:** `node --test tests/devices.test.js`
  - **Expected:** semua lulus
  - **Playwright:** no
- [ ] `MUST` **Posisi tuas tiga mode**: tombol, keyboard (ditahan dan momentary), dan grid analog menghasilkan gigi yang benar, atau netral
  - **Verify:** `node --test tests/shifter.test.js`
  - **Expected:** semua lulus, termasuk tombol 9 diabaikan dan R menang saat tombol 5 dan 7 menyala
  - **Playwright:** no
- [ ] `MUST` **Aturan tuas**: tanpa kopling → gigi jadi N dan terblokir. Menginjak kopling sambil tuas diam tidak memasukkan gigi. Tuas ke netral melepas blokir. Gigi ke gigi langsung tanpa kopling → N
  - **Verify:** test yang sama
  - **Expected:** semua baris tabel spec §7.4 lulus
  - **Playwright:** no
- [ ] `MUST` **Tidak ada regresi**: 179 test lama tetap lulus
  - **Verify:** `npm test`
  - **Expected:** `# fail 0`
  - **Playwright:** no

---

### Sprint 2: Input dan wizard (Node)

**Tasks covered:** Task 3, 4

- [ ] `MUST` **G29 dan shifter bersamaan**: setir dan pedal dibaca dari G29, sementara tuas dan rem tangan dibaca dari A7, apa pun urutan slotnya
  - **Verify:** `node --test tests/input.test.js`
  - **Expected:** tombol 2 A7 → `lever 3`, tombol 8 → `handbrake true`, setir G29 terbaca dengan A7 di slot 0
  - **Playwright:** no
- [ ] `MUST` **Pemain tanpa shifter tidak berubah**: tanpa shifter terpetakan, gigi keyboard, paddle, kopling, dan pedal berperilaku sama seperti sebelumnya
  - **Verify:** test lama dan test baru di `tests/input.test.js`
  - **Expected:** lulus, `state.lever === undefined`
  - **Playwright:** no
- [ ] `MUST` **G29 tercabut**: setir/pedal jatuh ke keyboard tanpa error, dan A7 tidak dibaca sebagai setir
  - **Verify:** test yang sama
  - **Expected:** `source === 'keyboard'`
  - **Playwright:** no
- [ ] `MUST` **Shifter tercabut**: posisi tuas jadi netral
  - **Verify:** test yang sama
  - **Expected:** `lever === null`, `shifterConnected === false`
  - **Playwright:** no
- [ ] `MUST` **Wizard shifter mode tombol**: wizard merekam gigi 1–6, R, dan rem tangan dari A7 tiruan, mengabaikan Low/Hi yang terkunci, dan menolak tombol yang sudah dipakai gigi lain
  - **Verify:** `node --test tests/shifter-calib.test.js`
  - **Expected:** `gears {'1':0,…,'6':5,'R':7}`, `handbrake` index 8, tidak ada index 9
  - **Playwright:** no
- [ ] `MUST` **Wizard mode keyboard dan grid**: shifter keyboard (ditahan dan momentary) dan shifter analog terekam
  - **Verify:** test yang sama
  - **Expected:** mode dan `momentary` benar; grid punya axis X/Y dan `radius > 0`
  - **Playwright:** no
- [ ] `MUST` **Wizard setir multi-perangkat**: wizard setir menyimpan `id` G29 per peran, mengabaikan tombol yang dipakai shifter, dan tidak menghapus mapping shifter
  - **Verify:** `node --test tests/input.test.js`
  - **Expected:** lulus
  - **Playwright:** no
- [ ] `SHOULD` **Tombol keyboard shifter tidak bentrok**: kode keyboard yang dipakai shifter tidak lagi menjalankan fungsi lamanya
  - **Verify:** test yang sama (Q sebagai gigi 1 tidak menyalakan sein)
  - **Expected:** lulus
  - **Playwright:** no
- [ ] `SHOULD` **Batal tidak merusak**: Batal di tengah wizard shifter tidak mengubah mapping tersimpan
  - **Verify:** `node --test tests/shifter-calib.test.js`
  - **Expected:** lulus
  - **Playwright:** no

---

### Sprint 3: Menu, game, dan integrasi (browser)

**Tasks covered:** Task 5, 6

- [ ] `MUST` **Panel dua perangkat**: dengan G29 dan A7 tiruan terhubung, panel "Setir & pedal" menampilkan dua blok, G29 dengan perannya dan A7 dengan "tuas: netral"
  - **Verify:** buka `http://localhost:8765` dengan gamepad tiruan, lihat menu
  - **Expected:** dua blok terlihat, dan nama kedua perangkat tampil
  - **Playwright:** yes
- [ ] `MUST` **Posisi tuas di panel**: menyalakan tombol 2 di A7 mengubah baris tuas jadi 3, dan mematikannya kembali ke netral
  - **Verify:** `__setBtn(a7, 2, true)` lalu `false`
  - **Expected:** teks tuas berubah dalam satu frame
  - **Playwright:** yes
- [ ] `MUST` **Wizard shifter dari menu**: klik "Kalibrasi shifter", ikuti langkah dengan tombol A7 tiruan, lalu selesai
  - **Verify:** klik tombol sungguhan; tiap langkah nyalakan dan matikan tombol yang sesuai; klik Lewati di langkah rem tangan atau tekan tombol 8
  - **Expected:** judul "Kalibrasi shifter n/9", lalu toast "Kalibrasi shifter tersimpan" dan overlay tertutup
  - **Playwright:** yes
- [ ] `MUST` **Gigi dari tuas dengan kopling**: di skenario, kopling 1, tuas ke 1 → HUD `#gear` = 1; tuas ke netral → N
  - **Verify:** mulai skenario dari kartu menu, set `override.clutch = 1`, nyalakan tombol 0, lalu matikan
  - **Expected:** `#gear` 1 lalu N
  - **Playwright:** yes
- [ ] `MUST` **Tanpa kopling → netral dulu**: kopling 0, tuas ke 3 → `#gear` N dan `#warn` "Tuas ke netral, injak kopling, masukkan lagi". Kopling lalu diinjak dengan tuas tetap di 3 → masih N. Tuas ke netral, lalu ke 3 dengan kopling → 3
  - **Verify:** urutan di atas lewat `__setBtn` dan `override`
  - **Expected:** sesuai urutan, tanpa `pageerror`
  - **Playwright:** yes
- [ ] `MUST` **Rem tangan dari posisi P**: tombol 8 aktif → mobil tidak bergerak walau gas diinjak di gigi 1; dilepas → bergerak
  - **Verify:** di Latihan tanjakan atau jalan datar, gigi 1, gas lewat override, nyalakan/matikan tombol 8
  - **Expected:** `__sim.car.v` ≈ 0 saat aktif, > 0 sesudah dilepas
  - **Playwright:** yes
- [ ] `MUST` **Tuas di gigi saat reset**: tuas di 2 lalu Backspace (reset) → `#gear` N plus peringatan netral, tanpa peringatan grind
  - **Verify:** nyalakan tombol 1, tekan Backspace
  - **Expected:** N, teks netral
  - **Playwright:** yes
- [ ] `MUST` **Mapping bertahan dan migrasi**: (a) sesudah wizard, reload → shifter masih terpetakan. (b) halaman dibuka dengan hanya `.v1` lama di `localStorage` → panel menampilkan peran G29 tanpa kalibrasi ulang
  - **Verify:** reload; dan muat dengan `localStorage` berisi `.v1` saja
  - **Expected:** (a) baris tuas aktif sesudah reload; (b) label peran setir/gas/rem tampil, dan `.v2` terisi
  - **Playwright:** yes
- [ ] `MUST` **Keyboard tetap jalan**: tanpa gamepad tiruan, tombol 1–6/N/R, Shift, dan Spasi berfungsi seperti sebelumnya
  - **Verify:** muat tanpa `addInitScript`, mulai skenario, tekan Shift+1
  - **Expected:** `#gear` 1, tanpa `pageerror`
  - **Playwright:** yes
- [ ] `MUST` **Tanpa data A7 di kode**: tidak ada `id` atau indeks A7 di `src/`
  - **Verify:** `grep -rn -E "11ff|b772|A7 Gear" src/`
  - **Expected:** kosong
  - **Playwright:** no
- [ ] `SHOULD` **Shifter belum dikalibrasi / tidak terhubung**: tanpa mapping shifter, panel menampilkan "Shifter belum dikalibrasi. Hubungkan shifter lalu klik Kalibrasi shifter." Kalau mapping ada tapi A7 dicabut, blok berstatus biasa "tidak terhubung"
  - **Verify:** muat tanpa mapping; lalu hapus A7 dari `__pads`
  - **Expected:** teks sesuai
  - **Playwright:** yes
- [ ] `SHOULD` **Reset mapping mengosongkan shifter**: klik "Reset mapping" → baris shifter kembali ke "belum dikalibrasi"
  - **Verify:** klik tombol
  - **Expected:** teks berubah, dan `.v1`/`.v2` terhapus
  - **Playwright:** yes
- [ ] `SHOULD` **Pesan wizard terbaca pembaca layar**: `#calibMsg` punya `aria-live="polite"`
  - **Verify:** periksa atribut
  - **Expected:** ada
  - **Playwright:** yes
- [ ] `NICE` **Shifter asli di Windows**: wizard merekam A7 sungguhan, tuas mengganti gigi, aturan netral terasa wajar, celah netral tertangkap, dan posisi P serta Low/Hi dicatat (tetap atau kembali sendiri)
  - **Verify:** pemilik mencoba di PC Windows (`http://localhost:8765`)
  - **Expected:** penilaian pemilik, dicatat di `HANDOFF.md` §4
  - **Playwright:** no

---

## Cakupan spec

| Spec | Perilaku |
|---|---|
| §2.1 semua gamepad, per peran, lewat `id` | Cari perangkat lewat nama, G29 dan shifter bersamaan, Panel dua perangkat |
| §2.2 tiga mode gigi | Posisi tuas tiga mode, Wizard mode keyboard dan grid |
| §2.3 aturan tuas | Aturan tuas, Tanpa kopling → netral dulu |
| §2.4 rem tangan P, Spasi tetap | G29 dan shifter bersamaan, Rem tangan dari posisi P, Keyboard tetap jalan |
| §2.5 wizard terpisah | Wizard shifter mode tombol, Wizard shifter dari menu |
| §2.6 panel menu | Panel dua perangkat, Posisi tuas di panel, Shifter belum dikalibrasi |
| §2.7 migrasi `.v1` | Migrasi mapping lama, Mapping bertahan dan migrasi |
| §3 tanpa preset A7 | Tanpa data A7 di kode |
| §4 pemain tanpa shifter tidak berubah | Pemain tanpa shifter tidak berubah, Keyboard tetap jalan, Tidak ada regresi |
| §7.4 sinkron saat start/reset | Tuas di gigi saat reset |
| §7.5 tombol keyboard shifter | Tombol keyboard shifter tidak bentrok |
| §7.6 wizard setir multi-perangkat | Wizard setir multi-perangkat |
| §7.7 `aria-live` | Pesan wizard terbaca pembaca layar |
| §9 uji hardware | Shifter asli di Windows |
| §10 no. 2 perangkat tak terhubung | G29 tercabut, Shifter tercabut |
| §10 no. 3 R dan gigi 6 | Posisi tuas tiga mode |
| §10 no. 5 dua wizard | Wizard setir multi-perangkat, Reset mapping mengosongkan shifter |
