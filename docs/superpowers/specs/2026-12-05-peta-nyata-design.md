# Peta nyata: menyetir di jalan dunia asli (sprint 1, fondasi)

Kartu maksud: `docs/superpowers/intents/2026-12-05-peta-nyata-intent.md`.
Proyek kedua yang terlibat: `/Users/isana/orca/projects/kemudipeta` (selanjutnya "kemudipeta").

## 1. Maksud dan alasannya

Pemilik ingin jalan yang dibuat dengan kemudipeta bisa disetir di Setengah Kopling, dan kedua proyek
saling menggunakan peta yang sama. Alasannya dua (kata pemilik): **belajar mengemudi**, dan **jalan-jalan
di dunia asli**. Skala yang diminta: **lintas kota, puluhan km**.

Akibat dari alasan itu:
- Jalan harus terasa asli: lebar dan jumlah lajur mengikuti OSM, nama jalan terlihat.
- Dunia tidak bisa dimuat sekaligus: harus per petak dan dimuat bertahap.
- Rute yang direncanakan harus selalu siap (latihan), tapi berbelok ke mana saja juga harus mungkin
  (jalan-jalan).

## 2. Tujuan, bukan-tujuan, anti-tujuan

**Tujuan sprint 1**
1. Inti peta bersama (JS murni) yang membangun petak dari OSM + ubin ketinggian, dipakai kemudipeta dan
   Setengah Kopling.
2. Mode C di kemudipeta: rute A→B mengikuti jalan nyata + semua jalan OSM di koridor sepanjang rute;
   hasilnya diunduh sebagai paket peta.
3. Setengah Kopling memuat paket peta, memuat petak bertahap di sekitar mobil, dan pemilik bisa menyetir:
   ketinggian nyata, aspal/bahu/rumput terdeteksi, garis lajur kiri, persimpangan sederhana.
4. Panduan rute A→B: rute disorot di minimap dan di jalan, tanda finis di B.
5. Keluar dari koridor saat online → petak diambil langsung dan disimpan; saat offline → ujung peta
   dengan pesan jelas.
6. Zip Assetto Corsa kemudipeta dibangun dari petak paket yang sama.
7. Satu paket contoh disertakan di `assets/maps/`.

**Bukan sprint 1** (urutan lanjutan): persimpangan rapi (sprint 2), lalu lintas AI di jaringan OSM
(sprint 3), skenario penguji di peta nyata (sprint 4). Juga bukan: bangunan, pohon, rambu, lampu lalu
lintas; membaca `.kn5`; menghapus bundaran atau area tanjakan.

**Anti-tujuan** (gagal walau secara teknis jalan):
- Mobil menembus jalan, jatuh di tepi petak, atau tersendat saat petak baru dimuat (FPS turun tajam,
  input terasa jeda di PC Windows). Untuk simulator dengan setir G29, tersendat = rusak.
- Bundaran, area tanjakan, kokpit, input, dan force feedback yang sekarang ikut berubah perilakunya.
- Format petak yang harus diganti saat bangunan atau AI ditambahkan (format harus bisa diperluas).
- Membanjiri layanan publik (Overpass, OSRM, ubin ketinggian) sampai diblokir.

## 3. Batasan

- Setengah Kopling tanpa build step: ES module biasa, pustaka pihak ketiga disalin ke `vendor/`.
- Kode fisika dan logika tidak mengimpor three.js dan bisa diuji di Node (`node --test`). Kode grafis
  hanya membaca state (HANDOFF §2, pembagian Mac/Windows).
- Lajur kiri, setir kanan (Indonesia). Teks UI bahasa Indonesia.
- Uji hardware di PC Windows (`http://localhost:8765`); kemudipeta berjalan di Mac. Dua mesin: penyerahan
  peta tidak boleh bergantung pada keduanya hidup di mesin yang sama.
- Kemudipeta belum pernah di-commit dan tidak punya remote; isinya ada berkas besar
  (`agent-session.jsonl` 46 MB, `build-activity.log`, `investigation.cany/`, `capture/`) yang tidak boleh
  ikut ke git.
- Layanan publik gratis, tanpa kunci: OSRM demo, Overpass, Nominatim, ubin ketinggian Terrarium. Semua
  punya kebijakan pemakaian wajar; perilakunya (CORS, batas laju, latensi) belum diukur.
- Atribusi OSM (ODbL) dan sumber ketinggian wajib tampil di simulator dan di paket.

## 4. Pendekatan yang dipertimbangkan

