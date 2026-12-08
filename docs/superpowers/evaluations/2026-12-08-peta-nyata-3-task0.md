# Peta nyata sprint 3 — Task 0: pemeriksaan data paket Dago

**Tanggal:** 2026-12-08 · **Paket:** `assets/maps/dago.peta.zip` (18 petak) · **Gerbang:** ≥ 95 % pasangan antarpetak → **LULUS (100 %)**

Diukur dengan skrip sementara (scratchpad, tidak di-commit) di atas `openPack` + `RealWorld` + `roadTouches` inti.

## Jalan

- 2171 jalan (potongan per petak), 46 284 titik. Per petak paling banyak 208 jalan / 3766 titik → dengan
  `INDEX_POINTS_PER_STEP = 400`, satu petak terbesar butuh ~10 langkah antrean.
- `oneway`: 285 jalan = **13,1 %** (cocok dengan handoff).
- Kelas: residential 712, service 680, living_street 468, tertiary 91, primary 86, secondary 67,
  unclassified 18, primary_link 16, trunk 12, trunk_link 12, track 7, secondary_link 2.
  Service + living_street = 53 % jalan: kecepatan jelajah 5 m/s untuk keduanya akan dominan di gang.
- Titik temu: 1450 dengan ≥ 3 lengan, 416 sambungan 2 lengan.

## Pasangan antarpetak (aturan spec §5.1)

Untuk tiap jalan yang melintasi tepi kotak petak ke petak tetangga yang ada di paket, titik garis tengah
1 m sesudah tepi (diikuti sepanjang polyline jalan itu sendiri) diproyeksikan ke jalan ber-`id` sama di
petak tetangga, syarat ≤ 1 m dan beda arah < 30°.

| Ukuran | Nilai |
|---|---|
| Penyeberangan tepi ke petak di paket | 193 |
| Pasangan ditemukan | **193 (100 %)** |
| Penyeberangan ke petak di luar paket (petak live) | 71 — tidak ada lanjutan sampai petak itu dimuat dan terindeks |
| Jalan yang berakhir < 1 m sesudah tepi | 11 — ujungnya dimiliki petak tetangga; tidak ada pasangan, mobil berhenti/berbalik di sana |

Catatan pengukuran: percobaan pertama memproyeksikan titik 10 m **lurus** dari tepi, dan hanya 76,9 %
berpasangan, karena titik lurus keluar dari jalan yang menikung. Diukur sepanjang polyline, 100 %.
**Akibat untuk rancangan:** `handover` harus memproyeksikan **titik garis tengah posisi mobil**
(`pointAt(pos)`), bukan `x, z` mobil yang sudah bergeser `width/4` ke kiri; offset lajur 1,6–2,3 m akan
selalu gagal syarat ≤ 1 m.

## Garis dasar R42 (miring melintang di jalan)

`rollAt(x, z, h, 1.5)` pada garis tengah jalan (zona `road`, tanah dimuat ±3 m), tiap 2 m, 76 180 sampel:

| | |
|---|---|
| Median | 2,83° |
| 10 % teratas | ≥ 10,05° |
| 1 % teratas | ≥ 19,35° |
| Sampel > 5° | 21 373 (28 %) |
| Terbesar | 29,25° di Jalan Ir. H. Djuanda (767, −1793,2), dekat Jalan Jajaway |

Angka 10,06° di handoff adalah `car.roll` mobil pemain saat menyetir; ini `rollAt` mentah di garis tengah.
Kontrak R42 tetap memeriksa `car.roll` < 2° di jalan lurus; titik (767, −1793,2) dipakai sebagai lokasi uji.

## Koreksi rencana dari pemeriksaan ini

1. `growRoadTouches` / `roadTouches` tidak diekspor `vendor/peta-inti/index.js`; impor langsung dari
   `vendor/peta-inti/junctions.js`.
2. `handover(pos, x, z)` menjadi `handover(pos)`: memakai titik garis tengah `pointAt(pos)` dan
   `tileKeyAt` titik itu.
