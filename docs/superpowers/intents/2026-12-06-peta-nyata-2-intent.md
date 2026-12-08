---
status: disetujui
audit: lulus
---

MAKSUD
  Persimpangan di peta nyata tampil rapi dan realistis, dibangun dari graf simpang yang juga
  menjadi fondasi AI sprint 3; plus dua perbaikan handling agar menyetir peta terasa nyata.

KONTEKS TERBACA
  docs/handoffs/2026-12-06-peta-nyata-sprint2-handoff.md; spec 2026-12-05-peta-nyata §2/§5;
  intent sprint 1; ukuran src/tile-mesh.js (145), src/tile-geometry.js (511), vendor/peta-inti/roads.js; git log -15

BUKAN INI
  - Bukan lalu lintas AI (sprint 3) dan bukan skenario penguji (sprint 4)
  - Bukan bangunan, pohon, rambu, lampu lalu lintas, marka zebra
  - Bundaran, area tanjakan, kokpit, input, FFB tidak berubah perilakunya
  - Bukan menaikkan versi format petak; data simpang lewat tile.extras (asumsi diterima)
  - Bukan penghitungan rute ulang atau navigasi belok-demi-belok (asumsi diterima)

SELESAI KALAU
  - Graf simpang (node yang menghubungkan way, arah, lajur) tersedia dan siap dipakai AI sprint 3
  - Simpang punya permukaan aspal sendiri dari graf, bukan tumpang jalan lebar
  - Tidak ada baji/celah di sambungan way dan tidak ada lipatan pita di tikungan tajam
  - Garis lajur berhenti di mulut simpang
  - Garis rute tidak setengah tersembunyi dan tidak melebar di atas aspal simpang
  - Rapi dari kursi pengemudi DAN dilihat dari atas/dekat (keputusan pemilik)
  - Badan mobil miring mengikuti crossfall; roda tidak tenggelam (keputusan pemilik)
  - Rem tangan aktif saat mulai di A, mobil tidak menggelinding sampai dilepas (keputusan pemilik)
  - Sambungan antar petak tetap identik; gerbang FPS sprint 1 tetap lulus; npm test hijau
  - Diperiksa di paket Dago dengan tangkapan layar sebelum/sesudah tiap jenis cacat

BELUM SAYA TAHU
  1. Handling: DIJAWAB — crossfall + rem tangan ikut sprint 2
  2. Graf di inti bersama (kemudipeta) atau hanya di simulator → diputuskan di brainstorming
  3. Simpang dibangun saat bake atau saat petak dimuat (anggaran 4 ms) → diputuskan di brainstorming
  4. Gerbang FPS Windows: DIJAWAB — belum ada hasil; lanjut, Web Worker disisipkan bila gagal
  5. Tingkat kerapian: DIJAWAB — juga dari atas

BACAAN LAIN
  A) Rapikan visual saja tanpa graf (tidak dipilih)
  B) DIPILIH: graf simpang dulu, render simpang dari graf, fondasi AI sprint 3

AUDIT BALIK
  Bukan AI / penguji                         tercakup — spec §2 tabel bukan sprint 2
  Bukan bangunan/pohon/rambu/lampu/zebra     tercakup — spec §2 (sprint 5–6)
  Bundaran/tanjakan/kokpit/input/FFB tetap   tercakup — spec §2 anti-tujuan, §5.9, §5.10
  Format petak tetap, extras/bidang opsional tercakup — spec §3, §5.8
  Bukan rute ulang / belok-demi-belok        tercakup — spec §2
  Graf simpang untuk AI sprint 3             tercakup — spec §5.1, §5.7
  Permukaan aspal simpang dari graf          tercakup — spec §5.2
  Tanpa baji, tanpa lipatan tikungan         tercakup — spec §5.3
  Garis lajur berhenti di mulut              tercakup — spec §5.3
  Garis rute utuh di simpang                 tercakup — spec §5.5
  Rapi dari kursi dan dari atas              tercakup — spec §2 tujuan 6, §7
  Roll crossfall                             tercakup — spec §5.9
  Rem tangan terkunci di A                   tercakup — spec §5.10
  Sambungan petak, FPS, npm test             tercakup — spec §2 anti-tujuan, §7
  Tangkapan layar sebelum/sesudah Dago       tercakup — spec §7
  Graf di inti bersama, dihitung saat muat   tercakup — spec §4 (A), §5.1
