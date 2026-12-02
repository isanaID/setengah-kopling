# Handoff: melanjutkan di PC Windows

**Tanggal:** 2026-12-02, ditulis 11:40 WIB
**Repo:** https://github.com/isanaID/setengah-kopling (publik). Branch utama `main`, di `c5ce620` sebelum handoff ini.
**Pindah dari:** Mac pemilik, tempat kode dikembangkan sampai hari ini.
**Pindah ke:** PC Windows pemilik, tempat Logitech G29 dan shifter terpasang.
**Handoff sebelumnya:** `docs/handoffs/2026-12-02-fix-mesin-mati-handoff.md`

---

## Ringkasan

Semua pekerjaan sudah masuk `main`. Tidak ada pekerjaan setengah jadi, dan tidak ada branch lain yang menunggu merge selain branch handoff ini. Sprint tanjakan (Langkah 3 di `HANDOFF.md` §6) selesai lewat PR #2 dan PR #3.

Kenapa pindah ke Windows: di sana `http://localhost` dianggap secure context oleh browser. WebHID dan force feedback jalan tanpa flag Chrome atau `netsh portproxy`, dan G29 bisa dicoba setiap kali kode berubah. Lewat LAN dari Mac, setiap uji hardware butuh flag per browser.

## Yang selesai hari ini

- [x] PR #2, area latihan tanjakan 8/12/18%. Di-merge dengan head `f422175`.
- [x] PR #3 membawa dua perbaikan yang tertinggal dari merge PR #2. Mesin mati di gigi sekarang menahan mobil diam di tanjakan, dan peringatan "Mesin mati" tidak terbawa lagi. Merge commit `e3043ea`.
- [x] PR #4 membetulkan `npm test` untuk Windows (`086daab`, merge commit `c5ce620`). Dulu script-nya memakai kutip tunggal, padahal cmd.exe tidak membuangnya. Akibatnya node menemukan 0 test dan tetap keluar dengan kode 0.
- [x] Deskripsi PR #2 di GitHub dibetulkan. Angkanya kembali ke 139/139, ditambah catatan yang menunjuk PR #3.
- [x] Server `sk-lan` di Mac dihentikan. Alamat `http://192.168.110.21:8765` tidak bisa dibuka lagi.

## Menyiapkan Windows

Yang perlu terpasang:
- Git for Windows
- Node.js 22. Di Mac teruji dengan 22.23.2, dan `node --test` dengan pola glob butuh Node 21 ke atas.
- Chrome atau Edge desktop. Safari dan Firefox tidak punya WebHID.
- Python 3 untuk server statis. Ini opsional, karena `npx serve` juga bisa.
- Claude Code, kalau implementasi dikerjakan lewat Claude Code.

Clone dan jalankan test di cmd atau PowerShell:

```
git clone https://github.com/isanaID/setengah-kopling.git
cd setengah-kopling
npm test
```

Hasilnya harus `# tests 154`, `# pass 154`, `# fail 0`. Kalau yang muncul `# tests 0`, berarti kode yang ter-pull belum memuat PR #4 atau Node-nya terlalu lama. Perbaikan PR #4 baru diuji dengan meniru perilaku cmd.exe di Mac. Ini percobaan pertama di Windows sungguhan, jadi catat hasilnya.

Jalankan server di jendela terminal sendiri dan biarkan terbuka:

```
python -m http.server 8765
```

Bisa juga `npx serve -l 8765`. Port-nya bebas, tapi pakai terus port yang sama. Kalibrasi dan pengaturan disimpan di `localStorage` per origin, jadi ganti port berarti kalibrasi ulang.

Buka `http://localhost:8765` di Chrome atau Edge, lalu cek di Console:
- `isSecureContext` harus `true`
- `!!navigator.hid` harus `true`

Server ini tidak mengirim `Cache-Control`. Sesudah kode berubah, muat ulang dengan Ctrl+F5, atau centang "Disable cache" di DevTools. Tanpa itu Chrome bisa memakai modul lama dan game membeku.

Perintah di dokumen lain proyek ini (`timeout -k ...`, `ccd ...`, `/tmp/...`) ditulis untuk shell di Mac. Di Windows cukup jalankan perintah intinya, misalnya `npm test` atau `git ...`.

## Menyambungkan G29

