# Peta nyata sprint 3: lalu lintas AI di jaringan jalan OSM, jalan rata melintang, peringatan di layar sempit

Kartu maksud: `docs/superpowers/intents/2026-12-08-peta-nyata-3-intent.md` (disetujui 2026-12-08).
Spec induk: `docs/superpowers/specs/2026-12-05-peta-nyata-design.md` (urutan sprint, §2–§3).
Sprint sebelumnya: `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md`.

## 1. Maksud dan alasannya

Peta nyata sekarang kosong: `driveMap` di `src/main.js` memanggil `traffic.setDensity(0)`. Pemilik ingin
latihan mengemudi dan jalan-jalan di dunia asli terasa hidup, dengan mobil lain yang taat aturan dasar
sehingga pemain belajar berinteraksi dengannya (bacaan B kartu, versi ringan). Sprint 4 (skenario
penguji di peta nyata) akan berdiri di atas lalu lintas ini.

Dua perbaikan dari sprint 2 ikut karena terasa langsung saat menyetir: mobil miring di jalan lurus pada
lereng samping (R42), dan peringatan rem tangan yang menutupi dasbor di layar sempit (W1).

## 2. Tujuan, bukan-tujuan, anti-tujuan

**Tujuan**
1. Di sesi peta nyata, 8–12 mobil AI dalam radius ±300 m dari pemain berjalan mengikuti jalan OSM.
   Angka akhir ditetapkan oleh gerbang FPS Windows pemilik.
2. AI di lajur kiri dengan offset kasar dari garis tengah (lihat §5.4).
3. AI menghormati `oneway`.
4. AI memilih belokan acak di titik temu jalan, dan memberi jalan di simpang: jalan kelas lebih besar
   didahulukan; sesama kelas, yang datang dari kanan didahulukan. AI tidak saling tembus.
5. AI menjaga jarak dan berhenti di belakang pemain dan AI lain, termasuk pemain yang melawan arah di
   depannya (asumsi sadar, kartu no. 3).
6. AI muncul dan hilang di luar pandangan pemain; AI tidak pernah berada di petak yang tidak dimuat.
7. Kepadatan bisa diatur dari menu peta: Mati / Sedang / Ramai.
8. R42: di jalan lurus pada lereng samping, mobil tidak miring karena lereng tanah; aspal yang digambar
   ikut rata melintang, roda tidak tenggelam atau melayang.
9. W1: di 375×667 dengan rem tangan terkunci, `#warn` tidak menutupi `#dash` maupun `#minimap`.

**Bukan sprint 3**
- Skenario penguji di peta nyata (sprint 4); penilaian pemain terhadap AI.
- Bangunan, pohon, rambu, lampu lalu lintas.
- Lebar jalan terukur (R39, sesudah sprint 3).
- Tabrakan fisik AI ke AI; pejalan kaki, motor, angkot berperilaku khusus.
- Menyalip, lajur ganda, pindah lajur. Jalan multi-lajur tetap dipakai sebagai satu lajur per arah.
- Menaikkan versi format petak; mengubah kemudipeta atau `vendor/peta-inti/`.
- R40 stub flyover dan I1 simpang ganda: sprint perbaikan sendiri.
- AI dikosongkan dari rute A→B: AI boleh di mana saja, termasuk di rute (asumsi sadar, kartu no. 8).

**Anti-tujuan** (gagal walau secara teknis jalan)
- FPS turun atau tersendat saat AI muncul, berbelok, atau saat petak dimuat. Kerja berat di langkah
  fisika dilarang (pelajaran T5 F1 sprint 2).
- Perilaku bundaran, area tanjakan, skenario bundaran, kokpit, input, FFB berubah. `src/traffic.js` tidak
  disentuh.
- AI melayang atau tenggelam di lereng, menembus pemain, atau berhenti selamanya di simpang (deadlock).
- AI muncul tiba-tiba di depan mata pemain atau hilang di depan mata.

## 3. Batasan

- Tanpa build step; logika tanpa three.js dan teruji di Node (`node --test`).
- Lajur kiri, setir kanan. Teks UI bahasa Indonesia.
- Data jalan per petak (`tile.roads`): `id` way OSM, `kind`, `lanes`, `width`, `oneway` (sudah dibalik
  untuk `oneway=-1`, `vendor/peta-inti/roads.js`), `pts` di meter lokal petak, dibulatkan 0,1 m. Satu way
  bisa jadi beberapa jalan dengan `id` sama dalam satu petak. Petak punya margin 20 m, jadi jalan di
  dekat tepi ada di dua petak.
