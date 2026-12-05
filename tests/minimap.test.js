// Minimap (Task 9): cabang peta nyata menggambar jalan petak termuat (abu-abu, dipangkas ~180 m)
// lalu rute kuning di atasnya. Kanvas palsu mencatat panggilan dan nilai gaya saat stroke.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawMinimap, MINIMAP_SCALE } from '../src/minimap.js'
import { GEO } from '../src/world.js'

/** Konteks 2D palsu: mencatat tiap stroke/fill bersama gaya dan titik path yang sedang aktif. */
function recordingCtx() {
  const strokes = []
  const calls = []
  let path = []
  const ctx = {
    strokeStyle: '', fillStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    clearRect: () => calls.push('clearRect'), save: () => calls.push('save'), restore: () => calls.push('restore'),
    translate: () => {}, rotate: () => {}, fillRect: () => {},
    arc: (x, y, r) => path.push(['arc', x, y, r]),
    beginPath: () => { path = [] },
    moveTo: (x, y) => path.push([x, y]),
    lineTo: (x, y) => path.push([x, y]),
    stroke: () => strokes.push({ style: ctx.strokeStyle, width: ctx.lineWidth, cap: ctx.lineCap, path }),
    fill: () => calls.push(`fill ${ctx.fillStyle}`, path),
  }
  return { ctx, strokes, calls }
}

const REAL = { id: 'real' }
const CAR_AT = { x: 1000, z: -500, h: 0.3 }
const NO_TRAFFIC = { cars: [] }
const sc = MINIMAP_SCALE

/** Satu jalan lurus timur-barat sepanjang 40 m, z tetap, sebagai entri minimapRoads. */
const roadAt = (x, z, width) => ({ width, pts: Float64Array.of(x - 20, z, x + 20, z), minX: x - 20, maxX: x + 20, minZ: z, maxZ: z })

test('real world: loaded tile roads near the car are stroked grey, road width × scale, round caps', () => {
  const { ctx, strokes } = recordingCtx()
  const tileRoads = new Map([['16/1/1', [roadAt(CAR_AT.x + 50, CAR_AT.z, 6.5), roadAt(CAR_AT.x, CAR_AT.z + 30, 0.5)]]])
  drawMinimap(ctx, { car: CAR_AT, world: REAL, route: null, traffic: NO_TRAFFIC, scn: null, tileRoads })
  assert.equal(strokes.length, 2)
  assert.deepEqual(strokes.map((s) => s.style), ['#59616b', '#59616b'])
  assert.equal(strokes[0].width, 6.5 * sc)
  assert.equal(strokes[1].width, 1.5, 'jalan sempit tetap minimal 1.5 px')
  assert.ok(strokes.every((s) => s.cap === 'round'))
  assert.deepEqual(strokes[0].path, [[(CAR_AT.x + 30) * sc, CAR_AT.z * sc], [(CAR_AT.x + 70) * sc, CAR_AT.z * sc]])
})

test('real world: roads whose box is more than ~180 m from the car are not stroked', () => {
  const { ctx, strokes } = recordingCtx()
  const tileRoads = new Map([
    ['16/1/1', [roadAt(CAR_AT.x + 400, CAR_AT.z, 6)]],
    ['16/1/2', [roadAt(CAR_AT.x, CAR_AT.z - 400, 6), roadAt(CAR_AT.x + 150, CAR_AT.z, 6)]],
  ])
  drawMinimap(ctx, { car: CAR_AT, world: REAL, route: null, traffic: NO_TRAFFIC, scn: null, tileRoads })
  assert.equal(strokes.length, 1, 'hanya jalan yang kotaknya dekat')
  assert.equal(strokes[0].path[0][0], (CAR_AT.x + 130) * sc)
})

test('real world: the route is drawn after the roads in the target-exit yellow, lane width wide', () => {
  const { ctx, strokes } = recordingCtx()
  const route = Float64Array.of(CAR_AT.x, CAR_AT.z, CAR_AT.x + 10, CAR_AT.z + 10, CAR_AT.x + 20, CAR_AT.z)
  const tileRoads = new Map([['16/1/1', [roadAt(CAR_AT.x, CAR_AT.z, 6)]]])
  drawMinimap(ctx, { car: CAR_AT, world: REAL, route, traffic: NO_TRAFFIC, scn: null, tileRoads })
  const lines = strokes.filter((s) => s.path.every((p) => p[0] !== 'arc'))
  const last = lines.at(-1)
  assert.equal(lines.length, 2, 'satu jalan lalu rute')
  assert.equal(last.style, 'rgba(245,197,24,.55)')
  assert.equal(last.width, GEO.laneW * sc)
  assert.equal(last.path.length, 3)
})

test('real world: finish B is a white 6 px ring with a 2 px yellow dot at the route end, after the route', () => {
  const { ctx, strokes, calls } = recordingCtx()
  const route = Float64Array.of(CAR_AT.x, CAR_AT.z, CAR_AT.x + 10, CAR_AT.z + 10, CAR_AT.x + 20, CAR_AT.z)
  drawMinimap(ctx, { car: CAR_AT, world: REAL, route, traffic: NO_TRAFFIC, scn: null, tileRoads: new Map() })
  const ring = strokes.at(-1)
  assert.equal(strokes.at(-2).style, 'rgba(245,197,24,.55)', 'cincin sesudah rute')
  assert.equal(ring.style, '#ffffff')
  assert.deepEqual(ring.path, [['arc', (CAR_AT.x + 20) * sc, CAR_AT.z * sc, 6]])
  const dot = calls.findIndex((c) => c === 'fill #f5c518')
  assert.ok(dot >= 0, 'titik kuning')
  assert.deepEqual(calls[dot + 1], [['arc', (CAR_AT.x + 20) * sc, CAR_AT.z * sc, 2]])
})

test('real world without loaded tiles or route still draws the car marker', () => {
  const { ctx, strokes, calls } = recordingCtx()
  drawMinimap(ctx, { car: CAR_AT, world: REAL, route: null, traffic: NO_TRAFFIC, scn: null, tileRoads: undefined })
  assert.equal(strokes.length, 0)
  assert.equal(calls.at(-2), 'fill #f5c518', 'penanda mobil kuning terakhir')
  assert.deepEqual(calls.slice(0, 2), ['clearRect', 'save'])
})
