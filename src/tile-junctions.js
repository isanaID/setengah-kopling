// Simpang per petak (sprint 2, Task 3, Task 4b). tileJunctionsSteps menghitung graf inti dan junctionShape
// tiap simpul dalam potong kecil untuk antrean berbatas waktu, dan memo menyimpan satu hasil per objek
// petak (run yang selesai lebih dulu menang); tileJunctions menjalankannya sekaligus. joinedRuns menyambung jalan sekelas lebar yang bertemu ujung ke ujung
// di simpul 'join' menjadi satu polyline, supaya pita aspalnya mendapat miter di sambungan, bukan baji
// kosong; jalan tertutup disambung di titik tutupnya (R22). Murni: tanpa DOM dan three.js.
// R20: tile.roads dan pts jalan tidak pernah diubah; inti menyimpan cache per objek larik itu.
import { junctionGraph, junctionShape, prepareJunctionShapes } from '../vendor/peta-inti/index.js'

/** Sel kisi kasar (m) indeks cincin simpang (ringCells): titik cincin ≤ 19 m dari pusat simpulnya
 *  (MARGIN_M − 1), jadi simpul pemilik cincin yang memuat sebuah titik selalu di 3 × 3 sel sekitarnya. */
const RING_CELL_M = 40

/** Anggaran waktu satu batch junctionShape (ms) di tileJunctionsSteps. Batch ditutup begitu anggaran
 *  habis, jadi satu langkah memakan paling lama anggaran ini + satu panggilan junctionShape inti. Di Dago
 *  panggilan terlama 0,38 ms (min antar-ulangan, 2026-12-07), jadi 0,5 menjaga langkah ≤ ~0,9 ms; 0,8
 *  memberi langkah sampai ~1,2 ms. Langkah tambahan hampir gratis: antrean menjalankan banyak per frame. */
export const SHAPE_BATCH_MS = 0.5

const memo = new WeakMap()
const defaultNow = () => globalThis.performance.now()

/**
 * Graf simpang inti dan bentuk tiap simpulnya, dibagi menjadi potong kecil untuk antrean berbatas waktu
 * (time-boxed-queue.js): jeda sesudah tiap potong prepareJunctionShapes, sesudah junctionGraph, dan
 * di antara batch junctionShape. Batch ditutup begitu memakai budgetMs, dan tiap batch memuat paling
 * sedikit satu simpul (satu panggilan junctionShape inti tidak bisa dipecah SK). Hasilnya disimpan di
 * memo yang sama dengan tileJunctions; petak yang sudah ada di memo selesai tanpa jeda. Memo baru ditulis
 * sesudah bentuk terakhir (run yang dibatalkan dengan return() tidak meninggalkan apa-apa), dan kalau run
 * lain mengisinya lebih dulu, objek itu yang dikembalikan, tidak ditimpa.
 * @param {{key?: string, roads: object[]}} tile petak format v1
 * @param {{budgetMs?: number, now?: () => number}} [options] anggaran batch (ms) dan jam (ms), untuk test
 * @returns {Generator<void, {graph: {nodes: object[]}, shapes: Map<string, {ring: number[], mouths: number[], kerbs: number[][]}>}, void>}
 */
export function* tileJunctionsSteps(tile, { budgetMs = SHAPE_BATCH_MS, now = defaultNow } = {}) {
  if (!Array.isArray(tile?.roads)) throw new TypeError(`tileJunctions(${tile?.key}): roads harus larik`)
  if (typeof budgetMs !== 'number' || !(budgetMs > 0)) {
    throw new TypeError(`tileJunctionsSteps: budgetMs harus angka positif, dapat ${budgetMs}`)
  }
  if (typeof now !== 'function') throw new TypeError('tileJunctionsSteps: now harus fungsi')
  const known = memo.get(tile)
  if (known) return known
  const { roads } = tile
  // prepareJunctionShapes membangun indeks inti sepotong demi sepotong; true begitu keduanya lengkap.
  for (;;) {
    const done = prepareJunctionShapes(roads)
    yield
    if (done) break
  }
  const graph = junctionGraph(roads)
  yield
  const shapes = new Map()
  let start = now()
  for (const node of graph.nodes) {
    if (shapes.size > 0 && now() - start >= budgetMs) {
      yield
      start = now()
    }
    shapes.set(node.id, junctionShape(node, roads))
  }
  // tileJunctions yang dipanggil di tengah run ini mungkin sudah mengisi memo: yang pertama menang.
  const first = memo.get(tile)
  if (first) return first
  const out = { graph, shapes }
  memo.set(tile, out)
  return out
}

