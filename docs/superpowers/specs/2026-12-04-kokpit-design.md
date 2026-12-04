# Desain: Kokpit semi-realistis, sprint 1

**Tanggal:** 2026-12-04
**Kartu maksud:** `docs/superpowers/intents/2026-12-04-kokpit-intent.md` (disetujui)
**Pemilik grafis:** Mac (HANDOFF §2 "Pembagian kerja Mac dan Windows")

## 1. Maksud dan alasannya

Grafis 3D dibawa ke gaya semi-realistis, dimulai dari kokpit, karena kokpit terlihat di setiap frame permainan. Kokpit balok-balok di `makeCockpit()` (`src/car-mesh.js`) diganti model hatchback kecil setir kanan yang generik. Modelnya dibuat di SolidCraft, materialnya di MaterialCraft, dan teksturnya di TextureCraft. Bagian yang dipakai pengemudi ikut bergerak: setir, jarum speedo dan rpm, tuas persneling, dan pedal. Spion yang memantulkan jalan dikerjakan di sprint 2.

Pemilik tidak menyebut alasan lain selain memperbaiki grafis. Simulator ini melatih skill mengemudi (HANDOFF §1), jadi kokpit yang terasa seperti mobil sungguhan membantu pemain merasa duduk di mobil. Itu tafsiran controller, bukan ucapan pemilik.

## 2. Tujuan sprint 1

- Dari kamera kokpit, dasbor, binnacle, setir, pilar A, plafon, kap, panel pintu, konsol tengah, jok, dan rumah spion berasal dari berkas aset di `assets/cockpit/`, bukan dari `BoxGeometry`.
- Setir berputar mengikuti `car.wheelDeg`. Jarum speedo mengikuti `car.speed`, jarum rpm mengikuti `car.drivetrain.rpm`, tuas mengikuti `car.gear`, dan ketiga pedal mengikuti injakan. Grafis hanya membaca state.
- Z/C tetap menoleh. Tombol X (ditahan) membuat kepala menunduk ke tuas dan pedal.
- Renderer memakai tone mapping, environment map, dan bayangan matahari di dalam kabin. Warna dunia disetel ulang supaya tidak tampak lebih buruk dari sekarang.
- Pandangan ke jalan tidak lebih tertutup dari sekarang. Ukurannya mengikuti kartu maksud: rambu 8/12/18% dan garis give-way yang sekarang terlihat dari posisi awal skenario tetap terlihat di 1280×720. Plafon, sun visor, dan panel pintu boleh mengisi tepi layar, seperti di mobil sungguhan. Kokpit sekarang tidak pernah memperlihatkan atap: lis atapnya di 39,7° di atas horizon, padahal FOV 68° hanya menjangkau 34° ke atas. Karena itu kokpit baru akan terlihat lebih tertutup di bagian atas layar, dan itu disengaja.

## 3. Bukan tujuan

- Spion yang memantulkan (sprint 2). Di sprint 1, kaca ketiga spion berupa permukaan gelap.
- Bodi luar mobil pemain. Bodi tetap disembunyikan seperti sekarang (`PlayerCarView`). Kap ikut berkas kokpit.
- Mobil AI, jalan, rumput, langit, pohon, rumah.
- Kaca depan transparan, wiper, dan interior di belakang jok depan.
- Logo, emblem, atau tiruan dasbor model mobil tertentu.
- Tombol G29 untuk menunduk. Itu menyusul lewat PR Windows, karena pemetaan tombol ada di `src/input.js`.
- Mengubah fisika, input, atau state apa pun.

## 4. Anti-tujuan (gagal walau "jalan")

