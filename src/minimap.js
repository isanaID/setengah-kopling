// Minimap: 220 px, heading-up, 1.6 px/m, car marker in the centre. Canvas 2D only, no DOM lookups
// and no three.js, so it loads in Node (tests/minimap.test.js).
// The roundabout branch is the code moved from main.js as is (its output must stay pixel-identical).
// The real-map branch draws the loaded tile roads and the route on top.
import { GEO, ARMS, leftOf } from './world.js';
import { HILL } from './hills.js';
import { CAR } from './car.js';

export const MINIMAP_SIZE = 220;
export const MINIMAP_SCALE = 1.6;
const ROAD_GREY = '#59616b';
const ROUTE_YELLOW = 'rgba(245,197,24,.55)';   // the roundabout's target-exit highlight
const MIN_ROAD_PX = 1.5;
/** Finish B (Task 10): white ring and yellow dot, radii in canvas px. */
const FINISH_RING_PX = 6;
const FINISH_RING_W = 2;
const FINISH_DOT_PX = 2;
/** Roads whose box is farther than this from the car are skipped (the canvas reaches ~69 m). */
const CULL_M = 180;

/**
 * @param {CanvasRenderingContext2D} ctx the 220 px minimap canvas
 * @param {{ car: {x: number, z: number, h: number}, world: {id: string}, route?: Float64Array|null,
 *   traffic: {cars: object[]}, scn?: object|null, tileRoads?: Map<string, object[]> }} state
 *   route: flat [x0, z0, …] session metres; tileRoads: tile key → minimapRoads() entries (real map only)
 */
export function drawMinimap(ctx, { car, world, route, traffic, scn, tileRoads }) {
  const W = MINIMAP_SIZE, sc = MINIMAP_SCALE;
  ctx.clearRect(0, 0, W, W);
  ctx.save(); ctx.translate(W / 2, W / 2);
  ctx.rotate(car.h + Math.PI); // car forward points up
  ctx.translate(-car.x * sc, -car.z * sc);
  if (world?.id === 'real') drawRealMap(ctx, car, tileRoads, route);
  else drawRoundabout(ctx, scn);
  ctx.fillStyle = '#e8edf2';
  for (const c of traffic.cars) { ctx.save(); ctx.translate(c.x * sc, c.z * sc); ctx.rotate(-c.h); ctx.fillRect(-CAR.width / 2 * sc, -CAR.length / 2 * sc, CAR.width * sc, CAR.length * sc); ctx.restore(); }
  ctx.restore();
  ctx.fillStyle = '#f5c518'; ctx.beginPath(); ctx.moveTo(W / 2, W / 2 - 8); ctx.lineTo(W / 2 - 5, W / 2 + 6); ctx.lineTo(W / 2 + 5, W / 2 + 6); ctx.fill();
}

function drawRoundabout(ctx, scn) {
  const sc = MINIMAP_SCALE;
  ctx.strokeStyle = ROAD_GREY; ctx.lineCap = 'butt';
  ctx.lineWidth = GEO.laneW * 2 * sc;
  for (const a of ARMS) { ctx.beginPath(); ctx.moveTo(a.d.x * GEO.armStart * sc, a.d.z * GEO.armStart * sc); ctx.lineTo(a.d.x * 220 * sc, a.d.z * 220 * sc); ctx.stroke(); }
  ctx.lineWidth = (GEO.ringOuterR - GEO.islandR) * sc;
  ctx.beginPath(); ctx.arc(0, 0, (GEO.ringOuterR + GEO.islandR) / 2 * sc, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#4d7a3a'; ctx.beginPath(); ctx.arc(0, 0, GEO.islandR * sc, 0, Math.PI * 2); ctx.fill();
  // Hill practice area: apron and the three ramp lanes
  ctx.fillStyle = ROAD_GREY;
  ctx.fillRect(HILL.apron.x0 * sc, HILL.apron.z0 * sc, (HILL.apron.x1 - HILL.apron.x0) * sc, (HILL.apron.z1 - HILL.apron.z0) * sc);
  for (const l of HILL.lanes) ctx.fillRect((l.x - HILL.laneW / 2) * sc, (HILL.startZ - HILL.laneLen) * sc, HILL.laneW * sc, HILL.laneLen * sc);
  // Target exit highlight
  if (scn?.to != null) { const a = ARMS[scn.to]; ctx.strokeStyle = ROUTE_YELLOW; ctx.lineWidth = GEO.laneW * sc; const l = leftOf(a.d); ctx.beginPath(); ctx.moveTo((a.d.x * 24 + l.x * 1.8) * sc, (a.d.z * 24 + l.z * 1.8) * sc); ctx.lineTo((a.d.x * 120 + l.x * 1.8) * sc, (a.d.z * 120 + l.z * 1.8) * sc); ctx.stroke(); }
}

/** Loaded tile roads near the car, then the route and its finish B. Unloaded ground stays transparent. */
function drawRealMap(ctx, car, tileRoads, route) {
  const sc = MINIMAP_SCALE;
  ctx.strokeStyle = ROAD_GREY; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const roads of tileRoads?.values() ?? []) {
    for (const r of roads) {
      if (r.maxX < car.x - CULL_M || r.minX > car.x + CULL_M || r.maxZ < car.z - CULL_M || r.minZ > car.z + CULL_M) continue;
      ctx.lineWidth = Math.max(MIN_ROAD_PX, r.width * sc);
      strokeLine(ctx, r.pts, sc);
    }
  }
  if (route?.length >= 4) {
    ctx.strokeStyle = ROUTE_YELLOW; ctx.lineWidth = GEO.laneW * sc;
    strokeLine(ctx, route, sc);
    drawFinish(ctx, route.at(-2) * sc, route.at(-1) * sc);
  }
}

/** B = the last route point: a white ring with a yellow dot, no text. */
function drawFinish(ctx, x, y) {
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = FINISH_RING_W;
  ctx.beginPath(); ctx.arc(x, y, FINISH_RING_PX, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#f5c518';
  ctx.beginPath(); ctx.arc(x, y, FINISH_DOT_PX, 0, Math.PI * 2); ctx.fill();
}

function strokeLine(ctx, pts, sc) {
  ctx.beginPath();
  ctx.moveTo(pts[0] * sc, pts[1] * sc);
  for (let k = 2; k + 1 < pts.length; k += 2) ctx.lineTo(pts[k] * sc, pts[k + 1] * sc);
  ctx.stroke();
}
