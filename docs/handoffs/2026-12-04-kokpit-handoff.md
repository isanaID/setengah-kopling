# Handoff: kokpit semi-realistis, sprint 1

**Tanggal:** 2026-12-04, ditulis 19:31 WIB
**Repo:** `/Users/isana/orca/projects/setengah-kopling` (Mac pemilik)
**Branch:** `feat/kokpit`, HEAD `517d29c` sebelum commit handoff ini. Belum di-push, belum ada PR.
**Sesi:** 1 dari kira-kira 3 sampai 4. Sesi berhenti karena limit pemakaian, bukan karena macet.

---

## Status git saat handoff ditulis

```
$ git status --short
?? assets/

$ git diff HEAD --stat
(kosong: tidak ada perubahan berkas yang dilacak)
```

`assets/` yang belum dilacak berisi hasil sampel. Sengaja **belum di-commit**: commit aset dilakukan
controller sesudah sampel disetujui pemilik.

| Berkas | Ukuran | Nasib saat di-commit nanti |
|---|---|---|
| `assets/cockpit/src/kokpit.sc` | 460 KB | di-commit (desain SolidCraft parametris, awal desain penuh) |
| `assets/cockpit/src/kokpit.sc.bak` | 460 KB | jangan di-commit (cadangan yang ditulis saat menyimpan); hapus atau masukkan `.gitignore` |
| `assets/cockpit/src/materials/cockpit-materials.mcraft` | 3,5 KB | di-commit (paket MaterialCraft) |
| `assets/cockpit/src/materials/dash-plastic.mcmat` | 11,8 MB | jangan di-commit (Ruling 8); tambahkan `*.mcmat` ke `.gitignore` |
| `assets/cockpit/src/materials/wheel-grip.mcmat` | 11,8 MB | sama |
| `assets/cockpit/src/{geometry,texture}/` | kosong | diisi di T3/T6 |

## Proses latar

Sesi ini tidak meninggalkan proses yang hidup. Server statis `sk-http` sudah dihentikan oleh agent T0.
`ccd status` memperlihatkan job `dai-*` dan `kdg-*` yang RUNNING. Job itu milik proyek lain, jadi
**jangan dihentikan**. Cara memeriksa: `ccd status`. Cara menghentikan job milik sendiri: `ccd stop <nama>`.

## Dokumen acuan (semua di-commit)

- Kartu maksud: `docs/superpowers/intents/2026-12-04-kokpit-intent.md` (disetujui pemilik)
- Spec: `docs/superpowers/specs/2026-12-04-kokpit-design.md` (disetujui)
- Plan: `docs/superpowers/plans/2026-12-04-kokpit.md` (disetujui; Task 0–9)
- Kontrak: `docs/superpowers/contracts/2026-12-04-kokpit-contract.md` (M1–M17, S1–S4, N1)

## Folder kerja lokal (TIDAK di git)

Lokasinya `.superpowers/sdd/2026-12-04-kokpit/`, dan folder itu diabaikan git
(`.superpowers/sdd/.gitignore`). Isinya hanya ada di Mac ini:

- `progress.md`: ledger, berisi Ruling 1–9, baris `- keputusan |`, sintesis review T1, dan status tiap task.
  **Baca ini dulu.**
- `sample-brief.md`: syarat sampel (kerangka koordinat, angka, nama material).
- `sample/s1-report.md`, `sample/s2-report.md`, `sample/layout-sample.json`, `sample/geometry/*.glb`,
  `sample/materials/*.png`.
- `baseline/visibility.json` dan `baseline/*.png`: lantai keterlihatan dari T0.
- `probes/visibility.js` (fungsi async untuk `page.evaluate`), `probes/seed-init.js` (seed `Math.random`
  mulberry32 42), `probes/serve.py` (server statis).
- `task-1-*` (brief, verdict, report, review), `task-2-brief.md`, `task-2-verdict.md`,
  `task-2-brief-corrections.md`, `task-3-brief.md`, `task-5-brief.md`.
- `staged/cockpit-assets.test.js`: test aset T3, belum boleh masuk `tests/` (Ruling 7).

## Selesai

- [x] **T0 baseline:** objek diberi nama untuk probe, commit `3256bcf`. Lurus ke depan di FOV 68 dan
  1280×720, `giveWay-1` terlihat 8/8 titik dan `gradeSign-8/12/18` masing-masing 15/15, tanpa satu pun
  tertutup kokpit. Tanda `giveWay-1` hanya 69 px di atas tepi dasbor; jarak piksel itu tercatat di
  `visibility.json` sebagai pembanding tambahan.
