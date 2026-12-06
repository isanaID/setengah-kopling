# Task 0 sprint 2: ukur paket Dago dan kamera atas untuk QA (2026-12-06)

Skrip: `node scripts/measure-junctions.mjs` (membaca `assets/maps/dago.peta.zip` lewat `openPack` → `readPack`).
Definisi: **titik bersama** = koordinat sama pada kisi 0,1 m dalam satu petak, dari paling sedikit dua jalan berbeda.
**Lengan** = 2 untuk titik tengah sebuah jalan, 1 untuk ujungnya (T = 3, perempatan = 4). **Tikungan tajam** = belok
> 90° di satu titik, atau antara segmen i dan i+2. **Segitiga aspal** = jumlah indeks aspal semua lapisan lebar
`tileGeometry` ÷ 3. Waktu = median 5 kali `tileGeometry`, tanpa rute; kolom `ms+rute` dengan `index.route.lonlat`.
Semua koordinat di bawah dalam meter sesi (`makeProjection(...index.origin)`, petak lokal → lon/lat → sesi, ruling R6).

## Angka per petak (18 petak, origin 107.61600, −6.88100, baseHeight 725,3 m)

```
petak            jalan oneway  2-lng 3-lng 4-lng 5+lng  <12m  tajam  segitiga   ms  ms+rute
16/52358/34025     162     36     41   104    11      0    41      4     27459  11.61    10.92
16/52357/34025      77     11     18    45     4      0     7      0     18584   6.59     6.40
16/52358/34026     157     60     41    84    11      1    18      4     34771  10.58    10.20
16/52357/34026     170     29     39    98     9      0    12      1     38021  11.40    11.62
16/52358/34024     208     58     41   131    13      0    44      7     37186  12.54    13.30
16/52357/34024     137     18     36    87     5      0    28      4     25118   8.96     8.72
16/52358/34023     176     12     20   143     5      0    22     13     37593  12.83    12.27
16/52359/34024     147     14     29    88     6      0     8      3     29532   9.60     9.66
16/52359/34023     152      5     27   100     9      0    16      3     35790  10.87    11.40
16/52358/34022     113      0     16    63     2      0     3      2     22267   7.92     7.69
16/52359/34022     153      6     24    85    15      0    22      5     30542   9.89     9.84
16/52359/34021     130     24     16    85     8      0    26      3     26556   8.91     9.01
16/52360/34022      82      0     12    42     5      0     4      2     20270   6.59     6.93
16/52360/34021      45      6      7    22     1      0     3      0     12567   4.33     4.26
16/52359/34020      65      1     17    33     4      0     3      2     19852   6.17     6.35
16/52360/34020      78      3     15    46     1      0     6      2     22960   7.08     7.15
16/52358/34021      85      0     10    55     2      0     2      1     16063   5.86     5.79
16/52358/34020      34      2      5    25     0      0     2      1     13280   4.51     4.49
JUMLAH            2171    285    414  1336   111      1   267     57    468411
Petak terberat: 16/52358/34023, 12.83 ms (tanpa rute), 12.27 ms (dengan rute)
```

Ringkasan: 2171 jalan, 285 `oneway` (13%). Titik bersama: 414 dua-lengan (sambungan way), 1336 tiga-lengan (T),
111 empat-lengan, 1 lima-lengan. 267 pasangan simpul ≥ 3 lengan berjarak < 12 m (simpang yang bergandengan, terbanyak
di petak 52358/34024: 44 dan 52358/34025: 41). 57 tikungan tajam (tiap sudut dihitung sekali; 40 di antaranya tidak berpuncak di titik bersama, 24 punya segitiga terbalik di jendela ±10 m). 468 411 segitiga aspal seluruh paket.
Titik bersama dihitung per petak: simpang di dalam margin 20 m muncul di dua petak (mis. T Tamansari × Ganesha
di tepi 34025/34026), jadi jumlahnya sedikit lebih besar dari jumlah simpang nyata.

