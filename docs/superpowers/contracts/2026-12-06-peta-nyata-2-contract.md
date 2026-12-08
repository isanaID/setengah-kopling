# Peta Nyata sprint 2 (simpang rapi, roll, rem tangan) Sprint Contract

**Plan:** `docs/superpowers/plans/2026-12-06-peta-nyata-2.md`
**Spec:** `docs/superpowers/specs/2026-12-06-peta-nyata-2-design.md`
**Date:** 2026-12-06

Titik kamera ("titik Task 0") = daftar di `docs/superpowers/evaluations/2026-12-06-peta-nyata-2-task0.md`.
Semua cek browser: server statis, cache HTTP dimatikan lewat CDP, menu → "Mulai Dago", teleport lewat
`window.__sim`, kamera atas lewat `__sim.topView(x, z, m)`.

---

### Bagian A: Graf simpang dan bentuknya (inti bersama)

**Tasks covered:** Task 1, 2

- [ ] `MUST` **Graf terbaca**: simpang Dago dikenali dengan lengan yang benar
  - **Verify:** `node scripts/measure-junctions.mjs` sesudah Task 2; test `junctions.test.js` dan `junction-shape.test.js`
  - **Expected:** jumlah simpul per jumlah lengan cocok dengan ukuran Task 0; simpul berdekatan tergabung jadi klaster ≤ 10 m; tidak ada simpang palsu dari way buntu atau jalan melingkar
  - **Playwright:** no
- [ ] `MUST` **Tag jembatan tersimpan**: jalan ber-`bridge=yes`/`layer` membawa `bridge`/`layer`; paket lama tetap terbaca
  - **Verify:** test `roads.test.js`; buka Dago (paket lama) di browser
  - **Expected:** nilai bawaan `false`/`0`, Dago tetap bisa dimulai
  - **Playwright:** yes (Dago dimulai)
- [ ] `MUST` **Jembatan bukan simpang**: jalan yang hanya dilintasi (tanpa node bersama) tidak masuk graf
  - **Verify:** test graf dengan dua jalan bersilang tanpa titik bersama
  - **Expected:** nol simpul
  - **Playwright:** no
- [ ] `MUST` **Kemudipeta utuh**: zip Assetto Corsa tetap dibangun dari paket
  - **Verify:** suite kemudipeta (`ac-from-pack`, `ac-regression`)
  - **Expected:** semua PASS
  - **Playwright:** no

### Bagian B: Simpang rapi di layar

**Tasks covered:** Task 3, 4

- [ ] `MUST` **Aspal simpang utuh**: di setiap simpang titik Task 0, aspal menutup seluruh simpang tanpa celah rumput atau baji
  - **Verify:** teleport ke tiap titik; tangkapan layar dari kursi pengemudi dan `topView` 60 m serta 25 m
  - **Expected:** satu permukaan aspal rapi; sudut kerb melengkung; tidak ada jalan lebar yang menimpa jalan sempit dengan ujung tumpul
  - **Playwright:** yes
- [ ] `MUST` **Marka berhenti di mulut**: garis tengah putus-putus dan garis tepi tidak masuk ke dalam simpang
  - **Verify:** `topView` 25 m di simpang 4-lengan dan simpang T
  - **Expected:** tidak ada garis yang menyilang di tengah simpang
  - **Playwright:** yes
- [ ] `SHOULD` **Garis tepi mengikuti kerb**: garis tepi menyambung melengkung di sudut simpang
  - **Verify:** `topView` 25 m di simpang 4-lengan
  - **Expected:** garis putih tepi tampak menyambung di tiap sudut
  - **Playwright:** yes
- [ ] `MUST` **Sambungan way mulus**: di titik sambungan way tidak ada baji atau celah
  - **Verify:** `topView` 25 m di titik sambungan way Task 0
  - **Expected:** pita jalan menyambung tanpa takik
  - **Playwright:** yes
- [ ] `MUST` **Tikungan tajam tanpa lipatan**: tikungan tajam titik 9 dan 10 (bukan simpang) tampil rapi
  - **Verify:** `topView` 25 m di titik 9 dan 10; angka per tikungan (jendela ±10 m) dari `measure-junctions.mjs`
  - **Expected:** tidak ada sisi dalam yang berbalik atau berkedip; segitiga berbalik turun dari 25 (titik 9) dan 5 (titik 10) ke 0, jumlah segitiga jendela tidak naik dari 118 dan 82
  - **Playwright:** yes
- [ ] `MUST` **Garis rute utuh di simpang**: garis rute kuning terlihat menembus dan berbelok di setiap simpang rute Dago, dengan lebar tetap
  - **Verify:** setir/teleport sepanjang rute; tangkapan layar kursi dan `topView` di simpang rute
  - **Expected:** garis rute tidak terputus, tidak setengah tertutup, tanpa garis putus-putus putih di atasnya di dalam simpang
  - **Playwright:** yes
- [ ] `MUST` **Tepi petak**: simpang yang terbelah tepi petak tampil utuh
  - **Verify:** `topView` 25 m di titik simpang tepi petak Task 0
  - **Expected:** tidak ada garis celah atau kedip di tepi petak
  - **Playwright:** yes
- [ ] `MUST` **Tidak tersendat**: memuat petak tetap ringan
  - **Verify:** `measure-junctions.mjs`; langkah generator terpanjang dan waktu bangun petak terberat sebelum/sesudah
  - **Expected:** langkah terpanjang ≤ ~1 ms di Mac; gerbang FPS Windows (pemilik) tetap lulus
  - **Playwright:** no

