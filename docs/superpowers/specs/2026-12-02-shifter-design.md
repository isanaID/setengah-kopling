# Desain: input multi-perangkat dan shifter (Langkah 1)

Kartu maksud: `docs/superpowers/intents/2026-12-02-shifter-intent.md` (disetujui 2026-12-02).
Sumber data hardware: `HANDOFF.md` §4 (diukur pemilik 2026-12-02 di PC Windows, Chrome).

## 1. Maksud dan alasannya

Pelajar nyetir manual perlu berlatih **memindah tuas** dengan kopling, bukan menekan tombol.
Pemilik punya G29 (setir dan tiga pedal) ditambah shifter H-pattern pihak ketiga yang
terbaca sebagai gamepad kedua. Sekarang game hanya membaca satu gamepad, jadi shifter itu
tidak terpakai. Kode dikerjakan di Mac dengan gamepad tiruan, lalu dicoba di Windows tempat
hardware terpasang.

Pemilik mengincar rasa yang mendekati mobil sungguhan: tuas yang masuk tanpa kopling tidak
boleh "nyangkut" lalu masuk sendiri begitu kopling diinjak.

## 2. Tujuan

1. Semua gamepad yang terhubung terbaca bersamaan. Tiap peran (setir, gas, rem, kopling,
   tombol, gigi, rem tangan) menyimpan perangkatnya sendiri, dicocokkan lewat `gamepad.id`.
2. Peran gigi punya tiga mode: tombol gamepad, tombol keyboard (`KeyboardEvent.code`), dan
   grid analog X/Y. Netral = tidak ada gigi aktif.
3. Aturan tuas: masuk gigi tanpa kopling → grind sekali, gigi jadi N, dan gigi itu baru bisa
   dicoba lagi sesudah tuas bergerak (lewat netral).
4. Posisi P shifter (atau tombol/tuas lain pilihan pemain) jadi rem tangan selama aktif.
   Spasi tetap jalan.
5. Wizard "Kalibrasi shifter" terpisah dari "Kalibrasi setir".
6. Panel menu menampilkan semua perangkat sekaligus: setir dan pedal G29, plus posisi tuas.
7. Mapping lama (`.v1`) dipindah ke `.v2` tanpa kalibrasi ulang setir.

## 3. Bukan tujuan

- Langkah 4 (skenario dan penilaian), Langkah 5 (haptics), perubahan FFB.
- Tombol 9 shifter A7 (Low/Hi) tidak dipakai.
- Preset A7 yang di-hard-code. Mapping tetap lewat wizard (keputusan proyek, `HANDOFF.md` §7).
- Merapikan logika `lastSource` (masalah §5 no. 5 di `HANDOFF.md`).
- Dua perangkat dengan `gamepad.id` yang persis sama (lihat §9).

## 4. Anti-tujuan (gagal walau "jalan")

- Pemain G29 tanpa shifter, atau pemain keyboard saja, merasakan perubahan apa pun: harus
  kalibrasi ulang, paddle gigi naik/turun berhenti jalan, atau tombol 1–6/N/R berubah arti.
- Sesudah tuas bergerak, gigi di game berbeda dari posisi tuas tanpa peringatan ("gigi hantu").
  Satu-satunya keadaan yang boleh berbeda: tuas di gigi yang ditolak, game di N, dan HUD
  menyuruh tuas ke netral.
- Gigi masuk sendiri karena kopling diinjak belakangan, padahal tuas tidak bergerak.
- Data tombol A7 ditanam di kode.

## 5. Batasan

- Tanpa build step, three.js di `vendor/`, Chrome/Edge desktop (Gamepad API, WebHID untuk FFB).
- Test Node 22 (`npm test`), modul baru tanpa DOM supaya bisa diuji di Node.
- Berkas maksimal 800 baris. `src/input.js` sekarang 344 baris.
- Pedal G29 bisa terbaca `0` sampai diinjak pertama kali; penanganan di `Input.pedal()` tetap.
- Hardware hanya ada di Windows. Di Mac, verifikasi memakai gamepad tiruan (Node dan Playwright).

