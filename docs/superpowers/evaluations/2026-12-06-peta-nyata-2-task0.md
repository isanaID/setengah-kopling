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

## Sesudah Task 4 (2026-12-07)

Diukur dengan **objek petak baru** tiap run (`structuredClone`), karena memo `tileJunctions` (WeakMap per petak) dan
cache inti menyembunyikan biaya graf simpang di `scripts/measure-junctions.mjs`. Satu putaran pemanasan JIT tanpa
dicatat, lalu 5 run per petak, angka per petak = median 5 run. Node v22.23.2, 18 petak, dengan rute.
BASE = 8c921b8 (`git archive`), HEAD = pohon kerja Task 4. Langkah generator `tileGeometrySteps`: 0–1 tanah,
2 draper + `tileJunctions` + `junctionCuts`, 3 `joinedRuns` (HEAD; di BASE ikut di langkah run pertama), lalu satu
langkah per potongan run jalan, satu per simpang, lalu rute.

```
                                         BASE 8c921b8      HEAD Task 4
total petak terberat (ms)                27,24 (52358/34024)  36,59 (52358/34023)
total median 18 petak (ms)               19,07             24,09
langkah tileJunctions terberat (ms)      13,61             14,12   (tetap satu langkah sinkron sampai Task 4b, R25)
langkah tileJunctions median (ms)         8,99              9,48
langkah jalan terpanjang (ms)             0,97              0,55
langkah simpang/rute terpanjang (ms)      0,25              0,48
langkah tanah terpanjang (ms)             0,79              0,81
langkah > 1 ms di luar tileJunctions      tanah 5, jalan 6, simpang/rute 0 dari 11 105    tanah 8, jalan 3, simpang/rute 8 dari 21 610
```

- Langkah terpanjang di luar `tileJunctions` tetap ≤ ~1 ms: median 5 run per petak, petak terburuk HEAD 0,93 ms,
  BASE 0,97 ms. Langkah > 1 ms yang tersisa jarang (19 dari 21 610) dan tidak muncul di sebagian besar run petak yang
  sama (median per petak < 1 ms di semua petak); penyebabnya tidak diukur (dugaan: jeda GC).
- Satu run jalan yang terpotong di banyak simpang sempat menjadi satu langkah 1,37 ms (16/52359/34024, run 0: 181
  titik, 11 potongan; `trimmedRuns` sendiri 0,048 ms). Karena itu `roadLayerBuilder.add` kini jeda di antara
  potongan run; jumlah langkah naik dari 11 105 ke 21 610 (5 run × 18 petak).
- Total per petak naik ±5 ms (median) karena aspal cincin, garis kerb, dan pemotongan run. Biaya terbesar tetap
  langkah `tileJunctions`, yang dipecah ke antrean di Task 4b.
- `node scripts/measure-junctions.mjs` (memo aktif, angka lama tetap sebanding): segitiga aspal jalan 445 277
  (BASE 466 762; aspal cincin simpang terpisah), petak terberat 20,65 ms (BASE 14,46 ms).

Angka geometri Task 4 di seluruh Dago (skrip di scratchpad, rincian di laporan Task 4):
- `lines-bare.mjs` HEAD: **0** segitiga garis jalan di luar aspal dari 430 216 (BASE 0 dari 485 863). Dihitung juga
  garis kerb di atas aspal jalan + aspal simpang, hanya segitiga yang menghadap atas: 6 dari 56 083 segitiga garis kerb
  tidak di atas aspal (0,108 m², satu tempat di petak 16/52358/34022).
- Panjang kerb yang terletak > 0,1 m di dalam aspal jalan yang tergambar (R15): 2,98 m dari 17 013 m kerb, di 25
  simpul, terpanjang 0,58 m (16/52359/34021, simpul 4294:3615), semuanya di dekat ujung kerb (overlap aspal mulut).
