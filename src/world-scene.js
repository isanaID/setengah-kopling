// Roundabout and hill-area scene (three.js), built from the layout in world.js and the heights in hills.js.
import * as THREE from 'three';
import { GEO, ARMS, leftOf } from './world.js';
import { HILL, heightAt } from './hills.js';
import { SUN_DIR, SUN_DISTANCE } from './render-look.js';

/** Surface colours of the roundabout world; the real-map tiles (tile-mesh.js) use the same ones. */
export const WORLD_COLORS = Object.freeze({ grass: 0x5f8a45, asphalt: 0x3c3f44, white: 0xf2f2f2, kerb: 0xbfbfbf });

// ---------------------------------------------------------------- scene construction
/**
 * Fill `scene` with sky colour, fog and lights, plus the roundabout world (ground, roads, signs,
 * trees, houses and the hill area) in one group.
 * @param {THREE.Scene} scene
 * @returns {{ sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, roundabout: THREE.Group }}
 *   the lights render.js tunes and moves, and the group it hides on a real map
 */
export function buildScene(scene) {
  scene.background = new THREE.Color(0xa9c9e8);
  scene.fog = new THREE.Fog(0xa9c9e8, 120, 420);

  const hemi = new THREE.HemisphereLight(0xdfefff, 0x4a5a3a, 1.1);
  scene.add(hemi);
  const sun = makeCabinSun();
  scene.add(sun, sun.target);   // target in the scene so its matrixWorld updates every frame

  // Everything below belongs to the roundabout world; view.setWorld hides the group on a real map.
  const roundabout = new THREE.Group();
  roundabout.name = 'roundabout';
  scene.add(roundabout);

  const grass = new THREE.MeshLambertMaterial({ color: WORLD_COLORS.grass });
  const asphalt = new THREE.MeshLambertMaterial({ color: WORLD_COLORS.asphalt });
  const white = new THREE.MeshBasicMaterial({ color: WORLD_COLORS.white });
  const kerbMat = new THREE.MeshLambertMaterial({ color: WORLD_COLORS.kerb });

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), grass);
  ground.rotation.x = -Math.PI / 2;
  roundabout.add(ground);

  const flat = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = y; roundabout.add(m); return m; };

  // Ring and island
  flat(new THREE.RingGeometry(GEO.islandR, GEO.ringOuterR, 96), asphalt, 0.02);
  const island = new THREE.Mesh(new THREE.CylinderGeometry(GEO.islandR, GEO.islandR, 0.18, 64), grass);
  island.position.y = 0.09; roundabout.add(island);
  const kerb = new THREE.Mesh(new THREE.TorusGeometry(GEO.islandR, 0.15, 6, 96), kerbMat);
  kerb.rotation.x = Math.PI / 2; kerb.position.y = 0.1; roundabout.add(kerb);
  // Island centrepiece
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 1.2, 24), new THREE.MeshLambertMaterial({ color: 0x9c8c74 }));
  plinth.position.y = 0.7; roundabout.add(plinth);
  addTree(roundabout, 4.5, 3.5, 1.3); addTree(roundabout, -5, -2.5, 1.1); addTree(roundabout, 1, -6, 1.2);

  // Ring markings: dashed outer edge circle
  for (let a = 0; a < Math.PI * 2; a += 0.12) {
    const m = flat(new THREE.PlaneGeometry(0.15, 1.2), white, 0.035);
    m.position.x = Math.cos(a) * (GEO.ringOuterR - 0.4); m.position.z = Math.sin(a) * (GEO.ringOuterR - 0.4);
    m.rotation.z = -a;
  }

  for (const arm of ARMS) {
    const len = GEO.armLen - GEO.armStart;
    const mid = GEO.armStart + len / 2;
    const road = flat(new THREE.PlaneGeometry(GEO.laneW * 2, len), asphalt, 0.021);
    road.position.set(arm.d.x * mid, 0.021, arm.d.z * mid);
    road.rotation.z = -arm.a + Math.PI / 2; // align plane's length with arm

    const flare = flat(new THREE.PlaneGeometry((GEO.laneW + 3) * 2, 9), asphalt, 0.019);
    flare.position.set(arm.d.x * 21.5, 0.019, arm.d.z * 21.5); flare.rotation.z = road.rotation.z;

    const l = leftOf(arm.d);
    // Centre dashes
    for (let s = GEO.ringOuterR + 4; s < GEO.armLen; s += 9) {
      const m = flat(new THREE.PlaneGeometry(0.15, 4), white, 0.04);
      m.position.set(arm.d.x * s, 0.04, arm.d.z * s); m.rotation.z = road.rotation.z;
    }
    // Edge lines
    for (const side of [-1, 1]) {
      const e = flat(new THREE.PlaneGeometry(0.12, len - 6), white, 0.04);
      const s = mid + 3;
      e.position.set(arm.d.x * s + l.x * side * (GEO.laneW - 0.2), 0.04, arm.d.z * s + l.z * side * (GEO.laneW - 0.2));
      e.rotation.z = road.rotation.z;
    }
    // Give-way double dashed line across the inbound lane (UK: inbound lane is on lat < 0)
    for (const ds of [0, 0.5]) {
      for (let w = 0.3; w < GEO.laneW; w += 0.9) {
        const m = flat(new THREE.PlaneGeometry(0.6, 0.25), white, 0.045);
        m.name = `giveWay-${arm.id}`;   // QA visibility probe target
        const s = GEO.giveWayS + ds;
        m.position.set(arm.d.x * s - l.x * w, 0.045, arm.d.z * s - l.z * w);
        m.rotation.z = road.rotation.z;
      }
    }
    // Give-way triangle on approach
    const tri = flat(new THREE.CircleGeometry(1.1, 3), white, 0.045);
    const ts = GEO.giveWayS + 10, tw = GEO.laneW / 2;
    tri.position.set(arm.d.x * ts - l.x * tw, 0.045, arm.d.z * ts - l.z * tw);
    tri.rotation.z = -arm.a - Math.PI / 2;

    // Roadside: trees, houses, a roundabout sign
    for (let s = 40; s < GEO.armLen; s += 14 + Math.random() * 16) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const off = GEO.laneW + 4 + Math.random() * 10;
      const px = arm.d.x * s + l.x * side * off, pz = arm.d.z * s + l.z * side * off;
      if (Math.random() < 0.3 && off > 8) addHouse(roundabout, px + l.x * side * 6, pz + l.z * side * 6, arm.a);
      else addTree(roundabout, px, pz, 0.8 + Math.random() * 0.8);
    }
    addSign(roundabout, arm, l);
  }

  buildHillArea(roundabout, { grass, asphalt, white });
  return { sun, hemi, roundabout };
}

