# Latihan Tanjakan Sprint Contract

**Plan:** `docs/superpowers/plans/2026-12-02-tanjakan.md`
**Spec:** `docs/superpowers/specs/2026-12-02-tanjakan-design.md`
**Date:** 2026-12-02

Cara verifikasi di browser: server `http://localhost:8765` (sudah berjalan), Playwright Chrome headless dengan `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`. Pedal disimulasikan lewat `window.__sim.input.override`. Posisi mobil disetel lewat `window.__sim.car` (`x`, `z`, `h`, `v`, lalu `sync()`).

---

### Sprint 1: Fisika dan model ketinggian (Node)

**Tasks covered:** Task 1, 2

- [ ] `MUST` **Ketinggian jalan**: tanjakan 8/12/18% punya kemiringan tepat dan permukaan kontinu
  - **Verify:** `node --test tests/hills.test.js`
  - **Expected:** semua test lulus: kemiringan tengah = grade, tanpa lompatan memanjang/lateral, `heightAt` = 0 di bundaran dan apron
  - **Playwright:** no
- [ ] `MUST` **Mundur tanpa rem**: di tanjakan, gigi N, rem dan rem tangan dilepas → mobil mundur
  - **Verify:** `node --test tests/drivetrain-slope.test.js`
  - **Expected:** `v < 0` sesudah 1 detik di ketiga tingkat
  - **Playwright:** no
- [ ] `MUST` **Rem tangan menahan**: rem tangan ditarik → `v === 0` selama 5 detik di ketiga tingkat
  - **Verify:** test yang sama
  - **Expected:** lulus
  - **Playwright:** no
- [ ] `MUST` **Setengah kopling + gas menahan**: gigi 1, gas 0,3 → ada ≥ 4 nilai pedal berurutan (lebar ≥ 0,03, spec §10.7) yang menahan mobil (`min v ≥ -0,05`) tanpa mesin mati, di ketiga tingkat
  - **Verify:** test yang sama
  - **Expected:** lulus; jendela tiap tingkat tercatat
  - **Playwright:** no
- [ ] `MUST` **Tidak ada regresi**: 100 test lama tetap lulus
  - **Verify:** `node --test 'tests/*.test.js'`
  - **Expected:** semua lulus
  - **Playwright:** no
- [ ] `SHOULD` **Mesin mati di tanjakan aman**: mesin mati di gigi saat di tanjakan → angka tetap hingga, mesin tetap mati
  - **Verify:** test yang sama
  - **Expected:** lulus
  - **Playwright:** no

---

### Sprint 2: Dunia dan menu (browser)

**Tasks covered:** Task 3, 4, 5

- [ ] `MUST` **Kartu menu**: pemain bisa memilih "Latihan tanjakan" dari menu
  - **Verify:** muat halaman, lihat daftar skenario, klik kartu terakhir
  - **Expected:** kartu "Latihan tanjakan" ada sebagai kartu terakhir; sesudah diklik HUD tampil, mobil di tengah belakang apron (HILL_START, spec §9) menghadap ketiga tanjakan, `traffic.cars.length === 0`, tanpa `pageerror`
  - **Playwright:** yes
- [ ] `MUST` **Tanjakan terlihat**: tiga tanjakan dengan rambu 8%, 12%, 18% tampil di depan mobil
  - **Verify:** screenshot dari posisi start
  - **Expected:** tiga jalan menanjak terlihat, rambu terbaca
  - **Playwright:** yes
- [ ] `MUST` **Mobil dan kamera mengikuti jalan**: di tengah tanjakan, mobil naik dan hidung mengarah ke atas
  - **Verify:** taruh mobil di tengah lajur 12% menghadap naik (`h = Math.PI`), `sync()`, screenshot
  - **Expected:** `mesh.position.y > 0`, `car.pitch ≈ atan(0.12)`, dan di screenshot cakrawala turun (jalan tampak menanjak di depan)
  - **Playwright:** yes
- [ ] `MUST` **Mundur di game**: di tanjakan 18%, gigi N, tanpa rem → mobil mundur
  - **Verify:** mulai skenario, taruh mobil di tengah lajur 18%, override pedal nol, tunggu 1 detik
  - **Expected:** `car.v < 0`, `car.z` bertambah (mundur ke bawah)
  - **Playwright:** yes
