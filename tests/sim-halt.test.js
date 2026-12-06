// Berhenti karena galat di dalam frame (Task 9 fix round 1, M3 dan F2): teks toast mengikuti dunia
// aktif, dan mobil dengan pose rusak (NaN) dikembalikan ke pose hingga terakhirnya.
import test from 'node:test'
import assert from 'node:assert/strict'
import { haltMessage, createPoseKeeper, simulateOrHalt, MAP_HALTED, SIM_HALTED } from '../src/sim-halt.js'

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

// Task 10 fix round 1 (review M1): panel kecepatan digambar ulang sekali sesudah berhenti karena
// galat, dan tidak tiap frame saat jeda, supaya skenario bundaran yang dijeda dengan Esc tetap diam.
/** Mobil palsu, simulate palsu, halt yang meniru haltOnWorldError (v = 0), dan panel yang mencatat. */
function frameRig(simulate) {
  const car = { v: 5.6, get speed() { return Math.abs(this.v) } }
  const panel = []
  const deps = {
    simulate: () => simulate(car),
    halt: () => { car.v = 0 },
    renderDash: () => panel.push(Math.round(car.speed * 3.6)),
  }
  return { car, panel, deps }
}

test('a paused roundabout scenario does not redraw the speed panel', () => {
  let ran = 0
  const { panel, deps } = frameRig(() => { ran++ })
  for (let k = 0; k < 5; k++) simulateOrHalt({ running: true, paused: true }, deps)
  assert.equal(ran, 0, 'tidak disimulasikan')
  assert.deepEqual(panel, [], 'panel tidak digambar ulang selama jeda')
  simulateOrHalt({ running: false, paused: false }, deps)   // layar hasil / sesudah berhenti
  assert.deepEqual(panel, [], 'juga tidak sesudah skenario selesai')
})

test('a halt redraws the speed panel once, and it shows 0', () => {
  const { car, panel, deps } = frameRig(() => { throw new Error('Not a map tile: 16/NaN/34023') })
  const halted = []
  simulateOrHalt({ running: true, paused: false }, { ...deps, halt: (e) => { halted.push(e.message); deps.halt(e) } })
  assert.deepEqual(halted, ['Not a map tile: 16/NaN/34023'])
  assert.equal(car.v, 0)
  assert.deepEqual(panel, [0], 'panel tepat sekali, 0 km/j')
})

test('a normal frame runs the simulation and leaves the panel to it', () => {
  let ran = 0
  const { panel, deps } = frameRig(() => { ran++ })
  simulateOrHalt({ running: true, paused: false }, deps)
  assert.equal(ran, 1)
  assert.deepEqual(panel, [], 'simulate sendiri yang menggambar HUD')
})
