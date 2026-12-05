# Handoff: kokpit semi-realistis, sprint 1 (sesi 4)

**Tanggal:** 2026-12-05, ditulis 13:40 WIB
**Repo:** `/Users/isana/orca/projects/setengah-kopling` (Mac pemilik)
**Branch:** `feat/kokpit`. HEAD sebelum commit handoff ini adalah `b52924b`. Belum di-push, belum ada PR.
**Sesi:** 4 dari kira-kira 5–6. Sesi berhenti karena limit pemakaian 5 jam mencapai 80%, bukan karena ada yang macet.
**Handoff sebelumnya:** `docs/handoffs/2026-12-05-kokpit-handoff-sesi3.md`.

---

## Status git saat handoff ditulis

```
$ git status --short
(kosong)

$ git diff HEAD --stat
(kosong)
```

Tidak ada perubahan yang belum di-commit. Berkas berikut diabaikan git lewat `.gitignore` (sejak `1d308ab`) dan memang tidak boleh masuk git:
- `assets/cockpit/src/kokpit.sc.bak`;
- `assets/cockpit/src/materials/*.mcmat`;
- `assets/cockpit/src/texture/*.tcraft`;
- `__pycache__/`.

Folder catatan sprint `.superpowers/sdd/2026-12-04-kokpit/` juga diabaikan git, lewat `.superpowers/sdd/.gitignore`. Isinya ledger, brief, laporan, probe QA, dan screenshot. Folder itu ada di disk Mac ini saja.

## Selesai

- [x] **T0** baseline: `3256bcf`.
- [x] **T1** `src/cockpit-pose.js`: `517d29c`.
- [x] **T2** loader, tone mapping, env map, bayangan: `a5dc219`, `92d8384`.
- [x] **3a / 3b / 3c**, yaitu aset kokpit (part CC-BY, rangka SolidCraft, perakitan): `1d308ab`.
  - Isi commit: enam glb runtime, `layout.json`, `CREDITS.md`, sumber, skrip build, `tests/cockpit-assets.test.js` dengan batas 40 MiB, kontrak M16 yang diubah ke 40 MB dan 120.000 segitiga, dan `.gitignore`.
  - Riwayat review 3c:
    - Putaran 0: QA gagal di kap pucat dan pita ungu di visor.
    - Fix 1: visor diberi material sendiri `SunVisorEdge`, `roughnessFactor` dibatasi ≤ 1, build mengecek volume bertanda (menangkap bagian terbalik luar-dalam), dan angka cahaya dibaca dari berkas game lewat `game_light.py`.
    - Putaran 1: ketiga penilai lolos.
  - Hasil: 57.126 segitiga dan 14,6 MB.
- [x] **T7** kode kokpit dan wiring: `b52924b`.
  - Berkas baru: `src/cockpit-model.js` (memuat, engsel, env map, bayangan, tekukan boot, `dialAngles`) dan `src/cockpit-rig.js` (fungsi murni tanpa three.js, dites di Node).
  - `src/car-mesh.js`: kokpit balok lama dihapus.
  - `src/render.js`: `ready`, lalu `render(car, traffic, { look, down, pedals, dt })` dengan kamera berurutan `YXZ`.
  - `src/main.js`: hanya wiring, 428 → 431 baris.
  - `index.html`: teks tombol ditambah ", X menunduk".
  - Ketiga review lolos tanpa temuan penting. QA 12/12 di game.
  - Kap: `HOOD_ENV_INTENSITY` 0,2 memberi ΔE00 0,79 dari `0x2b5fae` (target ≤ 8).
  - `npm test` 469/469 lulus.
- T4 (bersyarat, geser rambu): **tidak dibutuhkan**. Visibilitas rambu sama dengan baseline di 3b, 3c, dan T7.

Progres sprint di bar: 13 dari 16.

## Belum dimulai

