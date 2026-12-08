// Mengukur paket Dago sebelum pekerjaan simpang (sprint peta nyata 2, Task 0).
// Per petak: titik yang dipakai bersama per jumlah lengan, pasangan simpul ≥ 3 lengan < 12 m,
// tikungan tajam (tiap sudut dihitung sekali; segitiga aspal dan segitiga terbalik per tikungan),
// segitiga aspal petak, waktu tileGeometry (median 5 kali), dan jalan oneway.
// Lalu daftar titik kamera QA dalam meter sesi (frame sesi = makeProjection(...index.origin),
// petak lokal → lon/lat → sesi, ruling R6, sama dengan src/real-world.js).
// Pakai: node scripts/measure-junctions.mjs [berkas.peta.zip]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import { openPack } from '../src/map-pack.js'
import { RealWorld } from '../src/real-world.js'
import { tileGeometry, tileToSession } from '../src/tile-geometry.js'
import { tileFrame, makeProjection } from '../vendor/peta-inti/index.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PACK = process.argv[2] ?? `${ROOT}assets/maps/dago.peta.zip`
/** Titik petak sama bila koordinatnya sama di kisi 0.1 m (jalan petak dibulatkan 0.1 m). */
const GRID = 10
const NEAR_NODE_M = 12
const BEND_DEG = 90
/** Jendela ukur tikungan: titik jalan sejauh ini (m) di tiap sisi puncak; segmen yang melintasi batas ikut utuh. */
const BEND_WINDOW_M = 10
const TIMING_RUNS = 5
/** Titik simpul dianggap di tepi petak bila sedekat ini ke sisi petak (m). */
const EDGE_M = 6
const ROUTE_STEP_M = 2

const pack = openPack(new Uint8Array(readFileSync(PACK)), 'dago.peta.zip')
const { index } = pack
const session = makeProjection(...index.origin)
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const gridKey = (x, z) => `${Math.round(x * GRID)},${Math.round(z * GRID)}`

/** Simpul bersama: kunci kisi → kejadian {road, k, end} dari jalan berbeda atau berulang. */
function sharedNodes(tile) {
  const at = new Map()
  tile.roads.forEach((road, r) => {
    const n = road.pts.length / 2
    for (let k = 0; k < n; k++) {
      const key = gridKey(road.pts[2 * k], road.pts[2 * k + 1])
      const list = at.get(key) ?? []
      list.push({ r, k, end: k === 0 || k === n - 1 })
      at.set(key, list)
    }
  })
  const nodes = []
  for (const [key, list] of at) {
    if (new Set(list.map((o) => o.r)).size < 2) continue
    const arms = list.reduce((sum, o) => sum + (o.end ? 1 : 2), 0)
    const [gx, gz] = key.split(',').map((v) => Number(v) / GRID)
    nodes.push({ x: gx, z: gz, arms, ends: list.filter((o) => o.end).length, list })
  }
  return nodes
}

const bucket = (arms) => (arms >= 5 ? '5+' : String(arms))

function nearNodePairs(nodes) {
  const big = nodes.filter((n) => n.arms >= 3)
  let pairs = 0
  for (let i = 0; i < big.length; i++) {
    for (let j = i + 1; j < big.length; j++) {
      if (Math.hypot(big[i].x - big[j].x, big[i].z - big[j].z) < NEAR_NODE_M) pairs++
    }
  }
  return pairs
}

const angleDeg = (a, b) => {
  const dot = a[0] * b[0] + a[1] * b[1]
  return (Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(...a) * Math.hypot(...b))))) * 180) / Math.PI
}

/**
 * Tikungan > 90° dalam ≤ 2 titik berurutan: belok di satu titik, atau antara segmen i dan i+2.
 * Satu sudut bisa menandai dua titik berurutan (k−1 lewat segmen k−1/k+1, k lewat segmen k−1/k);
 * titik berurutan satu jalan digabung jadi satu tikungan, puncaknya titik dengan belok tunggal terbesar.
 */
