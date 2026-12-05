# Handoff: kokpit semi-realistis, sprint 1 (sesi 2)

**Tanggal:** 2026-12-05, ditulis 08:30 WIB
**Repo:** `/Users/isana/orca/projects/setengah-kopling` (Mac pemilik)
**Branch:** `feat/kokpit`, HEAD `92d8384` sebelum commit handoff ini. Belum di-push, belum ada PR.
**Sesi:** 2 dari kira-kira 4. Sesi berhenti karena limit pemakaian 5 jam (86%), bukan karena macet.
**Handoff sebelumnya:** `docs/handoffs/2026-12-04-kokpit-handoff.md` (sesi 1: T0, T1, T2, sampel).

---

## Status git saat handoff ditulis

```
$ git status --short
?? assets/

$ git diff HEAD --stat
(kosong: tidak ada perubahan berkas yang dilacak)
```

Semua hasil sesi ini ada di `assets/` (belum dilacak) dan di folder catatan lokal
`.superpowers/sdd/2026-12-04-kokpit/` (diabaikan git, tidak pernah di-commit). Belum ada aset kokpit yang di-commit.
Itu disengaja: aset di-commit sekali di task 3c, sesudah rangka (3b) dan perakitan (3c) lolos review.

**Jangan `git add -A` atau `git add assets/`.** Berkas-berkas ini tidak boleh masuk git:

| Berkas | Ukuran | Alasan |
|---|---|---|
| `assets/cockpit/src/materials/dash-plastic.mcmat` | 11,8 MB | `.mcmat` tidak di-commit (Ruling 8) |
| `assets/cockpit/src/materials/wheel-grip.mcmat` | 11,8 MB | sama |
| `assets/cockpit/src/texture/sample-dash.tcraft` | 30,8 MB | `.tcraft` > 10 MB tidak di-commit |
| `assets/cockpit/src/texture/wheel.tcraft` | 37,4 MB | sama |
| `assets/cockpit/src/kokpit.sc.bak` | 0,96 MB | cadangan otomatis SolidCraft |
| `assets/cockpit/src/blender/__pycache__/` | kecil | cache Python |

Di 3c, tambahkan `*.mcmat`, `*.tcraft`, `*.sc.bak`, dan `__pycache__/` ke `.gitignore`, lalu `git add` berkas per berkas.

---

## Selesai

- [x] **T0** baseline tampilan dan probe keterlihatan: commit `3256bcf`, baseline lokal di folder catatan.
- [x] **T1** modul pose murni `src/cockpit-pose.js`: commit `517d29c`.
- [x] **T2** loader, tone mapping, env map, bayangan kabin: commit `a5dc219` dan `92d8384`. Pilihan tone mapping menunggu pemilik di T9 (Ruling 10).
- [x] **Sampel S1–S4** (SolidCraft, MaterialCraft, TextureCraft): hanya lokal. Jalur ini kini cadangan (Ruling 11 dan 13).
- [x] **3a: adaptasi part CC-BY** (setir, tuas dan boot, cluster dan jarum, jok), dibuat dengan Blender headless. Lulus review spec,
  review kualitas, dan QA di game pada putaran 2 dari maksimal 3. **Belum di-commit.** Hasilnya:
  - `assets/cockpit/wheel.glb`, `assets/cockpit/lever.glb`, `assets/cockpit/CREDITS.md`
  - `assets/cockpit/src/parts/{boot,cluster,cluster-needles,seats}.glb` dan `parts.json` (semua ukuran dan posisi, kerangka mobil)
  - skrip `assets/cockpit/src/blender/{adapt_parts,frame,kit,glb_io,sight,part_wheel,part_lever,part_cluster,part_seats,render_previews}.py`
  - total 48.432 segitiga, 9.380.884 byte. Muka dial 90 mm, dial terbaca lewat celah atas setir, dan boot menekuk ikut tuas di 8 gigi tanpa celah.

## Sedang berjalan