- [ ] **T8: muka jarum dan jarum.** Plan: `docs/superpowers/plans/2026-12-04-kokpit.md` baris 298 ("Task 8"). Spec §7.5. Yang harus diputuskan di brief T8:
  1. **Sapuan dial.**
     - `DIAL_SWEEP` di `src/cockpit-pose.js:10` adalah 240°. `layout.json` memberi `sweepDeg` 246,5 (speedo) dan 250,12 (rpm), dengan `zeroMarkDeg` 236,88 dan 235,25.
     - Plan T8 menyuruh menggambar muka Canvas baru dengan sapuan 240°, padahal `cockpit.glb` sudah punya muka bercetak di node `ClusterFaces` (cephei, km/h 0–200, tanpa cincin mph).
     - Pilihannya: jarum mengikuti muka bercetak (pakai `layout.dials.*` sweep/zeroMark), atau ganti muka dengan Canvas sesuai spec.
     - Lihat verdict T7 KLAIM 11 dan 32 di `.superpowers/sdd/2026-12-04-kokpit/task-7-verdict.md`.
  2. **Satuan muka dial.** Spec meminta cincin mph kecil, sedangkan muka cephei hanya km/h.
  3. **Angka odometer.** Default controller: angka diam.
  4. **Kaitan di kode.** `cockpit-model.js` sudah menyimpan sudut mentah di `model.dialAngles`, dan `src/parts/cluster-needles.glb` (aset 3a) belum dirakit.
  5. **Bayangan kaca cluster.** Bayangan dari `ClusterGlass` (15% opak) ikut penuh, karena `castShadow` dipasang di semua mesh. QA T8 harus melihat muka dial di bawah matahari, lalu controller memutuskan apakah kaca dikecualikan.
- [ ] **T9: integrasi, gerbang pemilik, FPS, dokumen.** Plan baris 326.
  - Gerbang M14: pemilik memilih tone mapping ACES atau Neutral, lalu `?tm` dihapus. Bawa screenshot plafon (abu gelap, sRGB ±(49,50,54)) dan pita ungu samar di tepi depan plafon (Ruling 25). Kalau pemilik minta plafon lebih terang, cahaya kabin diubah dan aset 3c dibangun ulang (lihat "Perintah build ulang").
  - M17: FPS ≥ 60 di Windows RTX 4050, oleh pemilik.
  - `HANDOFF.md` dan `README.md:18`: tombol X belum disebut.
  - Minimap HUD menutup 65,5% kenop di gigi 2.
  - Toast galat muat menutup ujung judul menu selama 5 detik. Minor.
- Sesudah sprint selesai, tanyakan pemilik apakah perlu laporan milestone untuk stakeholder (aturan proyek).

## Keputusan penting sesi ini

Lengkapnya di `.superpowers/sdd/2026-12-04-kokpit/progress.md`.

- **Ruling 23:** kap pucat karena env map, bukan karena aset. Diperbaiki di kode T7 lewat `envMapIntensity` khusus `HoodPaint`.
- **Ruling 24:** 3c selesai sesudah fix round 1. Minor skrip build ikut rebuild 3c berikutnya:
  - potongan terbalik di dalam mesh terbuka;
  - pesan `/*` di `pose_js.py:59` menyebut berkas yang salah;
  - `--out` yang belum ada membuat build crash di `assemble.py:172`.
- **Ruling 25:** T7 tidak mengubah cahaya dunia maupun `envMapIntensity` selain kap. Alasannya, tint plafon di aset dihitung dari nilai cahaya itu (`assets/cockpit/src/blender/game_light.py`), dan pembaca itu tidak melihat lampu baru atau `render.js`. Plafon gelap dan pita tepi depan plafon dibawa ke gerbang M14.
  - **Aturan untuk siapa pun:** kalau cahaya di `src/world-scene.js`, `src/sky-env.js`, `src/render-look.js`, atau `src/render.js` diubah atau ditambah, jalankan ulang build 3c dan ukur warna plafon dan visor di game.
- Sisa task serial, tidak paralel, karena T8 dan T9 menyentuh `src/cockpit-model.js` dan `src/render.js`.

## Keputusan pemilik yang belum dijawab

Semua memakai pilihan default controller sampai pemilik menjawab:

| Keputusan | Default | Cara mengubah |
|---|---|---|
| Kap hanya pita ±1,5° | tetap | `HOOD_*` di `assets/cockpit/src/solidcraft/kokpit_params.py`, lalu `rebuild.sh`, build 3c, dan probe ulang |
| Plafon y 1,70, ±0,2 m lebih tinggi dari hatchback nyata | tetap | `ROOF_Y`, `PIL_Y1`, visor; aturan cermin ≥ 1,60 dilonggarkan |
| Plafon abu gelap dan pita ungu tepi depan | dibawa ke M14 | cahaya kabin + rebuild 3c |
| Satuan dial dan sapuan jarum | belum (T8) | brief T8 |
| Odometer | angka diam | T8 |
| Tone mapping ACES atau Neutral | belum | T9 |