// ---------------------------------------------------------------- sun and cabin shadow
// The sun lights the world as before and casts the cabin shadow (spec §7.6). Its shadow camera
// covers only ±SHADOW_HALF m around the player car; render.js moves light and target onto the
// car each frame (sunPlacement in render-look.js), so the light direction never changes. World
// meshes neither cast nor receive, so only cockpit meshes go into the shadow map.
const SHADOW_HALF = 2;          // m, half-width of the orthographic shadow camera
const SHADOW_MAP = 2048;        // px
const SHADOW_DEPTH = 5;         // m in front of and behind the car along the light
function makeCabinSun() {
  const sun = new THREE.DirectionalLight(0xfff3df, 1.6);
  sun.position.set(SUN_DIR.x * SUN_DISTANCE, SUN_DIR.y * SUN_DISTANCE, SUN_DIR.z * SUN_DISTANCE);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  const cam = sun.shadow.camera;
  cam.left = -SHADOW_HALF; cam.right = SHADOW_HALF; cam.top = SHADOW_HALF; cam.bottom = -SHADOW_HALF;
  cam.near = SUN_DISTANCE - SHADOW_DEPTH; cam.far = SUN_DISTANCE + SHADOW_DEPTH;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  return sun;
}

// ---------------------------------------------------------------- hill practice area
// Every surface height comes from heightAt() in hills.js, the same function the car's
// ride height and pitch use, so wheels and road cannot disagree.
const HILL_STEP = 0.5;      // m between rows along a lane (brief: <= 0.5 m)
const BANK_GRID = 1;        // m grass embankment grid (brief: <= 1 m)
const ASPHALT_LIFT = 0.02;  // m above heightAt, same lift as the roundabout asphalt
const LINE_LIFT = 0.04;     // m above heightAt for painted lines
const EDGE_LINE_W = 0.12;   // m, matches the roundabout edge lines
const ROAD_HALF = HILL.laneW / 2 + HILL.shoulder;