- [x] **T1 modul pose murni** (`src/cockpit-pose.js`, `tests/cockpit-pose.test.js`): commit `517d29c`.
  Ada 26 test baru, dan `npm test` lulus 434/434. Review code-reviewer (opus) memberi spec ✅ dan Approved,
  dengan 0 Critical, 0 Important, dan 4 Minor yang ditunda (lihat ledger). Catatan untuk T7: pose awal tuas
  diambil dari `leverTilt(gear)`, karena `NaN` di pose tuas menetap selamanya.

## Sedang berjalan: gerbang sampel (Ruling 6)

Pemilik memilih **semi-realistis, sampel dulu**. Kokpit penuh (T3/T5/T6) baru dibuat sesudah pemilik
menyetujui tangkapan layar sampel. Isi sampel: dasbor, binnacle dengan dua lubang jarum, kolom setir, dan
setir, dengan material `dash-plastic` dan `wheel-grip`.

- [x] **S1 geometri (SolidCraft):** desain di `assets/cockpit/src/kokpit.sc`.
  - `sample-dash.glb` memakai 4.382 segitiga dan `wheel.glb` 4.510, diekspor dengan chord 0,3 mm.
  - Garis pandang: dasbor -10,9° dan binnacle -13,3° di bawah horizon, lolos lantai -10,5°.
  - Setir: pivot `(-0,38; 0,90; 0,50)`, axis `(0; -0,422618; 0,906308)`. Putaran +30° menggeser puncak
    lingkar ke -x, yaitu ke kanan pengemudi, dan itu benar.
  - glb belum punya UV.
- [x] **S2 material (MaterialCraft):** paket `.mcraft` dan dua `.mcmat` di ukuran 1024. Render di
  `sample/materials/`. Penilaian controller atas render: butiran dasbor terlalu dalam dan mirip cat kerut,
  dan grip setir lebih mirip karet daripada kulit. Penilaian akhirnya di tangkapan layar game.
- [ ] **S3 tekstur (TextureCraft):** belum dimulai. Lihat langkah 2 di bawah.
- [ ] **S4 pratinjau di game dan persetujuan pemilik:** belum dimulai. Lihat langkah 3.

## Belum dimulai

- [ ] **T2 renderer** (tone mapping, env map langit, bayangan kabin, GLTFLoader di `vendor/addons/`).
  Brief dan verdict sudah ada. Ada 3 koreksi brief di `task-2-brief-corrections.md`: C1 `PCFShadowMap`,
  karena `PCFSoftShadowMap` sudah dihapus di r187; C2 `shadow.mapSize.set(2048, 2048)`; C3
  `scene.add(sun.target)`. **Koreksi itu belum diverifikasi ulang** dan wajib diverifikasi sebelum
  implementer didispatch.
- [ ] T3 geometri penuh, T5 material penuh (tujuh material lagi), T6 tekstur penuh. Ketiganya menunggu
  persetujuan sampel.
- [ ] T4 geser rambu (bersyarat), T7 kode kokpit, T8 jarum, T9 QA akhir dan dokumen.

## Keputusan penting (lengkapnya di ledger)

- Pemilik memilih semi-realistis dengan anggaran hemat: ≤ 50 ribu segitiga, tekstur 1024/512, ≤ 25 MB.
  Realistis penuh ditolak karena butuh alat lain dan jauh lebih lama dari satu sprint.
- **Ruling 6:** sampel dulu. Desain dan paket sampel adalah awal desain penuh, bukan buangan.
- **Ruling 7:** `tests/cockpit-assets.test.js` baru masuk `tests/` bersama aset, karena berkas yang belum
  di-commit pun ikut glob `npm test` dan memerahkan suite. Bukti merahnya ada di `staged/red-run.log`.
- **Ruling 8:** `.mcmat` tidak di-commit; yang di-commit hanya `.mcraft`.
- **Ruling 9:** puncak setir condong ke depan (seperti mobil sungguhan). Kalimat brief sampel yang
  menyebut "condong ke belakang" adalah kesalahan controller.
- Agent pembuat aset memakai model `fable`. Kode memakai routing biasa, dan peran penilai memakai `opus`.

## Masalah yang diketahui

- `python3 -m http.server` biasa memutus sebagian request modul ES, sehingga `__sim` tidak termuat.
  Pakai `probes/serve.py`.
- Root tulis MCP SolidCraft, MaterialCraft, dan TextureCraft adalah `/Users/isana/orca/projects`, jadi
  path relatif di MCP dimulai dengan `setengah-kopling/`. Ekspor ke folder yang belum ada akan gagal.