### Data terukur shifter pemilik (acuan gamepad tiruan, bukan kode)

| Hal | Nilai |
|---|---|
| `gamepad.id` | `A7 Gear Shift (Vendor: 11ff Product: b772)` |
| axes / tombol | 2 axis (selalu `0.00`), 10 tombol |
| gigi 1–6 | tombol 0–5 |
| R | tombol 7 (tuas ditekan, lalu ke posisi 6) |
| P (rem tangan) | tombol 8; asumsi sadar: saklar yang tetap di tempat |
| Low/Hi | tombol 9 (bisa saja terkunci aktif) |
| netral | tidak ada tombol aktif |
| G29 | `G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)`, 10 axis, 25 tombol |

## 6. Pendekatan

**Susunan kode** (pemilik memilih B):
- A) Semua di `src/input.js`. Berkas paling sedikit, tapi mendekati plafon 800 baris dan logika
  tuas susah diuji sendiri.
- **B) Modul terpisah tanpa DOM: daftar perangkat, logika shifter, wizard shifter.** `input.js`
  tetap jadi penghubung. Pola yang sama dengan `drivetrain.js` dan `hills.js`. **Dipilih.**
- C) Aturan netral di drivetrain. Dibuang: tombol keyboard 1–6 tidak punya tuas, dan modul
  fisika jadi tahu soal perangkat.

**Wizard** (pemilik memilih A):
- **A) Wizard shifter terpisah, tombol "Kalibrasi shifter".** Shifter bisa dikalibrasi ulang
  tanpa mengulang setir. **Dipilih.**
- B) Satu wizard 18 langkah. Dibuang: panjang, dan ganti shifter berarti mengulang semuanya.

## 7. Desain

### 7.1 Daftar perangkat (`src/devices.js`)

- `listPads()`: semua gamepad non-null dari `navigator.getGamepads()`.
- `padById(id)`: gamepad pertama dengan `id` persis sama, atau `null`.
- `findWheel()`: heuristik `findPad()` yang sekarang (nama G29/G920/G923/logitech/046d, lalu
  gamepad pertama). Dipakai untuk peran yang perangkatnya `null` (mapping hasil migrasi).
- Perangkat dicocokkan lewat `id`, tidak lewat `index`, karena `index` bisa berubah antar sesi.

### 7.2 Mapping `.v2` (`src/mapping.js`)

Kunci `setengah-kopling.mapping.v2`. Bentuknya:

```js
{
  v: 2,
  steer:    { device, axis, invert, deadzone },
  throttle: { device, axis, released, pressed },
  brake:    { device, axis, released, pressed },
  clutch:   { device, axis /* null = kopling otomatis */, released, pressed },
  buttons:  { indLeft, indRight, reset, gearUp, gearDown, start },  // tiap isi: { device, index } | null
  shifter:  null | {
    mode: 'buttons' | 'keys' | 'axes',
    device,                     // gamepad.id; null untuk mode keys
    gears: { 1, 2, 3, 4, 5, 6, R },   // gigi yang dilewati tidak ada kuncinya
    momentary,                  // hanya mode keys, lihat §7.3
    axes,                       // hanya mode axes: { x, y, neutral: [x, y], radius }
    handbrake,                  // null | { kind: 'button', device, index } | { kind: 'key', code } | { kind: 'axis', device, axis, released, pressed }
  },
}
```

- Isi `gears` per mode: `buttons` = indeks tombol, `keys` = `KeyboardEvent.code`,
  `axes` = titik `[x, y]`.
- `device: null` pada peran setir/pedal/tombol berarti "perangkat dari `findWheel()`".
- **Migrasi `.v1` → `.v2`** saat modul dimuat, sekali: tiap peran setir/pedal dapat
  `device: null`, tiap tombol angka jadi `{ device: null, index }`, tombol `null` tetap `null`,
  tombol yang tidak ada kuncinya tetap tidak ada (supaya `needsGearButtonsHint()` tetap benar),
  `shifter: null`. Kunci `.v1` dibiarkan, tidak dihapus (keputusan saya: aman kalau pemilik
  kembali ke branch lama; `.v1` tidak dibaca lagi begitu `.v2` ada).
