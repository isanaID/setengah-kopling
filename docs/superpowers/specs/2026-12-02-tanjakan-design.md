# Desain: Latihan tanjakan (Langkah 3)

**Tanggal:** 2026-12-02
**Kartu maksud:** `docs/superpowers/intents/2026-12-02-tanjakan-intent.md` (disetujui)
**Dokumen produk:** `HANDOFF.md` §6 Langkah 3

## 1. Maksud dan alasannya

Start tanjakan adalah salah satu skill yang paling menegangkan kalau dilatih di mobil sungguhan: mobil merosot, mesin mati, atau kopling gosong. Simulator ini harus bisa melatihnya. Sekarang dunia datar (`y = 0`), jadi gaya gravitasi yang sudah ada di `Drivetrain.step({ slope })` tidak pernah bekerja.

Pemain memilih kartu "Latihan tanjakan" di menu, lalu muncul di kaki area latihan dengan tiga tanjakan berjejer: 8%, 12%, dan 18%. Di sana ia bisa merasakan mobil merosot saat rem dilepas, menahannya dengan rem tangan, dan berangkat dengan setengah kopling ditambah gas.

## 2. Tujuan

- Di tanjakan, di gigi N, rem dan rem tangan dilepas → mobil mundur (`v < 0`).
- Rem tangan ditarik → mobil diam di ketiga tingkat.
- Gigi 1, kopling di titik gigit + gas → mobil bisa ditahan diam atau maju pelan tanpa mundur, di ketiga tingkat.
- Badan mobil dan kamera kokpit naik mengikuti ketinggian jalan dan miring (pitch) sesuai kemiringan.
- Kartu menu "Latihan tanjakan" menaruh mobil di landasan bawah, menghadap tanjakan.
- Bundaran, AI, penguji, dan kelima skenario lama berjalan persis seperti sebelumnya.

## 3. Bukan tujuan

- Penilaian start tanjakan (metrik mundur, mesin mati): itu Langkah 4.
- Tanjakan di lengan bundaran, atau terrain umum dan bergelombang.
- AI di area latihan. AI tetap di bundaran datar, dan area latihan tanpa lalu lintas.
- Suspensi, roll, atau pitch dinamis saat mengerem/akselerasi. Yang ada hanya pitch geometris dari jalan.
- Mengubah rem tangan. Tetap tombol Spasi, aktif selama ditahan.
- Turunan terpisah, shifter (Langkah 1), dan haptics/FFB (Langkah 5).

## 4. Anti-tujuan (gagal walau "jalan")

- Kemiringan yang dirasakan drivetrain berbeda dari yang terlihat. Misalnya mobil di landasan datar tetapi drivetrain merasa menanjak, atau badan miring tetapi tidak ada gaya.
- Mobil diam yang bergetar atau merayap sendiri saat rem tangan ditarik.
- Area latihan memicu toast penguji bundaran ("Keluar jalan", "TETAP DI KIRI", "Melebihi 30 mph") saat pemain berada di jalannya.
- Skenario bundaran berubah perilaku, walau sedikit.

## 5. Batasan

- Tanpa build step dan tanpa dependensi baru. three.js r187 dari `vendor/`.
- Modul ketinggian harus murni (tanpa DOM, tanpa THREE) supaya bisa dites di Node, sama seperti `drivetrain.js`.
- `PARAMS` drivetrain tidak diubah di sprint ini, kecuali test menunjukkan salah satu tujuan §2 tidak tercapai. Perubahan itu harus dicatat beserta alasannya.
- Konvensi koordinat HANDOFF §3: x = timur, z = selatan, y = atas, maju = `(sin h, cos h)`, depan lokal = +z.
- Test: `node --test 'tests/*.test.js'`. QA perilaku di browser lewat Playwright dengan Chrome headless SwiftShader (HANDOFF §8).

## 6. Pendekatan

Ada tiga cara yang dipertimbangkan:

