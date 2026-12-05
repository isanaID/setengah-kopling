# Handoff: kokpit semi-realistis, sprint 1 (sesi 3)

**Tanggal:** 2026-12-05, ditulis 11:25 WIB
**Repo:** `/Users/isana/orca/projects/setengah-kopling` (Mac pemilik)
**Branch:** `feat/kokpit`, HEAD `c82b7e7` sebelum commit handoff ini. Belum di-push, belum ada PR.
**Sesi:** 3 dari kira-kira 5. Sesi berhenti karena limit pemakaian 5 jam (84%), bukan karena macet.
**Handoff sebelumnya:** `docs/handoffs/2026-12-05-kokpit-handoff.md` (sesi 2: 3a selesai, 3b dibangun).

---

## Status git saat handoff ditulis

```
$ git status --short
?? assets/

$ git diff HEAD --stat
(kosong: tidak ada perubahan pada berkas yang dilacak)
```

Semua hasil sprint sejak T2 ada di `assets/` (belum dilacak) dan di folder catatan lokal
`.superpowers/sdd/2026-12-04-kokpit/` (diabaikan git, tidak pernah di-commit). Belum ada aset kokpit yang di-commit.
Aset di-commit sekali, sesudah review 3c lolos (langkah 2 di "Cara melanjutkan").

**Jangan `git add -A` atau `git add assets/`.** Berkas berikut tidak boleh masuk git:

| Berkas | Ukuran | Alasan |
|---|---|---|
| `assets/cockpit/src/materials/*.mcmat` (2 berkas) | 23 MB total | `.mcmat` tidak di-commit (Ruling 8) |
| `assets/cockpit/src/texture/*.tcraft` (2 berkas) | 65 MB total | `.tcraft` > 10 MB tidak di-commit |
| `assets/cockpit/src/kokpit.sc.bak` | ±0,47 MB | cadangan; isinya desain sampel S1 hasil replay, bukan yang asli |
| `__pycache__/` di mana pun | kecil | cache Python (saat handoff ditulis tidak ada) |

---

## Selesai

- [x] **T0** baseline dan probe keterlihatan: commit `3256bcf`.
- [x] **T1** modul pose murni `src/cockpit-pose.js`: commit `517d29c`.
- [x] **T2** loader, tone mapping, env map, bayangan kabin: commit `a5dc219` dan `92d8384`.
- [x] **3a** adaptasi part CC-BY (setir, tuas dan boot, cluster, jok): lolos review di sesi 2. Belum di-commit.
- [x] **3b** rangka kokpit dan tiga pedal (SolidCraft). Lolos sesi ini sesudah 1 putaran perbaikan dari maksimal 3 (Ruling 22). Belum di-commit.
  - Putaran 0: review spec dan QA FAIL karena kantong boot persegi menyisakan alur gelap 6–45 mm di sekeliling boot.
    Review kualitas menemukan `check_shell.py` tidak pernah exit non-zero.
  - Fix 1 (brief `task-3b-fix-1.md`):
    - kantong boot sekarang ditelusuri dari kaki boot, dengan celah 1,19–1,78 mm;
    - `gates.py` membuat build exit 1 dan menulis `checksFailed`;
    - tiap pedal punya bagian `…Pad` (`rubber`) dan `…Arm` (`metal`);
    - rebuild bersifat all-or-nothing;
    - konstanta pose dicek terhadap `src/cockpit-pose.js` lewat `pose_js.py`.
  - Putaran 1: review spec, review kualitas, dan QA di game (Playwright) semuanya PASS. 12.222 segitiga.
  - Berkas:
    - `assets/cockpit/src/kokpit.sc`;
    - `assets/cockpit/src/geometry/{shell,pedal-clutch,pedal-brake,pedal-gas}.glb`, `shell.json`, `boot-outline.json`;
    - `assets/cockpit/src/solidcraft/{build_kokpit.py,kokpit_params.py,sc_script.py,rebuild.sh,build.json,export.json,s1-sample.json}`;
    - `assets/cockpit/src/blender/{check_shell,gates,shell_checks,shell_geom,pedal_checks,boot_seat,boot_outline,pose_js,render_shell}.py`.