- Rambu tanjakan 8/12/18% atau garis give-way bundaran yang sekarang terlihat dari posisi awal skenario jadi tertutup kokpit baru. Pilar A tetap dibuat setebal pilar sungguhan. Kalau pilar kanan menutup rambu 18%, rambu yang digeser di `src/world-scene.js` (`addGradeSign`). Celahnya sekarang hanya 1,2–1,6°, dihitung builder check dari `HILL_START` dan pilar balok. Komentar tentang pilar di `src/hills.js:75-79` lalu dicatat di HANDOFF sebagai usang, karena berkas itu milik Windows.
- Matahari menerangi dasbor menembus atap, sehingga kabin tampak terang rata seperti tanpa atap.
- Setir, jarum, tuas, atau pedal berputar di titik yang salah: melayang, menembus dasbor, atau berputar terbalik dari arah gerak tangan dan kaki.
- FPS di PC Windows turun di bawah 60.
- Kokpit gagal dimuat tanpa pesan apa pun, sehingga pemain melihat dunia tanpa kokpit dan tidak tahu kenapa.
- Warna dunia (rumput, aspal, langit) jadi pucat atau gelap sesudah tone mapping, dan pemilik menilainya lebih buruk.

## 5. Batasan

- Tanpa build step. three.js r187 dari `vendor/`. `GLTFLoader` dan modul yang diimpornya disalin dari rilis r187 yang sama ke `vendor/addons/` dengan struktur foldernya, dan import map di `index.html` diberi entri `"three/addons/": "./vendor/addons/"`.
- Berkas yang boleh disentuh: `src/car-mesh.js`, `src/render.js`, `src/world-scene.js`, `src/style.css`, berkas grafis baru di `src/`, `assets/`, `vendor/`, `index.html` (import map dan teks tombol), serta `src/main.js` (berkas bersama: hanya wiring, disebut di PR).
- Berkas fisika dan input (daftar di HANDOFF §2) tidak diubah.
- Model `fable` hanya untuk subagent pembuat aset: model SolidCraft, material MaterialCraft, dan tekstur TextureCraft. Kode, test, dan review memakai routing biasa.
- Anggaran (pemilik memilih anggaran hemat walau PC-nya RTX 4050): seluruh kokpit ≤ 50.000 segitiga; tekstur 1024 untuk permukaan besar dan 512 untuk bagian kecil; berkas yang dimuat game (keenam glb ditambah `layout.json`) ≤ 25 MB; target ≥ 60 fps di PC Windows.
- Berkas kerja di `assets/cockpit/src/`: desain SolidCraft dan paket MaterialCraft di-commit. Proyek TextureCraft di-commit hanya kalau tiap berkasnya ≤ 10 MB. Yang lebih besar dimasukkan `.gitignore`, dan lokasinya dicatat di HANDOFF. Repo tanpa Git LFS, dan biner besar yang sudah masuk riwayat sulit dikeluarkan lagi.
- Test Node: `npm test` (408 test, harus tetap lulus). Modul yang mengimpor three.js tidak bisa dimuat Node, jadi logika yang perlu dites ditaruh di modul murni.

## 6. Pendekatan

Fakta yang menentukan, diukur 2026-12-04 dengan kotak uji:

- SolidCraft `file.export` ke glb menulis tiap body sebagai node terpisah, dalam mm, dengan node akar berskala 0,001 dan diputar -90° di sumbu X. Ekspornya **tanpa UV** (atribut hanya `POSITION` dan `NORMAL`).
- TextureCraft `mesh_import` membuat UV sendiri untuk mesh tanpa UV (UV terukur di rentang 0–1). `mesh_export` ke glb menggabungkan semua body jadi **satu mesh** dalam meter. Satu material menjadi satu primitive dengan tekstur PBR lengkap (warna, ORM, normal, oklusi) dalam PNG tertanam. Nama body hilang; nama material tetap.
- TextureCraft tidak memusatkan ulang mesh. Kotak di pusat (200, 0, 100) mm keluar di x 0,185–0,215, y 0,085–0,115, dan z −0,015–0,015 m, persis (x, z, −y) / 1000. Jadi posisi dan sumbu dari desain SolidCraft bertahan sampai glb akhir.

Tiga cara yang dipertimbangkan:

- **A. Satu berkas kokpit, satu material per bagian bergerak.** Kode memisahkan bagian bergerak berdasarkan nama material. Satu proyek TextureCraft. Kelemahannya, AO setir terpanggang di dasbor dan tidak bergeser saat setir berputar.
- **B. Kokpit diam satu berkas, tiap bagian bergerak satu berkas (dipilih).** Tiap bagian bergerak punya proyek TextureCraft sendiri, jadi AO-nya benar dalam posisi apa pun, dan tiap bagian bisa diganti sendiri. Harganya 5 berkas, bukan 1.
- **C. Tanpa TextureCraft:** tekstur MaterialCraft diulang langsung di kode. Tanpa AO, dan bertentangan dengan alat yang dipilih pemilik. Dibuang.

Pemilik menyerahkan cara membangun ke controller ("oke lanjut", 2026-12-04). Controller memilih B karena setir paling sering terlihat bergerak, dan AO yang salah di sana paling mudah tertangkap mata.

## 7. Desain

### 7.1 Kerangka koordinat

Semua berkas kokpit memakai kerangka lokal mobil, sama dengan `makeCarMesh()`: titik asal di tengah mobil di permukaan jalan, +x = kiri, +y = atas, +z = depan, dalam meter. Berkas bagian bergerak juga ditulis di kerangka ini, di posisi diamnya. Engsel tidak dipindah ke titik asal.

Di SolidCraft (mm, Z ke atas), titik mobil `(X, Y, Z)` m dimodel di `(1000·X, −1000·Z, 1000·Y)` mm. Jadi depan mobil mengarah ke −Y SolidCraft, kiri ke +X, dan atas ke +Z. Ini mengikuti putaran node akar yang terukur (glTF = (x, z, −y) / 1000).

Acuan dari kokpit sekarang: mata pengemudi di `(−0,38; 1,22; −0,10)` m, dengan pengemudi duduk di kanan (−x). Model baru boleh menggeser posisi mata kalau perlu, dan posisinya dicatat di manifest (§7.2).

### 7.2 Berkas aset dan manifest

```
assets/cockpit/
  cockpit.glb         kokpit diam: dasbor, binnacle (dengan lubang untuk dua muka jarum), pilar A,
                      plafon, sun visor, rumah spion tengah/kiri/kanan dengan kaca gelap, panel pintu,
                      konsol tengah, jok depan, karpet dan dinding footwell, kolom setir, kap
  wheel.glb           setir (lingkar, jari-jari, hub)
  lever.glb           tuas dan kenop (boot karet ikut kokpit diam)
  pedal-clutch.glb    pedal kopling
  pedal-brake.glb     pedal rem
  pedal-gas.glb       pedal gas
  layout.json         manifest (di bawah)
  src/                berkas kerja: desain SolidCraft, paket MaterialCraft, proyek TextureCraft
```

Bentuk `layout.json`, semua angka di kerangka mobil (§7.1):

```json
{
  "eye": [-0.38, 1.22, -0.10],
  "parts": {
    "wheel":        { "file": "wheel.glb",        "pivot": [x, y, z], "axis": [x, y, z] },
    "lever":        { "file": "lever.glb",        "pivot": [x, y, z] },
    "pedalClutch":  { "file": "pedal-clutch.glb", "pivot": [x, y, z], "axis": [x, y, z] },
    "pedalBrake":   { "file": "pedal-brake.glb",  "pivot": [x, y, z], "axis": [x, y, z] },
    "pedalGas":     { "file": "pedal-gas.glb",    "pivot": [x, y, z], "axis": [x, y, z] }
  },
  "dials": {
    "speedo": { "center": [x, y, z], "normal": [x, y, z], "radius": r },
    "rpm":    { "center": [x, y, z], "normal": [x, y, z], "radius": r }
  }
}
```