function buildHillArea(scene, { grass, asphalt, white }) {
  const { apron, lanes, startZ, laneLen } = HILL;
  const apronMesh = new THREE.Mesh(new THREE.PlaneGeometry(apron.x1 - apron.x0, apron.z1 - apron.z0), asphalt);
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.position.set((apron.x0 + apron.x1) / 2, ASPHALT_LIFT, (apron.z0 + apron.z1) / 2);
  scene.add(apronMesh);

  const zTop = startZ - laneLen;
  const lines = { pos: [], idx: [] };
  for (const lane of lanes) {
    const road = { pos: [], idx: [] };
    addLaneStrip(road, lane.x - ROAD_HALF, lane.x + ROAD_HALF, startZ, zTop, ASPHALT_LIFT);
    scene.add(new THREE.Mesh(toGeometry(road), asphalt));
    for (const side of [-1, 1]) {
      const xc = lane.x + side * (HILL.laneW / 2 - EDGE_LINE_W / 2);
      addLaneStrip(lines, xc - EDGE_LINE_W / 2, xc + EDGE_LINE_W / 2, startZ, zTop, LINE_LIFT);
    }
    addGradeSign(scene, lane);
  }
  scene.add(new THREE.Mesh(toGeometry(lines), white));
  scene.add(new THREE.Mesh(toGeometry(bankGrid()), grass));
}

// Strip between z0 and z1 (any order) and between x0 < x1, rows every <= HILL_STEP m, each
// vertex at heightAt + lift. Rows run toward +z so pushQuad's winding faces up. Appends to
// { pos, idx } so several strips share one geometry.
function addLaneStrip(buf, x0, x1, z0, z1, lift) {
  const zA = Math.min(z0, z1), zB = Math.max(z0, z1);
  const rows = Math.ceil((zB - zA) / HILL_STEP);
  const base = buf.pos.length / 3;
  for (let i = 0; i <= rows; i++) {
    const z = zA + (zB - zA) * (i / rows);
    buf.pos.push(x0, heightAt(x0, z) + lift, z, x1, heightAt(x1, z) + lift, z);
  }
  for (let i = 0; i < rows; i++) pushQuad(buf.idx, base + 2 * i, base + 2 * i + 1, base + 2 * i + 2, base + 2 * i + 3);
}

// Grass grid over HILL.box. Cells that are flat (all corners at 0) are left to the base
// ground plane, and cells under a lane strip are skipped so grass never pokes through asphalt.
function bankGrid() {
  const { box } = HILL;
  const x0 = Math.floor(box.x0), z0 = Math.floor(box.z0);
  const nx = Math.ceil(box.x1) - x0, nz = Math.ceil(box.z1) - z0;
  const pos = [], idx = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) pos.push(x0 + i * BANK_GRID, heightAt(x0 + i * BANK_GRID, z0 + j * BANK_GRID), z0 + j * BANK_GRID);
  }
  const at = (i, j) => j * (nx + 1) + i;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const c = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
      if (c.every(k => pos[k * 3 + 1] === 0)) continue;
      if (underRoad(x0 + (i + 0.5) * BANK_GRID, z0 + (j + 0.5) * BANK_GRID)) continue;
      pushQuad(idx, c[0], c[1], c[2], c[3]);
    }
  }
  return { pos, idx };
}

function underRoad(x, z) {
  const s = HILL.startZ - z;
  return s >= 0 && s <= HILL.laneLen && HILL.lanes.some(l => Math.abs(x - l.x) < ROAD_HALF);
}

// Quad with a -> b toward +x and a -> c toward +z: triangles (a, c, b) and (b, c, d) are
// counter-clockwise seen from +y, so the face normals point up.
function pushQuad(idx, a, b, c, d) {
  idx.push(a, c, b, b, c, d);
}

