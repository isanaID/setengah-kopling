# Handoff: perbaikan temuan tanjakan sudah di-push, tapi BELUM masuk `main`

**Tanggal:** 2026-12-02, ditulis 10:40 WIB
**Repo:** `/Users/isana/orca/projects/setengah-kopling` (remote `origin` = `https://github.com/isanaID/setengah-kopling.git`)
**Branch kerja:** `feat/tanjakan` (lokal dan `origin/feat/tanjakan` sama-sama di `0fa1c75`, ditambah satu commit handoff ini yang hanya ada di lokal)
**Branch utama:** `main` (di remote `origin/main` = `d536ae2`). Branch lokal `master` (`9bf21bc`) usang, jangan dipakai.
**Handoff sebelumnya:** `docs/handoffs/2026-12-02-tanjakan-handoff.md`. Temuan no. 1 dan 4 di sana sudah diperbaiki (lihat di bawah).

> **Pembaruan 2026-12-02, 10:55 WIB:** langkah 1 sampai 3 di bawah sudah dikerjakan. PR #3 (https://github.com/isanaID/setengah-kopling/pull/3) membawa kelima commit perbaikan ke `main`. Deskripsi PR #2 sudah dibetulkan (139/139, catatan yang menunjuk ke #3). Rujukan dokumen sudah menunjuk PR #3. Jangan membuka PR baru lagi. Yang tersisa: pemilik me-merge PR #3, lalu langkah 4 dan 5.

---

## Hal terpenting: perbaikan belum masuk `main`

PR #2 (`feat/tanjakan` ke `main`, latihan tanjakan) sudah **di-merge pemilik pada 2026-12-02 03:01:57 UTC** dengan head `f422175`, sebelum perbaikan di bawah di-push. Lima commit perbaikan ada di `origin/feat/tanjakan` tetapi belum di `origin/main`:

```
$ git log --oneline origin/main..feat/tanjakan
0fa1c75 docs: point the hill fix notes at PR #2
91317d7 docs: handoff for the hill findings fix, next step is step 4
9b72f16 docs: record the stall creep cause and mark both hill findings fixed
5dd1a48 fix: clear the drivetrain warning when a run starts or resets
6cb44d6 fix: stalled engine in gear holds the car on a slope
```