- Segitiga menghadap bawah (R27, tidak digambar karena back face di-cull): aspal jalan 684, semuanya dalam 6 m dari
  ujung run terbuka (69,99 m²); garis jalan 83 (73 dalam 6 m); aspal simpang 19 (total 0,0002 m²); garis kerb 8
  (0,075 m²). Sesudah cull, sampel 0,05 m di jalur mulut (0,3 m di dalam cincin sampai 1,3 m di luar mulut, selebar
  jalan, di dalam kotak petak): 0 tak tertutup dari 13 261 960. **Koreksi (fix round 1, 2026-12-07): klaim "tidak ada
  rumput yang terlihat di mulut" salah.** Sampel itu hanya bergerak keluar dari ujung yang dipotong, jadi tidak melihat
  baji rumput di belakang ujung run yang dipotong keluar-cincin melewati mulut (review C1, QA: 15 baji 26,3 m²).
  Dua pemeriksaan, tidak ada yang seluruh area. (1) `cover-area.mjs` memeriksa di sekitar kotak tiap cincin (kotak
  diperlebar, sampel 0,2 m; wajib beraspal = di dalam cincin atau di badan jalan, dan aturan badan jalannya melewati
  titik tutup way tertutup) di 4d28bc2: **805 sampel tak tertutup (32,2 m², 22 klaster; angka "48 klaster" di versi
  sebelumnya salah, hasil ukur ulang 22)**. Sesudah fix round 1: 1 sampel (0,04 m²) dari 4 681 277 sampel wajib
  beraspal, di batas simpul 3494:2219 (16/52359/34021), 1,2 mm dari tepi cincin; dengan sampel 2 cm di tempat itu 0
  dari 209 664. (2) `nodes-dense4.mjs` memeriksa cakram rapat di sekitar tiap simpul; ia melihat baji simpul
  2870:994 (2,13 m² di 4d28bc2, sambungan way tertutup) yang tidak masuk daftar `cover-area.mjs`, dan tidak lagi
  mencantumkannya di 7c9f182. Ke-15 baji C1 QA: 26,32 m² → 0.
- Petak tepi (R24) pada simpang nyata Dago di margin dua petak: 24 simpang diperiksa (44 pasangan petak), 16 berbeda
  > 0,1 m di cincin dan kerb, terburuk 1,91 m (16/52359/34022 simpul 783:6075 lawan 16/52359/34023 783:45). Geseran
  0,05 m tidak mengubah apa pun (angka sama persis tanpa geseran); penyebab di dua kasus terburuk: satu lengan
  terpotong pendek oleh margin 20 m di salah satu petak, jadi mulutnya berbeda. Inti tidak diubah.
- Pita jalan tanpa potongan simpang (`junctionCuts` dipaksa kosong) bit-identik dengan BASE di 18 petak (tanah,
  lapisan, rute, garis tengah rute; 952 625 segitiga jalan).

## Diukur ulang pada paket 2026-12-07

Angka lama di atas tidak diubah. Paket baru `assets/maps/dago.peta.zip` (sha1 a9f46e38a354, `created`
2026-12-07T04:45:25Z, 4435a83) membawa `bridge` dan `layer` per jalan. Kedua kolom dibandingkan dengan **kode yang sama**
(HEAD Task 4c, ba0ed69) pada paket lama (b80a76d, sha1 a4dd25238dd2) dan paket baru, jadi selisihnya hanya datang dari
paket. Skrip: `node scripts/measure-junctions.mjs [paket]`.

**Temuan: paket baru tidak identik di luar `bridge`/`layer`.** Jalan per petak memang sama (2171 jalan, 18 petak), tetapi
`index.origin` bergeser dari (107.61599765, −6.88099582) ke (107.61599806, −6.88099434), dan koordinat rute bergeser di
desimal ke-6 (titik pertama −6.893591 → −6.893594). Akibatnya **semua koordinat sesi bergeser (−0,05; +0,16) m**. Titik
kamera lama yang diproyeksikan ulang (sesi lama → lon/lat → sesi baru) cocok dengan kandidat yang dicetak skrip pada
paket baru sampai 0,01 m, jadi tidak ada fitur yang berpindah di dunia nyata. Sampel rute 1930 → 1929 berasal dari rute
yang bergeser, bukan dari kode yang membaca `layer`.

### Angka yang berubah

```
                                   paket lama   paket baru   selisih
segitiga aspal jalan, 18 petak        445 468      445 534       +66
  16/52357/34026 (11 jalan naik)       35 859       35 899       +40
  16/52359/34020 (2 jalan naik)        19 216       19 228       +12
  16/52359/34023 (2 jalan naik)        33 621       33 629        +8
  16/52358/34021 (1 jalan naik)        15 556       15 562        +6
sampel rute di atas jalan               1 930        1 929        −1   (rute bergeser)
```

