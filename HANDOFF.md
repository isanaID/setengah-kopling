# HANDOFF: Setengah Kopling (simulator belajar nyetir manual)

Dokumen ini untuk Claude Code yang melanjutkan proyek ini. Baca seluruhnya sebelum mengubah kode. Isinya: tujuan produk, status kode, apa yang sudah dan belum terverifikasi, lalu urutan pekerjaan berikutnya beserta kriteria selesainya.

## 1. Tujuan produk

- **Nama kerja:** Setengah Kopling. Sejak 2026-12-01 folder, judul halaman, README, dan kunci `localStorage` sudah memakai nama ini (dulu `leftlane-g29`).
- **Apa:** simulator belajar mengemudi **mobil manual (kopling)** yang berjalan di browser. Mode matic mungkin ditambahkan nanti, tapi fokus sekarang manual.
- **Pengguna:** orang Indonesia yang belajar nyetir. Ini asumsi yang belum dikonfirmasi pemilik. Jalan Indonesia: lajur kiri, setir kanan.
- **Hardware pemilik:** Logitech G29 (setir dan 3 pedal, termasuk kopling) ditambah **shifter USB merek lain** (bukan Driving Force Shifter G29) yang dicolok langsung ke komputer. Mode kerja shifter belum diketahui, lihat bagian 4.
- **Tempat uji hardware (2026-12-01):** G29 dan shifter dicolok ke **PC Windows** pemilik, bukan Mac. Kode dikembangkan dan disajikan dari Mac, lalu dibuka di Chrome Windows lewat LAN (lihat bagian 2).
- **Inti nilai produk:** melatih skill yang mahal dan menegangkan kalau dilatih di mobil sungguhan: titik gigit kopling, start tanjakan tanpa mundur atau mesin mati, merayap di kemacetan, parkir.

### Perubahan arah dari prototipe

Prototipe awal dibuat meniru leftlane.online: trainer untuk pengemudi lajur kanan yang menyetir di UK. Arahnya sekarang berubah menjadi belajar nyetir manual. Akibatnya:

- **Yang tetap berguna:** lajur kiri dan setir kanan (sesuai Indonesia), seluruh layer input G29, force feedback WebHID, wizard kalibrasi, lalu lintas AI, HUD dan minimap, kerangka skenario dan penguji.
- **Yang harus diganti atau dihapus:**
  - fokus penguji ke kebiasaan UK (arah putar bundaran, sein ala UK)
  - satuan mph
  - nama kota UK (Marlow, Henley, dll.)
  - ~~transmisi otomatis palsu~~ (selesai 2026-12-01, diganti drivetrain manual, lihat Langkah 2)
  - ~~copy "LeftLane"~~ (selesai 2026-12-01)

## 2. Menjalankan

```bash
bunx serve .        # atau: python3 -m http.server 8000
```

- Buka di **Chrome atau Edge desktop** lewat `http://localhost`. WebHID dan Gamepad API butuh secure context, dan `file://` tidak cukup. Safari dan Firefox tidak punya WebHID.
- Tidak ada build step. three.js r187 disertakan di `vendor/` (`three.module.js` mengimpor `three.core.js`) dan dipetakan lewat import map di `index.html`.
- Handle debug ada di `window.__sim`: `{ car, traffic, input, ffb, startScenario, SCENARIOS, exam }`.

### Kerja langsung di PC Windows (sejak 2026-12-02)

Sejak 2026-12-02 pemilik melanjutkan di PC Windows tempat G29 terpasang. Repo di-clone di sana dan disajikan dari `http://localhost:8765`, yang dianggap secure context, jadi WebHID jalan tanpa flag. Langkah persiapannya ada di `docs/handoffs/2026-12-02-windows-handoff.md`. Server LAN dari Mac (`sk-lan`) sudah dihentikan. Cara LAN di bawah tetap berlaku kalau kelak kode disajikan dari Mac lagi.

### Uji hardware dari PC Windows lewat LAN

