// Smoke integrasi sprint peta 2 (Task 8). Bukan bagian `npm test` (butuh Chrome dan server statis).
// Jalankan sesudah `python3 -m http.server 8765 --bind 127.0.0.1` (atau `bunx serve -l 8765 .`) di akar repo:
//   PLAYWRIGHT_CORE=/path/ke/node_modules/playwright-core node tests/smoke-peta-nyata-2.mjs
// Opsi env: SK_URL (bawaan http://localhost:8765/), OUT (folder bukti, bawaan .playwright-mcp/sprint2-final).
// Lewat titik masuk nyata: klik "Mulai Dago" di menu. Menegaskan (a) rem tangan terkunci di A dan lepas
// dengan Space yang ditahan, (e) putaran rute sampai "Sampai di B", (b) simpang 1–6 dari evaluasi Task 0
// (junctionAt dan cincin roadQuery), (c) tidak ada dua simpang ≤ 0,3 m, (d) roll di titik lereng tanah,
// (g) tangkapan layar kursi + atas di 13 titik Task 0, lalu (f) bundaran tanpa roll dan tanpa tag.
import { createRequire } from 'node:module'
import fs from 'node:fs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const SK_URL = process.env.SK_URL || 'http://localhost:8765/'
const OUT = process.env.OUT || new URL('../.playwright-mcp/sprint2-final/', import.meta.url).pathname
const STEP_M = 50
const STILL_MS = 3000          // (a) the car must not move for this long with throttle held in N
const STILL_TOL_M = 0.01
const RELEASE_MAX_MS = 3000    // (a) hold Space at most this long for the tag to hide (D2)
const DUP_JUNCTION_M = 0.3     // (c)
// Any console error whose text names an Overpass host passes (mirrors answering 502/504, and the app's
// "No Overpass server gave the roads" log when all fail); never a pageerror. Broad on purpose: see task-8-rereview.md N1.
const KNOWN_NETWORK_NOISE = /^(?!pageerror)[\s\S]*(overpass-api\.de|maps\.mail\.ru|private\.coffee)/
const MIN_ROLL_DEG = 1         // (d) at the ground-slope point (D6)

// Task 0 camera points on the 2026-12-07 pack (evaluation file, table "Titik kamera dan patokan tikungan").
// Points 1–6 are junctions; 5 and 6 sit on a tile edge.
const POINTS = [
  { n: 1, name: 'Teuku Umar x Djuanda', x: -302.09, z: 1161.91, junction: true },
  { n: 2, name: 'Djuanda x Dipatiukur', x: -244.19, z: 465.79, junction: true },
  { n: 3, name: 'Djuanda x Tubagus Ismail', x: -160.59, z: 273.39, junction: true },
  { n: 4, name: 'Hasanudin x Tengku Angkasa', x: 5.92, z: 1534.12, junction: true },
  { n: 5, name: 'Ganesha x Djuanda (tile edge)', x: -328.99, z: 1412.82, junction: true },
  { n: 6, name: 'Tamansari x Ganesha (tile edge)', x: -834.08, z: 1419.51, junction: true },
  { n: 7, name: 'way joint Teuku Umar', x: 53.61, z: 1202.01 },
  { n: 8, name: 'way joint Jalan Layang Mochtar', x: -16.78, z: 1990.32 },
  { n: 9, name: 'bend residential 337086862', x: 151.79, z: -728.28 },
  { n: 10, name: 'bend service 565267379', x: 475.59, z: -1087.82 },
  { n: 11, name: 'route service -> Hasanudin', x: -277.63, z: 1529.75 },
  { n: 12, name: 'route Hasanudin -> Djuanda', x: -337.40, z: 1525.35 },
  { n: 13, name: 'Gang III 337211224 node 36', x: 111.70, z: 686.49 },
]
// Largest |roll| on the Dago route (task-6-report.md:51); it comes from a 17.75 % ground slope (:53-56).
const ROLL_POINT = { x: 444.34, z: -1114.48, h: 169 * Math.PI / 180 }

