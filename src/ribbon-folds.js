// Lipatan pita jalan di sisi dalam tikungan tajam (sprint 2, Task 3 fix round 1). Kalau titik miter
// sisi dalam mundur terhadap titik sebelumnya, segmen-segmen pendeknya terlipat. Titik-titik itu
// dijatuhkan ke satu pivot: perpotongan garis sejajar (offset) segmen sebelum dan sesudah lipatan,
// yaitu sudut dalam yang sebenarnya, jadi aspal tetap menutup sudut itu tanpa segitiga terbalik.
// Keputusan titik mana yang dijatuhkan diambil sekali per run di offset aspal terlebar, lalu dipakai
// bersama oleh aspal dan semua garisnya: garis tepi tidak bisa keluar dari aspal (QA T1).
// Murni: tanpa DOM dan three.js.

/** Batas jarak pivot dari garis jalan, dalam kelipatan offset: sama dengan batas miter pita. */
const PIVOT_LIMIT = 2
const PARALLEL = 1e-9

/** Titik miter sisi pita di titik k pada offset bertanda d (+ = sisi normal), seperti pushRibbon. */
function miterPoint(run, normals, k, d) {
  const nx = normals[3 * k] * normals[3 * k + 2]
  const nz = normals[3 * k + 1] * normals[3 * k + 2]
  return [run[2 * k] + nx * d, run[2 * k + 1] + nz * d]
}

/** Langkah p → r mundur terhadap arah segmen (a − 1) → a? */
function backward(run, p, r, a) {
  return (r[0] - p[0]) * (run[2 * a] - run[2 * a - 2]) + (r[1] - p[1]) * (run[2 * a + 1] - run[2 * a - 1]) < 0
}

function segDir(run, s) {
  const dx = run[2 * s + 2] - run[2 * s]
  const dz = run[2 * s + 3] - run[2 * s + 1]
  const len = Math.hypot(dx, dz)
  return [dx / len, dz / len]
}

/** Perpotongan garis offset d segmen s1 dan s2 (normal (−dz, dx)), atau null kalau sejajar. */
function crossPoint(run, s1, s2, d) {
  const [u1x, u1z] = segDir(run, s1)
  const [u2x, u2z] = segDir(run, s2)
  const cross = u1x * u2z - u1z * u2x
  if (Math.abs(cross) < PARALLEL) return null
  const p1 = [run[2 * s1] - u1z * d, run[2 * s1 + 1] + u1x * d]
  const p2 = [run[2 * s2] - u2z * d, run[2 * s2 + 1] + u2x * d]
  const t = ((p2[0] - p1[0]) * u2z - (p2[1] - p1[1]) * u2x) / cross
  return [p1[0] + u1x * t, p1[1] + u1z * t]
}

function distToSegment(run, s, [x, z]) {
  const ax = run[2 * s], az = run[2 * s + 1]
  const dx = run[2 * s + 2] - ax, dz = run[2 * s + 3] - az
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - ax - dx * t, z - az - dz * t)
}

/** Pivot sah untuk titik a..b yang dijatuhkan: dekat garis jalan di sekitarnya (≤ PIVOT_LIMIT·|D|). */
function crossPivot(run, a, b, D) {
  const y = crossPoint(run, a - 1, b, D)
  if (!y) return null
  let near = Infinity
  for (let s = a - 1; s <= b; s++) near = Math.min(near, distToSegment(run, s, y))
  return near <= PIVOT_LIMIT * Math.abs(D) ? y : null
}

/**
 * Kelompok titik satu sisi di offset D: sapuan dari awal run, titik yang mundur digabung dengan
 * kelompok sebelumnya sampai pivotnya tidak mundur lagi. kind: 'cross' (perpotongan garis offset
 * segmen a − 1 dan b), 'start'/'end' (run tertutup: titik ujung ditahan), 'hold' (titik kelompok
 * sebelumnya), 'self' (tidak dijatuhkan). Di run terbuka, kelompok yang menyentuh ujung run tetap
 * 'self': satu titik per ujung tidak bisa memuat sudut dalam dan tutup ujung sekaligus, dan titik
 * aslinya menutup sama luas dengan BASE.
 */
function sideGroups(run, normals, n, D, closed) {
  const stack = [{ a: 0, b: 0, kind: 'self', pt: miterPoint(run, normals, 0, D) }]
  for (let k = 1; k < n; k++) {
    let cand = { a: k, b: k, kind: 'self', pt: miterPoint(run, normals, k, D) }
    while (stack.length > 0 && backward(run, stack.at(-1).pt, cand.pt, cand.a)) {
      const last = stack.pop()
      cand = mergedGroup(run, normals, { n, closed }, last.a, cand.b, D, stack.at(-1))
    }
    stack.push(cand)
  }
  const groupOf = new Int32Array(n).fill(-1)
  stack.forEach((g, i) => {
    if (g.kind !== 'self') groupOf.fill(i, g.a, g.b + 1)
  })
  return { groups: stack, groupOf }
}

function mergedGroup(run, normals, { n, closed }, a, b, D, before) {
  if ((a === 0 || b === n - 1) && !closed) return { a, b, kind: 'self', pt: miterPoint(run, normals, b, D) }
  if (a === 0) return { a, b, kind: 'start', pt: miterPoint(run, normals, 0, D) }
  if (b === n - 1) return { a, b, kind: 'end', pt: miterPoint(run, normals, n - 1, D) }
  const pt = crossPivot(run, a, b, D)
  return pt ? { a, b, kind: 'cross', pt } : { a, b, kind: 'hold', pt: before.pt }
}

/**
 * Keputusan lipatan satu run untuk kedua sisi, di offset ±reach (setengah lebar aspal terlebar run).
 * @param {number[]} run [x0, z0, …] meter lokal
 * @param {Float64Array} normals dari pointNormals(run, closed)
 * @param {number} reach offset terjauh pita yang memakai keputusan ini (m)
 * @param {boolean} [closed] run tertutup (titik terakhir = titik pertama)
 */
export function ribbonFolds(run, normals, reach, closed = false) {
  const n = run.length / 2
  return { run, normals, n, cache: new Map(),
    sides: [sideGroups(run, normals, n, reach, closed), sideGroups(run, normals, n, -reach, closed)] }
}

function groupPoint(folds, si, g, d) {
  const key = `${si}:${g}:${d}`
  const known = folds.cache.get(key)
  if (known) return known
  const { run, normals, n } = folds
  const group = folds.sides[si].groups[g]
  let pt
  if (group.kind === 'start') pt = miterPoint(run, normals, 0, d)
  else if (group.kind === 'end') pt = miterPoint(run, normals, n - 1, d)
  else if (group.kind === 'cross') pt = crossPoint(run, group.a - 1, group.b, d)
  else if (group.kind === 'hold') pt = sidePoint(folds, group.a - 1, d)
  folds.cache.set(key, pt)
  return pt
}

/**
 * Titik sisi pita di titik k pada offset bertanda d (+ = sisi normal): titik miter biasa, atau pivot
 * kalau keputusan run menjatuhkan titik k di sisi itu. Pivot yang sama dipakai semua titik kelompoknya.
 * @returns {number[]} [x, z]
 */
export function sidePoint(folds, k, d) {
  const si = d > 0 ? 0 : 1
  const g = d === 0 ? -1 : folds.sides[si].groupOf[k]
  return g < 0 ? miterPoint(folds.run, folds.normals, k, d) : groupPoint(folds, si, g, d)
}
