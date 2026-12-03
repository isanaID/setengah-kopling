# Handoff: Input multi-perangkat dan shifter (Langkah 1)

> **USANG sejak 2026-12-03.** Ini handoff perencanaan sebelum kode ditulis. Kode Langkah 1 sudah
> selesai di branch `feat/shifter` (status `code-complete`). Keadaan terbaru dan daftar uji di PC
> Windows ada di `HANDOFF.md` §6 Langkah 1. Berkas ini disimpan sebagai riwayat.

**Tanggal:** 2026-12-02, ±22:50 WIB
**Branch:** `feat/shifter`, dibuat dari `main` di `42a7733`. Belum ada commit kode.
**Repo:** https://github.com/isanaID/setengah-kopling
**Mesin:** Mac (`/Users/isana/orca/projects/setengah-kopling`), Node v22.23.2
**Sesi:** 1. Perkiraan: sesi 2 untuk Sprint 1–2, sesi 3 untuk Sprint 3 dan penutupan.

Sesi ini berhenti karena limit pemakaian 5 jam sudah 84%. Fase perencanaan selesai. Implementasi belum dimulai, dan pemilik **belum** mengonfirmasi rencana dan kontrak.

---

## Status git saat handoff

`git status --short` (sebelum berkas handoff ini dibuat):

```
?? docs/superpowers/contracts/2026-12-02-shifter-contract.md
?? docs/superpowers/intents/2026-12-02-shifter-intent.md
?? docs/superpowers/plans/2026-12-02-shifter.md
?? docs/superpowers/specs/2026-12-02-shifter-design.md
```

`git diff HEAD --stat`: kosong. Tidak ada berkas terlacak yang berubah, dan tidak ada yang di-stage. Keempat dokumen di atas masih untracked. Sesuai permintaan pemilik, dokumen itu **sengaja tidak di-commit** di sesi ini. Menurut rencana, keempatnya ikut di commit Task 1.

