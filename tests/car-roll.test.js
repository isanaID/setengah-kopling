// Roll on crossfall (Task 6): in a world with hasRoll (the real map) the car tilts with the road
// across its 1.7 m track and rides on the asphalt (ASPHALT_LIFT above the ground mesh); in the
// roundabout the old ride height runs unchanged and roll stays 0.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ROUNDABOUT_WORLD, setWorld, getWorld, rollAt, contactLift } from '../src/active-world.js'
import { ASPHALT_LIFT } from '../src/road-ribbon.js'
import { HILL, HILL_START, heightAt as hillsHeightAt, pitchAt as hillsPitchAt } from '../src/hills.js'
import { CAR, PlayerCar } from '../src/car.js'
import { RealWorld } from '../src/real-world.js'
import { createStartHold } from '../src/map-session.js'
import { buildTile, makeIndex, tileFrame, tileKey, lonLatToTile, tileToLonLat } from '../vendor/peta-inti/index.js'

const near = (actual, expected, eps, msg) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: ${actual} vs ${expected} (eps ${eps})`)

/** Runs fn with world w active, then always restores the roundabout. */
const withWorld = (w, fn) => {
  setWorld(w)
  try { fn() } finally { setWorld(ROUNDABOUT_WORLD) }
}

const road = () => ({ zone: 'road' })
/** 10 % crossfall: the ground rises 0.1 m per metre toward +x (east). */
const crossWorld = { id: 'cross', roadQuery: road, heightAt: (x) => 0.1 * x, hasIsland: false, hasRoll: true }

// --- Car-local wheel contact points in the world ----------------------------------------------
// Mesh rotation is Euler 'YXZ': R = Ry(h) · Rx(−pitch) · Rz(roll) (see tests/car-pose.test.js).
// Car-local +x is the left, +z the front; the wheels touch the ground at local y = 0.
const mul = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) =>
  a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]))
const rx = (t) => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)]
const ry = (t) => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)]
const rz = (t) => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1]
const apply = (m, [x, y, z]) => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
]

/** World positions of the four wheel contact points of a car pose. */
const wheelContacts = (car) => {
  const m = mul(mul(ry(car.h), rx(-car.pitch)), rz(car.roll))
  const t = CAR.track / 2
  const b = CAR.wheelbase / 2
  return [[t, 0, b], [-t, 0, b], [t, 0, -b], [-t, 0, -b]].map((local) => {
    const [dx, dy, dz] = apply(m, local)
    return [car.x + dx, car.y + dy, car.z + dz]
  })
}

test('the car track is 1.7 m', () => {
  assert.equal(CAR.track, 1.7)
})

test('on a 10 % crossfall, facing +z, roll is atan(0.1) with the left (+x) side higher', () => {
  withWorld(crossWorld, () => {
    near(rollAt(3, 5, 0, CAR.track), Math.atan(0.1), 1e-12, 'rollAt facing +z')
    near(rollAt(3, 5, Math.PI, CAR.track), -Math.atan(0.1), 1e-12, 'rollAt facing −z: left is −x, lower')
    near(rollAt(3, 5, Math.PI / 2, CAR.track), 0, 1e-12, 'rollAt facing +x: no crossfall across the track')
  })
})

test('on a 10 % crossfall the car rolls and its four wheels sit on the asphalt', () => {
  withWorld(crossWorld, () => {
    for (const [x, z, h] of [[3, 5, 0], [-12, 40, 0], [7, -3, Math.PI], [2, 2, 0.6]]) {
      const car = new PlayerCar()
      car.reset(x, z, h)
      near(car.roll, rollAt(x, z, h, CAR.track), 0, `car.roll at ${x},${z},${h}`)
      near(car.y, 0.1 * x + ASPHALT_LIFT, 1e-12, `car.y on the plane at ${x},${z},${h}`)
      for (const [wx, wy, wz] of wheelContacts(car)) {
        const asphalt = crossWorld.heightAt(wx, wz) + ASPHALT_LIFT
        assert.ok(wy >= asphalt - 0.02, `wheel at ${wx},${wz} is ${asphalt - wy} m below the asphalt`)
        assert.ok(wy <= asphalt + 0.02, `wheel at ${wx},${wz} floats ${wy - asphalt} m above the asphalt`)
      }
    }
  })
})

test('in a hasRoll world the ride height is the mean of the four wheel contact heights plus the lift', () => {
  // A bumpy world where the four-wheel mean differs from the two-axle mean.
  const bumpy = { id: 'bumpy', roadQuery: road, heightAt: (x, z) => 0.3 * x * x + 0.05 * z, hasIsland: false, hasRoll: true }
  withWorld(bumpy, () => {
    const [x, z, h] = [1.2, -4, 0.4]
    const car = new PlayerCar()
    car.reset(x, z, h)
    const fx = Math.sin(h) * CAR.wheelbase / 2, fz = Math.cos(h) * CAR.wheelbase / 2
    const lx = Math.cos(h) * CAR.track / 2, lz = -Math.sin(h) * CAR.track / 2
    const hs = [[fx + lx, fz + lz], [fx - lx, fz - lz], [-fx + lx, -fz + lz], [-fx - lx, -fz - lz]]
      .map(([dx, dz]) => bumpy.heightAt(x + dx, z + dz))
    near(car.y, (hs[0] + hs[1] + hs[2] + hs[3]) / 4 + ASPHALT_LIFT, 1e-12, 'car.y')
    near(car.pitch, Math.atan2(bumpy.heightAt(x + fx, z + fz) - bumpy.heightAt(x - fx, z - fz), CAR.wheelbase), 1e-15, 'pitch')
  })
})

test('rollAt is exactly 0 and contactLift is 0 in worlds without hasRoll === true', () => {
  const tilted = (hasRoll) => ({ id: 'tilt', roadQuery: road, heightAt: (x) => 0.1 * x, hasIsland: false, ...hasRoll })
  for (const extra of [{}, { hasRoll: false }, { hasRoll: 'true' }, { hasRoll: 1 }]) {
    withWorld(tilted(extra), () => {
      assert.equal(rollAt(3, 5, 0, CAR.track), 0, `rollAt with ${JSON.stringify(extra)}`)
      assert.equal(contactLift(), 0, `contactLift with ${JSON.stringify(extra)}`)
      const car = new PlayerCar()
      car.reset(3, 5, 0)
      assert.equal(car.roll, 0, `car.roll with ${JSON.stringify(extra)}`)
      assert.equal(car.y, 0.1 * 3, `car.y keeps the axle mean with ${JSON.stringify(extra)}`)
    })
  }
  assert.equal(getWorld(), ROUNDABOUT_WORLD)
  assert.equal(contactLift(), 0, 'roundabout lift')
  // On the hill bank the roundabout ground does slope sideways, and roll still stays 0.
  assert.equal(rollAt(HILL_START.x + 4, HILL.startZ - 20, 0, CAR.track), 0, 'roundabout rollAt on the bank')
  withWorld(crossWorld, () => assert.equal(contactLift(), ASPHALT_LIFT, 'hasRoll lift'))
})

test('setWorld accepts worlds with and without hasRoll; the roundabout has none', () => {
  assert.equal('hasRoll' in ROUNDABOUT_WORLD, false)
  withWorld(crossWorld, () => assert.equal(getWorld(), crossWorld))
  const plain = { id: 'plain', roadQuery: road, heightAt: () => 0, hasIsland: false }
  withWorld(plain, () => assert.equal(getWorld(), plain))
})

/** Seeded PRNG (mulberry32), so the 20 poses are the same on every run. */
const mulberry32 = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

test('roundabout: for 20 seeded poses car.y is bit-identical to the old axle formula and roll is 0', () => {
  const rand = mulberry32(20261207)
  const half = CAR.wheelbase / 2
  let raised = 0
  for (let i = 0; i < 20; i++) {
    // Half the poses on the hill area (non-zero heights), half anywhere on the map.
    const onHill = i % 2 === 0
    const x = onHill ? HILL_START.x - 25 + 50 * rand() : -250 + 500 * rand()
    const z = onHill ? HILL.startZ - 70 + 80 * rand() : -250 + 500 * rand()
    const h = -Math.PI + 2 * Math.PI * rand()
    const car = new PlayerCar()
    car.reset(x, z, h)
    const fx = Math.sin(h) * half, fz = Math.cos(h) * half
    const oldY = (hillsHeightAt(x + fx, z + fz) + hillsHeightAt(x - fx, z - fz)) / 2
    assert.equal(car.y, oldY, `car.y at ${x},${z},${h}`)
    assert.equal(car.pitch, hillsPitchAt(x, z, h, CAR.wheelbase), `pitch at ${x},${z},${h}`)
    assert.equal(car.roll, 0, `roll at ${x},${z},${h}`)
    if (oldY !== 0) raised++
  }
  assert.ok(raised >= 5, `premise: several poses stand on raised ground (${raised})`)
})

// --- RealWorld ---------------------------------------------------------------------------------
const BANDUNG = lonLatToTile(107.6098, -6.9147, 16)
const KEY = tileKey(16, Math.floor(BANDUNG.x), Math.floor(BANDUNG.y))
const [LON0] = tileToLonLat(Math.floor(BANDUNG.x), Math.floor(BANDUNG.y), 16)
const lonLatIn = (fx, fz) => { const f = tileFrame(KEY); return f.toLonLat([f.w * fx, f.h * fz]) }
/** Ground rising to the east (~2.7 cm/m), in absolute metres. */
const TILE = buildTile(KEY, { roadsJson: { elements: [] }, sampleAt: (lon) => 720 + 3000 * (lon - LON0) })
const INDEX = makeIndex({
  name: 'Uji roll', route: [lonLatIn(0.2, 0.5), lonLatIn(0.8, 0.5)], a: lonLatIn(0.2, 0.5), b: lonLatIn(0.8, 0.5),
  lengthM: 500, tiles: [KEY], baseHeight: 700,
})

test('RealWorld has hasRoll, and a car facing north on east-rising ground leans right-high', () => {
  const w = new RealWorld(INDEX)
  assert.equal(w.hasRoll, true)
  w.addTile(TILE)
  withWorld(w, () => {
    assert.equal(contactLift(), ASPHALT_LIFT)
    const [x, z] = w.toSession(lonLatIn(0.5, 0.5))
    const car = new PlayerCar()
    car.reset(x, z, Math.PI) // facing north (−z): the left is west, the lower side
    const t = CAR.track / 2
    const expected = Math.atan2(w.heightAt(x - t, z) - w.heightAt(x + t, z), CAR.track)
    assert.ok(expected < -0.01, `premise: the ground falls to the west across the track (${expected})`)
    near(car.roll, expected, 1e-9, 'car.roll from the real heights')
    for (const [wx, wy, wz] of wheelContacts(car)) {
      near(wy, w.heightAt(wx, wz) + ASPHALT_LIFT, 0.02, `wheel at ${wx},${wz} on the asphalt`)
    }
  })
})

// --- Start hold (P2) ---------------------------------------------------------------------------
/** A session whose start tile has status `status`; place() puts the car flat at height 0. */
const holdFixture = (status) => {
  const session = {
    start: { x: 1, z: 2, h: 0 },
    streamer: { update() {}, status: () => status },
    world: { tileKeyAt: () => 'k' },
  }
  const car = { y: 3.5, pitch: 0.04, roll: 0.06 }
  const place = () => { car.y = 0; car.pitch = 0; car.roll = 0 }
  return { session, car, place }
}

test('start hold keeps car.roll, like y and pitch, while the start tile is not ready', () => {
  const { session, car, place } = holdFixture('loading')
  createStartHold().reset(car, session, place)
  assert.equal(car.y, 3.5)
  assert.equal(car.pitch, 0.04)
  assert.equal(car.roll, 0.06)
})

test('start hold keeps the placed roll when the start tile is ready', () => {
  const { session, car, place } = holdFixture('ready')
  createStartHold().reset(car, session, place)
  assert.equal(car.roll, 0)
  assert.equal(car.y, 0)
})