- [ ] **3b: rangka kokpit dan tiga pedal di SolidCraft.** Pembuatnya sudah selesai (08:41). **Review belum dijalankan.**
  - **Laporan:** `.superpowers/sdd/2026-12-04-kokpit/task-3b-report.md`. Render untuk mengecek sendiri:
    `.superpowers/sdd/2026-12-04-kokpit/task-3b-shots/r2-*.png`.
  - **Berkas:**
    - `assets/cockpit/src/kokpit.sc` (desain);
    - `assets/cockpit/src/geometry/{shell,pedal-clutch,pedal-brake,pedal-gas}.glb` dan `shell.json`;
    - `assets/cockpit/src/solidcraft/{build_kokpit.py,build.json,export.json,rebuild.sh}`;
    - `assets/cockpit/src/blender/{check_shell,render_shell}.py`.
  - **Build ulang dan cek:** `bash assets/cockpit/src/solidcraft/rebuild.sh && python3 -I assets/cockpit/src/blender/check_shell.py`.
    Dua build menghasilkan keempat glb dengan sha256 yang sama. `kokpit.sc` sendiri berbeda byte antar-run, dan sebabnya
    belum diselidiki.
  - **Klaim pembuat** (belum diperiksa penilai):
    - 9.976 segitiga (shell 7.094 dengan 18 body sesuai daftar brief; pedal 984, 984, dan 914);
    - kedelapan aturan brief lolos;
    - dari mata, keenam jendela gauge dan keempat grup lampu cluster terlihat 100% dengan shell dan setir terpasang;
    - tidak ada tabrakan: jarak terdekat tuas dan boot ke konsol 1,0 mm di 8 gigi, kolom ke selubung putar setir 2,0 mm;
    - pedal: axis (−1, 0, 0), pivot y 0,58 dan z 1,0, x −0,225 (kopling), −0,395 (rem), −0,51 (gas). Bantalannya
      terlihat 100% dari mata menunduk, baik diam maupun diinjak penuh;
    - pilar A 67–69 mm dari mata.

    Probe keterlihatan di game belum dijalankan.
  - **Pelanggaran brief:** `solidcraft-cli --save FILE` mengganti nama FILE lama menjadi FILE.bak. Akibatnya
    `kokpit.sc.bak` tertimpa, dan desain sampel S1 yang asli hilang (tidak ada salinan git). Isi `.bak` sekarang adalah
    S1 yang diputar ulang dari dump 77 langkah. `rebuild.sh` kini menyimpan lewat folder sementara, jadi `.bak` tidak
    tersentuh lagi. Tidak perlu tindakan: S1 memang titik awal yang dilanjutkan.
  - **Yang harus ditimbang di review 3b:**
    1. Kap hanya tampak sebagai pita sekitar 1,5°, karena brief memasukkan `Hood` ke aturan sightline −10,5°. Aturan itu
       tidak ada di spec, plan, maupun kontrak. Asalnya dari brief sampel S1 untuk dasbor dan binnacle, dan memasukkan kap
       adalah tambahan controller. Kap lama mencapai sekitar −7,8°, dan baseline keterlihatan Task 0 diukur dengan kap itu.
       Kemungkinan besar kap boleh dinaikkan kembali ke sekitar −7,8°. Buktikan dengan probe keterlihatan.
    2. Plafon di y 1,70, yaitu 0,48 m di atas mata. Angka itu jauh di atas atap kotak eksterior (sekitar 1,475) dan
       lebih tinggi dari hatchback sungguhan. Plafon setinggi ini dipilih karena aturan cermin ≥ 1,60 dan pinggir atap lama.
    3. Panel pintu masih berupa balok.
    4. Pedal tampak kecil dari mata menunduk, dan rem sebagian tertutup jari-jari bawah setir. Tinggi dan jarak pedal
       hanya berdasar pengetahuan umum agen, tanpa sumber.
  - **Brief:** `.superpowers/sdd/2026-12-04-kokpit/task-3b-brief.md`.

## Belum dimulai