/** In the page: frame/teleport helpers shared by the sections, as window.__smoke. */
function installHelpers() {
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()))
  const sim = window.__sim
  const drawn = (key) => !!sim.view.scene.getObjectByName(`tile-${key}`)
  /** Tile keys at (x, z) and at ±padM along x and z. */
  function keysAround(x, z, padM) {
    const w = sim.map.world
    const offsets = [[0, 0], [padM, 0], [-padM, 0], [0, padM], [0, -padM]]
    return [...new Set(offsets.map(([dx, dz]) => w.tileKeyAt(x + dx, z + dz)))]
  }
  /** Teleport, then wait (≤ timeoutMs) until every tile in keysAround is ready and drawn; re-place on it. */
  async function place(x, z, h, padM = 0, timeoutMs = 30000) {
    const s = sim.map
    sim.car.reset(x, z, h)
    s.streamer.update(x, z)
    const keys = keysAround(x, z, padM)
    const t0 = performance.now()
    while (performance.now() - t0 < timeoutMs && !keys.every((k) => s.streamer.status(k) === 'ready' && drawn(k))) await frame()
    sim.car.reset(x, z, h)
    return { keys: keys.map((k) => `${k}:${s.streamer.status(k)}${drawn(k) ? ':drawn' : ''}`), waitMs: Math.round(performance.now() - t0) }
  }
  const readyTiles = () => [...sim.map.streamer.state].filter(([, v]) => v === 'ready').map(([k]) => k)
  // The `junction` answer lives only in the kerb-corner slivers outside every carriageway (0.16 to 1.77 m²
  // at junctions 1–6, measured 2026-12-07), which the 96-point ring often misses. Fallback: a 0.1 m grid.
  function junctionGrid(w, j) {
    const halfM = 12
    const stepM = 0.1
    let count = 0
    let nearest = null
    for (let ix = -halfM / stepM; ix <= halfM / stepM; ix++) {
      for (let iz = -halfM / stepM; iz <= halfM / stepM; iz++) {
        const [dx, dz] = [ix * stepM, iz * stepM]
        const q = w.roadQuery(j.x + dx, j.z + dz)
        if (q.zone !== 'road' || q.junction !== j.id) continue
        count++
        const d = Math.hypot(dx, dz)
        if (!nearest || d < nearest.d) nearest = { d: +d.toFixed(2), x: +(j.x + dx).toFixed(2), z: +(j.z + dz).toFixed(2), road: q.road?.name ?? null }
      }
    }
    return { halfM, stepM, hits: count, areaM2: +(count * stepM * stepM).toFixed(2), nearest }
  }
  window.__smoke = { frame, place, readyTiles, junctionGrid }
}

/** In the page: tag shown, car position, speed, gear, rpm and throttle. */
function carState() {
  const el = document.getElementById('handbrakeTag')
  const { car, input } = window.__sim
  return {
    tagOn: el.classList.contains('on'), tagDisplay: getComputedStyle(el).display,
    x: car.x, z: car.z, v: car.v, gear: car.gear, rpm: Math.round(car.drivetrain.rpm), throttle: input.state.throttle,
  }
}

/** In the page: wait for the start tile, then the handbrake tag (≤ 30 s). */
async function waitStartLatched() {
  const s = window.__sim.map
  const key = s.world.tileKeyAt(s.start.x, s.start.z)
  const el = document.getElementById('handbrakeTag')
  const t0 = performance.now()
  while (performance.now() - t0 < 30000 && !(s.streamer.status(key) === 'ready' && el.classList.contains('on'))) await window.__smoke.frame()
  return { key, status: s.streamer.status(key), tagOn: el.classList.contains('on'), waitMs: Math.round(performance.now() - t0) }
}

/** In the page: junction nearest (x, z) within 5 m, junctionAt at its centre, ring samples, closest pair. */
async function junctionCheck({ x, z }) {
  const w = window.__sim.map.world
  const nearest = (list) => list.map((j) => ({ j, d: Math.hypot(j.x - x, j.z - z) })).filter((e) => e.d <= 5).sort((a, b) => a.d - b.d)[0] ?? null
  const t0 = performance.now()
  let hit = null
  let at = null
  while (performance.now() - t0 < 10000) {
    hit = nearest(w.junctions())
    at = hit && w.junctionAt(hit.j.x, hit.j.z)
    if (hit && at?.id === hit.j.id) break
    await window.__smoke.frame()
  }
  const pollMs = Math.round(performance.now() - t0)
  if (!hit) return { found: false, pollMs, readyTiles: window.__smoke.readyTiles() }
  const { j } = hit
  const samples = []
  for (const r of [0.5, 1, 2, 4, 6, 8]) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * 2 * Math.PI
      const q = w.roadQuery(j.x + r * Math.cos(a), j.z + r * Math.sin(a))
      samples.push({ r, deg: k * 22.5, zone: q.zone, junction: q.junction ?? null })
    }
  }
  const ringHits = samples.filter((s) => s.zone === 'road' && s.junction === j.id)
  return {
    found: true, pollMs, id: j.id, x: +j.x.toFixed(2), z: +j.z.toFixed(2), distM: +hit.d.toFixed(2), tiles: j.tiles,
    junctionAt: at, ringHits: ringHits.length, firstRingHit: ringHits[0] ?? null,
    grid: ringHits.length ? null : window.__smoke.junctionGrid(w, j), samples: ringHits.length ? undefined : samples,
  }
}

