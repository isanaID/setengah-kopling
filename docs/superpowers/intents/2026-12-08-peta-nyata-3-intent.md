---
status: disetujui
audit: lulus
---

MAKSUD
  Peta nyata tidak lagi kosong: mobil AI berlalu lintas di jaringan jalan OSM di sekitar pemain,
  sehingga latihan mengemudi dan jalan-jalan di dunia asli terasa hidup (sprint 3 dari spec peta nyata).

KONTEKS TERBACA
  docs/handoffs/2026-12-08-peta-nyata-sprint3-handoff.md; spec 2026-12-05-peta-nyata §1–§3;
  intent sprint 2; src/real-world.js (junctions/junctionAt/roadQuery); src/traffic.js (AI bundaran,
  116 baris, dimatikan di sesi peta: main.js:178); git log -15

BUKAN INI
  - Bukan skenario penguji di peta nyata (sprint 4)
  - Bukan bangunan, pohon, rambu, lampu lalu lintas
  - Bukan lebar jalan terukur (R39, sesudah sprint 3)
  - Bundaran, area tanjakan, kokpit, input, FFB tidak berubah perilakunya
  - Bukan tabrakan fisik mobil-ke-mobil; cukup AI berhenti/menjaga jarak (dibenarkan)
  - Bukan pejalan kaki, motor, atau angkot dengan perilaku khusus (dibenarkan)
  - Bukan menaikkan versi format petak (dibenarkan)
  - Bukan menyalip dan bukan lajur ganda (keputusan pemilik 2026-12-08)
  - Bukan R40 stub flyover dan I1 simpang ganda: sprint perbaikan sendiri (keputusan pemilik)

SELESAI KALAU
  - Di sesi peta nyata, 8–12 mobil AI dalam radius ±300 m dari pemain berjalan mengikuti jalan OSM
    (angka akhir ditetapkan oleh gerbang FPS)
  - AI di lajur kiri dengan offset kasar dari garis tengah
  - AI menghormati oneway
  - AI belok acak di simpang dan memberi jalan: jalan besar didahulukan, lalu yang dari kanan;
    tidak saling tembus
  - AI menjaga jarak dan berhenti di belakang pemain dan AI lain
  - AI muncul/hilang di luar pandangan saat petak dimuat/dibuang
  - Kepadatan bisa diatur dari menu, seperti bundaran
  - R42: jalan diratakan melintang sehingga mobil tidak miring di jalan lurus pada lereng samping
  - W1: peringatan rem tangan tidak menutupi #dash/#minimap di 375×667
  - Tidak ada kerja AI berat di langkah fisika
  - Gerbang FPS Windows pemilik tetap lulus; npm test, suite app, smoke peta tetap hijau

BELUM SAYA TAHU
  1. Jumlah/radius: DIJAWAB — 8–12 mobil, ±300 m, disetel lewat gerbang FPS
  2. Aturan simpang: DIJAWAB — jalan besar dulu, lalu dari kanan
  3. Berhenti untuk pemain: DIJAWAB — ya; pemain melawan arah di depan AI juga membuat AI berhenti
     (asumsi sadar)
  4. Lajur: DIJAWAB — offset kasar, tanpa multi-lajur/menyalip
  5. Backlog: DIJAWAB — R42 + W1 masuk; R40 + I1 sprint perbaikan sendiri
  6. Graf AI di inti atau simulator → diputuskan di brainstorming
  7. Pakai ulang traffic.js atau modul baru → diputuskan di brainstorming
  8. AI di jalur rute A→B: asumsi sadar — AI boleh di mana saja, termasuk rute (lebih nyata untuk latihan)

BACAAN LAIN
  A) Lalu lintas "latar" (tidak dipilih)
  B) DIPILIH, versi ringan: AI taat oneway, memberi jalan di simpang, berhenti untuk pemain/AI;
     tanpa menyalip dan lajur ganda

AUDIT BALIK
  Bukan skenario penguji (sprint 4)            tercakup — spec §2 bukan sprint 3
  Bukan bangunan/pohon/rambu/lampu             tercakup — spec §2
  Bukan lebar jalan terukur (R39)              tercakup — spec §2
  Bundaran/tanjakan/kokpit/input/FFB tetap     tercakup — spec §2 anti-tujuan, §4 (traffic.js utuh)
  Bukan tabrakan AI-AI, pejalan kaki, motor    tercakup — spec §2
  Format petak tetap                           tercakup — spec §2, §3
  Bukan menyalip / lajur ganda                 tercakup — spec §2, §5.4
  R40 + I1 ke sprint perbaikan                 tercakup — spec §2
  8–12 mobil, ±300 m, via gerbang FPS          tercakup — spec §2 tujuan 1, §5.5, §7
  Lajur kiri offset kasar                      tercakup — spec §5.4
  Oneway                                       tercakup — spec §5.1
  Belok acak + beri jalan (kelas, kanan)       tercakup — spec §5.2, §5.3
  Jaga jarak/berhenti, pemain melawan arah     tercakup — spec §5.2
  Muncul/hilang di luar pandangan              tercakup — spec §5.5
  Kepadatan dari menu                          tercakup — spec §5.7
  R42 jalan rata melintang                     tercakup — spec §5.6
  W1 peringatan 375×667                        tercakup — spec §5.8
  Tanpa kerja berat di fisika                  tercakup — spec §2 anti-tujuan, §5.1, §5.7
  FPS, npm test, suite app, smoke hijau        tercakup — spec §7
  Graf di simulator (no. 6)                    tercakup — spec §4 B, §5.1
  Modul baru map-traffic.js (no. 7)            tercakup — spec §4
  AI boleh di rute A→B (no. 8)                 tercakup — spec §2