## Sedang berjalan

- [ ] **3c: rakit kokpit.** Pembuatnya selesai (11:18). **Review belum dijalankan**, karena limit-guard melarang memulai pekerjaan baru.
  - **Brief:** `.superpowers/sdd/2026-12-04-kokpit/task-3c-brief.md`. **Laporan:** `task-3c-report.md`.
    **Render:** `task-3c-shots/01..09`. Shot 08 dan 09 dirender dengan Cycles memakai cahaya ambien game saja; itu yang paling dekat dengan warna di game.
  - **Klaim pembuat** (anak tangga 4, belum diperiksa penilai):
    - Butir bawaan 1–9 dan 8a–8c selesai:
      - uji tembus pandang kini gagal juga pada muka belakang;
      - ujung kenop ditutup cap;
      - pembaca pose melewati komentar dan membandingkan rumus `leverTilt`;
      - collar diukur dengan sapuan penuh, 0,91–1,09 mm;
      - `kit.py` 361 baris;
      - sandaran jok 30,6° → 25,2°;
      - filter `sight.py` dibetulkan;
      - gerbang kursi boot gagal kalau lantai kantong tidak ditemukan;
      - `LeverShaft` dan rumah `Cluster` diberi UV dan tekstur.
    - Rebuild 3a ke `assets/cockpit`:
      - `wheel.glb`, `boot.glb`, dan `cluster-needles.glb` sha256-nya tetap;
      - `lever.glb`, `cluster.glb`, `seats.glb`, dan `parts.json` berubah sesuai butir;
      - `check_shell` masih lulus.
    - Hasil assembly (dua build byte-identik):
      - `cockpit.glb`: 40.924 segitiga, 6.188.540 B;
      - pedal: 984, 984, dan 910 segitiga, masing-masing ±650 KB;
      - total enam glb ditambah `layout.json`: 57.126 dari 120.000 segitiga dan 14.233.179 dari 41.943.040 B;
      - `layout.json` lolos `validateLayout`, dan ditambah `parts.lever.boot {node: "GearBoot", baseY, topY}` untuk T7.
  - **Berkas baru 3c:**
    - `assets/cockpit/{cockpit.glb,pedal-clutch.glb,pedal-brake.glb,pedal-gas.glb,layout.json}`, dan `CREDITS.md` diperbarui;
    - `assets/cockpit/src/assemble.json`;
    - `assets/cockpit/src/blender/{assemble,assemble_scene,assemble_checks,layout,render_assembled,kit_tex,cluster_dress,lever_checks}.py`.
  - **Yang harus ditimbang di review 3c:**
    1. Plafon tampak abu sedang, bukan abu terang seperti di brief. Tepi miring sun visor agak lavender (controller melihat shot 08). Pembuat menduga
       permukaan yang menghadap bawah kurang cahaya di model cahaya game, dan bahwa memperbaikinya butuh cahaya di T7/T8.
       Buktikan di game, karena render EEVEE terlalu biru di permukaan menghadap bawah.
    2. Karet bantalan dicerahkan 8× dan karpet diberi tint 0,05 supaya bantalan terlihat. Akibatnya bantalan tampak biru-abu terang, bukan hitam.
    3. Lompatan tekstur kecil di pilar A dan sudut dasbor belum diperiksa. Sambungan body yang bertumpuk perlu dicek z-fighting (Ruling 19).
    4. Kap dan kaca spion memakai gambar putih bernama `cluster-glass-white`. Drum dan cincin cluster lebih gelap dari sebelumnya.
    5. Kontrak M1: semua mesh kecuali muka jarum dan jarum harus punya `material.map`. Kontrak M13: interior abu gelap, jok gelap, kap biru `0x2b5fae`.

## Belum dimulai

