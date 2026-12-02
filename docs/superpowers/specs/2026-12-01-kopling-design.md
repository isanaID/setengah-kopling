# Desain: mesin, kopling, dan gigi manual (Langkah 2)

**Tanggal:** 2026-12-01
**Kartu maksud:** `docs/superpowers/intents/2026-12-01-kopling-intent.md` (disetujui)
**Sumber:** `HANDOFF.md` §6 Langkah 2, §7

## 1. Maksud dan alasannya

Setengah Kopling adalah simulator belajar nyetir **mobil manual**. Nilai produknya ada pada skill yang mahal dan menegangkan kalau dilatih di mobil sungguhan: menemukan titik gigit kopling, start tanpa mesin mati, merayap. Sekarang mobilnya matic palsu (D/R, gas langsung jadi percepatan), jadi skill itu belum bisa dilatih sama sekali. Pekerjaan ini membuat mobilnya manual sungguhan. Shifter fisik menyusul di Langkah 1, jadi gigi sementara dipilih lewat keyboard dan tombol G29.

## 2. Tujuan

1. Dari diam di gigi 1, kopling dilepas cepat tanpa gas → **mesin mati**. Ada tanda di HUD, dan mesin hanya hidup lagi lewat tombol start.
2. Kopling dilepas pelan sampai titik gigit tanpa gas → mobil **merayap** dan mesin tetap hidup.
3. Masuk gigi 3 di ~10 km/j lalu kopling dilepas → mesin **ngempos** (rpm jatuh di bawah idle dan mobil tidak bisa berakselerasi normal) atau mati.
4. RPM di HUD, LED G29, dan suara mesin mengikuti putaran mesin dari model, bukan pita kecepatan.
5. Pindah gigi tanpa menginjak kopling → gigi **tidak masuk**, dan muncul peringatan "gigi bergesekan".

## 3. Bukan tujuan

- Shifter fisik dan registry multi-gamepad (Langkah 1).
- Tanjakan dan kemiringan dunia (Langkah 3). Rumus gaya sudah memuat `m·g·sin(θ)` dengan θ = 0.
- Skenario dan penilaian baru (Langkah 4). Event `stall` dan `grind` disediakan, tapi belum dinilai.
- Getaran mesin di setir dan FFB baru (Langkah 5).
- Mode matic. Desain hanya tidak menutup jalannya (logika pilih gigi terpisah dari fisika).
- Satuan km/j dan lokalisasi (Langkah 6).
- Slider titik gigit di menu (pakai default dulu).

## 4. Anti-tujuan (gagal walau "jalan")

- Angka rpm atau kecepatan berayun, bergetar, atau meledak saat kopling terhubung penuh.
- Mobil merayap sendiri saat netral, atau bergeser saat rem diinjak di tempat datar.
- Mesin mati tanpa sebab yang bisa dipahami pemain (tanpa tanda, tanpa cara menyalakan ulang).

## 5. Batasan

- Browser, three.js r187 dari `vendor/`, import map, **tanpa build step**, tanpa dependensi npm.
- Pemilik menguji di Chrome/Edge Windows lewat LAN. Mac hanya menyajikan dan menjalankan test.
- Mapping input selalu lewat kalibrasi, jangan hard-code indeks tombol/axis (`HANDOFF.md` §7).
- `car.v` juga diubah dari luar oleh `main.js` (tabrakan `v *= -0.2`, pulau tengah `v *= 0.6`).
- Berkas proyek tidak di-commit tanpa permintaan pemilik.

## 6. Pendekatan

| | Pendekatan | Untung | Rugi |
|---|---|---|---|
| **1 (dipilih pemilik)** | Modul murni `src/drivetrain.js` memegang mesin, kopling, gigi, **dan kecepatan maju**. `car.js` tetap memegang belok. | Bisa diuji di Node tanpa browser. Kopling terkunci stabil karena mesin dan mobil dihitung bersama. | Sedikit kode penghubung `car.js` ↔ drivetrain. |
| 2 | Fisika ditanam di `PlayerCar.update()`. | Berkas lebih sedikit. | `car.js` mengimpor three.js → test hanya lewat browser. Berkas makin gemuk. |
| 3 | Drivetrain hanya mengirim torsi, `car.js` mengintegrasikan kecepatan. | — | Kopling terkunci jadi kopel kaku antar dua integrator → berayun/meledak. Dibuang. |