/**
 * Graf simpang inti dan bentuk tiap simpulnya, sekaligus: menjalankan tileJunctionsSteps sampai habis,
 * jadi hasil dan memonya sama. Memo (WeakMap) menyimpan satu hasil per objek petak; panggilan berikutnya
 * mengembalikan objek itu tanpa menghitung. Run bertahap yang sudah berjalan sebelum memo terisi
 * menghitung sisanya sendiri, lalu mengembalikan objek memo itu juga.
 * @param {{key?: string, roads: object[]}} tile petak format v1
 * @returns {{graph: {nodes: object[]}, shapes: Map<string, {ring: number[], mouths: number[], kerbs: number[][]}>}}
 */
export function tileJunctions(tile) {
  const steps = tileJunctionsSteps(tile)
  let step = steps.next()
  while (!step.done) step = steps.next()
  return step.value
}

/**
 * Hasil memo tileJunctions/tileJunctionsSteps untuk objek petak ini, atau null kalau belum ada. Tidak
 * pernah menghitung: RealWorld membaca simpang lewat fungsi ini saja, supaya addTile dan roadQuery tidak
 * memakan anggaran frame (Task 5, T4b); memo diisi antrean tile-mesh beberapa frame sesudah addTile.
 * @param {unknown} tile
 * @returns {{graph: {nodes: object[]}, shapes: Map<string, {ring: number[], mouths: number[], kerbs: number[][]}>}|null}
 */
export function peekTileJunctions(tile) {
  return memo.get(tile) ?? null
}

const endKey = (road, end) => `${road}:${end}`
/** Ujung jalan yang dipakai lengan simpul 'join': 0 = titik awal, 1 = titik akhir. */
const endOf = (arm) => (arm.dir === 1 ? 0 : 1)
const atEnd = (roads, arm) => arm.at === 0 || arm.at === roads[arm.road].pts.length / 2 - 1

/** Arah satuan jalan meninggalkan simpul lewat lengan `arm`. */
function armDir(roads, arm) {
  const p = roads[arm.road].pts
  const dx = p[2 * (arm.at + arm.dir)] - p[2 * arm.at]
  const dz = p[2 * (arm.at + arm.dir) + 1] - p[2 * arm.at + 1]
  const len = Math.hypot(dx, dz)
  return [dx / len, dz / len]
}

/**
 * Sambungan di simpul 'join'. Dua jalan sekelas (lebar dibulatkan sama, R18, seperti joinedWay inti)
 * saling menyambung: links. Beda kelas: ujung yang sempit diperpanjang width/2 ke arah jalan yang
 * lebar meninggalkan simpul, jadi ujungnya bertumpuk di bawah aspal yang lebar, bukan bercelah.
 */
function joinEnds(roads, graph) {
  const links = new Map()
  const extensions = new Map()
  for (const node of graph.nodes) {
    if (node.kind !== 'join' || node.arms.length !== 2) continue
    const [a, b] = node.arms
    if (!atEnd(roads, a) || !atEnd(roads, b)) continue
    if (Math.round(a.width) === Math.round(b.width)) {
      links.set(endKey(a.road, endOf(a)), { road: b.road, end: endOf(b) })
      links.set(endKey(b.road, endOf(b)), { road: a.road, end: endOf(a) })
      continue
    }
    const [narrow, wide] = a.width < b.width ? [a, b] : [b, a]
    const [dx, dz] = armDir(roads, wide)
    const p = roads[narrow.road].pts
    const reach = narrow.width / 2
    extensions.set(endKey(narrow.road, endOf(narrow)), { reach, point: [p[2 * narrow.at] + dx * reach, p[2 * narrow.at + 1] + dz * reach] })
  }
  return { links, extensions }
}

