// Jalan yang menempel tepat di tanah petak yang digambar. Tiap potongan pita jalan (segi empat
// cembung atau segitiga, meter lokal petak) dipotong di garis kisi tanah: u = c, v = c, dan diagonal
// u + v = c, dalam satuan sub-sel (u = lx / w · n). Tiap bagian lalu berada di dalam satu segitiga
// tanah, dan posisinya kombinasi afin tiga simpul segitiga tanah itu. Jadi aspal sejajar tanah +
// lift yang tetap: tidak ada bagian yang masuk ke tanah, berapa pun lebar jalannya atau setajam apa
// pun punggung bukitnya. Bagian di luar petak dibuang; petak tetangga menggambarnya di tanahnya.
// Poligon disimpan datar [u0, v0, u1, v1, …] supaya pemotongan puluhan ribu bagian per petak murah.
// Murni: tanpa DOM dan three.js, dimuat di Node (tests/tile-geometry.test.js).

/** Satuan sub-sel: titik sedekat ini dengan garis kisi dianggap tepat di garis itu. */
const ON_LINE = 1e-6
/** Segitiga yang lebih tipis dari ini (m) dibuang. Dibuat sekecil mungkin: tiap segitiga yang dibuang
 *  meninggalkan celah selebar itu, dan celah 1 mm sudah tampak sebagai titik-titik di aspal. */
const MIN_THICKNESS_M = 1e-6

/** Nilai keluarga garis kisi di (u, v): 0 tegak (u), 1 mendatar (v), 2 diagonal sel (u + v). */
const lineValue = (family, u, v) => (family === 0 ? u : family === 1 ? v : u + v)

/** Bagi poligon cembung datar di garis keluarga = c: [bagian ≤ c, bagian ≥ c], urutan tetap. */
function splitAt(poly, family, c) {
  const below = []
  const above = []
  const m = poly.length
  for (let k = 0; k < m; k += 2) {
    const pu = poly[k]
    const pv = poly[k + 1]
    const qu = poly[(k + 2) % m]
    const qv = poly[(k + 3) % m]
    const dp = lineValue(family, pu, pv) - c
    const dq = lineValue(family, qu, qv) - c
    if (dp <= ON_LINE) below.push(pu, pv)
    if (dp >= -ON_LINE) above.push(pu, pv)
    if ((dp < -ON_LINE && dq > ON_LINE) || (dp > ON_LINE && dq < -ON_LINE)) {
      const t = dp / (dp - dq)
      const cu = pu + (qu - pu) * t
      const cv = pv + (qv - pv) * t
      below.push(cu, cv)
      above.push(cu, cv)
    }
  }
  return [below, above]
}

/** Potong tiap poligon di semua garis bilangan bulat keluarga itu yang memotong bagian dalamnya. */
function sliceFamily(polys, family) {
  const out = []
  for (let poly of polys) {
    let lo = Infinity
    let hi = -Infinity
    for (let k = 0; k < poly.length; k += 2) {
      const f = lineValue(family, poly[k], poly[k + 1])
      lo = Math.min(lo, f)
      hi = Math.max(hi, f)
    }
    for (let c = Math.floor(lo + ON_LINE) + 1; c < hi - ON_LINE; c++) {
      const [below, above] = splitAt(poly, family, c)
      if (below.length >= 6) out.push(below)
      poly = above
    }
    if (poly.length >= 6) out.push(poly)
  }
  return out
}

/** Larik bertipe yang tumbuh dua kali lipat; take() memberi salinan sepanjang isinya. */
function growable(Type) {
  let data = new Type(4096)
  let length = 0
  return {
    get length() { return length },
    push3(a, b, c) {
      if (length + 3 > data.length) {
        const next = new Type(data.length * 2)
        next.set(data)
        data = next
      }
      data[length++] = a
      data[length++] = b
      data[length++] = c
    },
    take: () => data.slice(0, length),
  }
}

/** Penyangga jalan untuk createDraper: posisi, normal (Float32) dan indeks (Uint32) yang tumbuh. */
export function drapeBuffer() {
  const pos = growable(Float32Array)
  const nrm = growable(Float32Array)
  const idx = growable(Uint32Array)
  return { pos, nrm, idx, finish: () => ({ pos: pos.take(), nrm: nrm.take(), idx: idx.take() }) }
}

/** Bidang segitiga tanah sel (i, j) di ground.plane: P(u, v) = origin + (u − i)·alongU + (v − j)·alongV,
 *  dan normalnya (alongV × alongU, ke atas), supaya bagian jalan diarsir seperti tanahnya. */
