# Handoff: kokpit semi-realistis, penutupan sprint 1

**Tanggal:** 2026-12-05, ditulis 15:50 WIB
**Repo:** `/Users/isana/orca/projects/setengah-kopling` (Mac pemilik)
**Branch:** `feat/kokpit` sudah masuk `main`. PR #12 di-merge pemilik pukul 15:34 WIB sebagai commit `3bad256`: https://github.com/isanaID/setengah-kopling/pull/12. Tag lokal `kokpit-code-complete` ada di `6f6c165`. Handoff ini di-commit di branch lokal `docs/kokpit-handoff` dari `origin/main` dan belum di-push.
**Sesi:** 5, penutup sprint kokpit. Sesi berikutnya memulai **sprint baru**.
**Handoff sebelumnya:** `docs/handoffs/2026-12-05-kokpit-handoff-sesi4.md`.

---

## Status git

```
$ git status --short
(kosong sebelum handoff ini di-commit)
```

`origin/main` ada di `3bad256` (merge PR #12). Branch `feat/kokpit` sudah selesai dipakai; jangan push ke sana lagi. Branch `docs/kokpit-handoff` hanya berisi handoff ini; push atau buka PR-nya hanya kalau pemilik meminta.

## Selesai di sesi ini

- [x] **T8: muka dial, jarum, dan odometer**, commit `5c3aaa2`.
  - Muka speedo dan rpm digambar dengan Canvas dalam km/j saja, tanpa cincin mph (Ruling 26, keputusan pemilik). Jarumnya oranye.
  - Odometer menghitung **jarak yang benar-benar ditempuh** (`movedM` dari `PlayerCarView.sync`), jadi diam saat permainan dijeda.
  - Logika murninya ada di `src/dial-face.js`, dengan 24 test.
- [x] **T9 dokumen**, commit `91564c3`: peta kode HANDOFF.md, tombol X di README, dan langkah uji FPS di Windows.
- [x] **T9 gerbang M14 dan keputusan pemilik**, commit `6f6c165` (Ruling 29):
  - Tone mapping ACES menjadi satu-satunya setelan, dan `?tm` dihapus. Nilai cahaya tidak berubah: `game_light.read()` tetap memberi aces 1.15/1.1/1.6, jadi aset **tidak** perlu dibangun ulang.
  - Label speedo tiap 40 km/j, ditempatkan menurut lebar terukurnya.
  - HUD memakai km/j sebagai bawaan. Nilai `units` yang tersimpan hanya berlaku kalau ada `unitsPicked`, jadi profil lama kembali ke km/j sekali.
  - Tuas langsung di pose gigi saat `setPose` pertama.
- [x] **QA akhir atas seluruh kontrak** (`final-qa.md`), lalu putaran perbaikan 1 (`task-9-review-r1.md`, `task-9-qa-r1.md`):
  - semua perilaku MUST lulus;
  - keterlihatan rambu sama dengan baseline;
  - konsol bersih;
  - `npm test` lulus 490/490.
- [x] **Laporan stakeholder:** `docs/stakeholder/2026-12-05-setengah-kopling-roadmap.html`. Berkas ini lokal dan tidak di-commit (`.git/info/exclude`). Sudah dicek di mode terang 1280, mode gelap 375, tanpa gulir horizontal.

## Belum selesai (menunggu pemilik)

- [ ] **M17, uji FPS di PC Windows (RTX 4050).** Pemilik sedang mengujinya. Langkahnya ada di `HANDOFF.md` §4, bagian "Sprint kokpit semi-realistis". Targetnya ≥ 60 fps selama satu putaran `rb-busy`.
  - PR #12 sudah di-merge sebelum hasil uji ini diketahui. Hasilnya belum dilaporkan ke sesi ini.
  - **Lulus:** `git tag kokpit-complete 3bad256`.
  - **Gagal:** buat branch perbaikan dari `main` dan catat fps terendah. Ulangi sekali dengan bayangan kabin dimatikan untuk mencari penyebabnya. Lalu pangkas segitiga atau ukuran shadow map (Ruling 13).
- [ ] **Uji shifter di hardware** (Langkah 1, `HANDOFF.md` §6) belum dijalankan. Uji ini bisa digabung di sesi Windows yang sama.

## Catatan terbuka yang diketahui

- **Kontrak S2 (SHOULD) gagal:** angka speedo tidak terbaca dari posisi duduk default 1280×720, karena dial hanya sekitar 61 px dan tinggi digitnya sekitar 5 px. Jarum, busur merah, dan angka rpm terbaca. Usulannya angka kecepatan digital di sprint berikutnya. Pemilik belum memutuskan.
- Plafon abu gelap dengan pita ungu samar di tepi depan dibiarkan atas keputusan pemilik di M14.
- Penempatan label dial tidak punya test Node, karena `cockpit-dials.js` mengimpor three.js. Penjaganya pemeriksaan mata dan probe QA (`task-9-qa-r1.md`).
- `src/main.js` 434 baris, di atas plafon 400. Sudah begitu sebelum sprint.
- Pin henti dari aset cluster terlihat sekitar 6° di bawah tanda nol tiap dial besar. Itu bagian 3D dari aset, bukan seni cetak yang tembus.

## Keinginan pemilik untuk nanti (belum dijadwalkan)

- **Mobil sedan setir kanan** (15:43): cari aset sedan gratis (CC0/CC-BY, tanpa merek) yang setirnya di kanan, untuk dipakai sebagai mobil dengan kamera di dalamnya.
  - Generic Sedan ditolak sebagai rangka kokpit (Ruling 14) karena setirnya di kiri, tidak ada pedal, tuasnya matic, cluster-nya buram, ada ikon CarPlay, dan ukurannya 44,8 MB. Setir dan joknya tetap dipakai.
  - Kriteria pencarian: ada pedal kopling (atau bisa ditambah), tuas manual, dan muat di anggaran ≤ 40 MB / ±120 ribu segitiga untuk seluruh kokpit.
  - Hasil pencarian aset sebelumnya: `.superpowers/sdd/2026-12-04-kokpit/assets-search/report.md`.
- **Badan mobil lalu lintas:** masih balok, ada di daftar "nanti" rencana grafis.
- **Angka kecepatan digital** di kokpit (dari S2 di atas).

## Kandidat sprint berikutnya

Pemilik yang memilih. Urutan dari `HANDOFF.md` §6 dan laporan stakeholder:
1. Angka kecepatan digital di kokpit: kecil, menutup S2.
2. Skenario belajar nyetir dan penilaian (Langkah 4): tahap besar berikutnya.
3. Getaran dan umpan balik di setir (Langkah 5).
4. Penyesuaian untuk Indonesia (Langkah 6). Satuan km/j sudah selesai.
5. Grafis lanjutan: sedan setir kanan dan badan mobil lalu lintas.

**Titik awal branch untuk sprint baru:** `main` (sudah memuat kokpit).

## Keputusan penting (ringkas)

Lengkapnya di `.superpowers/sdd/2026-12-04-kokpit/progress.md` (lokal).

| Ruling | Isi |
|---|---|
| 25 | Kalau cahaya di `world-scene.js`, `sky-env.js`, `render-look.js`, atau `render.js` diubah, aset 3c dibangun ulang (warna plafon dihitung dari cahaya itu) |
| 26 | Muka dial Canvas km/j saja, sapuan 240°, odometer berjalan |
| 27 | Bayangan `ClusterGlass` dibiarkan, karena terukur 0 px berubah di dalam dial |
| 28 → 29 | Pemilik: ACES, plafon dibiarkan, label speedo tiap 40, HUD km/j |

## Konteks untuk sesi berikutnya

- **Dokumen proyek:** `HANDOFF.md` (peta kode §3, status §4, roadmap §6), `README.md`.
- **Sprint kokpit:**
  - plan `docs/superpowers/plans/2026-12-04-kokpit.md`;
  - spec `docs/superpowers/specs/2026-12-04-kokpit-design.md`;
  - kontrak `docs/superpowers/contracts/2026-12-04-kokpit-contract.md`;
  - kartu maksud `docs/superpowers/intents/2026-12-04-kokpit-intent.md`.
- **Catatan sprint (lokal, diabaikan git):** `.superpowers/sdd/2026-12-04-kokpit/`. Isinya ledger `progress.md`, brief, verdict, laporan, review, QA, paket gerbang `gate/index.html`, dan probe `probes/*-t7.*` (probe tanpa akhiran sudah usang).
- **Template untuk sprint baru:** `~/.claude/templates/` (plan, spec, sprint contract, handoff). Alur harness lengkap ada di `~/.claude/CLAUDE.md`: clarify-intent, brainstorming, writing-plans, sprint-contract, eksekusi, evaluasi, finishing.

## Proses latar

- Tidak ada server, Blender, atau SolidCraft dari proyek ini yang berjalan. Semua job `sk-*` di `ccd status` STOPPED.
- Tidak ada teammate atau subagent yang terbuka.
- Job `ccd` yang RUNNING milik proyek lain dan **jangan dihentikan**: `dai-api`, `dai-mongo`, `dai-op`, `kdg-be`, `kdg-learning`, `kdg-mongo`, `kdg-op`, `kdg-redis`.

## Cara melanjutkan

```sh
cd /Users/isana/orca/projects/setengah-kopling
git fetch && git status -sb
git log --oneline -1 origin/main             # 3bad256 atau lebih baru
timeout -k 10s 120s npm test </dev/null >/tmp/sk-test.log 2>&1; grep -E '^# (tests|pass|fail)' /tmp/sk-test.log   # 490 lulus
```

1. Tanyakan hasil uji FPS ke pemilik. Kalau lulus, pasang tag `kokpit-complete` di `3bad256`. Kalau gagal, perbaiki dulu sebelum sprint baru.
2. Tanyakan sprint mana yang dipilih (lihat "Kandidat sprint berikutnya"), lalu mulai alur harness dari clarify-intent.

### Menjalankan game di Mac

```sh
ccd start sk-http python3 .superpowers/sdd/2026-12-04-kokpit/probes/serve.py . 8767   # http://localhost:8767/
ccd stop sk-http
```

Matikan cache browser untuk QA (DevTools → Network → Disable cache), karena Chrome bisa memakai modul lama.

### Aturan kerja yang tetap berlaku

- Bicara dengan pemilik dalam bahasa Indonesia. Data pribadi pemilik tidak boleh masuk ke layanan luar.
- Blender GUI di Mac ini milik pemilik. Pakai hanya Blender headless (`-b --factory-startup`).
- Perintah yang tidak instan dibungkus `timeout -k 10s <N>s ...` dengan keluaran ke berkas log. Proses yang tidak pernah exit dijalankan lewat `ccd start`.
- Pembuat dan penilai adalah agen yang berbeda, dan penilai memakai `model: "opus"`. Teammate ditutup dengan `TaskStop` begitu laporannya tersimpan.
- Jangan commit `.mcmat`, `.tcraft`, `*.sc.bak`, `__pycache__/`, atau `docs/stakeholder/`.