/** Potongan run yang memuat jalan r, berurutan, dan apakah rantainya kembali ke r (tertutup). */
function chainFrom(r, links, visited) {
  visited.add(r)
  const before = []
  let closed = false
  for (let at = links.get(endKey(r, 0)); at; at = links.get(endKey(at.road, 1 - at.end))) {
    if (at.road === r) {
      closed = true
      break
    }
    if (visited.has(at.road)) break
    visited.add(at.road)
    before.push({ road: at.road, reversed: at.end === 0 })   // harus berakhir di sambungan
  }
  const after = []
  for (let at = closed ? null : links.get(endKey(r, 1)); at && !visited.has(at.road); at = links.get(endKey(at.road, 1 - at.end))) {
    visited.add(at.road)
    after.push({ road: at.road, reversed: at.end === 1 })    // harus mulai di sambungan
  }
  return { pieces: [...before.reverse(), { road: r, reversed: false }, ...after], closed }
}

/** Titik jalan dalam arah run: larik baru kalau dibalik. */
function orientedPts(pts, reversed) {
  if (!reversed) return pts
  const out = new Array(pts.length)
  for (let k = 0; k < pts.length; k += 2) {
    out[pts.length - 2 - k] = pts[k]
    out[pts.length - 1 - k] = pts[k + 1]
  }
  return out
}

function arcAt(pts) {
  const cum = [0]
  for (let k = 2; k < pts.length; k += 2) cum.push(cum.at(-1) + Math.hypot(pts[k] - pts[k - 2], pts[k + 1] - pts[k - 1]))
  return cum
}

/** Satu run dari rantai potongan: titik baru, jalan sumber tiap segmen, dan awal tiap potongan. */
function buildRun(roads, { pieces: chain, closed }, extensions) {
  const first = chain[0]
  const last = chain.at(-1)
  const startExt = closed ? null : extensions.get(endKey(first.road, first.reversed ? 1 : 0))
  const endExt = closed ? null : extensions.get(endKey(last.road, last.reversed ? 0 : 1))
  const pts = startExt ? [...startExt.point] : []
  const segRoads = startExt ? [first.road] : []
  const pieces = []
  for (const piece of chain) {
    const own = orientedPts(roads[piece.road].pts, piece.reversed)
    const skip = piece === first ? 0 : 2                      // titik sambungan sekali saja
    pieces.push({ road: piece.road, k: pts.length / 2 - skip / 2, reversed: piece.reversed })
    for (let i = skip; i < own.length; i++) pts.push(own[i])
    for (let i = 1; i < own.length / 2; i++) segRoads.push(piece.road)
  }
  if (endExt) {
    pts.push(...endExt.point)
    segRoads.push(last.road)
  }
  if (closed) {
    pts[pts.length - 2] = pts[0]
    pts[pts.length - 1] = pts[1]
  }
  const cum = arcAt(pts)
  return { road: roads[first.road], pts, closed, segRoads, extend: [startExt?.reach ?? 0, endExt?.reach ?? 0],
    pieces: pieces.map((p) => ({ ...p, s: cum[p.k] })) }
}

