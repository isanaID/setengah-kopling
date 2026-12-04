# Kontrak sprint: pisahkan kode grafis dari kode fisika (2026-12-04)

Rencana: `docs/superpowers/plans/2026-12-04-render-split.md`. Ini refactor tanpa perubahan perilaku:
semua yang pemain lihat dan rasakan harus sama dengan `main` sebelum refactor (pembanding: commit
`7b7945d`, isi kode sama dengan `6ce3a1e`). Pembanding diambil dengan `git archive 7b7945d` ke
`mktemp -d`, lalu disajikan di port lain.

## MUST

- [ ] `MUST` **M1 Layar menu tetap sama**: pemain yang membuka halaman melihat bundaran dengan lalu
  lintas yang bergerak di belakang menu, sama seperti sebelumnya.
  - **Verify:** buka versi lama dan baru berdampingan (viewport 1280x720). Tunggu 3 detik. Ambil
    screenshot. Hitung isi scene: jumlah `Mesh` per jenis geometri dan total vertex (lama:
    `__sim.car.mesh.parent`; baru: `__sim.view.scene`).
  - **Expected:** jumlah mesh dan vertex sama persis. Screenshot memperlihatkan langit, bundaran,
    rambu, pohon, rumah, dan mobil AI yang bergerak, tanpa objek hilang atau dobel.
  - **Playwright:** yes

- [ ] `MUST` **M2 Tampilan kokpit tetap sama**: pemain yang memulai skenario melihat dasbor, kap,
  pilar, spion, dan setir dari kursi kanan, sama seperti sebelumnya.
  - **Verify:** mulai "Bundaran: belok kiri" di kedua versi. Ambil screenshot di frame awal. Lalu
    tahan tombol D (setir kanan; `Input.override` tidak menerima `steer`, `src/input.js:28`) dan
    ambil screenshot lagi. Tekan Z lalu C (tengok kiri dan kanan).
  - **Expected:** screenshot awal kedua versi sama (selain mobil AI yang posisinya acak). Setir
    berputar searah jarum jam saat belok kanan. Kamera menengok seperti sebelumnya.
  - **Playwright:** yes

- [ ] `MUST` **M3 Mobil miring dan naik di tanjakan seperti sebelumnya**: di "Latihan tanjakan",
  kamera ikut naik dan menunduk/menengadah mengikuti lereng.
  - **Verify:** mulai "Latihan tanjakan" di kedua versi, jalankan mobil ke lereng 12% (gigi 1, gas)
    atau setel pose dengan `__sim.car.reset(x, z, h)` di beberapa titik lereng. Baca posisi dan
    rotasi mesh mobil pemain (lama: `__sim.car.mesh`; baru: mesh pemain di `__sim.view`).
  - **Expected:** `position.y` dan `rotation.x` sama persis untuk pose yang sama. Screenshot
    kokpit di lereng sama.
  - **Playwright:** yes

- [ ] `MUST` **M4 Lampu dan sein mobil AI tetap menyala**: pemain melihat lampu rem dan sein mobil
  AI berkedip saat mendekati dan keluar bundaran.
  - **Verify:** di menu (lalu lintas 8 mobil), amati beberapa detik. Baca warna material lampu rem
    dan sein mobil AI di scene.
  - **Expected:** ada mobil dengan sein menyala (`0xffa000`) yang berkedip, dan lampu rem menyala
    (`0xff2020`) saat mobil mengerem.
  - **Playwright:** yes

- [ ] `MUST` **M5 Mobil AI yang hilang tidak meninggalkan mesh**: lalu lintas berganti terus tanpa
  mobil "hantu" yang diam di jalan.
  - **Verify:** biarkan menu terbuka 60 detik, catat jumlah mesh mobil AI di scene tiap 5 detik.
    Mulai lalu akhiri skenario dengan lalu lintas berbeda ("Bundaran ramai", lalu "Latihan
    tanjakan").
  - **Expected:** jumlah grup mobil AI di scene selalu sama dengan `__sim.traffic.cars.length`.
  - **Playwright:** yes

- [ ] `MUST` **M6 Slider FOV tetap mengubah sudut pandang**.
  - **Verify:** ubah slider "FOV" di menu, mulai skenario.
  - **Expected:** sudut pandang melebar atau menyempit, dan nilainya bertahan sesudah reload.
  - **Playwright:** yes

- [ ] `MUST` **M7 Kode fisika bisa diuji tanpa three.js**: pengembang di Windows bisa menjalankan
  test Node untuk gerak mobil, jalan, dan lalu lintas.
  - **Verify:** `npm test`. Lalu `grep -n "from 'three'" src/car.js src/world.js src/traffic.js`.
  - **Expected:** semua test lulus, termasuk test baru yang mengimpor `src/car.js`, `src/world.js`,
    dan `src/traffic.js` langsung. `grep` tidak mencetak apa pun.
  - **Playwright:** no

- [ ] `MUST` **M8 Tanpa error baru**: halaman memuat dan bermain tanpa error di Console, dan handle
  debug tetap lengkap.
  - **Verify:** muat ulang paksa, buka menu, mainkan satu skenario sampai selesai atau Esc.
  - **Expected:** Console tanpa error. `window.__sim` tetap punya `car`, `traffic`, `input`, `ffb`,
    `gate`, `startScenario`, `SCENARIOS`, `exam`, ditambah `view`.
  - **Playwright:** yes

## SHOULD

- [ ] `SHOULD` **S1 Test tanjakan memakai konstanta asli**: `tests/hills.test.js` mengimpor `GEO`
  dari `src/world.js` dan `CAR` dari `src/car.js`, bukan salinannya.
  - **Verify:** baca berkasnya, jalankan `node --test tests/hills.test.js`.
  - **Expected:** tidak ada lagi komentar "Disalin dari ... mengimpor 'three'"; test lulus.
  - **Playwright:** no

- [ ] `SHOULD` **S2 Peta kode diperbarui**: `HANDOFF.md` §3 mencantumkan berkas baru dan menandai
  berkas mana yang grafis dan mana yang fisika; butir pemisahan di §2 tidak lagi menyebut
  pemisahan sebagai pekerjaan yang belum selesai.
  - **Verify:** baca §2 dan §3.
  - **Expected:** `src/car-mesh.js`, `src/world-scene.js`, `src/render.js` tercantum di §3; §2
    menunjuk ke §3.
  - **Playwright:** no

## Cakupan

- M1–M6 dan M8 menjaga perilaku yang ada (refactor).
- M7 adalah satu-satunya kemampuan baru, dan alasan refactor ini: Mac dan Windows menyunting
  berkas yang berbeda, dan fisika bisa diuji di Node.