- Keempat petak yang berubah memuat jalan `bridge`/`layer > 0`. Petak lain yang juga memuat jalan naik tidak berubah
  (52358/34026, 52357/34024, 52358/34023, 52358/34022, 52360/34020). Tidak ada petak tanpa jalan naik yang berubah, jadi
  tidak ada perubahan yang perlu ditandai "tak terduga" (C4). Penyebab yang paling mungkin, dibaca dari kode dan tidak
  diukur per segitiga: bentuk simpang inti (`junction-shape.js` :512, :664, :748) memisahkan baji dan jalur kerb menurut
  lapisan, jadi lengan beda lapisan tidak lagi berbagi bentuk.
- Tidak berubah: jumlah jalan, `oneway`, titik bersama 2/3/4/5+ lengan (414 / 1336 / 111 / 1), pasangan simpul < 12 m
  (267), tikungan tajam (57). Skrip menghitung titik bersama dari geometri, tanpa `layer`.
- Waktu `tileGeometry` tidak dibandingkan: kedua run berjalan dengan load mesin ±3,6, dan petak terberat bergantian antara
  run (52,8 ms lama, 58,6 ms baru tanpa rute; 44,9 / 44,0 ms dengan rute). Waktu langkah ada di laporan Task 4c.

### Titik kamera dan patokan tikungan

Semua titik di bawah tetap membingkai fiturnya. Geseran 0,17 m hanya pergeseran kerangka sesi, jauh di bawah lebar jalan
pada tinggi kamera 60/25 m. Pakai koordinat baru untuk paket baru.

| # | Nama singkat | lama (x, z) | baru (x, z) |
|---|---|---|---|
| 1 | Teuku Umar × Djuanda | −302,05, 1161,74 | −302,09, 1161,91 |
| 2 | Djuanda × Dipatiukur | −244,15, 465,62 | −244,19, 465,79 |
| 3 | Djuanda × Tubagus Ismail | −160,55, 273,22 | −160,59, 273,39 |
| 4 | Hasanudin × Tengku Angkasa | 5,97, 1533,96 | 5,92, 1534,12 |
| 5 | Ganesha × Djuanda (tepi petak) | −328,94, 1412,66 | −328,99, 1412,82 |
| 6 | Tamansari × Ganesha (tepi petak) | −834,04, 1419,34 | −834,08, 1419,51 |
| 7 | Sambungan way Teuku Umar | 53,66, 1201,84 | 53,61, 1202,01 |
| 8 | Sambungan way Jalan Layang Mochtar | −16,74, 1990,16 | −16,78, 1990,32 |
| 9 | Tikungan residential 337086862 | 151,84, −728,44 | 151,79, −728,28 (diproyeksikan; skrip tidak mencetaknya lagi) |
| 10 | Tikungan service 565267379 | 475,63, −1087,98 | 475,59, −1087,82 |
| 11 | Rute service → Hasanudin | −277,58, 1529,59 | −277,63, 1529,75 |
| 12 | Rute Hasanudin → Djuanda | −337,36, 1525,18 | −337,40, 1525,35 |
| 13 | Gang III 337211224 titik 36 | 111,75, 686,32 | 111,70, 686,49 |

- Patokan tikungan (jendela ±10 m): spot 10 **78 / 0 terbalik** dan spot 13 **96 / 0** di kedua paket. Angka Task 0
  (82 / 5 dan 112 / 18) sudah turun sejak Task 3; penurunannya dari kode, bukan dari paket. Spot 9 tidak lagi masuk daftar
  teratas skrip karena segitiga terbaliknya 0; petaknya (52359/34022) tidak punya jalan naik dan jumlah segitiganya sama di
  kedua paket (28 829).
- Spot 8 sekarang berada di ujung dek layang: jalan 153175498 dan 416528158 bertanda `bridge`, `layer` 1, sedangkan
  4632990 dan 1079472304 (nama sama, jalan pendekat) bertanda `bridge` false, `layer` 0. Di bawah R36 garis tepi kedua
  jalan pendekat tersembunyi di dalam cincin simpang yang tidak memotongnya; dek tetap di atas.

## Integrasi (Task 8, 2026-12-07)

Smoke integrasi di HEAD 4082db5 (paket 2026-12-07), Chrome headless dengan swiftshader, lewat menu → **Mulai Dago**.
Server `python3 -m http.server 8765 --bind 127.0.0.1` dari akar repo, `PLAYWRIGHT_CORE` dari
`/Users/isana/.openclaw/workspace/node_modules/playwright-core`. Keluaran lengkap: `task-8-report.md` di folder SDD.