function toGeometry({ pos, idx }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// "8%" / "12%" / "18%" board at the foot of a lane, on the driver's left (west) when facing
// up the slope. Size and place were measured from HILL_START's cockpit camera at 1280x720:
// a 2.8 m board at z = startZ + 2 is ~44 px wide and clear of both A-pillars; closer to the
// start the right pillar covers the 18% board. The board stays 0.3 m off the shoulder edge
// and its bottom (2.3 m) clears a car. Front and back faces carry the same texture, so it
// reads correctly from the apron and from downhill.
const SIGN_W = 2.8, SIGN_H = 1.4, SIGN_Y = 3.0, SIGN_GAP = 0.3, SIGN_POST_R = 0.06;
function addGradeSign(scene, lane) {
  const x = lane.x - ROAD_HALF - SIGN_GAP - SIGN_W / 2, z = HILL.startZ + 2;
  const postH = SIGN_Y - SIGN_H / 2;
  const postGeo = new THREE.CylinderGeometry(SIGN_POST_R, SIGN_POST_R, postH, 6);
  const postMat = new THREE.MeshLambertMaterial({ color: 0x888888 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(x + side * (SIGN_W / 2 - 0.25), postH / 2, z); scene.add(post);
  }
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 128);
  c.strokeStyle = '#c00'; c.lineWidth = 12; c.strokeRect(6, 6, 244, 116);
  c.font = 'bold 92px sans-serif'; c.fillStyle = '#000'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(`${Math.round(lane.grade * 100)}%`, 128, 68);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) });
  const geo = new THREE.PlaneGeometry(SIGN_W, SIGN_H);
  const front = new THREE.Mesh(geo, mat); // PlaneGeometry faces +z: toward the apron
  front.name = `gradeSign-${Math.round(lane.grade * 100)}`;   // QA visibility probe target
  front.position.set(x, SIGN_Y, z + 0.01); scene.add(front);
  const back = new THREE.Mesh(geo, mat); // faces −z: readable from the ramp, not mirrored
  back.rotation.y = Math.PI; back.position.set(x, SIGN_Y, z - 0.01); scene.add(back);
}

function addTree(scene, x, z, k) {
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * k, 0.25 * k, 2 * k, 6), new THREE.MeshLambertMaterial({ color: 0x6b4f33 }));
  trunk.position.set(x, k, z); scene.add(trunk);
  const top = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6 * k, 0), new THREE.MeshLambertMaterial({ color: 0x3f6f35, flatShading: true }));
  top.position.set(x, 2.6 * k, z); scene.add(top);
}

function addHouse(scene, x, z, a) {
  const g = new THREE.Group();
  const colors = [0xd8cfc0, 0xb9876b, 0xe6dfcf, 0xa96b4f];
  const body = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 7), new THREE.MeshLambertMaterial({ color: colors[(Math.random() * 4) | 0] }));
  body.position.y = 2.5; g.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(6.2, 3, 4), new THREE.MeshLambertMaterial({ color: 0x5b3a33, flatShading: true }));
  roof.position.y = 6.5; roof.rotation.y = Math.PI / 4; roof.scale.z = 0.85; g.add(roof);
  g.position.set(x, 0, z); g.rotation.y = -a; scene.add(g);
}

function addSign(scene, arm, l) {
  // Blue-on-white is fine for a prototype; UK map-type advance sign placeholder.
  const s = GEO.giveWayS + 45, side = GEO.laneW + 1.5;
  const x = arm.d.x * s - l.x * side, z = arm.d.z * s - l.z * side;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), new THREE.MeshLambertMaterial({ color: 0x888888 }));
  post.position.set(x, 1.2, z); scene.add(post);
  const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 192;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 192);
  c.strokeStyle = '#000'; c.lineWidth = 8; c.strokeRect(4, 4, 248, 184);
  c.beginPath(); c.arc(128, 100, 34, 0, Math.PI * 2); c.lineWidth = 12; c.stroke();
  c.font = 'bold 22px sans-serif'; c.fillStyle = '#000'; c.textAlign = 'center';
  const name = k => ARMS[(arm.id + k) % 4].town;
  c.fillText(name(2), 128, 40); // straight ahead (2nd exit)
  c.textAlign = 'left'; c.fillText(name(3), 166, 110); // right (3rd)
  c.textAlign = 'right'; c.fillText(name(1), 90, 110); // left (1st)
  const board = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.65), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) }));
  board.position.set(x, 2.8, z);
  board.rotation.y = Math.atan2(arm.d.x, arm.d.z); // face inbound traffic
  scene.add(board);
}
