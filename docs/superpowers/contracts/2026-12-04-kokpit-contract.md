# Kontrak sprint: kokpit semi-realistis, sprint 1

**Plan:** `docs/superpowers/plans/2026-12-04-kokpit.md`
**Spec:** `docs/superpowers/specs/2026-12-04-kokpit-design.md`
**Date:** 2026-12-04

Ketentuan bersama semua perilaku Playwright:
- Server `http://localhost:8765`, ukuran jendela 1280×720.
- `Math.random` diberi seed (mulberry32, 42) lewat init script.
- Skenario dimulai dengan `__sim.startScenario(__sim.SCENARIOS.find(s => s.id === '<id>'))`.
- "Kiri pengemudi" = +x mobil, "kanan pengemudi" = −x mobil, "depan" = +z mobil (spec §7.1).
- "Probe" adalah probe keterlihatan dari Task 0 rencana; baseline-nya di `.superpowers/sdd/kokpit/baseline/visibility.json`.

---

### Sprint 1: kokpit bertekstur yang bergerak

**Tasks covered:** Task 0–9

**Behaviors:**

- [ ] `MUST` **M1 Kokpit dari aset**: Pemain duduk di kokpit model bertekstur, bukan balok.
  - **Verify:** Mulai `rb-left`, tunggu `view.ready`. Daftar semua mesh di bawah grup kokpit `__sim.view.player`, lalu ambil tangkapan layar.
  - **Expected:** Dasbor, binnacle, setir, pilar A, plafon, kap, panel pintu, konsol, dan rumah spion terlihat. Semua mesh kokpit, kecuali muka jarum dan jarum, punya `material.map` dan berasal dari berkas di `assets/cockpit/`. Tidak ada `BoxGeometry` di grup kokpit.
  - **Playwright:** yes

- [ ] `MUST` **M2 Setir mengikuti setir pemain**: Setir di layar berputar searah tangan pemain.
  - **Verify:** Jeda permainan. Set `__sim.car.wheelDeg = 90`, panggil `__sim.view.render` sekali, dan catat posisi dunia titik teratas lingkar setir. Ulangi dengan `−90` dan `0`.
  - **Expected:** Pada `+90`, titik teratas bergerak ke kanan pengemudi (−x). Pada `−90`, ke kiri (+x). Pada `0`, kembali ke posisi awal. Setir tidak bergeser dari kolomnya.
  - **Playwright:** yes

- [ ] `MUST` **M3 Jarum speedo**: Jarum speedo menunjukkan kecepatan dalam km/j.
  - **Verify:** Jeda permainan. Set kecepatan mobil ke 0, 100/3,6, dan 300/3,6 m/s, render sekali untuk tiap nilai, lalu ambil tangkapan layar close-up binnacle.
  - **Expected:** Jarum ada di tanda 0, lalu di tanda 100 (tengah sapuan), lalu berhenti di tanda 200 dan tidak melewatinya. Skala km/j saja, tanpa cincin mph (keputusan pemilik 2026-12-05, Ruling 26).
  - **Playwright:** yes

- [ ] `MUST` **M4 Jarum rpm**: Jarum rpm mengikuti putaran mesin.
  - **Verify:** Mulai `rb-left` dengan mesin idle, lalu ambil tangkapan layar binnacle. Jeda, set rpm 6500 dan 9000, render sekali untuk tiap nilai.
  - **Expected:** Saat idle, jarum dekat 0,8. Pada 6500, jarum di awal busur merah. Pada 9000, jarum berhenti di 8 dan tidak melewatinya.
  - **Playwright:** yes

- [ ] `MUST` **M5 Tuas mengikuti gigi**: Kenop tuas pindah ke posisi gigi yang dipilih, dalam pola H.
  - **Verify:** Override kopling 1, lalu tekan Digit1, Digit2, Digit5, KeyR, dan KeyN bergantian. Catat posisi dunia kenop 0,2 detik sesudah tiap tekan, dan sekali lagi di tengah perpindahan (sekitar 0,03 detik).
  - **Expected:**
    - Gigi 1: kenop di kiri pengemudi (+x) dan depan (+z).
    - Gigi 2: di kiri dan belakang.
    - Gigi 5: di kanan (−x) dan depan.
    - R: paling kanan dan belakang.
    - N: tegak di tengah.
    - Di tengah perpindahan, kenop ada di antara dua posisi, tidak melompat.
  - **Playwright:** yes

