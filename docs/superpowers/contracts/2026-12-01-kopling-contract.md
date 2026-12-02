# Kopling Manual Sprint Contract

**Plan:** `docs/superpowers/plans/2026-12-01-kopling.md`
**Spec:** `docs/superpowers/specs/2026-12-01-kopling-design.md`
**Date:** 2026-12-01

Server uji: `http://localhost:8765`. Pedal disimulasikan lewat `window.__sim.input.override` (spec §9.2). Test Node: `timeout -k 10s 60s node --test 'tests/*.test.js' </dev/null`.

---

### Sprint 1: Model drivetrain (tanpa browser)

**Tasks covered:** Task 1, 2, 3

- [ ] `MUST` **Gigi butuh kopling**: pemain tidak bisa masuk gigi 1–5/R tanpa menginjak kopling
  - **Verify:** `node --test 'tests/*.test.js'` (test `requestGear` + `grind`)
  - **Expected:** gigi tetap, event `grind`; ke N selalu boleh; R ditolak saat `|v| ≥ 0.5`
  - **Playwright:** no
- [ ] `MUST` **Mesin mati karena lepas cepat**: gigi 1, kopling lepas ≤ 0.3 s tanpa gas → mesin mati dalam 2 s
  - **Verify:** test `stall dari diam`
  - **Expected:** `engineOn === false`, event `stall`
  - **Playwright:** no
- [ ] `MUST` **Merayap**: gigi 1, kopling dilepas ≥ 2 s tanpa gas → mobil > 0.5 m/s dalam 5 s, mesin hidup
  - **Verify:** test `merayap`
  - **Expected:** PASS
  - **Playwright:** no
- [ ] `MUST` **Ngempos di gigi 3**: 10 km/j, gigi 3, lepas kopling → mesin mati, atau rpm < 700 dan melambat
  - **Verify:** test `gigi 3 di 10 km/j`
  - **Expected:** PASS
  - **Playwright:** no
- [ ] `MUST` **Start mesin**: start ditolak di gigi tanpa kopling; berhasil di N atau dengan kopling, rpm ~800
  - **Verify:** test start
  - **Expected:** event `startRefused` / `started`
  - **Playwright:** no
- [ ] `MUST` **Stabil**: netral tidak merayap, rem menahan, kopling terkunci tidak berayun, redline ≤ 6600, `dt` besar dan `v` dari luar tidak menghasilkan NaN
  - **Verify:** test fisika terkait
  - **Expected:** PASS
  - **Playwright:** no
- [ ] `MUST` **Kopling otomatis**: tanpa pedal kopling, mobil bisa start, ganti gigi, dan berhenti dengan rem tanpa mesin mati atau grind
  - **Verify:** `tests/drivetrain-auto.test.js`
  - **Expected:** PASS
  - **Playwright:** no

---

### Sprint 2: Input, mobil, HUD

**Tasks covered:** Task 4, 5, 6

- [ ] `MUST` **Ganti gigi keyboard**: pemain menekan 1–5, N, R untuk memilih gigi
  - **Verify:** mulai skenario 1, override `clutch: 1`, tekan `Digit1`, lalu `KeyN`, lalu `KeyR`
  - **Expected:** HUD gigi berturut-turut `1`, `N`, `R`
  - **Playwright:** yes
- [ ] `MUST` **Mesin mati terlihat**: lepas kopling cepat di gigi 1 → tanda "MESIN MATI — tekan I atau tombol start" tampil, RPM 0
  - **Verify:** override clutch 1 → `Digit1` → clutch 1 → 0 dalam 0.3 s
  - **Expected:** tanda tampil sampai mesin dinyalakan; HUD RPM 0
  - **Playwright:** yes
- [ ] `MUST` **Start ulang**: tekan N lalu I → mesin hidup, tanda hilang, RPM ~800
  - **Verify:** lanjutan behavior sebelumnya
  - **Expected:** HUD RPM 750–850
  - **Playwright:** yes
- [ ] `MUST` **Start ditolak**: di gigi 1 tanpa kopling, tekan I → peringatan "Injak kopling atau pindah ke N untuk menyalakan mesin"
  - **Verify:** mesin mati di gigi 1, override clutch 0, `KeyI`
  - **Expected:** teks peringatan tampil, mesin tetap mati
  - **Playwright:** yes
