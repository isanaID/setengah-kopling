# Peta Nyata (sprint 1) Sprint Contract

**Plan:** `docs/superpowers/plans/2026-12-05-peta-nyata.md`
**Spec:** `docs/superpowers/specs/2026-12-05-peta-nyata-design.md`
**Date:** 2026-12-05

URL uji: kemudipeta `http://localhost:5173/app.html` (`npm run dev` di `kemudipeta/app`), simulator
`http://localhost:8765/` (`bunx serve -l 8765 .`). Handle debug simulator: `window.__sim`.

---

### Tahap 1a: kemudipeta dan inti peta

**Tasks covered:** Task 0–5

- [ ] `MUST` **Layanan terjangkau dari browser**: Terrarium, Overpass, dan OSRM menjawab permintaan lintas origin dari `localhost`
  - **Verify:** Task 0, `curl -I` dengan header `Origin`, lalu `fetch()` dari halaman kemudipeta di Playwright
  - **Expected:** status 200 dan `access-control-allow-origin` cocok; hasilnya tercatat di `docs/superpowers/evaluations/2026-12-05-peta-nyata-task0.md`
  - **Playwright:** yes

- [ ] `MUST` **Repo kemudipeta tercatat dengan bersih**: sumber kemudipeta ada di git tanpa berkas besar
  - **Verify:** `git -C kemudipeta ls-files | grep -E 'agent-session|node_modules|dist/'`, lalu `git remote -v`
  - **Expected:** grep kosong; remote kosong; `npm test` di `app/` hijau
  - **Playwright:** no

- [ ] `MUST` **Mode Drive membuat paket**: pemilik bisa memilih "Drive (Setengah Kopling)", klik A dan B di Dago, Build, lalu mengunduh paket
  - **Verify:** buka app.html, pilih Drive, klik dua titik ±1 km di Jl. Ir. H. Juanda, beri nama, Build, tunggu selesai di My maps, klik **Download map pack**
  - **Expected:** progres "Building tile n of N"; unduhan `<nama>.peta.zip` berisi `index.json` (v 1, atribusi OpenStreetMap, rute, A, B) dan semua petak yang terdaftar
  - **Playwright:** yes

- [ ] `MUST` **Rute plus jalan cabang**: paket memuat jalan cabang di koridor, bukan hanya rute
  - **Verify:** buka paket hasil di atas, hitung jalan berbeda di semua petak
  - **Expected:** ada jalan dengan nama atau kelas berbeda dari jalan rute; petak menutupi koridor 300 m kiri-kanan
  - **Playwright:** yes

- [ ] `MUST` **Tombol menyetir**: **Drive in Setengah Kopling** mengunduh paket dan membuka simulator
  - **Verify:** klik tombolnya di My maps
  - **Expected:** zip terunduh; tab baru `http://localhost:8765/?map=pick` membuka pemilih "Buka peta…"
  - **Playwright:** yes

- [ ] `MUST` **Assetto Corsa dari paket yang sama**: job Drive bisa diunduh sebagai zip AC
  - **Verify:** klik unduh AC pada job Drive
  - **Expected:** zip berisi `<id>/<id>.kn5`, `data/map.ini`, `ui/ui_track.json` dengan `run: point to point`
  - **Playwright:** yes

- [ ] `MUST` **Mode lama tidak berubah**: zip AC mode Road dan Area tetap sama
  - **Verify:** `npm test` di `kemudipeta/app` (`ac-regression.test.js`)
  - **Expected:** hash `.kn5` cocok dengan golden yang direkam sebelum perubahan
  - **Playwright:** no

- [ ] `SHOULD` **Overpass sibuk**: saat Overpass menjawab 429, build menunggu lalu mencoba lagi, dan gagal dengan pesan jelas setelah 3 kali
  - **Verify:** test `sources.test.js`; di Playwright, route Overpass dipaksa 429
  - **Expected:** job berakhir "failed" dengan pesan, tanpa banjir permintaan (maksimal 1 sekaligus)
  - **Playwright:** yes

---

### Tahap 1b: menyetir paket di simulator

**Tasks covered:** Task 6–10

- [ ] `MUST` **Bundaran dan tanjakan tidak berubah**: semua skenario lama tetap jalan seperti sebelumnya
  - **Verify:** `npm test` (semua suite lama); mulai skenario bundaran pertama dan tanjakan di browser
  - **Expected:** suite hijau; scene bundaran, pulau, lalu lintas AI, penguji, dan HUD tampil seperti di `main`
  - **Playwright:** yes

- [ ] `MUST` **Buka dan ingat paket**: pemilik bisa membuka paket lewat **Buka peta…** atau seret, dan paket tetap ada sesudah reload
  - **Verify:** menu → bagian "Peta nyata" → Buka peta… → pilih zip → reload
  - **Expected:** paket tampil di daftar dengan nama dan jumlah petak, sebelum dan sesudah reload; atribusi OSM terlihat di bagian itu
  - **Playwright:** yes

- [ ] `MUST` **Paket rusak ditolak dengan jelas**: zip tanpa `index.json`, versi 2, atau dengan petak hilang
  - **Verify:** buka masing-masing zip rusak
  - **Expected:** pesan Indonesia yang jelas ("index.json tidak ada di paket" / "versi paket 2 belum didukung" / "Petak … tidak ada di paket"); bundaran tetap bisa dimainkan
  - **Playwright:** yes

- [ ] `MUST` **Menyetir di jalan nyata**: mulai paket, mobil berdiri di A menghadap rute, aspal dengan garis lajur terlihat, dan mobil mengikuti ketinggian
  - **Verify:** pilih paket → mulai → screenshot kokpit; `__sim.car.y` di A dan 1 km kemudian
  - **Expected:** jalan aspal dengan garis tepi (dan garis tengah putus-putus pada jalan dua arah), tanah berumput; `car.y` berubah sesuai tanjakan
  - **Playwright:** yes