- Warna (kartu maksud): plastik interior abu gelap, jok kain gelap, dan kap tetap biru `0x2b5fae` seperti sekarang.
- `pivot` adalah titik engsel. `axis` adalah sumbu putar satuan. Arah positifnya ditetapkan supaya sudut positif berarti setir diputar ke kanan (searah jarum jam dilihat pengemudi) dan pedal diinjak.
- Tuas berputar di sendi bola pada `pivot`, jadi tidak punya `axis` (§7.4).
- `dials` menunjuk pusat dan arah hadap lubang muka jarum di binnacle.
- Angka di manifest diambil dari parameter desain SolidCraft dan diperiksa dengan `body_topology` atau `measure`, bukan ditebak.

### 7.3 Kode

- **`src/cockpit-pose.js` (baru, murni, tanpa three.js):** semua pemetaan state ke pose, dites di Node.
  - `speedoAngle(speedMs)`: skala 0–200 km/j di sapuan 240°, nol di kiri bawah.
  - `rpmAngle(rpm)`: skala 0–8000 rpm di sapuan 240°.
  - `leverTilt(gear)`: kemiringan tuas `{ side, fore }` dalam radian untuk N, 1–6, dan R (pola H, §7.4).
  - `pedalAngle(value)`: injakan 0..1 menjadi sudut pedal, linear sampai sudut injak penuh.
  - `clutchPedalLevel(clutch, engage)`: `clutch` kalau berupa angka; kalau `null` (kopling otomatis), `1 − engage`. Sama dengan `clutchBarLevel()` di `main.js`.
  - `validateLayout(json)`: memeriksa semua kunci di §7.2. Kalau ada yang hilang atau bukan angka, ia melempar galat yang menyebut kuncinya.
- **`src/cockpit-model.js` (baru, grafis):** memuat `layout.json` dan keenam glb. Tiap bagian bergerak dibungkus grup engsel: `pivot.position = layout.pivot`, lalu mesh di dalamnya diberi `position = −pivot`, sehingga geometri tidak diubah. Ia juga membuat muka jarum dan jarumnya (§7.5). Hasilnya objek `{ group, setPose(state) }`.
- **`src/car-mesh.js`:** `makeCockpit()` lama dan semua balok kokpit dihapus. `PlayerCarView` menempelkan kamera ke grup kokpit di posisi `eye` dan menambahkan model begitu selesai dimuat. `sync(car, pedals)` memanggil `setPose`.
- **`src/render.js`:** setelan renderer (§7.6). Ia mengekspos `view.ready`, sebuah promise yang selesai ketika kokpit sudah dimuat, atau ditolak dengan nama berkas yang gagal. Signature render berubah jadi `render(car, traffic, { look, down, pedals })`.
- **`src/main.js` (wiring):** mengirim `pedals: { clutch: clutchPedalLevel(inp.clutch, car.drivetrain.engage), brake: inp.brake, throttle: inp.throttle }` dan `down` (X, dihaluskan seperti `look`). Kegagalan `view.ready` ditampilkan lewat toast. `clutchBarLevel()` memakai fungsi yang sama dari `cockpit-pose.js`.
- **`index.html`:** import map `three/addons/`, dan teks tombol di menu ditambah "X menunduk".

### 7.4 Bagian bergerak

- **Setir:** berputar di `axis` sebesar `car.wheelDeg` derajat. Arahnya sama dengan sekarang: `+wheelDeg` (kanan) memutar setir searah jarum jam dilihat pengemudi.
- **Jarum:** sudut dari `speedoAngle` dan `rpmAngle`, berputar di sekitar `normal` dial. Tanpa penghalusan, karena state sudah halus per frame.
- **Tuas:** pola H dilihat dari atas: kolom kiri 1 (depan) dan 2 (belakang), tengah 3/4, kanan 5/6, dan R di kolom keempat paling kanan, belakang. N tegak di kolom 3/4. Kiri di sini berarti kiri pengemudi (+x mobil). Tuas bergerak menuju pose barunya dalam sekitar 0,12 detik, tidak melompat, karena di mobil sungguhan tuas tidak berpindah seketika. Kalau `car.gear` bernilai di luar daftar, tuas kembali ke N.
- **Pedal:** sudut dari `pedalAngle`. Pedal kopling memakai `clutchPedalLevel`.

