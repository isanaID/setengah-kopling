// Berhenti karena galat di dalam frame (Task 9 fix round 1, M3 dan F2): teks toast mengikuti dunia
// aktif, dan mobil dengan pose rusak (NaN) dikembalikan ke pose hingga terakhirnya.
import test from 'node:test'
import assert from 'node:assert/strict'
import { haltMessage, createPoseKeeper, MAP_HALTED, SIM_HALTED } from '../src/sim-halt.js'

test('the halt toast blames the map position only on a real map', () => {
  assert.equal(haltMessage('real'), MAP_HALTED)
  assert.match(MAP_HALTED, /peta/)
  assert.equal(haltMessage('roundabout'), SIM_HALTED)
  assert.doesNotMatch(SIM_HALTED, /peta/, 'bundaran tidak menyalahkan peta')
  assert.match(SIM_HALTED, /Mobil dihentikan/)
  assert.match(SIM_HALTED, /Esc/)
  assert.equal(haltMessage(undefined), SIM_HALTED)
})

test('the pose keeper hands back the last finite pose when the car pose is broken', () => {
  const poses = createPoseKeeper()
  const car = { x: 10, z: -4, h: 0.5 }
  poses.remember(car)
  Object.assign(car, { x: 12, z: -5, h: 0.6 })
  poses.remember(car)
  Object.assign(car, { x: Number.NaN })
  poses.remember(car)   // pose rusak tidak menimpa pose terakhir yang baik
  assert.deepEqual(poses.restoreFor(car), { x: 12, z: -5, h: 0.6 })
  assert.deepEqual(poses.restoreFor({ x: 1, z: 2, h: Infinity }), { x: 12, z: -5, h: 0.6 })
})

test('the pose keeper leaves a finite car where it is, and has nothing before the first pose', () => {
  const poses = createPoseKeeper()
  assert.equal(poses.restoreFor({ x: Number.NaN, z: 0, h: 0 }), null, 'belum ada pose hingga')
  poses.remember({ x: 1, z: 2, h: 3 })
  assert.equal(poses.restoreFor({ x: 5, z: 6, h: 0 }), null, 'mobil dengan pose hingga tidak dipindah')
})

test('the remembered pose is a copy, not the car itself', () => {
  const poses = createPoseKeeper()
  const car = { x: 1, z: 2, h: 3 }
  poses.remember(car)
  car.x = Number.NaN
  assert.deepEqual(poses.restoreFor(car), { x: 1, z: 2, h: 3 })
})