function setGroundPlane(ground, i, j, upper) {
  const { nodes, side } = ground
  const { origin, alongU, alongV, normal } = ground.plane
  const a = (j * side + i) * 3     // (i, j)
  const b = a + 3                  // (i + 1, j)
  const c = a + side * 3           // (i, j + 1)
  const d = c + 3                  // (i + 1, j + 1)
  for (let axis = 0; axis < 3; axis++) {
    if (upper) {   // D + (1 − fu)(C − D) + (1 − fv)(B − D)
      origin[axis] = nodes[b + axis] + nodes[c + axis] - nodes[d + axis]
      alongU[axis] = nodes[d + axis] - nodes[c + axis]
      alongV[axis] = nodes[d + axis] - nodes[b + axis]
    } else {
      origin[axis] = nodes[a + axis]
      alongU[axis] = nodes[b + axis] - nodes[a + axis]
      alongV[axis] = nodes[c + axis] - nodes[a + axis]
    }
  }
  const nx = alongV[1] * alongU[2] - alongV[2] * alongU[1]
  const ny = alongV[2] * alongU[0] - alongV[0] * alongU[2]
  const nz = alongV[0] * alongU[1] - alongV[1] * alongU[0]
  const len = Math.hypot(nx, ny, nz)
  normal[0] = nx / len
  normal[1] = ny / len
  normal[2] = nz / len
}

/** Segitiga kipas (0, k, k + 1) cukup tebal? Diukur di meter lokal, tanpa akar. */
function thickEnough(ground, poly, k) {
  const ax = (poly[2 * k] - poly[0]) * ground.cellW
  const az = (poly[2 * k + 1] - poly[1]) * ground.cellH
  const bx = (poly[2 * k + 2] - poly[0]) * ground.cellW
  const bz = (poly[2 * k + 3] - poly[1]) * ground.cellH
  const area2 = ax * bz - az * bx
  const longest2 = Math.max(ax * ax + az * az, bx * bx + bz * bz, (bx - ax) ** 2 + (bz - az) ** 2)
  return area2 * area2 >= MIN_THICKNESS_M ** 2 * longest2
}

/** Satu bagian (di dalam satu segitiga tanah) ke buf sebagai kipas, kecuali di luar petak. */
function pushPiece(ground, buf, poly, lift) {
  const { n } = ground
  const m = poly.length / 2
  let cu = 0
  let cv = 0
  for (let k = 0; k < poly.length; k += 2) {
    cu += poly[k] / m
    cv += poly[k + 1] / m
  }
  if (cu < 0 || cu > n || cv < 0 || cv > n) return   // milik petak tetangga
  const i = Math.min(Math.floor(cu), n - 1)
  const j = Math.min(Math.floor(cv), n - 1)
  setGroundPlane(ground, i, j, cu - i + (cv - j) > 1)
  const { origin, alongU, alongV, normal } = ground.plane
  const base = buf.pos.length / 3
  for (let k = 0; k < poly.length; k += 2) {
    const fu = poly[k] - i
    const fv = poly[k + 1] - j
    buf.pos.push3(origin[0] + fu * alongU[0] + fv * alongV[0],
      origin[1] + fu * alongU[1] + fv * alongV[1] + lift,
      origin[2] + fu * alongU[2] + fv * alongV[2])
    buf.nrm.push3(normal[0], normal[1], normal[2])
  }
  for (let k = 1; k + 1 < m; k++) {
    if (thickEnough(ground, poly, k)) buf.idx.push3(base, base + k, base + k + 1)
  }
}

/**
 * @param {{w: number, h: number}} frame frame lokal petak (tileFrame)
 * @param {number} n sub-sel tanah per sisi petak (cells · GROUND_SUB)
 * @param {Float64Array} nodes posisi sesi [x, y, z] simpul tanah, (n + 1)² simpul, baris ke selatan
 * @returns {(buf: object, ring: number[], lift: number) => void} menambahkan poligon cembung
 *   [lx0, lz0, lx1, lz1, …] (meter lokal petak, arah putar seperti segitiga yang menghadap ke atas)
 *   ke buf dari drapeBuffer(), menempel di tanah + lift m.
 */
export function createDraper(frame, n, nodes) {
  const ground = {
    n, nodes, side: n + 1, cellW: frame.w / n, cellH: frame.h / n,
    plane: { origin: [0, 0, 0], alongU: [0, 0, 0], alongV: [0, 0, 0], normal: [0, 1, 0] },
  }
  return (buf, ring, lift) => {
    const grid = new Array(ring.length)
    for (let k = 0; k < ring.length; k += 2) {
      grid[k] = ring[k] / ground.cellW
      grid[k + 1] = ring[k + 1] / ground.cellH
    }
    const pieces = sliceFamily(sliceFamily(sliceFamily([grid], 0), 1), 2)
    for (const poly of pieces) pushPiece(ground, buf, poly, lift)
  }
}
