# Handoff: rename Setengah Kopling, uji hardware lewat LAN, diagnosis WebHID

**Tanggal:** 2026-12-01 (sesi berakhir 19:20 WIB)
**Repo:** `/Users/isana/orca/projects/setengah-kopling`
**Branch:** `master` (satu commit kosong `97d0486 Initial commit`; branch utama yang disebut untuk PR adalah `main`)
**Dokumen produk utama:** `HANDOFF.md` di akar repo. Baca seluruhnya sebelum mengubah kode. Isinya tujuan produk, peta kode, status verifikasi, dan Langkah 1–6.

Proyek ini simulator mengemudi berbasis browser: three.js r187 di `vendor/`, import map, tanpa build step. Targetnya simulator belajar nyetir mobil manual untuk Indonesia, dengan Logitech G29 dan shifter USB pihak ketiga.

---

## Status git saat handoff

Semua berkas proyek **belum pernah di-commit**. Commit `97d0486` kosong. Jangan meng-commit berkas-berkas ini tanpa permintaan pemilik.

`git status --short` (sebelum berkas handoff ini ditambahkan):

```
?? HANDOFF.md
?? README.md
?? index.html
?? src/
?? vendor/
```

`git diff HEAD --stat`: kosong. Semua berkas berstatus untracked, jadi tidak muncul di diff terhadap HEAD.

Satu-satunya berkas yang di-commit di sesi ini adalah handoff ini (`docs/handoffs/2026-12-01-lan-webhid-handoff.md`).

---

## Selesai

- [x] **Rename "LeftLane G29" menjadi "Setengah Kopling"** (belum di-commit)
  - `index.html`: `<title>Setengah Kopling: latihan lajur kiri</title>` dan `<h1>Setengah <b>Kopling</b></h1>`. Teks hardware seperti "Hubungkan G29" sengaja dipertahankan.
  - `README.md`: judul `# Setengah Kopling`, `cd setengah-kopling`. "gaya leftlane.online" (situs inspirasi) dan semua rujukan G29 dipertahankan.
  - `src/input.js`:
    - `STORE_KEY = 'setengah-kopling.mapping.v1'`
    - fungsi `migrateKey(oldKey, newKey)` di-export
    - dipanggil `migrateKey('leftlane-g29.mapping.v1', STORE_KEY)`
  - `src/main.js`:
    - import `migrateKey`
    - `SETTINGS_KEY = 'setengah-kopling.settings.v1'`
    - `migrateKey('leftlane-g29.settings.v1', SETTINGS_KEY)`
  - Diverifikasi di browser (Playwright): judul berubah, dan nilai localStorage di key lama pindah ke key baru.
- [x] **`HANDOFF.md` dibuat** dari dokumen tempelan pemilik, lalu diperbarui: nama baru, hardware di PC Windows, bagian 2 "Uji hardware dari PC Windows lewat LAN".
- [x] **Proyek disajikan dari Mac lewat LAN**, supaya pemilik membukanya di Chrome/Edge di PC Windows tempat G29 dan shifter dicolok. Lihat "Proses latar" di bawah.
- [x] **Diagnosis "WebHID tidak tersedia di browser ini"** di Windows:
  - **Akar masalah:** `http://192.168.110.21:8765` bukan secure context, jadi `navigator.hid` tidak ada. `G29FFB.supported` di `src/ffb.js` bernilai `'hid' in navigator`, sehingga `src/main.js:97` menampilkan pesan itu.
  - **Bukti:** halaman probe diuji dengan Chrome dan Edge headless di Mac.

    | Cara buka | Hasil |
    |---|---|
    | `localhost` | `secure=true hid=true` |
    | IP LAN tanpa flag | `secure=false hid=false` |
    | IP LAN dengan `--unsafely-treat-insecure-origin-as-secure` | `secure=true hid=true` |

    Gamepad API tetap ada di ketiga kasus.
  - **Log server:** `sk-lan` mencatat PC Windows (`192.168.110.252`) memuat halaman lewat http, lalu sempat mencoba https ke port yang sama. Percobaan https itu gagal (400), karena server hanya melayani http.
  - **Langkah yang sudah diberikan ke pemilik** (dicatat juga di `HANDOFF.md` bagian 2):
    - **Cara 1:** flag per browser, `chrome://flags/#unsafely-treat-insecure-origin-as-secure` dan `edge://flags/#...` (terpisah). Isinya persis `http://192.168.110.21:8765`, lalu Enabled dan Relaunch.
    - **Cara 2:** `netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=8765 connectaddress=192.168.110.21 connectport=8765` di CMD admin Windows, lalu buka `http://127.0.0.1:8765`. Cara 2 **belum dicoba di Windows**.

## Menunggu pemilik (blocker untuk Langkah 1)

