---
status: disetujui
audit: lulus
---

MAKSUD
  Grafis 3D jadi semi-realistis, mulai dari kokpit: kokpit balok-balok sekarang diganti
  model kokpit yang dibuat di SolidCraft, diberi material dan tekstur di MaterialCraft dan
  TextureCraft, dan pemodelannya dikerjakan subagent Fable 5.2 (user 2026-12-04).

KONTEKS TERBACA
  src/car-mesh.js (makeCockpit: dasbor, kap, pilar A, atap, spion, setir torus; wheelSpin),
  src/render.js (WebGLRenderer, tanpa tone mapping/bayangan), src/world-scene.js (Lambert,
  hemi + 1 sun), HANDOFF.md (§ pembagian Mac/Windows, aset di assets/, loader ke vendor/),
  README.md, git log (15 commit, terakhir 100cd70). SolidCraft: file.export bisa glb.
  Tiga MCP (solidcraft, texturecraft, materialcraft) menjawab session_inspect (2026-12-04).

BUKAN INI
  - mobil AI, jalan, rumput, langit, pohon, rumah (tahap sesudah kokpit)
  - berkas fisika/input (car.js, drivetrain.js, input.js, ...): grafis hanya membaca state
  - bodi luar mobil pemain; kap ikut model kokpit (user 2026-12-04)
  - desain merek nyata (logo, dasbor model tertentu) (user 2026-12-04)
  - spion yang memantulkan: sprint 2, bukan sprint ini (user 2026-12-04)

KEPUTUSAN
  - gaya semi-realistis; kokpit duluan; alat SolidCraft, MaterialCraft, TextureCraft
    lewat MCP; "fable" hanya untuk subagent pembuat aset, kode three.js dan review
    memakai routing biasa (user 2026-12-04)
  - acuan: hatchback kecil generik setir kanan; plastik abu gelap, jok kain gelap
  - dua sprint (user 2026-12-04). Sprint 1: model kokpit + setir, jarum speedo & rpm,
    tuas persneling, pedal bergerak + renderer tone mapping/env map, warna dunia disetel
    ulang supaya tidak lebih buruk. Sprint 2: spion tengah + kiri + kanan memantulkan.
  - PC Windows: RTX 4050; tetap anggaran hemat: kokpit ~50 ribu segitiga, tekstur 1024,
    spion 256 px, target ≥ 60 fps; dinaikkan sesudah diukur (user 2026-12-04)

SELESAI KALAU (sprint 1)
  - dari kamera kokpit, dasbor, setir, pilar A, kap, pintu, konsol, dan rumah spion berasal
    dari berkas aset di assets/ (glb + tekstur), bukan BoxGeometry di car-mesh.js
  - setir berputar mengikuti car.wheelDeg; jarum, tuas, dan pedal mengikuti state fisika
    (hanya dibaca); Z/C tetap menoleh
  - pandangan ke jalan tidak lebih tertutup: rambu 8/12/18% dan garis give-way tetap
    terlihat dari posisi awal di 1280x720
  - 408 test Node tetap lulus; ≥ 60 fps di PC Windows (RTX 4050)

BELUM SAYA TAHU
  (kosong: GPU dijawab RTX 4050; bodi luar dibuang dari lingkup)

AUDIT BALIK (spec docs/superpowers/specs/2026-12-04-kokpit-design.md)
  maksud semi-realistis, kokpit dulu, 3 alat, Fable   tercakup — spec §1, §5
  bukan: AI/jalan/rumput/langit/pohon/rumah           tercakup — spec §3
  bukan: berkas fisika/input                          tercakup — spec §3, §5
  bukan: bodi luar (kap ikut kokpit)                  tercakup — spec §3, §7.2
  bukan: desain merek                                 tercakup — spec §3
  bukan: spion memantulkan di sprint ini              tercakup — spec §3, §11
  hatchback generik setir kanan                       tercakup — spec §1
  plastik abu gelap, jok kain gelap                   tercakup — spec §7.2 (ditambah saat audit)
  dua sprint, isi sprint 1                            tercakup — spec §2, §11
  renderer tone mapping/env map, warna dunia          tercakup — spec §7.6, §8 gerbang 1
  RTX 4050, anggaran hemat, ≥ 60 fps                  tercakup — spec §5, §8 gerbang 2
  selesai: bagian kokpit dari assets/                 tercakup — spec §2, §7.2
  selesai: setir, jarum, tuas, pedal; Z/C menoleh     tercakup — spec §2, §7.4, §7.7
  selesai: rambu dan give-way tetap terlihat          tercakup — spec §2, §4, §8
  selesai: 408 test lulus                             tercakup — spec §5, §8