- [ ] **3c: rakit kokpit.** Blender headless menggabungkan geometri 3b dengan part 3a, memberi material CC0 pindai foto,
  lalu menulis `assets/cockpit/cockpit.glb`, tiga `pedal-*.glb`, dan `layout.json` (bentuk spec §7.2). Test aset pindah ke
  `tests/cockpit-assets.test.js` dengan anggaran 40 MB, dan anggaran di kontrak diperbarui. Brief 3c **wajib** memuat butir
  bawaan dari 3a (Ruling 18), sebagai butir pertama:
  1. M1: uji tembus pandang di `part_lever.py:324` juga harus gagal kalau muka terdekat adalah muka belakang.
     Sekarang boot yang terbalik lolos build.
  2. D2: ujung bawah kenop masih terbuka berupa cincin sekitar 1,5 mm. Tutup ujungnya, atau buat `LeverKnob` DoubleSide.
  3. Parser `cockpit-pose.js` mengabaikan komentar `//` dan membandingkan rumus `leverTilt`. Label path pose file
     (`adapt_parts.py:106`) dibetulkan.
  4. `collarClearanceMax` diukur dengan sapuan penuh. Sekarang tercatat 0,97 mm, padahal QA mengukur sampai 1,09 mm.
  5. Lima kalimat salah di `task-3a-report.md` (baris 29, 196, 278, 282, dan klaim soal render Blender) dibetulkan.
  6. `kit.py` (466 baris) dipecah di bawah 400 baris. `render_previews.py` mengambil `GLANCE_DEG` dari `frame.py`.
  7. Sandaran jok ditegakkan ke sekitar 25° dari vertikal, kalau pemilik setuju (lihat keputusan di bawah).
- [ ] **T4** (bersyarat): geser rambu kalau probe keterlihatan turun di bawah baseline karena pilar A baru.
- [ ] **T7** kode kokpit dan wiring (`src/cockpit-model.js` dan kawan-kawan). Termasuk tekukan boot Ruling 16, yang memakai
  `bootBaseY` dan `bootTopY` dari `parts.json` (`bootTopY` sekarang 0,7025, bukan 0,7061). Urutan rotasi tuas yang dipakai QA
  adalah `Euler(fore, 0, −side, 'XYZ')` di sekitar `lever.pivot`.
- [ ] **T8** muka jarum dan jarum. Ada tiga hal yang diputuskan di sini:
  - sudut sapuan diambil dari `parts.json` (250,1° rpm dan 246,5° speedo, sedangkan `DIAL_SWEEP` 240°);
  - satuan muka dial (km/h dari cephei, sementara spec §7.5 meminta cincin mph kecil, dan voltmeter cephei 16–32 V);
  - angka odometer.
- [ ] **T9** integrasi, gerbang pemilik (tone mapping, hapus `?tm`), FPS di Windows RTX 4050, dokumen. Minimap HUD menutup
  sebagian kenop saat menunduk.

Progres sprint: 10 dari 16 task (savvy-progress).

---

## Keputusan pemilik yang belum dijawab (ditanyakan 2026-12-05)

Pratinjau: `.superpowers/sdd/2026-12-04-kokpit/assets-search/pratinjau-3a.png`. Kap biru dan pilar hitam di gambar
itu masih kotak sampel lama yang diganti oleh 3b.

| Keputusan | Pilihan controller (dipakai sebagai bawaan) | Dikerjakan di |
|---|---|---|
| Ukuran cluster | tetap 90 mm. Binnacle 3b dibuat mengikuti kotak cluster, jadi ukuran bisa diubah lalu build ulang | 3b/3c |
| Sandaran jok sedan terlalu rebah | ditegakkan ke sekitar 25° dari vertikal | 3c |
| Jendela odometer kosong (tekstur angka hilang dari sumber) | angka diam, misalnya `045210` | T8 |
| Tone mapping ACES atau Neutral (Ruling 10) | belum dipilih | T9 |

## Keputusan penting sesi ini (lengkapnya di `progress.md`)

- **Ruling 15:** T3, T5, dan T6 (SolidCraft penuh, MaterialCraft, TextureCraft) diganti tiga task berurutan: 3a adaptasi
  part CC-BY, 3b rangka dan pedal SolidCraft, 3c rakit kokpit.
- **Pilihan pemilik (2026-12-05 05:29, "setuju"):**
  - setir dari Generic Sedan dengan rim dihaluskan dan kulit hitam;
  - jok Generic Sedan;
  - cluster cephei dengan lampu peringatan mati;
  - tuas kryoxshade dengan boot kulit.
