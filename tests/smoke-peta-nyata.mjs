// Smoke integrasi peta nyata (Task 12). Bukan bagian `npm test` (butuh Chrome dan server statis).
// Jalankan sesudah `bunx serve -l 8765 .` di akar repo:
//   PLAYWRIGHT_CORE=/path/ke/node_modules/playwright-core node tests/smoke-peta-nyata.mjs
// Opsi env: SK_URL (bawaan http://localhost:8765/), OUT (folder bukti, bawaan .playwright-mcp/task12).
// Lewat titik masuk nyata: klik "Mulai Dago" di menu, lalu teleport tiap 50 m sepanjang session.route
// dan tunggu petaknya sebelum roadQuery. Menegaskan (a) zona road di tiap titik, (b) car.y naik
// ≥ 20 m dari A ke B, (c) petak siap ≤ 30, (d) HUD "Sampai di B"; lalu Esc dan skenario bundaran
// pertama dari menu. Terakhir: dengan IndexedDB yang gagal dibuka, Dago tetap terdaftar.
import { createRequire } from 'node:module'
import fs from 'node:fs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const SK_URL = process.env.SK_URL || 'http://localhost:8765/'
const OUT = process.env.OUT || new URL('../.playwright-mcp/task12/', import.meta.url).pathname
const STEP_M = 50
const OVERPASS_HOSTS = /^https:\/\/(overpass-api\.de|maps\.mail\.ru|overpass\.private\.coffee)\//
const MAX_READY = 30
const MIN_CLIMB_M = 20

/** Titik tiap STEP_M m sepanjang rute (plus B), dengan arah dan lon/lat yang diinterpolasi. */
function walkPoints(route, lonlat, stepM) {
  const pts = []
  let segStart = 0    // arc length at the start of this segment
  let next = 0        // arc length of the next point to emit
  for (let i = 0; i + 3 < route.length; i += 2) {
    const [x0, z0, x1, z1] = [route[i], route[i + 1], route[i + 2], route[i + 3]]
    const len = Math.hypot(x1 - x0, z1 - z0)
    const h = Math.atan2(x1 - x0, z1 - z0)
    const [a, b] = [lonlat[i / 2], lonlat[i / 2 + 1]]
    for (; next < segStart + len; next += stepM) {
      const t = (next - segStart) / len
      pts.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, h, lonlat: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] })
    }
    segStart += len
  }
  const n = route.length
  pts.push({ x: route[n - 2], z: route[n - 1], h: pts.at(-1)?.h ?? 0, lonlat: lonlat[lonlat.length - 1] })
  return pts
}

/** Di halaman: teleport ke tiap titik, tunggu petaknya, catat zona, tinggi, dan jumlah petak. */
async function walkRoute({ stepM, pts }) {
  const s = window.__sim.map
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()))
  const out = { points: pts.length, zones: {}, nonRoad: [], maxReady: 0, maxTracked: 0, unsettled: [] }
  for (const [i, p] of pts.entries()) {
    window.__sim.car.reset(p.x, p.z, p.h)
    s.streamer.update(p.x, p.z)
    const key = s.world.tileKeyAt(p.x, p.z)
    let status = s.streamer.status(key)
    for (let k = 0; k < 600 && status !== 'ready' && status !== 'failed'; k++) {
      if (status === 'loading') status = await s.streamer.whenSettled(key)
      else { await frame(); status = s.streamer.status(key) }
    }
    await frame(); await frame()   // the HUD's route guide reads the car on each frame
    if (status !== 'ready') out.unsettled.push({ i, key, status })
    const q = s.world.roadQuery(p.x, p.z)
    out.zones[q.zone] = (out.zones[q.zone] ?? 0) + 1
    if (q.zone !== 'road') out.nonRoad.push({ i, alongM: i * stepM, lonlat: p.lonlat.map((v) => +v.toFixed(6)), zone: q.zone, key })
    const states = [...s.streamer.state.values()]
    out.maxReady = Math.max(out.maxReady, states.filter((v) => v === 'ready').length)
    out.maxTracked = Math.max(out.maxTracked, states.length)
    if (i === 0) out.a = { heightAt: s.world.heightAt(p.x, p.z), carY: window.__sim.car.y }
  }
  const b = pts.at(-1)
  out.b = { heightAt: s.world.heightAt(b.x, b.z), carY: window.__sim.car.y }
  for (let k = 0; k < 10; k++) await frame()
  out.hud = { main: document.getElementById('instrMain').textContent, route: document.getElementById('routeText').textContent }
  out.toasts = [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent)
  return out
}

