---
status: disetujui
audit: lulus
---

MAKSUD
  Kopling dulu: mobil jadi manual sungguhan (mesin, kopling, gigi 1–5 + R, mesin mati), sesuai Langkah 2 HANDOFF.md, sebelum shifter.

KONTEKS TERBACA
  HANDOFF.md (§1, §5, §6 Langkah 1–6, §7), src/car.js (PlayerCar.update), src/input.js, src/main.js (grep gear/rpm), git log (2 commit)

BUKAN INI
  - shifter fisik / registry multi-gamepad (Langkah 1)
  - tanjakan dan kemiringan dunia (Langkah 3), tapi gaya gravitasi disiapkan di rumus
  - skenario & penilaian belajar nyetir (Langkah 4)
  - getaran mesin di setir / FFB baru (Langkah 5) — dibenarkan
  - mode matic (cuma tidak menutup jalannya) — dibenarkan
  - ganti satuan mph → km/j (Langkah 6) — dibenarkan

SELESAI KALAU
  - dari diam di gigi 1, lepas kopling cepat tanpa gas → mesin mati, ada indikator, perlu tombol start
  - lepas kopling pelan sampai titik gigit tanpa gas → mobil merayap
  - masuk gigi 3 di ~10 km/j lalu lepas kopling → mesin ngempos/mati
  - RPM di HUD + LED G29 + suara mengikuti mesin, bukan pita kecepatan
  - pindah gigi tanpa injak kopling → gigi tidak masuk + peringatan "gigi bergesekan"
  - diuji pemilik pakai G29 di Windows, plus test otomatis drivetrain di Mac — dibenarkan

BELUM SAYA TAHU  (pemilik 2026-12-01: "A, sesuai saran" → semua usul dipakai; yang tanpa usul = asumsi sadar)
  1. Ganti gigi: keyboard 1–5 langsung, N netral, R mundur; tombol G29 bebas = naik/turun — dijawab (usul)
  2. Start mesin: keyboard I + langkah kalibrasi opsional "tombol start mesin" di G29 — asumsi sadar
  3. Kopling keyboard: tombol Shift, naik/turun bertahap — dijawab (usul)
  4. Pedal kopling tidak dikalibrasi: kopling otomatis — dijawab (usul)
  5. Titik gigit: default 35–55%, tanpa slider dulu — asumsi sadar
  6. Skenario lama: disesuaikan minimal supaya tetap jalan dengan gigi baru — asumsi sadar
  7. HUD: gigi (N/1–5/R), RPM, bar kopling, tanda mesin mati — asumsi sadar

BACAAN LAIN
  A) Fisika lengkap sesuai rumus HANDOFF (ωe, slip/kunci kopling, 240 Hz) — DIPILIH pemilik
  B) (dibuang) Versi "terasa benar" yang disederhanakan dulu, fisika rapi menyusul

AUDIT BALIK  (spec: docs/superpowers/specs/2026-12-01-kopling-design.md, disetujui pemilik 2026-12-01)
  maksud (manual sungguhan, Langkah 2)        tercakup — spec §1, §7
  bukan: shifter fisik                         tercakup — spec §3
  bukan: tanjakan (gravitasi disiapkan)        tercakup — spec §3, §7.4
  bukan: skenario & penilaian                  tercakup — spec §3
  bukan: FFB baru                              tercakup — spec §3
  bukan: mode matic                            tercakup — spec §3
  bukan: mph → km/j                            tercakup — spec §3
  selesai: lepas cepat → mati + tanda + start  tercakup — spec §2.1, §7.2, §7.8, §9.1
  selesai: lepas pelan → merayap               tercakup — spec §2.2, §9.1
  selesai: gigi 3 @10 km/j → ngempos/mati       tercakup — spec §2.3, §9.1
  selesai: RPM HUD + LED + suara dari mesin    tercakup — spec §2.4, §7.7
  selesai: ganti gigi tanpa kopling → grind    tercakup — spec §2.5, §7.5
  selesai: uji pemilik G29 + test Node         tercakup — spec §7.9, §9.2
  1. ganti gigi keyboard 1–5/N/R + tombol G29  tercakup — spec §7.6
  2. start mesin I + tombol G29 opsional       tercakup — spec §7.2, §7.6
  3. kopling keyboard Shift                    tercakup — spec §7.6, §9 (rampa 2 s)
  4. tanpa pedal kopling → otomatis            tercakup — spec §7.6, §9.4
  5. titik gigit default tanpa slider          tercakup — spec §3, §7.3
  6. skenario lama tetap jalan                 tercakup — spec §9.3
  7. HUD gigi/RPM/bar kopling/mesin mati       tercakup — spec §7.8
  A) fisika lengkap 240 Hz                     tercakup — spec §6, §7