- Di Mac: `python3 -m http.server 8765 --bind 0.0.0.0` dari folder proyek. Port 8000 di Mac sudah dipakai aplikasi lain.
- Alamat `http://<ip-mac>:8765` bukan secure context, jadi `navigator.hid` tidak ada dan menu menampilkan "WebHID tidak tersedia di browser ini". Gamepad API tetap ada. Diukur 2026-12-01 dengan Chrome dan Edge headless di Mac, memakai halaman probe:
  - via `localhost`: `secure=true hid=true`
  - via IP LAN tanpa flag: `secure=false hid=false`
  - via IP LAN dengan flag: `secure=true hid=true`
- Cara 1, flag per browser: buka `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, atau `edge://flags/#unsafely-treat-insecure-origin-as-secure` di Edge (flag-nya terpisah). Isi persis `http://<ip-mac>:8765`, pilih Enabled, lalu Relaunch. Cek dengan `isSecureContext` di Console: harus `true`.
- Cara 2, tanpa flag: di PC Windows, jalankan sekali di CMD admin `netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=8765 connectaddress=<ip-mac> connectport=8765`, lalu buka `http://127.0.0.1:8765`. Alamat loopback selalu dianggap secure context. Cara ini belum dicoba di Windows.
- IP Mac per 2026-12-01: `192.168.110.21` (Wi-Fi, bisa berubah karena DHCP). Kalau berubah, flag di Chrome Windows ikut diganti.
- `localStorage` (kalibrasi, pengaturan) tersimpan di Chrome Windows per origin. Ganti IP atau port berarti kalibrasi mulai dari kosong.

## 3. Peta kode

| File | Isi | Catatan |
|---|---|---|
| `index.html` | Kerangka UI: menu, kalibrasi, hasil, HUD | Judul sudah "Setengah Kopling" |
| `src/style.css` | Gaya UI | |
| `src/main.js` | Loop utama, wiring menu, HUD, minimap, audio, tabrakan, rev LED | RPM, LED, dan suara memakai rpm dari drivetrain. Event drivetrain jadi peringatan (`showDrivetrainEvents`) dan banner MESIN MATI |
| `src/world.js` | Geometri bundaran 4 lengan, `roadQuery()`, jalur AI `buildPath()`, pembangunan scene | Bundaran datar (y = 0) ditambah area latihan tanjakan di tenggara, pusatnya (150, 150). `roadQuery()` memanggil `hillQuery()` dan mengembalikan zona `hill`, `hill-verge`, `hill-grass` |
| `src/car.js` | Mesh mobil, kokpit setir kanan, `PlayerCar` (model sepeda kinematik dengan batas grip) | Kecepatan memanjang (`v`) dimiliki `Drivetrain`; `PlayerCar.update()` memanggil `drivetrain.step()`. Pitch dan tinggi mobil dari `pitchAt()`/`heightAt()`, dan kemiringan jalan diteruskan ke drivetrain sebagai `slope` |
| `src/drivetrain.js` | Mesin, kopling slip/kunci, gigi N/1–6/R, mesin mati, rem, sub-step 1/240 s | Modul murni tanpa DOM. `PARAMS` berisi semua konstanta. Event: `grind`, `stall`, `started`, `startRefused` |
| `src/hills.js` | Model tinggi area latihan tanjakan: `heightAt()`, `hillQuery()`, `pitchAt()`, konstanta `HILL` dan `HILL_START` | Modul murni tanpa DOM dan tanpa three.js, diuji di Node. Tiga lajur 8%, 12%, 18% |
| `src/engine-curve.js` | Kurva torsi `torqueAt(rpm)` | Plateau lemah di 450–560 rpm supaya mesin bisa mati |
| `src/auto-clutch.js` | Kopling otomatis (pedal virtual) saat pedal kopling tidak dikalibrasi | Dipakai kalau `input.clutch === null` |
| `src/traffic.js` | AI: ikut jalur, beri jalan di garis give-way, jaga jarak, sein | |
| `src/input.js` | Keyboard dan Gamepad API, mapping di `localStorage`, `Calibrator` | Hanya membaca **satu** gamepad. Gigi: tombol 1–6/N/R, Shift = kopling, I = start; tombol G29 opsional `gearUp`/`gearDown`/`start` dari kalibrasi |
| `tests/*.test.js` | Test unit Node (154 test) untuk drivetrain, input, dan tanjakan. File baru: `tests/hills.test.js`, `tests/drivetrain-slope.test.js` | Jalankan `npm test` atau `node --test "tests/*.test.js"` (Node 22 ke atas; bentuk `node --test tests/` gagal di Node 22). Pakai kutip ganda: cmd.exe di Windows tidak membuang kutip tunggal, sehingga node mencari nama berkas yang memuat kutip, menemukan 0 test, dan tetap keluar dengan kode 0 |
| `src/ffb.js` | Protokol FFB G29 via WebHID, `computeForce()` | |
| `src/scenario.js` | `SCENARIOS`, `Examiner` (penilaian), `startPose()` | Masih skenario bundaran UK, ditambah skenario `hill` (Latihan tanjakan, mulai dari `HILL_START`). Di skenario ini `Examiner` hanya mencatat tabrakan |

