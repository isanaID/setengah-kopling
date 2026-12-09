// Smoke integrasi sprint peta 3 (Task 9): lalu lintas AI di peta nyata dan peringatan di layar sempit.
// Bukan bagian `npm test` (butuh Chrome dan server statis). Jalankan sesudah `bunx serve -l 8765 .` (atau
// `python3 -m http.server 8765 --bind 127.0.0.1`) di akar repo:
//   PLAYWRIGHT_CORE=/path/ke/node_modules/playwright-core node tests/smoke-peta-nyata-3.mjs
// Opsi env: SK_URL (bawaan http://localhost:8765/), OUT (folder bukti, bawaan .playwright-mcp/sprint3-smoke).
// Lewat titik masuk nyata: pilih "Lalu lintas" di menu, klik "Mulai Dago". Menegaskan
//  (1) 8 mobil AI di Sedang dalam 5 s, semuanya di petak yang dimuat,
//  (2) 30 s simulasi: mobil bergerak dan jarak pusat minimum antar AI > 2 m,
//  (3) mobil AI di belakang pemain yang diam berhenti dengan celah > 2 m dan jarak pusat ≤ FOLLOW.stopGapM + 2 m
//      (berhenti karena pemain, bukan karena simpang atau mobil AI lain di antara keduanya),
//  (4) tidak ada mobil muncul atau hilang ≤ 250 m di dalam setengah sudut kamera,
//  (5) y mobil AI = tanah + ASPHALT_LIFT dalam 0,1 m,
//  (6) Mati memberi 0 mobil dan Ramai 12, (8) W1: peringatan rem tangan di 375x667 tidak menimpa #dash/#minimap,
//  (9) nol galat halaman. Cek 7 (kemiringan pemain, R42) dikeluarkan dari sprint (R20), jadi tidak ada di sini.
// Pemain digerakkan skrip (pose diset tiap frame, kecepatan 10 m/s) agar mobil AI muncul dan hilang terhadap pemain
// yang bergerak; kemudi, kopling, dan gigi sungguhan hanya dipakai di cek 8.
import { createRequire } from 'node:module'
import fs from 'node:fs'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const SK_URL = process.env.SK_URL || 'http://localhost:8765/'
const OUT = process.env.OUT || new URL('../.playwright-mcp/sprint3-smoke/', import.meta.url).pathname
const MEDIUM_CARS = 8          // src/map-traffic-setting.js TRAFFIC_LEVELS medium
const BUSY_CARS = 12           // busy
const SCATTER_MS = 5000        // (1), (6): cars must stand after the scatter within this time of the session start
const SIM_S = 30               // (2), (4), (5): simulated seconds (MapTraffic.time), not wall time
const WALL_LIMIT_MS = 200000   // wall guard (with the 240 s check 3 budget the run stays under the 600 s timeout) for the SIM_S run (frames are clamped to 50 ms of simulation)
const MIN_GAP_M = 2            // (2) centre distance between two AI cars
const STOP_GAP_M = 2           // (3) bumper gap of the stopped car to the stationary player
const STOP_SPEED_MS = 0.5      // (3) "at rest"
const STOP_DIST_TOL_M = 2      // (3) centre distance at rest <= FOLLOW.stopGapM (src/map-traffic.js:47, 6.5 m, read in the page) + this
const TRIAL_WALL_MS = 240000   // (3) wall budget for all trials, so the whole smoke ends well under the 600 s wrapper
const MAP_WAIT_MS = 30000      // wall limit for a session's MapTraffic to appear
const MIN_CALLS = 300          // (2b), (4): at least this many MapTraffic.update calls in the SIM_S run (frames clamp to 50 ms: ~600)
const MOVED_M = 20             // (2) a car that "moves" covers at least this path in SIM_S
const VIEW_M = 250             // (4) no appear/disappear within this distance inside the camera half-angle
const LIFT_TOL_M = 0.1         // (5)
const PLAYER_SPEED_MS = 10     // scripted player speed along the route for (2), (4), (5)
const MAX_WARN_LINES = 2       // (8)
// Any console error whose text names an Overpass host passes (mirrors answering 502/504, and the app's
// "No Overpass server gave the roads" log when all fail); never a pageerror. Same pattern as smoke-peta-nyata-2.mjs.
const KNOWN_NETWORK_NOISE = /^(?!pageerror)[\s\S]*(overpass-api\.de|maps\.mail\.ru|private\.coffee)/

// ---------------------------------------------------------------- page side (each function runs in the page)