## 7. Desain

### 7.1 Modul `src/drivetrain.js`

Tanpa import. Kelas `Drivetrain` dengan state:

- `engineOn` (bool), `omegaE` (rad/s mesin), `gear` (`'N' | 1..5 | 'R'`), `v` (m/s, bertanda, + = maju)
- `locked` (bool, kopling terkunci), `events` (antrean `'stall' | 'grind' | 'started' | 'startRefused'`, dikosongkan pemanggil tiap frame)

Antarmuka:

- `reset()` → mesin hidup di idle, gigi N, `v = 0`.
- `step(dt, inp)` dengan `inp = { throttle, brake, clutch, handbrake, v, slope = 0, surfaceDrag = 0 }`. `clutch` = posisi pedal 0 (lepas) … 1 (injak penuh). Menerima `v` dari luar (supaya tabrakan ikut terhitung), memecah `dt` jadi sub-step tetap **1/240 s** (sisa dibawa ke frame berikut), lalu mengembalikan `v` baru.
- `requestGear(g, clutch)` → masuk kalau kopling cukup terinjak, kalau tidak event `grind`.
- `shiftUp(clutch)`, `shiftDown(clutch)` → urutan R ↔ N ↔ 1 … 5.
- `start(clutch)` → hidupkan mesin.
- getter `rpm`, `engage`.

Nilai awal (dari `HANDOFF.md`, boleh disetel sesuai rasa): massa 1100 kg, jari-jari ban 0.3 m, rasio 1 = 3.5, 2 = 1.9, 3 = 1.3, 4 = 1.0, 5 = 0.8, R = 3.3, final drive 4.1.

### 7.2 Mesin

- Torsi = `curve(rpm) · throttleEff − friksi(rpm)`. Kurva realistis di rpm rendah (~96 Nm @ 800 rpm), turun curam ke dataran lemah ~16–20 Nm di 450–560 rpm, puncak ~130 Nm di ~4000 rpm (diubah 2026-12-01, lihat §10), turun ke redline 6500. Limiter memotong gas di atas 6500.
- **Pengatur idle:** kalau mesin hidup dan rpm < ~900, tambah gas efektif secukupnya untuk menahan ~800 rpm, dengan batas torsi (cukup untuk merayap di datar, tidak cukup untuk menahan kopling yang dilepas cepat di gigi 1).
- **Mesin mati:** kalau mesin hidup, gigi ≠ N, `engage > 0`, dan rpm < **450** → `engineOn = false`, event `stall`. Mesin mati: torsi 0, friksi menurunkan `omegaE` ke 0.
- **Start:** hanya kalau gigi N atau kopling terinjak ≥ 0.9. Kalau tidak, event `startRefused`. Start yang berhasil membawa rpm ke idle.

### 7.3 Kopling

- `travel = 1 − clutch`. `engage = smoothstep((travel − 0.35) / (0.55 − 0.35))`, jadi titik gigit di 35–55% langkah pedal.
- Kapasitas torsi = `engage · Tc_max`, dengan `Tc_max` di atas torsi puncak mesin (mis. 250 Nm).
- **Slip:** kalau `omegaE` ≠ `ωroda · rasio · final`, kopling mentransfer `kapasitas · sign(Δω)`.
- **Terkunci:** kalau `|Δω|` kecil **dan** torsi yang dibutuhkan untuk tetap sinkron ≤ kapasitas, mesin dan mobil dihitung sebagai satu inersia gabungan. Lepas kunci kalau torsi yang dibutuhkan melebihi kapasitas.
- Gigi N atau `engage = 0`: mesin dan mobil bebas.

### 7.4 Kendaraan (arah maju)

Gaya = torsi roda / r − rem − drag udara − rolling resistance − hambatan permukaan − `m·g·sin(slope)`. Rem dan rem tangan memakai model gesek statis: kalau `|v|` ≈ 0 dan gaya rem ≥ gaya lain, `v = 0` (tidak bergeser). Nilai kekuatan rem diambil dari `CAR.brakeDecel` yang ada.

### 7.5 Ganti gigi