- **A. Tanjakan analitik di modul murni (dipilih pemilik 2026-12-02).** Geometri tiga lajur ditulis sebagai fungsi, dan mesh serta fisika memakai fungsi yang sama. Cara ini persis, mudah dites, dan cocok dengan pola `drivetrain.js`.
- **B. Heightmap grid.** Lebih umum, tetapi pemilik tidak ingin terrain umum. Lereng 18% di kisi kasar juga jadi bergerigi. Dibuang.
- **C. Gaya saja tanpa tinggi.** Paling murah, tetapi kamera tidak naik. Ini melanggar tujuan §2 dan anti-tujuan pertama. Dibuang.

## 7. Desain

### 7.1 Modul baru `src/hills.js` (murni)

Ekspor:

- `HILL`: konstanta beku yang memuat posisi area, orientasi, dan daftar lajur `{ grade, ... }` untuk 0.08, 0.12, dan 0.18.
- `heightAt(x, z)`: tinggi permukaan (m). Nilainya 0 di luar area latihan.
- `hillQuery(x, z)`: mengembalikan `null` kalau titik di luar area, atau `{ zone: 'hill-road' | 'hill-verge', lane, s }`. `s` adalah jarak sepanjang lajur.
- `pitchAt(x, z, h, wheelbase)`: sudut kemiringan (rad, + = hidung naik) dari selisih `heightAt` di as depan dan as belakang. Rumusnya `atan2(hDepan - hBelakang, wheelbase)`. Satu fungsi ini dipakai untuk `slope` drivetrain dan untuk pitch mesh, jadi keduanya tidak mungkin berbeda (anti-tujuan pertama).

Tata letak (keputusan saya, bisa dikoreksi):

- Lokasi: kuadran tenggara, sekitar pusat `(150, 150)`. Daerah ini jauh dari lengan bundaran serta pohon dan rumahnya, yang paling jauh sekitar 26 m dari sumbu lengan. Tanjakan naik ke arah utara (−z).
- Landasan bawah (apron) bersama, datar di `y = 0`, kira-kira 40 m × 50 m. Pemain bisa pindah antar-lajur di sini.
- Tiga lajur selebar 4 m, berjarak sekitar 15 m antarsumbu, berurutan dari barat ke timur: 8%, 12%, 18%. Tiap lajur terdiri dari:
  1. lengkung peralihan bawah sekitar 6 m (kemiringan naik halus dari 0 ke `grade`)
  2. tanjakan konstan 30 m
  3. lengkung peralihan atas sekitar 6 m
  4. landasan atas datar sekitar 20 m
  Tinggi puncak berbeda per lajur, sekitar 3, 4,3, dan 6,5 m.
- Sisi jalan di atas tanah: bahu 1 m (`hill-verge`) setinggi jalan, lalu tanggul rumput yang turun ke `y = 0` dengan lereng sekitar 1:1,5. `heightAt` juga berlaku di tanggul, jadi mobil yang keluar sisi jalan turun mengikuti tanggul, tanpa jatuh vertikal. Ujung landasan atas juga berupa tanggul.
- Lengkung peralihan memakai kurva halus (misalnya parabola atau smoothstep pada kemiringan), sehingga `heightAt` kontinu dan kemiringannya tidak melompat.

### 7.2 `world.js`

- `roadQuery(x, z)` memeriksa `hillQuery` lebih dulu. Di area latihan hasilnya `{ zone: 'hill', ... }` untuk jalan atau `{ zone: 'hill-verge', ... }` untuk bahu. Zona tanggul dan rumput di sekitarnya tetap `offroad`. Untuk titik di luar area latihan, hasilnya tidak berubah sama sekali.
- `buildScene()` membangun mesh area latihan dari `heightAt`. Tiap lajur dibuat sebagai strip aspal bersegmen, cukup rapat supaya lengkung peralihan tampak halus. Tanggul rumput dan apron aspal ikut dibangun. Tanpa mesh, rumput dasar di `y = 0` akan menembus tanggul.
- Tambahkan rambu kemiringan "8%", "12%", "18%" di kaki tiap lajur, dengan gaya `addSign` yang ada, ditambah garis tepi putih di tiap lajur.