/** In the page: frame helper, tile placement and a per-frame "driver" that sets the player pose. */
function installHelpers() {
  const sim = window.__sim
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()))
  const drawn = (key) => !!sim.view.scene.getObjectByName(`tile-${key}`)
  /** Teleport the player, then wait (≤ timeoutMs) until the tile there is ready and drawn. */
  async function place(x, z, h, timeoutMs = 30000) {
    const s = sim.map
    sim.car.reset(x, z, h)
    s.streamer.update(x, z)
    const key = s.world.tileKeyAt(x, z)
    const t0 = performance.now()
    while (performance.now() - t0 < timeoutMs && !(s.streamer.status(key) === 'ready' && drawn(key))) await frame()
    sim.car.reset(x, z, h)
    return { key, status: s.streamer.status(key), drawn: drawn(key), waitMs: Math.round(performance.now() - t0) }
  }
  let driver = null
  let last = 0
  function tick(now) {
    if (!driver) return
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now
    const p = driver(dt)
    if (p) {
      sim.car.reset(p.x, p.z, p.h)
      sim.car.v = p.v ?? 0
      sim.map.streamer.update(p.x, p.z)
    }
    requestAnimationFrame(tick)
  }
  /** Calls fn(dt) every frame; fn returns {x, z, h, v?} (the player's pose) or null to leave the car. */
  function startDriver(fn) {
    stopDriver()
    driver = fn
    last = performance.now()
    requestAnimationFrame(tick)
  }
  function stopDriver() { driver = null }
  /** Waits until the current MapTraffic has run `s` simulated seconds (its own clock), at most wallMs. */
  async function simWait(s, wallMs) {
    const m = sim.mapTraffic
    const t0 = m.time
    const w0 = performance.now()
    while (sim.mapTraffic === m && m.time - t0 < s && performance.now() - w0 < wallMs) await frame()
    return { simS: +(m.time - t0).toFixed(2), wallMs: Math.round(performance.now() - w0) }
  }
  window.__smoke = { frame, place, startDriver, stopDriver, simWait }
}

/**
 * In the page: wait (≤ waitMs) for the session's MapTraffic, then for `n` cars (≤ limitMs after that); are they on loaded
 * ground, and had the player's tile been indexed (the scatter precondition, src/main.js updateTraffic)?
 */
async function measureScatter({ n, limitMs, holdMs, waitMs }) {
  const sim = window.__sim
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()))
  const w0 = performance.now()
  while (!sim.mapTraffic && performance.now() - w0 < waitMs) await frame()
  const mt = sim.mapTraffic
  if (!mt) return { n, timedOut: true, reachedMs: null, count: 0, maxCars: 0, fresh: false, hasGroundAt: false, offGround: null, density: null, indexed: false }
  const t0 = performance.now()
  let reachedMs = null
  while (performance.now() - t0 < limitMs) {
    if (mt.cars.length === n) { reachedMs = Math.round(performance.now() - t0); break }
    await frame()
  }
  // n === 0: no scatter to wait for, so watch for holdMs that no car ever appears.
  let maxCars = mt.cars.length
  const h0 = performance.now()
  while (performance.now() - h0 < holdMs) {
    maxCars = Math.max(maxCars, mt.cars.length)
    await frame()
  }
  maxCars = Math.max(maxCars, mt.cars.length)
  const world = sim.world
  const hasGround = typeof world.hasGroundAt === 'function'
  const offGround = hasGround ? mt.cars.filter((c) => !world.hasGroundAt(c.x, c.z)).map((c) => ({ id: c.id, x: +c.x.toFixed(1), z: +c.z.toFixed(1) })) : null
  const fresh = mt !== window.__prevMt   // a new MapTraffic, not the previous session's
  const indexed = mt.graph.isIndexed(sim.map.world.tileKeyAt(sim.car.x, sim.car.z))
  return { n, timedOut: false, reachedMs, count: mt.cars.length, maxCars, fresh, hasGroundAt: hasGround, offGround, density: mt.density, indexed }
}

