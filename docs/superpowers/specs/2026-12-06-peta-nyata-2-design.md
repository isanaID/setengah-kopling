# Peta nyata sprint 2: persimpangan rapi dari graf simpang, roll di crossfall, rem tangan terkunci

**Tanggal:** 2026-12-06 · **Branch:** `feat/peta-nyata-2` (setengah-kopling) + branch bernama sama di kemudipeta
**Kartu maksud:** `docs/superpowers/intents/2026-12-06-peta-nyata-2-intent.md` (disetujui)
**Sprint sebelumnya:** `docs/superpowers/specs/2026-12-05-peta-nyata-design.md` (sprint 1, code-complete)

## 1. Maksud dan alasannya

Pemilik ingin dunia peta nyata **serealistis mungkin**. Sprint 1 membuat peta OSM bisa disetir, tapi
persimpangannya digambar sebagai tumpukan pita (jalan lebar di atas jalan sempit). Hasilnya: baji di
sambungan way, pita terlipat di tikungan tajam, garis lajur menyilang di tengah simpang, dan garis rute
yang setengah tertutup. Sprint 2 mengganti tumpukan itu dengan **graf simpang** dan permukaan simpang
yang dibangun dari graf. Graf yang sama menjadi fondasi lalu lintas AI di sprint 3, jadi dibangun sekali
dengan benar.

Dua perbaikan handling ikut, karena membuat menyetir peta terasa nyata:
- mobil miring mengikuti kemiringan melintang jalan (crossfall), tidak lagi tenggelam 0,14 m;
- rem tangan terkunci saat mobil muncul di A, jadi mobil tidak menggelinding di tanjakan.

## 2. Tujuan, bukan-tujuan, anti-tujuan

**Tujuan (sprint 2):**
1. Graf simpang per petak: simpul tempat jalan bertemu, lengan-lengannya (jalan, arah, lebar, lajur,
   satu arah atau dua arah, lapisan), dengan id simpul yang stabil lintas petak. Bisa dibaca dari dunia
   peta nyata untuk dipakai sprint 3.
2. Simpang punya permukaan aspalnya sendiri. Pita jalan dan marka berhenti di mulut simpang.
3. Sambungan way (dua way bersambung tanpa cabang) tampil mulus tanpa baji. Tikungan tajam tidak
   terlipat.
4. Garis tengah dan garis lajur tidak masuk ke dalam simpang. Garis tepi mengikuti lengkung sudut
   simpang (SHOULD).
5. Garis rute utuh terlihat menembus setiap simpang di rute, dengan lebar tetap, tanpa garis
   putus-putus tengah di atas aspal simpang.
6. Rapi dari kursi pengemudi **dan** dilihat dari atas/dekat (keputusan pemilik).
7. Zona fisika mengikuti gambar: titik di atas aspal simpang = `road`, bukan `verge`.
8. Roll: badan mobil dan kamera kokpit miring mengikuti tinggi tanah di bawah roda kiri dan kanan.
   Hanya di dunia peta nyata.
9. Rem tangan terkunci saat mobil muncul di A (mulai dan reset ke A). Dilepas dengan sekali tekan tombol
   rem tangan di shifter (atau Space). HUD menampilkan "Rem tangan" selama terkunci.
10. Tag OSM `bridge` dan `layer` disimpan di jalan petak (bidang opsional, tanpa naik versi), supaya
    sprint 4 (jalan bertingkat) tidak perlu mengubah format.

**Bukan sprint 2** (urutan menuju dunia serealistis mungkin, usulan yang disetujui pemilik):

| Sprint | Isi |
|---|---|
| 3 | Lalu lintas AI di jalan OSM, memakai graf sprint 2 (penyambungan graf lintas petak ada di sana) |
| 4 | Jalan bertingkat: flyover, jembatan, underpass, terowongan (dek dan oprit, `heightAt`/`roadQuery` bertingkat) |
| 5 | Bangunan, pohon, taman, air, rel |
| 6 | Lampu lalu lintas, zebra cross, rambu, garis henti; skenario penguji di peta nyata |