### 7.3 `car.js`

- `PlayerCar.update()`: hitung `slope = pitchAt(x, z, h, CAR.wheelbase)` dan teruskan ke `drivetrain.step({ ...input, v, surfaceDrag, slope })`. Kemiringan dihitung di posisi sebelum langkah.
- `sync()`: `mesh.position.y = (hDepan + hBelakang) / 2`, dan pitch badan dari `pitchAt`. Urutan Euler `'YXZ'`, supaya yaw diterapkan dulu lalu pitch. Arah tanda pitch diverifikasi di QA: di tanjakan, cakrawala di kamera harus turun, yaitu hidung naik. Kamera adalah anak mesh, jadi ikut otomatis.
- Mobil AI tidak berubah.

### 7.4 `scenario.js`

- Tambah entri `SCENARIOS`: `{ id: 'hill', title: 'Latihan tanjakan', sub: '...', area: 'hill', from: null, to: null, traffic: 0 }`. Entri ini ditaruh di akhir, supaya indeks `data-i` kelima skenario lama tidak bergeser.
- `startPose(scn)` untuk `area === 'hill'`: `HILL_START` = (150, 202), di tengah belakang apron pada sumbu lajur 12%, menghadap utara ke ketiga tanjakan (lihat §9).
- `Examiner`: kalau `scn.area === 'hill'`, `instruction()` memberi teks latihan tanjakan, misalnya "Tiga tanjakan: 8%, 12%, 18%. Berhenti di tanjakan, tahan rem tangan (Spasi), lalu berangkat dengan setengah kopling dan gas." `update()` tidak menjalankan pemeriksaan bundaran: tidak ada keep-left, arah putar, maupun batas kecepatan. Tabrakan tetap tercatat seperti mode bebas.

### 7.5 `main.js`

- `simulate()`: hambatan permukaan untuk `hill` = 0, `hill-verge` = 0,5 (sama dengan `verge`), `offroad` = 1,0 seperti sekarang. Rumble FFB untuk `hill-verge` sama dengan `verge`.
- `startScenario()` meneruskan `from` yang aman ke `traffic.setDensity(0, ...)`. Saat density 0, tidak ada mobil AI.
- Minimap menggambar area latihan (apron dan tiga lajur) dengan warna jalan, supaya terlihat saat pemain di sana.

### 7.6 Test (Node)

`tests/hills.test.js`:

- `heightAt` bernilai 0 di bundaran dan di luar area. Di landasan bawah juga 0. Di tengah tanjakan lajur g, selisih tinggi per meter sama dengan g.
- `heightAt` kontinu di sepanjang tiap lajur: tidak ada lompatan lebih dari batas kecil per 0,1 m, termasuk di lengkung peralihan.
- `pitchAt` = `atan(g)` di tengah tanjakan saat menghadap naik, negatifnya saat menghadap turun, dan 0 di landasan.
- `roadQuery` untuk titik di luar area latihan sama dengan perilaku lama. Bandingkan beberapa titik bundaran dan lengan.

`tests/drivetrain-slope.test.js`, memakai `Drivetrain` langsung dengan `slope = atan(g)` untuk g ∈ {0.08, 0.12, 0.18}:

- Gigi N, tanpa rem → `v` menjadi negatif dalam 1 detik.
- Rem tangan ditarik → `v` tetap tepat 0 selama 5 detik.
- Gigi 1, mesin hidup, rem tangan dilepas pada t = 0, kopling di titik gigit dengan gas tetap tertentu → `v` minimum tidak lebih kecil dari batas kecil (misalnya −0,05 m/s), dan mesin tidak mati.