function check(results, name, ok, detail) {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`, JSON.stringify(detail))
}

async function startDago(page, results) {
  const zip = page.waitForResponse((r) => r.url().endsWith('assets/maps/dago.peta.zip'))
  await page.getByRole('button', { name: 'Mulai Dago' }).click()
  const res = await zip
  await page.waitForFunction(() => window.__sim?.map?.name === 'Dago', null, { timeout: 60000 })
  const body = await res.body()
  check(results, 'sample zip served by the static server', res.status() === 200, { status: res.status(), bytes: body.length })
  return page.evaluate(() => ({ world: window.__sim.world.id ?? 'real', name: window.__sim.map.name, routeM: Math.round(window.__sim.map.route.length / 2) }))
}

async function roundaboutAfter(page) {
  await page.keyboard.press('Escape')
  await page.locator('#scnList .scn').first().click()
  await page.waitForTimeout(1500)
  return page.evaluate(() => ({
    worldId: window.__sim.world.id, map: window.__sim.map, examRunning: !!window.__sim.exam,
    instruction: document.getElementById('instrMain').textContent, examInstruction: window.__sim.exam?.instruction() ?? null,
    routeTextShown: !document.getElementById('instrSub').classList.contains('hidden'),
    menuHidden: document.getElementById('menu').classList.contains('hidden'),
  }))
}

/** A fresh context (empty IndexedDB), HTTP cache off over CDP, page errors collected into `errors`. */
async function openPage(browser, errors, initScript = null) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  if (initScript) await ctx.addInitScript(initScript)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  // The browser asks for /favicon.ico on its own and the repo has none; that 404 is not the app's.
  // A failed request to an Overpass mirror (502/504 when the public servers are busy) is network noise, as in
  // smoke 2 (KNOWN_NETWORK_NOISE); the app falls back to the next mirror. Page errors are never filtered.
  page.on('console', (m) => {
    const url = m.location().url
    if (m.type() === 'error' && !url.endsWith('/favicon.ico') && !OVERPASS_HOSTS.test(url)) errors.push(`${m.text().slice(0, 300)} @ ${url}`)
  })
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Network.clearBrowserCache')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await page.goto(SK_URL, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__sim, null, { timeout: 30000 })
  return page
}

/** Walks the Dago route and checks (a)–(d); returns the walk for smoke.json. */
async function driveDago(page, results) {
  const route = await page.evaluate(() => ({ xz: [...window.__sim.map.route], lonlat: window.__sim.map.routeLonLat }))
  const walk = await page.evaluate(walkRoute, { stepM: STEP_M, pts: walkPoints(route.xz, route.lonlat, STEP_M) })
  await page.screenshot({ path: `${OUT}/02-dago-at-b.png` })
  const climb = walk.b.heightAt - walk.a.heightAt
  const carRise = walk.b.carY - walk.a.carY
  check(results, '(a) every route point is road', walk.nonRoad.length === 0 && walk.unsettled.length === 0, { zones: walk.zones, nonRoad: walk.nonRoad, unsettled: walk.unsettled })
  check(results, '(b) car.y rises at least 20 m from A to B', carRise >= MIN_CLIMB_M, { a: walk.a, b: walk.b, carYRiseM: +carRise.toFixed(1), heightAtRiseM: +climb.toFixed(1) })
  check(results, '(c) ready tiles never above 30', walk.maxReady <= MAX_READY, { maxReady: walk.maxReady, maxTracked: walk.maxTracked })
  check(results, '(d) HUD reaches Sampai di B', walk.hud.route === 'Sampai di B', { hud: walk.hud, toasts: walk.toasts })
  return walk
}

/** IndexedDB that cannot be opened: the Dago sample is still listed and the store error shows. */
async function blockedStoreCheck(browser, results) {
  const errors = []
  const page = await openPage(browser, errors, () => {
    IDBFactory.prototype.open = () => { throw new DOMException('blocked for the smoke', 'InvalidStateError') }
  })
  await page.waitForFunction(() => !document.getElementById('mapError').classList.contains('hidden'), null, { timeout: 10000 })
  const seen = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('#mapList li')].map((li) => li.innerText), error: document.getElementById('mapError').textContent,
  }))
  check(results, 'Dago stays listed when IndexedDB fails, with the store error shown', seen.rows.some((r) => /Dago/.test(r) && /contoh/.test(r)) && seen.error !== '', seen)
  await page.context().close()
}

async function runChecks(browser, results) {
  const errors = []
  const page = await openPage(browser, errors)
  const row = await page.locator('#mapList li', { hasText: 'Dago' }).first().innerText()
  check(results, 'Dago is listed with IndexedDB empty', /Dago/.test(row) && /contoh/.test(row), { row })
  const started = await startDago(page, results)
  await page.keyboard.press('KeyF')
  await page.waitForTimeout(600)
  const fps = await page.locator('#fps').innerText()
  check(results, 'FPS overlay shows the count since the drive started', /· sejak mulai: \d+$/.test(fps), { fps })
  await page.screenshot({ path: `${OUT}/01-dago-start.png` })
  const walk = await driveDago(page, results)
  const scn = await roundaboutAfter(page)
  await page.screenshot({ path: `${OUT}/03-roundabout-after.png` })
  const examShown = scn.instruction !== '' && scn.instruction === scn.examInstruction
  check(results, 'roundabout scenario runs after the map', scn.worldId === 'roundabout' && scn.map === null && scn.examRunning && examShown && scn.menuHidden && !scn.routeTextShown, scn)
  check(results, 'no page errors', errors.length === 0, { errors })
  await blockedStoreCheck(browser, results)
  fs.writeFileSync(`${OUT}/smoke.json`, JSON.stringify({ when: new Date().toISOString(), started, walk, results }, null, 1))
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
  const results = []
  try {
    await runChecks(browser, results)
  } finally {
    await browser.close()
  }
  const failed = results.filter((r) => !r.ok)
  console.log(failed.length ? `SMOKE FAIL: ${failed.map((r) => r.name).join('; ')}` : `SMOKE PASS: ${results.length} checks`)
  process.exitCode = failed.length ? 1 : 0
}

await main()
