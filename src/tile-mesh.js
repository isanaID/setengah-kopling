// three.js meshes for the real-map tiles: one group per tile (ground, asphalt, white lines) built
// from the plain arrays in tile-geometry.js, and the layer that keeps them in step with a
// TileStreamer. The layer builds at most one tile per frame; render.js calls buildNext() each frame.
import * as THREE from 'three';
import { WORLD_COLORS } from './world-scene.js';
import { tileGeometry, tileToSession } from './tile-geometry.js';
import { tileFrame } from '../vendor/peta-inti/index.js';

// One instance of each material for every tile, the roundabout's colours: streaming never
// creates materials, and the real map looks like the roundabout world.
const MATERIALS = Object.freeze({
  grass: new THREE.MeshLambertMaterial({ color: WORLD_COLORS.grass }),
  asphalt: new THREE.MeshLambertMaterial({ color: WORLD_COLORS.asphalt }),
  white: new THREE.MeshBasicMaterial({ color: WORLD_COLORS.white }),
});

function toGeometry({ pos, idx }, withNormals) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  if (withNormals) g.computeVertexNormals();   // Lambert shading follows the slope
  return g;
}

/**
 * One tile as a group named `tile-<key>`, vertices in session metres (no transform on the group).
 * @param {object} tile tile format v1
 * @param {(x: number, z: number) => number[]} toSession tile metres → session metres (tileToSession)
 * @param {number} baseHeight index.baseHeight of the pack
 * @returns {THREE.Group}
 */
export function buildTileMesh(tile, toSession, baseHeight) {
  const { ground, asphalt, lines } = tileGeometry(tile, toSession, baseHeight);
  const group = new THREE.Group();
  group.name = `tile-${tile.key}`;
  group.add(new THREE.Mesh(toGeometry(ground, true), MATERIALS.grass));
  if (asphalt.idx.length > 0) group.add(new THREE.Mesh(toGeometry(asphalt, true), MATERIALS.asphalt));
  if (lines.idx.length > 0) group.add(new THREE.Mesh(toGeometry(lines, false), MATERIALS.white));
  return group;
}

/** Frees the tile's GPU buffers; the shared materials stay. */
export function disposeTileMesh(group) {
  group.traverse(o => o.geometry?.dispose());
}

/**
 * Tile meshes in `scene` for the tiles a TileStreamer has loaded. A ready tile waits in a queue
 * until buildNext(); a dropped tile leaves the scene (or the queue) at once.
 * @param {THREE.Scene} scene
 */
export function createTileLayer(scene) {
  const meshes = new Map();    // key → group in the scene
  const pending = new Map();   // key → tile waiting for its mesh, in the order they became ready
  let streamer = null;
  let unsubscribe = [];

  function remove(key) {
    pending.delete(key);
    const group = meshes.get(key);
    if (!group) return;
    scene.remove(group);
    disposeTileMesh(group);
    meshes.delete(key);
  }

  function detach() {
    for (const off of unsubscribe) off();
    unsubscribe = [];
    streamer = null;
    for (const key of [...meshes.keys(), ...pending.keys()]) remove(key);
  }

  function attach(s) {
    detach();
    streamer = s;
    unsubscribe = [
      s.onReady(tile => { remove(tile.key); pending.set(tile.key, tile); }),
      s.onDrop(remove),
    ];
  }

  /** Builds the oldest waiting tile, if any. @returns {string|null} its key */
  function buildNext() {
    const next = pending.entries().next();
    if (next.done || !streamer) return null;
    const [key, tile] = next.value;
    pending.delete(key);
    const { world } = streamer;
    try {
      const group = buildTileMesh(tile, tileToSession(tileFrame(key), p => world.toSession(p)), world.baseHeight);
      scene.add(group);
      meshes.set(key, group);
    } catch (e) {
      console.error(`Petak ${key} tidak bisa digambar`, e);   // the tile stays drivable, just not drawn
    }
    return key;
  }

  return { attach, detach, buildNext, get meshCount() { return meshes.size; }, get pendingCount() { return pending.size; } };
}