- Titik temu jalan: dua jalan bertemu di titik yang kuncinya sama (`round(x·10):round(z·10)`), dicari
  lewat `growRoadTouches` / `roadTouches` di `vendor/peta-inti/junctions.js`. Aturan R20: larik `roads`
  tidak boleh diubah sesudah dipakai fungsi itu.
- Pekerjaan per petak masuk antrean berbatas waktu (`src/time-boxed-queue.js`, 4 ms per frame).
- Gerbang FPS di PC Windows pemilik; hasilnya hanya pemilik yang bisa melapor.

## 4. Pendekatan yang dipertimbangkan

**Sumber graf jalan**
- A. Graf kemudi berarah di inti kemudipeta, disinkronkan ke vendor, disambung antarpetak di SK. Bisa
  dipakai kemudipeta juga, tapi butuh perubahan proyek kedua dan sinkronisasi, dan penyambungan tetap di SK.
- **B. DIPILIH (pemilik, 2026-12-08): graf di simulator, indeks titik temu per petak dibangun saat petak
  dimuat**, dengan antrean milik `RealWorld`/sesi sendiri, terlepas dari antrean render. AI mengikuti
  garis tengah jalan di frame sesi; di titik temu memilih lanjutan dari indeks; di batas petak meneruskan
  ke way yang sama di petak tetangga. Menyelesaikan juga masalah handoff "`junctions()` kosong tanpa
  render queue" untuk keperluan AI.
- C. Graf dihitung saat bake paket (`extras`). Ditolak: petak live dari Overpass juga perlu graf, jadi
  dua jalur kerja.

**Modul AI**
- **DIPILIH: modul baru `src/map-traffic.js`**, menyalin pola jaga jarak, percepatan, dan lampu dari
  `src/traffic.js`. `traffic.js` (khusus bundaran) tidak disentuh. Tampilan memakai `TrafficView` yang ada,
  dengan satu perubahan kecil: `sync()` memakai `c.y ?? 0`, `c.pitch ?? 0`, `c.roll ?? 0` (sekarang hanya
  x, z, rotasi y). Bundaran tidak mengisi field itu, jadi tidak berubah (keputusan controller sesudah
  builder check).
- Ditolak: memperluas `traffic.js` dengan adapter dunia. Logika cincin dan sein UK-nya terjalin di
  `update`, jadi memisahkannya berisiko mengubah bundaran.

## 5. Rancangan yang sudah diputuskan

### 5.1 Graf jalan sesi (`src/drive-graph.js`, baru, logika murni)

- Per petak dimuat, satu job antrean membangun **indeks titik temu** dari `tile.roads` lewat
  `growRoadTouches` dengan anggaran, lalu mencatat untuk tiap titik temu: daftar `{road, at}` yang
  menyentuhnya. Hasilnya disimpan per kunci petak dan dibuang saat petak dibuang.
- Kueri yang dipakai AI (semua di frame sesi):
  - `nextOptions(tileKey, road, at, dir)` → daftar lanjutan `{tileKey, road, at, dir}` yang boleh
    dimasuki dari titik itu: bukan balik arah ke jalan asal kecuali buntu, dan arah yang melawan
    `oneway` dibuang.
  - Antarpetak (keputusan controller sesudah builder check): ujung potong petak adalah titik
    interpolasi, bukan simpul OSM, jadi petak tetangga jarang punya titik yang sama. Karena itu mobil
    **pindah petak di dalam tumpang 20 m**, bukan di ujung jalan: begitu posisinya masuk kotak petak
    tetangga (`tileKeyAt` titik garis tengah posisinya, bukan titik bergeser lajur), titik itu diproyeksikan ke jalan dengan `id` sama di petak itu yang berjarak ≤ 1 m,
    dengan arah sejajar (beda < 30°), lalu melanjutkan dari `s` hasil proyeksi. Tidak ada pasangan, atau
    petak tetangga belum dimuat/terindeks: tidak ada lanjutan.
  - Titik temu di margin muncul di dua petak dengan lengan yang mungkin berbeda; yang berlaku adalah
    indeks **petak pemilik titik itu** (`tileKeyAt` titik temu). Mobil sudah pindah petak sebelum
    mencapainya, karena titik itu ada di dalam kotak petak pemiliknya.
- Kueri ringan (pencarian di peta/indeks, tanpa membangun apa pun); boleh dipanggil dari `update` AI.
- Indeks yang belum selesai dibangun dianggap "tidak ada lanjutan", bukan galat.