- **Ruling 16:** boot menekuk di T7. Tiap verteks boot di-lerp dari posisi diam ke posisi pose tuas, dengan bobot
  `smoothstep(bootBaseY, bootTopY, y)`.
- **Ruling 17:** dial wajib terbaca lewat celah atas setir. Cluster boleh diperkecil (muka dial besar 85–110 mm).
  Sightline −10,5° tetap.
- **Ruling 18:** 3a ditutup sesudah putaran 2 tanpa memakai putaran 3. M1 dan D2 serta butir kecil lainnya dibawa ke brief 3c.
- Anggaran (Ruling 13): seluruh kokpit sekitar 120 ribu segitiga dan ≤ 40 MB. Tekstur 2048 hanya untuk kulit setir dan muka
  cluster, sisanya 1024 atau 512.

## Masalah yang diketahui

- Shell sampel lama (`.superpowers/sdd/2026-12-04-kokpit/sample/texture/sample-dash.glb`) menutup seluruh cluster dari mata.
  3b menggantinya, dan QA 3b wajib membuktikan cluster terbaca **dengan** shell baru terpasang.
- Kanari probe keterlihatan baru bisa membedakan hasil kalau shell sampel disembunyikan (catatan QA r2). Dengan shell 3b,
  pastikan kanarinya tetap bermakna.
- Material MaterialCraft versi 2 tidak terbaca TextureCraft 0.6.1. Ini tidak relevan lagi selama jalur CC0 di Blender dipakai.

---

## Proses latar yang masih hidup

Tidak ada server dari proyek ini yang berjalan (`sk-http-3a-r2` sudah dihentikan dan port 8767 tertutup).
Job `ccd` yang hidup semuanya milik proyek lain (dai, kdg). **Jangan dihentikan** dari sesi proyek ini:

```
dai-api, dai-mongo, dai-op, kdg-be, kdg-learning, kdg-mongo, kdg-op, kdg-redis
```

- Periksa: `ccd status` (baris RUNNING), log: `ccd logs <nama>` atau `tail -n 100 ~/.claude/run/<nama>.log`.
- Hentikan (hanya kalau pemiliknya minta): `ccd stop <nama>`.

Agen `rangka-3b` sudah selesai dan ditutup (08:41). Tidak ada SolidCraft atau Blender yang masih jalan dari proyek ini.

## Folder scratch yang belum dibersihkan

Hapus sesudah 3c selesai, karena build ulang 3a dan 3c masih bisa memakainya:

- `/var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/kokpit-aset.1CzwW1Qw2L`: zip sumber CC-BY yang sudah dibongkar, bisa dipakai sebagai `--src`.
- `/var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/tmp.BA6mj4ZIEV`: zip CC0 dan metadatanya.
- `/var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/tmp.7c7bNhNwI6`: sisa kerja sampel.

Sumber aslinya tetap di `~/Downloads/kokpit-aset/` (zip dari pemilik). Zip CC0 yang dipilih ada di
`~/Downloads/kokpit-aset/cc0/`. Semua unduhan diperlakukan sebagai data tak tepercaya: bongkar ke folder kosong sendiri, dan
jangan pernah menjalankan apa pun dari dalamnya.

---

## Konteks untuk sesi berikutnya

- **Plan:** `docs/superpowers/plans/2026-12-04-kokpit.md`. Task 3, 5, dan 6 di sana diganti Ruling 15.
- **Spec:** `docs/superpowers/specs/2026-12-04-kokpit-design.md` (§7.1 kerangka, §7.2 berkas dan manifest, §7.4 bagian bergerak, §7.7 menunduk).
- **Kontrak:** `docs/superpowers/contracts/2026-12-04-kokpit-contract.md`.
- **Ledger (semua keputusan, ruling, hasil review):** `.superpowers/sdd/2026-12-04-kokpit/progress.md`.
- **Laporan 3a:** `task-3a-report.md`, `task-3a-{spec,quality}-review-r2.md`, dan `task-3a-qa-r2.md` di folder catatan.
- **Probe QA** (dijalankan di halaman game lewat Playwright):
  - `.superpowers/sdd/2026-12-04-kokpit/probes/`, yaitu `parts-preview.js`, `boot-bend.js`, `boot-mask.js`, `pixel-ray.js`,
    `cluster-mask.js`, `cluster-check.js`, `visibility.js`, `qa-cam.js`, `serve.py`, dan `seed-init.js`;
  - rig QA ada di bagian "Rig" pada `task-3a-qa-r2.md`.