- [ ] **T4** (bersyarat): geser rambu kalau probe keterlihatan turun. Sampai 3b r1 probe sama dengan baseline, jadi kemungkinan besar tidak perlu.
- [ ] **T7** kode kokpit dan wiring (`src/cockpit-model.js`, `car-mesh.js`, `render.js`, `main.js`).
  - Muat `layout.json` dan keenam glb.
  - Tekukan boot (Ruling 16) memakai `layout.parts.lever.boot`.
  - Urutan rotasi tuas `Euler(fore, 0, −side, 'XYZ')` di sekitar `lever.pivot`.
  - `envMap` dipasang di kode. Cahaya plafon mungkin perlu disetel di sini.
- [ ] **T8** muka jarum dan jarum. Tiga hal diputuskan di sini:
  - sapuan dari `layout.json` `dials` (250,1° rpm, 246,5° speedo, sementara `DIAL_SWEEP` 240°);
  - satuan muka dial (cephei km/h, sementara spec §7.5 meminta cincin mph kecil);
  - angka odometer.

  `src/parts/cluster-needles.glb` sengaja tidak dirakit.
- [ ] **T9** integrasi, gerbang pemilik (tone mapping, hapus `?tm`), FPS di Windows RTX 4050, dokumen. Minimap HUD menutup 65,5% kenop di gigi 2.

Progres sprint: 11 dari 16 task (3b dihitung selesai).

---

## Keputusan pemilik yang belum dijawab

Semua memakai pilihan bawaan controller sampai pemilik menjawab:

| Keputusan | Pilihan bawaan | Cara mengubah |
|---|---|---|
| Kap hanya pita sekitar 1,5° (14 px). Kap lama sampai −7,8°; menaikkannya butuh cowl ikut naik (QA 3b r0 shot `08-*`) | tetap | parameter `HOOD_*` di `kokpit_params.py`, lalu `rebuild.sh` dan probe ulang |
| Plafon y 1,70, sekitar 0,2 m lebih tinggi dari hatchback nyata | tetap | aturan cermin ≥ 1,60 harus dilonggarkan; `ROOF_Y`, `PIL_Y1`, dan visor ikut |
| Sandaran jok | ditegakkan ke 25° (sudah di 3c) | `part_seats.py` |
| Ukuran cluster | 90 mm | `frame.py`, build ulang 3a lalu 3b |
| Odometer kosong | angka diam | T8 |
| Tone mapping ACES atau Neutral | belum dipilih | T9 |

## Keputusan penting sesi ini (lengkapnya di `progress.md`)

- **Ruling 19:** body shell yang bertumpuk (Dash–Binnacle, Dash–SteeringColumn, pilar–Headliner) diterima. Aturan "hindari tumpukan"
  berasal dari pelajaran bake AO s1, yang tidak berlaku di jalur CC0. QA 3c memeriksa z-fighting.
- **Ruling 20:** `Hood` dikeluarkan dari gerbang −10,5°; nilainya hanya dilaporkan. Aturan itu tidak punya sumber di spec, plan, maupun kontrak, dan memasukkan kap
  ke aturan itu adalah kesalahan brief controller. Gerbang pandangan jalan adalah probe keterlihatan Task 0.
- **Ruling 21:** pojok dasbor sisi penumpang −9,3° elevasi sejati (−10,09° saat menoleh +63°) diterima, karena probe keterlihatan sama dengan baseline.
- **Ruling 22:** 3b ditutup sesudah putaran 1. Sisa Minor dibawa ke brief 3c (butir 8a–8c) atau ditunda: parameter `BOOT_X0/X1/Z0/Z1`
  yang mati di `kokpit_params.py:26-29` dihapus saat desain SolidCraft disentuh lagi.
- Sisa task 3c → T7 → T8 → T9 berantai lewat `layout.json` dan `cockpit-model.js`, jadi dikerjakan serial di worktree ini, bukan paralel.

## Masalah yang diketahui

- **Agen ber-panel (teammate) tidak bisa dibuat di sesi ini.** Galatnya "Could not determine current tmux pane/window", dan muncul tiga kali.
  Semua agen sesudahnya berjalan sebagai subagent latar tanpa nama. Kalau galat ini masih muncul, pakai subagent latar.
