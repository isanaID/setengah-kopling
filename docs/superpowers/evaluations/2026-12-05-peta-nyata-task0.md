# Task 0: ukur layanan dan data (2026-12-05, dari Mac, header Origin http://localhost:8765)

Petak contoh: Simpang Dago (107.6133, −6.8936) → z13 6544/4253, z16 52358/34025
(bbox z16: −6.89371, 107.61108, −6.88825, 107.61658).

| Layanan | Hasil | CORS | Waktu |
|---|---|---|---|
| Terrarium `s3.amazonaws.com/elevation-tiles-prod/terrarium/13/6544/4253.png` | 200, PNG 256×256 RGB | `Access-Control-Allow-Origin: *` | 1,09 s |
| OSRM demo, Simpang Dago → (107.6187, −6.8662) | 200, `Ok`, 4 544 m | `*` | 1,26 s |
| Overpass `overpass-api.de` | 406 dengan UA curl bawaan; 502 dengan UA browser (3 kali, 16:59 WIB) | `*` (pada 502) | 0,6 s |
| Overpass `overpass.private.coffee` | 200, 182 way | `*` | 1,78 s |
| Overpass `maps.mail.ru/osm/tools/overpass` | 200, 182 way | `*` | 13,3 s |
| Overpass `overpass.kumi.systems` | 200 tapi isi galat server (DB tidak ada) | `*` | 0,8 s |

Kelengkapan tag di petak contoh (182 way semua `highway`, termasuk footway/service):
lanes 16% · width 12% · name 27% · oneway 19% · tunnel 1% · bridge 0% · layer 1%.

## Keputusan
- Terrarium dan OSRM terjangkau dari browser → pendekatan C tetap.
- Overpass utama tidak andal saat diukur (502). → `createSources` menerima daftar endpoint Overpass
  dan pindah ke endpoint berikutnya sesudah coba ulang habis: `overpass-api.de`,
  `overpass.private.coffee`, `maps.mail.ru/osm/tools/overpass`. Jawaban 200 yang bukan JSON
  (seperti kumi) dihitung gagal. kumi tidak dimasukkan.
- Lebar dan lajur dari tag jarang (12–16%) → nilai bawaan per kelas yang dominan; ini sesuai rencana.
- Terowongan dan jembatan hampir tidak ada di petak contoh → aturan "lewati tunnel" cukup untuk sprint 1.
- Latensi Overpass 1,8–13 s per petak → prefetch live harus dimulai jauh di depan (radius muat 900 m
  pada 80 km/j memberi ±40 s).