Juga bukan: penghitungan rute ulang, navigasi belok-demi-belok, fisika menyamping di crossfall (mobil
terseret ke bawah lereng), perubahan builder UI kemudipeta atau zip Assetto Corsa.

**Anti-tujuan** (gagal walau secara teknis jalan):
- Tersendat saat petak dimuat. Gerbang FPS sprint 1 (rata-rata ≥ 90% baseline bundaran, jumlah frame
  > 33 ms tidak bertambah antara 10 s sesudah Mulai dan akhir putaran) harus tetap lulus.
- Sambungan antar petak berbeda (celah, tumpang, atau simpang yang digambar dua kali di tepi petak).
- Bundaran, area tanjakan, kokpit, input, dan FFB berubah perilakunya. Roll dan rem tangan terkunci
  tidak boleh mengubah satu bit pun di dunia bundaran/tanjakan (test yang ada tetap hijau apa adanya).
- Jembatan/flyover dijadikan simpang dengan jalan yang hanya dilintasinya.

## 3. Batasan

- **Inti bersama di repo kemudipeta** (`kemudipeta/app/src/js/peta-inti/`, keputusan sprint 1). Kode
  murni: tanpa DOM, tanpa three.js, hanya import relatif. Dikomit di kemudipeta dengan test-nya, lalu
  disalin dengan `scripts/sync-peta-inti.sh` (menolak pohon kerja kotor). Satu sesi menggarap kedua repo.
- **Format petak v1 tetap.** Bidang baru opsional; paket lama (Dago, paket tersimpan, cache petak
  live) tetap terbaca dan memakai nilai bawaan (`bridge: false`, `layer: 0`).
- **R6:** geometri petak ke frame sesi lewat lon/lat, bukan offset.
- **Anggaran bangun petak:** antrean berbatas waktu ~4 ms per frame (`src/time-boxed-queue.js`). Kerja
  simpang dipecah jadi langkah generator seperti `tileGeometrySteps`; satu langkah ≤ ~1 ms di Dago.
- **Margin petak 20 m** (`MARGIN_M`): semua yang dibutuhkan untuk menggambar simpang milik petak harus
  muat di dalam margin.
- File ≤ 800 baris; `src/tile-geometry.js` sudah 511 baris, jadi geometri simpang masuk berkas baru.

## 4. Pendekatan yang dipertimbangkan

- **A. Graf dihitung saat petak dimuat, di inti bersama (DIPILIH pemilik).** Simpang dikenali dari titik
  yang dipakai bersama oleh potongan jalan dalam satu petak. Titik node OSM yang sama menghasilkan XZ
  lokal yang persis sama (dibulatkan 0,1 m, titik asli dipertahankan oleh `cutInto`). Untung: paket lama
  langsung rapi, format tetap, modul yang sama dipakai simulator dan nanti kemudipeta/AC. Biaya: kerja
  tambahan saat memuat petak, harus diukur terhadap gerbang FPS.
- **B. Graf di-bake di kemudipeta ke `tile.extras`** (Overpass `out body geom` membawa id node).
  Topologi pasti, muat lebih ringan; tapi Dago dan paket tersimpan harus di-bake ulang, dan tiga tempat
  berubah bersama. Tidak dipilih.
- **C. Hibrid (extras kalau ada, hitung kalau tidak).** Dua jalur kode harus dijaga identik. Tidak
  dipilih.

Akibat pendekatan A: jalan yang menyilang tanpa node bersama (jembatan di atas jalan) tidak pernah jadi
simpang. Itu benar, dan di sprint 2 jembatan tetap digambar rata di tanah seperti sekarang.

## 5. Rancangan yang sudah diputuskan

### 5.1 Graf simpang (peta-inti, modul baru `junctions.js`)

- Masukan: `tile.roads` (meter lokal petak) + frame petak. Keluaran murni, deterministik.
- **Simpul** = titik yang dipakai bersama oleh ≥ 2 potongan jalan, atau titik tempat satu potongan
  menyentuh dirinya sendiri (lingkaran). Pencocokan koordinat persis pada grid 0,1 m.
