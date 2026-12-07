# Paket peta contoh

Paket di folder ini tampil di menu **Peta nyata** sebagai entri bawaan (daftarnya di
`src/sample-maps.js`). Simulator mengambilnya dari server yang sama saat **Mulai** ditekan dan tidak
menyimpannya ke IndexedDB. `tests/sample-maps.test.js` memeriksa nama, jumlah petak, dan rutenya.

## dago.peta.zip

| | |
|---|---|
| Nama di menu | Dago (18 petak · contoh) |
| Ukuran | 285 324 byte (18 petak zoom 16, rute 190 titik, 2 171 jalan, 27 di antaranya jembatan) |
| Rute | A Simpang Dago (107.6133, −6.8936) → B Terminal Dago (107.6185, −6.8669), lewat OSRM; titik yang dipakai sesudah dijepit ke jalan: A (107.613232, −6.893591), B (107.618828, −6.867206) |
| Panjang rute | 3 692 m (`index.route.lengthM`) |
| Koridor | 300 m ke tiap sisi jalan (penggeser "Width each side of the road" di kemudipeta) |
| Ketinggian dasar | 725,3 m (`index.baseHeight`); jalan naik sekitar 105 m dari A ke B |
| Dibangun | 2026-12-07 (`index.created` 2026-12-07T04:45:25.686Z), kemudipeta mode Drive, branch `feat/peta-nyata-2` (`e3b0e55`); tiap jalan membawa `bridge` dan `layer` |

Cara membangun ulang: jalankan kemudipeta (`npx vite` di `kemudipeta/app`), pilih **Drive**, set koridor
300, klik A lalu B di koordinat di atas, beri nama `Dago`, tekan **Build it**, lalu **Download map pack**.
Pembangunan memakan sekitar 8 menit karena Overpass dilayani satu permintaan pada satu waktu.
Pakai hanya server Overpass yang datanya baru: pada 2026-12-07 `overpass.private.coffee` melayani data OSM per
2026-06-01 dan `overpass.kumi.systems` menjawab halaman HTML. Paket ini dibangun dengan permintaan Overpass
yang dialihkan ke `overpass-api.de` dan `maps.mail.ru` saja; hasilnya sama jalan per jalan dengan paket
2026-12-06, ditambah medan `bridge` dan `layer`. Kalau
jumlah petak berubah, ubah juga `tiles` di `src/sample-maps.js`; test akan gagal sampai keduanya sama.

## Atribusi

Disalin apa adanya dari `index.json` paket:

- Road data © OpenStreetMap contributors (ODbL)
- Terrain: Terrarium tiles from the AWS Terrain Tiles open dataset (Mapzen, SRTM)

Data jalan berlisensi Open Database License (ODbL) 1.0, <https://www.openstreetmap.org/copyright>.
Menu simulator menampilkan atribusi yang sama di bawah daftar peta.
