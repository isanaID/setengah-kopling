# Setengah Kopling

Prototipe simulator latihan lajur kiri (gaya leftlane.online) yang berjalan di browser, dengan dukungan penuh Logitech G29: kalibrasi axis/pedal/tombol dan force feedback lewat WebHID.

## Menjalankan

WebHID dan Gamepad API butuh secure context, jadi buka lewat `http://localhost`, bukan `file://`.

```bash
cd setengah-kopling
bunx serve .            # atau: python3 -m http.server 8000
```

Buka `http://localhost:3000` (atau `:8000`) di **Chrome atau Edge desktop**. Safari dan Firefox tidak punya WebHID: setir tetap terbaca lewat Gamepad API, tapi tanpa force feedback.

Tidak ada build step. three.js sudah disertakan di `vendor/`, jadi bisa jalan offline.

Kontrol keyboard: W/S gas-rem, A/D setir, Q/E sein, Shift kopling, 1–6/N/R gigi, I start mesin, Spasi rem tangan, Z/C lihat kiri/kanan, X menunduk ke dial, Esc jeda, Backspace reset mobil ke posisi awal.

Menu punya kartu **Latihan tanjakan**: area latihan terpisah dengan tiga tanjakan 8%, 12%, dan 18%. Berhenti di tanjakan, tahan rem tangan (Spasi), lalu berangkat dengan setengah kopling dan gas. Backspace mengembalikan mobil ke posisi awal.

Sesudah kode berubah, muat ulang paksa: Windows/Linux Ctrl+F5 atau Ctrl+Shift+R, macOS Cmd+Shift+R. `python3 -m http.server` tidak mengirim Cache-Control, jadi Chrome bisa memakai modul lama dan game membeku. Kalau muat ulang paksa belum cukup: DevTools → Network → centang Disable cache, lalu reload.

## Setup G29

1. Colok G29, tunggu kalibrasi internal setir selesai (setir berputar sendiri).
2. Di menu, tekan tombol apa pun di setir. Browser baru menampilkan gamepad setelah ada input pertama.
3. **Kalibrasi setir**: wizard mendeteksi axis setir (termasuk arah), gas, rem, kopling (opsional), lalu tombol sein kiri/kanan, tombol opsional gigi naik, gigi turun, dan start mesin, lalu reset. Hasil disimpan di `localStorage`.
   **Tombol G29** (di menu): atur tombol setir (paddle, tombol muka, D-pad) untuk sein, gigi naik/turun/netral, start mesin, rem tangan, lihat kiri/kanan, reset, dan jeda/menu tanpa mengulang kalibrasi. Klik Ubah lalu tekan tombolnya. Satu tombol hanya untuk satu fungsi.
4. Kalau belum pernah kalibrasi, kopling diambil dari tebakan axis 1; kalau kalibrasi lama melewati kopling, kopling otomatis. Kalibrasi ulang sebelum mencoba kopling.
5. **Hubungkan G29**: dialog WebHID muncul, pilih G29. Setelah itu tersambung otomatis di kunjungan berikutnya.
6. Tekan **Tes**. Setir harus terdorong ke kanan lalu ke kiri. Kalau terbalik, centang **Balik arah FFB**.

Catatan per platform:
- **macOS**: kalau Logitech G HUB sedang memegang perangkat, WebHID bisa gagal membuka atau perintah FFB bisa bentrok. Tutup G HUB saat mencoba.
- **Saklar PS3/PS4 di G29**: kalau wheel muncul dengan PID `0xc294` (mode kompatibilitas), kode mengirim perintah ganti ke mode native lalu menyambung ulang otomatis.
- Pedal G29 di beberapa browser terbaca `0` sampai diinjak pertama kali. Injak tiap pedal sekali setelah mencolok.

## Shifter

Shifter dibaca lewat Gamepad API atau keyboard. Tiga bentuk didukung: shifter yang muncul sebagai gamepad kedua dengan satu tombol per gigi (mode game controller), shifter yang mengetik tombol keyboard, dan shifter dengan dua axis analog. Tanpa shifter, gigi tetap bisa diganti dari keyboard (1–6/N/R) atau tombol gigi naik/turun di setir. Semuanya baru teruji dengan simulasi; uji di shifter sungguhan belum dilakukan (lihat `HANDOFF.md` §6, Langkah 1).

1. Colok shifter. Tekan satu tombol atau gerakkan tuas supaya browser mendaftarkannya.
2. Buka menu. Bagian "Setir & pedal" menampilkan satu blok per gamepad: "Terdeteksi: <nama perangkat>", peran yang dipetakan ke perangkat itu, axis, dan tombol yang aktif. Shifter yang belum dipetakan menampilkan "Shifter belum dikalibrasi. Hubungkan shifter lalu klik Kalibrasi shifter."
3. Klik **Kalibrasi shifter**. Langkahnya:
   - "Biarkan tuas di NETRAL, lalu klik Lanjut."
   - "Masukkan tuas ke GIGI 1." sampai GIGI 6, lalu R. Gigi 1 wajib. Gigi 2 sampai 6 dan R boleh dilewati (klik Lewati), misalnya untuk shifter 5 percepatan. Mode shifter (tombol, keyboard, atau axis) ditentukan dari langkah gigi 1. Tombol atau kode yang sudah dipakai gigi lain ditolak dengan pesan, misalnya di mode tombol "Tombol #n sudah dipakai gigi m, menunggu yang lain" (teks persisnya berbeda untuk keyboard dan axis).
   - "Opsional: pasang REM TANGAN (posisi P di shifter), atau klik Lewati."
   - Selesai: toast "Kalibrasi shifter tersimpan". **Batal** tidak mengubah kalibrasi lama.
