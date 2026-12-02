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

Kontrol keyboard: W/S gas-rem, A/D setir, Q/E sein, Shift kopling, 1–5/N/R gigi, I start mesin, Spasi rem tangan, Z/C lihat kiri/kanan, Esc jeda, Backspace reset mobil ke posisi awal.

Menu punya kartu **Latihan tanjakan**: area latihan terpisah dengan tiga tanjakan 8%, 12%, dan 18%. Berhenti di tanjakan, tahan rem tangan (Spasi), lalu berangkat dengan setengah kopling dan gas. Backspace mengembalikan mobil ke posisi awal.

Sesudah kode berubah, muat ulang paksa: Windows/Linux Ctrl+F5 atau Ctrl+Shift+R, macOS Cmd+Shift+R. `python3 -m http.server` tidak mengirim Cache-Control, jadi Chrome bisa memakai modul lama dan game membeku. Kalau muat ulang paksa belum cukup: DevTools → Network → centang Disable cache, lalu reload.

## Setup G29

1. Colok G29, tunggu kalibrasi internal setir selesai (setir berputar sendiri).
2. Di menu, tekan tombol apa pun di setir. Browser baru menampilkan gamepad setelah ada input pertama.
3. **Kalibrasi setir**: wizard mendeteksi axis setir (termasuk arah), gas, rem, kopling (opsional), lalu tombol sein kiri/kanan, tombol opsional gigi naik, gigi turun, dan start mesin, lalu reset. Hasil disimpan di `localStorage`.
4. Kalau belum pernah kalibrasi, kopling diambil dari tebakan axis 1; kalau kalibrasi lama melewati kopling, kopling otomatis. Kalibrasi ulang sebelum mencoba kopling.
5. **Hubungkan G29**: dialog WebHID muncul, pilih G29. Setelah itu tersambung otomatis di kunjungan berikutnya.
6. Tekan **Tes**. Setir harus terdorong ke kanan lalu ke kiri. Kalau terbalik, centang **Balik arah FFB**.

Catatan per platform:
- **macOS**: kalau Logitech G HUB sedang memegang perangkat, WebHID bisa gagal membuka atau perintah FFB bisa bentrok. Tutup G HUB saat mencoba.
- **Saklar PS3/PS4 di G29**: kalau wheel muncul dengan PID `0xc294` (mode kompatibilitas), kode mengirim perintah ganti ke mode native lalu menyambung ulang otomatis.
- Pedal G29 di beberapa browser terbaca `0` sampai diinjak pertama kali. Injak tiap pedal sekali setelah mencolok.

## Struktur

| File | Isi |
|---|---|
| `src/world.js` | Geometri bundaran 4 lengan (lalu lintas kiri, putaran searah jarum jam), area latihan tanjakan di tenggara, query posisi jalan, jalur AI |
| `src/car.js` | Kokpit setir kanan, model sepeda kinematik dengan batas grip, pitch dan tinggi mobil mengikuti tanjakan |
| `src/hills.js` | Model tinggi area latihan tanjakan (tiga lajur 8/12/18%), modul murni |
| `src/traffic.js` | AI: ikut jalur, beri jalan ke kanan di garis give-way, jaga jarak, sein ala UK |
| `src/input.js` | Keyboard + Gamepad API, wizard kalibrasi |
| `src/drivetrain.js` | Mesin, kopling, dan gigi manual: mesin mati, start, gigi bergesekan |
| `src/engine-curve.js` | Kurva torsi mesin |
| `src/auto-clutch.js` | Kopling otomatis saat pedal kopling tidak dipakai |
| `src/ffb.js` | Protokol FFB G29 via WebHID + model gaya (self-centring, damping, rumble, benturan) |
| `src/scenario.js` | Skenario dan penguji: lajur kiri, arah putar, give-way, sein, kecepatan, salah exit |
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