**Smoke sprint 2** (`tests/smoke-peta-nyata-2.mjs`): `SMOKE PASS: 19 checks`, 77,7 s; sesudah perbaikan review, `SMOKE PASS: 20 checks`, 75,7 s (`task-8-evidence/smoke2-fix1.log`). Sesudah review Task 8 smoke juga gagal untuk galat halaman selain derau jaringan Overpass, dan (c) mewajibkan ≥ 2 entri (lihat `task-8-review.md`).

- (a) Di A tag rem tangan tampil (`display: block`); dengan `W` ditahan 3 s di gigi N mobil bergeser 0 m (rpm 800 → 5872,
  gigi tetap N). Space ditahan 53 ms menyembunyikan tag (frame headless run ini cukup pendek). A datar (pitch 0,05°): tanpa kunci pun mobil di N bergeser 0,0000 m dalam 3 s (`task-8-review.md`, M1), jadi bagian "diam" tidak membuktikan rem tangan menahan; tahanan di tanjakan 12 % dijaga `tests/drivetrain-slope.test.js`.
- (e) Putaran rute 75 titik tiap 50 m: semua zona `road`, semua petak siap, HUD "Sampai di B".
- (b) Simpang 1–6: entri `junctions()` terdekat berjarak 0,00 sampai 3,57 m dari titik tabel, dan `junctionAt(j.x, j.z).id`
  sama dengan id entri di keenamnya. Pusat gugus simpang 1, 2, dan 5 tidak sama dengan simpul tabel (3,57 / 2,94 / 3,43 m).
- (b) Jawaban `roadQuery` dengan `junction` hanya ada di serpih sudut kerb di luar semua badan jalan: 0,16 sampai 1,77 m²
  per simpang (probe grid 0,1 m, ±15 m), terdekat 4,5 sampai 8,1 m dari pusat. Cincin 16 sudut × jari-jari 0,5–8 m (koreksi D5)
  hanya mengenai simpang 5 (1 dari 96 sampel). Smoke memakai cincin itu dulu, lalu grid 0,1 m kalau cincin kosong.
- (c) 807 entri `junctions()` saat dihitung sesudah teleport pertama; pasangan terdekat 4,972 m (sama dengan 4,97 m di laporan Task 5).
- (d) Titik lereng tanah (444,34; −1114,48), arah 169°: `car.roll` 10,06°, sama dengan angka Node Task 6.
- (f) Bundaran sesudah peta: `car.roll === 0` di 10 frame, tag `display: none`.
- (g) 26 tangkapan layar (kursi + atas 60 m) di 13 titik, semua petak sudah tergambar, di `.playwright-mcp/sprint2-final/`.
  Arah kursi diambil dari `roadQuery(x, z).h`, jadi di simpang mobil bisa menghadap ke ujung jalan yang buntu (titik 1).

**Smoke sprint 1** (`tests/smoke-peta-nyata.mjs`, tidak diubah): 9 dari 10. Satu-satunya FAIL, "no page errors", berisi
empat galat jaringan Overpass (502 dari `overpass-api.de`, 504 dari `maps.mail.ru`) untuk petak di luar paket. Sembilan
pemeriksaan lain lulus, termasuk "Sampai di B" dan bundaran.

**Waktu bangun petak**, tidak diukur ulang di Task 8:

```
                                       titik ukur 8c921b8* sesudah Task 4       sumber
tileGeometry per petak, skrip Task 0  4–12 ms, med ±8,3   —                    bagian "Temuan" di atas (:52)
total petak terberat, objek baru       27,24 ms            36,59 ms             "Sesudah Task 4" (:105)
total median 18 petak, objek baru      19,07 ms            24,09 ms             "Sesudah Task 4" (:106)
langkah tileJunctions terberat         13,61 ms            14,12 ms (1 langkah)  "Sesudah Task 4" (:107)
```

\* 8c921b8 adalah titik tengah sprint (sesudah Task 3, `tileJunctions` sudah ada), bukan awal sprint d3eaa4a. Satu-satunya angka sebelum sprint adalah baris pertama (4–12 ms per petak, Task 0).

Task 4b memecah langkah `tileJunctions` itu ke antrean berbatas waktu: tidak ada langkah > 1 ms (min 5 run), tambahan CPU
+1,42 ms untuk 18 petak, dan di browser petak 34023 masuk adegan +4,1 frame lebih lambat (petak terakhir cincin sembilan
petak sekitar +20 frame) (`task-4b-report.md:130-137`). Bagian "Diukur ulang" di atas (:186-187) mencatat total sesudah Task 4c pada mesin yang sedang ber-load, jadi tidak dipakai
untuk perbandingan; total sesudah Task 5, 6, dan 7 tidak diukur.