/** In the page: the per-call sampling helpers of the recorder, on window.__smoke (needs installHelpers). */
function installSamplers() {
  const sim = window.__sim
  /** Is (x, z) within viewM of the view point and inside the camera half-angle (no margin)? */
  function inCone(view, cam, x, z, viewM) {
    const dx = x - view.x
    const dz = z - view.z
    const d = Math.hypot(dx, dz)
    const half = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect)
    const ang = d === 0 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * Math.sin(view.h) + dz * Math.cos(view.h)) / d)))
    return { d, angDeg: ang * 180 / Math.PI, halfDeg: half * 180 / Math.PI, inside: d <= viewM && ang <= half }
  }
  /** Per car: path length so far, y above the ground (against ASPHALT_LIFT), samples off loaded ground. */
  function sampleCars(rec, mt) {
    const world = sim.world
    const l = rec.lifts
    for (const c of mt.cars) {
      const p = rec.lastPos.get(c.id)
      if (!rec.firstPos.has(c.id)) rec.firstPos.set(c.id, { x: c.x, z: c.z, t: mt.time })
      if (p) rec.path.set(c.id, (rec.path.get(c.id) ?? 0) + Math.hypot(c.x - p.x, c.z - p.z))
      rec.lastPos.set(c.id, { x: c.x, z: c.z, t: mt.time })
      const above = c.y - world.heightAt(c.x, c.z)
      const dev = above - rec.lift
      l.samples++
      l.min = Math.min(l.min, above)
      l.max = Math.max(l.max, above)
      if (typeof world.hasGroundAt === 'function' && !world.hasGroundAt(c.x, c.z)) l.offGround++
      if (Math.abs(dev) > Math.abs(l.worstDev)) { l.worstDev = dev; l.worst = { id: c.id, x: c.x, y: c.y, z: c.z } }
    }
  }
  const carAt = (c) => ({ id: c.id, x: +c.x.toFixed(2), z: +c.z.toFixed(2), v: +c.v.toFixed(2), road: c.pos.road })
  /** Every pair: the minimum centre distance, and how many pairs stand at or below minGapM. */
  function samplePairs(rec, mt, minGapM) {
    for (let i = 0; i < mt.cars.length; i++) {
      for (let k = i + 1; k < mt.cars.length; k++) {
        const a = mt.cars[i]
        const b = mt.cars[k]
        const d = Math.hypot(a.x - b.x, a.z - b.z)
        const at = { t: +(mt.time - rec.t0).toFixed(2), d: +d.toFixed(3), a: carAt(a), b: carAt(b) }
        if (d < rec.min.d) rec.min = { d, ...at }
        if (d <= minGapM) { rec.below++; rec.firstBelow ??= at }
      }
    }
  }
  Object.assign(window.__smoke, { inCone, sampleCars, samplePairs })
}

/** In the page: wrap the current MapTraffic.update and record the per-call statistics for checks 2, 4 and 5. */
async function installRecorder({ viewM, minGapM }) {
  const sim = window.__sim
  const mt = sim.mapTraffic
  const { inCone, sampleCars, samplePairs } = window.__smoke
  const lift = (await import(new URL('src/road-ribbon.js', document.baseURI).href)).ASPHALT_LIFT
  const rec = {
    lift, calls: 0, t0: mt.time, firstIds: null, firstPos: new Map(), lastPos: new Map(), path: new Map(),
    min: { d: Infinity }, below: 0, firstBelow: null,
    appears: { inView: [], total: 0 }, disappears: { inView: [], total: 0 },
    lifts: { min: Infinity, max: -Infinity, worst: null, worstDev: 0, samples: 0, offGround: 0 },
  }
  const orig = mt.update.bind(mt)
  /** A car appeared (kind 'appears') or vanished ('disappears') at (x, z): count it, and keep it if the view cone sees it. */
  const event = (kind, id, x, z, view) => {
    rec[kind].total++
    const w = inCone(view, sim.view.camera, x, z, viewM)
    if (w.inside) rec[kind].inView.push({ id, t: +(mt.time - rec.t0).toFixed(2), d: +w.d.toFixed(1), angDeg: +w.angDeg.toFixed(1), halfDeg: +w.halfDeg.toFixed(1) })
  }
  mt.update = (dt, player, view) => {
    const before = new Map(mt.cars.map((c) => [c.id, { x: c.x, z: c.z }]))
    if (!rec.firstIds) rec.firstIds = [...before.keys()]
    orig(dt, player, view)
    rec.calls++
    const now = new Set(mt.cars.map((c) => c.id))
    for (const c of mt.cars) if (!before.has(c.id)) event('appears', c.id, c.x, c.z, view)
    for (const [id, p] of before) if (!now.has(id)) event('disappears', id, p.x, p.z, view)
    sampleCars(rec, mt)
    samplePairs(rec, mt, minGapM)
  }
  window.__rec = rec
  return { lift, t0: rec.t0 }
}