- Kopling dianggap "cukup terinjak" kalau `engage < 0.1`.
- Masuk gigi 1–5 atau R tanpa kopling → gigi tetap, event `grind`.
- Keluar ke N selalu boleh, tanpa kopling.
- R hanya kalau `|v| < 0.5` m/s. Kalau lebih cepat → `grind`.

### 7.6 Input (`src/input.js`)

- `state.clutch` diisi:
  - **Pad + pedal kopling terkalibrasi** (`map.clutch.axis != null`): dari pedal, lewat `pedal()` dengan penjaga `pedalSeen` yang sama seperti gas/rem.
  - **Keyboard:** tombol **Shift** menjadi rampa: naik ke 1 dalam ~0.15 s saat ditahan, turun ke 0 dalam ~2 s saat dilepas, supaya pemain keyboard bisa merayap dengan menekan-lepas Shift di sekitar titik gigit (keputusan saya, lihat §9).
  - **Pad tanpa pedal kopling** (`map.clutch.axis == null`): **kopling otomatis**. Kopling diinjak penuh saat ganti gigi (~0.3 s), lalu `engage` diatur supaya rpm tidak jatuh di bawah ~1100 saat start. Ganti gigi di mode ini tidak pernah `grind`. Shift tetap bisa menimpa.
- Ganti gigi: keyboard **1–5** langsung, **N** netral, **R** mundur, **I** start mesin. Tombol G29 hasil kalibrasi: `gearUp`, `gearDown`, `start` (ketiganya opsional).
- Aksi lama `reverse` (D/R) dihapus. Wizard kalibrasi: langkah "ganti D/R" diganti tiga langkah opsional "gigi naik", "gigi turun", "start mesin". Bentuk mapping hanya menambah kunci opsional di `buttons`, jadi tetap `.v1`. Mapping lama yang punya `buttons.reverse` diabaikan.
- Konflik: tombol R sebelumnya = "reverse" lewat keyboard (`KeyR` di `actions`). Sekarang R = masuk gigi mundur.

### 7.7 Penghubung `car.js` dan `main.js`

- `PlayerCar` memiliki satu `Drivetrain`. `PlayerCar.update()` membuang blok percepatan lama, memanggil `drivetrain.step(dt, { ...input, v: this.v, surfaceDrag })`, memakai `v` hasilnya untuk kinematika belok yang sudah ada. `car.gear` menjadi getter ke `drivetrain.gear`. `car.reset()` memanggil `drivetrain.reset()`.
- `main.js`: pita kecepatan dihapus. LED G29 = `(rpm − 2500) / 3200` seperti sekarang, suara = `audio.engine(rpm, throttle, engineOn)`. Event `stall` / `grind` / `startRefused` menjadi peringatan lewat `warn` yang ada.

### 7.8 HUD (`index.html`)

- Gigi: `N`, `1`–`5`, `R` (menggantikan D/R).
- Angka RPM di dekat speedometer.
- Bar ketiga **kopling** di samping bar gas dan rem.
- Tanda tetap **"MESIN MATI — tekan I atau tombol start"** selama mesin mati.
- Peringatan sementara: "Gigi bergesekan, injak kopling penuh dulu", "Injak kopling atau pindah ke N untuk menyalakan mesin".

### 7.9 Test

- `tests/drivetrain.test.js` dijalankan dengan `node --test`. Tambah `package.json` minimal `{ "type": "module", "scripts": { "test": "node --test 'tests/*.test.js'" } }`, tanpa dependensi. Kalau Node 22 ternyata sudah membaca ESM tanpa `type`, `package.json` boleh dilewati.
- Test meniru pedal sebagai deret nilai dari waktu ke waktu, untuk kelima tujuan di §2 plus: netral tidak merayap, rem menahan di datar, kopling terkunci di gigi 4 dengan gas konstan tidak berayun (rpm monoton halus).
- Browser: Playwright di Mac lewat `window.__sim` untuk HUD, keyboard (Shift, 1–5, N, R, I), dan peringatan. Pemilik menguji rasa dengan G29 di Windows.

## 8. Diserahkan ke pembuat