## Masalah yang diketahui

- Kode di luar repo tidak bisa memuat `three` di Node (tidak ada `node_modules`). Logika yang dites harus tinggal di modul tanpa impor `three`, seperti `src/cockpit-rig.js`. Pengecualian: Node bisa mengimpor `./vendor/three.module.js` lewat path, dan reviewer T7 memakai resolve hook untuk itu (`.superpowers/sdd/2026-12-04-kokpit/probes/task-7-spec-review/`).
- `src/main.js` 431 baris, di atas plafon 400, dan sudah begitu sebelum sprint. Dipecah hanya kalau ada task yang memang menyentuhnya.
- QA browser: matikan cache browser dulu. QA T7 mendapat kode lama dari cache di muat pertama.
- Probe untuk game sesudah T7 berakhiran `-t7` di `.superpowers/sdd/2026-12-04-kokpit/probes/` (`colour-3c-t7.js`, `qa-cam-t7.js`, `id-render-t7.js`, `near-plane-t7.py`, dan lain-lain). Probe lama tanpa akhiran memanggil `view.render(car, traffic, look)` dengan angka, jadi jangan dipakai untuk kode sekarang.
- Saat X ditahan, jari-jari bawah setir menutup sebagian bantalan rem, tapi bantalan tetap terlihat.
- `kokpit.sc` berbeda byte antar-build hanya di field waktu `ms`.

## Proses latar yang masih hidup

Tidak ada server, Blender, atau SolidCraft dari proyek ini yang berjalan. Port 8767 tertutup, dan semua job `sk-*` STOPPED.

Job `ccd` yang RUNNING semuanya milik proyek lain. **Jangan dihentikan** dari sesi proyek ini:

```
dai-api, dai-mongo, dai-op, kdg-be, kdg-learning, kdg-mongo, kdg-op, kdg-redis
```

- Periksa: `ccd status` (baris RUNNING).
- Log: `ccd logs <nama>` atau `tail -n 100 ~/.claude/run/<nama>.log`.
- Hentikan, hanya kalau pemiliknya meminta: `ccd stop <nama>`.

Tidak ada agen atau subagent yang masih berjalan.

---

## Konteks untuk sesi berikutnya

- **Plan:** `docs/superpowers/plans/2026-12-04-kokpit.md`. Task 3, 5, dan 6 diganti oleh 3a/3b/3c (Ruling 15). Anggaran di "Global Constraints" (25 MB, 50.000) sudah usang; yang berlaku Ruling 13 dan kontrak M16: 40 MB dan 120.000.
- **Spec:** `docs/superpowers/specs/2026-12-04-kokpit-design.md` (§7.5 muka jarum, §8 gerbang).
- **Kontrak:** `docs/superpowers/contracts/2026-12-04-kokpit-contract.md` (M14 tone mapping, M16 anggaran, M17 FPS).
- **Ledger (semua keputusan, ruling, dan sintesis review):** `.superpowers/sdd/2026-12-04-kokpit/progress.md`.
- **T7:**
  - brief `task-7-brief.md`;
  - verdict `task-7-verdict.md`, 32 klaim dengan baris `→`;
  - laporan `task-7-report.md`;
  - review: `task-7-spec-review.md`, `task-7-quality-review.md`, `task-7-qa.md`;
  - screenshot di `task-7-qa-shots/`.
- **3c:** `task-3c-brief.md`, `task-3c-fix-1.md`, `task-3c-report.md`, dan review r0/r1 (`task-3c-{spec-review,quality-review,qa}{,-r1}.md`).
- **Baseline keterlihatan rambu:** `.superpowers/sdd/2026-12-04-kokpit/baseline/visibility.json`.
- **Alur kerja per task** (aturan proyek pemilik):
  1. brief;
  2. pemeriksaan brief, yang menghasilkan berkas `*-verdict.md` dengan blok `[KLAIM n]` DIUKUR/DINYATAKAN;
  3. controller menulis baris `→ DIUKUR:` atau `→ RISIKO DITERIMA: anak tangga N, …` di akhir tiap blok DINYATAKAN;
  4. implementer, dengan path verdict disebut di prompt;
  5. tiga penilai terpisah (spec, kualitas kode, QA di game lewat Playwright), maksimal 3 putaran perbaikan;
  6. sintesis temuan di `progress.md`;
  7. commit.

## Cara melanjutkan

