---
status: disetujui
audit: lulus
---

MAKSUD
  Kerjakan Langkah 3 HANDOFF.md: jalan yang menanjak, supaya mobil mundur kalau rem
  dan rem tangan dilepas, dan bisa ditahan dengan setengah kopling ditambah gas.

KONTEKS TERBACA
  HANDOFF.md, docs/handoffs/2026-12-02-kopling-handoff.md, git log (5 commit, terakhir 266be9b)
  src/world.js (bundaran datar, y = 0), src/car.js (PlayerCar.update, sync() y = 0),
  src/drivetrain.js (step() sudah terima `slope` rad, gravitasi di #stepLocked/#stepSlip,
  rem tangan = perlambatan 6 m/s²), src/scenario.js (SCENARIOS bundaran UK)

BUKAN INI
  - skenario dan penilaian start tanjakan (itu Langkah 4)
  - shifter / input multi-perangkat (Langkah 1), haptics/FFB (Langkah 5)
  - terrain bergelombang umum, atau lengan bundaran yang menanjak (user 2026-12-02)
  - mobil AI di tanjakan; AI tetap di bundaran datar (user 2026-12-02)
  - fisika suspensi/roll; cukup pitch badan + kamera (user 2026-12-02)
  - mengubah rem tangan; tetap tombol Space on/off (user 2026-12-02)

KEPUTUSAN
  - Letak: area latihan terpisah dari bundaran (user 2026-12-02)
  - Akses: kartu menu baru "Latihan tanjakan", mobil ditaruh di kaki tanjakan, tanpa
    penilaian (user 2026-12-02)
  - Kemiringan: beberapa tingkat, berjejer (user 2026-12-02)
  - Asumsi sadar: tiga tingkat 8%, 12%, 18%; tiap tanjakan punya landasan datar di bawah
    dan di atas; tanpa turunan terpisah (turun = mundur/balik arah di tanjakan yang sama);
    mobil yang merosot sampai bawah cukup berhenti di landasan, tanpa reset

SELESAI KALAU
  - di tanjakan, rem dan rem tangan dilepas di gigi N → mobil mundur (v < 0)
  - rem tangan ditarik → mobil diam, tidak merosot, di ketiga tingkat
  - gigi 1, setengah kopling + gas → mobil bisa ditahan diam / maju pelan tanpa mundur
  - mesh mobil dan kamera kokpit ikut miring (pitch) dan naik sesuai ketinggian jalan
  - kartu "Latihan tanjakan" di menu menaruh mobil di kaki tanjakan
  - bundaran dan skenario lama tetap berjalan seperti sebelumnya
  - test Node untuk heightAt/slopeAt dan perilaku di atas; QA Playwright lulus

BELUM SAYA TAHU
  (semua sudah diputuskan di atas)

BACAAN LAIN
  A) Area latihan terpisah — DIPILIH
  B) Lengan bundaran menanjak — dibuang (user 2026-12-02)

AUDIT BALIK
  Maksud (mundur tanpa rem, tahan dgn setengah kopling+gas)  tercakup — spec §2, §7.6
  Bukan: penilaian (Langkah 4)                          tercakup — spec §3
  Bukan: shifter, haptics                               tercakup — spec §3
  Bukan: terrain umum / lengan bundaran                 tercakup — spec §3, §6 (B dibuang)
  Bukan: AI di tanjakan                                 tercakup — spec §3, §7.5 (traffic 0)
  Bukan: suspensi/roll                                  tercakup — spec §3, §7.3
  Bukan: ubah rem tangan                                tercakup — spec §3
  Keputusan letak area terpisah                         tercakup — spec §6 A, §7.1
  Keputusan kartu menu, tanpa penilaian                 tercakup — spec §7.4
  Keputusan beberapa tingkat (8/12/18%)                 tercakup — spec §7.1
  Asumsi landasan bawah/atas, tanpa turunan             tercakup — spec §7.1
  Asumsi merosot berhenti di landasan                   tercakup — spec §10.5 (dikoreksi: berhenti di rumput)
  Selesai: N tanpa rem → mundur                         tercakup — spec §7.6, §7.7
  Selesai: rem tangan → diam di 3 tingkat               tercakup — spec §7.6, §7.7
  Selesai: gigi 1 setengah kopling + gas → tahan        tercakup — spec §7.6, §10.3
  Selesai: mesh + kamera naik & pitch                   tercakup — spec §7.3, §7.7
  Selesai: kartu menu menaruh mobil di kaki tanjakan    tercakup — spec §7.4, §7.7
  Selesai: bundaran & skenario lama tetap               tercakup — spec §4, §7.7, §10.2
  Selesai: test Node + QA Playwright                    tercakup — spec §7.6, §7.7
