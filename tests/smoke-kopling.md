# Smoke integrasi kopling manual (Task 6)

Tanggal: 2026-12-01. Penguji: `qa-evaluation-agent` (Final QA Recheck digabung dengan Task 6).
Laporan lengkap ada di `.superpowers/sdd/2026-12-01-kopling/final-qa-report.md`.

Singkatan: HUD (head-up display, panel angka di layar), RPM (putaran mesin per menit), LED (lampu putaran di G29), CDP (Chrome DevTools Protocol).

## Lingkungan

- Server `http://localhost:8765` adalah `python http.server` yang tidak mengirim `Cache-Control` (`curl -sI http://localhost:8765/src/main.js` tidak memuat header itu).
- Browser Chrome 158 lewat Playwright MCP, viewport bawaan 1200×1143, terukur 61 frame per detik, tanpa gamepad (`navigator.getGamepads()` kosong), jadi semua input lewat jalur keyboard.
- Cache dimatikan lewat CDP (`Network.clearBrowserCache` dan `Network.setCacheDisabled`) sebelum muat ulang, dan `localStorage` dikosongkan. Semua modul `src/*.js` tercatat dengan `transferSize > 0`, dan `main.js` berukuran 18310 byte, sama dengan berkas di disk, jadi tidak ada berkas lama yang terpakai.
- Pedal disimulasikan dengan `window.__sim.input.override = { throttle, brake, clutch }`. Rampa pedal dibuat dengan `setInterval` di halaman yang mengubah `override.clutch` menurut waktu nyata.

## Langkah dan hasil

| # | Langkah | Hasil terukur | Status |
|---|---|---|---|
| 1 | `__sim.startScenario(__sim.SCENARIOS[0])`, tunggu 0.8 s | HUD gigi `N`, HUD RPM `800`, mesin hidup | PASS |
| 2 | Override kopling 1, tekan `Digit1` | HUD gigi `1` | PASS |
| 3 | Kopling 1 ke 0 dalam 0.3 s | Mesin mati pada 203 ms, tanda "MESIN MATI / tekan I atau tombol start" tampil pada 260 ms, HUD RPM `0` pada 2552 ms, nilai LED 0, frekuensi suara 0 | PASS |
| 4 | Tanda mesin mati ditunggu | Tanda tetap tampil di 231 sampel dari 260 ms sampai 11751 ms | PASS |
| 5 | Kopling 0 di gigi 1, tekan `KeyI` | Peringatan "Injak kopling atau pindah ke N untuk menyalakan mesin", mesin tetap mati | PASS |
| 6 | Tekan `KeyN`, lalu `KeyI` | Mesin hidup, tanda hilang, HUD RPM `800` di enam sampel selama 1.5 s | PASS |
| 7 | Kopling 1, `Digit1`, kopling turun ke 0.3 dalam 2 s, gas 0 | Kecepatan melewati 0.5 m/s pada 1301 ms, 1.749 m/s pada 5 s, HUD kecepatan `4` mph, mesin hidup terus, RPM minimum 474 | PASS |
| 8 | Kopling 0.3 (menyambung) lalu kopling 0, tekan `Digit2`; juga dari N dengan kopling 0 | Peringatan "Gigi bergesekan, injak kopling penuh dulu", HUD gigi tetap `1` atau `N` | PASS |
| 9 | HUD RPM dibandingkan dengan `Math.round(car.drivetrain.rpm)` | Selisih terbesar 5 di sekitar 100 sampel (474 sampai 6506 rpm). LED sama dengan `(rpm − 2500) / 3200` di 2839, 3931, dan 6506 rpm. Frekuensi osilator suara sama dengan `rpm / 60 · 2` | PASS |
| 10 | Override kopling 0, 0.5, 1 | Bar kopling `pC` 0%, 50%, 100% (rasio piksel 0, 0.5, 1) | PASS |
| 11 | `node --test` | 94 test, 94 lulus, kode keluar 0 | PASS |

Perintah langkah 11: `timeout -k 10s 60s node --test 'tests/*.test.js' </dev/null`.

## Screenshot

- Mesin hidup: `/private/tmp/claude-501/-Users-isana-orca-projects-setengah-kopling/0687edc2-3048-4444-9875-15b0a219cdc0/scratchpad/qa-hud-mesin-hidup-1200.png`
- Mesin mati, 0.6 s sesudah mati (peringatan "Mesin mati" masih tampil, HUD RPM 270): `/private/tmp/claude-501/-Users-isana-orca-projects-setengah-kopling/0687edc2-3048-4444-9875-15b0a219cdc0/scratchpad/qa-hud-mesin-mati-segera-1200.png`
- Mesin mati, RPM 0: `/private/tmp/claude-501/-Users-isana-orca-projects-setengah-kopling/0687edc2-3048-4444-9875-15b0a219cdc0/scratchpad/qa-hud-mesin-mati-1200.png`
- Tata letak 375 px dan 1280 px: `/private/tmp/claude-501/-Users-isana-orca-projects-setengah-kopling/0687edc2-3048-4444-9875-15b0a219cdc0/scratchpad/qa-hud-layout-375.png` dan `/private/tmp/claude-501/-Users-isana-orca-projects-setengah-kopling/0687edc2-3048-4444-9875-15b0a219cdc0/scratchpad/qa-hud-layout-1280.png`

## Console

Selama empat kali muat halaman, console hanya memuat empat error `favicon.ico` 404, tanpa `pageerror` dan tanpa warning.