- [ ] `MUST` **M6 Pedal mengikuti injakan**: Ketiga pedal turun saat diinjak.
  - **Verify:** Lewat `__sim.input.override`, set `clutch`, `brake`, dan `throttle` ke 1 satu per satu (yang lain 0). Catat posisi bantalan tiap pedal. Lalu, tanpa override kopling dan dengan kopling otomatis, injak gas sampai mobil berangkat.
  - **Expected:** Pedal yang diinjak bergerak ke depan (+z) dan ke bawah, dan dua pedal lain diam. Dengan kopling otomatis, pedal kopling mengikuti `1 − engage`, sama dengan batang K di HUD.
  - **Playwright:** yes

- [ ] `MUST` **M7 Menoleh tetap bekerja**: Z dan C masih menoleh kiri dan kanan.
  - **Verify:** Di posisi awal `rb-left`, tahan Z selama 1 detik dan ambil tangkapan layar, lalu lakukan hal yang sama untuk C.
  - **Expected:** Pandangan menoleh ke kiri (Z) dan ke kanan (C) seperti sebelum sprint. Panel pintu dan pilar terlihat, tanpa lubang di model.
  - **Playwright:** yes

- [ ] `MUST` **M8 Menunduk dengan X**: Tahan X untuk melihat tuas dan pedal.
  - **Verify:** FOV 68. Tahan X selama 1 detik, ambil tangkapan layar, lepas X, lalu ambil tangkapan layar lagi sesudah 1 detik.
  - **Expected:** Saat X ditahan, kenop tuas dan bagian atas ketiga bantalan pedal terlihat. Sesudah dilepas, pandangan kembali seperti semula. Z atau C yang digabung X menghasilkan pandangan menunduk sambil menoleh.
  - **Playwright:** yes

- [ ] `MUST` **M9 Rambu dan give-way tetap terlihat**: Kokpit baru tidak menutup yang dulu terlihat.
  - **Verify:** Jalankan probe di posisi awal `hill` (`gradeSign-8`, `gradeSign-12`, `gradeSign-18`) dan `rb-left` (`giveWay-*` lengan start).
  - **Expected:** Nilai tiap objek ≥ baseline. Kalau rambu digeser (Task 4), rambu tetap 0,3 m dari tepi bahu dengan bagian bawah 2,3 m.
  - **Playwright:** yes

- [ ] `MUST` **M10 Gagal muat diberi tahu**: Kalau satu berkas kokpit gagal dimuat, pemain diberi tahu.
  - **Verify:** `page.route('**/assets/cockpit/wheel.glb', r => r.fulfill({ status: 404 }))`, muat ulang, lalu mulai `rb-left`.
  - **Expected:** Toast "Kokpit gagal dimuat: wheel.glb: …" muncul, `console.error` mencatat sebabnya, dan mobil tetap bisa dikemudikan.
  - **Playwright:** yes

- [ ] `MUST` **M11 Mulai sebelum kokpit siap**: Skenario yang dimulai sebelum aset selesai dimuat tetap berjalan.
  - **Verify:** Tunda semua glb 3 detik lewat `page.route`, muat ulang, lalu langsung mulai `rb-left` dan berkendara.
  - **Expected:** Tidak ada error di console. Kokpit muncul sesudah aset tiba, dengan setir, tuas, dan pedal langsung di pose yang benar.
  - **Playwright:** yes

- [ ] `MUST` **M12 Bayangan kabin**: Matahari tidak menerangi dasbor menembus atap.
  - **Verify:** Ambil tangkapan layar di posisi awal `rb-left` dan `hill` (area tanjakan, jauh dari titik asal dunia). Periksa juga bahwa `sun.shadow.camera` berpusat di dekat mobil pemain.
  - **Expected:** Sebagian dasbor dan panel tertutup bayangan atap atau pilar, tidak terang rata. Bayangan ada di kedua tempat.
  - **Playwright:** yes

- [ ] `MUST` **M13 Warna sesuai kartu**: Interior abu gelap, jok kain gelap, kap biru.
  - **Verify:** Lihat tangkapan layar M1, M7, dan M8.
  - **Expected:** Plastik interior abu gelap, jok kain gelap, dan kap biru `0x2b5fae` di bawah cahaya siang. Tidak ada logo atau emblem.
  - **Playwright:** yes

