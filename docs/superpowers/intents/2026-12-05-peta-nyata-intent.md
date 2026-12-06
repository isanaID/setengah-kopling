---
status: disetujui
audit: lulus
---

MAKSUD
  Peta jalan hasil kemudipeta bisa dipakai sebagai tempat mengemudi di Setengah Kopling,
  dan kedua proyek saling menggunakan peta yang sama. Kartu ini = SPRINT 1 (fondasi).

KONTEKS TERBACA
  setengah-kopling: HANDOFF.md, src/world.js (roadQuery analitik), src/hills.js
    (heightAt analitik), pemakaian di main.js/car.js; git log -5
  kemudipeta: craft.json, builder/services.js (Nominatim, OSRM, Overpass),
    builder/track/ac-track.js (mode route & area → zip AC .kn5), builder/pricing.js
    (LIMITS), builder/track/elevation.js (Open-Meteo 90 m)

BUKAN INI (sprint 1)
  - Bukan membaca .kn5 ke three.js; yang dipakai bersama adalah data, bukan mesh AC
  - Bukan ambil OSM live saat menyetir; peta dibake jadi peta.json, simulator jalan offline
  - Bukan menghapus bundaran & area tanjakan; peta nyata jadi pilihan tambahan
  - Persimpangan rapi → sprint 2; lalu lintas AI → sprint 3; skenario penguji → sprint 4
  - Bukan bangunan, pohon, rambu, lampu lalu lintas
  - Bukan repo ketiga; inti peta tinggal di repo kemudipeta (cara a)

SELESAI KALAU
  - Inti peta: modul JS murni (tanpa three.js/DOM) di repo kemudipeta, disalin ke
    vendor/ Setengah Kopling; menghasilkan dan membaca peta.json versi 1
  - Mode C di builder kemudipeta: klik A→B (OSRM) + semua jalan OSM di koridor
    sepanjang rute, rute utama ditandai
  - Tombol "Setir di Setengah Kopling" di kemudipeta membuka simulator dengan peta itu
  - Di Setengah Kopling peta bisa dipilih dan disetir: mobil mengikuti ketinggian,
    aspal/bahu/rumput terdeteksi, garis lajur kiri terlihat, persimpangan tumpang
    sederhana bisa dilewati dan dibelokkan
  - Panduan rute A→B: rute utama disorot (minimap/jalan), tanda finis di B
  - Zip Assetto Corsa kemudipeta dibangun dari peta.json yang sama
  - Satu rute contoh 2–3 km di kota Indonesia (tanjakan + persimpangan) dipilih Claude
    dan disertakan; FPS di PC Windows dicek pemilik (batas ukuran peta diukur, bukan ditebak)

BELUM SAYA TAHU (diputuskan di brainstorming, bukan ditebak di sini)
  1. Lebar & jumlah lajur: tag OSM atau seragam per kelas jalan
  2. Resolusi ketinggian: 90 m Open-Meteo cukup atau perlu dihaluskan
  3. Cara tombol kemudipeta menyerahkan peta ke simulator (URL, unduh berkas, LAN)
  4. Batas ukuran koridor/rute dan cara mengukurnya di Windows

BACAAN LAIN
  A) DIPILIH: pipeline data bersama → peta.json → loader di Setengah Kopling
  B) Builder pindah ke dalam simulator (tidak dipilih)
  D+E+F) DIPILIH bersama A: inti bersama, kemudipeta → simulator, peta → Assetto Corsa

LANJUTAN (kartu sendiri nanti)
  Sprint 2 persimpangan rapi · Sprint 3 lalu lintas AI · Sprint 4 skenario penguji

AUDIT BALIK
  Bukan baca .kn5                         tercakup — spec §2 bukan-tujuan, §4
  Bukan OSM live saat menyetir            sengaja dibuang — pemilik memilih pendekatan C (live di luar
                                          paket saat online, cache), spec §4/§5
  Bundaran & tanjakan tetap               tercakup — spec §2, §5 dunia aktif
  Simpang rapi/AI/penguji → sprint 2–4    tercakup — spec §2
  Bukan bangunan/pohon/rambu              tercakup — spec §2; format bisa diperluas §5 extras
  Bukan repo ketiga (cara a)              tercakup — spec §5 pemilik
  Inti peta JS murni + vendor/            tercakup — spec §2 tujuan 1, §5, §7
  Mode C di kemudipeta                    tercakup — spec §2 tujuan 2
  Tombol Setir di Setengah Kopling        tercakup — spec §5 penyerahan peta
  Menyetir: ketinggian, zona, lajur kiri  tercakup — spec §2 tujuan 3, §5 zona
  Panduan rute A→B + finis                tercakup — spec §2 tujuan 4, §5 HUD
  AC dari peta yang sama                  tercakup — spec §2 tujuan 6, §5 AC export
  Rute contoh 2–3 km                      dikoreksi — Dago ±4–5 km (tanjakan + simpang), spec §5
  FPS Windows / ukuran diukur             tercakup — spec §6 gerbang dengan angka
  Q1 lebar & lajur                        tercakup — spec §5 (tag OSM, bawaan per kelas)
  Q2 resolusi ketinggian                  tercakup — spec §5 (Terrarium ~30 m, gantikan 90 m)
  Q3 penyerahan peta                      tercakup — spec §5 (zip + Buka peta + IndexedDB)
  Q4 batas ukuran                         tercakup — skala puluhan km (pemilik), petak §5, gerbang §6