/** In the page: drive the player along the route at speedMs while the recorder runs for `simS` simulated seconds. */
async function recordRun({ simS, speedMs, wallMs }) {
  const sim = window.__sim
  const route = [...sim.map.route]
  const segs = []
  let total = 0
  for (let i = 0; i + 3 < route.length; i += 2) {
    const len = Math.hypot(route[i + 2] - route[i], route[i + 3] - route[i + 1])
    if (len > 0) segs.push({ x0: route[i], z0: route[i + 1], x1: route[i + 2], z1: route[i + 3], len, from: total })
    total += len
  }
  let d = 0
  window.__smoke.startDriver((dt) => {
    d = Math.min(d + speedMs * dt, total - 1)
    const s = segs.findLast((q) => q.from <= d) ?? segs[0]
    const t = (d - s.from) / s.len
    return { x: s.x0 + (s.x1 - s.x0) * t, z: s.z0 + (s.z1 - s.z0) * t, h: Math.atan2(s.x1 - s.x0, s.z1 - s.z0), v: speedMs }
  })
  const waited = await window.__smoke.simWait(simS, wallMs)
  window.__smoke.stopDriver()
  return { routeM: Math.round(total), drivenM: Math.round(d), ...waited }
}

/** In the page: the recorder as plain data. */
function readRecorder() {
  const rec = window.__rec
  const sim = window.__sim
  const mt = sim.mapTraffic
  const lastIds = new Set(mt.cars.map((c) => c.id))
  const both = rec.firstIds.filter((id) => lastIds.has(id))
  // Cars come and go (spawn and despawn), so judge every car seen for at least MIN_LIFE_S of simulated time.
  const MIN_LIFE_S = 10
  const perCar = [...rec.firstPos].map(([id, a]) => {
    const b = rec.lastPos.get(id)
    return { id, lifeS: +(b.t - a.t).toFixed(1), disp: +Math.hypot(b.x - a.x, b.z - a.z).toFixed(1), path: +(rec.path.get(id) ?? 0).toFixed(1) }
  }).filter((c) => c.lifeS >= MIN_LIFE_S)
  const l = rec.lifts
  return {
    calls: rec.calls, simS: +(mt.time - rec.t0).toFixed(2), carsNow: mt.cars.length, firstIds: rec.firstIds.length,
    minPair: rec.min, framesAtOrBelowMin: rec.below, firstBelow: rec.firstBelow,
    perCar, bothEnds: both.length,
    appears: { total: rec.appears.total, inView: rec.appears.inView },
    disappears: { total: rec.disappears.total, inView: rec.disappears.inView },
    lift: { source: rec.lift, min: +l.min.toFixed(4), max: +l.max.toFixed(4), spread: +(l.max - l.min).toFixed(4), worstDev: +l.worstDev.toFixed(4), worst: l.worst, samples: l.samples, offGroundSamples: l.offGround },
  }
}