1. Tutup Logitech G HUB. G HUB bisa memegang perangkat dan bentrok dengan WebHID.
2. Di menu, klik "Hubungkan G29" dan pilih G29 di dialog browser. Klik "Tes" untuk mencoba gaya setir.
3. Klik "Kalibrasi setir". Wizard merekam axis setir, gas, rem, dan kopling, lalu tombol opsional untuk gigi naik, gigi turun, dan start mesin. Jangan dilewati, karena mapping bawaan di `src/input.js` hanya tebakan.
4. Kalau arah gaya setir terbalik, centang "Balik arah FFB". Kalau arah setir terbalik, centang "Balik arah setir". Catat mana yang perlu dicentang, karena default-nya sebaiknya dikoreksi di kode.

Kontrol keyboard yang tetap dipakai bersama G29:

| Tombol | Fungsi |
|---|---|
| Spasi (tahan) | rem tangan, satu-satunya cara memakainya |
| 1–5, N, R | pilih gigi |
| Shift | kopling, hanya kalau pedal kopling tidak dikalibrasi |
| I | start mesin |
| Backspace | reset skenario |
| Q / E | sein kiri / kanan |

## Langkah berikutnya, urut

1. **Uji tanjakan di G29.** Buka kartu "Latihan tanjakan" di menu. Yang dinilai:
   - Bisakah mobil ditahan diam dengan setengah kopling dan gas di tiap lajur? Di simulasi, pada gas 0,3, ada 6 nilai pedal yang menahan mobil di 8%, 5 nilai di 12%, dan 4 nilai di 18% (p 0,57–0,60). Lajur 18% paling sempit.
   - Mobil mundur saat rem dan rem tangan dilepas.
   - Start dengan rem tangan: tahan Spasi, cari titik gigit, lalu lepas Spasi.
   - Mesin mati di gigi dengan kopling dilepas menahan mobil diam.
   - Arah dan kekuatan force feedback.

   Tulis hasilnya di `HANDOFF.md` §4. Kalau rasanya wajar, centang item NICE "Rasa di G29" di `docs/superpowers/contracts/2026-12-02-tanjakan-contract.md`. Kalau jendela 18% terlalu sempit, setel `PARAMS` di `src/drivetrain.js` di branch terpisah. Menurunkan `clutchMaxTorque` juga mengubah rasa kopling di jalan datar, dan test jendela di `tests/drivetrain-slope.test.js` ikut berubah.
2. **Snippet shifter.** Jalankan snippet di `HANDOFF.md` §4 dengan shifter terpasang. Masukkan tiap gigi, termasuk R, lalu simpan keluaran Console di `HANDOFF.md` §4. Data ini yang membuka Langkah 1.
3. **Langkah 1: input multi-perangkat dan shifter** (`HANDOFF.md` §6). Kandidat tambahan: rem tangan ke tombol G29, karena sekarang hanya Spasi. Kalau bentuk mapping berubah, naikkan kunci `localStorage` ke `.v2` dan tulis migrasi dari `.v1` (`HANDOFF.md` §3).
4. **Langkah 4: skenario belajar nyetir** (`HANDOFF.md` §6). Ini kerja besar dengan UI, jadi mulai di sesi sendiri dari kartu maksud.
5. **Pertanyaan yang belum dijawab pemilik:** perlukah laporan milestone dan roadmap untuk stakeholder sesudah sprint tanjakan? Kalau ya, bentuknya satu berkas HTML di `docs/stakeholder/` yang tidak di-commit. Contoh dari proyek lain pemilik: `docs/stakeholder/2026-10-31-konex-roadmap.html` di repo konex.

## Cara kerja proyek ini

Di Mac, aturan di bawah dijaga oleh konfigurasi global Claude Code pemilik (`~/.claude`) dan hook-nya. Repo ini tidak punya `CLAUDE.md`, jadi Claude Code di Windows tidak tahu aturan ini kecuali membaca bagian ini.

