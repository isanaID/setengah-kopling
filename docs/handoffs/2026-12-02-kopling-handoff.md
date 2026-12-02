# Handoff: kopling manual (Langkah 2) selesai, belum di-commit

**Tanggal:** 2026-12-02 (sprint dikerjakan 2026-12-01)
**Repo:** `/Users/isana/orca/projects/setengah-kopling`
**Branch:** `master`. Branch utama untuk PR adalah `main`.
**Dokumen produk utama:** `HANDOFF.md` di akar repo. §3, §4, §5, §6, dan §9 sudah diperbarui untuk sprint ini.
**Handoff sebelumnya:** `docs/handoffs/2026-12-01-lan-webhid-handoff.md` (LAN, WebHID, rename).

---

## Status fase

**code-complete, belum di-commit.** Semua MUST di kontrak lulus. Satu-satunya poin yang tersisa adalah NICE "Rasa di G29", yang hanya bisa dinilai pemilik di hardware.

Status git: semua berkas proyek masih untracked (`?? src/`, `?? tests/`, `?? docs/superpowers/`, dll.). Pemilik belum memutuskan commit. **Jangan commit tanpa permintaan pemilik.** Kalau diminta, buat branch baru dulu, karena sekarang masih di `master`.

---

## Yang dibangun

- `src/drivetrain.js` (baru): mesin, kopling slip dan kunci, gigi N/1–5/R, mesin mati di bawah 450 rpm, rem gesek statis, sub-step tetap 1/240 s. Modul murni tanpa DOM, dan semua konstanta ada di `PARAMS`.
- `src/engine-curve.js` (baru): kurva torsi `torqueAt(rpm)`.
- `src/auto-clutch.js` (baru): kopling otomatis kalau pedal kopling tidak dikalibrasi (`input.clutch === null`).
- `src/car.js`: `PlayerCar` memakai `Drivetrain` untuk kecepatan memanjang. Konstanta akselerasi lama dihapus.
- `src/input.js`:
  - kopling dari pedal, atau Shift di keyboard
  - gigi lewat tombol 1–5/N/R, start mesin lewat I
  - langkah kalibrasi opsional `gearUp`, `gearDown`, `start`; langkah D/R lama dihapus
- `src/main.js`, `index.html`, `src/style.css`:
  - RPM, LED, dan suara mengikuti rpm mesin
  - bar kopling di HUD
  - banner "MESIN MATI — tekan I atau tombol start"
  - peringatan gigi bergesekan dan start ditolak
  - toast sekali untuk mapping lama
  - pesan WebHID yang menjelaskan secure context
- `tests/` (baru): 100 test Node. `package.json` berisi `npm test`.
- `README.md`: kontrol, langkah kalibrasi, dan cara muat ulang paksa.

Dokumen harness:
- `docs/superpowers/intents/2026-12-01-kopling-intent.md`
- `docs/superpowers/specs/2026-12-01-kopling-design.md`. §10 mencatat perubahan model selama implementasi.
- `docs/superpowers/plans/2026-12-01-kopling.md`
- `docs/superpowers/contracts/2026-12-01-kopling-contract.md`

---

## Bukti gerbang

- `timeout -k 10s 60s node --test 'tests/*.test.js' </dev/null`: 100/100 lulus.
- QA Playwright akhir: semua 17 MUST lulus. SHOULD "Mapping lama aman" lulus. SHOULD "Kalibrasi tombol baru" gagal di QA pertama, lalu diperbaiki di fix wave. Bukti ada di `tests/smoke-kopling.md` dan `.superpowers/sdd/2026-12-01-kopling/final-qa-report.md`.
- Review akhir seluruh perubahan dan re-review fix wave: bersih.
- Ledger keputusan, termasuk semua baris `Ruling:`, ada di `.superpowers/sdd/2026-12-01-kopling/progress.md`. Folder ini di-ignore git dan sengaja dipertahankan.

---

## Belum diuji / perlu pemilik

1. **Rasa kopling di G29** (PC Windows lewat LAN).
   - Muat ulang dengan Ctrl+F5 dulu.
   - Kalibrasi ulang supaya pedal kopling dan tombol gigi terdaftar.
   - Batas yang terukur di test:
     - tanpa gas, kopling dilepas penuh dalam 2 detik atau kurang → mesin mati
     - gas 0,3, kopling dilepas 2 detik → mobil jalan
     - rpm terendah saat merayap 474, sementara batas mati 450 (marginnya tipis)
2. Putaran mesin turun lambat setelah gas dilepas: dari 6500 rpm, masih 1372 rpm setelah 6 detik.
3. Saat mesin mati mendadak, mobil tersentak maju sekitar 3 cm.
4. Pemain keyboard tidak bisa merayap tanpa gas.

## Ditunda (minor)

- HUD saling tumpuk di lebar 375 px. Simulator dipakai di desktop.
- Teks "Terdeteksi" bisa tampil merah sebentar kalau setir terdeteksi dalam 2,5 detik setelah tanda alert.
- `main.js` sekitar baris 143 menambah kelas `ok` tetapi tidak menghapus kelas `alert`.
- Test tombol mundur (d) di `tests/input.test.js` lemah.
- `grind` dan `started` di frame yang sama membuat peringatan gigi bergesekan terhapus.

---

## Lingkungan yang masih jalan

- Server `python3 -m http.server 8765 --bind 0.0.0.0` (pid 9646) di Mac. Jangan dimatikan, karena pemilik menguji dari Windows lewat `http://192.168.110.21:8765`.
- Tidak ada teammate yang terbuka.

---

## Langkah berikutnya (sesi baru, satu sprint per sesi)

1. Pemilik menguji di G29, lalu memutuskan commit. Kalau commit, buat branch baru dari `master`.
2. Tanyakan ke pemilik apakah perlu laporan stakeholder (CLAUDE.md §9), sesudah commit.
3. Pilih sprint berikutnya:
   - **Langkah 1 (shifter):** butuh output snippet Console dari HANDOFF.md §4 yang dijalankan pemilik di Windows dengan shifter terpasang.
   - **Langkah 3 (tanjakan):** tanpa hardware. `Drivetrain.step()` sudah menerima `slope`, jadi yang perlu dibuat adalah dunia dengan ketinggian.

Prompt awal yang disarankan:

> Baca HANDOFF.md dan docs/handoffs/2026-12-02-kopling-handoff.md. Langkah 2 sudah selesai. Saya mau mengerjakan Langkah <1|3>.
