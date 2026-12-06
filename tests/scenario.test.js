// Pose mobil diam di belakang menu (Task 9 fix round 3, I1): fix round 1 tidak sengaja memindahkannya
// dari 67.5 m ke 150 m dari pusat bundaran. Test ini mengunci pose sebelum Task 9 (14f7111, main.js:449).
import test from 'node:test'
import assert from 'node:assert/strict'
import { SCENARIOS, startPose, menuPose } from '../src/scenario.js'

test('the idle car behind the menu waits on the first scenario lane at 45% of the start distance, as before Task 9', () => {
  const start = startPose(SCENARIOS[0])
  const pose = menuPose()
  assert.equal(pose.x, start.x, 'lajur yang sama')
  assert.equal(pose.h, start.h, 'arah yang sama')
  assert.ok(Math.abs(pose.z - start.z * 0.45) < 1e-9, `z ${pose.z}`)
  assert.ok(Math.abs(Math.hypot(pose.x, pose.z) - 67.5) < 0.1, `${Math.hypot(pose.x, pose.z)} m dari pusat bundaran`)
})