- Bentuk persis kurva torsi, friksi, gain pengatur idle, `Tc_max`, inersia mesin (~0.15 kg·m²), drag, dan rolling resistance. Syaratnya kelima tujuan di §2 dan anti-tujuan di §4 terpenuhi.
- Cara numerik mendeteksi kunci/lepas kopling, asalkan stabil di 240 Hz.
- Detail rampa Shift dan logika kopling otomatis, dalam batas §7.6.
- Tata letak HUD dalam gaya CSS yang sudah ada.

## 9. Keputusan sesudah pemeriksaan pembaca (keputusan saya, bisa dikoreksi pemilik)

1. **Angka "cepat" dan "pelan" di §2.** Penerimaan utama adalah rasa G29 pemilik. Test Node menjaga regresi dengan batas ini:
   - Tujuan 1: pedal dari 1 ke 0 dalam ≤ 0.3 s, gigi 1, gas 0 → mesin mati dalam 2 s.
   - Tujuan 2: pedal dari 1 ke 0.3 (lewat titik gigit) dalam ≥ 2 s, gigi 1, gas 0 → mesin hidup, mobil maju > 0.5 m/s dalam 5 s.
   - Tujuan 3: gigi 3 di 10 km/j, pedal dari 1 ke 0 dalam 0.5 s, gas 0 → mesin mati, **atau** rpm < 700 dan kecepatan turun selama 3 s. Diuji di 9, 10, dan 11 km/j; kriteria ngempos: rpm < 700 dan kecepatan tidak naik lebih dari 0.3 m/s selama 3 s (lihat §10).
2. **Verifikasi browser di Mac tanpa G29.** Boleh ada sambungan test: `window.__sim.input.override = { throttle, brake, clutch }` menimpa nilai input selama terisi. Smoke test integrasi memakai ini untuk tujuan 2 dan 5. Keyboard tetap diuji untuk tombol 1–5, N, R, I, dan Shift.
3. **Skenario lama tetap bisa diselesaikan.** Sesuai kartu maksud no. 6 (disesuaikan minimal). Skenario mulai dengan mesin hidup di N. Kalau batas waktu 240 s jadi terlalu ketat karena mesin mati, naikkan batasnya. Isi penilaian UK tidak diubah.
4. **Mapping lama tetap jalan tanpa kalibrasi ulang.** Kalau pedal kopling terkalibrasi, pedal itu yang dipakai. Kalau dilewati, kopling otomatis. Keyboard 1–5/N/R/I selalu jalan. Kalau mapping tersimpan belum punya `gearUp`/`gearDown`/`start`, sekali muncul toast "Kalibrasi ulang untuk memakai tombol G29 sebagai gigi dan start mesin".

## 10. Perubahan sesudah implementasi Task 2 (keputusan controller, 2026-12-01)

- **Pengatur idle = aktuator gas:** gas efektif = max(gas pedal, gas pengatur), jadi pengatur idle tidak pernah memberi torsi di atas kurva gas penuh. Versi awal butuh 160 Nm (> puncak mesin) dan membuat gas tidak berpengaruh saat start.
- **Kurva rendah realistis:** 96 Nm @ 800, 100 @ 1000, dataran 16–20 Nm di 450–560 rpm supaya gigi 3 di 9–11 km/j ngempos/mati. Di ≥ ~11.5 km/j gigi 3 boleh melaju pelan di idle.
- **Inersia mesin + roda gila 0.27 kg·m²** (dari 0.15). Kapasitas kopling tetap linear terhadap engage (`clutchCapExp = 1`; progresif terbukti memperburuk merayap).
- **Test tambahan:** start normal dengan gas (gas 0.3, kopling 1→0 dalam 1.5 s → jalan), gas menambah kecepatan, kapasitas kopling membatasi torsi (pedal 0.64).
- **Rasa yang perlu dinilai pemilik di G29:** tanpa gas, kopling dilepas penuh dalam ≤ 2 s → mati; gas 0.3 + lepas 2 s → jalan; gas 0.5 + lepas 1 s → jalan. Margin merayap tipis (rpm minimum 474, mati di 450).
- **Kopling otomatis (Task 3):** pengatur bekerja di sekitar ~1100 rpm; lantai yang diuji: rpm minimum ≥ 900 sesudah kopling mulai menyambung (gas 0.3–0.6, gigi 1), dan tidak mati saat rem penuh + rem tangan (rpm ≥ 600).