4. Kalibrasi shifter tidak menghapus kalibrasi setir, dan sebaliknya. Kalibrasi setir lama (`setengah-kopling.mapping.v1`) dibaca dan dipindah ke bentuk baru otomatis, jadi tidak perlu diulang.

Aturan tuas di game (meniru mobil manual):
- Injak kopling penuh dulu, baru masukkan tuas ke gigi. Kalau tuas masuk gigi tanpa kopling, mobil tetap di N dan layar menampilkan "Tuas ke netral, injak kopling, masukkan lagi". Bawa tuas ke netral, injak kopling, lalu masukkan lagi. Menginjak kopling saja, dengan tuas tetap di gigi, tidak memasukkan gigi.
- Pindah dari gigi ke gigi lain langsung tanpa melewati netral dihitung sebagai gerakan tuas baru, jadi aturan yang sama berlaku.
- Tuas ke netral selalu diterima.
- Gigi R hanya masuk saat mobil hampir diam.
- Awal skenario dan reset (Backspace) selalu mulai di N. Kalau tuas sedang di gigi saat itu, bawa ke netral dulu.
- Selama tuas diam, tombol keyboard 1–6/N/R dan tombol gigi naik/turun di setir tetap bisa mengganti gigi.

Rem tangan dari posisi P: selama posisi P di shifter aktif, rem tangan menyala, sama seperti menahan Spasi. Kode memperlakukan P sebagai saklar yang tetap di posisinya. Kalau shifter-mu mengembalikan P sendiri, rem tangan hanya menyala selama ditahan (belum ada mode "tekan sekali = ganti status").

**Reset mapping** (di menu) menghapus semua kalibrasi tersimpan, setir dan shifter, lalu kembali ke bawaan. Panel kembali menampilkan "Shifter belum dikalibrasi...".

## Struktur

| File | Isi |
|---|---|
| `src/world.js` | Geometri bundaran 4 lengan (lalu lintas kiri, putaran searah jarum jam), query posisi jalan, jalur AI |
| `src/world-scene.js` | Scene three.js: cahaya, jalan, marka, area latihan tanjakan di tenggara, rambu, pohon, rumah |
| `src/car.js` | Model sepeda kinematik dengan batas grip, pitch dan tinggi mobil mengikuti tanjakan |
| `src/car-mesh.js` | Mesh mobil, kokpit setir kanan, lampu, dan view yang menyalin posisi mobil pemain dan AI ke scene |
| `src/hills.js` | Model tinggi area latihan tanjakan (tiga lajur 8/12/18%), modul murni |
| `src/traffic.js` | AI: ikut jalur, beri jalan ke kanan di garis give-way, jaga jarak, sein ala UK |
| `src/devices.js` | Daftar gamepad: cari lewat `id`, pilih setir untuk peran tanpa perangkat eksplisit |
| `src/mapping.js` | Mapping input di `localStorage` (kunci `.v2`), migrasi dari `.v1`, reset |
| `src/shifter.js` | Posisi tuas dari tombol, keyboard, atau axis; aturan "netral dulu" tanpa kopling |
| `src/shifter-calib.js` | Wizard "Kalibrasi shifter" |
| `src/device-panel.js` | Isi panel perangkat di menu |
| `src/input.js` | Keyboard + semua gamepad (tiap peran membaca perangkatnya sendiri), wizard kalibrasi setir |
| `src/drivetrain.js` | Mesin, kopling, dan gigi manual: mesin mati, start, gigi bergesekan |
| `src/engine-curve.js` | Kurva torsi mesin |
| `src/auto-clutch.js` | Kopling otomatis saat pedal kopling tidak dipakai |
| `src/ffb.js` | Protokol FFB G29 via WebHID + model gaya (self-centring, damping, rumble, benturan) |
| `src/scenario.js` | Skenario dan penguji: lajur kiri, arah putar, give-way, sein, kecepatan, salah exit |
| `src/render.js` | Renderer, kamera, dan scene three.js |
| `src/main.js` | Loop utama, HUD, minimap, audio |

## Perintah FFB yang dipakai

Laporan output 7 byte, set perintah "classic" Logitech (sama dengan yang dikirim driver Linux `hid-lg4ff`):

```
f8 81 lo hi 00 00 00   rentang putar (derajat)
f5 00 00 00 00 00 00   autocenter bawaan OFF
11 08 xx 80 00 00 00   constant force slot 1 (0x80 = nol)
13 00 00 00 00 00 00   stop
f8 12 mm 00 00 00 00   LED RPM (bitmask 5 LED)
```

Arah tanda byte `xx` belum diverifikasi di hardware, karena itu ada toggle invert.