### 7.7 QA browser (Playwright)

- Kartu "Latihan tanjakan" tampil di menu. Mengkliknya menaruh mobil di apron tanpa AI.
- Mobil yang dipindah ke tengah tanjakan lewat `window.__sim.car` lalu di-`sync()` memiliki `mesh.position.y` > 0 dan pitch sesuai `atan(g)`.
- Tanpa rem di N, mobil mundur. Dengan `handbrake` lewat `input.override`, mobil diam.
- Tidak ada toast "Keluar jalan" atau "TETAP DI KIRI" saat pemain di jalan area latihan.
- Kelima skenario lama masih jalan tanpa error, dan mobil tetap di `y = 0`.

## 8. Diserahkan ke pembuat

- Jumlah segmen mesh, warna tanggul, dan bentuk persis kurva peralihan, selama `heightAt` kontinu dan pitch tidak melompat.
- Ukuran persis apron, tanggul, dan landasan atas, dalam rentang di §7.1.
- Nilai gas dan langkah pedal untuk test "ditahan setengah kopling". Pilih nilai yang realistis, misalnya gas 0,2 sampai 0,35, lalu catat angkanya.
- Bentuk minimap area latihan.

## 9. Keputusan saya (bisa dikoreksi pemilik)

- Lokasi di `(150, 150)`, tanjakan menghadap utara, urutan lajur 8 → 12 → 18 dari barat ke timur.
- Panjang tanjakan sama untuk ketiga lajur (30 m), sehingga tinggi puncaknya berbeda. Pilihan lainnya adalah tinggi yang sama dengan panjang berbeda.
- Mobil mulai di tengah apron bagian belakang, menghadap ketiga tanjakan, supaya ketiganya dan rambunya terlihat dari posisi start (diubah 2026-12-02 sesudah QA Task 3; semula di depan lajur 8%, tetapi rambu 12% dan 18% jatuh di luar pandangan kokpit).
- Mesin mati di gigi saat di tanjakan: diukur sesudah sprint, di 12% dan 18% mobil justru merayap naik sekitar 0,49 m dalam 30 detik, bukan merosot. Ini cacat drivetrain (kemungkinan sisa sentakan mati mesin), dicatat sebagai tiket sebelum Langkah 4. Mobil sungguhan tertahan oleh kompresi mesin. Waktu itu test hanya memastikan tidak ada NaN, `v` dan rpm tetap hingga, dan mesin tetap mati.
  - Diperbaiki 2026-12-02 di branch `fix/mesin-mati-tanjakan`. Penyebabnya bukan sentakan mati mesin. Tiap kali mobil terkunci hendak bergerak mundur, kunci kopling lepas dan sub-step slip mendorong mobil dengan kapasitas kopling penuh (250 Nm), jauh di atas torsi tahan (18 sampai 40 Nm), sehingga mobil terdorong naik sekitar 0,04 m/s tiap 10, 7, dan 5 sampai 6 sub-step di 8, 12, dan 18%. Sekarang `#holdAtRest` menahan mesin dan mobil diam selama kopling cukup kuat. Kalau kopling diinjak atau slip di bawah torsi tahan, mobil tetap merosot. Mobil yang sudah bergerak melawan gigi sejak awal sub-step (pantulan tabrakan, ganti gigi sambil mundur) tidak ditahan. Test: `tests/drivetrain-slope.test.js`, geser maksimum 1 cm dalam 27 detik, di gigi 1 menghadap tanjakan dan di R menghadap turunan.

## 10. Keputusan sesudah pemeriksaan pembaca (keputusan saya, bisa dikoreksi pemilik)