/** In the page: closest pair among junctions() (O(n²); n is a few hundred). */
function closestJunctionPair() {
  const list = window.__sim.map.world.junctions()
  let best = { d: Infinity, a: null, b: null }
  for (let i = 0; i < list.length; i++) {
    for (let k = i + 1; k < list.length; k++) {
      const d = Math.hypot(list[i].x - list[k].x, list[i].z - list[k].z)
      if (d < best.d) best = { d, a: list[i], b: list[k] }
    }
  }
  const brief = (j) => j && { id: j.id, x: +j.x.toFixed(2), z: +j.z.toFixed(2), tiles: j.tiles }
  return { count: list.length, minM: +best.d.toFixed(3), a: brief(best.a), b: brief(best.b) }
}

/** Points every STEP_M m along the route plus B, with the segment heading (copied from smoke-peta-nyata.mjs). */
function walkPoints(route, stepM) {
  const pts = []
  let segStart = 0
  let next = 0
  for (let i = 0; i + 3 < route.length; i += 2) {
    const [x0, z0, x1, z1] = [route[i], route[i + 1], route[i + 2], route[i + 3]]
    const len = Math.hypot(x1 - x0, z1 - z0)
    const h = Math.atan2(x1 - x0, z1 - z0)
    for (; next < segStart + len; next += stepM) {
      const t = (next - segStart) / len
      pts.push({ x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, h })
    }
    segStart += len
  }
  const n = route.length
  pts.push({ x: route[n - 2], z: route[n - 1], h: pts.at(-1)?.h ?? 0 })
  return pts
}

/** In the page: teleport along the route, waiting for each tile, then read the HUD at B. */
async function walkRoute(pts) {
  const s = window.__sim.map
  const out = { points: pts.length, nonRoad: 0, unsettled: 0 }
  for (const p of pts) {
    window.__sim.car.reset(p.x, p.z, p.h)
    s.streamer.update(p.x, p.z)
    const key = s.world.tileKeyAt(p.x, p.z)
    let status = s.streamer.status(key)
    for (let k = 0; k < 600 && status !== 'ready' && status !== 'failed'; k++) {
      if (status === 'loading') status = await s.streamer.whenSettled(key)
      else { await window.__smoke.frame(); status = s.streamer.status(key) }
    }
    await window.__smoke.frame(); await window.__smoke.frame()   // the HUD's route guide reads the car each frame
    if (status !== 'ready') out.unsettled++
    if (s.world.roadQuery(p.x, p.z).zone !== 'road') out.nonRoad++
  }
  for (let k = 0; k < 10; k++) await window.__smoke.frame()
  out.hud = { main: document.getElementById('instrMain').textContent, route: document.getElementById('routeText').textContent }
  return out
}

function check(results, name, ok, detail) {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`, JSON.stringify(detail))
}

/** Runs one section and prints its elapsed time (D8). */
async function section(timings, name, fn) {
  const t0 = Date.now()
  try {
    return await fn()
  } finally {
    timings[name] = +((Date.now() - t0) / 1000).toFixed(1)
    console.log(`[time] ${name}: ${timings[name]} s`)
  }
}

async function openPage(browser, errors) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e).slice(0, 300)}`))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.location().url.endsWith('/favicon.ico')) errors.push(`${m.text().slice(0, 300)} @ ${m.location().url}`)
  })
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Network.clearBrowserCache')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await page.goto(SK_URL, { waitUntil: 'load' })
  await page.waitForFunction(() => !!window.__sim, null, { timeout: 30000 })
  return page
}

async function startDago(page) {
  await page.getByRole('button', { name: 'Mulai Dago' }).click()
  await page.waitForFunction(() => window.__sim?.map?.name === 'Dago', null, { timeout: 60000 })
  await page.evaluate(installHelpers)
}