- Body S1 saling tumpang tindih dan menyimpan muka tersembunyi, yang boros segitiga dan ruang tekstur.
  Rapikan di T3.
- Pemuatan `.mcmat` di TextureCraft belum pernah diuji. Normal map memakai konvensi OpenGL.
- MaterialCraft di mesin ini tidak punya node noise, jadi butiran dibuat dari pola hash-noise.

## Cara melanjutkan

Agent apa pun bisa memakai urutan ini. Bagian MCP butuh akses ke server MCP SolidCraft, MaterialCraft,
dan TextureCraft di Mac ini.

1. Baca handoff ini, lalu `.superpowers/sdd/2026-12-04-kokpit/progress.md` (ledger),
   `sample-brief.md`, `sample/s1-report.md`, dan `sample/s2-report.md`. Periksa keadaannya:
   ```sh
   cd /Users/isana/orca/projects/setengah-kopling
   git status --short && git log --oneline -3   # harus: ?? assets/, HEAD = commit handoff di atas 517d29c
   timeout -k 10s 600s npm test </dev/null >/tmp/kokpit-npm.log 2>&1; tail -n 8 /tmp/kokpit-npm.log   # 434 pass
   ```
2. **S3 tekstur di TextureCraft.**
   - Impor `setengah-kopling/.superpowers/sdd/2026-12-04-kokpit/sample/geometry/sample-dash.glb` (1024) dan
     `wheel.glb` (512). TextureCraft membuat UV sendiri.
   - Panggang AO dan peta mesh.
   - Muat `dash-plastic.mcmat` dan `wheel-grip.mcmat` sebagai fill layer per material.
   - Ulang UV butiran dasbor sekitar 15× atau lebih (satu tile ≈ 100 mm). Kalau butirannya tetap terlalu
     kasar, kecilkan kedalaman normalnya (kenopnya node 20 di paket MaterialCraft).
   - Ekspor glb bertekstur ke `sample/texture/sample-dash.glb` dan `sample/texture/wheel.glb`. Simpan proyek
     `.tcraft` ke `assets/cockpit/src/texture/`, dan commit proyek itu hanya kalau ≤ 10 MB.
3. **S4 pratinjau di game.**
   - Jalankan server: `ccd start sk-http python3 .superpowers/sdd/2026-12-04-kokpit/probes/serve.py /Users/isana/orca/projects/setengah-kopling`
     (port 8765), lalu buka `http://127.0.0.1:8765` di 1280×720 dengan `probes/seed-init.js` sebagai init
     script.
   - Mulai skenario: `__sim.startScenario(__sim.SCENARIOS.find(s => s.id === 'rb-left'))`, juga `'hill'`.
   - T2 belum ada, jadi muat glb lewat `await import('https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/loaders/GLTFLoader.js')`.
     Import map halaman memetakan `'three'` ke vendor.
   - Gantung glb di `__sim.view.player.mesh`. Setir dibungkus grup engsel: `pivot.position = pivot` dan
     mesh di `-pivot`.
   - Sembunyikan dasbor, binnacle, dan setir balok lama di `__sim.view.player.cockpit`. Pasang
     `ACESFilmicToneMapping` dan env map sementara supaya material PBR tidak gelap.
   - Ambil tangkapan layar dari kursi pengemudi dan close-up. Jalankan `probes/visibility.js`; hasilnya
     harus ≥ `baseline/visibility.json`.
   - Hentikan server dengan `ccd stop sk-http`.
4. **Tunjukkan tangkapan layar ke pemilik, lalu tunggu keputusannya** (setuju atau revisi). Jangan
   memulai T3/T5 penuh sebelum pemilik setuju.
5. Paralel dengan langkah 2–4 (berkas kode tidak beririsan dengan aset): kirim isi
   `task-2-brief-corrections.md` ke pemeriksa brief. Bloknya ditambah sebagai `[KLAIM 16]` dan seterusnya
   di akhir `task-2-verdict.md`, lalu controller menulis baris `→` untuk tiap blok. Sesudah itu
   implementasikan T2 dengan TDD dan review spec + kualitas, lalu QA tangkapan layar `?tm=aces` dan
   `?tm=neutral` berdampingan dengan baseline.
6. Sesudah sampel disetujui, lanjutkan T3 dan T5 penuh dengan membuka ulang `kokpit.sc` dan
   `cockpit-materials.mcraft`, lalu T4, T6, T7, T8, dan T9 sesuai plan.