### 7.5 Muka jarum

Muka speedo dan rpm digambar dengan Canvas 2D menjadi `CanvasTexture`, sekali saat dimuat, lalu ditempel ke cakram di `dials.*.center`. Arah "jam 12" muka jarum adalah proyeksi sumbu +y mobil ke bidang dial. Speedo memakai skala km/j besar (0–200) dengan cincin mph kecil di dalam. HANDOFF §1 mencatat mph sebagai hal yang harus diganti, karena penggunanya orang Indonesia. Muka jarum tidak mengikuti pilihan satuan di menu; HUD tetap mengikutinya. Rpm memakai skala ×1000 dengan zona merah mulai `PARAMS.redlineRpm` (6500, dibaca dari `drivetrain.js`). Jarum adalah bentuk tipis berwarna oranye terang (`MeshBasicMaterial`, supaya tetap terbaca di kabin gelap). Angka dan huruf tidak dimasukkan ke tekstur TextureCraft, supaya tetap tajam dan mudah diubah.

### 7.6 Renderer dan cahaya

- **Tone mapping:** kandidatnya `ACESFilmicToneMapping` dan `NeutralToneMapping`. Pembangun mengambil tangkapan layar keduanya dari posisi awal "Bundaran" dan "Latihan tanjakan", lalu pemilik yang memilih. Exposure dan intensitas `HemisphereLight` serta matahari disetel ulang sampai rumput, aspal, dan langit tidak lebih pucat atau gelap dari tangkapan layar sebelum sprint.
- **Environment map:** langit prosedural sederhana (gradasi langit ke tanah, dengan bercak terang di arah matahari), dibuat sekali lewat `PMREMGenerator.fromScene`. Tanpa berkas HDR. Peta ini dipasang ke `envMap` tiap material kokpit, **bukan** ke `scene.environment`. Di r187, `scene.environment` juga menambah cahaya ke material Lambert dunia (`vendor/three.module.js:18051`, ditemukan builder check), sehingga warna dunia ikut berubah di luar setelan tone mapping. Material dunia tetap Lambert di sprint ini.
- **Bayangan kabin:** matahari memancarkan bayangan dengan peta 2048 dan frustum ketat sekitar 4 m di sekeliling mobil pemain. Pusat frustum dipindah ke mobil tiap frame. Yang memancarkan dan menerima bayangan hanya mesh kokpit, jadi dunia tidak ikut dirender ke peta bayangan. Ini menjawab anti-tujuan "matahari menembus atap".
- `renderer.outputColorSpace` tetap sRGB (bawaan r187).

### 7.7 Menunduk (X)

Selama X ditahan, kepala menunduk sekitar 35° dan condong sekitar 0,1 m ke depan, dengan penghalusan yang sama seperti `look`. Menunduk boleh digabung dengan Z/C, dan urutan rotasi kamera menjadi `YXZ` (yaw dulu, lalu pitch). Ukuran berhasilnya: di FOV 68 dan 1280×720, kenop tuas dan bagian atas ketiga bantalan pedal terlihat selama X ditahan.

### 7.8 Memuat dan gagal

Kokpit dimuat sekali saat halaman dibuka, paralel, ketika menu masih tampil. Kalau satu berkas gagal (404, glb rusak, atau `validateLayout` melempar galat), `console.error` mencatat nama berkas dan sebabnya, `view.ready` ditolak, dan `main.js` menampilkan toast "Kokpit gagal dimuat: <berkas>". Permainan tetap bisa dijalankan tanpa kokpit. Tidak ada kokpit balok cadangan.

## 8. Pengujian dan gerbang