- Kunci lama `leftlane-g29.mapping.v1` tetap dipindah ke `.v1` dulu oleh `migrateKey()`.
- `loadMapping()`, `saveMapping()`, `resetMapping()` pindah ke modul ini; `input.js`
  mengekspor ulang supaya `main.js` tidak banyak berubah. "Reset mapping" mengosongkan
  shifter juga.

### 7.3 Posisi tuas (`src/shifter.js`, tanpa DOM)

Fungsi murni yang mengubah keadaan mentah jadi posisi tuas `1..6 | 'R' | null` (null = netral):

- **tombol:** gigi yang tombolnya aktif. Tombol di luar `gears` (misalnya Low/Hi) diabaikan.
- **keyboard, tombol ditahan:** gigi yang tombolnya sedang ditahan.
- **keyboard, momentary:** sebagian shifter mode keyboard hanya mengirim satu ketukan saat masuk
  gigi. Kalau wizard melihat tombol dilepas sebelum langkahnya selesai, mapping ditandai
  `momentary: true`. Di mode ini posisi tuas = gigi terakhir yang diketuk, netral tidak terbaca,
  dan tiap ketukan dianggap gerakan tuas baru. (Keputusan saya, karena tidak ada hardware untuk
  memastikannya.)
- **grid analog:** gigi dengan titik terdekat ke `[x, y]`, asal jaraknya di bawah `radius`.
  Selain itu netral. `radius` = 40% dari jarak terdekat antara dua titik gigi (keputusan saya,
  pembuat boleh menyetel sesudah uji simulasi).
- Lebih dari satu gigi aktif bersamaan: gigi yang paling akhir menjadi aktif yang dipakai.
  Kalau tidak ada yang baru, pakai posisi sebelumnya (lihat §10 no. 3).

### 7.4 Aturan tuas (`LeverGate` di `src/shifter.js`)

Menerima posisi tuas tiap frame dan fungsi `request(g)` yang memanggil
`drivetrain.requestGear(g, clutch)` dan mengembalikan `true/false`.

| Kejadian | Tindakan |
|---|---|
| Posisi tuas tidak berubah | tidak ada; gigi dari keyboard boleh mengganti gigi di sini |
| Tuas ke netral | `request('N')` (selalu diterima), lepas blokir |
| Tuas ke gigi g (dari netral **atau langsung dari gigi lain**) | lepas blokir lama, `request(g)` |
| `request(g)` ditolak | `request('N')`, blokir di posisi g |
| Tuas diam di posisi yang diblokir, kopling lalu diinjak | tetap N, tidak ada request ulang |
| Shifter tercabut (perangkatnya hilang) | perlakukan sebagai tuas ke netral |

- Perpindahan gigi ke gigi tanpa netral di antaranya dihitung sebagai gerakan tuas, karena
  polling 60 Hz bisa melewatkan celah netral yang sesaat. Kalau ditolak, `request('N')`
  memastikan mobil tidak tertinggal di gigi lama.
- Grind hanya terjadi sekali per percobaan, karena tidak ada request ulang selama terblokir.
  Event `grind` tetap dari drivetrain; kopling otomatis (pedal `null`) tidak pernah menolak.
- Penolakan R karena mobil masih bergerak (`reverseMaxSpeed`) diperlakukan sama.
- **Awal skenario dan reset:** drivetrain kembali ke N. Gate disinkronkan ulang: kalau tuas
  sedang di gigi, posisi itu langsung diblokir, jadi pemain harus ke netral dulu.
- `LeverGate.blocked` dibaca HUD (§7.7).

### 7.5 Input (`src/input.js`)

- Setir, pedal, dan tombol dibaca dari `padById(peran.device)`, atau dari `findWheel()` kalau
  `device` bernilai `null` (§10 no. 2). Tepi tombol (`prevButtons`) disimpan per perangkat.
