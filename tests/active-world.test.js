// Dunia aktif: car.js dan main.js bertanya jalan dan tinggi lewat src/active-world.js, supaya
// dunia peta nyata (Task 7) bisa menggantikan bundaran tanpa menyentuh fisika mobil.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ROUNDABOUT_WORLD, setWorld, getWorld, roadQuery, heightAt, pitchAt,
} from '../src/active-world.js'
import { roadQuery as worldRoadQuery } from '../src/world.js'
import { HILL, HILL_START, heightAt as hillsHeightAt, pitchAt as hillsPitchAt } from '../src/hills.js'
import { CAR, PlayerCar } from '../src/car.js'

const flatWorld = (h = 7) => ({ id: 'flat', roadQuery: () => ({ zone: 'road' }), heightAt: () => h, hasIsland: false })
/** Dunia miring: tinggi naik 0.1 m per meter ke arah +z (selatan). */
const slopeWorld = { id: 'slope', roadQuery: () => ({ zone: 'road' }), heightAt: (x, z) => 0.1 * z, hasIsland: false }

/** Menjalankan fn dengan dunia w aktif, lalu selalu memulihkan bundaran. */
const withWorld = (w, fn) => {
  setWorld(w)
  try { fn() } finally { setWorld(ROUNDABOUT_WORLD) }
}

test('default world is the roundabout and answers like world.js', () => {
  assert.equal(getWorld().id, 'roundabout')
  assert.deepEqual(roadQuery(0, 0), worldRoadQuery(0, 0))
  assert.equal(heightAt(150, 150), hillsHeightAt(150, 150))
})

test('setWorld swaps roadQuery and heightAt', () => {
  setWorld({ id: 'flat', roadQuery: () => ({ zone: 'road' }), heightAt: () => 7, hasIsland: false })
  assert.equal(heightAt(0, 0), 7); assert.equal(roadQuery(0, 0).zone, 'road')
  setWorld(ROUNDABOUT_WORLD)
})

test('ROUNDABOUT_WORLD has the island and wraps world.js and hills.js', () => {
  assert.equal(ROUNDABOUT_WORLD.id, 'roundabout')
  assert.equal(ROUNDABOUT_WORLD.hasIsland, true)
  assert.equal(ROUNDABOUT_WORLD.roadQuery, worldRoadQuery)
  assert.equal(ROUNDABOUT_WORLD.heightAt, hillsHeightAt)
})

test('getWorld returns the world given to setWorld', () => {
  const w = flatWorld()
  withWorld(w, () => assert.equal(getWorld(), w))
  assert.equal(getWorld(), ROUNDABOUT_WORLD)
})

test('roundabout answers match world.js and hills.js on the hill, the ring and the arms', () => {
  const zMid = HILL.startZ - (HILL.curveLen + HILL.rampLen / 2)
  const points = [[0, 0], [12, 3], [-40, 7], [HILL_START.x, zMid], [HILL_START.x, HILL.startZ], [150, 150], [-200, 90]]
  for (const [x, z] of points) {
    assert.deepEqual(roadQuery(x, z), worldRoadQuery(x, z), `roadQuery ${x},${z}`)
    assert.equal(heightAt(x, z), hillsHeightAt(x, z), `heightAt ${x},${z}`)
    for (const h of [0, 0.7, Math.PI, -2.1]) {
      assert.equal(pitchAt(x, z, h, CAR.wheelbase), hillsPitchAt(x, z, h, CAR.wheelbase), `pitchAt ${x},${z},${h}`)
    }
  }
})

test('pitchAt follows the active world heights', () => {
  withWorld(slopeWorld, () => {
    // Menghadap +z (h = 0): as depan lebih tinggi 0.1·wheelbase → atan2(0.1·wb, wb) = atan(0.1).
    assert.ok(Math.abs(pitchAt(0, 0, 0, CAR.wheelbase) - Math.atan(0.1)) < 1e-12)
    assert.ok(Math.abs(pitchAt(0, 0, Math.PI, CAR.wheelbase) + Math.atan(0.1)) < 1e-12)
  })
  withWorld(flatWorld(), () => assert.equal(pitchAt(5, 5, 1, CAR.wheelbase), 0))
})

test('PlayerCar rides on the active world: sync reads height and pitch from it', () => {
  const car = new PlayerCar()
  withWorld(flatWorld(7), () => {
    car.reset(30, 40, 0.3)
    assert.equal(car.y, 7)
    assert.equal(car.pitch, 0)
  })
  withWorld(slopeWorld, () => {
    car.reset(0, 10, 0)
    assert.ok(Math.abs(car.y - 1) < 1e-12, `y ${car.y}`)
    assert.ok(Math.abs(car.pitch - Math.atan(0.1)) < 1e-12, `pitch ${car.pitch}`)
  })
})

test('PlayerCar.update feeds the active world slope to the drivetrain', () => {
  // Diam di netral pada lereng: mobil mundur menuruni lereng kalau slope sampai ke drivetrain.
  const input = { steer: 0, wheelRangeDeg: 900, throttle: 0, brake: 0, clutch: 1, handbrake: false }
  const roll = (w) => {
    let v = 0
    withWorld(w, () => {
      const car = new PlayerCar()
      car.reset(0, 0, 0)
      for (let i = 0; i < 60; i++) car.update(1 / 60, input, 0)
      v = car.v
    })
    return v
  }
  assert.equal(roll(flatWorld()), 0)
  assert.ok(roll(slopeWorld) < 0, 'uphill-facing car rolls back on the slope world')
})

test('setWorld rejects a world that breaks the contract', () => {
  const ok = flatWorld()
  const bad = [
    null,
    undefined,
    { ...ok, id: '' },
    { ...ok, id: 3 },
    { ...ok, roadQuery: null },
    { ...ok, heightAt: 'x' },
    { ...ok, hasIsland: 'yes' },
    (({ hasIsland, ...rest }) => rest)(ok),
  ]
  for (const w of bad) assert.throws(() => setWorld(w), TypeError, JSON.stringify(w))
  assert.equal(getWorld(), ROUNDABOUT_WORLD, 'a rejected world leaves the active world unchanged')
})