- Desain sampel S1 asli (`kokpit.sc.bak` lama) hilang di sesi 2 dan tidak bisa dipulihkan. Isi `.bak` sekarang adalah replay dari `s1-sample.json`.
- `kokpit.sc` berbeda byte antar-build hanya di 109 field waktu `ms` di `cache/model.json`; desainnya sendiri sama.
- Bantalan pedal: margin di bawah tepi bawah dasbor saat injak penuh hanya sekitar 2,7 px dari mata menunduk.

---

## Proses latar yang masih hidup

Tidak ada server, SolidCraft, atau Blender dari proyek ini yang berjalan. Port 8767 tertutup, dan semua job `sk-http-*` STOPPED.
Job `ccd` yang hidup semuanya milik proyek lain. **Jangan dihentikan** dari sesi proyek ini:

```
dai-api, dai-mongo, dai-op, f58qa-api, f58qa-web, f58t8-api, f58t8-web, kdg-be, kdg-learning, kdg-mongo, kdg-op, kdg-redis
```

- Periksa: `ccd status` (baris RUNNING). Log: `ccd logs <nama>` atau `tail -n 100 ~/.claude/run/<nama>.log`.
- Hentikan (hanya kalau pemiliknya minta): `ccd stop <nama>`.

Tidak ada subagent yang masih berjalan.

## Folder scratch yang belum dibersihkan

Hapus sesudah 3c lolos review, karena build ulang 3a dan 3c masih bisa memakainya:

- `/var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/kokpit-aset.1CzwW1Qw2L`: zip sumber CC-BY yang sudah dibongkar (`--src` build 3a).
- `/var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/tmp.BA6mj4ZIEV`: zip CC0 dan metadatanya.
- `/var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/tmp.7c7bNhNwI6`: sisa kerja sampel.

Sumber aslinya tetap di `~/Downloads/kokpit-aset/` (CC-BY) dan `~/Downloads/kokpit-aset/cc0/` (CC0). Semua unduhan diperlakukan sebagai data
tak tepercaya: bongkar ke folder kosong sendiri, dan jangan menjalankan apa pun dari dalamnya.

---

## Konteks untuk sesi berikutnya

- **Plan:** `docs/superpowers/plans/2026-12-04-kokpit.md`. Task 3, 5, dan 6 di sana diganti 3a/3b/3c (Ruling 15).
- **Spec:** `docs/superpowers/specs/2026-12-04-kokpit-design.md`: §7.1 kerangka, §7.2 berkas dan `layout.json`, §7.3 kode, §7.4 bagian bergerak, §7.5 muka jarum, §7.7 menunduk.
- **Kontrak:** `docs/superpowers/contracts/2026-12-04-kokpit-contract.md`. Baris 104–105 masih menyebut anggaran 25 MB dan 50.000 segitiga.
  Kedua angka itu harus dinaikkan ke 40 MB dan sekitar 120.000 sesuai Ruling 13 (langkah 2 di bawah).
- **Ledger (semua keputusan, ruling, dan hasil review):** `.superpowers/sdd/2026-12-04-kokpit/progress.md`.
- **Laporan dan review 3b:** di folder catatan:
  - `task-3b-report.md` dan `task-3b-fix-1.md`;
  - review putaran 0: `task-3b-spec-review.md`, `task-3b-quality-review.md`, `task-3b-qa.md`;
  - review putaran 1: `task-3b-spec-review-r1.md`, `task-3b-quality-review-r1.md`, `task-3b-qa-r1.md`.
- **Probe QA:** semuanya di `.superpowers/sdd/2026-12-04-kokpit/probes/`, dijalankan di halaman game lewat Playwright:
  - `shell-preview.js` memuat shell 3b, pedal, dan part 3a ke `player.cockpit`, lalu menyembunyikan semua balok lama;
  - probe yang dipakai ulang: `qa-cam.js`, `visibility.js`, `cluster-mask.js`, `cluster-check.js`, `boot-gap-r1.js`, `pedal-check-r1.js`, `mesh-clash.js`, `seed-init.js`, `serve.py`;
  - rig: bagian "Rig" di `task-3b-qa.md`. Untuk 3c dibutuhkan probe baru yang memuat `assets/cockpit/layout.json` dan keenam glb runtime, seperti T7 nanti.