/** In the page: the trial helpers of check 3, on window.__smoke.t3 (needs installHelpers). */
async function installTrialParts() {
  const sim = window.__sim
  const { CAR } = await import(new URL('src/car.js', document.baseURI).href)
  const { FOLLOW } = await import(new URL('src/map-traffic.js', document.baseURI).href)   // stopGapM, halfWidthM: map-traffic.js:47
  const wrapPi = (a) => { let x = a % Math.PI; if (x > Math.PI / 2) x -= Math.PI; if (x < -Math.PI / 2) x += Math.PI; return x }
  const ahead = (c, m) => ({ x: c.x + Math.sin(c.h) * m, z: c.z + Math.cos(c.h) * m })
  /** A straight road from the car to 5 m past the player, with no junction ring on the way (a yield there is not the player). */
  function straight(c, aheadM) {
    for (let m = 0; m <= aheadM + 5; m += 2) {
      const p = ahead(c, m)
      if (sim.world.junctionAt(p.x, p.z)) return false
    }
    return [10, 20, 30, 40, aheadM + 5].every((m) => {
      const p = ahead(c, m)
      const q = sim.world.roadQuery(p.x, p.z)
      return q.zone === 'road' && typeof q.h === 'number' && Math.abs(wrapPi(q.h - c.h)) < 12 * Math.PI / 180
    })
  }
  /** Is another AI car in the car's lane between the car and the player (along the player's heading h)? */
  const blocked = (mt, c, h, dist) => mt.cars.some((o) => {
    if (o.id === c.id) return false
    const dx = o.x - c.x
    const dz = o.z - c.z
    const along = dx * Math.sin(h) + dz * Math.cos(h)
    const lat = dx * Math.cos(h) - dz * Math.sin(h)
    return along > 0 && along < dist && Math.abs(lat) < FOLLOW.halfWidthM
  })
  /** Watch `cand` until it rests 1 s (stopped), reaches the player (passed), turns away, is blocked, vanishes, or time runs out. */
  async function watch(trial, cand, { px, pz, h }, { simS, stopSpeed, deadline }) {
    const mt = sim.mapTraffic
    const t0 = mt.time
    let restSince = null
    let minAlong = Infinity
    const log = []
    while (sim.mapTraffic === mt && mt.time - t0 < simS) {
      if (performance.now() > deadline) { trial.outcome = 'wall'; break }
      await window.__smoke.frame()
      const c = mt.cars.find((q) => q.id === cand.id)
      if (!c) { trial.outcome = 'gone'; break }
      const dx = px - c.x
      const dz = pz - c.z
      const along = dx * Math.sin(h) + dz * Math.cos(h)
      const lat = dx * Math.cos(h) - dz * Math.sin(h)
      const dist = Math.hypot(dx, dz)
      minAlong = Math.min(minAlong, along)
      if (log.length < 100 && mt.time - t0 >= log.length * 2) log.push({ t: +(mt.time - t0).toFixed(1), v: +c.v.toFixed(2), dist: +dist.toFixed(2), along: +along.toFixed(2), lat: +lat.toFixed(2) })
      if (along < 0 || dist < CAR.length) { trial.outcome = 'passed'; trial.gap = { dist: +dist.toFixed(2), along: +along.toFixed(2) }; break }
      if (Math.abs(lat) > FOLLOW.halfWidthM && dist < trial.aheadM / 2) { trial.outcome = 'diverted'; break }
      if (blocked(mt, c, h, dist)) { trial.outcome = 'blocked'; break }
      if (c.v < stopSpeed) restSince ??= mt.time
      else restSince = null
      if (restSince !== null && mt.time - restSince >= 1) {
        trial.outcome = 'stopped'
        trial.gap = { dist: +dist.toFixed(3), bumper: +(dist - CAR.length).toFixed(3), along: +along.toFixed(3), lat: +lat.toFixed(3), v: +c.v.toFixed(3), carLength: CAR.length, stopGapM: FOLLOW.stopGapM }
        break
      }
    }
    trial.outcome ??= 'timeout'
    trial.minAlong = +minAlong.toFixed(2)
    trial.simS = +(mt.time - t0).toFixed(1)
    trial.log = log
  }
  window.__smoke.t3 = { straight, watch }
}

/**
 * In the page: put the player stopped on a lane ahead of a moving AI car, same heading, and watch that car.
 * A trial is conclusive when the car comes to rest (stopped), reaches the player (passed) or the wall budget ends.
 * Others (no candidate, turned away, blocked by another AI car, timeout) are retried.
 */
async function stoppedPlayerTrials({ aheadM, simS, maxAttempts, stopSpeed, wallMs }) {
  const sim = window.__sim
  const { straight, watch } = window.__smoke.t3
  const deadline = performance.now() + wallMs
  const attempts = []
  const used = new Set()
  for (let n = 0; n < maxAttempts; n++) {
    if (performance.now() > deadline) { attempts.push({ outcome: 'wall' }); break }
    const mt = sim.mapTraffic
    const cand = mt.cars.filter((c) => !used.has(c.id) && c.v > 3 && straight(c, aheadM)).sort((a, b) => b.v - a.v)[0]
    if (!cand) { await window.__smoke.simWait(1, 5000); attempts.push({ outcome: 'no candidate' }); continue }
    used.add(cand.id)
    const h = cand.h   // the car's heading now; the car object keeps changing
    const px = cand.x + Math.sin(h) * aheadM
    const pz = cand.z + Math.cos(h) * aheadM
    const startV = +cand.v.toFixed(2)
    const placed = await window.__smoke.place(px, pz, h)
    window.__smoke.startDriver(() => ({ x: px, z: pz, h, v: 0 }))
    const trial = { id: cand.id, aheadM, startV, player: { x: +px.toFixed(1), z: +pz.toFixed(1), h: +h.toFixed(3) }, placed }
    await watch(trial, cand, { px, pz, h }, { simS, stopSpeed, deadline })
    window.__smoke.stopDriver()
    attempts.push(trial)
    if (['stopped', 'passed', 'wall'].includes(trial.outcome)) break
  }
  return attempts
}

