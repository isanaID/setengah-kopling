# Smoke integrasi peta nyata dan gerbang FPS (Task 12)

Singkatan: HUD (head-up display, panel angka di layar), FPS (frame per detik), CDP (Chrome DevTools Protocol).

Ada dua bagian. Bagian A bisa dijalankan ulang di Mac tanpa hardware. Bagian B adalah gerbang FPS
yang hanya bisa diukur pemilik di PC Windows. Tag `peta-nyata-complete` menunggu Bagian B lulus;
sampai itu sprint berstatus `peta-nyata-code-complete`.

## Bagian A: smoke otomatis (Mac, Chrome headless)

Skrip: `tests/smoke-peta-nyata.mjs`. Ia tidak ikut `npm test` karena butuh Chrome dan server statis.

1. Sajikan repo: `bunx serve -l 8765 .` (atau `python3 -m http.server 8765`) dari akar repo.
2. Jalankan dengan Playwright mana pun yang terpasang (paket `playwright-core`, Chrome lokal):
   `PLAYWRIGHT_CORE=<folder>/node_modules/playwright-core node tests/smoke-peta-nyata.mjs`
   Env opsional: `SK_URL` (bawaan `http://localhost:8765/`), `OUT` (bawaan `.playwright-mcp/task12/`).
3. Skrip mematikan cache HTTP lewat CDP, membuka simulator dengan IndexedDB kosong, mengeklik
   **Mulai Dago** di daftar peta, lalu memindahkan mobil tiap 50 m sepanjang rute. Di tiap titik ia
   menunggu petak di bawah mobil siap (`streamer.whenSettled`) sebelum `roadQuery`. Sesudah sampai di
   B ia menekan Esc dan memulai skenario bundaran pertama dari menu.
4. Hasilnya: satu baris `PASS`/`FAIL` per pemeriksaan, `SMOKE PASS` atau `SMOKE FAIL` di akhir
   (kode keluar 0 atau 1), `smoke.json`, dan tiga tangkapan layar di folder `OUT`.

Pemeriksaannya:

| Pemeriksaan | Lulus kalau |
|---|---|
| Daftar | "Dago · N petak · contoh" tampil walau IndexedDB kosong |
| Overlay FPS | baris overlay `F` berakhir dengan "· sejak mulai: N" |
| Paket | `assets/maps/dago.peta.zip` dijawab server dengan status 200 |
| (a) | tiap titik rute (tiap 50 m, plus B) memberi zona `road` dan petaknya siap |
| (b) | `car.y` naik ≥ 20 m dari A ke B (tanjakan Dago); beda `heightAt` ikut dicetak |
| (c) | jumlah petak berstatus siap tidak pernah > 30 |
| (d) | baris kedua HUD berbunyi "Sampai di B" |
| Bundaran | dunia kembali `roundabout`, sesi peta `null`, penguji berjalan, menu tertutup, banner sama dengan instruksi penguji |
| Konsol | tidak ada galat halaman atau konsol (kecuali 404 `favicon.ico` dari browser sendiri) |
| IndexedDB gagal | di context kedua `indexedDB.open` dibuat gagal; Dago tetap terdaftar dan baris galat penyimpanan tampil |

Hasil terakhir dicatat di `.superpowers/sdd/2026-12-05-peta-nyata/task-12-report.md`.

Pemeriksaan "Konsol" bisa gagal hanya karena galat jaringan Overpass (`overpass-api.de`, `maps.mail.ru`):
streamer meminta petak di luar paket ke internet, dan server itu kadang menjawab 502 atau 504. Itu bukan
galat aplikasi. Galat lain di pemeriksaan itu tetap temuan.

## Bagian A2: smoke otomatis sprint 2 (rem tangan, simpang, roll)

Skrip: `tests/smoke-peta-nyata-2.mjs`, cara menjalankannya sama dengan Bagian A
(`PLAYWRIGHT_CORE=… node tests/smoke-peta-nyata-2.mjs`). `OUT` bawaan `.playwright-mcp/sprint2-final/`.
Urutannya: menu → **Mulai Dago**, lalu:

| Pemeriksaan | Lulus kalau |
|---|---|
| (a1) | di A tag "Rem tangan terkunci" tampil, dan mobil bergeser < 0,01 m selama 3 s sambil `W` ditahan di gigi N. A datar (pitch 0,05°), jadi bagian "diam" ini lulus juga tanpa rem tangan; yang menjaga kunci adalah tag-nya, dan daya tahan rem tangan di tanjakan dijaga `tests/drivetrain-slope.test.js` (12 %, 10 s) |
| (a2) | Space ditahan (paling lama 3 s, lama tahanan dicetak) menyembunyikan tag |
| (e) | putaran rute tiap 50 m sampai B; baris kedua HUD berbunyi "Sampai di B" |
| (b) | di simpang 1–6 evaluasi Task 0 ada entri `junctions()` dalam 5 m, `junctionAt(j.x, j.z).id === j.id`, dan `roadQuery` memberi `zone: 'road'` dengan `junction === j.id` (cincin 16 sudut × 6 jari-jari, kalau kosong grid 0,1 m dalam ±12 m) |
| (c) | `junctions()` berisi paling sedikit 2 entri dan tidak ada dua entri yang berjarak ≤ 0,3 m |
| (d) | di titik lereng tanah (444,34; −1114,48), arah 169°, `|car.roll|` > 1° |
| (g) | tangkapan layar kursi pengemudi dan tampak atas (60 m) di 13 titik Task 0, petaknya sudah tergambar |
| (f) | Esc → skenario bundaran pertama: `car.roll === 0` di 10 frame dan tag tidak tampil |