- [ ] Pemilik menerapkan Cara 1 atau Cara 2, lalu memastikan `isSecureContext === true` di Console dan status FFB tidak lagi "WebHID tidak tersedia".
- [ ] Pemilik menjalankan snippet Console di Windows saat memindahkan shifter ke gigi 1–5 (6 kalau ada) dan R, kembali ke netral di antara tiap gigi. Pemilik mengirim keluaran Console, merek/model shifter, dan apakah shifter punya saklar mode. Snippet-nya:

  ```js
  let last = '';
  setInterval(() => {
    const s = [...navigator.getGamepads()].filter(Boolean)
      .map(p => `${p.index} ${p.id} | tombol: ${p.buttons.map((b, i) => b.pressed ? i : null).filter(x => x !== null)} | axes: ${p.axes.map(a => a.toFixed(1))}`)
      .join('\n');
    if (s !== last) { console.log(s || '(belum ada gamepad)'); last = s; }
  }, 200);
  addEventListener('keydown', e => console.log('keyboard:', e.code));
  ```

  Petunjuk untuk pemilik: klik sekali di halaman sesudah menempel snippet, supaya shifter mode keyboard tidak mengetik ke Console. Tekan satu tombol di setir dan satu di shifter dulu. Jangan sentuh setir dan pedal.

## Belum dimulai

- [ ] **Langkah 1 di `HANDOFF.md`:** input multi-perangkat (registry gamepad, peran gear dengan mode tombol/keyboard/axis) dan mapping shifter. **Jangan menulis kode sebelum data hardware di atas diterima.**
- [ ] Langkah 2–6 di `HANDOFF.md`:
  - drivetrain `src/drivetrain.js` dengan timestep tetap ~240 Hz
  - tanjakan
  - skenario belajar nyetir Indonesia
  - haptik
  - lokalisasi
- [ ] Opsional, sudah ditawarkan ke pemilik tapi belum disetujui: ubah pesan di `src/main.js:97`. Kalau `!isSecureContext`, pesannya menyebut penyebab sebenarnya (alamat http bukan secure context) dan cara memperbaikinya, bukan "tidak tersedia di browser ini".

## Keputusan

- **Port 8765, bukan 8000.** Port 8000 di Mac dipakai aplikasi lain (SillyTavern).
- **Teks hardware "G29" dipertahankan.** Itu nama perangkat, bukan nama proyek.
- **Key localStorage lama dimigrasi sekali lewat `migrateKey()`.** Kalau bentuk mapping berubah nanti (misalnya untuk multi-perangkat), naikkan ke `.v2` dengan migrasi.
- **Pemilik tidak menjalankan proyek di Windows.** Mac menyajikan, Windows hanya membuka di browser.

## Masalah yang diketahui

- IP Mac `192.168.110.21` (Wi-Fi) bisa berubah karena DHCP. Kalau berubah:
  - flag browser dan/atau perintah `netsh` di Windows harus diganti
  - localStorage di Windows terikat ke origin, jadi kalibrasi mulai dari kosong
- `favicon.ico` 404. Tidak berbahaya.
- Satuan default masih `mph`, dan teks skenario (`src/scenario.js`) serta nama kota (`src/world.js`: Marlow) masih bergaya UK. Ini masuk Langkah 6 di `HANDOFF.md`.

## Proses latar (JANGAN dihentikan oleh handoff ini)

- **`sk-lan`**: `python3 -m http.server 8765 --bind 0.0.0.0`, dijalankan dari akar repo, pid 9646.
  - Alamat: `http://192.168.110.21:8765` (dari LAN) dan `http://localhost:8765` (dari Mac).
  - Log: `/Users/isana/.claude/run/sk-lan.log`
  - Periksa: `ccd status | grep sk-lan` dan `ccd logs sk-lan`
  - Tanpa `ccd`: `lsof -nP -iTCP:8765 -sTCP:LISTEN`
  - Hentikan: `ccd stop sk-lan`, atau tanpa `ccd`: `kill 9646`
  - Jalankan ulang: `cd /Users/isana/orca/projects/setengah-kopling && ccd start sk-lan python3 -m http.server 8765 --bind 0.0.0.0`
  - Tanpa `ccd`: `nohup python3 -m http.server 8765 --bind 0.0.0.0 </dev/null >/tmp/sk-lan.log 2>&1 & disown`
- `sk-probe` (server halaman probe di port 8766) sudah dihentikan. Halaman probe ada di scratchpad sesi dan bukan bagian proyek.

## Cara melanjutkan

1. Baca berkas ini, lalu `HANDOFF.md` di akar repo, terutama bagian 2 (LAN), 4 (verifikasi dan snippet), dan 6 (Langkah 1–6).
2. Cek server masih hidup: `curl -s -o /dev/null -w '%{http_code}\n' http://192.168.110.21:8765/` harus `200`. Cek juga IP Mac: `ipconfig getifaddr en0`.
3. Tanyakan ke pemilik:
   - apakah `isSecureContext` sudah `true` di Windows (Cara 1 atau Cara 2)
   - keluaran snippet shifter, merek/model, dan saklar mode
4. Begitu datanya ada, mulai Langkah 1: desain mapping shifter berdasarkan data itu. Sesuai alur kerja pemilik:
   - kartu maksud lalu brainstorming
   - plan
   - sprint contract di `docs/superpowers/contracts/`
   - implementasi per task, dengan review dan QA browser (Playwright) tiap task
5. Jangan commit berkas proyek kecuali pemilik memintanya. Jawab pemilik dalam bahasa Indonesia.
