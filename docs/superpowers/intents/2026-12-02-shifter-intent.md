---
status: disetujui
audit: lulus
---

MAKSUD
  Kerjakan kode shifter di Mac dulu (Langkah 1 HANDOFF.md utuh), memakai data tombol
  shifter yang sudah terukur di Windows; uji hardware menyusul di Windows.

KONTEKS TERBACA
  HANDOFF.md §3–§6, docs/handoffs/2026-12-02-windows-handoff.md, git log (main 42a7733)
  src/input.js (findPad() satu pad, Calibrator, mapping .v1), index.html (menu, wizard),
  src/main.js (renderAxesMonitor, applyDriverActions), src/drivetrain.js (requestGear)
  Data terukur 2026-12-02: "A7 Gear Shift (Vendor: 11ff Product: b772)", 2 axis (diam),
  10 tombol. Tombol 0–5 = gigi 1–6, 7 = R, 8 = P, 9 = Low/Hi, netral = tidak ada tombol.

BUKAN INI
  - Langkah 4 (skenario), Langkah 5 (haptics), FFB
  - tombol 9 (Low/Hi) tidak dipakai (user 2026-12-02)
  - preset A7 yang di-hard-code; mapping tetap lewat wizard (user 2026-12-02)

KEPUTUSAN (user 2026-12-02)
  - Cakupan: Langkah 1 utuh, tiga mode gear: tombol, keyboard (KeyboardEvent.code),
    grid analog X/Y. Mode keyboard dan analog hanya teruji dengan simulasi.
  - Tuas masuk gigi tanpa kopling → grind sekali, gigi tetap N. Gigi baru bisa masuk
    sesudah tuas kembali ke netral lalu dimasukkan lagi dengan kopling. Alasan: realistis.
  - Posisi P (tombol 8) = rem tangan, aktif selama tombol aktif. Spasi tetap jalan.
  - Tombol keyboard 1–6/N/R tetap boleh mengganti gigi; begitu tuas bergerak, tuas menang.

SELESAI KALAU
  - G29 dan shifter terbaca bersamaan (registry semua gamepad, cocok lewat gamepad.id)
  - tuas ke gigi n dengan kopling terinjak → gigi n; tuas ke netral → N
  - tuas ke gigi tanpa kopling → grind, gigi tetap N walau kopling lalu diinjak
  - wizard punya langkah opsional gigi 1…6, R, dan rem tangan, dari perangkat mana pun
  - panel menu menampilkan setir + pedal G29 dan gigi aktif shifter sekaligus
  - mapping bertahan setelah reload; mapping .v1 dimigrasi ke .v2 tanpa kalibrasi ulang
  - npm test lulus; QA Playwright dengan dua gamepad tiruan lulus
  - uji di shifter asli dicatat sebagai pending hardware (Windows)

BELUM SAYA TAHU
  (semua sudah diputuskan)
  Asumsi sadar: posisi P saklar yang tetap di tempat; diukur nanti di Windows.
  Shifter tercabut di tengah jalan → gigi jadi N (user 2026-12-02)

BACAAN LAIN
  A) Langkah 1 utuh — DIPILIH (user 2026-12-02)
  B) Secukupnya untuk shifter A7 — dibuang

AUDIT BALIK
  Maksud (kode shifter di Mac, data terukur Windows)   tercakup — spec §1, §5 (tabel data)
  Bukan: Langkah 4, Langkah 5, FFB                      tercakup — spec §3
  Bukan: tombol 9 Low/Hi                                tercakup — spec §3, §7.3
  Bukan: preset A7 di-hard-code                         tercakup — spec §3, §4
  Keputusan: Langkah 1 utuh, tiga mode gigi             tercakup — spec §2.2, §7.3, §7.6
  Keputusan: grind sekali, netral dulu                  tercakup — spec §2.3, §7.4
  Keputusan: P = rem tangan selama aktif, Spasi tetap   tercakup — spec §2.4, §7.5, §10 no. 6
  Keputusan: keyboard boleh, tuas menang                tercakup — spec §7.4, §7.8, §10 no. 1
  Asumsi: P saklar tetap                                tercakup — spec §5, §9
  Tercabut → N                                          tercakup — spec §7.4
  Selesai: G29 + shifter terbaca bersamaan              tercakup — spec §7.1, §7.5
  Selesai: tuas ke gigi dgn kopling / ke netral → N     tercakup — spec §7.4
  Selesai: tanpa kopling → grind, tetap N               tercakup — spec §7.4
  Selesai: wizard gigi 1…6, R, rem tangan               tercakup — spec §7.6
  Selesai: panel menu dua perangkat                     tercakup — spec §7.7
  Selesai: mapping bertahan, migrasi .v1 → .v2          tercakup — spec §7.2
  Selesai: npm test + QA Playwright dua gamepad tiruan  tercakup — spec §7.9
  Selesai: uji shifter asli = pending hardware          tercakup — spec §9
  Bacaan A dipilih, B dibuang                           tercakup — spec §6