- **Lengan:** potongan yang berakhir di simpul memberi 1 lengan; yang melintas memberi 2. Tiap lengan
  membawa: indeks jalan di `tile.roads`, arah keluar dari simpul (sudut), lebar, lajur, `oneway` beserta
  boleh-masuk/boleh-keluar, `layer`, `bridge`.
- **Sambungan way** = simpul dengan tepat 2 lengan (bukan cabang). Bukan simpang. Kedua potongan
  disambung jadi satu pita (lihat 5.3).
- **Simpang** = simpul dengan ≥ 3 lengan.
- **Simpul berdekatan digabung** (keputusan Claude, dari builder check): jalur ganda, jalan penghubung
  pendek, dan simpang T yang bergeser menghasilkan simpul berjarak beberapa meter dengan mulut yang
  bertumpuk. Simpul yang mulutnya akan bertumpuk digabung jadi satu simpang (klaster). Lengan klaster =
  lengan yang keluar dari klaster; ruas pendek di dalamnya tertutup permukaan simpang dan tetap tercatat
  sebagai ruas internal klaster, supaya sprint 3 masih tahu jalur di dalamnya.
- **Koordinat tidak persis sama lintas petak** (fakta, dari builder check): `clipToTile` membulatkan ke
  0,1 m di frame tiap petak, yang origin dan skala lon-nya berbeda, jadi satu node OSM bisa bergeser
  sampai ~5 cm antara dua petak. Karena itu:
  - **Id simpul** dibuat stabil di dalam satu petak (dari koordinat lokal yang dibulatkan). Antar petak,
    simpul yang sama dikenali lewat **jarak ≤ 0,3 m di frame sesi**, bukan lewat kesamaan id.
  - **Tidak ada konsep petak pemilik untuk menggambar.** Setiap petak yang memuat simpang (termasuk di
    marginnya) membangun poligonnya, dan drape memotongnya ke kotak petak itu sendiri, persis seperti
    pita jalan sekarang (`tile-drape.js`). Selisih beberapa sentimeter di tepi petak sama dengan yang
    sudah diterima untuk pita di sprint 1.
  - Ujung pita yang dipotong di mulut masuk sedikit ke bawah poligon simpang (tumpang kecil), supaya
    selisih sentimeter tidak meninggalkan celah.
- Graf **per petak** saja. Penyambungan lintas petak (lengan yang menyeberang tepi) dikerjakan sprint 3
  memakai pencocokan jarak di atas.
- **Dibangun sekali per petak, dipakai dua kali** (keputusan Claude): graf dibuat sebagai langkah awal
  penyiapan petak di dalam antrean berbatas waktu. Hasilnya dipakai `tileGeometrySteps` (gambar) dan
  `RealWorld.addTile` (`roadQuery`, `junctions()`). Sekarang `addTile` berjalan sinkron di streamer
  (`tile-streamer.js:285`), jadi alur datanya berubah: graf diteruskan ke `addTile`, tidak dihitung ulang
  di sana.

### 5.2 Permukaan simpang

- Lengan diurutkan menurut sudut. Untuk tiap pasangan lengan bertetangga, tepi kiri lengan satu
  dipotongkan dengan tepi kanan lengan berikutnya (garis offset setengah lebar) → titik sudut. Lengan
  yang hampir sejajar (sudut kecil) atau garisnya tidak berpotongan di depan simpul memakai batas jarak.
- **Jarak mulut** per lengan = proyeksi terjauh titik-titik sudutnya sepanjang lengan, dengan batas
  bawah dan atas. Batas atas harus menjamin seluruh simpang muat di margin 20 m. Klaster juga punya
  batas ukuran: simpul yang akan membuat klaster melewati batas itu tidak digabung, dan mulutnya dijepit
  supaya ruas di antaranya tidak bernilai negatif.
- Poligon simpang = titik sudut + titik tepi mulut tiap lengan, diisi segitiga, ditempel ke tanah pada
  lift aspal seperti pita (drape yang sama).
- Sudut antar lengan diberi lengkung kerb kecil supaya rapi dilihat dari atas (SHOULD).