## Temuan yang menggeser asumsi brief
- **Angka 1710 segitiga tidak ditemukan**, dan angka per jalan utuh bukan ukuran satu tikungan. Terukur per tikungan:
  jendela ±10 m di sepanjang jalan dari puncak tikungan (segmen yang melintasi batas ikut utuh), jalan sendirian di petaknya:
  42 sampai 126 segitiga per tikungan di 57 tikungan (4 tikungan jatuh di margin petak dan bernilai 0, digambar petak tetangga); jalan utuh terbanyak 1233 (Jalan Bangbayang, 323,8 m), tapi hanya ±74
  segitiganya di sekitar belok 95,7°. Tak satu pun tikungan, jendela maupun jalan utuh, bernilai 1710 (peninjau: tak satu dari 2171 jalan).
  Patokan Task 3 memakai dua angka per tikungan: segitiga aspal di jendela dan **segitiga terbalik** (belitan XZ berlawanan
  dengan mayoritas, kriteria Task 3 Step 4); lihat spot 9, 10, 13 di bawah.
- **Rute tidak pernah keluar dari badan jalan.** 1930 sampel (tiap 2 m) di sepanjang rute semuanya zona `road`,
  jarak terjauh dari garis tengah 1,95 m. "Rute meninggalkan jalan" jadi berarti rute berpindah jalan:
  41 pergantian id jalan di bawah rute, 20 dengan nama berbeda (belok di simpang).
- Waktu `tileGeometry`: 4 sampai 12 ms per petak (median ±8,3 ms). Dua petak terberat, 52358/34024 (208 jalan) dan
  52358/34023 (176 jalan), selisih < 0,4 ms dan bergantian di atas antar run (11,5 sampai 11,9 ms), jadi angka
  tepatnya bergeser ±0,4 ms. Anggaran 1,5 ms bagi `tileJunctions` ±13% dari petak terberat.

## Titik kamera QA (meter sesi; h = tinggi kamera di atas tanah: 60 m lalu 25 m)

Pasang dengan `__sim.car.reset(x, z, 0)`, `__sim.map.streamer.update(x, z)`, tunggu petak `ready`, lalu
`__sim.topView(x, z, 60)`; kembali ke kokpit `__sim.topView(null)`. Kursi pengemudi: `car.reset(x, z, h)` dengan arah
sepanjang jalan. Ketinggian tanah titik dari `heightAt` ditulis supaya QA tahu skalanya.