/** Titik (x, z) di dalam cincin datar [x0, z0, …]? Aturan genap-ganjil. */
export function insideRing(ring, x, z) {
  let inside = false
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [xi, zi, xj, zj] = [ring[i], ring[i + 1], ring[j], ring[j + 1]]
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

const cellOf = (v) => Math.floor(v / RING_CELL_M)

/**
 * Indeks cincin simpang petak: cincin yang tidak kosong (hanya simpul 'junction' yang punya), per sel
 * kisi kasar pusat simpulnya. Dipakai joinedRuns (startIn/endIn) dan junctionCuts (potong keluar-cincin).
 * @param {{nodes: object[]}} graph dari tileJunctions(tile)
 * @param {Map<string, {ring: number[]}>|null} shapes dari tileJunctions(tile); null = indeks kosong
 * @returns {Map<string, Array<{id: string, ring: number[]}>>}
 */
export function ringCells(graph, shapes) {
  const cells = new Map()
  for (const node of shapes ? graph.nodes : []) {
    const ring = shapes.get(node.id)?.ring
    if (!ring || ring.length < 6) continue
    const key = `${cellOf(node.x)}:${cellOf(node.z)}`
    if (!cells.has(key)) cells.set(key, [])
    cells.get(key).push({ id: node.id, ring })
  }
  return cells
}

/** Cincin di 3 × 3 sel sekitar (x, z): semua cincin yang bisa memuat titik itu. */
export function ringsNear(cells, x, z) {
  const out = []
  for (let i = cellOf(x) - 1; i <= cellOf(x) + 1; i++) {
    for (let j = cellOf(z) - 1; j <= cellOf(z) + 1; j++) out.push(...(cells.get(`${i}:${j}`) ?? []))
  }
  return out
}

/** Id simpul yang cincinnya memuat (x, z), atau null. */
function ringAt(cells, x, z) {
  return ringsNear(cells, x, z).find(({ ring }) => insideRing(ring, x, z))?.id ?? null
}

/**
 * Jalan petak sebagai run: potongan yang bertemu di simpul 'join' dengan kelas lebar sama disambung
 * jadi satu polyline (jalan tertutup juga, lewat titik tutupnya); yang lain tetap sendiri. Run
 * mengikuti arah jalan bernomor terkecil di dalamnya. Semua larik baru; tile.roads tidak diubah (R20).
 * @param {{roads: object[]}} tile petak format v1
 * @param {{nodes: object[]}} graph dari tileJunctions(tile)
 * @param {Map<string, {ring: number[]}>|null} [shapes] dari tileJunctions(tile), untuk startIn/endIn
 * @returns {Array<{road: object, pts: number[], closed: boolean, segRoads: number[], extend: number[],
 *   pieces: Array<{road: number, k: number, s: number, reversed: boolean}>, startIn: string|null,
 *   endIn: string|null}>}
 *   road: jalan potongan pertama (lapisan gambar: widthClass-nya). pts: [x0, z0, …] meter lokal;
 *   tertutup: titik terakhir = titik pertama. segRoads: indeks jalan sumber tiap segmen pts.
 *   extend: panjang perpanjangan ujung sempit di awal dan akhir run (m, 0 kalau tidak ada).
 *   pieces: per jalan sumber, berurutan, titik pertamanya di pts (k) dan jarak busur sampai titik itu
 *   (s), supaya Task 4 bisa memotong run di jarak mouth − MOUTH_OVERLAP_M dari simpul (R12).
 *   startIn/endIn: id simpul yang cincin aspalnya memuat titik pertama/terakhir run (sesudah
 *   perpanjangan), supaya Task 4 bisa memotong run tempat ia keluar dari cincin; null tanpa shapes.
 */
export function joinedRuns(tile, graph, shapes = null) {
  const roads = tile.roads
  const { links, extensions } = joinEnds(roads, graph)
  const cells = ringCells(graph, shapes)
  const visited = new Set()
  const runs = []
  for (let r = 0; r < roads.length; r++) {
    if (visited.has(r)) continue
    const run = buildRun(roads, chainFrom(r, links, visited), extensions)
    const n = run.pts.length
    runs.push({ ...run, startIn: ringAt(cells, run.pts[0], run.pts[1]), endIn: ringAt(cells, run.pts[n - 2], run.pts[n - 1]) })
  }
  return runs
}