- Kalau `shifter` terpetakan: `state.lever` = posisi tuas (§7.3). Kalau tidak: `state.lever`
  = `undefined`, dan tidak ada yang berubah untuk pemain tanpa shifter.
- `state.handbrake` = Spasi **atau** rem tangan shifter aktif. Untuk `kind: 'axis'`,
  aktif di atas 50% langkah.
- Tombol keyboard yang dipakai shifter (gigi dan rem tangan mode keyboard) tidak lagi
  menjalankan fungsi lamanya (misalnya Q tidak lagi menyalakan sein kalau Q jadi gigi).
- Gigi keyboard 1–6/N/R dan paddle `gearUp`/`gearDown` tetap jalan seperti sekarang.

### 7.6 Wizard

**Kalibrasi setir** (kelas `Calibrator` yang ada) jadi multi-perangkat: memantau semua gamepad,
axis atau tombol yang berubah dicatat bersama `id` perangkatnya. Langkah dan teksnya tetap.
Axis shifter A7 yang diam tidak pernah terpilih.

**Kalibrasi shifter** (`src/shifter-calib.js`, kelas baru, memakai overlay `#calib` yang sama):

1. "Biarkan tuas di NETRAL, lalu klik Lanjut." Merekam keadaan dasar semua gamepad, axis, dan
   tombol keyboard yang ditahan. Tombol yang sudah aktif di netral (misalnya Low/Hi yang
   terkunci) tidak dianggap gigi.
2. "Masukkan tuas ke GIGI 1." sampai GIGI 6, lalu R. Langkah pertama yang mendeteksi
   perubahan menentukan mode untuk semua langkah berikutnya:
   - tombol gamepad baru aktif → mode tombol, perangkat = gamepad itu, langkah lanjut sendiri
     sesudah 350 ms (seperti langkah tombol sekarang);
   - tombol keyboard ditekan → mode keyboard; momentary kalau dilepas sebelum lanjut;
   - axis bergerak > 0,5 dari dasar → mode grid; pemain mengklik Lanjut saat tuas di gigi.
   Gigi 1 wajib; gigi 2–6 dan R boleh dilewati (shifter 5 percepatan). Tombol, kode keyboard,
   atau titik yang sudah dipakai gigi lain diabaikan, dan langkah tetap menunggu dengan pesan
   "Tombol #n sudah dipakai gigi m, menunggu yang lain" (lihat §10 no. 3).
3. "Opsional: pasang REM TANGAN (posisi P di shifter), atau klik Lewati." Tombol, kode
   keyboard, atau axis dari perangkat mana pun.
4. Selesai: simpan, tutup overlay, toast "Kalibrasi shifter tersimpan". Batal tidak mengubah
   mapping lama.

Mode grid: sesudah semua titik terekam, dua axis dengan sebaran terbesar di antara titik gigi
dipakai sebagai X dan Y.

### 7.7 Tampilan

Gaya tetap mengikuti `src/style.css` (`.status`, `.row`, `button.ghost`, grid `#axes`),
tanpa warna, font, atau animasi baru.

Panel menu, bagian "Setir & pedal":

```
SETIR & PEDAL
┌ Terdeteksi: G29 Driving Force Racing Wheel (…046d…c24f) ┐   ← .status.ok
│ setir, gas, rem, kopling, tombol                         │
└──────────────────────────────────────────────────────────┘
  a0 setir ▓▓░░ 0.02   a1 kopling ░░ 1.00   …                    ← grid axes yang ada
  tombol aktif: -
┌ Terdeteksi: A7 Gear Shift (…11ff…b772) ┐
│ shifter · tuas: 3 · rem tangan: lepas  │
└────────────────────────────────────────┘
  tombol aktif: 2
[Kalibrasi setir] [Kalibrasi shifter] [Reset mapping]
```

- Tiap gamepad satu blok: nama, peran yang dipetakan ke perangkat itu, grid axes, tombol aktif.
- Shifter belum dikalibrasi: baris "Shifter belum dikalibrasi. Hubungkan shifter lalu klik
  Kalibrasi shifter." Shifter mode keyboard: blok "Shifter (keyboard) · tuas: 3".