| # | Nama | x | z | h | Jenis cacat (yang diperiksa) | Petak |
|---|---|---|---|---|---|---|
| 1 | Simpang 4-lengan Teuku Umar × Djuanda (di rute) | −302,05 | 1161,74 | 60 / 25 | 4 lengan: aspal dan garis tepi tiap jalan menembus simpang | 52358/34025 |
| 2 | Simpang 4-lengan Djuanda × Dipatiukur | −244,15 | 465,62 | 60 / 25 | 4 lengan di jalan primary, dua jalan lebar | 52358/34024 |
| 3 | Simpang T Djuanda × Tubagus Ismail | −160,55 | 273,22 | 60 / 25 | 3 lengan, jalan primary, lintas jalan sempit | 52358/34024 |
| 4 | Simpang T Hasanudin × Tengku Angkasa | 5,97 | 1533,96 | 60 / 25 | 3 lengan, jalan tertiary | 52358/34026 |
| 5 | Simpang di tepi petak, Ganesha × Djuanda 4-lengan (di rute) | −328,94 | 1412,66 | 60 / 25 | Simpang di batas petak 34025/34026: dua petak menggambar simpang yang sama | 52358/34026 |
| 6 | Simpang di tepi petak, T Tamansari × Ganesha | −834,04 | 1419,34 | 60 / 25 | Simpang T di batas petak yang sama, di tepi 52357 | 52357/34026 |
| 7 | Sambungan way Teuku Umar | 53,66 | 1201,84 | 60 / 25 | 2 lengan: dua way bertemu ujung ke ujung, sambungan aspal dan garis tengah | 52358/34025 |
| 8 | Sambungan way Jalan Layang Prof. Mochtar (trunk) | −16,74 | 1990,16 | 60 / 25 | Sambungan way di jalan layang (tanah datar di bawahnya, h 19,2 m) | 52358/34026 |
| 9 | Tikungan tajam berlipat, residential id 337086862 titik 7: belok 90,9°; jendela ±10 m **118 segitiga, 25 terbalik** (jalan utuh 670). Puncak tidak dipakai jalan lain, simpang terdekat 20,9 m | 151,84 | −728,44 | 60 / 25 | Sisi dalam tikungan berbalik/berlipat; patokan Task 3 | 52359/34022 |
| 10 | Tikungan tajam, service id 565267379 titik 8: belok 108,2°; jendela ±10 m **82 segitiga, 5 terbalik** (jalan utuh 174). Puncak tidak dipakai jalan lain, simpang terdekat 25,4 m | 475,63 | −1087,98 | 60 / 25 | Belok paling tajam yang bukan titik simpang; patokan Task 3 | 52359/34021 |
| 11 | Rute berpindah jalan: service → Jalan Hasanudin | −277,58 | 1529,59 | 60 / 25 | Garis rute memotong simpang, bukan jalan lurus | 52358/34026 |
| 12 | Rute berpindah jalan: Hasanudin → Djuanda (rute belok) | −337,36 | 1525,18 | 60 / 25 | Garis rute dan garis tengah di simpang | 52358/34026 |
| 13 | Tikungan tajam terbesar di titik simpang, Gang III id 337211224 titik 36: belok 133,3°; jendela ±10 m **112 segitiga, 18 terbalik** (jalan utuh 620). Puncak dipakai jalan lain (jadi permukaan simpang di Task 4) | 111,75 | 686,32 | 60 / 25 | Tikungan tajam yang jadi simpang: dipakai membandingkan hasil Task 3 dan Task 4 | 52359/34024 |

Kebutuhan brief terpenuhi: ≥ 2 simpang 4-lengan (1, 2), ≥ 2 simpang T (3, 4), ≥ 1 di tepi petak (5, 6),
≥ 1 sambungan way (7, 8), ≥ 1 tikungan tajam (9 dan 10 berpuncak bukan di titik bersama dan bukan di dekat simpang; 13 adalah belok terbesar, di titik simpang), ≥ 1 rute meninggalkan jalan (11, 12; lihat catatan
"rute tidak keluar dari badan jalan": diartikan sebagai berpindah jalan).
Tangkapan layar `topView` yang saya ambil sendiri (cek manual Step 3, bukan "sebelum"): titik 1 dari 60 m
(`.playwright-mcp/task0-topview-dago-4arm.png`), lalu `topView(null)` kembali ke kokpit.

## Keputusan
- `tileJunctions` boleh memakai paling banyak **1,5 ms untuk petak terberat** (52358/34024: 208 jalan, 185 simpul bersama; 52358/34023: 176 jalan, 168)
  bila dipanggil sinkron di `addTile`. Kalau Task 1–2 melewatinya, controller menambahkan task pemindahan
  (antrean berbatas waktu) ke antrean sebelum Task 5. Graf simpang belum ada, jadi yang tercatat di sini hanya baseline
  `tileGeometry`: 4 sampai 12 ms per petak (median ±8,3 ms), petak terberat ±12 ms (selisih run ke run ±0,4 ms).
- Angka 1710 segitiga tidak dipakai sebagai patokan. Patokan tikungan untuk Task 3 (per tikungan, jendela ±10 m, jalan sendirian
  di petaknya, `node scripts/measure-junctions.mjs`): spot 9 **118 segitiga / 25 terbalik**, spot 10 **82 / 5**, spot 13
  **112 / 18**. Total 468 411 segitiga aspal di paket. "Turun jauh" dibaca pada segitiga di jendela dan segitiga terbalik
  menjadi 0, bukan pada jalan utuh.