function sharpBends(tile) {
  const bends = []
  tile.roads.forEach((road, r) => {
    const p = road.pts
    const n = p.length / 2
    const seg = (k) => [p[2 * k + 2] - p[2 * k], p[2 * k + 3] - p[2 * k + 1]]
    const ok = (k) => Math.hypot(...seg(k)) > 1e-6
    let open = null
    for (let k = 1; k < n - 1; k++) {
      const flagged = ok(k - 1) && ok(k)
      const single = flagged ? angleDeg(seg(k - 1), seg(k)) : 0
      let deg = single
      if (flagged && k + 2 < n && ok(k + 1)) deg = Math.max(deg, angleDeg(seg(k - 1), seg(k + 1)))
      if (!flagged || deg <= BEND_DEG) { open = null; continue }
      if (open && open.last === k - 1) {
        open.last = k
        open.deg = Math.max(open.deg, deg)
        if (single > open.single) Object.assign(open, { single, k, x: p[2 * k], z: p[2 * k + 1] })
      } else {
        open = { r, k, deg, single, last: k, x: p[2 * k], z: p[2 * k + 1] }
        bends.push(open)
      }
    }
  })
  return bends
}

const asphaltTriangles = (geo) => geo.layers.reduce((sum, l) => sum + l.asphalt.idx.length / 3, 0)

function timeGeometry(tile, toSession, route) {
  const ms = []
  let geo
  for (let i = 0; i < TIMING_RUNS; i++) {
    const t0 = performance.now()
    geo = tileGeometry(tile, toSession, index.baseHeight, route)
    ms.push(performance.now() - t0)
  }
  return { ms: median(ms), geo }
}

/** Potongan jalan di jendela ±BEND_WINDOW_M di sepanjang jalan dari titik puncak k (titik jalan utuh). */
function windowPiece(road, k) {
  const p = road.pts
  const n = p.length / 2
  const at = (i) => [p[2 * i], p[2 * i + 1]]
  const reach = (step) => {
    let i = k
    let arc = 0
    while (i + step >= 0 && i + step < n && arc <= BEND_WINDOW_M) {
      arc += Math.hypot(at(i + step)[0] - at(i)[0], at(i + step)[1] - at(i)[1])
      i += step
    }
    return i
  }
  const lo = reach(-1)
  const hi = reach(1)
  return { ...road, pts: p.slice(2 * lo, 2 * hi + 2) }
}

/** Segitiga aspal dan yang belitannya di XZ berlawanan dengan mayoritas (kriteria Task 3 Step 4). */
function windingCounts(geo) {
  let pos = 0
  let neg = 0
  for (const { asphalt } of geo.layers) {
    const { pos: v, idx } = asphalt
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3]
      const area2 = (v[b] - v[a]) * (v[c + 2] - v[a + 2]) - (v[b + 2] - v[a + 2]) * (v[c] - v[a])
      if (area2 > 0) pos++
      else if (area2 < 0) neg++
    }
  }
  return { triangles: pos + neg, reversed: Math.min(pos, neg) }
}

/** Ukuran satu tikungan: jendela jalan sendirian di petaknya, dan jalan utuhnya sebagai pembanding;
 *  junctionM = jarak puncak ke simpul ≥ 3 lengan terdekat di petak (m). */
function measureBend(tile, bend, toSession, sharedKeys, junctions) {
  const road = tile.roads[bend.r]
  const solo = (r) => windingCounts(tileGeometry({ ...tile, roads: [r] }, toSession, index.baseHeight, null))
  const win = solo(windowPiece(road, bend.k))
  const whole = solo(road)
  const junctionM = Math.min(Infinity, ...junctions.map((n) => Math.hypot(n.x - bend.x, n.z - bend.z)))
  return { ...win, whole: whole.triangles, shared: sharedKeys.has(gridKey(bend.x, bend.z)), junctionM }
}

const world = new RealWorld(index)
for (const tile of pack.tiles.values()) world.addTile(tile)

