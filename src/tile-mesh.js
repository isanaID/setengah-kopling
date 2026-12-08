// three.js meshes for the real-map tiles: one group per tile (ground, then every road in one draw
// call) built from the plain arrays in tile-geometry.js, and the layer that keeps them in step with
// a TileStreamer. A tile takes 7–15 ms to build, more than a frame can spare, so it is built in
// small steps on a time-boxed queue: render.js calls buildStep() each frame, which spends about
// TILE_BUILD_BUDGET_MS on the oldest waiting tile. A tile's group joins the scene only once it is
// whole; a tile dropped mid-build is closed and the meshes it had made are freed.
// The map route is painted on the road as a thin yellow line (Task 10): it is part of the same
// road buffer, drawn last, so it costs no extra draw call, and it is built in steps like a road.
// The centre dashes along the route are drawn once more after it, in the line colour, so the lane
// marking stays visible on top of the yellow line (fix round 1).
import * as THREE from 'three';
import { WORLD_COLORS } from './world-scene.js';
import { tileGeometrySteps, tileToSession, roadDrawBuffer } from './tile-geometry.js';
import { createTimeBoxedQueue } from './time-boxed-queue.js';
import { tileFrame } from '../vendor/peta-inti/index.js';

/** Tile-building time per frame (ms). A frame spends at most this plus one step: one road, the
 *  ground, or the merged road buffer, each under ~1 ms on the Dago pack. */
const TILE_BUILD_BUDGET_MS = 4;

// One instance of each material for every tile, the roundabout's colours: streaming never
// creates materials, and the real map looks like the roundabout world.
// Roads sit a fixed few cm above the ground for every width. They are drawn after the ground
// (renderOrder) and write no depth, so inside the one road draw call a later triangle covers an
// earlier one: roadDrawBuffer puts wider roads last, and a wide road paints over a narrow road's
// lines at a crossing. polygonOffset keeps the thin lift ahead of the ground far from the camera.
const MATERIALS = Object.freeze({
  grass: new THREE.MeshLambertMaterial({ color: WORLD_COLORS.grass }),
  roads: new THREE.MeshLambertMaterial({
    vertexColors: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }),
});
const ROAD_RENDER_ORDER = 1;
/** Route line: the minimap's route yellow over asphalt at this opacity, kept opaque so the one
 *  road draw call needs no blending. */
const ROUTE_YELLOW = 0xf5c518;
const ROUTE_OPACITY = 0.35;
/** Linear RGB per road part, from the roundabout's sRGB colours. */
const ROAD_COLORS = Object.freeze({
  asphalt: new THREE.Color(WORLD_COLORS.asphalt).toArray(),
  lines: new THREE.Color(WORLD_COLORS.white).toArray(),
  route: new THREE.Color(WORLD_COLORS.asphalt).lerp(new THREE.Color(ROUTE_YELLOW), ROUTE_OPACITY).toArray(),
});

function toGeometry({ pos, nrm, idx, col }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // Lambert shading follows the slope: the ground carries smooth vertex normals, and each road
  // piece the normal of the ground triangle under it.
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Frees the tile's GPU buffers; the shared materials stay. */
export function disposeTileMesh(group) {
  group.traverse(o => o.geometry?.dispose());
}

/**
 * One tile as a group named `tile-<key>`, vertices in session metres (no transform on the group),
 * built in steps: each next() does one small piece and the last returns the group. Closed before
 * it finishes (the tile was dropped) or failing, it frees the meshes it had made.
 * @param {object} tile tile format v1
 * @param {(x: number, z: number) => number[]} toSession tile metres → session metres (tileToSession)
 * @param {number} baseHeight index.baseHeight of the pack
 * @param {number[][]|null} routeLonLat index.route.lonlat of the pack, painted on the road
 * @param {((tile: object) => Generator)|null} [afterJunctions] run right after the tile's junction memo
 *   fills (RealWorld.junctionIndexSteps: the junction index is built here, not in a physics step)
 * @returns {Generator<void, THREE.Group, void>}
 */
function* tileMeshSteps(tile, toSession, baseHeight, routeLonLat, afterJunctions = null) {
  const group = new THREE.Group();
  group.name = `tile-${tile.key}`;
  let finished = false;
  try {
    const { ground, layers, junctions, route, routeDashes } = yield* tileGeometrySteps(tile, toSession, baseHeight, routeLonLat, afterJunctions);
    group.add(new THREE.Mesh(toGeometry(ground), MATERIALS.grass));
    yield;
    const roads = roadDrawBuffer(layers, ROAD_COLORS, route, routeDashes, junctions);
    if (roads.idx.length > 0) {
      const mesh = new THREE.Mesh(toGeometry(roads), MATERIALS.roads);
      mesh.renderOrder = ROAD_RENDER_ORDER;
      group.add(mesh);
    }
    finished = true;
    return group;
  } finally {
    if (!finished) disposeTileMesh(group);
  }
}

/**
 * Tile meshes in `scene` for the tiles a TileStreamer has loaded. A ready tile waits in the
 * time-boxed queue and is built across frames by buildStep(); a dropped tile leaves the scene, or
 * the queue, at once.
 * @param {THREE.Scene} scene
 */
export function createTileLayer(scene) {
  const meshes = new Map();    // key → group in the scene
  const queue = createTimeBoxedQueue({
    budgetMs: TILE_BUILD_BUDGET_MS,
    now: () => performance.now(),
    onDone: (key, group) => { scene.add(group); meshes.set(key, group); },
    // The tile stays drivable, just not drawn.
    onError: (key, error) => console.error(`Petak ${key} tidak bisa digambar`, error),
  });
  let unsubscribe = [];

  function remove(key) {
    queue.cancel(key);
    const group = meshes.get(key);
    if (!group) return;
    scene.remove(group);
    disposeTileMesh(group);
    meshes.delete(key);
  }

  function detach() {
    for (const off of unsubscribe) off();
    unsubscribe = [];
    queue.clear();
    for (const key of [...meshes.keys()]) remove(key);
  }

  /** Follow `streamer`; `route` (index.route.lonlat) is painted on each tile's roads, or none. */
  function attach(streamer, route = null) {
    detach();
    const { world } = streamer;
    const indexSteps = typeof world.junctionIndexSteps === 'function' ? t => world.junctionIndexSteps(t) : null;
    const stepsFor = tile => tileMeshSteps(
      tile, tileToSession(tileFrame(tile.key), p => world.toSession(p)), world.baseHeight, route, indexSteps);
    unsubscribe = [
      streamer.onReady(tile => { remove(tile.key); queue.add(tile.key, stepsFor(tile)); }),
      streamer.onDrop(remove),
    ];
  }

  return {
    attach, detach,
    /** Spends about TILE_BUILD_BUDGET_MS building waiting tiles; call once per frame. */
    buildStep: () => queue.step(),
    get meshCount() { return meshes.size; },
    /** Tiles waiting or half-built. */
    get pendingCount() { return queue.size; },
  };
}