/** In the page: AI car nearest a junction, then the player 15 m behind it; returns the pair for the screenshots. */
async function placeNearJunction() {
  const sim = window.__sim
  const list = sim.world.junctions()
  let best = null
  for (const c of sim.mapTraffic.cars) {
    for (const j of list) {
      const d = Math.hypot(c.x - j.x, c.z - j.z)
      if (!best || d < best.d) best = { d, car: { id: c.id, x: c.x, z: c.z, h: c.h }, j: { id: j.id, x: j.x, z: j.z } }
    }
  }
  if (!best) return null
  const { car: c } = best
  const px = c.x - Math.sin(c.h) * 15
  const pz = c.z - Math.cos(c.h) * 15
  const placed = await window.__smoke.place(px, pz, c.h)
  window.__smoke.startDriver(() => ({ x: px, z: pz, h: c.h, v: 0 }))
  for (let k = 0; k < 5; k++) await window.__smoke.frame()
  const near = sim.mapTraffic.cars.filter((q) => Math.hypot(q.x - best.j.x, q.z - best.j.z) <= 80).length
  const now = sim.mapTraffic.cars.find((q) => q.id === c.id)   // c is a copy of the car at pick time
  const aheadNowM = now ? +((now.x - px) * Math.sin(c.h) + (now.z - pz) * Math.cos(c.h)).toFixed(1) : null
  return { ...best, d: +best.d.toFixed(1), placed, carsWithin80m: near, aheadNowM }
}

/** In the page: how W1 looks now: rectangles of #warn, #dash and #minimap, intersection areas and the line count. */
function measureWarn() {
  const warn = document.getElementById('warn')
  const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height } }
  // A hidden or zero-size box overlaps nothing, so the overlap test only means something for a box that is shown.
  const shown = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 }
  const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  const W = rect(warn)
  const lines = []
  for (const n of [...warn.childNodes].filter((q) => q.nodeType === 3)) {
    for (let i = 0; i < n.length; i++) {
      const rg = document.createRange()
      rg.setStart(n, i); rg.setEnd(n, i + 1)
      const r = rg.getClientRects()[0]
      if (!r || r.width === 0) continue
      if (!lines.some((top) => Math.abs(top - r.top) < 3)) lines.push(r.top)
    }
  }
  const dash = rect(document.getElementById('dash'))
  const mini = rect(document.getElementById('minimap'))
  const cs = getComputedStyle(warn)
  return {
    text: warn.textContent, on: warn.classList.contains('on'), box: W, lines: lines.length,
    dash, minimap: mini, dashShown: shown(document.getElementById('dash')), minimapShown: shown(document.getElementById('minimap')), dashOverlapPx2: +area(W, dash).toFixed(2), minimapOverlapPx2: +area(W, mini).toFixed(2),
    fontSize: cs.fontSize, lineHeight: cs.lineHeight, textWrap: cs.textWrap, viewport: [innerWidth, innerHeight],
    scrollW: document.documentElement.scrollWidth,
  }
}

// ---------------------------------------------------------------- node side

