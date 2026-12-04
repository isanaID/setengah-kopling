# Rencana: pisahkan kode grafis dari kode fisika (2026-12-04)

Kontrak: `docs/superpowers/contracts/2026-12-04-render-split-contract.md`.

## Tujuan

Pemilik mengerjakan fisika, input, dan uji hardware di PC Windows, dan aset grafis di Mac (HANDOFF §2,
"Pembagian kerja Mac dan Windows"). Sekarang `src/car.js`, `src/world.js`, dan `src/traffic.js`
mencampur logika dengan mesh three.js, dan setup render ada di `src/main.js`. Akibatnya kedua mesin
menyunting berkas yang sama, dan fisika mobil, jalan, serta lalu lintas tidak bisa diuji di Node
(test menyalin konstanta, `tests/hills.test.js:9` dan `:66`).

Sesudah refactor ini:

- Berkas fisika dan logika tidak mengimpor three.js dan bisa dimuat di Node.
- Berkas grafis hanya membaca state fisika, tidak mengubahnya.
- `src/main.js` tidak lagi mengimpor three.js; ia memanggil satu fungsi dari `src/render.js`.

## Bukan tujuan

- Tidak ada perubahan tampilan, perilaku, angka fisika, atau UI.
- Minimap (`drawMinimap` di `src/main.js`, kanvas 2D) dan HUD tetap di `src/main.js`.
- Tidak ada aset grafis baru dan tidak ada folder `assets/` di task ini.

## Bentuk akhir

| Berkas | Isi | three.js |
|---|---|---|
| `src/car.js` | `CAR`, `PlayerCar` (fisika saja: `x`, `z`, `h`, `y`, `pitch`, `v`, `wheelDeg`, `roadWheel`, `drivetrain`, ...) | tidak |
| `src/car-mesh.js` (baru) | `makeCarMesh`, `setLamps`, `makeCockpit`, `PlayerCarView`, `TrafficView` | ya |
| `src/world.js` | `GEO`, `ARMS`, `leftOf`, `wrapAngle`, `angDiff`, `armLanePoint`, `exitNumber`, `buildPath`, `samplePath`, `roadQuery` | tidak |
| `src/world-scene.js` (baru) | `buildScene` dan semua helper geometri scene | ya |
| `src/traffic.js` | `Traffic` (AI saja; tiap mobil menyimpan `x`, `z`, `h`, dan status lampu) | tidak |
| `src/render.js` (baru) | `createView(canvas, fov)`: renderer, scene, kamera, `buildScene`, view mobil pemain dan lalu lintas, resize, `render()` | ya |
| `src/main.js` | Wiring, loop, HUD, minimap, audio, menu | tidak |

## Task

Satu task, karena semua bagian menyentuh `src/main.js` dan tidak ada yang bisa dikerjakan terpisah.

**Task 1: pisahkan grafis dari fisika.** Brief: `.superpowers/sdd/render-split/task-1-brief.md`
(lokal, tidak masuk git). TDD: test Node yang mengimpor `src/car.js`, `src/world.js`, dan
`src/traffic.js` ditulis dulu dan merah, karena ketiganya sekarang mengimpor `'three'`.

**Task 2 (integrasi dan dokumen):** QA Playwright atas seluruh kontrak, membandingkan versi baru
dengan `7b7945d`, lalu `HANDOFF.md` §2 dan §3 diperbarui (S2).

## Gerbang

- `npm test` lulus, termasuk test baru (M7).
- QA Playwright atas M1–M6 dan M8 lulus dengan pembanding versi lama, oleh evaluator terpisah.
- Uji performa di Windows tidak menjadi gerbang task ini, karena jumlah mesh dan vertex tidak
  berubah (M1). Kalau QA menemukan beda jumlah, gerbang ini dibuka lagi.