- Shifter terpetakan tapi perangkatnya tidak terhubung: blok berstatus biasa (bukan `.ok`)
  "Shifter A7 Gear Shift tidak terhubung".
- Wizard shifter memakai `#calib` dengan judul "Kalibrasi shifter n/total". `#calibMsg` diberi
  `aria-live="polite"` supaya pesan langkah terbaca pembaca layar.

HUD:
- `#gear` tetap menampilkan gigi drivetrain (N saat terblokir).
- Selama `LeverGate.blocked`, `#warn` menampilkan "Tuas ke netral, injak kopling, masukkan lagi"
  (diperbarui tiap frame lewat mekanisme `warn()` yang ada). Teks ini menggantikan teks grind
  karena sudah memuat cara memperbaikinya. Pembuat boleh memendekkan kalimatnya kalau tidak muat
  di 44 px, asal tetap menyebut netral dan kopling.

### 7.8 Penghubung (`src/main.js`)

- Satu `LeverGate`. `applyDriverActions` menjalankan gigi dari keyboard/paddle dulu, lalu
  `gate.update(inp.lever, g => d.requestGear(g, clutch))`, jadi tuas menang di frame yang sama.
- `startScenario()` dan reset dalam skenario memanggil sinkronisasi ulang gate (§7.4).
- `renderAxesMonitor()` diganti `renderDevicesMonitor()` sesuai §7.7.
- Tombol `#btnCalibShifter` membuka wizard shifter; pesan "shifter tidak terdeteksi" memakai
  pola `#padStatus.alert` yang ada.

### 7.9 Test

Node (`tests/`):
- `shifter.test.js`: posisi tuas per mode (tombol, keyboard ditahan, momentary, grid), semua
  baris tabel §7.4, termasuk gigi ke gigi tanpa netral, R ditolak saat bergerak, sinkron ulang.
- `mapping.test.js`: migrasi `.v1` → `.v2` (setir/pedal/tombol utuh, kunci tombol yang hilang
  tetap hilang, `.v1` tidak dihapus), reset mengosongkan shifter.
- `devices.test.js`: `padById`, `findWheel`, perangkat tercabut.
- `input.test.js` diperluas: G29 tiruan + A7 tiruan (tata letak §5): tuas, rem tangan tombol 8,
  tombol 9 diabaikan, kode keyboard shifter tidak menyalakan fungsi lama, pemain tanpa shifter
  tidak berubah.
- `shifter-calib.test.js`: wizard ketiga mode, gigi dilewati, duplikat ditolak, Batal tidak
  mengubah mapping.

Playwright (gamepad tiruan lewat `addInitScript` yang mengganti `navigator.getGamepads`):
wizard shifter dari klik menu sungguhan, panel menampilkan dua perangkat, tuas mengganti gigi
di HUD, grind + peringatan netral, mapping bertahan sesudah reload.

## 8. Diserahkan ke pembuat

- Nama fungsi dan pembagian berkas di dalam pola §6 B, asal tiap berkas ≤ 800 baris.
- Ambang deteksi momentary, `radius` grid, dan ambang 50% rem tangan axis (angka di atas
  adalah titik awal).
- Kalimat persis pesan wizard dan HUD dalam batas §7.6–§7.7.
- CSS kecil untuk blok perangkat, memakai kelas dan warna yang ada.

## 9. Risiko dan yang menunggu hardware

- **Uji di shifter asli belum mungkin di Mac.** Sesudah merge, dicoba di Windows: wizard
  merekam A7, tuas mengganti gigi, aturan netral terasa wajar, celah netral tertangkap polling.
- Posisi P diasumsikan saklar tetap. Kalau ternyata kembali sendiri, rem tangan jadi
  "aktif selama ditahan", dan perlu pilihan "tekan sekali = ganti status" di langkah berikutnya.
- Mode keyboard dan grid hanya teruji dengan simulasi.
- Dua perangkat ber-`id` sama (misalnya dua pedal identik): yang pertama dipakai. Dicatat
  sebagai batasan, bukan dikerjakan.