| | Isi | Kelebihan | Kekurangan |
|---|---|---|---|
| A. Bake semua | Kemudipeta membangun semua petak rute+koridor jadi paket; simulator hanya memuat dari disk | Offline, pasti sama tiap kali | Dunia sebatas koridor |
| B. Live | Simulator mengambil OSM + ketinggian per petak di depan mobil | Dunia tanpa batas | Butuh internet; Overpass 1–5 s per permintaan, rawan petak belum siap di 80 km/j |
| **C. Gabungan (dipilih)** | Satu inti, satu format petak. Kemudipeta mengisi paket rute lebih dulu; simulator mengambil petak di luar paket saat online dan menyimpannya | Rute selalu mulus dan offline, jalan-jalan tetap bebas, paket = cache | Inti harus jalan di dua lingkungan; antrean permintaan harus sopan |

Pemilik memilih **C**. A ditolak karena sempit untuk jalan-jalan; B karena terlalu rapuh untuk latihan.

Sebelumnya juga ditolak: membaca zip/`.kn5` Assetto Corsa (fisika kehilangan kelas jalan dan lajur), dan
memindahkan seluruh builder ke simulator tanpa kemudipeta.

## 5. Keputusan yang sudah diambil

Ditandai siapa yang memutuskan.

**Pemilik**
- Mode C: rute A→B (OSRM) + jalan cabang OSM di koridor; rute utama ditandai.
- Pendekatan C (paket + live + cache).
- Skala: puluhan km.
- Inti peta tinggal di repo kemudipeta, disalin ke `vendor/` Setengah Kopling (cara a; bukan repo ketiga).
- Urutan sprint: 1 fondasi, 2 persimpangan rapi, 3 AI, 4 penguji.
- Lokasi contoh dipilih Claude.

**Claude (bisa dikoreksi)**
- **Satuan petak, kunci global:** petak = ubin slippy-map zoom 16 (±610 m per sisi di lintang Bandung),
  dikunci `z/x/y` global, bukan per titik asal paket. Jadi petak yang sama dari paket mana pun, dari
  kemudipeta, atau dari ambil-live punya kunci dan isi yang sama, dan cache bisa dipakai bersama. Geometri di
  dalam petak disimpan dalam meter lokal relatif ke pojok barat-laut petak itu; simulator memindahkannya ke
  titik asal sesi saat dimuat (proyeksi datar seperti `makeProjection` kemudipeta). (Dari builder check.)
- **Sambungan antarpetak:** inti peta deterministik: input sama (data OSM + ubin ketinggian yang sama)
  menghasilkan petak sama. Tiap petak menyimpan jalan yang terpotong dengan margin tumpang 20 m di luar
  batasnya, dan ketinggian diambil dari kisi global yang titik-titiknya sama persis di tepi dua petak
  bertetangga. Penghalusan ketinggian jalan dihitung di dalam margin itu, jadi tepi dua petak memberi tinggi
  yang sama. Kalau petak paket dan petak live dibangun dari data OSM yang berbeda, beda posisi di sambungan
  diterima (jalan tumpang, tidak ada tangga ketinggian karena ketinggian berasal dari kisi). (Dari builder check.)
- **Sumber ketinggian:** ubin Terrarium (SRTM ~30 m) menggantikan Open-Meteo untuk petak. Open-Meteo
  tetap jadi cadangan. Ketinggian dihaluskan sepanjang jalan seperti `smooth()` kemudipeta.
- **Isi petak (format v1):** daftar jalan (garis XZ, kelas, lebar, jumlah lajur, satu arah, nama, id OSM,
  penanda rute utama), kisi ketinggian, dan bagian `extras` kosong yang bisa diisi kelak (bangunan, AI)
  tanpa menaikkan versi. Paket = `index.json` (versi, titik asal lon/lat, daftar petak, rute utama sebagai
  garis XZ, titik A/B, atribusi) + satu berkas per petak.
- **Lebar dan lajur:** dari tag OSM `lanes`/`width`; kalau tidak ada, nilai bawaan per kelas (tabel
  `ROAD_WIDTH` kemudipeta sebagai titik awal). Jalan satu arah tidak diberi garis tengah.
- **Penyerahan peta:** kemudipeta mengunduh paket sebagai satu zip. Simulator punya "Buka peta"
  (pilih berkas atau seret) dan menyimpan paket di IndexedDB, jadi tidak bergantung mesin yang sama.
  Tombol "Setir di Setengah Kopling" mengunduh zip lalu membuka simulator; pada mesin yang sama boleh
  langsung lewat `?map=<url>`.
- **Persimpangan sprint 1:** tumpang sederhana seperti kemudipeta (jalan lebar di atas). Garis lajur
  boleh menyilang di mulut simpang; dirapikan di sprint 2.