Galat konsol dicetak, dan pemeriksaan terakhir gagal untuk galat apa pun yang teksnya tidak menyebut host Overpass (`overpass-api.de`, `maps.mail.ru`, `private.coffee`); `pageerror` selalu gagal. Aturan ini sengaja lebar: log "No Overpass server" dari app juga lolos. Satu ketukan
Space 0 ms tidak melepas rem tangan (batas F2, Task 7); skrip menahan tombolnya.

## Bagian B: gerbang FPS (pemilik, PC Windows dengan G29)

Gerbang dari spec §6: rata-rata FPS di peta nyata ≥ 90% FPS dasar bundaran, dan tidak ada frame
> 33 ms saat melintasi batas petak, pada putaran sekitar 5 km dengan 80 km/j.

Overlay `F` menampilkan: `FPS 59 · terlama 40 ms · >33 ms: 1 · sejak mulai: 3`.

- `FPS` dan `terlama` dihitung atas 5 detik terakhir.
- `>33 ms` menghitung frame lambat dalam 5 detik terakhir.
- `sejak mulai` menghitung semua frame lambat sejak skenario atau peta terakhir dimulai. Angka ini
  dinolkan tiap kali tombol Mulai atau skenario ditekan, tetapi ikut menghitung frame lambat saat
  petak pertama dimuat. Karena itu dibaca dua kali: sekali tepat sesudah Mulai (langkah 2, sesudah
  diam 10 detik) dan sekali di akhir putaran A → B → A (langkah 2, butir 6). Gerbang hanya menilai
  selisih kedua angka itu, dan selisihnya harus 0.

### Langkah 1: FPS dasar bundaran (kalau belum ada)

1. `git pull`, sajikan repo di `http://localhost:8765`, buka di Chrome, muat ulang dengan Ctrl+F5.
2. Tutup tab dan aplikasi lain yang berat. Jendela Chrome dibuat sama besar dengan saat mengukur peta.
3. Mulai skenario bundaran pertama, tekan `F`, menyetir biasa selama 2 menit.
4. Baca `FPS` tiga kali (menit ke-1, ke-1,5, ke-2) dan ambil rata-ratanya. Itu FPS dasar.
5. Tulis angkanya di `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md` beserta tanggal, GPU,
   ukuran jendela, dan versi Chrome.

### Langkah 2: putaran Dago A → B → A

1. Di menu, bagian **Peta nyata**, tekan **Mulai** di baris "Dago · 18 petak · contoh". Tidak perlu
   membuka berkas apa pun; paketnya ikut repo di `assets/maps/dago.peta.zip`.
2. Tekan `F` supaya overlay tampil, lalu jangan menyetir selama 10 detik sesudah Mulai, supaya petak
   pertama selesai dimuat. Sesudah 10 detik itu, baca `sejak mulai` sekali dan catat sebagai angka
   awal. Frame lambat sebelum titik ini adalah pemuatan awal, bukan perlintasan batas petak, jadi
   tidak dihitung.
   **Cek rem tangan (sprint 2):** sejak Mulai, tag "Rem tangan terkunci · tekan rem tangan untuk
   melepas" tampil. (A datar, jadi mobil diam di gigi N belum membuktikan rem tangannya menahan.) Tarik rem tangan (tombol rem tangan
   shifter, atau tahan Space sebentar; ketukan yang sangat singkat bisa tidak terbaca): tag hilang. Catat
   ya/tidak untuk ketiganya.
3. Setir ke B mengikuti garis kuning dan HUD "Sisa … ke B", dengan kecepatan sekitar 80 km/j di ruas
   yang lurus. Rute naik dari Simpang Dago ke Terminal Dago sekitar 3,7 km.
4. Sesudah HUD menulis "Sampai di B", putar balik dan kembali ke A di jalan yang sama (sekitar 7,4 km
   total). HUD tidak memandu jalan pulang; ikuti garis kuning.
5. Selama menyetir, baca `FPS` tiap kira-kira 30 detik dan catat. Kalau `>33 ms` (jendela 5 detik)
   naik, catat tempatnya (nama jalan di HUD) supaya bisa dicocokkan dengan batas petak.
   **Cek simpang (sprint 2):** dua simpang titik Task 0 di rute dilewati (rute melintasi 83 cincin simpang seluruhnya): Djuanda × Ganesha (dekat A) dan
   Djuanda × Teuku Umar. Di keduanya aspal menyambung tanpa baji rumput, dan garis tepi jalan tidak
   menembus simpang. Di jalan Djuanda yang menanjak, mobil boleh miring mengikuti lereng (sampai
   sekitar 10°); itu lereng tanah, bukan kemiringan melintang jalan. Catat yang terlihat janggal
   beserta nama jalan di HUD.
6. Di A, baca `sejak mulai` sekali dan catat.

### Langkah 3: menilai dan mencatat

- **Lulus** kalau rata-rata catatan `FPS` ≥ 90% FPS dasar **dan** `sejak mulai` di akhir dikurangi
  angka awal dari langkah 2 sama dengan 0. Ini satu-satunya aturan lulus gerbang; `HANDOFF.md` dan
  handoff sprint merujuk ke sini.
- Tulis semua angka (FPS dasar, tiap catatan FPS, angka awal dan akhir `sejak mulai`, tempat frame
  lambat) di `docs/superpowers/evaluations/2026-12-05-peta-nyata-fps.md`, lalu kirim ke sesi Mac.
- **Gagal:** batasnya tidak dinaikkan. Pembangunan mesh petak dipindah ke Web Worker sebagai task
  tambahan dengan brief, verdict, review, dan QA sendiri.
- Tag `peta-nyata-complete` dibuat controller sesudah gerbang ini lulus; sebelum itu hanya
  `peta-nyata-code-complete`.