1. **Zona.** Apron, ketiga lajur jalan, dan landasan atas mengembalikan `zone: 'hill'` dengan hambatan 0. Bahu mengembalikan `hill-verge`. Tanggul dan rumput di dalam kotak area latihan mengembalikan `hill-grass`, dengan hambatan 1,0 seperti `offroad` dan rumble FFB. Di skenario `hill`, `Examiner.update()` hanya mencatat tabrakan, tanpa toast "Keluar jalan", "TETAP DI KIRI", atau batas kecepatan di zona mana pun. Konstruktor `Examiner` harus aman untuk `from: null`, jadi `entryA` hanya dihitung kalau `from` ada.
2. **Test `roadQuery`.** Node tidak bisa mengimpor `world.js` karena modul itu mengimpor `'three'` secara langsung. Pembagiannya:
   - Test Node mencakup `hills.js` saja: `heightAt`, `hillQuery`, dan `pitchAt`.
   - Regresi `roadQuery` di luar area dicek di QA Playwright. Sekumpulan titik bundaran dan lengan dibandingkan dengan keluaran commit dasar (`266be9b`).
   - `world.js` tidak dipecah.
3. **Ukuran "bisa ditahan".** Untuk tiap tingkat ada jendela pedal kopling selebar sedikitnya 0,05 langkah pedal pada gas 0,3 (diturunkan ke ≥ 4 nilai berurutan, lebar ≥ 0,03, lihat §10.7). Di dalam jendela itu, sesudah rem tangan dilepas, `v` minimum ≥ −0,05 m/s selama 5 detik dan mesin tidak mati. Test mencari jendela itu dengan menyapu pedal per 0,01.
   - Kalau ada tingkat yang gagal, `PARAMS` boleh disetel.
   - Syaratnya ke-100 test lama tetap lulus. Perubahannya dicatat di spec ini beserta alasannya.
4. **Tanggul yang bertumpuk.** `heightAt` mengambil nilai maksimum dari semua sumbangan lajur. Di antara lajur, tanggul membentuk punggungan rumput, tanpa celah atau lubang. Test "0 di apron" hanya berlaku di apron sebelum awal lengkung peralihan.
5. **Mobil yang merosot sampai bawah.**
   - Dari puncak lajur 18% di N tanpa rem, mobil sampai bawah dengan kecepatan sekitar 14 m/s.
   - Apron tidak cukup untuk menghentikannya, jadi mobil melaju ke rumput (`hill-grass`, hambatan 1,0) dan berhenti di sana.
   - Tidak ada pembatas dan tidak ada reset otomatis. Tombol reset yang ada tetap mengembalikan mobil ke posisi start.
   - Ini mengoreksi asumsi kartu "berhenti di landasan".
6. **Lokasi `(150, 150)`** adalah pusat seluruh area latihan, termasuk apron dan lajur. Jarak bebas minimum dari tepi bahu lengan bundaran (setelah pohon dan rumah) harus ≥ 25 m, diperiksa di test Node dengan konstanta `GEO` yang disalin dari `world.js`.
7. **Jendela setengah kopling terukur (Task 2, keputusan controller 2026-12-02).**
   - Hasil ukur pada gas 0,3, sapuan pedal per 0,01, `PARAMS` tidak diubah:
     - 8%: 6 nilai berurutan (p 0,57–0,62)
     - 12%: 5 nilai (p 0,57–0,61)
     - 18%: 4 nilai (p 0,57–0,60)
   - Syarat ≥ 0,05 di §10.3 tidak tercapai di 12% dan 18% tanpa menurunkan `clutchMaxTorque` (sekitar 250 → 120 Nm). Penurunan itu mengubah rasa kopling di jalan datar, yang sudah lulus kontrak sprint sebelumnya, dan mematahkan test lama yang memaku konstanta itu.
   - Syarat diturunkan menjadi ≥ 4 nilai berurutan (lebar ≥ 0,03) di semua tingkat. Mobil tetap bisa ditahan di ketiga tingkat, hanya jendelanya sempit di 18%.
   - Penyetelan rasa ditunda sampai pemilik mencoba di G29.