- `HANDOFF.md` diperbarui di akhir sprint: §3 peta kode, §4 hasil, §5 no. 1 selesai, §6 Langkah 1.

## 10. Keputusan sesudah pemeriksaan pembaca (2026-12-02)

Pembaca terpisah mengajukan tujuh pertanyaan. Satu sudah dijawab pemilik; sisanya keputusan saya,
bisa dikoreksi pemilik.

1. **Gigi keyboard dan paddle saat shifter terpetakan** (jawaban pemilik 2026-12-02: "masih
   boleh, shifter menang"). Selama tuas diam, tombol 1–6/N/R dan paddle `gearUp`/`gearDown`
   boleh mengganti gigi, tanpa peringatan, karena itu pilihan sadar pemain (misalnya pengujian
   di Mac tanpa shifter). Begitu tuas bergerak, aturan §7.4 berlaku. Anti-tujuan §4 hanya
   tentang keadaan sesudah tuas bergerak.
2. **Perangkat tersimpan yang tidak terhubung.** Peran dengan `device` berisi `id` yang tidak
   ada di daftar gamepad tidak membaca apa-apa (setir/pedal: keyboard yang dipakai; tombol: mati).
   Hanya `device: null` (hasil migrasi) yang memakai `findWheel()`, dan `findWheel()` melewati
   perangkat yang dipetakan sebagai shifter. Jadi A7 tidak pernah dianggap setir.
   Diubah 2026-12-03 (review Task 5): `findWheel()` hanya melewati perangkat shifter yang
   namanya tidak terlihat seperti setir. Shifter yang tampil sebagai tombol di gamepad setir
   (misalnya shifter Logitech yang dicolok ke basis G29) tidak membuat setir dan pedal hilang.
   **Menunggu persetujuan pemilik.** Perubahan ini dibuat controller sprint, bukan pemilik.
   Untuk membaliknya, `shifterIds()` di `src/input.js` kembali mengecualikan `id` shifter apa pun
   (`new Set(id ? [id] : [])`, bentuk sebelum `e5a185b`), test `a button shifter on the G29 itself
   keeps the G29 as the wheel for device null roles` di `tests/input.test.js` dihapus atau dibalik,
   lalu komentar di atas `shifterIds()`, impor `isWheelId` yang tidak terpakai lagi, dan
   `HANDOFF.md` §5 no. 1 disesuaikan.
3. **R dan gigi 6 di A7.** Data terukur mencatat R = tombol 7 saja, tapi tombol 5 yang menyala
   sesaat saat tuas melewati posisi 6 belum bisa disingkirkan. Karena itu wizard mengabaikan
   tombol yang sudah dipakai gigi lain dan terus menunggu (§7.6), dan saat bermain gigi yang
   paling akhir aktif yang menang (§7.3). Dicek ulang di Windows.
4. **Sinkronisasi gate.** Gate hanya berjalan selama skenario berjalan (`simulate()`). Ia
   disinkronkan ulang (tuas di gigi → langsung diblokir, tanpa request dan tanpa grind) di:
   `startScenario()`, reset dalam skenario, dan saat perangkat shifter terhubung kembali di
   tengah skenario. Pemanggilan `car.reset()` untuk pemandangan menu sebelum skenario pertama
   (`main.js` baris 361) tidak perlu, karena gate belum berjalan.
5. **Dua wizard.** Wizard setir mempertahankan `shifter` yang ada. Tombol dan kode keyboard yang
   sudah dipakai shifter diabaikan oleh wizard setir. Tombol `gearUp`/`gearDown`/`start` boleh
   datang dari perangkat mana pun. Wizard shifter mempertahankan semua peran setir. "Reset
   mapping" mengosongkan semuanya, termasuk shifter.
6. **Rem tangan P** aktif selama tombolnya aktif (jawaban pemilik 2026-12-02). Mode
   "tekan sekali = ganti status" tidak dibuat di sprint ini (§9).
7. **Semua jalur reset** dalam skenario lewat satu fungsi yang juga menyinkronkan gate (no. 4).
