# Handoff: temuan tanjakan diperbaiki, Langkah 4 berikutnya

**Tanggal:** 2026-12-02
**Repo:** `/Users/isana/orca/projects/setengah-kopling`
**Branch:** `fix/mesin-mati-tanjakan`, bertumpuk di atas `feat/tanjakan`. Belum di-push.
**PR terbuka:** #2 `feat/tanjakan` ke `main` (latihan tanjakan), menunggu pemilik.
**Handoff sebelumnya:** `docs/handoffs/2026-12-02-tanjakan-handoff.md`. Daftar "Temuan terbuka" di sana sudah usang untuk no. 1 dan 4.

---

## Status

**complete di branch.** Suite 154/154 lulus. Jendela setengah kopling tidak berubah (6/5/4 nilai pedal di 8/12/18%). Dua putaran review (opus) dan dua QA di browser, terakhir APPROVE tanpa temuan. Laporan dan ledger ada di `.superpowers/sdd/2026-12-02-fix-mesin-mati/` (tidak di-commit).

## Yang diperbaiki

1. **Mesin mati di gigi di tanjakan membuat mobil merayap naik** (`6cb44d6`). Penyebabnya bukan sentakan mati mesin. Tiap kali mobil terkunci hendak merosot, kunci kopling lepas dan sub-step slip mendorong mobil dengan kapasitas kopling penuh (250 Nm) pada selisih putaran 0, jauh di atas torsi tahan 18 sampai 40 Nm. `#holdAtRest` di `src/drivetrain.js` sekarang menahan mesin dan mobil diam selama kopling cukup kuat. Kopling diinjak atau slip di bawah torsi tahan: mobil tetap merosot. Mobil yang sudah bergerak melawan gigi sejak awal sub-step (pantulan tabrakan, ganti gigi sambil mundur) tidak ditahan.
2. **Peringatan "Mesin mati" terbawa** (`5dd1a48`). `clearWarn()` dipanggil di `startScenario` dan di reset dalam skenario (Backspace, tombol pad 9).
3. Dokumen (`9b72f16`): spec tanjakan §9 dan HANDOFF.md.

## Dicatat, tidak diperbaiki (perilaku lama, bukan dari perubahan ini)

- Tabrakan di gigi 1 dengan kopling lepas dari sekitar 1300 rpm membuat mesin mati 0,13 sampai 0,25 detik kemudian, karena pantulan menghentikan mobil dan rpm jatuh di bawah 450. Realistis. Untuk Langkah 4: satu tabrakan bisa sekaligus tercatat sebagai mesin mati.
- Kopling di-toggle penuh tiap frame (30 Hz) di 8% menggeser mobil mati mesin 0,26 m ke atas, sama dengan kode lama. Keyboard tidak bisa setoggle itu; pedal G29 belum diperiksa.
- Kalau suatu hari ada kode yang menulis `v` kecil bertanda salah tiap frame ke mobil yang sedang ditahan, rayapan kembali. Penulis `v` yang ada sekarang (`car.js`, pantulan tabrakan, kerb) tidak memicunya.
- Temuan kosmetik tanjakan dan jendela 18% tanpa margin masih terbuka (HANDOFF.md, "Temuan terbuka dari sprint tanjakan").

## Langkah lanjut

1. Pemilik memutuskan push branch ini dan buka PR (bertumpuk di atas PR #2, atau sesudah PR #2 di-merge).
2. Langkah 4 (skenario belajar nyetir, HANDOFF.md §6) di sesi baru, mulai dengan clarify-intent. Sprint besar dengan UI, jadi pakai alur harness penuh.
3. Uji G29 lewat LAN untuk tanjakan masih menunggu pemilik.

Server dev di port 8765 masih berjalan; jangan dimatikan.