const rows = []
const spots = []
const bendList = []
for (const [key, tile] of pack.tiles) {
  const frame = tileFrame(key)
  const toSession = tileToSession(frame, (p) => world.toSession(p))
  const sess = (x, z) => toSession(x, z)
  const nodes = sharedNodes(tile)
  const bends = sharpBends(tile)
  const timed = timeGeometry(tile, toSession, null)
  const timedRoute = timeGeometry(tile, toSession, index.route.lonlat)
  const counts = { 2: 0, 3: 0, 4: 0, '5+': 0 }
  for (const n of nodes) counts[bucket(n.arms)]++
  rows.push({
    key, roads: tile.roads.length, oneway: tile.roads.filter((r) => r.oneway).length,
    arms2: counts[2], arms3: counts[3], arms4: counts[4], arms5: counts['5+'],
    near12: nearNodePairs(nodes), bends: bends.length,
    triangles: asphaltTriangles(timed.geo), ms: timed.ms, msRoute: timedRoute.ms,
  })
  for (const n of nodes) {
    const [sx, sz] = sess(n.x, n.z)
    const edge = Math.min(Math.abs(n.x), Math.abs(n.z), Math.abs(frame.w - n.x), Math.abs(frame.h - n.z)) < EDGE_M
    spots.push({ ...n, key, sx, sz, edge, names: n.list.map((o) => tile.roads[o.r].name ?? tile.roads[o.r].kind) })
  }
  const sharedKeys = new Set(nodes.map((n) => gridKey(n.x, n.z)))
  for (const b of bends) {
    const road = tile.roads[b.r]
    bendList.push({ key, ...b, session: sess(b.x, b.z), road, ...measureBend(tile, b, toSession, sharedKeys, nodes.filter((n) => n.arms >= 3)) })
  }
}

const f1 = (v) => v.toFixed(2)
console.log(`Paket ${PACK} — ${pack.tiles.size} petak, origin ${index.origin}, baseHeight ${index.baseHeight}`)
console.log('petak            jalan oneway  2-lng 3-lng 4-lng 5+lng  <12m  tajam  segitiga   ms  ms+rute')
for (const r of rows) {
  console.log(`${r.key.padEnd(16)} ${String(r.roads).padStart(5)} ${String(r.oneway).padStart(6)}  ${String(r.arms2).padStart(5)} ${String(r.arms3).padStart(5)} ${String(r.arms4).padStart(5)} ${String(r.arms5).padStart(6)} ${String(r.near12).padStart(5)} ${String(r.bends).padStart(6)} ${String(r.triangles).padStart(9)} ${f1(r.ms).padStart(6)} ${f1(r.msRoute).padStart(8)}`)
}
const sum = (k) => rows.reduce((s, r) => s + r[k], 0)
console.log(`${'JUMLAH'.padEnd(16)} ${String(sum('roads')).padStart(5)} ${String(sum('oneway')).padStart(6)}  ${String(sum('arms2')).padStart(5)} ${String(sum('arms3')).padStart(5)} ${String(sum('arms4')).padStart(5)} ${String(sum('arms5')).padStart(6)} ${String(sum('near12')).padStart(5)} ${String(sum('bends')).padStart(6)} ${String(sum('triangles')).padStart(9)}`)
const heaviest = rows.reduce((a, b) => (b.ms > a.ms ? b : a))
console.log(`Petak terberat: ${heaviest.key}, ${f1(heaviest.ms)} ms (tanpa rute), ${f1(heaviest.msRoute)} ms (dengan rute)`)