function check(results, name, ok, detail) {
  results.push({ name, ok: !!ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`, JSON.stringify(detail))
}

async function section(timings, name, fn) {
  const t0 = Date.now()
  try {
    return await fn()
  } finally {
    timings[name] = +((Date.now() - t0) / 1000).toFixed(1)
    console.log(`[time] ${name}: ${timings[name]} s`)
  }
}

async function openPage(browser, errors, viewport) {
  const ctx = await browser.newContext({ viewport })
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

/** Set the Lalu lintas select by value (it fires input and change, as the app's onchange reads it), then Mulai Dago. */
async function startDago(page, level) {
  await page.selectOption('#mapTraffic', level)
  await page.getByRole('button', { name: 'Mulai Dago' }).click()
  await page.waitForFunction(() => window.__sim?.map?.name === 'Dago', null, { timeout: 60000 })
}

/** Back to the menu with Esc, then a new Dago session at the given traffic level. */
async function restartDago(page, level) {
  await page.evaluate(() => { window.__prevMt = window.__sim.mapTraffic })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.getElementById('menu').classList.contains('hidden'), null, { timeout: 5000 })
  await startDago(page, level)
}

/** (1) Sedang: 8 cars within 5 s of the session start, on loaded ground. */
async function checkScatter(page, results) {
  const t0 = Date.now()
  await startDago(page, 'medium')
  await page.evaluate(installHelpers)
  const r = await page.evaluate(measureScatter, { n: MEDIUM_CARS, limitMs: SCATTER_MS, holdMs: 0, waitMs: MAP_WAIT_MS })
  const ok = r.reachedMs !== null && r.count === MEDIUM_CARS && r.hasGroundAt && r.offGround.length === 0
  check(results, '(1) Sedang: 8 cars within 5 s of the session start, all on loaded ground', ok, { ...r, clickToCountMs: Date.now() - t0 })
}

/** (2), (4), (5) 30 simulated seconds with the player driving the route; one recorder, three verdicts. */
async function checkSimulation(page, results) {
  await page.evaluate(installSamplers)
  const installed = await page.evaluate(installRecorder, { viewM: VIEW_M, minGapM: MIN_GAP_M })
  const run = await page.evaluate(recordRun, { simS: SIM_S, speedMs: PLAYER_SPEED_MS, wallMs: WALL_LIMIT_MS })
  const rec = await page.evaluate(readRecorder)
  const moved = rec.perCar.filter((c) => c.path >= MOVED_M).length   // judged: cars seen ≥ 10 s
  const base = { installed, run, calls: rec.calls, simS: rec.simS }
  // A run that saw too few update calls (or fewer than SIM_S simulated seconds) proves nothing for 2b and 4.
  const sampled = rec.calls >= MIN_CALLS && run.simS >= SIM_S
  check(results, '(2a) cars move: at least half of the cars seen ≥ 10 s drove ≥ 20 m',
    run.simS >= SIM_S && rec.perCar.length > 0 && moved >= rec.perCar.length / 2, { ...base, bothEnds: rec.bothEnds, judged: rec.perCar.length, moved, perCar: rec.perCar })
  check(results, '(2b) minimum AI centre distance, every frame, stays > 2 m (≥ 300 update calls over 30 s sim)',
    sampled && Number.isFinite(rec.minPair.d) && rec.framesAtOrBelowMin === 0 && rec.minPair.d > MIN_GAP_M,
    { ...base, minPair: rec.minPair, framesAtOrBelowMin: rec.framesAtOrBelowMin, firstBelow: rec.firstBelow })
  const inView = rec.appears.inView.length + rec.disappears.inView.length
  check(results, '(4) no car appears or disappears within 250 m inside the camera half-angle',
    sampled && inView === 0, { ...base, appearsTotal: rec.appears.total, disappearsTotal: rec.disappears.total, appearsInView: rec.appears.inView, disappearsInView: rec.disappears.inView })
  check(results, '(5) every AI car y is within 0.1 m of heightAt + ASPHALT_LIFT',
    rec.lift.samples > 0 && Math.abs(rec.lift.worstDev) <= LIFT_TOL_M, { ...base, lift: rec.lift, note: 'lift read from src/road-ribbon.js ASPHALT_LIFT in the page; ground from __sim.world.heightAt' })
  return rec
}

/** (3) An AI car behind the stationary player comes to rest short of it, for the player (not a junction or another car). */
async function checkStopsBehindPlayer(page, results) {
  await page.evaluate(installTrialParts)
  const attempts = await page.evaluate(stoppedPlayerTrials, { aheadM: 45, simS: 25, maxAttempts: 8, stopSpeed: STOP_SPEED_MS, wallMs: TRIAL_WALL_MS })
  const last = attempts.at(-1) ?? {}
  const g = last.gap
  const ok = last.outcome === 'stopped' && g.bumper > STOP_GAP_M && g.v < STOP_SPEED_MS && g.dist <= g.stopGapM + STOP_DIST_TOL_M
  check(results, '(3) AI car behind the stationary player stops (< 0.5 m/s), bumper gap > 2 m and centre distance ≤ stopGapM + 2 m', ok,
    { attempts: attempts.map((a) => ({ id: a.id, outcome: a.outcome, startV: a.startV, simS: a.simS, minAlong: a.minAlong, gap: a.gap })), conclusive: last,
      bumperGapDefinition: 'centre distance minus CAR.length (4.3 m)', maxCentreDistM: g?.stopGapM === undefined ? null : g.stopGapM + STOP_DIST_TOL_M })
}

const fileBytes = (path) => (fs.existsSync(path) ? fs.statSync(path).size : 0)

/** Screenshots: driver's seat and top view with AI cars near a junction (plan step 4). */
async function screenshots(page, results) {
  const near = await page.evaluate(placeNearJunction)
  await page.screenshot({ path: `${OUT}/seat-near-junction.png` })
  if (near) {
    await page.evaluate(async ({ x, z }) => {
      window.__sim.topView(x, z, 80)
      for (let k = 0; k < 3; k++) await window.__smoke.frame()
    }, near.j)
    await page.screenshot({ path: `${OUT}/top-near-junction.png` })
    await page.evaluate(() => { window.__sim.topView(null); window.__smoke.stopDriver() })
  }
  // The AI car picked near the junction must still be 5 to 60 m ahead of the player when the pictures are taken.
  const bytes = { seat: fileBytes(`${OUT}/seat-near-junction.png`), top: fileBytes(`${OUT}/top-near-junction.png`) }
  const carInFront = !!near && near.aheadNowM !== null && near.aheadNowM >= 5 && near.aheadNowM <= 60
  check(results, 'screenshots: seat and top view near a junction, the AI car 5 to 60 m ahead of the player', carInFront && bytes.seat > 0 && bytes.top > 0, { out: OUT, bytes, near })
}

/** (6) Mati: no map cars; Ramai: 12 within 5 s. New sessions through the menu, not a reload. */
async function checkLevels(page, results) {
  await restartDago(page, 'off')
  const off = await page.evaluate(measureScatter, { n: 0, limitMs: 1000, holdMs: SCATTER_MS, waitMs: MAP_WAIT_MS })
  // density 0 and no cars also hold before the scatter runs, so 0 cars only counts once the player's tile is indexed.
  check(results, '(6a) Mati: a new session has 0 map cars for 5 s, with the player\'s tile indexed',
    off.fresh && off.indexed && off.count === 0 && off.maxCars === 0 && off.density === 0, off)
  await restartDago(page, 'busy')
  const busy = await page.evaluate(measureScatter, { n: BUSY_CARS, limitMs: SCATTER_MS, holdMs: 2000, waitMs: MAP_WAIT_MS })
  check(results, '(6b) Ramai: a new session has 12 cars within 5 s and keeps 12', busy.fresh && busy.reachedMs !== null && busy.count === BUSY_CARS && busy.maxCars === BUSY_CARS && busy.offGround?.length === 0, busy)
}

/** (8) W1 at 375x667: handbrake locked at start, gas in 1st until #warn shows; no overlap with #dash and #minimap. */
async function checkNarrowWarning(browser, errors, results) {
  const page = await openPage(browser, errors, { width: 375, height: 667 })
  await startDago(page, 'medium')
  await page.waitForTimeout(2500)
  const tagAtStart = await page.evaluate(() => document.getElementById('handbrakeTag').classList.contains('on'))
  const tap = async (key, ms = 100) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key) }
  await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(600)   // clutch in
  await tap('Digit1'); await tap('KeyI', 150); await page.waitForTimeout(300)   // 1st gear, engine on
  await page.keyboard.down('KeyW'); await page.waitForTimeout(400); await page.keyboard.up('ShiftLeft')   // gas, clutch out
  let m = null
  try {
    await page.waitForFunction(() => /Rem tangan masih aktif/.test(document.getElementById('warn').textContent) && document.getElementById('warn').classList.contains('on'), null, { timeout: 30000 })
    await page.waitForTimeout(400)   // the opacity transition is .25 s
    m = await page.evaluate(measureWarn)
    await page.screenshot({ path: `${OUT}/w1-375x667.png` })
  } finally {
    await page.keyboard.up('KeyW')
  }
  check(results, '(8) 375x667 handbrake warning: #dash and #minimap shown, no overlap with either, ≤ 2 lines',
    !!m && m.on && m.dashShown && m.minimapShown && m.dashOverlapPx2 === 0 && m.minimapOverlapPx2 === 0 && m.lines <= MAX_WARN_LINES && m.scrollW <= m.viewport[0], { tagAtStart, ...m })
  await page.context().close()
}

async function runChecks(browser, results, timings) {
  const errors = []
  const page = await openPage(browser, errors, { width: 1280, height: 800 })
  await section(timings, '(1) scatter Sedang', () => checkScatter(page, results))
  await section(timings, '(2)(4)(5) 30 s simulation', () => checkSimulation(page, results))
  await section(timings, '(3) stop behind the player', () => checkStopsBehindPlayer(page, results))
  await section(timings, 'screenshots', () => screenshots(page, results))
  await section(timings, '(6) Mati and Ramai', () => checkLevels(page, results))
  await section(timings, '(8) W1 375x667', () => checkNarrowWarning(browser, errors, results))
  const unexpected = errors.filter((e) => !KNOWN_NETWORK_NOISE.test(e))
  const pageErrors = errors.filter((e) => e.startsWith('pageerror'))
  console.log('INFO console and page errors', JSON.stringify(errors))
  check(results, '(9) zero pageerror events and no console error besides Overpass network noise', pageErrors.length === 0 && unexpected.length === 0, { pageErrors, unexpected, allErrors: errors.length })
  fs.writeFileSync(`${OUT}/smoke.json`, JSON.stringify({ when: new Date().toISOString(), timings, results, errors }, null, 1))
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