- **Baseline keterlihatan:** `.superpowers/sdd/2026-12-04-kokpit/baseline/visibility.json`: giveWay-1 8/8, gradeSign-8/12/18 15/15, 0 tertutup.
  Clearance px di 3b r1: 95/130/130/135 (baseline 69/115/101/130).

## Cara melanjutkan

```sh
cd /Users/isana/orca/projects/setengah-kopling
git switch feat/kokpit && git log --oneline -3      # HEAD harus commit handoff ini, di atas c82b7e7
git status --short                                   # harus hanya: ?? assets/
npm test                                             # node --test "tests/*.test.js"; 445 lulus di awal sesi 3
ls -la assets/cockpit/ .superpowers/sdd/2026-12-04-kokpit/task-3c-report.md
```

1. **Review 3c.** Jalankan tiga penilai yang terpisah dari pembuatnya (model setara Opus, bukan Sonnet), maksimal 3 putaran perbaikan.
   Tiap prompt penilai memuat `~/.claude/skills/tangga-kepastian/reviewer-addendum.md`.
   - **Review spec terhadap `task-3c-brief.md`.** Ukur sendiri di glb:
     - nama node dan box (kerangka mobil, tanpa transformasi akar);
     - `material.map` di semua mesh kecuali `ClusterFace`;
     - ukuran tekstur;
     - nilai `layout.json` dibandingkan `parts.json` dan `shell.json`;
     - anggaran;
     - rebuild byte-identik di salinan `mktemp -d`;
     - butir bawaan 1–9 dan 8a–8c.
   - **Review kualitas skrip.** Periksa `assemble*.py`, `layout.py`, `kit_tex.py`, `cluster_dress.py`, `lever_checks.py`, serta perubahan di `part_lever.py`, `pose_js.py`, `sight.py`, `boot_seat.py`, dan `gates.py`.
     Jalankan ≤ 3 mutasi sendiri. Semua berkas harus di bawah 400 baris.
   - **QA di game yang berjalan.**
     - Jalankan server: `ccd start sk-http-3c python3 .superpowers/sdd/2026-12-04-kokpit/probes/serve.py . 8767` dari akar repo. Hentikan di akhir dengan `ccd stop sk-http-3c`.
     - Browser Playwright 1280×720 dengan `probes/seed-init.js` sebagai init script.
     - Tulis probe baru yang memuat `layout.json` dan keenam glb runtime dengan engsel di `pivot`/`axis`, memasang `envMap = window.__sim.view.env` di tiap material, dan menyembunyikan semua balok lama.
     - Cek:
       - 0 page error;
       - kontrak M1 (`material.map` di semua mesh kecuali muka jarum dan jarum, tidak ada `BoxGeometry`);
       - warna M13 di bawah cahaya game, terutama plafon dan visor;
       - z-fighting di sambungan;
       - cluster terbaca;
       - visibilitas ≥ baseline dengan kanari, lurus dan Z/C;
       - kursi boot dan tuas di 8 gigi, termasuk tutup kenop;
       - pedal diam dan injak, bantalan terlihat dari mata menunduk;
       - jok tegak 25°;
       - skala tekstur di dasbor dan panel pintu.

   Tulis hasilnya dan sintesis temuan (ember Tindak, Pertimbangkan, Dicatat, Ditolak) ke `progress.md`.