- [ ] `MUST` **Zona jalan**: aspal, bahu, dan rumput terdeteksi; persimpangan bisa dilewati dan dibelokkan
  - **Verify:** `__sim` teleport ke tengah jalan, 0,5 m di luar tepi, 5 m di luar tepi, dan tengah persimpangan; baca zona
  - **Expected:** `road`, `verge`, `offroad`, `road`; di bahu dan rumput mobil melambat seperti di bundaran
  - **Playwright:** yes

- [ ] `MUST` **Petak dimuat bertahap**: petak baru muncul di depan dan petak jauh dibuang, tanpa mobil jatuh di batas petak
  - **Verify:** teleport bertahap tiap 50 m sepanjang 2 km; catat jumlah petak termuat dan `car.y` di tiap batas petak
  - **Expected:** jumlah petak ≤ 30; selisih `car.y` saat melintas batas < 0,05 m
  - **Playwright:** yes

- [ ] `MUST` **Minimap peta nyata**: minimap menggambar jalan petak termuat dan rute
  - **Verify:** screenshot minimap saat di peta
  - **Expected:** jalan abu-abu, rute kuning, penanda B
  - **Playwright:** yes

- [ ] `MUST` **Panduan rute**: HUD menunjukkan nama jalan dan sisa jarak ke B; di luar rute muncul "Di luar rute" dengan panah; di B muncul "Sampai di B"
  - **Verify:** posisi di rute, 20 m di samping rute, dan di B
  - **Expected:** "Sisa x,x km ke B" berkurang saat maju; "Di luar rute · n m" dengan panah ke rute; toast "Sampai di B" sekali
  - **Playwright:** yes

- [ ] `SHOULD` **Meter FPS**: tombol `F` menampilkan dan menyembunyikan FPS rata-rata dan frame terlama
  - **Verify:** tekan F di bundaran dan di peta
  - **Expected:** overlay dengan FPS, frame terlama (ms), dan jumlah frame > 33 ms
  - **Playwright:** yes

---

### Tahap 1c: petak live, paket contoh, gerbang

**Tasks covered:** Task 11–12

- [ ] `MUST` **Jalan-jalan di luar paket saat online**: keluar dari koridor dan jalan baru muncul
  - **Verify:** teleport 1 km tegak lurus rute di luar koridor, online
  - **Expected:** "Memuat jalan…" singkat lalu jalan dan tanah muncul; muat ulang di tempat yang sama tidak meminta jaringan lagi (cache)
  - **Playwright:** yes

- [ ] `MUST` **Ujung peta saat offline**: di petak yang tidak tersedia, mobil berhenti lembut dengan pesan
  - **Verify:** `context.setOffline(true)`, lalu setir ke luar koridor
  - **Expected:** mobil melambat sebelum tepi; pesan "Ujung peta. Sambungkan internet untuk menjelajah lebih jauh."; frame tidak membeku
  - **Playwright:** yes

- [ ] `MUST` **Paket contoh Dago**: "Dago" tersedia di daftar walau belum pernah membuka paket
  - **Verify:** profil browser baru → menu → Peta nyata
  - **Expected:** "Dago" tercantum; mulai → rute Simpang Dago → Terminal Dago 3–6 km; `car.y` naik ≥ 20 m dari A ke B
  - **Playwright:** yes

- [ ] `MUST` **Smoke integrasi menyeluruh**: dari menu sampai "Sampai di B" lewat entry point nyata, lalu kembali ke bundaran
  - **Verify:** Task 12 Step 2
  - **Expected:** semua titik rute ber-zona `road`; petak ≤ 30; HUD finis; skenario bundaran sesudahnya normal
  - **Playwright:** yes

- [ ] `MUST` **Gerbang FPS (ship gate)**: menyetir lancar di PC Windows
  - **Verify:** pemilik, putaran 5 km di Dago pada 80 km/j, overlay F menyala; dibandingkan FPS dasar bundaran
  - **Expected:** rata-rata FPS ≥ 90% dasar dan 0 frame > 33 ms di batas petak; tanpa itu tag hanya `peta-nyata-code-complete`
  - **Playwright:** no

---

## Cakupan spec

| Spec | Perilaku |
|---|---|
| §2.1 inti peta bersama | Mode Drive membuat paket; Menyetir di jalan nyata (paket dibaca simulator) |
| §2.2 mode C | Mode Drive; Rute plus jalan cabang; Tombol menyetir |
| §2.3 menyetir | Menyetir di jalan nyata; Zona jalan; Petak dimuat bertahap |
| §2.4 panduan rute | Panduan rute; Minimap |
| §2.5 live / ujung peta | Jalan-jalan di luar paket; Ujung peta |
| §2.6 AC dari paket | Assetto Corsa dari paket; Mode lama tidak berubah |
| §2.7 paket contoh | Paket contoh Dago |
| Anti-tujuan tersendat | Gerbang FPS; Petak dimuat bertahap |
| Anti-tujuan bundaran berubah | Bundaran dan tanjakan tidak berubah |
| Anti-tujuan membanjiri layanan | Overpass sibuk |
| §3 atribusi OSM | Mode Drive (index); Buka dan ingat paket (menu) |
| §5 penyerahan peta | Tombol menyetir; Buka dan ingat paket |
| §6 ukur layanan | Layanan terjangkau dari browser |
| §5 repo kemudipeta | Repo kemudipeta tercatat dengan bersih |