### 5.3 Pita jalan dan marka

- Potongan pita jalan dipotong di jarak mulut setiap simpul yang dilewatinya. Di antara dua simpul pita
  tetap seperti sekarang.
- Sambungan way: kedua potongan digabung sebelum dipita, jadi titik sambungnya mendapat miter biasa,
  tanpa dua ujung tumpul yang meninggalkan baji. Kalau lebarnya berbeda, transisinya ditarik pendek.
- Tikungan tajam: sisi dalam pita tidak boleh berbalik arah. Titik sisi dalam yang akan berbalik
  dijepit (atau sambungannya dibulatkan), sehingga tidak ada segitiga terbalik atau tumpang-diri.
  Patokan dari sprint 1: satu tikungan Dago menghasilkan 1710 segitiga.
- Garis tengah putus-putus dan garis tepi berhenti di mulut. Di dalam simpang tidak ada garis tengah.
  Garis tepi menyambung mengikuti lengkung sudut (SHOULD).

### 5.4 Urutan gambar

Satu urutan tetap: tanah → aspal (pita + simpang) → marka → pita rute → garis putus-putus di atas rute.
Karena pita sudah dipotong di mulut, lapisan "jalan lebar di atas" per kelas lebar tidak lagi dibutuhkan
untuk menutup persilangan. Pembangun boleh menyederhanakannya, asalkan tidak ada z-fighting yang terlihat.

### 5.5 Garis rute di simpang

Garis rute kuning digambar di atas aspal simpang dengan lebar tetap `ROUTE_LINE_W` dan tidak terpotong di
mulut. Garis putus-putus tengah yang digambar ulang di atas rute hanya ada di ruas jalan, tidak di aspal
simpang. Patokan: di semua simpang sepanjang rute Dago, garis rute terlihat utuh dari kursi pengemudi dan
dari atas.

### 5.6 Zona fisika di simpang

`RealWorld.addTile` juga memuat graf petak. `roadQuery` di titik yang berada di dalam poligon simpang
menjawab `zone: 'road'`, dengan `road` = lengan terdekat dan bidang baru `junction` = id simpul. Di luar
simpang jawabannya tidak berubah. Ini mencegah hambatan bahu di aspal yang terlihat (sudut kerb).

### 5.7 Graf untuk sprint 3

`RealWorld` menyediakan pembacaan graf yang dimuat, dalam meter sesi:
- `junctions()` → simpang (≥ 3 lengan atau klaster) dari semua petak yang dimuat, **sekali per simpang**:
  yang terlihat di dua petak digabung lewat jarak ≤ 0,3 m. Tiap entri `{id, x, z, tiles, arms, internal}`
  (`tiles` = kunci petak yang memuatnya, `internal` = ruas di dalam klaster). Sambungan way 2-lengan dan
  titik potong tepi petak tidak ikut;
- `junctionAt(x, z)` → simpang yang poligonnya memuat titik itu, atau `null`.

Bentuknya dipatok test. Penyambungan antar petak dan pencarian jalur adalah urusan sprint 3.

### 5.8 Tag jembatan

`roads.js` (`toRoad`) menyimpan `bridge: boolean` (`bridge` ada dan bukan `no`) dan `layer: integer`
(tag `layer` −5..5, bawaan 0). Terowongan tetap dibuang seperti sprint 1 sampai sprint 4. Simulator belum
memakai kedua bidang ini selain membawanya ke lengan graf.

### 5.9 Roll di crossfall

- `rollAt(x, z, h, track)` = `atan2(tinggi kiri − tinggi kanan, track)`, dari tinggi tanah di bawah roda
  kiri dan kanan. Lebar trek 1,7 m (roda di x = ±0,85 m di `car-mesh.js`); ditambahkan ke `CAR`.
- Aspal digambar `ASPHALT_LIFT` = 0,05 m di atas tanah, jadi di jalan datar pun roda sudah 5 cm di bawah
  aspal. Di dunia peta nyata titik kontak mobil dinaikkan sebesar lift itu (keputusan Claude; kamera ikut
  naik 5 cm), supaya roda berdiri di aspal yang terlihat.