Commit terakhir di branch: hanya commit handoff ini, di atas `42a7733` (Merge PR #6, `feat/gigi-6`).

Baseline test, diukur 2026-12-02 ±22:50 WIB tepat sebelum handoff:

```
timeout -k 10s 120s npm test </dev/null >/tmp/sk-test.log 2>&1
# tests 179 / # pass 179 / # fail 0
```

Branch lokal lain:
- `master` (`9bf21bc`): usang, dan sejarahnya tidak berhubungan dengan `origin/main`. Sudah ditawarkan `git branch -D master` ke pemilik, tapi belum dijawab. Jangan hapus tanpa izin.
- `feat/kopling-manual`, `feat/tanjakan`, `fix/npm-test-windows`, `docs/windows-handoff` semuanya sudah di-merge ke `main`.

## Proses latar dan agent

- **Tidak ada proses latar milik proyek ini.** Sesi ini tidak menjalankan dev server.
- `ccd status` menampilkan job RUNNING milik proyek lain: `kdg-*`, `konex-admin-*`, `t10mqa-*`, `t6qa-dbt-*`. Jangan dihentikan.
  - Periksa: `ccd status`, `ccd logs <nama>`.
  - Hentikan, hanya kalau pemiliknya minta: `ccd stop <nama>`.
- Tidak ada teammate/subagent yang masih terbuka. Teammate `builder-check` sudah ditutup.

---

## Selesai (dokumen, belum di-commit)

- [x] **Kartu maksud:** `docs/superpowers/intents/2026-12-02-shifter-intent.md`. Status `disetujui`, `audit: lulus`.
- [x] **Spec:** `docs/superpowers/specs/2026-12-02-shifter-design.md`, 323 baris, disetujui pemilik ("lanjut").
  - §10 berisi jawaban atas pertanyaan builder-check dan menimpa §7 kalau keduanya bertentangan.
- [x] **Rencana:** `docs/superpowers/plans/2026-12-02-shifter.md`, 6 task. **Belum dikonfirmasi pemilik.**
- [x] **Kontrak sprint:** `docs/superpowers/contracts/2026-12-02-shifter-contract.md`, 28 perilaku dalam 3 sprint. **Belum dikonfirmasi pemilik.**

## Belum dimulai

Semua task di rencana masih `- [ ]`:

- [ ] **Task 1:** `src/devices.js` (daftar gamepad, cari lewat `id`, `findWheel(excludeIds)`) dan `src/mapping.js` (mapping `.v2`, migrasi dari `.v1`, `resetMapping` menghapus v1 dan v2).
- [ ] **Task 2:** `src/shifter.js`: `LeverReader` dengan tiga mode (tombol, keyboard, grid analog), `LeverGate` untuk aturan netral, dan `shifterKeyCodes`.
- [ ] **Task 3:** `src/input.js`: baca semua perangkat, tuas, rem tangan dari posisi P, penekanan tombol keyboard yang dipakai shifter, `Calibrator` multi-perangkat.
- [ ] **Task 4:** `src/shifter-calib.js`: `ShifterCalibrator` (wizard shifter).
- [ ] **Task 5:** UI dan `main.js`: tombol "Kalibrasi shifter", panel `#devices`, `LeverGate` di `applyDriverActions`, sinkronisasi gate saat start/reset/reconnect, peringatan HUD.
- [ ] **Task 6:** integration smoke lewat Playwright, `grep` larangan hard-code, pembaruan `HANDOFF.md` dan `README.md`.

Task 1 dan 2 tidak berbagi berkas, jadi boleh paralel. Task 3–6 serial.

---

## Keputusan penting

Semuanya keputusan pemilik pada 2026-12-02, kecuali yang ditandai lain.

- **Cakupan:** Langkah 1 `HANDOFF.md` §6 utuh, dengan tiga mode gigi: tombol, keyboard (`KeyboardEvent.code`), dan grid analog X/Y. Mode keyboard dan analog hanya diuji dengan simulasi.
- **Data A7 terukur di Windows:**
  - id: `A7 Gear Shift (Vendor: 11ff Product: b772)`, 2 axis yang selalu 0, 10 tombol;
  - tombol 0–5 = gigi 1–6, tombol 7 = R, tombol 8 = P, tombol 9 = Low/Hi;
  - netral = tidak ada tombol yang aktif.
- **Tidak ada preset A7 di kode:** mapping tetap lewat wizard. `grep -rn -E "11ff|b772|A7 Gear" src/` harus kosong. Tombol 9 (Low/Hi) tidak dipakai.
- **Tuas tanpa kopling:** grind sekali, gigi jadi N, dan tuas terblokir sampai digerakkan. Gigi baru masuk sesudah tuas kembali ke netral, lalu dimasukkan lagi dengan kopling. Alasannya realisme. Pindah langsung dari gigi ke gigi tanpa kopling menghasilkan N.
- **Posisi P (tombol 8):** rem tangan, aktif selama tombolnya aktif. Spasi tetap berfungsi. Asumsi sadar: P adalah saklar yang tetap di tempat; ini belum diukur di Windows.
- **Keyboard:** 1–6/N/R tetap boleh mengganti gigi. Begitu tuas bergerak, tuas yang menang.
- **Shifter tercabut:** gigi jadi N.
- **Wizard:** wizard "Kalibrasi shifter" terpisah dari wizard setir (opsi A) dan memakai overlay `#calib` yang sama.
- **Struktur:** modul murni yang terpisah (opsi B), dengan `input.js` tetap sebagai penghubung.
- **Penyimpangan dari spec** (keputusan controller, sudah tertulis di rencana): "Reset mapping" menghapus kunci `.v1` **dan** `.v2`. Kalau `.v1` dibiarkan, `loadMapping()` akan memigrasi mapping lama lagi sesudah reload.
- **Migrasi `.v1` → `.v2` terjadi di dalam `loadMapping()`,** bukan sekali saat modul dimuat. Test lama di `tests/input.test.js` menyimpan mapping di kunci `.v1` sesudah import.
- **Jawaban builder-check (spec §10):**
  - Hanya `device: null` yang memakai `findWheel`, dan `findWheel` melewati perangkat shifter.
  - Perangkat tersimpan yang tidak terhubung tidak terbaca sama sekali.
  - Kalau beberapa gigi aktif, gigi yang paling akhir aktif yang menang (menutup kasus R/6 bertumpuk).

## Masalah yang diketahui

- `HANDOFF.md` punya catatan usang. FFB "lemah" sudah diperbaiki di PR #7, dan jumlah test sekarang 179, bukan 154. Diperbaiki di Task 6.
- `HANDOFF.md` §5 no. 1: `findPad()` di `src/input.js` hanya membaca satu pad. Inilah masalah inti yang ditutup sprint ini.
- Uji shifter asli hanya bisa dilakukan di Windows. Fase ini paling jauh berstatus `code-complete`, bukan `complete`, sampai uji itu selesai.
- Proyek belum punya `PRODUCT.md`. Ini hanya tawaran ke pemilik, bukan blocker.

---

## Dokumen acuan

- **Kartu maksud:** `docs/superpowers/intents/2026-12-02-shifter-intent.md`
- **Spec:** `docs/superpowers/specs/2026-12-02-shifter-design.md`. Baca §7 dan §10.
- **Rencana:** `docs/superpowers/plans/2026-12-02-shifter.md`. Global Constraints, Review Focus, Ship Gates.
- **Kontrak:** `docs/superpowers/contracts/2026-12-02-shifter-contract.md`
- **Konteks proyek:**
  - `HANDOFF.md` §3–§6;
  - `docs/handoffs/2026-12-02-windows-handoff.md` bagian "Cara kerja proyek ini";
  - contoh pola sprint sebelumnya di `docs/superpowers/plans/2026-12-02-tanjakan.md` dan `docs/superpowers/contracts/2026-12-02-tanjakan-contract.md`.
- **Evaluasi:** belum ada. Laporan review dan QA per task nanti ditulis ke `.superpowers/sdd/shifter/`. Folder ini diabaikan git dan belum dibuat.

## Aturan kerja proyek

- Dokumen dan percakapan memakai bahasa Indonesia. Pesan commit dan deskripsi PR memakai bahasa Inggris dengan format `<type>: <deskripsi>`, diakhiri baris `Co-Authored-By` untuk model yang dipakai.
- Jangan commit ke `main`. Kerja di `feat/shifter`, dengan commit lokal per task.
- **Push, membuka PR, dan menyunting PR butuh izin pemilik.** Agent tidak pernah me-merge; pemilik yang me-merge.
- Tiap task melewati: implementasi dengan TDD → review kepatuhan spec → review kualitas kode → QA. Review dan QA dikerjakan oleh pemeriksa yang berbeda dari implementer. Maksimal 3 iterasi per task. Kalau iterasi ke-3 gagal, berhenti dan laporkan diagnosisnya ke pemilik.
- Sesudah semua task lulus, jalankan satu QA penuh terhadap seluruh kontrak.
- Perilaku kontrak bertanda `Playwright: yes` wajib diuji di browser sungguhan, bukan hanya dengan membaca kode.

---

## Cara melanjutkan

1. Pastikan posisi kerja:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling
   git switch feat/shifter
   git status --short   # harus menampilkan 4 dokumen untracked di atas
   git log --oneline -3
   ```
2. Baca berkas ini, lalu rencana dan kontrak.
3. **Minta pemilik meninjau rencana dan kontrak, lalu tunggu konfirmasinya.** Ini langkah yang tertunda dari sesi ini. Ringkasan untuk pemilik:
   - 6 task; Task 1–2 bisa paralel, Task 3–6 serial;
   - 28 perilaku dalam 3 sprint, dengan 24 MUST;
   - "Reset mapping" menghapus `.v1` juga;
   - hasil akhir paling jauh `code-complete` sampai uji di Windows.
4. Kalau pemilik setuju, mulai Task 1 dan Task 2.
   - Ikuti langkah TDD di rencana: tulis test, pastikan gagal, implementasi, lalu pastikan lulus.
   - Test satu berkas: `node --test tests/<berkas>.test.js`.
   - Suite penuh, hanya satu run pada satu waktu: `timeout -k 10s 120s npm test </dev/null >/tmp/sk-test.log 2>&1`, lalu baca baris `# tests`, `# pass`, dan `# fail`.
5. Commit pertama (Task 1) ikut membawa keempat dokumen perencanaan:
   ```sh
   git add docs/superpowers/intents/2026-12-02-shifter-intent.md \
           docs/superpowers/specs/2026-12-02-shifter-design.md \
           docs/superpowers/plans/2026-12-02-shifter.md \
           docs/superpowers/contracts/2026-12-02-shifter-contract.md \
           src/devices.js src/mapping.js tests/devices.test.js tests/mapping.test.js
   git commit -m "feat: add device registry and v2 mapping with v1 migration" -m "Co-Authored-By: <model> <noreply@...>"
   ```
6. Untuk QA browser (Sprint 3, Task 5–6):
   - **Server statis:** `python3 -m http.server 8000` atau `bunx serve .`. Di Mac, jalankan lewat `ccd start sk-serve python3 -m http.server 8000`, lalu `ccd stop sk-serve` sesudahnya.
   - **Chrome headless untuk WebGL:** `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.
   - **Gamepad tiruan:** suntikkan lewat Playwright `addInitScript` dengan menimpa `navigator.getGamepads()`. Isinya dua pad:
     - G29: id `G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)`, 10 axis, 25 tombol;
     - A7: id `A7 Gear Shift (Vendor: 11ff Product: b772)`, 2 axis bernilai 0, 10 tombol.
   - Rencana menaruh skripnya di `.superpowers/sdd/shifter/fake-pads.js`. Berkas ini belum dibuat.
   - **Muat ulang paksa** (Cmd+Shift+R) sesudah kode berubah, karena `http.server` tidak mengirim Cache-Control.
7. Sesudah Task 6 dan QA penuh, laporkan ke pemilik:
   - hasil per ship gate;
   - daftar uji shifter asli yang menunggu Windows, dari spec §9;
   - minta izin push dan PR;
   - tanyakan apakah perlu laporan milestone/roadmap untuk stakeholder.

### Catatan khusus kalau agent berikutnya Claude Code di Mac ini

Konfigurasi `~/.claude` menambah gerbang:
- tiap dispatch `tdd-build-agent` butuh berkas `*-verdict.md` dari `brief-verify-agent`;
- reviewer dan QA memakai model `opus`;
- brief task frontend (Task 5) menyebut emil-design-eng, ui-ux-pro-max, dan impeccable;
- teammate ditutup begitu laporannya tersimpan;
- bar progres dilaporkan lewat savvy-progress.

Agent lain cukup mengikuti aturan kerja proyek di atas.
