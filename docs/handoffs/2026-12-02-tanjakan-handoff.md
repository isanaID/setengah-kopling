# Handoff: latihan tanjakan (Langkah 3) selesai di branch, belum di-merge

**Tanggal:** 2026-12-02
**Repo:** `/Users/isana/orca/projects/setengah-kopling`
**Branch:** `feat/tanjakan`. Branch utama untuk PR adalah `main`. Belum di-push, belum di-merge.
**Dokumen produk utama:** `HANDOFF.md` di akar repo (§3, §5, §9 diperbarui; ada daftar "Temuan terbuka dari sprint tanjakan").
**Handoff sebelumnya:** `docs/handoffs/2026-12-02-kopling-handoff.md`.

---

## Status fase

**complete di branch.** Semua MUST dan SHOULD di kontrak lulus: final QA 18/18 dengan Playwright, termasuk smoke lewat klik kartu menu. Review seluruh branch meminta tiga perbaikan teks/dokumen, sudah dikerjakan (e5f9e84, a0a6e3f) dan lulus re-review. 139 test Node lulus.

Yang tersisa: NICE "Rasa di G29" hanya bisa dinilai pemilik di hardware. Keputusan merge/push menunggu pemilik.

## Yang dibangun

- `src/hills.js` (baru): modul murni. `HILL`, `HILL_START`, `heightAt`, `hillQuery`, `pitchAt`. Area di (150, 150), tiga lajur 8/12/18% menanjak ke utara, panjang 30 m, apron di kaki tanjakan.
- `src/world.js`: `roadQuery` cek area latihan dulu (di luar area perilaku identik dengan sebelumnya, diuji pada 57.047 titik); mesh apron, lajur, tanggul, rambu.
- `src/car.js`: kemiringan dari `pitchAt` masuk ke `Drivetrain.step`; mesh naik dan miring (pitch saja).
- `src/scenario.js`: kartu menu terakhir "Latihan tanjakan", tanpa AI dan tanpa penilaian bundaran.
- `src/main.js`: hambatan dan rumble per zona, minimap area latihan.
- Test: `tests/hills.test.js` (24), `tests/drivetrain-slope.test.js` (15).

Dokumen: intent, spec, plan, kontrak di `docs/superpowers/{intents,specs,plans,contracts}/2026-12-02-tanjakan*`. Ledger SDD di `.superpowers/sdd/2026-12-02-tanjakan/progress.md` (tidak di-commit).

## Keputusan yang diambil controller (bisa dikoreksi pemilik)

- `clutchMaxTorque` tidak diubah. Akibatnya jendela setengah kopling di gas 0,3 sempit: 8% 6 nilai pedal (0,57–0,62), 12% 5, 18% 4. Syarat diturunkan ke ≥4 nilai (spec §10.7). Kalau di G29 terasa terlalu sempit, setel sesudah uji hardware.
- Posisi start dipindah ke tengah apron belakang (150, 202, menghadap utara) supaya ketiga rambu terlihat.
- Uji mutasi dilewati: fisika/visual game, risiko "rasa salah lalu ketahuan".

## Temuan terbuka (tiket sebelum Langkah 4)

1. Mesin mati di gigi di tanjakan: mobil merayap naik ~0,49 m dalam 30 s (12%/18%), bukan tertahan. Cacat drivetrain, kemungkinan sisa sentakan mati mesin.
2. Jendela 18% tanpa margin (tepat 4 nilai).
3. Kosmetik: celah 2 cm di tepi aspal, rumput grid 1 m, 27 segitiga sebidang di y=0, bayangan bertangga, komentar basi di `hills.js:78`, tiang rambu tanpa tabrakan.
4. Pre-existing: peringatan "Mesin mati" bisa terbawa ≤2,2 s ke skenario baru (`startScenario` tanpa `clearWarn`).

## Langkah lanjut

1. Pemilik mencoba di G29 lewat LAN (kartu "Latihan tanjakan").
2. Putuskan merge `feat/tanjakan` ke `main`.
3. Lanjut Langkah 1 atau Langkah 4 (lihat `HANDOFF.md` §9). Untuk Langkah 4, perbaiki temuan 1 dulu.

Server dev di port 8765 sudah berjalan; jangan dimatikan.
