# HANDOFF: Setengah Kopling (simulator belajar nyetir manual)

Dokumen ini untuk Claude Code yang melanjutkan proyek ini. Baca seluruhnya sebelum mengubah kode. Isinya: tujuan produk, status kode, apa yang sudah dan belum terverifikasi, lalu urutan pekerjaan berikutnya beserta kriteria selesainya.

## 1. Tujuan produk

- **Nama kerja:** Setengah Kopling. Sejak 2026-12-01 folder, judul halaman, README, dan kunci `localStorage` sudah memakai nama ini (dulu `leftlane-g29`).
- **Apa:** simulator belajar mengemudi **mobil manual (kopling)** yang berjalan di browser. Mode matic mungkin ditambahkan nanti, tapi fokus sekarang manual.
- **Pengguna:** orang Indonesia yang belajar nyetir. Ini asumsi yang belum dikonfirmasi pemilik. Jalan Indonesia: lajur kiri, setir kanan.
- **Hardware pemilik:** Logitech G29 (setir dan 3 pedal, termasuk kopling) ditambah shifter USB merek lain, `A7 Gear Shift`, yang dicolok langsung ke komputer. Terukur 2026-12-02: shifter tampil sebagai gamepad kedua dalam mode game controller, satu tombol per gigi (bagian 4). Dukungannya sudah di `main` sejak 2026-12-04 (PR #8) dan belum diuji di hardware (bagian 6, Langkah 1).
- **Tempat uji hardware (2026-12-01):** G29 dan shifter dicolok ke **PC Windows** pemilik, bukan Mac. Kode dikembangkan dan disajikan dari Mac, lalu dibuka di Chrome Windows lewat LAN (lihat bagian 2).
- **Inti nilai produk:** melatih skill yang mahal dan menegangkan kalau dilatih di mobil sungguhan: titik gigit kopling, start tanjakan tanpa mundur atau mesin mati, merayap di kemacetan, parkir.

### Perubahan arah dari prototipe

Prototipe awal dibuat meniru leftlane.online: trainer untuk pengemudi lajur kanan yang menyetir di UK. Arahnya sekarang berubah menjadi belajar nyetir manual. Akibatnya:

- **Yang tetap berguna:** lajur kiri dan setir kanan (sesuai Indonesia), seluruh layer input G29, force feedback WebHID, wizard kalibrasi, lalu lintas AI, HUD dan minimap, kerangka skenario dan penguji.
- **Yang harus diganti atau dihapus:**
  - fokus penguji ke kebiasaan UK (arah putar bundaran, sein ala UK)
  - ~~satuan mph~~ (km/j jadi bawaan HUD dan dial sejak 2026-12-05, sprint kokpit)
  - nama kota UK (Marlow, Henley, dll.)
  - ~~transmisi otomatis palsu~~ (selesai 2026-12-01, diganti drivetrain manual, lihat Langkah 2)
  - ~~copy "LeftLane"~~ (selesai 2026-12-01)

## 2. Menjalankan

```bash
bunx serve .        # atau: python3 -m http.server 8000
```

- Buka di **Chrome atau Edge desktop** lewat `http://localhost`. WebHID dan Gamepad API butuh secure context, dan `file://` tidak cukup. Safari dan Firefox tidak punya WebHID.
- Tidak ada build step. three.js r187 disertakan di `vendor/` (`three.module.js` mengimpor `three.core.js`) dan dipetakan lewat import map di `index.html`.
- Handle debug ada di `window.__sim`: `{ car, traffic, input, ffb, gate, startScenario, SCENARIOS, exam, view }`. `view` berasal dari `createView()` di `src/render.js`: `view.scene`, `view.camera`, mesh pemain di `view.player.mesh`, dan mesh mobil AI di `view.traffic.meshes` (`Map` dari objek mobil ke mesh). Mesh baru disalin dari state fisika saat `view.render()`, jadi sesudah `car.reset()` mesh berubah di frame berikutnya. `gate` adalah `LeverGate` milik shifter (`src/main.js:35`).

### Kerja langsung di PC Windows (sejak 2026-12-02)

Sejak 2026-12-02 pemilik melanjutkan di PC Windows tempat G29 terpasang. Repo di-clone di sana dan disajikan dari `http://localhost:8765`, yang dianggap secure context, jadi WebHID jalan tanpa flag. Langkah persiapannya ada di `docs/handoffs/2026-12-02-windows-handoff.md`. Server LAN dari Mac (`sk-lan`) sudah dihentikan. Cara LAN di bawah tetap berlaku kalau kelak kode disajikan dari Mac lagi.

### Pembagian kerja Mac dan Windows (sejak 2026-12-04)

Pemilik bekerja di dua mesin dengan pembagian ini:

- **Windows (G29 dan A7 terpasang):** mekanik dan fisika (drivetrain, kopling, mesin, tanjakan, gerak mobil), input dan shifter, force feedback, dan semua uji yang butuh hardware.
- **Mac:** aset grafis (model, tekstur, material, cahaya), tampilan scene, dan gaya UI (`src/style.css`).

Aturannya:

- Tiap mesin bekerja di branch sendiri dari `main` dan membuka PR kecil. Mulai tiap sesi dengan `git checkout main` lalu `git pull`, baru buat branch.
- Kode fisika tidak mengimpor three.js. Kode grafis hanya membaca state fisika (posisi, arah, sudut setir, lampu) dan tidak mengubahnya.
- Grafis dan fisika dipisah sejak 2026-12-04 (rencana `docs/superpowers/plans/2026-12-04-render-split.md`):
  - **Grafis (Mac):** `src/car-mesh.js`, `src/world-scene.js`, `src/render.js`, `src/style.css`.
  - **Fisika, input, dan logika (Windows):** `src/car.js`, `src/world.js`, `src/traffic.js`, `src/drivetrain.js`, `src/engine-curve.js`, `src/auto-clutch.js`, `src/hills.js`, `src/ffb.js`, `src/input.js`, `src/mapping.js`, `src/devices.js`, `src/shifter.js`, `src/shifter-calib.js`, `src/device-panel.js`, `src/scenario.js`.
  - **Bersama:** `src/main.js` dan `index.html`.
  - **Peta nyata (Mac, sejak sprint 2026-12-05):** semua berkas peta dikembangkan di Mac, karena pembangun paket (kemudipeta) dan salinan inti peta ada di sana. Logika tanpa three.js: `src/active-world.js`, `src/real-world.js`, `src/tile-geometry.js`, `src/tile-streamer.js`, `src/map-session.js`, `src/map-edge.js`, `src/live-tiles.js`, `src/route-guide.js`, `src/map-pack.js`, `src/map-store.js`, `src/sample-maps.js`, `src/sim-halt.js`, `src/time-boxed-queue.js`, `src/fps-meter.js`. Grafis dan DOM: `src/tile-mesh.js`, `src/tile-drape.js`, `src/minimap.js`, `src/map-menu.js`, `src/route-hud.js`, `src/fps-overlay.js`. Data: `vendor/peta-inti/` (hanya diisi ulang dengan `scripts/sync-peta-inti.sh` dari repo kemudipeta, jangan disunting langsung), `assets/maps/` (paket contoh, dibangun di kemudipeta). Smoke: `tests/smoke-peta-nyata.mjs`.
  - **Windows untuk peta nyata:** hanya pengukuran gerbang FPS (`tests/smoke-peta-nyata.md` Bagian B) dan catatannya di `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md`. Kalau gerbang gagal dan pembangunan mesh pindah ke Web Worker, task itu dikerjakan di Mac lalu diukur ulang di Windows.
  - Berkas fisika tidak mengimpor three.js, jadi bisa diuji di Node (`tests/render-split.test.js`). Grafis yang butuh data baru dari fisika (misalnya putaran roda) meminta field baru di state fisika lewat PR Windows, bukan menghitungnya sendiri.
- `src/main.js` dipakai kedua mesin. Ubah seperlunya (wiring) dan sebutkan perubahannya di PR.
- Catatan sesi ditulis di handoff per mesin: `docs/handoffs/<tanggal>-<topik>-windows.md` atau `...-mac.md`. Di `HANDOFF.md`, tiap mesin hanya mengubah status langkah yang dikerjakannya, supaya dua PR jarang bentrok di berkas yang sama.
- Aset grafis baru masuk folder `assets/`. Proyek ini tanpa build step, jadi loader tambahan (misalnya `GLTFLoader` untuk model glTF) disalin ke `vendor/` seperti three.js.
- Sesudah aset grafis baru di-merge, uji di Windows: FPS tetap stabil dan input terasa tanpa jeda. Mac dan QA headless (SwiftShader) tidak mewakili GPU dan layar PC itu.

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
| `index.html` | Kerangka UI: menu, kalibrasi, hasil, HUD | Judul sudah "Setengah Kopling". Menu punya `#devices` (panel perangkat) dan tombol "Kalibrasi setir", "Kalibrasi shifter", "Reset mapping" |
| `src/style.css` | Gaya UI | Blok perangkat `#devices` memakai kelas `.status` dan warna yang sudah ada |
| `src/main.js` | Loop utama, wiring menu, HUD, minimap, audio, tabrakan, rev LED. Tidak mengimpor three.js: membuat `view = createView(...)` dan memanggil `view.render(car, traffic, { look, down, pedals, dt })` tiap frame (`down` = X menunduk ke dial) | RPM, LED, dan suara memakai rpm dari drivetrain. Event drivetrain jadi peringatan (`showDrivetrainEvents`) dan banner MESIN MATI. Memegang satu `LeverGate` (`applyDriverActions`), dua wizard di overlay `#calib`, dan `renderDevicesMonitor()` untuk panel perangkat |
| `src/world.js` | Geometri bundaran 4 lengan, `roadQuery()`, jalur AI `buildPath()`/`samplePath()` | Tanpa three.js. Bundaran datar (y = 0) ditambah area latihan tanjakan di tenggara, pusatnya (150, 150). `roadQuery()` memanggil `hillQuery()` dan mengembalikan zona `hill`, `hill-verge`, `hill-grass` |
| `src/world-scene.js` | `buildScene(scene)`: cahaya, kabut, aspal, marka, pulau, tanjakan, rambu, pohon, rumah | Grafis (three.js). Pohon dan rumah ditempatkan dengan `Math.random()`, jadi jumlah mesh berubah tiap muat |
| `src/car.js` | `CAR` dan `PlayerCar` (model sepeda kinematik dengan batas grip): `x`, `z`, `h`, `y` (tinggi), `pitch`, `v`, `wheelDeg` | Tanpa three.js. Kecepatan memanjang (`v`) dimiliki `Drivetrain`; `PlayerCar.update()` memanggil `drivetrain.step()`. Pitch dan tinggi mobil dari `pitchAt()`/`heightAt()`, dan kemiringan jalan diteruskan ke drivetrain sebagai `slope` |
| `src/drivetrain.js` | Mesin, kopling slip/kunci, gigi N/1–6/R, mesin mati, rem, sub-step 1/240 s | Modul murni tanpa DOM. `PARAMS` berisi semua konstanta. Event: `grind`, `stall`, `started`, `startRefused` |
| `src/hills.js` | Model tinggi area latihan tanjakan: `heightAt()`, `hillQuery()`, `pitchAt()`, konstanta `HILL` dan `HILL_START` | Modul murni tanpa DOM dan tanpa three.js, diuji di Node. Tiga lajur 8%, 12%, 18% |
| `src/engine-curve.js` | Kurva torsi `torqueAt(rpm)` | Plateau lemah di 450–560 rpm supaya mesin bisa mati |
| `src/engine-shake.js` | Getaran mesin untuk FFB: titik gigit, mesin ngelitik di bawah 1000 rpm, hentakan mesin mati | Modul murni. `EngineShake.update(dt, state)` dipanggil tiap frame di `main.js`, hasilnya masuk `computeForce` sebagai `env.engine` |
| `src/auto-clutch.js` | Kopling otomatis (pedal virtual) saat pedal kopling tidak dikalibrasi | Dipakai kalau `input.clutch === null` |
| `src/traffic.js` | AI: ikut jalur, beri jalan di garis give-way, jaga jarak, sein | Tanpa three.js. Tiap mobil menyimpan `x`, `z`, `h`, dan `lamps` (`braking`, `left`, `right`) |
| `src/car-mesh.js` | `makeCarMesh()`, `setLamps()`, `PlayerCarView` (`attach(model)` memasang kokpit, `sync()` meneruskan pose dan jarak tempuh `movedM`), `TrafficView` | Grafis (three.js). View hanya membaca state `PlayerCar` dan `Traffic`. Warna mobil AI dipilih di sini. Kokpit balok lama dihapus di sprint kokpit |
| `src/render.js` | `createView(canvas, fov)`: renderer, scene, kamera (urutan `YXZ`), `buildScene`, view mobil pemain dan lalu lintas, resize. `view.ready` selesai sesudah kokpit dimuat | Grafis (three.js). `render(car, traffic, { look, down, pedals, dt })` menyalin state ke mesh lalu menggambar. Tone mapping dipilih di gerbang pemilik M14 |
| `src/render-look.js` | Konstanta tampilan: `TONE_CHOICES`, `LOOK` (exposure, cahaya), `SUN_DIR`, `sunPlacement()` untuk frustum bayangan kabin | Tanpa three.js, diuji di Node. Mengubah cahaya di sini mewajibkan build ulang aset kokpit (lihat `assets/cockpit/`) |
| `src/sky-env.js` | `makeSkyEnvironment()`: env map langit prosedural lewat PMREM, dipasang ke material kokpit saja | Grafis (three.js). Tidak dipasang ke `scene.environment`, supaya warna dunia tetap |
| `src/cockpit-pose.js` | Pemetaan murni state ke pose: `speedoAngle`, `rpmAngle`, `leverTilt`, `leverStep`, `pedalAngle`, `glancePose`, `validateLayout` | Tanpa three.js, diuji di Node |
| `src/cockpit-rig.js` | Matematika engsel dan tekukan karet tuas (`bendBoot`), `checkBoot`, konstanta kap `HOOD_*` | Tanpa three.js, diuji di Node |
| `src/cockpit-model.js` | `loadCockpit(baseUrl, { envMap })`: memuat `assets/cockpit/` (layout dan enam glb), memasang setir, tuas, pedal di engsel, dial, dan `setPose(state, dt)` | Grafis (three.js). Kalau satu berkas gagal dimuat, `view.ready` ditolak dan muncul toast; tidak ada kokpit cadangan |
| `src/cockpit-dials.js` | `makeDial(kind, dial, { redlineRpm })`: muka speedo dan rpm dari Canvas, jarum oranye, odometer | Grafis (three.js). Muka km/j saja (keputusan pemilik 2026-12-05) menutup seni dial bercetak dari aset |
| `src/dial-face.js` | Tanda dan label dial, busur merah, `odoStep`, `odoText` | Tanpa three.js, diuji di Node. Odometer mulai dari `ODO_START_KM`, menghitung jarak yang benar-benar ditempuh, dan diam saat jeda |
| `assets/cockpit/` | Kokpit bertekstur: `cockpit.glb`, `wheel.glb`, `lever.glb`, tiga glb pedal, `layout.json`, `CREDITS.md` (CC-BY dan CC0) | Sumber dan skrip build di `assets/cockpit/src/`. Berkas kerja `.tcraft`, `.mcmat`, dan `*.sc.bak` tidak di-commit (`.gitignore`) dan hanya ada di Mac pemilik. Anggaran: ≤ 40 MB (dijaga `tests/cockpit-assets.test.js`) dan ≤ 120.000 segitiga (dicek oleh build dan QA, tidak oleh test) |
| `src/devices.js` | Registry gamepad: `listPads()`, `padById(id)`, `findWheel(excludeIds)`, `isWheelId()` | Perangkat dicocokkan lewat `gamepad.id`, bukan `index`. Modul tanpa DOM |
| `src/mapping.js` | Mapping `.v2` di `localStorage`: `loadMapping()`, `saveMapping()`, `resetMapping()`, `migrateV1()`, `migrateKey()`, `needsGearButtonsHint()` | Tanpa DOM. Tiap peran setir/pedal/tombol menyimpan `device` (`id` gamepad, atau `null` = `findWheel()`). Isi `shifter` ada di komentar tipe di berkas ini |
| `src/shifter.js` | `LeverReader` (keadaan mentah jadi posisi tuas 1–6/R/netral untuk mode tombol, keyboard, grid), `LeverGate` (aturan netral dulu), `ReconnectSync` | Modul murni tanpa DOM. Tombol di luar `gears` (Low/Hi) diabaikan |
| `src/shifter-calib.js` | `ShifterCalibrator`: wizard "Kalibrasi shifter", 9 langkah (netral, gigi 1–6, R, rem tangan) | Mendeteksi mode dari langkah gigi 1. Gigi 2–6, R, dan rem tangan boleh dilewati. Tombol yang sudah dipakai ditolak dengan pesan |
| `src/device-panel.js` | Isi panel `#devices`: `describeDevices()`, `devicesHtml()`, `roleOwners()` | Satu blok per gamepad (nama, peran, axis, tombol aktif), plus satu baris status shifter kalau tidak ada blok yang memuatnya |
| `src/input.js` | Keyboard dan Gamepad API, `Input`, wizard setir `Calibrator` | Membaca **semua** gamepad: tiap peran membaca `padById(peran.device)`, atau `findWheel()` kalau `device` `null`. `state.lever` = posisi tuas (`undefined` tanpa shifter), `state.handbrake` = Spasi atau rem tangan shifter. Gigi: tombol 1–6/N/R, Shift = kopling, I = start; tombol opsional `gearUp`/`gearDown`/`start` dari kalibrasi. Mengekspor ulang fungsi mapping supaya `main.js` tidak berubah |
| `tests/*.test.js` | Test unit Node (**490 test**, diukur 2026-12-05) untuk drivetrain, input, tanjakan, FFB, shifter, serta fisika mobil, jalan, dan lalu lintas | Berkas: `drivetrain-*.test.js`, `hills.test.js`, `ffb.test.js`, `input.test.js` (diperluas), dan baru di sprint shifter: `devices.test.js`, `mapping.test.js`, `shifter.test.js`, `shifter-calib.test.js`, `shifter-calib-roles.test.js`, `device-panel.test.js`, `lever-resync.test.js`, lalu `render-split.test.js` (memuat `car.js`, `world.js`, `traffic.js` tanpa three.js). Jalankan `npm test` atau `node --test "tests/*.test.js"` (Node 22 ke atas; bentuk `node --test tests/` gagal di Node 22). Pakai kutip ganda: cmd.exe di Windows tidak membuang kutip tunggal, sehingga node mencari nama berkas yang memuat kutip, menemukan 0 test, dan tetap keluar dengan kode 0 |
| `src/ffb.js` | Protokol FFB G29 via WebHID, `computeForce()` | |
| `src/scenario.js` | `SCENARIOS`, `Examiner` (penilaian), `startPose()` | Masih skenario bundaran UK, ditambah skenario `hill` (Latihan tanjakan, mulai dari `HILL_START`). Di skenario ini `Examiner` hanya mencatat tabrakan |

Konvensi koordinat (penting, dipakai di semua file):
- x = timur, z = selatan, y = atas.
- Heading `h`: arah maju = `(sin h, cos h)` pada bidang (x, z). Menambah `h` = belok **kiri**.
- `leftOf(f) = (f.z, -f.x)`.
- Sudut cincin bundaran `a`: titik = `(r cos a, r sin a)`. Arah putar lajur kiri = `a` bertambah.
- Di frame lokal mobil, depan = +z dan kiri = +x. Pengemudi duduk di x = -0.38 (kanan).
- `input.steer` bernilai -1..1, positif = kanan. Sudut setir = `steer * range / 2` derajat. Rasio kemudi 15:1.

Kunci `localStorage`: `setengah-kopling.mapping.v2` (mapping input, termasuk shifter) dan `setengah-kopling.settings.v1` (pengaturan). Mapping lama di `setengah-kopling.mapping.v1` dimigrasi ke `.v2` oleh `loadMapping()` di `src/mapping.js`: kalau `.v2` belum ada, `.v1` diubah (`migrateV1()`) lalu ditulis ke `.v2`. Kunci `.v1` dibiarkan dan hanya dihapus oleh tombol "Reset mapping" (`resetMapping()` menghapus `.v2` dan `.v1`, supaya `.v1` tidak dimigrasi balik). `migrateKey()` (sekarang di `src/mapping.js`, diekspor ulang oleh `src/input.js`) memindahkan isi kunci lama `leftlane-g29.*` sekali saat halaman dimuat, jadi kalibrasi lama tidak hilang. Kalau bentuk mapping berubah lagi, naikkan versinya ke `.v3` dan tulis migrasi dari `.v2`.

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
- **FFB terasa agak lemah, bahkan di slider 100%.** Penyebabnya di `computeForce()`: tarikan ke tengah sebanding linear dengan `steer` (±450°), jadi di 30° setir gayanya cuma ~4% dari maksimal. **Sudah diperbaiki** di PR #7 (`bfd0dda`: tarikan ke tengah naik cepat di sudut kecil, default slider 100%; `bfef8a8`: setir diam tetap di tempatnya saat mobil berhenti) dan sudah di `main`. Pesan kedua commit itu mencatat hasilnya terasa benar di G29 pemilik; angkanya tidak diukur ulang di sprint shifter.

### Sprint shifter (2026-12-02 sampai 2026-12-03, di-merge lewat PR #8): lulus di simulasi, belum di hardware
Commit sprint masuk `main` lewat PR #8 (merge `6ce3a1e`, 2026-12-04), termasuk perbaikan `dt` sesudah final QA (`0264c11`). Isi `main` sesudah merge sama persis dengan commit terakhir yang diuji (`2714212`). Sumber angka: `.superpowers/sdd/shifter/` (berkas lokal, tidak masuk git).
- **Test Node:** 395 test, 395 lulus, 0 gagal (`npm test`, 2026-12-03, log `task-6-suite.log`). Sebelum sprint `main` punya 179 test (diukur ulang dari `git archive main`). Angka lama di bagian ini (100, 139, 154) adalah angka pada hari itu.
- **QA per sprint:**
  - Sprint 1 (modul murni, Node): PASS, 270 test lulus (`sprint1-qa.md`).
  - Sprint 2 (input dan wizard, Node): PASS, 357 test lulus (`sprint2-qa.md`).
  - Task 5 (panel perangkat, wizard, aturan tuas di game, Playwright): putaran 1 FAIL karena toast "Kalibrasi shifter tersimpan" tidak terlihat (di dalam `#hud` yang tersembunyi sebelum skenario pertama, atau di bawah overlay menu sesudahnya; 9 dari 10 MUST, 3 dari 3 SHOULD lulus; `task-5-qa.md`). Diperbaiki di `0d03e9a`. Putaran 2 PASS, 8 dari 8 pemeriksaan, suite 395 lulus (`task-5-qa-r2.md`).
- **Smoke integrasi (Task 6, Playwright, G29 dan A7 tiruan):** PASS, 9 dari 9 langkah, dua run (`task-6-smoke.md`). Alurnya: mapping `.v1` lama termigrasi ke `.v2` tanpa kalibrasi ulang, wizard "Kalibrasi shifter", "Latihan tanjakan", gigi 1 dengan kopling lalu jalan, rem tangan dari tombol 8 menahan mobil, Backspace mengembalikan ke N dengan peringatan "Tuas ke netral, injak kopling, masukkan lagi" tanpa grind, "Reset mapping" mengosongkan shifter, mapping bertahan sesudah reload, dan `src/` tidak memuat id perangkat A7.
- **Belum teruji di hardware:** semuanya yang menyangkut shifter di dalam game. Daftar ujinya ada di §6, Langkah 1.
- Smoke menemukan dua hal: kopling keyboard terbaca sebagian sesudah reload (§5 no. 11, diperbaiki sesudah final QA mereproduksi dampaknya ke tuas), dan rasa rem tangan dengan kopling setengah (butir 10 di §6, dicatat).

### Sprint kokpit semi-realistis (2026-12-04 sampai 2026-12-05, branch `feat/kokpit`): code-complete, menunggu dua gerbang pemilik

- **Isi:**
  - kokpit bertekstur dari aset gratis (CC-BY dan CC0), dengan rangka buatan sendiri, di `assets/cockpit/`;
  - setir, tuas dengan karet yang ikut menekuk, dan tiga pedal bergerak mengikuti input;
  - dial speedo dan rpm dari Canvas (km/j) dengan odometer berjalan;
  - tombol X untuk menunduk ke dial;
  - env map dan bayangan matahari di kabin.
- **Test Node:** 490 lulus (`npm test`, 2026-12-05). Sebelum sprint 408.
- **QA Playwright per task:** semua lulus. Catatannya ada di `.superpowers/sdd/2026-12-04-kokpit/` (lokal, tidak di-commit).
- **Keputusan pemilik 2026-12-05:**
  - Gerbang M14 lulus dengan tone mapping ACES, sebagai satu-satunya setelan (parameter `?tm` dihapus). Paket gambarnya ada di `.superpowers/sdd/2026-12-04-kokpit/gate/index.html`, lokal.
  - Label speedo dibuat tiap 40 km/j.
  - HUD memakai km/j sebagai bawaan. Semua profil dari build lama kembali ke km/j sekali, karena build lama menyimpan `mph` setiap kali pengaturan apa pun berubah dan tidak bisa dibedakan dari pilihan sadar. Pemain yang ingin mph memilihnya lagi di menu, dan pilihan itu bertahan (`unitsPicked`).
- **Catatan terbuka:** angka speedo tetap terlalu kecil untuk dibaca dari posisi duduk default 1280×720 (kontrak S2; dial sekitar 60 px di layar). Yang terbaca adalah jarum, busur merah, dan angka rpm. Saat menunduk (X), angkanya lebih besar.
- **Gerbang pemilik 2 (M17), uji FPS di PC Windows (RTX 4050):**
  1. Tarik branch, jalankan server seperti biasa, lalu buka `http://localhost:8765` di Chrome.
  2. Buka DevTools → titik tiga → More tools → Rendering, lalu centang **Frame Rendering Stats**.
  3. Mulai skenario `rb-busy` dan kendarai satu putaran penuh, termasuk menoleh dengan Z/C dan menunduk dengan X.
  4. Target: ≥ 60 fps sepanjang putaran. Catat angka terendah. Kalau di bawah 60, coba sekali lagi dengan bayangan kabin dimatikan untuk melihat penyebabnya (kirim angkanya ke sesi Mac).
- **Mengubah cahaya:** kalau cahaya di `src/world-scene.js`, `src/sky-env.js`, `src/render-look.js`, atau `src/render.js` diubah, aset kokpit harus dibangun ulang (warna plafon dihitung dari cahaya itu). Perintahnya ada di handoff sprint `docs/handoffs/2026-12-05-kokpit-handoff-sesi4.md`.

### Sprint peta nyata (2026-12-05 sampai 2026-12-06, branch `feat/peta-nyata`): code-complete, menunggu gerbang FPS pemilik

- Menyetir di jalan nyata dari paket `.peta.zip` buatan kemudipeta (mode Drive): menu **Peta nyata** membuka, menyimpan (IndexedDB), dan memulai paket; petak dimuat bertahap di sekitar mobil; di luar paket petak diambil live dan di-cache; mobil berhenti halus di tepi peta kalau petak berikutnya belum ada; HUD memandu rute A → B ("Sisa … ke B", "Sampai di B"), dengan garis rute kuning dan minimap.
- Paket contoh **Dago** (Simpang Dago → Terminal Dago, 3,7 km, 18 petak) ikut repo di `assets/maps/dago.peta.zip` dan tampil di daftar sebagai "Dago · 18 petak · contoh" walau IndexedDB kosong. Ia diambil dari server yang sama saat Mulai dan tidak pernah disimpan ke IndexedDB. Sumber dan atribusinya di `assets/maps/README.md`.
- Smoke integrasi lewat titik masuk nyata (klik Mulai Dago, rute ditelusuri tiap 50 m, lalu skenario bundaran) ada di `tests/smoke-peta-nyata.mjs`; cara menjalankan dan hasil terakhirnya di `tests/smoke-peta-nyata.md`.
- **Gerbang pemilik (Windows):** FPS dasar bundaran, lalu putaran Dago A → B → A sekitar 80 km/j dengan overlay `F`. Sesudah Mulai, jangan menyetir selama 10 detik, lalu catat `sejak mulai`; di akhir putaran catat lagi. Lulus kalau rata-rata FPS ≥ 90% dasar dan selisih kedua angka `sejak mulai` itu sama dengan 0; frame lambat saat mulai bukan perlintasan batas petak. Langkah lengkap: `tests/smoke-peta-nyata.md` Bagian B. Tag `peta-nyata-complete` menunggu gerbang ini; sampai itu `peta-nyata-code-complete`.
- Handoff sprint: `docs/handoffs/2026-12-05-peta-nyata-handoff.md`.

### Belum pernah diuji dengan hardware
- Rasa kopling dan tanjakan dengan pedal G29.

Shifter di dalam game juga belum diuji di hardware. Itu dipindah ke daftar uji Windows di §6, Langkah 1.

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

Tombol 6 tidak muncul. Karena shifter punya 6 gigi maju, drivetrain diberi gigi 6 (rasio 0,68, overdrive) di branch `feat/gigi-6`. Gigi 6 sudah ada di `main` (PR #6). Sprint shifter memakai tombol 8 sebagai rem tangan (langkah opsional di wizard "Kalibrasi shifter") dan mengabaikan tombol 9. Belum dicek apakah P dan Low/Hi berupa saklar yang tetap di posisinya atau tombol yang kembali sendiri (butir 2 di §6).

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

1. ~~`findPad()` hanya memilih satu gamepad, jadi shifter mode game controller tidak terbaca.~~ Selesai 2026-12-03 di branch `feat/shifter`, di-merge 2026-12-04 lewat PR #8, belum teruji di hardware. Penggantinya `src/devices.js`: `findPad()` diganti `listPads()`, `padById(id)`, dan `findWheel()`. Tiap peran di mapping `.v2` menyimpan `device` (`gamepad.id`). `findWheel()` hanya dipakai untuk peran ber-`device: null` (hasil migrasi dari `.v1`), memilih gamepad yang namanya mirip setir Logitech, lalu gamepad pertama, dan melewati gamepad shifter kecuali namanya terlihat seperti setir. Batas yang diketahui: dua gamepad dengan `id` sama (misalnya dua pedal identik) tidak dibedakan, yang pertama yang dipakai (spec shifter §9).
2. ~~Gigi palsu~~: selesai 2026-12-01, diganti `src/drivetrain.js`.
3. ~~Dunia datar, jadi skenario tanjakan belum mungkin.~~ Selesai 2026-12-02, ada area latihan tanjakan (`src/hills.js`).
4. `computeForce()` ad hoc: self-centring yang naik dengan kecepatan, damping saat diam, rumble, hentakan. Belum ada getaran mesin.
5. Logika pindah sumber input (`lastSource`) di `Input.poll()` kasar. Dibaca ulang 2026-12-03 di `src/input.js:136-152`: aturannya sama dengan di `main`. Sumber jadi "pad" kalau setir bergerak lebih dari 0,01, gas atau rem terinjak, atau `lastSource` sudah "pad", dan tidak ada tombol setir, gas, atau rem keyboard yang sedang ditahan (`kb.driving`). Begitu gamepad dipakai sekali, `lastSource` tetap "pad" sampai setir tidak terhubung (lalu direset ke `null`). Selama W/S/A/D atau panah ditahan, keyboard yang dipakai, dan begitu dilepas input kembali ke pad. Dua perbedaan dari sprint shifter: setir dicari lewat `padFor(m.steer)`, jadi gamepad shifter tidak ikut menentukan sumber; dan kode keyboard yang dipakai shifter mode keyboard tidak dihitung sebagai tombol arah. Kopling dan tombol pad tetap dibaca dari pad selama setir terhubung, apa pun sumbernya. Masalah aslinya (sumber "menempel" ke pad) belum diubah.
6. Tabrakan memakai tiga lingkaran per mobil, tanpa respons fisik yang benar.
7. Tidak ada spion. Menengok kiri dan kanan hanya lewat Z/C di keyboard.
8. `ffb.setForce()` dipanggil tiap frame. Sudah di-throttle (satu laporan dalam perjalanan, kirim ulang hanya kalau berubah atau setelah 250 ms), tapi belum diukur latensinya di hardware.
9. Test otomatis (`tests/`, 490 test) mencakup drivetrain, tanjakan, FFB, input, shifter, serta fisika mobil, jalan, dan lalu lintas (mapping, posisi tuas, aturan tuas, kedua wizard, panel perangkat). Bagian lain (penguji, AI, HUD) masih diuji dengan skrip Playwright di luar repo (lihat bagian 8).
10. Server `python3 -m http.server` tidak mengirim `Cache-Control`. Setelah kode berubah, Chrome bisa memakai modul lama dan game membeku. Muat ulang dengan Ctrl+F5 (Windows) atau centang *Disable cache* di DevTools.
11. ~~Sesudah navigasi ulang pertama di sebuah tab, kopling keyboard (`kbClutch`) terbaca hampir penuh tanpa Shift selama sekitar 2 detik.~~ Diperbaiki 2026-12-03 di `feat/shifter` (di `main` sejak PR #8): `dt` di `src/main.js` diberi batas bawah 0. Penyebabnya, frame pertama bisa mendapat `dt` negatif karena `last = performance.now()` diambil saat modul dievaluasi, lalu ramp lepas kopling (`src/input.js:239`) berjalan mundur. Cacat ini ada sejak `8f96bd4` di `main`. Final QA sprint shifter mereproduksi dampaknya: sesudah navigasi ulang pertama di sebuah tab, tuas A7 tiruan (gamepad simulasi) memasukkan gigi tanpa kopling dan tanpa peringatan dalam jendela itu. Batas bawah ini tidak dijaga test otomatis, karena `src/main.js` tidak bisa diimpor test Node; penjaganya probe Playwright di luar repo (`final-qa-dtfix.md`, P1).
12. Pembuangan mesh mobil AI yang sudah hilang (`src/car-mesh.js:121`, di `TrafficView.sync()`) tidak dijaga test otomatis. `src/car-mesh.js` mengimpor three.js, jadi test Node tidak memuatnya, dan review sprint render split (2026-12-04) menunjukkan mutan yang menghapus baris itu lolos dari semua test. Kalau baris itu rusak, mobil "hantu" diam di jalan. Sprint itu memeriksanya sekali dengan Playwright (kontrak M5), di luar repo. Sesudah menyunting `src/car-mesh.js`, muat ulang halaman (Ctrl+F5) dan jangan mulai skenario. Lalu lintas di belakang menu hanya bergerak kalau tidak ada skenario yang berjalan (`src/main.js:426`); menu yang dibuka dengan Esc di tengah skenario membekukannya, jadi cek di keadaan itu lulus tanpa menguji apa pun. Selama satu menit, bandingkan `__sim.view.traffic.meshes.size` dengan `__sim.traffic.cars.length` tiap 5 detik. Selisih satu yang hilang di pembacaan berikutnya wajar, karena mobil yang hilang dibuang dari `cars` sebelum frame berikutnya membuang mesh-nya. Cek gagal kalau selisihnya bertahan. Usulan yang belum diputuskan pemilik: test Node untuk `TrafficView` dan `PlayerCarView` lewat resolve hook yang memetakan `'three'` ke `vendor/three.module.js`, seperti import map di `index.html`.
13. Lampu rem mobil AI berganti nyala dan padam sangat sering: QA 2026-12-04 menghitung 6947 pergantian dalam 60 detik di `main` sebelum render split, dan angka sejenis sesudahnya. `c.braking` dihitung ulang tiap frame dari tanda percepatan (`src/traffic.js:96`). Dugaan penyebabnya, mobil di sekitar kecepatan target berganti antara mengerem dan menambah kecepatan tiap frame. Dugaan itu belum diukur.

## 6. Urutan pekerjaan berikutnya

Kerjakan berurutan. Setiap langkah punya kriteria selesai.

### Langkah 1: Input multi-perangkat dan shifter: CODE-COMPLETE 2026-12-03 (belum `complete`)
> Kode dan test sudah di `main`: PR #8 di-merge 2026-12-04 (`6ce3a1e`), sebelum uji hardware. Belum `complete`, karena uji di hardware asli belum dilakukan. Satu keputusan spec diubah di tengah sprint dan masih menunggu keputusan eksplisit pemilik: §10 no. 2, `findWheel()` tidak lagi melewati shifter yang `id`-nya terlihat seperti setir (lihat spec). Desain akhir ada di `docs/superpowers/specs/2026-12-02-shifter-design.md` (§7 desain, §9 risiko, §10 keputusan), kontraknya di `docs/superpowers/contracts/2026-12-02-shifter-contract.md`. Hasil uji di simulasi ada di §4. Teks rencana di bawah daftar uji adalah rencana awal, disimpan sebagai riwayat: bentuk akhirnya beda (peran `gear` jadi blok `shifter` di mapping `.v2`, ada aturan "netral dulu", wizard shifter terpisah).

**Yang dikerjakan:** mapping `.v2` per perangkat dengan migrasi dari `.v1`, registry gamepad, posisi tuas untuk tiga mode (tombol, keyboard, grid), aturan tuas, wizard "Kalibrasi shifter", rem tangan dari posisi P, dan panel `#devices` di menu.

**Aturan tuas di game (supaya hasil uji bisa dinilai):**
- Tuas ke gigi dengan kopling diinjak penuh: gigi masuk, `#gear` berubah.
- Tuas ke gigi tanpa kopling (juga dari gigi lain langsung ke gigi baru): drivetrain menolak sekali, mobil di N, `#gear` N, dan `#warn` menampilkan "Tuas ke netral, injak kopling, masukkan lagi" selama tuas diblokir. Teks "Gigi bergesekan, injak kopling penuh dulu" tidak ditampilkan di jalur ini (`showDrivetrainEvents` melewatinya saat `gate.isBlocked`). Menginjak kopling sesudahnya tidak memasukkan gigi sendiri. Pemain harus membawa tuas ke netral lalu memasukkannya lagi. R ditolak juga kalau mobil masih bergerak 0,5 m/s atau lebih (`reverseMaxSpeed`, `src/drivetrain.js:28`).
- Tuas ke netral selalu diterima.
- Awal skenario, reset (Backspace), dan shifter yang dicolok ulang: mobil di N, dan kalau tuas sedang di gigi, posisi itu langsung diblokir (tanpa grind).
- Tombol 1–6/N/R keyboard dan paddle `gearUp`/`gearDown` tetap bisa ganti gigi selama tuas diam (keputusan pemilik, spec §10 no. 1).

#### Daftar uji di PC Windows (sumber kebenaran untuk sesi berikutnya)

Siapkan dulu, di Windows: `git checkout main`, lalu `git pull`. Kode shifter sudah di `main`. Sajikan dari `http://localhost:8765`, G29 dan A7 terpasang, G HUB ditutup, muat ulang paksa (Ctrl+F5). Tekan satu tombol di G29 dan satu di A7 supaya browser mendaftarkan keduanya. Panel di menu (bagian "Setir & pedal") menampilkan tombol yang aktif per perangkat (`tombol aktif: ...`) dan posisi tuas, jadi Console dipakai hanya di butir 0 dan butir 3 (dan untuk pencatat opsional di butir 1). Panel hanya digambar ulang selama menu terbuka, dan membuka menu menjeda permainan, jadi panel dan `#gear` tidak bisa diamati dalam satu gerakan tuas. Catat tiap hasil di handoff berikutnya, termasuk yang gagal.

0. **Migrasi dari kalibrasi lama.** Kalau browser itu sudah pernah mengkalibrasi G29 (kunci `setengah-kopling.mapping.v1` ada di `localStorage`), muat halaman tanpa kalibrasi ulang. Harapan: blok G29 di panel menampilkan "setir, gas, rem, tombol", ditambah "kopling" kalau pedal kopling ikut dikalibrasi waktu itu (langkah kopling yang dilewati tidak menambahkannya), blok A7 menampilkan "belum dipetakan", dan ada baris "Shifter belum dikalibrasi. Hubungkan shifter lalu klik Kalibrasi shifter.". Di Console: `Object.keys(localStorage)` memuat `.v2` dan `.v1`. Catat: lolos atau tidak, dan isi blok yang tampil.
1. **Wizard shifter merekam A7 asli.** Klik "Kalibrasi shifter" dan ikuti 9 langkah (netral, gigi 1 sampai 6, R, rem tangan). Harapan: tiap langkah gigi berlanjut sendiri sesudah tombolnya ditekan ("Tombol #n dipilih."; di langkah R, tombol 5 yang ikut menyala ditolak dengan pesan "Tombol #5 sudah dipakai gigi 6, menunggu yang lain", dan itu normal), toast "Kalibrasi shifter tersimpan", dan blok A7 menampilkan "shifter · tuas: netral · rem tangan: lepas". Lalu mulai "Latihan tanjakan" dan coba:
   - Tuas ke 1 sampai 6 dan R dengan kopling diinjak penuh: `#gear` mengikuti tuas. R hanya masuk saat mobil hampir diam (di bawah 0,5 m/s).
   - Tuas ke gigi tanpa kopling: `#gear` N dan `#warn` "Tuas ke netral, injak kopling, masukkan lagi" (bukan teks "Gigi bergesekan"). Lalu tuas ke netral, injak kopling, masukkan lagi: gigi masuk.
   - **Celah netral** (spec §9): geser tuas 2 ke 3 secepat biasa dengan kopling diinjak. Harapan: `#gear` jadi 3. Ulangi tanpa kopling, 2 ke 3 langsung: harapan `#gear` N dan `#warn` "Tuas ke netral, injak kopling, masukkan lagi". Catat: apakah gigi pernah tertinggal atau salah. Panel tidak dipakai untuk menilai ini, karena satu frame "tuas: netral" hanya tampil sekitar 17 ms. Kalau mau melihat posisi tuas tiap frame, jalankan di Console selama skenario berjalan `let p; (function f() { const l = __sim.input.state.lever; if (l !== p) { console.log(Math.round(performance.now()), l); p = l; } requestAnimationFrame(f); })()` dan baca urutan nilainya (null = netral). Pencatat ini membaca nilai sekali per frame, sama seperti game (`lever` diisi di `src/input.js:209`). Pencatat itu belum dijalankan di Chrome; logikanya hanya diuji dengan stub di Node.
   - Apakah aturan netral terasa wajar saat menyetir betulan, bukan hanya benar.
2. **Posisi P (tombol 8) dan Low/Hi (tombol 9): saklar atau tombol kembali sendiri.** Pasang rem tangan di wizard (atau klik Lewati lalu ulangi wizard). Geser P ke posisinya lalu lepas tangan dari saklar, dan amati `tombol aktif` di panel. Catat: tombol 8 tetap menyala (saklar yang tetap di posisinya, sesuai asumsi kode) atau mati sendiri (kembali sendiri). Kalau mati sendiri, rem tangan jadi "aktif selama ditahan" dan perlu mode "tekan sekali = ganti status" (spec §9, belum dibuat). Lakukan hal yang sama untuk Low/Hi (tombol 9). Tombol 9 harus tidak mengubah gigi dan tidak memunculkan peringatan, di netral maupun di gigi 1 sampai 6.
3. **Tombol 5 saat tuas didorong ke R.** R = tombol 7 dan melewati posisi 6 (tombol 5). Dorong tuas ke R pelan dan cepat sambil membaca `tombol aktif`. Catat urutan tombol yang menyala (panel hanya cukup untuk perubahan yang lambat; urutan dan durasi yang cepat dibaca dari snippet di bawah). Di game dengan kopling diinjak dan mobil diam: `#gear` harus R. Kalau tombol 5 menyala dulu lalu 7 menyusul, kode membaca R (gigi yang paling baru aktif menang, `LeverReader`), jadi lamanya tombol 5 sesudah itu tidak berpengaruh. Tarik juga tuas dari R ke netral tanpa kopling, dan catat apakah peringatan tuas sempat muncul (spec §10 no. 3: tombol 5 bisa menyala sesaat saat tuas melewati posisi 6).
   Lalu uji colok ulang, **dengan kopling diinjak penuh dan mobil diam**: masukkan tuas ke R (`#gear` R), cabut A7 di tengah skenario (`#gear` jadi N), lalu colok lagi tanpa menyentuh tuas dan tanpa melepas kopling. Harapan: `#gear` tetap N dan `#warn` menampilkan "Tuas ke netral, injak kopling, masukkan lagi", sama seperti sesudah Backspace. Kalau `#gear` malah jadi R tanpa tuas disentuh, jendela 250 ms (`ReconnectSync`, `src/shifter.js:194`) terlalu pendek untuk A7. Jendela itu hanya berlaku sesudah colok ulang: 250 ms tuas hanya disinkronkan, tanpa request gigi. Uji yang sama tanpa kopling tidak berguna, karena hasilnya selalu N dengan peringatan tuas. Untuk mengukur lama tombol 5, jalankan ini di Console sebelum mendorong tuas atau mencolok A7, lalu salin keluarannya ke handoff. Snippet ini belum dijalankan di Chrome (hanya diuji dengan `navigator` tiruan di Node):
   ```js
   let prev = '', t0 = performance.now();
   (function tick() {
     const p = [...navigator.getGamepads()].find(g => g && g.id.startsWith('A7'));
     const s = p ? [5, 7].filter(i => p.buttons[i].pressed).join('+') || '-' : 'tercabut';
     if (s !== prev) { console.log(Math.round(performance.now() - t0), 'ms', s); prev = s; }
     requestAnimationFrame(tick);
   })();
   ```
4. **Dua axis A7 selalu 0.** Gerakkan tuas ke semua posisi, P, dan Low/Hi sambil melihat grid axis blok A7 di panel (`a0`, `a1`). Harapan: keduanya `0.00` terus. Kalau tidak, catat axis dan nilainya. Lalu klik "Kalibrasi setir" dan selesaikan sambil A7 terpasang: harapan peran setir, gas, rem, dan kopling jatuh di G29, dan blok A7 tidak menampilkan "setir" atau nama pedal di axis-nya.
5. **Bentuk `id` Chrome Windows.** Salin teks baris "Terdeteksi: ..." untuk G29 dan A7 apa adanya ke handoff. Pengukuran 2026-12-02 (§4) mencatat `G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)` dan `A7 Gear Shift (Vendor: 11ff Product: b772)`. Catat apakah ada beda. Lalu cabut A7 dan lihat baris status di panel. Harapan: "Shifter A7 Gear Shift tidak terhubung", yaitu nama tanpa kurung `(Vendor: … Product: …)` (`shifterName()` di `src/device-panel.js` memotong kurung terakhir). Kalau `id` di browser itu tidak berkurung, nama ditampilkan utuh.
6. **`id` G29 tetap sama sesudah cabut-pasang.** Sesudah wizard shifter dan "Kalibrasi setir" selesai: cabut G29, colok lagi (juga di port USB lain), muat ulang. Harapan: blok G29 tetap menampilkan "setir, gas, rem, kopling, tombol" tanpa kalibrasi ulang. Kalau muncul "belum dipetakan", `id` berubah: catat kedua `id` (sebelum dan sesudah). Ulangi untuk A7: dicabut di tengah skenario lalu dicolok, harapannya tuas yang masih di gigi diblokir sampai ke netral dulu.
7. **Shifter Logitech (Driving Force Shifter).** Diasumsikan tampil sebagai tombol di gamepad G29, bukan gamepad sendiri. Belum diukur, dan hanya bisa diuji kalau pemilik punya shifter itu. Kalau ada gamepad terpisah ber-`id` mirip Logitech di slot sebelum G29, peran tanpa perangkat eksplisit (`device: null`, hasil migrasi `.v1`) bisa membacanya sebagai setir. Pemain pulih lewat "Kalibrasi setir". Catat `id` dan jumlah gamepad yang tampil.
8. **Mode keyboard dan grid shifter.** Keduanya hanya teruji dengan simulasi. A7 sekarang dalam mode game controller, jadi uji ini hanya mungkin dengan shifter lain atau kalau A7 bisa pindah mode. Kalau tidak bisa, catat sebagai belum teruji. Mode keyboard: catat apakah tuas mengirim penekanan yang ditahan atau satu ketukan (wizard menandai `momentary: true` untuk ketukan, dan netral tidak terbaca di mode itu). Mode grid: catat apakah tiap gigi terbaca benar dan netral terbaca di antara gigi.
9. **Rasa kopling dan tanjakan dengan pedal G29** (tercatat sebelumnya, tetap terbuka). Jendela setengah kopling di tanjakan 18% sempit (§6, temuan terbuka sprint tanjakan). Catat apakah titik gigit terasa wajar dan apakah start tanjakan bisa dilakukan.
10. **Rem tangan dengan kopling setengah.** Di simulasi (smoke Task 6), dengan rem tangan aktif, gigi 1, gas 0,45, dan kopling 0,5, mobil bergeser 0,16 m sebelum mesin mati. Di kopling 0,6 mobil diam. Rasakan dengan pedal G29: aktifkan rem tangan (P), masuk gigi 1, gas sedang, lepas kopling pelan. Catat apakah gaya tahan rem tangan terasa wajar, atau mobil terlalu mudah bergeser atau mesin terlalu cepat mati.

**Penutup fase:** fase ini tetap `code-complete` sampai uji shifter asli di Windows lulus, yaitu gerbang spec §9 (butir 1 di atas; aturan dari rencana, `docs/superpowers/plans/2026-12-02-shifter.md` bagian Ship Gates). Butir yang gagal membuka pekerjaan perbaikan, dan fase baru boleh `complete` sesudah perbaikan itu diuji ulang di hardware. Usulan yang belum diputuskan pemilik: butir 0, 2, 3, 4, 5, dan 6 ikut menahan tag, sedangkan hasil butir 7 sampai 10 cukup dicatat.

Rencana awal Langkah 1, disimpan sebagai riwayat:

- Ganti `findPad()` menjadi registry semua gamepad. Mapping menyimpan `{ deviceId, index }` per peran (setir, gas, rem, kopling, gigi). Cocokkan perangkat lewat `gamepad.id`, karena `index` bisa berubah antar sesi.
- Tambah peran `gear` dengan tiga mode:
  - `buttons`: tombol → gigi
  - `keys`: `KeyboardEvent.code` → gigi
  - `axes`: grid X/Y → gigi
- Netral = tidak ada gigi aktif.
- Tambah langkah di wizard kalibrasi: "Masukkan gigi 1" sampai "gigi 5" dan "R". Rekam perangkat dan tombol mana pun yang berubah, dari gamepad mana saja atau dari keyboard.
- Fallback untuk yang tidak punya shifter: paddle G29 atau tombol keyboard untuk naik/turun gigi (sekuensial).
- **Selesai jika:** panel menu menampilkan setir dan pedal dari G29 serta gigi aktif dari shifter secara bersamaan, dan mapping bertahan setelah reload.

### Langkah 2: Model mesin, kopling, dan gigi (inti produk) — SELESAI 2026-12-01 (sudah di-merge lewat PR #1)
> Dikerjakan lebih dulu dari Langkah 1. Desain akhir dan perubahan modelnya ada di `docs/superpowers/specs/2026-12-01-kopling-design.md` (§10). Ganti gigi sementara lewat keyboard dan tombol G29 (`gearUp`/`gearDown`); shifter menyusul di Langkah 1. Teks di bawah adalah rencana awal, disimpan sebagai riwayat.

Buat modul baru `src/drivetrain.js` dan jalankan dengan fixed timestep sekitar 240 Hz (sub-step di dalam frame), supaya slip kopling stabil.

- **Mesin:** state `ωe` (rad/s). Torsi = `curve(rpm) * throttle - friksi(rpm)`. Ada pengatur idle sekitar 800 rpm. **Mesin mati** kalau rpm < sekitar 450 saat kopling terhubung. Mesin mati harus ditangani dengan jelas: mesin berhenti, ada indikator, dan perlu start ulang (tombol).
- **Kopling:** `engage = f(1 - pedalKopling)` dengan titik gigit yang bisa diatur (default 45 sampai 85% langkah lepas pedal, dihitung dari pedal diinjak penuh. 2026-12-06: dari 35–55% dilebarkan ke 25–70% karena mesin terlalu cepat mati dengan pedal G29, lalu digeser ke atas ke 45–85% supaya titik gigit ada di bagian atas langkah seperti mobil asli. Laju kopling otomatis ikut digandakan supaya waktu di zona gigit sama). Gas efektif progresif: `throttleOpening(pedal) = sqrt(pedal)`, jadi sedikit gas sudah menahan mesin saat setengah kopling. Torsi kopling maksimum = `engage * Tc_max`. Kalau `ωe` berbeda dari `ωw * rasio`, kopling **slip** dan mentransfer `Tc_max * engage * sign(Δω)`. Kalau tidak, kopling **terkunci**.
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
- ~~Mesin mati di gigi di tanjakan membuat mobil merayap naik pelan.~~ Diperbaiki 2026-12-02 (PR #3): mesin mati di gigi dengan kopling dilepas sekarang menahan mobil diam. Penyebabnya di spec tanjakan §9. Sejak 2026-12-04 (permintaan pemilik, `feat/shifter`) kompresinya dibuat bocor: tanpa rem dan rem tangan, mobil merayap mundur pelan, 0 di 8%, sekitar 1,7 cm/s di 12%, dan 5 cm/s di 18% (`stallCreepSinMin`, `stallCreepGain` di `PARAMS`). Rem atau rem tangan menghentikan rayapan.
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
- ~~Getaran mesin di setir yang makin kuat saat rpm mendekati mati.~~ Dibuat 2026-12-06 (`src/engine-shake.js`, belum diuji di G29): getaran halus saat kopling slip di gigi (titik gigit), getaran kasar di bawah 1000 rpm dengan gigi masuk dan kopling menyambung yang makin kuat menuju 450 rpm, dan hentakan sekali saat mesin mati. Frekuensi = putaran poros engkol (rpm/60), karena gaya dikirim sekali per frame. Ditambahkan ke gaya setir lewat `env.engine` di `computeForce`.
  Kurva torsi sengaja tidak diubah: semua varian yang lebih landai hanya menambah 0,1–0,2 s sebelum mati dan melanggar spec gigi 3 di 10 km/j. Di bawah idle pengatur idle membuka gas penuh, jadi pedal gas tidak berpengaruh saat mesin ngelitik; membatasinya mematahkan merayap tanpa gas (spec §9.1), jadi dibiarkan.
- Hentakan saat gigi masuk, getaran saat gigi bergesekan. (Kejutan saat mesin mati: sudah, lihat butir di atas.)
- Pedal G29 pasif, tidak bisa diberi gaya. Semua umpan balik harus lewat setir, suara, dan visual.

### Langkah 6: Lokalisasi Indonesia
- ~~Satuan km/j sebagai default.~~ (selesai 2026-12-05, sprint kokpit)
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

> Baca HANDOFF.md, terutama §6 Langkah 1 "Daftar uji di PC Windows". Status terbaru sprint shifter ada di HANDOFF.md, bukan di `docs/handoffs/2026-12-02-shifter-handoff.md`: berkas itu handoff perencanaan sebelum kode ditulis, dan bagian status serta "Cara melanjutkan"-nya sudah usang (hanya riwayat). Kode shifter sudah di `main` (PR #8, status `code-complete`), jadi jalankan `git checkout main` lalu `git pull` dulu. Aku kerja di PC Windows dengan G29 dan shifter A7 terpasang. Jalankan daftar uji butir 0 sampai 10 berurutan dan catat tiap hasil, termasuk yang gagal, di handoff baru `docs/handoffs/<tanggal>-shifter-hardware-windows.md` di branch `docs/...` sendiri. Ikuti pembagian kerja di §2 "Pembagian kerja Mac dan Windows". Jangan menulis ulang kode Langkah 1. Ikuti bagian "Cara kerja proyek ini" di `docs/handoffs/2026-12-02-windows-handoff.md`.