Konvensi koordinat (penting, dipakai di semua file):
- x = timur, z = selatan, y = atas.
- Heading `h`: arah maju = `(sin h, cos h)` pada bidang (x, z). Menambah `h` = belok **kiri**.
- `leftOf(f) = (f.z, -f.x)`.
- Sudut cincin bundaran `a`: titik = `(r cos a, r sin a)`. Arah putar lajur kiri = `a` bertambah.
- Di frame lokal mobil, depan = +z dan kiri = +x. Pengemudi duduk di x = -0.38 (kanan).
- `input.steer` bernilai -1..1, positif = kanan. Sudut setir = `steer * range / 2` derajat. Rasio kemudi 15:1.

Kunci `localStorage`: `setengah-kopling.mapping.v1` (mapping input) dan `setengah-kopling.settings.v1` (pengaturan). `migrateKey()` di `src/input.js` memindahkan isi kunci lama `leftlane-g29.*` sekali saat halaman dimuat, jadi kalibrasi lama tidak hilang. Kalau bentuk mapping berubah (misalnya Langkah 1), naikkan versinya ke `.v2` dan tulis migrasi dari `.v1`.

## 4. Status verifikasi

### Sudah diuji (Chrome headless, SwiftShader)
- Halaman termuat tanpa error JS, scene dan HUD tampil.
- Penguji mendeteksi rute benar tanpa sein (memberi kesalahan sein) dan memutar berlawanan arah.
- AI: 16 mobil selama 120 detik simulasi, tidak ada yang tumpang tindih, semua sampai tujuan, waktu tunggu terlama 6,7 detik.
- Migrasi kunci `localStorage` (2026-12-01, Playwright): pengaturan dan mapping lama pindah utuh ke kunci baru, kunci lama terhapus.
- Kopling manual (2026-12-01): 100/100 test Node lulus, dan semua 17 perilaku MUST di `docs/superpowers/contracts/2026-12-01-kopling-contract.md` lulus di Playwright (pedal disimulasikan lewat `window.__sim.input.override`). Rasa kopling di G29 asli **belum** diuji.
- Latihan tanjakan (Langkah 3, 2026-12-02): 139/139 test Node lulus (154/154 sesudah perbaikan di PR #3). QA akhir di browser (Playwright) 2026-12-02: 18/18 perilaku kontrak lulus, termasuk start tanjakan lewat klik menu sungguhan. Rasa menahan di tanjakan dengan pedal G29 asli belum diuji.

### Diuji di G29 asli (2026-12-02, PC Windows, Chrome, `http://localhost:8765`)
- `isSecureContext` dan `!!navigator.hid` sama-sama `true` tanpa flag.
- "Hubungkan G29" lewat WebHID berhasil dengan G HUB ditutup. PID `c24f` (mode native).
- Laporan output (constant force `11 08 xx 80 ...` dan LED) diterima perangkat: tombol "Tes" menggerakkan setir.
- **Arah FFB benar** dengan default: "Balik arah FFB" tidak perlu dicentang.
- Wizard kalibrasi selesai. **Arah setir benar** dengan default: "Balik arah setir" tidak perlu dicentang.
- **FFB terasa agak lemah, bahkan di slider 100%.** Penyebabnya di `computeForce()`: tarikan ke tengah sebanding linear dengan `steer` (±450°), jadi di 30° setir gayanya cuma ~4% dari maksimal. Usulan perbaikan: kurva yang naik cepat di sudut kecil, plus default slider 100%.

### Belum pernah diuji dengan hardware
- Rasa kopling dan tanjakan dengan pedal G29.
- Shifter di dalam game (menunggu Langkah 1).

Riwayat, sebelum uji 2026-12-02:

- **Arah tanda FFB:** constant force `11 08 xx 80 00 00 00` dengan `xx = 0x80 - level`. Kalau terbalik, ada toggle "Balik arah FFB" di menu, tapi defaultnya sebaiknya dikoreksi setelah dicoba.
- **Mapping awal:** steer a0, gas a2, rem a5, kopling a1 adalah tebakan dari laporan umum di internet. Wizard kalibrasi dibuat justru karena mapping ini berbeda antar OS, browser, dan posisi saklar PS3/PS4.
- **Laporan output tanpa report ID:** `sendReport(reportId, 7 byte)` mengambil `reportId` dari `collections[].outputReports[0]`, fallback 0.
- **Ganti mode:** kalau PID-nya `0xc294` (mode kompatibilitas), kode mengirim `f8 0a ...` lalu `f8 09 05 01 01 00 00`. Perintah ini diambil dari driver Linux `hid-lg4ff` dan belum dicoba.
- **Logitech G HUB (macOS dan Windows):** G HUB mungkin memegang perangkat dan membuat WebHID bentrok. Tutup G HUB saat menguji.
- **Pedal:** di beberapa browser, pedal G29 terbaca `0` sampai diinjak pertama kali. Ada penanganannya di `Input.pedal()` dan `Calibrator.confirm()`.

### Shifter pihak ketiga: terukur 2026-12-02 di PC Windows (Chrome)
Hasil snippet di bawah dengan shifter dan G29 terpasang:
- G29 terbaca `G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)`, 10 axis, 25 tombol. PID `c24f` = mode native, jadi perintah ganti mode untuk `0xc294` kemungkinan tidak terpakai.
- Shifter terbaca sebagai gamepad kedua: `A7 Gear Shift (Vendor: 11ff Product: b772)`, 2 axis, 10 tombol. **Mode game controller.** Kedua axis tetap `0.00`, tidak dipakai.
- Tombol aktif selama tuas ada di posisi gigi itu. Saat tuas di netral, tidak ada tombol yang aktif. Jadi netral bisa dibaca langsung dari shifter.

| Posisi | Tombol |
|---|---|
| 1 / 2 / 3 / 4 / 5 / 6 | 0 / 1 / 2 / 3 / 4 / 5 |
| R (tuas ditekan ke bawah, lalu ke posisi 6) | 7 |
| P (rem tangan) | 8 |
| Low/Hi | 9 |
| netral | tidak ada |

Tombol 6 tidak muncul. Karena shifter punya 6 gigi maju, drivetrain diberi gigi 6 (rasio 0,68, overdrive) di branch `feat/gigi-6`. Tombol 8 bisa dipakai untuk rem tangan di Langkah 1. Belum dicek apakah P dan Low/Hi berupa saklar yang tetap di posisinya atau tombol yang kembali sendiri.

Catatan asli sebelum pengukuran:

Kemungkinan cara kerjanya:
- **mode game controller:** tiap gigi satu tombol, paling umum
- **mode keyboard:** tiap gigi satu tombol keyboard
- **dua axis analog:** jarang

Langkah pertama: minta pemilik menjalankan ini di Console Chrome sambil memasukkan tiap gigi, termasuk R. Tekan tombol di setir dan shifter dulu supaya browser mendaftarkannya.

```js
setInterval(() => console.log(
  [...navigator.getGamepads()].filter(Boolean)
    .map(p => `${p.index} ${p.id} | tombol: ${p.buttons.map((b, i) => b.pressed ? i : null).filter(x => x !== null)} | axes: ${p.axes.map(a => a.toFixed(2))}`)
), 500);
```

Kalau tidak ada baris kedua dan memindah gigi mengetik karakter di editor teks, berarti shifter dalam mode keyboard.

## 5. Masalah yang sudah diketahui di kode

1. `findPad()` hanya memilih satu gamepad (G29 diutamakan), jadi shifter mode game controller tidak terbaca.
2. ~~Gigi palsu~~: selesai 2026-12-01, diganti `src/drivetrain.js`.
3. ~~Dunia datar, jadi skenario tanjakan belum mungkin.~~ Selesai 2026-12-02, ada area latihan tanjakan (`src/hills.js`).
4. `computeForce()` ad hoc: self-centring yang naik dengan kecepatan, damping saat diam, rumble, hentakan. Belum ada getaran mesin.
5. Logika pindah sumber input (`lastSource`) di `Input.poll()` kasar. Begitu gamepad dipakai sekali, input tetap "pad" kecuali tombol arah keyboard ditekan.
6. Tabrakan memakai tiga lingkaran per mobil, tanpa respons fisik yang benar.
7. Tidak ada spion. Menengok kiri dan kanan hanya lewat Z/C di keyboard.
8. `ffb.setForce()` dipanggil tiap frame. Sudah di-throttle (satu laporan dalam perjalanan, kirim ulang hanya kalau berubah atau setelah 250 ms), tapi belum diukur latensinya di hardware.
9. Test otomatis baru mencakup drivetrain dan input (`tests/`). Bagian lain (penguji, AI, HUD) masih diuji dengan skrip Playwright di luar repo (lihat bagian 8).
10. Server `python3 -m http.server` tidak mengirim `Cache-Control`. Setelah kode berubah, Chrome bisa memakai modul lama dan game membeku. Muat ulang dengan Ctrl+F5 (Windows) atau centang *Disable cache* di DevTools.

## 6. Urutan pekerjaan berikutnya

Kerjakan berurutan. Setiap langkah punya kriteria selesai.

### Langkah 1: Input multi-perangkat dan shifter
- Ganti `findPad()` menjadi registry semua gamepad. Mapping menyimpan `{ deviceId, index }` per peran (setir, gas, rem, kopling, gigi). Cocokkan perangkat lewat `gamepad.id`, karena `index` bisa berubah antar sesi.
- Tambah peran `gear` dengan tiga mode:
  - `buttons`: tombol → gigi
  - `keys`: `KeyboardEvent.code` → gigi
  - `axes`: grid X/Y → gigi
- Netral = tidak ada gigi aktif.
- Tambah langkah di wizard kalibrasi: "Masukkan gigi 1" sampai "gigi 5" dan "R". Rekam perangkat dan tombol mana pun yang berubah, dari gamepad mana saja atau dari keyboard.
- Fallback untuk yang tidak punya shifter: paddle G29 atau tombol keyboard untuk naik/turun gigi (sekuensial).
- **Selesai jika:** panel menu menampilkan setir dan pedal dari G29 serta gigi aktif dari shifter secara bersamaan, dan mapping bertahan setelah reload.

### Langkah 2: Model mesin, kopling, dan gigi (inti produk) — SELESAI 2026-12-01 (belum di-commit)
> Dikerjakan lebih dulu dari Langkah 1. Desain akhir dan perubahan modelnya ada di `docs/superpowers/specs/2026-12-01-kopling-design.md` (§10). Ganti gigi sementara lewat keyboard dan tombol G29 (`gearUp`/`gearDown`); shifter menyusul di Langkah 1. Teks di bawah adalah rencana awal, disimpan sebagai riwayat.

Buat modul baru `src/drivetrain.js` dan jalankan dengan fixed timestep sekitar 240 Hz (sub-step di dalam frame), supaya slip kopling stabil.

- **Mesin:** state `ωe` (rad/s). Torsi = `curve(rpm) * throttle - friksi(rpm)`. Ada pengatur idle sekitar 800 rpm. **Mesin mati** kalau rpm < sekitar 450 saat kopling terhubung. Mesin mati harus ditangani dengan jelas: mesin berhenti, ada indikator, dan perlu start ulang (tombol).
- **Kopling:** `engage = f(1 - pedalKopling)` dengan titik gigit yang bisa diatur (default sekitar 35 sampai 55% langkah pedal). Torsi kopling maksimum = `engage * Tc_max`. Kalau `ωe` berbeda dari `ωw * rasio`, kopling **slip** dan mentransfer `Tc_max * engage * sign(Δω)`. Kalau tidak, kopling **terkunci**.
- **Gigi:** 5 maju dan R. Nilai awal tipikal mobil kecil (perkiraan, sesuaikan dengan rasa): 1 = 3.5, 2 = 1.9, 3 = 1.3, 4 = 1.0, 5 = 0.8, R = 3.3, final drive 4.1, jari-jari ban 0.3 m, massa 1100 kg.
- **Kendaraan:** gaya dorong = torsi roda / jari-jari, dikurangi rem, drag, rolling resistance, dan `m * g * sin(kemiringan)`. Rem tangan sebagai gaya penahan.
- **Ganti gigi tanpa kopling:** gigi tidak masuk, plus event "gigi bergesekan" (dipakai untuk penilaian dan haptics).
- Ganti percepatan langsung di `PlayerCar.update()` dengan output drivetrain. Kinematika belok tetap memakai model sepeda yang ada.
- **Selesai jika:**
  - dari diam di gigi 1, melepas kopling cepat tanpa gas membuat mesin mati
  - melepas pelan sampai titik gigit membuat mobil merayap tanpa gas
  - pindah ke gigi 3 di kecepatan 10 km/j membuat mesin "ngempos" atau mati
  - RPM di HUD dan LED G29 mengikuti mesin sungguhan, bukan pita kecepatan

### Langkah 3: Tanjakan — SELESAI 2026-12-02 (PR #2, sudah di-merge; perbaikan dua temuan di PR #3)
> Desain akhir ada di `docs/superpowers/specs/2026-12-02-tanjakan-design.md` (§10, jendela setengah kopling terukur di §10.7). Hasilnya area latihan terpisah di (150, 150) dengan tiga tanjakan 8%, 12%, 18%, bukan satu lengan jalan. Teks di bawah adalah rencana awal, disimpan sebagai riwayat.

- Tambah ketinggian jalan. Cara paling sederhana: lengan jalan khusus atau area latihan terpisah dengan kemiringan sekitar 10 sampai 15%, dengan `heightAt(x, z)` dan `slopeAt()`.
- Kamera dan mesh mengikuti pitch. Gaya gravitasi masuk ke drivetrain.
- **Selesai jika:** di tanjakan, mobil mundur kalau rem dan rem tangan dilepas, dan bisa ditahan dengan setengah kopling ditambah gas.

### Temuan terbuka dari sprint tanjakan
- Jendela setengah kopling sempit di 18%: hanya 4 nilai pedal berurutan (p 0,57–0,60 pada gas 0,3). Di 8% ada 6 nilai, di 12% ada 5. Setel `PARAMS` sesudah uji G29, karena menurunkan `clutchMaxTorque` mengubah rasa kopling di jalan datar.
- ~~Mesin mati di gigi di tanjakan membuat mobil merayap naik pelan.~~ Diperbaiki 2026-12-02 (PR #3): mesin mati di gigi dengan kopling dilepas sekarang menahan mobil diam. Penyebabnya di spec tanjakan §9.
- ~~Peringatan "Mesin mati" terbawa ke skenario baru atau sesudah reset.~~ Diperbaiki 2026-12-02 di PR #3 (`clearWarn()` di `startScenario` dan di reset dalam skenario).
- Kosmetik:
  - celah 2 cm di tepi aspal
  - rumput tanggul memakai grid 1 m
  - segitiga rumput sebidang y = 0 (kemungkinan berkedip)
  - tiang rambu tidak punya tabrakan

### Langkah 4: Skenario belajar nyetir
Ganti `SCENARIOS` dan isi `Examiner` dengan skenario berikut (pertahankan kerangka hook `toast`, `warn`, dan `finish`):
1. **Jalan pertama:** gigi 1, lepas kopling, gigi 2, berhenti.
2. **Start tanjakan dengan rem tangan.**
3. **Merayap di kemacetan:** stop-and-go di belakang mobil AI.
4. **Parkir mundur ke slot.**
5. **Parkir paralel.**
6. **Putar balik.**
7. **Jalan bebas** dengan lalu lintas.

Metrik penilaian:
- jumlah mesin mati
- jarak mobil mundur di tanjakan
- total waktu setengah kopling yang berlebihan (keausan kampas)
- gigi bergesekan
- RPM terlalu tinggi saat start
- menabrak kerucut atau garis
- tabrakan

Hasil akhir: skor, daftar kesalahan dengan saran berbahasa Indonesia, dan satu "skill yang perlu dilatih". Ikuti pola `HABIT_TEXT`.

### Langkah 5: Haptics dan force feedback
- Getaran mesin di setir yang makin kuat saat rpm mendekati mati. Ini sinyal utama untuk belajar merasakan titik gigit.
- Hentakan saat gigi masuk, getaran saat gigi bergesekan, dan kejutan saat mesin mati.
- Pedal G29 pasif, tidak bisa diberi gaya. Semua umpan balik harus lewat setir, suara, dan visual.

### Langkah 6: Lokalisasi Indonesia
- Satuan km/j sebagai default.
- Nama tempat dan rambu bergaya Indonesia.
- Lalu lintas AI ditambah sepeda motor (paling relevan untuk pelajar di Indonesia).
- ~~Ganti semua copy "LeftLane", termasuk judul, kunci `localStorage` (dengan migrasi), dan teks UI.~~ Selesai 2026-12-01.

### Nanti
- mode matic
- spion (render-to-texture)
- suara mesin yang lebih baik
- tutorial dengan instruktur virtual
- penyimpanan progres jam latihan per skill

## 7. Keputusan yang sudah diambil

- **Platform:** browser (three.js, tanpa build step) supaya tidak perlu instal. Jangan pindah ke Unity atau engine lain tanpa persetujuan pemilik.
- **Force feedback:** wajib lewat WebHID, karena Gamepad API tidak bisa mengirim force feedback ke setir. Konsekuensinya, FFB hanya ada di Chrome atau Edge desktop.
- **Mapping:** selalu lewat kalibrasi, jangan hard-code indeks axis atau tombol.
- **Fokus:** manual dulu. Desain drivetrain sebaiknya tetap memungkinkan mode matic nanti (misalnya mode `transmission: 'manual' | 'auto'`).

## 8. Cara verifikasi tanpa hardware

Playwright dengan Chrome headless bisa merender three.js memakai flag berikut:

```
--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader
```

Pola yang dipakai sebelumnya:
- Muat halaman dan tangkap `pageerror`.
- Klik `.scn[data-i="N"]` untuk memulai skenario.
- Gerakkan mobil lewat `window.__sim.car` (set `x`, `z`, `h`, `v`, lalu `sync()`) untuk menguji penguji.
- Panggil `traffic.update(1/60, car)` dalam loop untuk menguji AI tanpa render.

Untuk drivetrain, buat test unit murni (Node/Bun) atas `drivetrain.js`, tanpa DOM:
- mesin mati
- merayap
- start tanjakan
- gigi tidak masuk tanpa kopling

Hal yang hanya bisa diverifikasi di hardware (arah FFB, mapping asli, shifter) harus dicatat dan ditanyakan ke pemilik. Jangan diasumsikan.

## 9. Prompt pertama yang disarankan

> Baca handoff terbaru di `docs/handoffs/` (`2026-12-02-windows-handoff.md`), lalu HANDOFF.md. Langkah 2 dan 3 selesai dan sudah masuk `main` (PR #1 sampai #4). Aku sekarang kerja di PC Windows dengan G29 terpasang. Mulai dari uji tanjakan di G29 dan snippet shifter di bagian 4, lalu Langkah 1. Ikuti bagian "Cara kerja proyek ini" di handoff Windows.