Akibatnya ada tiga hal yang perlu dibereskan (langkah 1 sampai 3 di "Langkah berikutnya"):
- Kelima commit perlu PR baru ke `main`. Membuka PR adalah tindakan keluar, jadi minta persetujuan pemilik dulu.
- Deskripsi PR #2 di GitHub sudah disunting sesudah merge dan sekarang **keliru**: bagian "Fixes for two findings" dan angka "154/154" menggambarkan commit yang tidak ikut ter-merge.
- Dokumen di repo menyebut "PR #2" sebagai tempat perbaikan, padahal seharusnya PR baru:
  - `HANDOFF.md:159` (judul Langkah 3 masih menulis "belum di-merge"; PR #2 sudah di-merge)
  - `HANDOFF.md:168`
  - `HANDOFF.md:246` (§9 prompt pertama)
  - `docs/superpowers/specs/2026-12-02-tanjakan-design.md:138`

## Status git saat handoff ditulis

```
$ git status --short
(kosong: tidak ada perubahan yang belum di-commit, staged maupun tidak)

$ git diff HEAD --stat
(kosong)
```

Satu-satunya commit yang belum di-push adalah commit handoff ini (`docs/handoffs/2026-12-02-fix-mesin-mati-handoff.md`). Branch lokal `fix/mesin-mati-tanjakan` menunjuk commit yang sama dengan `0fa1c75` dan boleh dihapus sesudah PR baru dibuat.

## Yang selesai di sesi ini

- [x] PR #2 (latihan tanjakan) dibuka, lalu di-merge pemilik.
- [x] **Temuan 1: mesin mati di gigi di tanjakan membuat mobil merayap naik**, di commit `6cb44d6`.
  - Penyebab: tiap kali gravitasi mulai memundurkan mobil yang kopling-nya terkunci, kunci lepas karena mesin tidak boleh berputar mundur. Sub-step slip lalu mendorong mobil dengan kapasitas kopling penuh (250 Nm) pada selisih putaran 0, padahal torsi tahannya hanya 18 sampai 40 Nm. Mobil terdorong naik sekitar 0,04 m/s tiap 5 sampai 10 sub-step.
  - Perbaikan: method `#holdAtRest` di `src/drivetrain.js`, dipanggil dari `#stepLocked`. Mesin dan mobil ditahan di 0 selama torsi tahan tidak melebihi kapasitas kopling.
  - Kalau kopling diinjak, atau slip di bawah torsi tahan, mobil tetap merosot.
  - Guard `if (this.v * q < 0) return false`: mobil yang sudah bergerak melawan gigi sejak awal sub-step tidak ditahan. Contohnya pantulan tabrakan `car.v *= -0.2` di `src/main.js`, atau ganti gigi sambil mundur.
- [x] **Temuan 4: peringatan "Mesin mati" terbawa** ke skenario baru dan melewati reset dalam skenario, di commit `5dd1a48`. `clearWarn()` sekarang dipanggil di `startScenario` dan di cabang `a.reset` dalam `simulate` (`src/main.js`).
- [x] Test di `tests/drivetrain-slope.test.js`. Kasus yang diuji, per grade 8/12/18%:
  - gigi 1 menghadap tanjakan ditahan (geser ≤ 1 cm dalam 27 s)
  - kopling diinjak, mobil merosot
  - kopling slip di pedal 0,63, mobil merosot
  - R menghadap turunan ditahan

  Ditambah dua test di jalan datar: pantulan tabrakan di gigi 1 dan di R, serta pindah ke gigi 1 sambil mundur.
- [x] Dokumen: spec tanjakan §9 (`docs/superpowers/specs/2026-12-02-tanjakan-design.md`) dan `HANDOFF.md` §6 di commit `9b72f16` dan `0fa1c75`.

## Bukti verifikasi

- `npm test`: 154 tests, 154 pass, 0 fail. Jendela setengah kopling tidak berubah: 6/5/4 nilai pedal di 8/12/18%.
- Chrome headless (Playwright): mobil yang mati mesin di lajur 12% bergeser 0 m dalam 10 s. Kode lama: +0,167 m. Pantulan tabrakan tidak lagi mematikan mesin pada frame pertama. Backspace menghapus peringatan.
- Dua putaran review kode dan dua QA, semuanya oleh penilai terpisah. Review terakhir menyetujui tanpa temuan. Sembilan dari sepuluh variasi guard yang salah membuat test gagal. Satu-satunya yang lolos (`v*q < -1e-6`) berperilaku sama dengan guard yang benar.
- Laporan, probe, dan ledger ada di `.superpowers/sdd/2026-12-02-fix-mesin-mati/` (diabaikan git). Isinya `progress.md`, `review.md`, `rereview.md`, `rereview2.md`, `qa.md`, dan `qa2.md`.

## Keputusan yang diambil (bisa dikoreksi pemilik)

- Mesin mati di gigi menahan mobil diam (kompresi mesin), sesuai spec tanjakan §9. Mesin tetap tidak bisa berputar mundur.
- Cek `holdTorque < 0` di `#holdAtRest` dipertahankan walau tidak terjangkau dan tidak teruji. Gunanya penjaga murah kalau kelak ada torsi mesin negatif.
- Kriteria QA "mobil maju lagi dalam 1 s sesudah tabrakan" ternyata berlebihan, lihat "Masalah yang diketahui".
- Handoff lama `docs/handoffs/2026-12-02-tanjakan-handoff.md` sengaja tidak disunting, karena itu catatan sejarah.

## Masalah yang diketahui (belum diperbaiki)

- Tabrakan di gigi 1 dengan kopling lepas dari sekitar 1300 rpm membuat mesin mati 0,13 sampai 0,25 s kemudian. Ini perilaku lama: identik dengan kode tanpa `#holdAtRest`, dan realistis. Untuk Langkah 4: satu tabrakan bisa sekaligus tercatat sebagai mesin mati.
- Kopling di-toggle penuh tiap frame (30 Hz) di 8% menggeser mobil yang mati mesin 0,26 m ke atas, sama dengan kode lama. Keyboard tidak bisa men-toggle secepat itu. Pedal G29 belum diperiksa.
- Kalau kelak ada kode yang menulis `v` kecil bertanda salah ke mobil yang sedang ditahan di setiap frame, rayapannya kembali. Penulis `v` saat ini tidak memicunya: `src/car.js`, pantulan tabrakan, dan kerb di `src/main.js`.
- Dari sprint tanjakan, masih terbuka (`HANDOFF.md` §6, "Temuan terbuka dari sprint tanjakan"):
  - jendela 18% tanpa margin (tepat 4 nilai pedal)
  - kosmetik: celah aspal 2 cm, grid rumput 1 m, segitiga rumput sebidang, tiang rambu tanpa tabrakan
- Belum diuji di hardware: rasa tanjakan dan kopling di Logitech G29 lewat LAN.

## Proses latar yang masih hidup (jangan dihentikan)

- **Job `ccd` bernama `sk-lan`:** dev server statis yang menyajikan repo ini.
  - Perintahnya `python -m http.server 8765 --bind 0.0.0.0`, pid 9646.
  - Log: `/Users/isana/.claude/run/sk-lan.log`.
- **Cara memeriksa:**
  - `ccd status | grep sk-lan` (harus `RUNNING`)
  - `ccd logs sk-lan`
  - `lsof -iTCP:8765 -sTCP:LISTEN -n -P`
  - buka `http://localhost:8765/`
- **Cara menghentikan** (hanya kalau pemilik meminta): `ccd stop sk-lan`. Tanpa `ccd`: `kill 9646`.
- **Catatan:** server ini tidak mengirim `Cache-Control`. Sesudah kode berubah, muat ulang dengan cache dinonaktifkan atau Ctrl+F5.

## Langkah berikutnya

1. **Minta persetujuan pemilik, lalu buka PR baru** untuk lima commit perbaikan:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling
   git switch feat/tanjakan
   timeout -k 10s 60s git push origin feat/tanjakan   # ikut membawa commit handoff ini
   timeout -k 10s 60s gh pr create --base main --head feat/tanjakan \
     --title "fix: stalled engine holds the car on hills, clear stale warnings" \
     --body-file <berkas-deskripsi>
   ```
   Isi deskripsi PR bisa diambil dari pesan commit `6cb44d6` dan `5dd1a48`. Rencana uji: `npm test` 154/154, ditambah bukti Chrome di atas.
2. **Perbaiki deskripsi PR #2** yang sudah di-merge: hapus bagian "Fixes for two findings", lalu kembalikan angka test ke 139/139. Bisa juga cukup menambah komentar bahwa perbaikannya ada di PR baru. Ini juga tindakan keluar, jadi tanyakan pemilik dulu.
3. **Ganti rujukan "PR #2"** di keempat baris dokumen di atas dengan nomor PR baru. Judul Langkah 3 di `HANDOFF.md:159` menjadi "SELESAI 2026-12-02 (PR #2, sudah di-merge)". Commit, lalu push ke branch PR baru.
4. Pemilik menguji kartu "Latihan tanjakan" di G29 lewat LAN (`HANDOFF.md` §2, "Uji hardware dari PC Windows lewat LAN").
5. **Langkah 4: skenario belajar nyetir** (`HANDOFF.md` §6). Kerjakan di sesi baru dengan alur proyek ini:
   - kartu maksud di `docs/superpowers/intents/` yang disetujui pemilik
   - spec, plan, dan kontrak di `docs/superpowers/{specs,plans,contracts}/`
   - per task: implementasi, review, lalu QA Playwright
   - QA akhir atas seluruh kontrak

   Langkah 4 menyentuh UI, jadi mockup dan arah desain dibuat lebih dulu. Langkah 1 (shifter) menunggu pemilik menjalankan snippet Console di `HANDOFF.md` §4 dengan shifter terpasang.

## Cara melanjutkan

1. Baca berkas ini, lalu `HANDOFF.md` (§3 peta kode, §6 urutan kerja, §8 cara verifikasi tanpa hardware).
2. `git fetch origin && git log --oneline origin/main..feat/tanjakan`. Kalau keluarannya kosong, perbaikan sudah masuk `main` dan langkah 1 sampai 3 sudah dikerjakan orang lain.
3. `timeout -k 10s 180s npm test </dev/null >/tmp/sk-test.log 2>&1; tail -n 12 /tmp/sk-test.log` harus menunjukkan 154 pass, 0 fail.
4. Lanjutkan dari "Langkah berikutnya" no. 1.