### 5.2 Mobil AI (`src/map-traffic.js`, baru, logika murni)

- Satu mobil = posisi pada satu jalan: `{tileKey, road, s, dir}`, kecepatan `v`, `cruise`, lampu, dan
  hasil turunan `x, z, h, y` per frame. `y` dari `heightAt` dunia ditambah `contactLift()`, supaya mobil
  berdiri di aspal (lihat juga §5.6). `pitch` dan `roll` dari `pitchAt`/`rollAt` dunia, supaya AI
  tidak melayang atau tenggelam di lereng.
- Kecepatan jelajah per kelas jalan (usulan; pembangun boleh menyetel): primary/secondary ~13 m/s,
  tertiary ~11, residential/unclassified ~8, service/living_street ~5.
- Menjelang ujung jalan (±30 m) mobil sudah memilih lanjutan acak dari `nextOptions` dan melambat sesuai
  sudut belok. Tanpa lanjutan (buntu, petak belum dimuat): mobil melambat, berhenti, lalu dibuang saat di
  luar pandangan (§5.5).
- Jaga jarak: salin aturan kerucut dari `traffic.js` (25 m ke depan, lebar 2,2 m, berhenti ~6,5 m di
  belakang), dengan pemain dan semua AI sebagai penghalang. Pemain yang melawan arah tetap penghalang.
- Lampu: rem saat melambat; sein kiri/kanan ~30 m sebelum belokan yang sudutnya > 30°.

### 5.3 Memberi jalan di simpang

- Simpang = titik temu dengan ≥ 3 lengan. Mobil yang mendekat (±15 m) memeriksa mobil lain (AI dan
  pemain) yang berada di zona simpang atau mendekat dalam ±15 m dari lengan lain.
- Mobil memberi jalan kepada yang **jalannya berkelas lebih besar** (urutan `ROAD_WIDTH` kelas OSM), dan
  sesama kelas kepada yang **datang dari kanan**. Mobil yang sudah di dalam zona simpang selalu didahulukan.
- Anti-deadlock: mobil yang sudah menunggu lebih dari ~4 s dengan semua lawan juga menunggu, jalan
  (urutan pecah-seri tetap, misalnya id mobil terkecil). Pemain tidak pernah dianggap "menunggu", jadi AI
  tetap menunggu pemain.
- Pemain dihitung sebagai penghalang di simpang kalau berada di zona simpang (kecepatan berapa pun), atau
  mendekat di lengan lain dengan kecepatan > 0,5 m/s. Pemain yang diam di lengan, misalnya rem tangan
  terkunci di A, tidak menahan AI (keputusan controller).
- Pemain tidak dipaksa taat; aturan ini hanya untuk AI.

### 5.4 Lajur

- Offset lateral = seperempat lebar jalan ke kiri arah jalan, untuk jalan dua arah; jalan `oneway`
  memakai garis tengah. Jumlah lajur OSM tidak dipakai.
- Di simpang, mobil menyambung offset jalan masuk ke offset jalan keluar dengan lengkung pendek; bentuk
  tepatnya diserahkan ke pembangun (§6).

### 5.5 Muncul dan hilang

- Target jumlah = pilihan menu (§5.7). Satu kemunculan per frame paling banyak, seperti `traffic.js`.
- Titik muncul: di jalan terindeks, berjarak 150–300 m dari pemain, di petak dimuat, tidak dalam 15 m dari
  mobil lain, dan **tidak di dalam kerucut pandang pemain** (±60° dari arah kamera) kecuali jaraknya
  > 250 m.
- Mobil yang tertahan tetap dihitung dalam target. Mobil yang diam > 20 s dibuang begitu di luar kerucut
  pandang atau > 250 m, supaya jalan tidak penuh mobil macet (keputusan controller).
- Mobil dibuang kalau lebih dari 350 m dari pemain, atau berhenti tanpa lanjutan, atau petaknya dibuang
  — dua yang terakhir hanya saat di luar kerucut pandang atau > 250 m. Petak yang dibuang di bawah mobil
  yang masih terlihat tidak terjadi dalam praktik (streamer membuang petak jauh), tapi kalau terjadi,
  mobil dibuang juga.
- Saat sesi dimulai, mobil disebar langsung di jalan terindeks dalam radius (di luar 40 m dari titik A),
  supaya peta tidak kosong di detik pertama.

### 5.6 R42: jalan rata melintang