2. **Sesudah 3c lolos:**
   - Pindahkan `.superpowers/sdd/2026-12-04-kokpit/staged/cockpit-assets.test.js` ke `tests/cockpit-assets.test.js` dan ubah `BUDGET_BYTES` ke `40 * 1024 * 1024` (Ruling 13).
     Jalankan `node --test tests/cockpit-assets.test.js`.
   - Perbarui anggaran di kontrak (baris 104–105) ke 40 MB dan sekitar 120.000 segitiga.
   - Tambahkan ke `.gitignore`: `*.mcmat`, `*.tcraft`, `*.sc.bak`, dan `__pycache__/`.
   - `git add` **berkas per berkas**:
     - runtime: `assets/cockpit/{cockpit,wheel,lever,pedal-clutch,pedal-brake,pedal-gas}.glb`, `layout.json`, `CREDITS.md`;
     - `assets/cockpit/src/{kokpit.sc,assemble.json}`;
     - `assets/cockpit/src/geometry/*`, `assets/cockpit/src/parts/*`, `assets/cockpit/src/solidcraft/*`, `assets/cockpit/src/blender/*.py`;
     - `tests/cockpit-assets.test.js`, kontrak, dan `.gitignore`.

     Periksa `git status --short` sebelum commit.
   - Pesan commit misalnya `feat: cockpit assets assembled from CC-BY parts, SolidCraft shell and CC0 materials`.
3. **T7, lalu T8, lalu T9**, sesuai plan. T4 hanya kalau probe turun di bawah baseline.
4. Sesudah sprint selesai, tanyakan pemilik apakah perlu laporan milestone untuk stakeholder.

### Perintah build ulang

Semua perintah dijalankan dari akar repo, dengan keluaran ke log.

**3a, adaptasi part (Blender headless, ±10 s).** Menimpa hasil 3a hanya kalau `--out` diarahkan ke `assets/cockpit`:

```sh
CC0=$(mktemp -d); for z in ~/Downloads/kokpit-aset/cc0/*.zip; do d="$CC0/$(basename "$z" .zip)"; mkdir -p "$d" && unzip -q "$z" -d "$d"; done
cp -R ~/Downloads/kokpit-aset/cc0/rubber_tiles_1k "$CC0/"
timeout -k 10s 300s /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
  --python assets/cockpit/src/blender/adapt_parts.py -- \
  --src /var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/kokpit-aset.1CzwW1Qw2L --cc0 "$CC0" --out "$(mktemp -d)" \
  </dev/null >/tmp/adapt-3a.log 2>&1; echo exit $?; tail -n 20 /tmp/adapt-3a.log
```

**3b, rangka dan pedal (SolidCraft headless).** Build dan cek dilakukan di folder sementara, lalu hasilnya disalin hanya kalau semua cek lolos.
Build exit 1 kalau ada aturan yang gagal:

```sh
timeout -k 10s 600s bash assets/cockpit/src/solidcraft/rebuild.sh </dev/null >/tmp/rebuild-3b.log 2>&1; echo exit $?; tail -n 20 /tmp/rebuild-3b.log
```

**3c, perakitan (Blender headless).** Membaca keluaran 3a dan 3b, lalu menulis berkas runtime di `assets/cockpit/`:

```sh
timeout -k 10s 600s /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
  --python assets/cockpit/src/blender/assemble.py -- --cc0 "$CC0" </dev/null >/tmp/assemble-3c.log 2>&1; echo exit $?; tail -n 20 /tmp/assemble-3c.log
```

Kalau ragu soal argumen, lihat `task-3c-report.md` (bagian "Rebuild command") dan `assets/cockpit/src/assemble.json` field `rebuild`.

### Aturan kerja yang tetap berlaku

- Bicara dengan pemilik dalam bahasa Indonesia. Data pribadi pemilik tidak boleh masuk ke permintaan ke layanan luar.
- Blender GUI di Mac ini milik pemilik. Pakai hanya Blender headless (`-b --factory-startup`), jangan menyentuh Blender yang sedang terbuka.
- Perintah yang tidak instan dibungkus `timeout -k 10s <N>s ...`, dengan keluaran ke berkas log. Proses yang tidak pernah exit dijalankan lewat `ccd start`.
- Pembuat aset dan penilai adalah agen yang berbeda. Penilai tidak menyunting berkas yang ia nilai. Agen pembuat aset memakai model Fable,
  penilai memakai model Opus.
- Jangan commit `.mcmat`, `.tcraft` > 10 MB, `*.sc.bak`, dan `__pycache__/`. Jangan `git add -A` selama `assets/` belum dilacak.
