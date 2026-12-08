// Task 6 fix 1. F1: next to a tile that is not loaded (the map edge, a loading or failed tile),
// RealWorld.heightAt reads 0, so a roll or wheel sample there would tilt the car by ~87° and sink
// it. When any of the 8 points sync samples has no ground, the car falls back to the old axle
// formula plus contactLift(), with roll 0. F2: pin the z part of the left vector (cos h, −sin h).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ROUNDABOUT_WORLD, setWorld, getWorld, rollAt, hasGroundAt } from '../src/active-world.js'
import { ASPHALT_LIFT } from '../src/road-ribbon.js'
import { CAR, PlayerCar } from '../src/car.js'
import { RealWorld } from '../src/real-world.js'
import { openPack } from '../src/map-pack.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'

const near = (actual, expected, eps, msg) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: ${actual} vs ${expected} (eps ${eps})`)

/** Runs fn with world w active, then always restores the roundabout. */
const withWorld = (w, fn) => {
  setWorld(w)
  try { fn() } finally { setWorld(ROUNDABOUT_WORLD) }
}

const road = () => ({ zone: 'road' })
const DEG = Math.PI / 180

/** The 8 points sync samples in a hasRoll world, worked out here from the left vector (cos h, −sin h). */
const samplePoints = (x, z, h) => {
  const fx = Math.sin(h) * CAR.wheelbase / 2, fz = Math.cos(h) * CAR.wheelbase / 2
  const lx = Math.cos(h) * CAR.track / 2, lz = -Math.sin(h) * CAR.track / 2
  return {
    'front-left wheel': [x + fx + lx, z + fz + lz],
    'front-right wheel': [x + fx - lx, z + fz - lz],
    'rear-left wheel': [x - fx + lx, z - fz + lz],
    'rear-right wheel': [x - fx - lx, z - fz - lz],
    'front axle': [x + fx, z + fz],
    'rear axle': [x - fx, z - fz],
    'left roll point': [x + lx, z + lz],
    'right roll point': [x - lx, z - lz],
  }
}

/** Old axle formula (mean height under the front and rear axle) plus the asphalt lift. */
const axleY = (w, x, z, h) => {
  const fx = Math.sin(h) * CAR.wheelbase / 2, fz = Math.cos(h) * CAR.wheelbase / 2
  return (w.heightAt(x + fx, z + fz) + w.heightAt(x - fx, z - fz)) / 2 + ASPHALT_LIFT
}

// --- E3: the world contract -------------------------------------------------------------------

test('setWorld rejects a hasGroundAt that is present but not a function (TypeError)', () => {
  const base = { id: 'g', roadQuery: road, heightAt: () => 0, hasIsland: false, hasRoll: true }
  for (const bad of [1, 'yes', true, null, {}]) {
    assert.throws(() => setWorld({ ...base, hasGroundAt: bad }), TypeError, `hasGroundAt = ${JSON.stringify(bad)}`)
    assert.equal(getWorld(), ROUNDABOUT_WORLD, 'a rejected world is not activated')
  }
  const ok = { ...base, hasGroundAt: () => true }
  withWorld(ok, () => assert.equal(getWorld(), ok))
  withWorld(base, () => assert.equal(getWorld(), base))
})

test('hasGroundAt in the active world: true without the method, otherwise the world answers', () => {
  assert.equal(hasGroundAt(1e6, -1e6), true, 'roundabout has no hasGroundAt: always loaded')
  const plain = { id: 'p', roadQuery: road, heightAt: () => 0, hasIsland: false, hasRoll: true }
  withWorld(plain, () => assert.equal(hasGroundAt(5, 5), true, 'world without the method'))
  const half = { ...plain, id: 'h', hasGroundAt: (x) => x < 0 }
  withWorld(half, () => {
    assert.equal(hasGroundAt(-1, 0), true)
    assert.equal(hasGroundAt(1, 0), false)
  })
})

// --- F1: the fallback in a fake hasRoll world ------------------------------------------------

/** Ground where the four-wheel mean differs from the axle mean and the car rolls (as in car-roll.test.js). */
const bumpyHeight = (x, z) => 0.3 * x * x + 0.05 * z
/** A hasRoll world with a 1 cm hole of missing ground at (hx, hz): heightAt reads 0 there, like RealWorld. */
const holeWorld = (hx, hz) => {
  const inHole = (x, z) => Math.hypot(x - hx, z - hz) < 0.01
  return {
    id: 'hole', roadQuery: road, hasIsland: false, hasRoll: true,
    heightAt: (x, z) => (inHole(x, z) ? 0 : bumpyHeight(x, z)),
    hasGroundAt: (x, z) => !inHole(x, z),
  }
}
const POSE = [1.2, -4, 0.4]

test('premise: on loaded bumpy ground the car rolls and its y is not the axle formula', () => {
  const w = holeWorld(1e6, 1e6)
  withWorld(w, () => {
    const car = new PlayerCar()
    car.reset(...POSE)
    assert.ok(Math.abs(car.roll) > 0.3, `roll ${car.roll}`)
    assert.ok(Math.abs(car.y - axleY(w, ...POSE)) > 0.05, `y ${car.y} vs axle ${axleY(w, ...POSE)}`)
  })
})

for (const [name, [hx, hz]] of Object.entries(samplePoints(...POSE))) {
  test(`with no ground under the ${name}, roll is 0 and y is the axle formula plus the lift`, () => {
    const w = holeWorld(hx, hz)
    withWorld(w, () => {
      const car = new PlayerCar()
      car.reset(...POSE)
      assert.equal(car.roll, 0, `roll with the ${name} over missing ground`)
      near(car.y, axleY(w, ...POSE), 1e-12, `y with the ${name} over missing ground`)
    })
  })
}

test('on loaded ground a world with hasGroundAt gives exactly the pose of a world without it', () => {
  const withMethod = holeWorld(3, 3) // a hole 7 m away, under none of the 8 points
  const without = { id: 'plain', roadQuery: road, hasIsland: false, hasRoll: true, heightAt: bumpyHeight }
  const poseIn = (w) => {
    let pose
    withWorld(w, () => { const car = new PlayerCar(); car.reset(...POSE); pose = [car.y, car.pitch, car.roll] })
    return pose
  }
  assert.deepEqual(poseIn(withMethod), poseIn(without))
})

// --- F1: RealWorld --------------------------------------------------------------------------

const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const KEY = tileKey(16, Math.floor(BANDUNG.x), Math.floor(BANDUNG.y))
const [LON0] = tileToLonLat(Math.floor(BANDUNG.x), Math.floor(BANDUNG.y), 16)
const lonLatIn = (fx, fz) => { const f = tileFrame(KEY); return f.toLonLat([f.w * fx, f.h * fz]) }
/** Ground rising to the east (~2.7 cm/m) at 20 m above baseHeight, so a 0 read is far off. */
const TILE = buildTile(KEY, { roadsJson: { elements: [] }, sampleAt: (lon) => 720 + 3000 * (lon - LON0) })
const INDEX = makeIndex({
  name: 'Uji tepi', route: [lonLatIn(0.2, 0.5), lonLatIn(0.8, 0.5)], a: lonLatIn(0.2, 0.5), b: lonLatIn(0.8, 0.5),
  lengthM: 500, tiles: [KEY], baseHeight: 700,
})
const oneTileWorld = () => { const w = new RealWorld(INDEX); w.addTile(TILE); return w }

/** Session x of the east edge of the loaded area along row z, by bisection on hasTile(tileKeyAt). */
const eastEdge = (w, x, z) => {
  const loaded = (px) => w.hasTile(w.tileKeyAt(px, z))
  let lo = x, hi = x
  while (loaded(hi)) hi += 50
  while (hi - lo > 1e-4) { const mid = (lo + hi) / 2; if (loaded(mid)) lo = mid; else hi = mid }
  return lo
}

test('RealWorld.hasGroundAt is true exactly where the tile under the point is loaded, and works detached', () => {
  const w = oneTileWorld()
  const [cx, cz] = w.toSession(lonLatIn(0.5, 0.5))
  const edge = eastEdge(w, cx, cz)
  const { hasGroundAt: detached } = w
  for (const x of [cx, edge - 0.01, edge + 0.01, edge + 100]) {
    assert.equal(w.hasGroundAt(x, cz), w.hasTile(w.tileKeyAt(x, cz)), `x ${x}`)
    assert.equal(detached(x, cz), w.hasGroundAt(x, cz), `detached at x ${x}`)
  }
  assert.equal(w.hasGroundAt(cx, cz), true)
  assert.equal(w.hasGroundAt(edge + 0.01, cz), false)
  assert.equal(w.heightAt(edge + 0.01, cz), 0, 'premise: heightAt reads 0 off the loaded tile')
})

test('RealWorld: a car 0.4 m inside the edge of the only tile, 10° off the edge, does not roll or sink', () => {
  const w = oneTileWorld()
  const [cx, cz] = w.toSession(lonLatIn(0.5, 0.5))
  const x = eastEdge(w, cx, cz) - 0.4
  const h = Math.PI - 10 * DEG // facing north, 10° toward the east edge
  withWorld(w, () => {
    const car = new PlayerCar()
    car.reset(x, cz, h)
    const ground = w.heightAt(x, cz)
    assert.ok(ground > 15, `premise: the ground is well above 0 (${ground})`)
    assert.equal(car.roll, 0)
    near(car.y, ground + ASPHALT_LIFT, 0.05, 'y stays on the ground')
  })
})

test('Dago east edge: at the edge stop line, from 5° to 90°, the car keeps a small roll and its ground height', () => {
  const pack = openPack(new Uint8Array(readFileSync(new URL('../assets/maps/dago.peta.zip', import.meta.url))), 'dago.peta.zip')
  const w = new RealWorld(pack.index)
  for (const t of pack.tiles.values()) w.addTile(t)
  const [ax, z] = w.toSession(pack.index.route.lonlat[0])
  const edge = eastEdge(w, ax, z)
  withWorld(w, () => {
    // The review's pose: 0.4 m inside the edge, heading north 10° toward it (HEAD gave roll 86.9°, y 15.7 m).
    const car = new PlayerCar()
    car.reset(edge - 0.4, z, Math.PI - 10 * DEG)
    const ground = w.heightAt(edge - 0.4, z)
    assert.ok(ground > 20, `premise: the ground is well above 0 (${ground})`)
    assert.equal(car.roll, 0, 'review pose roll')
    near(car.y, ground + ASPHALT_LIFT, 0.05, 'review pose y')
    for (const deg of [5, 10, 20, 30, 45, 60, 90]) {
      const t = deg * DEG
      const x = edge - (2 * Math.sin(t) + 0.01) // map-edge.js stops the car 2 m along the heading
      car.reset(x, z, Math.PI - t)
      assert.ok(Math.abs(car.roll) < 5 * DEG, `${deg}°: roll ${car.roll / DEG}°`)
      near(car.y, w.heightAt(x, z) + ASPHALT_LIFT, 0.2, `${deg}°: y`)
    }
  })
})

// --- F2: the z part of the left vector -------------------------------------------------------

test('rollAt on ground that rises to the north (−z): facing east, the left (−z) side is higher by atan(0.1)', () => {
  const north = { id: 'north', roadQuery: road, heightAt: (x, z) => -0.1 * z, hasIsland: false, hasRoll: true }
  withWorld(north, () => {
    near(rollAt(3, 5, Math.PI / 2, CAR.track), Math.atan(0.1), 1e-12, 'facing east')
    near(rollAt(3, 5, -Math.PI / 2, CAR.track), -Math.atan(0.1), 1e-12, 'facing west')
    // At h = 0.6 the left offset has z part −0.85·sin h, so the rise is 0.1·sin h per metre of track.
    near(rollAt(3, 5, 0.6, CAR.track), Math.atan(0.1 * Math.sin(0.6)), 1e-12, 'at h = 0.6')
    const car = new PlayerCar()
    car.reset(3, 5, 0.6)
    near(car.roll, Math.atan(0.1 * Math.sin(0.6)), 1e-12, 'car.roll at h = 0.6')
  })
})

test('on ground 0.3·x·z at h = 0.6, car.y is the mean of the four wheels placed with the left vector (cos h, −sin h)', () => {
  const saddle = { id: 'saddle', roadQuery: road, heightAt: (x, z) => 0.3 * x * z, hasIsland: false, hasRoll: true }
  withWorld(saddle, () => {
    const [x, z, h] = [1.5, -2, 0.6]
    const car = new PlayerCar()
    car.reset(x, z, h)
    const pts = samplePoints(x, z, h)
    const wheels = ['front-left wheel', 'front-right wheel', 'rear-left wheel', 'rear-right wheel']
      .map((k) => saddle.heightAt(...pts[k]))
    near(car.y, (wheels[0] + wheels[1] + wheels[2] + wheels[3]) / 4 + ASPHALT_LIFT, 1e-12, 'car.y')
    // With the z sign flipped the mean moves by 0.3·2·(track/2)²·sin h·cos h ≈ 0.2 m.
    const flipped = 0.3 * 2 * (CAR.track / 2) ** 2 * Math.sin(h) * Math.cos(h)
    assert.ok(flipped > 0.15, `premise: a flipped z sign moves y by ${flipped} m`)
  })
})
