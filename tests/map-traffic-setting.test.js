// Tingkat lalu lintas peta nyata (peta nyata 3, Task 6): pilihan menu Mati/Sedang/Ramai → jumlah mobil AI.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TRAFFIC_LEVELS, trafficCount, trafficLevel } from '../src/map-traffic-setting.js'

test('the three levels map to 0, 8 and 12 cars', () => {
  assert.equal(trafficCount('off'), 0)
  assert.equal(trafficCount('medium'), 8)
  assert.equal(trafficCount('busy'), 12)
})

test('an unknown or missing value counts as medium', () => {
  assert.equal(trafficCount('abc'), 8)
  assert.equal(trafficCount(undefined), 8)
  assert.equal(trafficCount(null), 8)
})

test('a prototype key is not a level', () => {
  assert.equal(trafficCount('toString'), 8)
  assert.equal(trafficCount('__proto__'), 8)
})

test('the level table is frozen', () => {
  assert.deepEqual({ ...TRAFFIC_LEVELS }, { off: 0, medium: 8, busy: 12 })
  assert.ok(Object.isFrozen(TRAFFIC_LEVELS))
})

test('trafficLevel keeps a known level and reads anything else as medium', () => {
  for (const level of ['off', 'medium', 'busy']) assert.equal(trafficLevel(level), level)
  for (const bad of ['abc', undefined, null, 'toString', '__proto__', 8]) assert.equal(trafficLevel(bad), 'medium')
})