- Tinggi mobil = rata-rata tinggi empat titik roda. Pitch tetap dari pasangan depan/belakang.
- `car-mesh.js` memasang roll di badan mobil. Kamera kokpit adalah anak dari mesh mobil, jadi ikut miring.
  Urutan rotasi harus dipilih supaya yaw tetap heading, pitch di sumbu lateral mobil, dan roll di sumbu
  panjang mobil.
- Hanya di dunia peta nyata. Dunia bundaran/tanjakan memberi roll 0 dan tinggi yang identik bit demi bit
  dengan sekarang.
- Patokan: di crossfall 10% roda terendah tidak tenggelam lebih dari 0,02 m di bawah aspal yang digambar
  (sekarang 0,14 m = 0,085 m crossfall + 0,05 m lift).

### 5.10 Rem tangan terkunci di A

- Di dunia peta nyata, saat mobil ditempatkan di A (mulai sesi dan reset ke A), `handbrakeLatched = true`.
- Rem tangan efektif = terkunci **atau** ditahan (Space / tombol shifter), sehingga perilaku tombol yang
  ada tetap.
- Sekali tekan (sisi naik) tombol rem tangan shifter atau Space saat terkunci → lepas. Sesudah lepas,
  tombol kembali berperilaku seperti sekarang (aktif selama ditahan). Setup pemilik memakai tombol.
- Rem tangan berupa tuas analog (sumbu): kuncinya lepas begitu tuas terlihat turun (tidak aktif) sesudah
  mobil ditempatkan; sejak itu tuas berlaku seperti sekarang. Tuas yang sudah ditarik saat mulai tetap
  menahan mobil (keputusan Claude).
- HUD menampilkan "Rem tangan" plus petunjuk singkat cara melepasnya selama terkunci.
- Patokan: di titik tersuram Dago yang dipakai untuk mulai, mobil netral dengan rem tangan terkunci tidak
  bergerak (perpindahan < 1 cm dalam 10 s). Masuk gigi lalu kopling dilepas tanpa gas dengan rem tangan
  terkunci → mobil tertahan dan mesin bisa mati, seperti mobil asli.
- Mulai di bundaran tidak berubah.

## 6. Diserahkan ke pembangun

- Rumus persis titik sudut, batas jarak mulut, dan bentuk lengkung kerb (selama patokan 5.2 dan margin
  terpenuhi).
- Triangulasi poligon simpang (fan untuk poligon cembung, ear-clipping untuk yang tidak).
- Cara menjepit sisi dalam pita di tikungan tajam.
- Apakah lapisan per kelas lebar dipertahankan atau dilebur (5.4).
- Letak `rollAt` (di `active-world.js` atau `real-world.js`) dan cara dunia bundaran memberi roll 0.
- Letak status rem tangan terkunci (sesi peta atau input), selama `main.js` tetap tipis.
- Apakah paket contoh Dago di-bake ulang supaya membawa `bridge`/`layer`. Tidak wajib, karena bidangnya
  opsional.

## 7. Bukti selesai

- Task 0 mengukur paket Dago sebelum kode ditulis: jumlah simpul per jumlah lengan, sambungan way,
  tikungan tajam (sudut belok > 90° dalam ≤ 2 titik), waktu bangun petak dan jumlah segitiga sekarang,
  serta daftar titik kamera untuk tiap jenis cacat (dipakai tangkapan layar sebelum/sesudah).
- Test unit untuk graf, poligon, pemotongan pita, sambungan way, tikungan tajam, roll, dan rem tangan.
  Test lama tetap hijau.
- Tangkapan layar sebelum/sesudah di titik-titik Task 0, dari kursi pengemudi dan dari atas (QA
  Playwright).
- Smoke integrasi: muat paket Dago lewat jalur pemakai yang sebenarnya, setir lewat beberapa simpang,
  `roadQuery` dan `junctions()` diperiksa.
- Waktu bangun petak terukur; gerbang FPS Windows diulang pemilik dengan langkah `tests/smoke-peta-nyata.md`.