- **Test Node (TDD):** `tests/cockpit-pose.test.js` menguji semua fungsi di §7.3: titik ujung dan tengah tiap skala, tiap gigi termasuk R dan nilai asing, kopling otomatis, serta `validateLayout` atas `assets/cockpit/layout.json` yang asli dan atas salinan yang kuncinya dihapus. Suite penuh harus lulus: 408 + test baru.
- **QA browser (Playwright, Chrome headless):**
  - Halaman dimuat tanpa error di console, dan `view.ready` selesai.
  - Kelima bagian bergerak ada di grup kokpit.
  - Pastikan rotasi tiap grup engsel berubah ke arah yang benar. `__sim.input.override` hanya menerima throttle, brake, dan clutch (`src/input.js:27`), dan `car.wheelDeg` ditimpa tiap frame selama skenario berjalan. Jadi injakan diubah lewat override, gigi lewat tombol 1–6/N/R dengan kopling dari override, dan `wheelDeg` diubah saat permainan dijeda, lalu `view.render` dipanggil sekali.
  - Tangkapan layar di posisi awal "Bundaran" dan "Latihan tanjakan" dibandingkan dengan tangkapan layar sebelum sprint: rambu dan garis give-way harus terlihat. Pohon dan rumah ditempatkan dengan `Math.random()`, jadi QA memberi seed lewat init script Playwright supaya kedua tangkapan layar sebanding.
  - Dengan X ditahan, tuas dan pedal terlihat.
  - Satu berkas glb diganti namanya, lalu pastikan toast gagal muncul.
- **Gerbang pemilik 1, tampilan:** pemilik melihat tangkapan layar sebelum dan sesudah (kokpit, dunia, menoleh, menunduk) dan memilih tone mapping. Fase tidak `complete` tanpa persetujuan ini.
- **Gerbang pemilik 2, FPS:** di PC Windows (RTX 4050, Chrome), FPS ≥ 60 selama satu putaran bundaran dengan lalu lintas. Sampai gerbang ini lulus, fase berstatus `code-complete`. Mac dan SwiftShader tidak mewakili GPU itu (HANDOFF §2).
- **Mutasi:** dilewati, karena ini transformasi data dan tampilan, dan kegagalannya terlihat di layar (CLAUDE.md §2b).

## 9. Keputusan controller (bisa dibantah pemilik)

- Pendekatan B, dengan berkas bagian bergerak di kerangka mobil dan engsel dari manifest.
- Tombol X untuk menunduk, khusus keyboard di sprint ini.
- Muka jarum digambar dari kode: km/j besar dengan cincin mph kecil, jarum oranye, tidak mengikuti pilihan satuan di menu.
- Pola H dengan R di kolom keempat, belakang.
- Bayangan matahari khusus kabin (2048, frustum 4 m), dan environment dari langit prosedural yang dipasang hanya ke material kokpit.
- Kokpit balok lama dihapus tanpa cadangan. Kalau gagal dimuat, pemain diberi tahu lewat toast.
- Speedo 0–200 km/j, rpm 0–8000, sapuan 240°.
- Pilar A setebal pilar sungguhan. Kalau rambu 18% tertutup, rambunya yang digeser.
- Plafon dan visor kini terlihat di bagian atas layar.
- Anggaran 25 MB hanya untuk berkas yang dimuat game. Proyek TextureCraft di atas 10 MB tidak di-commit.

## 10. Diserahkan ke pembangun

- Bentuk dan proporsi rinci kokpit dalam batas §3 dan §5, termasuk letak mata yang baru.
- Pembagian material dan texture set dalam anggaran.
- Nilai exposure, intensitas cahaya, sudut injak penuh pedal, dan sudut kemiringan tuas.
- Cara memuat paralel dan urutan inisialisasi di `render.js`.

## 11. Sprint 2 (catatan, bukan lingkup sprint ini)

Spion tengah, kiri, dan kanan memantulkan jalan lewat render target sekitar 256 px, satu render tambahan per spion. Rumah dan kaca spion dari sprint 1 tetap dipakai, dan kaca gelapnya diganti tekstur render target.