/** (a) Tag on at A, car still for 3 s with throttle held in N, Space held until the tag hides (D2). */
async function checkHandbrake(page, results) {
  const latched = await page.evaluate(waitStartLatched)
  const before = await page.evaluate(carState)
  await page.screenshot({ path: `${OUT}/00-dago-start-handbrake.png` })
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(STILL_MS / 2)
  const mid = await page.evaluate(carState)
  await page.waitForTimeout(STILL_MS / 2)
  const after = await page.evaluate(carState)
  await page.keyboard.up('KeyW')
  const movedM = Math.hypot(after.x - before.x, after.z - before.z)
  const tagShown = before.tagOn && before.tagDisplay !== 'none' && after.tagOn
  check(results, '(a1) handbrake tag shows at A and the car stays still 3 s with throttle in N',
    tagShown && movedM < STILL_TOL_M && mid.throttle === 1 && mid.gear === 'N' && after.gear === 'N',
    { latched, before, mid, after, movedM: +movedM.toFixed(4) })
  const t0 = Date.now()
  await page.keyboard.down('Space')
  let state = await page.evaluate(carState)
  while (state.tagOn && Date.now() - t0 < RELEASE_MAX_MS) {
    await page.waitForTimeout(50)
    state = await page.evaluate(carState)
  }
  const heldMs = Date.now() - t0
  await page.keyboard.up('Space')
  await page.waitForTimeout(300)
  const released = await page.evaluate(carState)
  check(results, '(a2) holding Space hides the tag', !released.tagOn && released.tagDisplay === 'none',
    { heldMs, released })
}

/** (e) The sprint 1 route run still reaches "Sampai di B". */
async function checkRoute(page, results) {
  const route = await page.evaluate(() => [...window.__sim.map.route])
  const walk = await page.evaluate(walkRoute, walkPoints(route, STEP_M))
  await page.screenshot({ path: `${OUT}/00-dago-at-b.png` })
  check(results, '(e) a full route run reaches Sampai di B', walk.hud.route === 'Sampai di B', walk)
}

/** (b) junctionAt and the roadQuery ring at junction points 1–6; returns the closest pair seen for (c). */
async function checkJunctions(page, results) {
  let closest = { minM: Infinity }
  for (const p of POINTS.filter((q) => q.junction)) {
    const placed = await page.evaluate(({ x, z }) => window.__smoke.place(x, z, 0, 10), p)
    const j = await page.evaluate(junctionCheck, p)
    const name = `(b) junction ${p.n} ${p.name}`
    if (!j.found) check(results, `${name}: no junction within 5 m`, false, { placed, ...j })
    else {
      check(results, `${name}: junctionAt(j.x, j.z).id === j.id`, j.junctionAt?.id === j.id, { placed, id: j.id, x: j.x, z: j.z, distM: j.distM, tiles: j.tiles, junctionAt: j.junctionAt, pollMs: j.pollMs })
      const gridHits = j.grid?.hits ?? 0
      check(results, `${name}: roadQuery gives road with this junction (D5 ring, else 0.1 m grid)`, j.ringHits > 0 || gridHits > 0,
        { ringHits: j.ringHits, of: 96, firstRingHit: j.firstRingHit, grid: j.grid, samples: j.ringHits || gridHits ? undefined : j.samples })
    }
    const pair = await page.evaluate(closestJunctionPair)
    if (pair.minM < closest.minM) closest = { ...pair, atPoint: p.n }
  }
  return closest
}

/** (d) |roll| > 1° at the ground-slope point from Task 6 (D6). */
async function checkRoll(page, results) {
  const placed = await page.evaluate(({ x, z, h }) => window.__smoke.place(x, z, h, 4), ROLL_POINT)
  const roll = await page.evaluate(async () => {
    const atReset = window.__sim.car.roll
    await window.__smoke.frame(); await window.__smoke.frame()
    return { atResetDeg: +(atReset * 180 / Math.PI).toFixed(2), twoFramesLaterDeg: +(window.__sim.car.roll * 180 / Math.PI).toFixed(2) }
  })
  check(results, '(d) ground-slope point: |car.roll| > 1 deg', Math.abs(roll.atResetDeg) > MIN_ROLL_DEG,
    { point: ROLL_POINT, note: 'ground slope 17.75 %, not road crossfall (task-6-report.md:53-56)', placed, ...roll })
}