- [ ] `MUST` **Rem tangan di game**: dengan `handbrake` → mobil diam di tanjakan 18%
  - **Verify:** seperti di atas dengan `handbrake: true`, tunggu 3 detik
  - **Expected:** `car.v === 0`, posisi tidak berubah
  - **Playwright:** yes
- [ ] `MUST` **Berangkat tanjakan**: dari diam di lajur 12%, gigi 1, kopling ke titik gigit, gas 0,3, rem tangan dilepas → mobil naik tanpa mesin mati
  - **Verify:** smoke Task 5 lewat kartu menu
  - **Expected:** `car.z` berkurang, `mesh.position.y` bertambah, `drivetrain.engineOn === true`
  - **Playwright:** yes
- [ ] `MUST` **Penguji diam di area latihan**: berkendara di apron, lajur, bahu, dan rumput area latihan tidak memunculkan toast "Keluar jalan", "TETAP DI KIRI", atau "Melebihi 30 mph"
  - **Verify:** jalankan mobil di zona-zona itu ≥ 5 detik, baca `#toasts` dan `#warn`
  - **Expected:** tidak ada toast/peringatan penguji bundaran
  - **Playwright:** yes
- [ ] `MUST` **Bundaran tidak berubah**: `roadQuery` di luar area sama persis dengan sebelum sprint, dan skenario bundaran berjalan seperti biasa dengan mobil di `y = 0`
  - **Verify:** bandingkan kisi titik dengan `.superpowers/sdd/2026-12-02-tanjakan/roadquery-baseline.json`; jalankan skenario "Bundaran: belok kiri" 10 detik
  - **Expected:** identik; tanpa error; `mesh.position.y === 0`, `car.pitch === 0`
  - **Playwright:** yes
- [ ] `MUST` **Reset di area latihan**: tombol reset mengembalikan mobil ke posisi start apron
  - **Verify:** pindahkan mobil ke tanjakan, picu aksi reset
  - **Expected:** mobil di `HILL_START`, `y = 0`
  - **Playwright:** yes
- [ ] `SHOULD` **Pindah skenario bersih**: dari latihan tanjakan kembali ke menu lalu skenario bundaran → mobil datar di lengan, ada AI
  - **Verify:** Esc/menu, klik skenario bundaran pertama
  - **Expected:** `y === 0`, `pitch === 0`, `traffic.cars.length > 0`
  - **Playwright:** yes
- [ ] `SHOULD` **Tanggul**: mobil yang keluar sisi tanjakan turun mengikuti tanggul tanpa melompat; hambatan rumput aktif
  - **Verify:** taruh mobil di bahu lajur 18%, jalan menyamping ke luar
  - **Expected:** `mesh.position.y` turun bertahap, `roadQuery` = `hill-grass`
  - **Playwright:** yes
- [ ] `SHOULD` **Minimap**: area latihan tergambar di minimap saat mobil di sana
  - **Verify:** screenshot minimap di posisi start
  - **Expected:** apron dan tiga lajur terlihat
  - **Playwright:** yes
- [ ] `NICE` **Rasa di G29**: menahan mobil di tanjakan dengan pedal kopling asli terasa wajar
  - **Verify:** pemilik mencoba di Windows lewat LAN
  - **Expected:** penilaian pemilik
  - **Playwright:** no

---

## Cakupan spec

| Spec | Perilaku |
|---|---|
| §2 mundur tanpa rem | Mundur tanpa rem, Mundur di game |
| §2 rem tangan | Rem tangan menahan, Rem tangan di game |
| §2 setengah kopling + gas | Setengah kopling + gas menahan, Berangkat tanjakan |
| §2 badan + kamera | Mobil dan kamera mengikuti jalan |
| §2 kartu menu | Kartu menu |
| §2/§4 bundaran tetap | Bundaran tidak berubah, Tidak ada regresi |
| §4 tanpa toast di jalan | Penguji diam di area latihan |
| §7.1 tiga tingkat, rambu | Ketinggian jalan, Tanjakan terlihat |
| §7.5 minimap | Minimap |
| §10.1 zona rumput | Penguji diam, Tanggul |
| §10.5 merosot ke rumput | Tanggul (hambatan rumput) |
| §9 mesin mati di gigi | Mesin mati di tanjakan aman |