- [ ] `MUST` **M14 Tampilan disetujui pemilik**: Pemilik memilih tone mapping dan menyatakan dunia tidak lebih buruk.
  - **Verify:** Pemilik melihat paket `.superpowers/sdd/kokpit/gate/`: baseline vs `aces` vs `neutral` di posisi awal `rb-left` dan `hill`, ditambah Z, C, dan X.
  - **Expected:** Pemilik memilih satu tone mapping dan menyetujui tampilannya. Pilihan itu menjadi satu-satunya setelan, tanpa parameter `?tm`.
  - **Playwright:** no (gerbang pemilik)

- [ ] `MUST` **M15 Test tetap lulus**: Suite Node lulus.
  - **Verify:** `npm test`
  - **Expected:** 408 test lama dan test baru (`cockpit-pose`, `cockpit-assets`) lulus, dengan 0 gagal.
  - **Playwright:** no

- [ ] `MUST` **M16 Anggaran aset**: Kokpit tetap di dalam anggaran.
  - **Verify:** `node --test tests/cockpit-assets.test.js`, ditambah hitungan segitiga keenam glb (jumlah indeks / 3).
  - **Expected:** Keenam glb ditambah `layout.json` ≤ 40 MB, dan total ≤ 120.000 segitiga (dinaikkan dari 25 MB dan 50.000 oleh Ruling 13, keputusan pemilik 2026-12-04).
  - **Playwright:** no

- [ ] `MUST` **M17 FPS di PC Windows**: Permainan tetap mulus di PC pemilik.
  - **Verify:** Di Windows (RTX 4050, Chrome, `http://localhost:8765`), buka DevTools → Rendering → Frame Rendering Stats, lalu kendarai satu putaran `rb-busy`.
  - **Expected:** FPS ≥ 60 sepanjang putaran. Sampai ini lulus, fase berstatus `code-complete`.
  - **Playwright:** no (gerbang pemilik)

- [ ] `SHOULD` **S1 Tanpa lubang di FOV ekstrem**: Model tidak terpotong bidang dekat kamera.
  - **Verify:** FOV 50 dan 95, masing-masing dengan X ditahan, dan dengan X+Z.
  - **Expected:** Tidak ada lubang di plafon, visor, setir, atau pilar.
  - **Playwright:** yes

- [ ] `SHOULD` **S2 Angka jarum terbaca**: Angka speedo dan rpm terbaca dari kursi.
  - **Verify:** Tangkapan layar posisi awal `rb-left` di 1280×720, FOV 68.
  - **Expected:** Angka km/j dan rpm bisa dibaca di tangkapan layar tanpa zoom.
  - **Playwright:** yes

- [ ] `SHOULD` **S3 Console bersih saat berkendara**: Tidak ada error selama bermain.
  - **Verify:** Berkendara 60 detik di `rb-left` dan 60 detik di `hill`.
  - **Expected:** Nol error dan nol warning baru di console.
  - **Playwright:** yes

- [ ] `SHOULD` **S4 HANDOFF diperbarui**: Sesi berikutnya tahu berkas baru dan cara uji FPS.
  - **Verify:** Baca `HANDOFF.md`.
  - **Expected:**
    - Peta berkas memuat `src/cockpit-*.js`, `src/sky-env.js`, `assets/cockpit/`, dan `vendor/addons/`.
    - Daftar tombol memuat X.
    - Langkah uji FPS di Windows tertulis.
    - Lokasi proyek `.tcraft` yang tidak di-commit tercatat.
    - Jumlah test diperbarui.
    - Komentar `hills.js` yang usang dicatat kalau rambu digeser.
  - **Playwright:** no

- [ ] `NICE` **N1 Keausan wajar**: Tekstur punya keausan tipis, seperti kotoran di karpet dan kilap di grip setir.
  - **Verify:** Tangkapan layar M8 (menunduk) dan M1.
  - **Expected:** Permukaan tidak tampak seragam plastik baru.
  - **Playwright:** yes

## Cakupan spec

| Spec | Perilaku |
|---|---|
| §2 bagian kokpit dari aset | M1, M13 |
| §2 setir, jarum, tuas, pedal | M2, M3, M4, M5, M6 |
| §2 Z/C dan X | M7, M8, S1 |
| §2 renderer, bayangan, warna dunia | M12, M14 |
| §2 dan §4 pandangan ke jalan | M9 |
| §4 engsel salah | M2, M5, M6 |
| §4 FPS | M17 |
| §4 gagal muat tanpa pesan | M10, M11 |
| §5 anggaran | M16 |
| §7.5 muka jarum km/j | M3, M4, S2 |
| §8 test Node | M15 |
| §8 gerbang pemilik | M14, M17 |