- [ ] `MUST` **Merayap di browser**: kopling dilepas pelan di gigi 1 → mobil bergerak
  - **Verify:** override clutch 1, `Digit1`, clutch turun ke 0.3 dalam 2 s
  - **Expected:** `__sim.car.speed > 0.5` dalam 5 s, HUD kecepatan > 0, mesin hidup
  - **Playwright:** yes
- [ ] `MUST` **Gigi bergesekan**: tanpa kopling, tekan 2 → peringatan "Gigi bergesekan, injak kopling penuh dulu", gigi tidak berubah
  - **Verify:** override clutch 0, `Digit2`
  - **Expected:** teks tampil, HUD gigi tetap
  - **Playwright:** yes
- [ ] `MUST` **RPM nyata**: HUD RPM, LED, dan suara memakai rpm mesin
  - **Verify:** bandingkan teks HUD RPM dengan `Math.round(__sim.car.drivetrain.rpm)` di beberapa titik; pita kecepatan lama tidak ada di `main.js`
  - **Expected:** sama (± pembulatan)
  - **Playwright:** yes
- [ ] `MUST` **Bar kopling**: bar kopling di HUD mengikuti pedal
  - **Verify:** override clutch 0, 0.5, 1
  - **Expected:** tinggi bar 0%, 50%, 100%
  - **Playwright:** yes
- [ ] `MUST` **Kopling keyboard (Shift)**: tahan Shift → kopling penuh; lepas → turun pelan ~2 s
  - **Verify:** tanpa override, `keydown ShiftLeft` 0.3 s, `keyup`, baca bar setelah 1 s
  - **Expected:** bar ~100% saat ditahan, 30–70% setelah 1 s
  - **Playwright:** yes
- [ ] `MUST` **Skenario lama tetap jalan**: semua skenario bisa dimulai, mobil mulai di N dengan mesin hidup, tanpa error console
  - **Verify:** `__sim.startScenario(s)` untuk tiap `__sim.SCENARIOS`
  - **Expected:** HUD gigi `N`, RPM ~800, console hanya `favicon.ico` 404
  - **Playwright:** yes
- [ ] `SHOULD` **Kalibrasi tombol baru**: wizard punya langkah opsional gigi naik, gigi turun, start mesin; tidak ada lagi langkah D/R
  - **Verify:** buka menu, klik Kalibrasi tanpa gamepad → #padStatus di menu ditandai (kelas alert) dengan instruksi menekan tombol G29; periksa daftar `Calibrator.steps`
  - **Expected:** langkah `gearUp`, `gearDown`, `start` ada dan opsional; `reverse` tidak ada
  - **Playwright:** yes
- [ ] `SHOULD` **Mapping lama aman**: mapping tersimpan tanpa kunci `clutch` dan tanpa tombol gigi → halaman jalan, toast sekali "Kalibrasi ulang untuk memakai tombol G29 sebagai gigi dan start mesin"
  - **Verify:** isi `localStorage['setengah-kopling.mapping.v1']` dengan mapping tanpa `clutch`/`gearUp`, muat ulang
  - **Expected:** tanpa error console; toast muncul sekali per muat halaman
  - **Playwright:** yes
- [ ] `NICE` **Rasa di G29**: pemilik merasakan titik gigit, merayap, dan mesin mati di Windows
  - **Verify:** pemilik menguji dengan G29
  - **Expected:** terasa wajar menurut pemilik
  - **Playwright:** no

---

## Cakupan spec

| Spec | Behavior |
|---|---|
| §2.1 mesin mati + tanda + start | S1 Mesin mati, S2 Mesin mati terlihat, Start ulang |
| §2.2 merayap | S1 Merayap, S2 Merayap di browser |
| §2.3 gigi 3 ngempos | S1 Ngempos |
| §2.4 RPM nyata | S2 RPM nyata |
| §2.5 grind | S1 Gigi butuh kopling, S2 Gigi bergesekan |
| §4 anti-tujuan | S1 Stabil |
| §7.6 input/kalibrasi | S2 Ganti gigi keyboard, Kopling keyboard, Kalibrasi tombol baru, S1 Kopling otomatis |
| §7.8 HUD | S2 Bar kopling, Mesin mati terlihat |
| §9.3 skenario lama | S2 Skenario lama tetap jalan |
| §9.4 mapping lama | S2 Mapping lama aman |