## Cara melanjutkan

```sh
cd /Users/isana/orca/projects/setengah-kopling
git switch feat/kokpit && git log --oneline -5      # HEAD harus commit handoff ini, di atas 92d8384
git status --short                                   # harus hanya: ?? assets/
npm test                                             # node --test "tests/*.test.js"; harus lulus semua
ls -la .superpowers/sdd/2026-12-04-kokpit/task-3b-report.md assets/cockpit/src/geometry/
```

1. **Review 3b.** Pembuatnya sudah selesai. Jalankan tiga penilai yang terpisah dari pembuatnya, maksimal 3 putaran perbaikan:
   - review spec terhadap brief;
   - review kualitas skrip;
   - QA di game yang berjalan.

   QA memakai server `python3 .superpowers/sdd/2026-12-04-kokpit/probes/serve.py . 8767` dari akar repo, dijalankan sebagai
   proses latar dengan `ccd start sk-http-3b python3 ...` lalu dihentikan dengan `ccd stop sk-http-3b`. Browser 1280×720 dengan
   `probes/seed-init.js` sebagai init script. Cek utamanya:
   - cluster terbaca dengan shell terpasang;
   - probe keterlihatan ≥ baseline (giveWay-1 8/8, gradeSign-8/12/18 15/15, 0 tertutup);
   - boot dan tuas tidak menabrak konsol di 8 gigi;
   - pedal di posisi diam dan injak penuh;
   - bantalan pedal terlihat dari mata menunduk.

   Tulis hasilnya ke `progress.md`.
2. **Tulis brief 3c**, dengan tujuh butir bawaan di atas sebagai butir pertama, lalu kerjakan dan review dengan cara yang sama.
   Sesudah lolos, commit aset secara selektif (lihat tabel "jangan di-commit").
3. **T4 (bersyarat), T7, T8, T9** sesuai plan.
4. Sesudah sprint selesai, tanyakan pemilik apakah perlu laporan milestone untuk stakeholder.

### Perintah build ulang 3a (Blender headless, kira-kira 8 detik)

```sh
CC0=$(mktemp -d); for z in ~/Downloads/kokpit-aset/cc0/*.zip; do d="$CC0/$(basename "$z" .zip)"; mkdir -p "$d" && unzip -q "$z" -d "$d"; done
timeout -k 10s 300s /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
  --python assets/cockpit/src/blender/adapt_parts.py -- \
  --src /var/folders/wy/gbrbkwms0t3bph82h51vlzqr0000gn/T/kokpit-aset.1CzwW1Qw2L --cc0 "$CC0" --out "$(mktemp -d)" \
  </dev/null >/tmp/adapt-3a.log 2>&1; echo exit $?; tail -n 20 /tmp/adapt-3a.log
```

Arahkan `--out` ke `assets/cockpit` hanya kalau memang ingin menimpa hasil 3a. Dua build dari input yang sama menghasilkan
berkas yang identik byte demi byte. Skrip membaca `src/cockpit-pose.js` sendiri, dan build gagal kalau konstanta tuas berbeda.

### Aturan kerja yang tetap berlaku

- Bicara dengan pemilik dalam bahasa Indonesia. Data pribadi pemilik tidak boleh masuk ke permintaan ke layanan luar.
- Blender GUI di Mac ini milik pemilik. Pakai hanya Blender headless (`-b --factory-startup`).
- Perintah yang tidak instan dibungkus `timeout -k 10s <N>s ...`, dengan keluaran ke berkas log. Proses yang tidak pernah exit
  dijalankan lewat `ccd start`.
- Pembuat aset dan penilai adalah agen yang berbeda. Penilai tidak menyunting berkas yang ia nilai.
- Jangan commit `.mcmat`, `.tcraft` > 10 MB, `*.sc.bak`, dan `__pycache__/`. Jangan `git add -A` selama `assets/` belum dilacak.