- Di zona jalan (`roadQuery` → `zone: 'road'`), tinggi permukaan = tinggi tanah di **titik garis tengah
  terdekat** pada segmen jalan itu, bukan di titik roda. Di luar jalan (bahu, rumput), tinggi tetap dari
  kisi tanah. Simpang sudah datar dari sprint 2.
- Satu fungsi bersama dipakai fisika (`heightAt` dunia nyata untuk roda, `rollAt`, `pitchAt`) dan oleh
  geometri pita aspal yang digambar, sehingga roda tidak tenggelam atau melayang.
- Transisi di tepi aspal ke bahu boleh berupa undakan kecil; bahu yang menutup undakan itu bagian dari
  pembangun (§6). Pita yang rata dan tanah yang miring tidak boleh menembus satu sama lain secara terlihat.
- Ukuran: miring terbesar pada lintasan uji Djuanda (sekarang 10,06° dari lereng 17,75 %) turun ke kurang
  dari 2° di jalan lurus.

### 5.7 Menu dan sambungan ke `main.js`

- Menu peta mendapat pilihan **Lalu lintas: Mati / Sedang (8) / Ramai (12)**, bawaan Sedang, disimpan
  bersama pengaturan lain.
- `driveMap` memulai `MapTraffic` sesuai pilihan; `Traffic` bundaran tetap 0 di sesi peta. Tabrakan
  pemain (`checkCollision`), minimap, dan `TrafficView` membaca daftar mobil dari lalu lintas yang aktif
  (bundaran atau peta), tanpa mengubah perilaku bundaran.
- `MapTraffic.update(dt, car)` dipanggil di tempat yang sama dengan `traffic.update` sekarang (sesudah
  `checkCollision`, di dalam langkah simulasi), lewat satu fungsi baru yang dipanggil `simulate()`.
  Kerjanya per mobil hanya kueri ringan (§5.1); tidak ada pembangunan indeks di sini.
- `simulate()` di `main.js` sudah ~55 baris; sambungan baru tidak boleh memperpanjangnya. Pecah bagian
  lalu lintas ke fungsi sendiri.

### 5.8 W1: peringatan di layar sempit

- Di layar sempit (lebar ≤ 480 px), `#warn` memakai huruf lebih kecil sehingga teks rem tangan terpanjang
  muat dalam ≤ 2 baris dan tidak menutupi `#dash` maupun `#minimap` di 375×667. Layar lebar tidak berubah.

## 6. Diserahkan ke pembangun

- Bentuk lengkung belok di simpang dan cara menyambung offset lajur.
- Angka penyetelan: kecepatan per kelas, jarak pandang belok, ambang deadlock, lebar kerucut pandang.
- Di mana job indeks titik temu diantrikan (antrean render yang sama dengan jenis job baru, atau antrean
  kedua), selama tidak menunggu petak digambar dan total per frame tetap dalam anggaran 4 ms.
- Cara pita aspal memakai fungsi tinggi bersama R42, dan bentuk tepi aspal–bahu.
- Struktur data indeks, selama aturan R20 dipatuhi.

## 7. Bukti selesai

- Task 0: periksa data paket Dago — jumlah titik temu, proporsi `oneway`, sebaran kelas jalan, dan
  berapa way yang menyeberang tepi petak. Ambang: ≥ 95 % penyeberangan tepi menemukan pasangan menurut
  aturan proyeksi §5.1 (≤ 1 m, sejajar). Di bawah itu: berhenti dan laporkan ke pemilik sebelum Task 1.
- Uji Node untuk graf (lanjutan, oneway, sambungan antarpetak, petak belum dimuat), aturan memberi jalan
  (kelas, kanan, sudah-di-dalam, anti-deadlock), jaga jarak terhadap pemain melawan arah, dan R42.
- Smoke Playwright sesi peta: AI muncul, bergerak, tidak di petak kosong, tidak saling tembus, berhenti di
  belakang pemain; pilihan menu Mati membuat nol mobil; miring di Djuanda < 2°; W1 di 375×667.
- Tangkapan layar dari kursi pengemudi dan dari atas dengan AI di simpang.
- `npm test`, suite `app` kemudipeta, `tests/smoke-peta-nyata.mjs`, `tests/smoke-peta-nyata-2.mjs` tetap hijau.
- Gerbang FPS Windows pemilik lulus pada kepadatan Ramai. Seperti sprint 2: tanpa hasil gerbang, sprint
  ditandai `peta-nyata-3-code-complete`; `peta-nyata-3-complete` baru sesudah pemilik melaporkan lulus.
  Kalau gagal, angka Ramai diturunkan sampai lulus (kartu: angka akhir ditetapkan oleh gerbang FPS).