const roadName = (r) => r.name ?? r.kind
const bendLine = (b) => `${b.key} id ${b.road.id} ${roadName(b.road)} w${b.road.width} titik ${b.k}: belok ${f1(b.deg)}°, jendela ±${BEND_WINDOW_M} m ${b.triangles} segitiga, ${b.reversed} terbalik (jalan utuh ${b.whole}), puncak ${b.shared ? 'DIPAKAI jalan lain' : 'tidak dipakai jalan lain'}, simpang terdekat ${f1(b.junctionM)} m, sesi (${f1(b.session[0])}, ${f1(b.session[1])})`
console.log(`\nTikungan tajam (tiap sudut sekali): ${bendList.length}; puncak tidak dipakai jalan lain: ${bendList.filter((b) => !b.shared).length}; berjendela dengan segitiga terbalik: ${bendList.filter((b) => b.reversed > 0).length}`)
console.log(`  angka 1710 ${bendList.some((b) => b.triangles === 1710 || b.whole === 1710) ? 'MUNCUL' : 'tidak muncul'} (jendela atau jalan utuh) di antara ${bendList.length} tikungan`)
console.log('Belok terbesar:')
for (const b of [...bendList].sort((a, c) => c.deg - a.deg).slice(0, 5)) console.log('  ' + bendLine(b))
console.log('Segitiga terbalik terbanyak, puncak tidak dipakai jalan lain (calon titik lipatan):')
for (const b of bendList.filter((x) => !x.shared).sort((a, c) => c.reversed - a.reversed || c.deg - a.deg).slice(0, 5)) console.log('  ' + bendLine(b))
console.log('Segitiga terbalik terbanyak, semua tikungan:')
for (const b of [...bendList].sort((a, c) => c.reversed - a.reversed).slice(0, 3)) console.log('  ' + bendLine(b))

// ---- titik kamera QA (meter sesi)
const pick = (list, n) => list.slice(0, n)
/** Satu kandidat per petak, supaya daftar titik kamera tersebar. */
const onePerTile = (list) => [...new Map(list.map((s) => [s.key, s]).reverse()).values()].reverse()
const label = (s) => `${s.key} ${s.names.join(' + ')}`
const four = spots.filter((s) => s.arms === 4)
const tee = spots.filter((s) => s.arms === 3 && s.ends >= 1)
const edgeJ = spots.filter((s) => s.arms >= 3 && s.edge)
const joins = spots.filter((s) => s.arms === 2)
console.log('\nKandidat titik kamera (x, z sesi; h = tinggi kamera di atas tanah, 60 m lalu 25 m)')
const show = (title, list) => {
  console.log(`${title}: ${list.length} kandidat`)
  for (const s of pick(onePerTile(list), 5)) console.log(`  (${f1(s.sx)}, ${f1(s.sz)}) ${s.arms} lengan ${s.edge ? '[tepi petak] ' : ''}${label(s)}`)
}
show('Simpang 4 lengan', four)
show('Simpang T', tee)
show('Simpang di tepi petak', edgeJ)
show('Sambungan way (2 lengan, jalan berbeda)', joins)

// Titik rute yang meninggalkan jalan: rute OSRM menempel di badan jalan, jadi "meninggalkan" berarti
// jalan di bawah rute berganti (belok ke jalan lain). Sampel rute tiap ROUTE_STEP_M.
const route = index.route.lonlat.map((p) => world.toSession(p))
const offs = []
const zones = {}
let prev = null
let widest = { lat: 0 }
for (let i = 1; i < route.length; i++) {
  const [ax, az] = route[i - 1]
  const [bx, bz] = route[i]
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / ROUTE_STEP_M))
  for (let s = 0; s < steps; s++) {
    const x = ax + ((bx - ax) * s) / steps
    const z = az + ((bz - az) * s) / steps
    const q = world.roadQuery(x, z)
    zones[q.zone] = (zones[q.zone] ?? 0) + 1
    if (q.zone !== 'road') continue
    if (Math.abs(q.lat) > Math.abs(widest.lat)) widest = { x, z, lat: q.lat, name: q.road.name ?? q.road.kind }
    if (prev && prev.id !== q.road.id) offs.push({ x, z, from: prev.name ?? prev.kind, to: q.road.name ?? q.road.kind, turn: (prev.name ?? prev.kind) !== (q.road.name ?? q.road.kind) })
    prev = q.road
  }
}
const turns = offs.filter((o) => o.turn)
console.log(`Rute: zona per sampel ${JSON.stringify(zones)}; jalan di bawah rute berganti ${offs.length} kali, ${turns.length} dengan nama beda`)
for (const o of pick(turns, 6)) console.log(`  (${f1(o.x)}, ${f1(o.z)}) ${o.from} → ${o.to}`)
console.log(`  rute paling jauh dari garis tengah jalan: ${f1(Math.abs(widest.lat))} m di (${f1(widest.x)}, ${f1(widest.z)}) ${widest.name}`)