### Bagian C: Fisika di simpang dan graf untuk AI

**Tasks covered:** Task 5

- [ ] `MUST` **Aspal simpang = jalan**: mobil di sudut kerb simpang tidak mendapat hambatan bahu
  - **Verify:** teleport ke sudut kerb simpang; `__sim.world.roadQuery(x, z)`
  - **Expected:** `zone: 'road'` dengan `junction` terisi
  - **Playwright:** yes
- [ ] `MUST` **Graf terbaca dari dunia**: `__sim.world.junctions()` dan `junctionAt()`
  - **Verify:** setelah petak sekitar simpang dimuat, panggil keduanya
  - **Expected:** tiap simpang tercatat sekali (tidak ada dua entri berjarak ≤ 0,3 m), `junctionAt` di tengah simpang memberi id-nya, di luar `null`
  - **Playwright:** yes

### Bagian D: Roll dan rem tangan

**Tasks covered:** Task 6, 7

- [ ] `MUST` **Mobil miring di crossfall**: di jalan Dago yang melandai ke samping, badan mobil dan pandangan kokpit miring, roda tidak tenggelam
  - **Verify:** teleport ke titik crossfall > 3%; baca `__sim.car.roll`; tangkapan layar kokpit
  - **Expected:** `roll` ≠ 0 dengan tanda yang benar (sisi tinggi di atas); cakrawala kokpit miring sesuai
  - **Playwright:** yes
- [ ] `MUST` **Bundaran tidak berubah**: roll 0 dan tinggi mobil sama persis di bundaran/tanjakan
  - **Verify:** suite lama hijau tanpa disunting; menu → skenario bundaran, `__sim.car.roll`
  - **Expected:** `roll === 0`
  - **Playwright:** yes
- [ ] `MUST` **Rem tangan terkunci di A**: saat Dago dimulai (dan saat reset ke A) mobil tertahan di tanjakan dan HUD menampilkan "Rem tangan terkunci · tekan rem tangan untuk melepas"
  - **Verify:** mulai Dago, gigi N, tunggu 3 s; baca posisi mobil
  - **Expected:** mobil diam (< 1 cm), penanda tampil
  - **Playwright:** yes
- [ ] `MUST` **Melepas rem tangan**: sekali tekan Space atau tombol rem tangan shifter melepas kunci
  - **Verify:** tekan Space sekali
  - **Expected:** penanda hilang; sesudahnya Space kembali aktif hanya selama ditahan
  - **Playwright:** yes
- [ ] `MUST` **Tombol ditahan saat reset**: reset ke A sambil menahan tombol → tetap terkunci sampai tekan berikutnya
  - **Verify:** test `handbrake-latch.test.js`
  - **Expected:** sesuai
  - **Playwright:** no
- [ ] `SHOULD` **Seperti mobil asli**: masuk gigi 1 dan lepas kopling tanpa gas saat rem tangan terkunci → mobil tertahan, mesin bisa mati
  - **Verify:** test drivetrain; di browser lepas kopling di gigi 1
  - **Expected:** perpindahan < 0,3 m dalam 5 s
  - **Playwright:** yes
- [ ] `MUST` **Bundaran tanpa kunci**: skenario bundaran tidak memasang rem tangan terkunci
  - **Verify:** menu → skenario bundaran
  - **Expected:** tidak ada penanda, mobil bisa langsung jalan
  - **Playwright:** yes

### Bagian E: Integrasi

**Tasks covered:** Task 8

- [ ] `MUST` **Putaran Dago penuh**: rute A → B tetap selesai dengan "Sampai di B", smoke sprint 1 10/10
  - **Verify:** `tests/smoke-peta-nyata.mjs` dan `tests/smoke-peta-nyata-2.mjs`
  - **Expected:** semua PASS
  - **Playwright:** yes
- [ ] `MUST` **Suite kedua repo hijau**
  - **Verify:** `npm test` di sini, `npm test` di `kemudipeta/app`
  - **Expected:** 0 gagal
  - **Playwright:** no
- [ ] `MUST` **Gerbang FPS Windows** (pemilik): langkah `tests/smoke-peta-nyata.md`
  - **Expected:** rata-rata ≥ 90% baseline, jumlah frame > 33 ms tidak bertambah; tanpa ini status `peta-nyata-2-code-complete`
  - **Playwright:** no

## Cakupan spec

| Spec | Perilaku |
|---|---|
| §2 tujuan 1, §5.1, §5.7 | A Graf terbaca, C Graf terbaca dari dunia |
| §2 tujuan 2, §5.2 | B Aspal simpang utuh, B Tepi petak |
| §2 tujuan 3, §5.3 | B Sambungan way, B Tikungan tajam |
| §2 tujuan 4 | B Marka berhenti, B Garis tepi kerb (SHOULD) |
| §2 tujuan 5, §5.5 | B Garis rute utuh |
| §2 tujuan 6 | semua cek B dari kursi + `topView` |
| §2 tujuan 7, §5.6 | C Aspal simpang = jalan |
| §2 tujuan 8, §5.9 | D Mobil miring, D Bundaran tidak berubah |
| §2 tujuan 9, §5.10 | D Rem tangan terkunci, Melepas, Tombol ditahan, Bundaran tanpa kunci |
| §2 tujuan 10, §5.8 | A Tag jembatan, A Jembatan bukan simpang |
| Anti-tujuan tersendat / FPS | B Tidak tersendat, E Gerbang FPS |
| Anti-tujuan tepi petak | B Tepi petak, C Graf terbaca (dedupe) |
| §3 kemudipeta/AC | A Kemudipeta utuh |