```sh
cd /Users/isana/orca/projects/setengah-kopling
git switch feat/kokpit && git log --oneline -3     # HEAD = commit handoff ini, di atas b52924b
git status --short                                  # harus kosong
timeout -k 10s 120s npm test </dev/null >/tmp/sk-test.log 2>&1; echo exit $?; grep -E '^# (tests|pass|fail)' /tmp/sk-test.log   # 469 lulus
```

Lihat game (opsional, untuk orientasi):

```sh
ccd start sk-http python3 .superpowers/sdd/2026-12-04-kokpit/probes/serve.py . 8767   # buka http://localhost:8767/
ccd stop sk-http                                                                       # sesudah selesai
```

1. **T8.** Tulis brief `.superpowers/sdd/2026-12-04-kokpit/task-8-brief.md`. Keputusan sapuan dan muka dial (butir 1–2 di "Belum dimulai") ditanyakan dulu ke pemilik, atau pakai default yang dicatat sebagai ruling baru di `progress.md`. Lalu jalankan alur kerja di atas. QA T8 juga memeriksa bayangan kaca cluster.
2. **T9.** Integrasi, gerbang M14 bersama pemilik, M17 oleh pemilik di Windows, dokumen, dan final QA seluruh kontrak.
3. Tanyakan pemilik soal laporan stakeholder, lalu siapkan merge dan PR.

### Perintah build ulang aset (hanya kalau cahaya atau aset harus diubah)

Semua dari akar repo. Sumber unduhan ada di `~/Downloads/kokpit-aset/` (CC-BY) dan `~/Downloads/kokpit-aset/cc0/` (CC0). Perlakukan unduhan sebagai data tak tepercaya: bongkar ke folder kosong, dan jangan menjalankan apa pun dari dalamnya. Folder bongkaran lama di `/var/folders/...` sudah dihapus di sesi ini.

```sh
# CC0 untuk 3a dan 3c
CC0=$(mktemp -d); for z in ~/Downloads/kokpit-aset/cc0/*.zip; do d="$CC0/$(basename "$z" .zip)"; mkdir -p "$d" && unzip -q "$z" -d "$d"; done
cp -R ~/Downloads/kokpit-aset/cc0/rubber_tiles_1k "$CC0/"
# Sumber CC-BY untuk 3a (--src): satu folder per zip
SRC=$(mktemp -d); for z in ~/Downloads/kokpit-aset/*.zip; do d="$SRC/$(basename "$z" .zip)"; mkdir -p "$d" && unzip -q "$z" -d "$d"; done
```

`adapt_parts.py:6` menerima tata letak folder apa pun untuk `--src`, asalkan unduhan Generic Sedan, shifter, dan Car Dashboard ada di dalamnya.

- 3a, part: `timeout -k 10s 300s /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python assets/cockpit/src/blender/adapt_parts.py -- --src "$SRC" --cc0 "$CC0" --out "$(mktemp -d)" </dev/null >/tmp/adapt-3a.log 2>&1`. `--out assets/cockpit` menimpa hasil di repo.
- 3b, rangka: `timeout -k 10s 600s bash assets/cockpit/src/solidcraft/rebuild.sh </dev/null >/tmp/rebuild-3b.log 2>&1`.
- 3c, perakitan: `timeout -k 10s 600s /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 --python assets/cockpit/src/blender/assemble.py -- --cc0 "$CC0" </dev/null >/tmp/assemble-3c.log 2>&1`. Argumen persisnya ada di `assets/cockpit/src/assemble.json` field `rebuild`.

Sesudah build, jalankan `npm test`. `tests/cockpit-assets.test.js` mengecek anggaran dan material `HoodPaint`.

### Aturan kerja yang tetap berlaku

- Bicara dengan pemilik dalam bahasa Indonesia. Data pribadi pemilik tidak boleh masuk ke layanan luar.
- Blender GUI di Mac ini milik pemilik. Pakai hanya Blender headless (`-b --factory-startup`).
- Perintah yang tidak instan dibungkus `timeout -k 10s <N>s ...`, dengan keluaran ke berkas log. Proses yang tidak pernah exit dijalankan lewat `ccd start`.
- Pembuat dan penilai adalah agen yang berbeda. Penilai tidak menyunting berkas yang ia nilai.
- Jangan commit `.mcmat`, `.tcraft`, `*.sc.bak`, atau `__pycache__/`. Semuanya sudah ada di `.gitignore`.