/** (g) Driver's-seat and top-view screenshots at every Task 0 point. */
async function screenshots(page, results) {
  const shots = []
  for (const p of POINTS) {
    const placed = await page.evaluate(async ({ x, z }) => {
      const r = await window.__smoke.place(x, z, 0, 10)
      const h = window.__sim.map.world.roadQuery(x, z).h ?? 0   // heading along the road under the point
      window.__sim.car.reset(x, z, h)
      for (let k = 0; k < 3; k++) await window.__smoke.frame()
      return { ...r, h: +h.toFixed(3) }
    }, p)
    const tag = String(p.n).padStart(2, '0')
    await page.screenshot({ path: `${OUT}/${tag}-seat.png` })
    await page.evaluate(async ({ x, z }) => {
      window.__sim.topView(x, z, 60)
      for (let k = 0; k < 3; k++) await window.__smoke.frame()
    }, p)
    await page.screenshot({ path: `${OUT}/${tag}-top.png` })
    await page.evaluate(() => window.__sim.topView(null))
    shots.push({ n: p.n, ...placed })
  }
  const notDrawn = shots.filter((s) => s.keys.some((k) => !k.endsWith(':drawn')))
  check(results, '(g) seat and top screenshots at all 13 Task 0 points, tiles drawn', shots.length === POINTS.length && notDrawn.length === 0,
    { out: OUT, files: shots.length * 2, notDrawn })
  return shots
}

/** (f) Back to the menu, first roundabout scenario: roll 0 and no handbrake tag. */
async function checkRoundabout(page, results) {
  await page.keyboard.press('Escape')
  await page.locator('#scnList .scn').first().click()
  await page.waitForTimeout(1500)
  const seen = await page.evaluate(async () => {
    const rolls = []
    for (let k = 0; k < 10; k++) { rolls.push(window.__sim.car.roll); await new Promise((r) => requestAnimationFrame(() => r())) }
    const el = document.getElementById('handbrakeTag')
    return { worldId: window.__sim.world.id, map: window.__sim.map, rolls, tagOn: el.classList.contains('on'), tagDisplay: getComputedStyle(el).display }
  })
  await page.screenshot({ path: `${OUT}/99-roundabout.png` })
  check(results, '(f) roundabout after the map: roll === 0 and no handbrake tag',
    seen.worldId === 'roundabout' && seen.map === null && seen.rolls.every((r) => r === 0) && !seen.tagOn && seen.tagDisplay === 'none', seen)
}

async function runChecks(browser, results, timings) {
  const errors = []
  const page = await openPage(browser, errors)
  await section(timings, 'start Dago', () => startDago(page))
  await section(timings, '(a) handbrake', () => checkHandbrake(page, results))
  await section(timings, '(e) route run', () => checkRoute(page, results))
  const closest = await section(timings, '(b) junctions 1-6', () => checkJunctions(page, results))
  check(results, '(c) no two junctions() entries within 0.3 m', closest.count >= 2 && closest.minM > DUP_JUNCTION_M, closest)
  await section(timings, '(d) roll', () => checkRoll(page, results))
  const shots = await section(timings, '(g) screenshots', () => screenshots(page, results))
  await section(timings, '(f) roundabout', () => checkRoundabout(page, results))
  // The streamer asks Overpass for tiles outside the pack, and those requests can fail: only that noise is allowed.
  const unexpected = errors.filter((e) => !KNOWN_NETWORK_NOISE.test(e))
  console.log('INFO console and page errors', JSON.stringify(errors))
  check(results, 'no page errors besides Overpass network noise', unexpected.length === 0, { unexpected })
  fs.writeFileSync(`${OUT}/smoke.json`, JSON.stringify({ when: new Date().toISOString(), timings, results, shots, errors }, null, 1))
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] })
  const results = []
  const timings = {}
  const t0 = Date.now()
  try {
    await runChecks(browser, results, timings)
  } finally {
    await browser.close()
  }
  console.log(`[time] total: ${((Date.now() - t0) / 1000).toFixed(1)} s`)
  const failed = results.filter((r) => !r.ok)
  console.log(failed.length ? `SMOKE FAIL: ${failed.map((r) => r.name).join('; ')}` : `SMOKE PASS: ${results.length} checks`)
  process.exitCode = failed.length ? 1 : 0
}

await main()