- Dokumen dan percakapan memakai bahasa Indonesia. Pesan commit dan deskripsi PR memakai bahasa Inggris, lihat `git log`.
- Jangan commit ke `main`. Buat branch `feat/...`, `fix/...`, atau `docs/...`, push, lalu buka PR. Pemilik yang me-merge, Claude tidak pernah me-merge.
- Push, membuka PR, dan menyunting PR terlihat oleh orang lain. Minta persetujuan pemilik dulu.
- Format commit `<type>: <deskripsi>`, dengan type `feat`, `fix`, `docs`, `test`, `refactor`, atau `chore`. Akhiri dengan baris `Co-Authored-By` untuk model yang dipakai.
- Kerja UI, atau kerja yang diperkirakan lebih dari 2 jam, mengikuti alur ini:
  1. Kartu maksud di `docs/superpowers/intents/`, disetujui pemilik.
  2. Spec di `docs/superpowers/specs/`.
  3. Plan di `docs/superpowers/plans/`.
  4. Kontrak di `docs/superpowers/contracts/`. Isinya perilaku MUST, SHOULD, dan NICE, masing-masing dengan langkah Verify, hasil Expected, dan kolom Playwright.
  5. Per task: implementasi dengan TDD (test merah dulu), review oleh penilai terpisah, lalu QA di browser. Satu task selesai sebelum task berikutnya.
  6. QA akhir atas seluruh kontrak.

  Contoh lengkapnya berkas `2026-12-02-tanjakan-*` di `docs/superpowers/`.
- Perubahan layar dimulai dari mockup atau arah desain sebelum kode.
- Review dan QA dikerjakan subagent terpisah dari yang menulis kode.
- "Lulus" hanya diklaim dengan keluaran perintah sebagai bukti.
- Hal yang hanya bisa dicek di hardware dicatat dan ditanyakan ke pemilik, jangan diasumsikan.
- Sesi ditutup dengan handoff di `docs/handoffs/`.

## Yang tertinggal di Mac

- `.superpowers/sdd/`: laporan review, QA, dan probe dari sesi sebelumnya. Folder ini diabaikan git. Isinya bukti pendukung yang tidak dibutuhkan untuk menjalankan kode.
- Memory Claude Code untuk proyek ini.
- Konfigurasi `~/.claude`: agent `tdd-build-agent`, `qa-evaluation-agent`, dan `brief-verify-agent`; skill seperti `clarify-intent` dan `sprint-contract`; hook penjaga; `ccd`; dan Orca. Di Windows semua gerbang ini hanya dijaga disiplin.
- Branch lokal di Mac (`feat/kopling-manual`, `feat/tanjakan`, `fix/npm-test-windows`, `docs/windows-handoff`) sudah di-merge atau akan di-merge. `master` usang. Mac belum punya branch lokal `main`. Kalau kembali ke Mac, jalankan `git fetch origin` lalu `git switch main`.

## Masalah yang diketahui

- Rem tangan hanya bisa lewat Spasi di keyboard, belum bisa dipetakan ke tombol G29.
- `findPad()` di `src/input.js` hanya membaca satu gamepad, jadi shifter mode game controller belum terbaca (`HANDOFF.md` §5 no. 1).
- Jendela setengah kopling di 18% tepat 4 nilai pedal, tanpa margin.
- Tabrakan di gigi 1 dengan kopling dilepas dari sekitar 1300 rpm membuat mesin mati 0,13 sampai 0,25 detik kemudian. Ini realistis, tapi di Langkah 4 satu tabrakan bisa sekaligus tercatat sebagai mesin mati.
- Kopling yang ditekan-lepas penuh tiap frame (30 Hz) di 8% menggeser mobil yang mati mesin 0,26 m ke atas. Keyboard tidak bisa secepat itu. Pedal G29 belum dicek.
- Kosmetik: celah 2 cm di tepi aspal, rumput tanggul memakai grid 1 m, segitiga rumput sebidang y = 0, dan tiang rambu tanpa tabrakan.
- Belum pernah dicoba di hardware (`HANDOFF.md` §4): arah FFB, mapping awal, laporan output tanpa report ID, dan ganti mode untuk PID `0xc294`.
- `npm test` belum pernah dijalankan di Windows sungguhan.

## Cara melanjutkan

1. Clone atau pull `main` di Windows, lalu ikuti "Menyiapkan Windows" dan "Menyambungkan G29".
2. Baca berkas ini, lalu `HANDOFF.md`: §3 peta kode, §4 status verifikasi, dan §6 urutan kerja.
3. Mulai dari "Langkah berikutnya" no. 1.

Prompt pertama yang disarankan untuk Claude Code di Windows:

> Baca `docs/handoffs/2026-12-02-windows-handoff.md`, lalu `HANDOFF.md`. Repo sudah aku clone di Windows. Bantu aku menjalankan `npm test` dan server lokal, lalu menyambungkan G29. Ikuti bagian "Cara kerja proyek ini" di handoff.