- **Dunia aktif:** Setengah Kopling mendapat konsep dunia yang bisa diganti. Dunia bundaran/tanjakan
  tetap seperti sekarang; dunia peta nyata menyediakan `roadQuery(x,z)` dan `heightAt(x,z)` dari petak yang
  termuat. Di dunia peta nyata, lalu lintas AI dan penguji dimatikan; pendorong pulau bundaran hanya di
  dunia bundaran.
- **Zona `roadQuery` peta nyata:** `road` (aspal, dengan lajur dan sisi kiri/kanan), `verge` (bahu),
  `offroad` (rumput), `edge` (di luar petak yang ada). Hambatan permukaan memakai `SURFACE_DRAG` yang ada.
- **Ujung peta:** di petak yang tidak tersedia (offline atau gagal) mobil dihentikan lembut sebelum tepi,
  dengan pesan "Ujung peta. Sambungkan internet untuk menjelajah lebih jauh."
- **HUD:** nama jalan OSM tempat mobil berada; atribusi OSM di menu. Di rute: jarak tersisa ke B diukur
  sepanjang rute. Di luar rute: tulisan "Di luar rute" dan panah ke titik rute terdekat beserta jaraknya
  (garis lurus). Tidak ada penghitungan rute ulang di sprint 1. (Dari builder check.)
- **AC export:** mode C membangun zip AC dari petak paket (rute + koridor). Mode rute dan area yang lama
  tetap memakai jalur kode lama dan zip-nya tidak berubah (cek regresi: zip mode lama sama seperti sebelum
  perubahan untuk input yang sama). Ukuran AC dibatasi sesuai batas kemudipeta yang ada (rute ≤ 100 km,
  ≤ 60 000 titik jalan). Inti peta yang disalin ke `vendor/` tidak boleh memakai import nama polos (mis.
  `fflate`); yang butuh bundler tetap di kemudipeta. (Dari builder check.)
- **Lokasi contoh:** Bandung, Jl. Ir. H. Juanda (Dago) dari Simpang Dago ke arah Dago Pakar, ±4–5 km,
  dengan koridor 300 m: tanjakan nyata dan beberapa persimpangan. Paket contoh disimpan di
  `assets/maps/` beserta atribusinya.
- **Kemudipeta di git:** sebelum dipakai, repo kemudipeta dirapikan: `.gitignore` untuk berkas besar dan
  `node_modules/`, `dist/`, lalu commit awal. Remote tidak dibuat tanpa izin pemilik.

## 6. Yang perlu diukur, bukan ditebak (gerbang)

- **FPS dan jeda input** di PC Windows saat menyetir lintas petak pada 80 km/j: pemilik yang mengukur.
  Ini gerbang utama sprint; ukuran petak, jarak muat, dan detail mesh disetel dari hasilnya.
  - Dasar: FPS di bundaran pada build `main` sekarang, diukur pemilik di awal sprint (overlay FPS ringan
    ditambahkan untuk itu).
  - Lulus (usulan Claude): rata-rata FPS di peta nyata ≥ 90% dari dasar, dan tidak ada frame > 33 ms saat
    melintasi batas petak dalam satu putaran 5 km pada 80 km/j. Gagal di sini berarti pembangunan mesh
    pindah ke Web Worker, bukan menaikkan batas.
- **Ubin Terrarium:** CORS dari `localhost`, latensi, dan cakupan Indonesia.
- **Overpass dan OSRM:** CORS, latensi untuk satu petak, dan batas laju; dari situ ditentukan jarak
  prefetch dan antrean (satu permintaan Overpass berjalan pada satu waktu).
- **Kelengkapan tag OSM** `lanes`/`width` di jalan contoh: menentukan seberapa sering nilai bawaan dipakai.

## 7. Diserahkan ke builder

- Bentuk API inti peta, nama modul, dan pembagian berkas, asal fisika tetap tanpa three.js dan berkas
  ≤ 800 baris.
- Jarak muat/buang petak, ukuran kisi ketinggian, dan cara membangun mesh tanpa tersendat (Web Worker
  atau dicicil per frame), disetel dari pengukuran §6.
- Struktur indeks spasial untuk `roadQuery` di petak.
- Cara menyalin inti dari kemudipeta ke `vendor/` (skrip kecil atau manual yang terdokumentasi).
- Pembagian sprint 1 menjadi task. Usulan Claude: (1) rapikan repo kemudipeta, (2) inti peta + format +
  test, (3) mode C + unduh paket di kemudipeta, (4) dunia aktif + loader + `roadQuery`/`heightAt` di
  simulator, (5) mesh petak + muat bertahap, (6) panduan rute + HUD, (7) ambil live + ujung peta,
  (8) AC dari paket, (9) paket contoh + smoke integrasi.
