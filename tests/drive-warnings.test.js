import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  rollAgainstGear, RollWatch, ROLL_BACK_TEXT, ROLL_FORWARD_TEXT, ROLL_MIN_SPEED, ROLL_WARN_DIST,
  drivingAgainstHandbrake, HandbrakeWatch, HANDBRAKE_TEXT, HANDBRAKE_WARN_AFTER_S, HANDBRAKE_STALL_TEXT,
  HANDBRAKE_STALL_WINDOW_S,
} from '../src/drive-warnings.js'
import { Drivetrain, stallCreepSpeed, clutchEngage } from '../src/drivetrain.js'

const FRAME = 1 / 60
const frames = s => Math.round(s / FRAME)

test('rollAgainstGear: backwards in N or a forward gear, forwards in R', () => {
  assert.equal(rollAgainstGear('N', -0.5), 'back')
  assert.equal(rollAgainstGear(1, -0.5), 'back')
  assert.equal(rollAgainstGear(6, -0.02), 'back')
  assert.equal(rollAgainstGear('R', 0.5), 'forward')
  assert.equal(rollAgainstGear('R', -0.5), null, 'reversing in R is intended')
  assert.equal(rollAgainstGear(1, 3), null)
  assert.equal(rollAgainstGear('N', 0), null)
  assert.equal(rollAgainstGear('N', -ROLL_MIN_SPEED / 2), null, 'below the threshold counts as still')
})

test('RollWatch: warns once the car has rolled ROLL_WARN_DIST', () => {
  const w = new RollWatch()
  const v = -0.5
  const n = Math.round(ROLL_WARN_DIST / (-v * FRAME))
  let text = null
  for (let i = 0; i < n - 1; i++) text = w.update(1, v, FRAME)
  assert.equal(text, null, 'not yet before the distance is reached')
  assert.equal(w.update(1, v, FRAME), ROLL_BACK_TEXT)
  assert.equal(w.update(1, v, FRAME), ROLL_BACK_TEXT, 'keeps warning while rolling')
  assert.equal(w.update(1, 0, FRAME), null, 'stopped: no warning')
})

test('RollWatch: a short bounce backwards does not warn', () => {
  const w = new RollWatch()
  for (let i = 0; i < frames(0.1); i++) assert.equal(w.update(1, -0.5, FRAME), null)
  for (let i = 0; i < frames(1); i++) assert.equal(w.update(1, 2, FRAME), null)
})

test('RollWatch: the stall creep warns only after it has moved the car visibly', () => {
  for (const grade of [0.12, 0.18]) {
    const v = -stallCreepSpeed(Math.atan(grade))
    const w = new RollWatch()
    for (let i = 0; i < frames(3); i++) assert.equal(w.update(1, v, FRAME), null, `${grade * 100}%: no warning in the first 3 s`)
    let warned = false
    for (let i = 0; i < frames(60) && !warned; i++) warned = w.update(1, v, FRAME) !== null
    assert.ok(warned, `${grade * 100}%: warns once the creep has covered ${ROLL_WARN_DIST} m`)
  }
})

test('RollWatch: rolling forward in R gives the forward text', () => {
  const w = new RollWatch()
  let text = null
  for (let i = 0; i < frames(1); i++) text = w.update('R', 0.4, FRAME)
  assert.equal(text, ROLL_FORWARD_TEXT)
})

test('RollWatch: reset starts the timer again', () => {
  const w = new RollWatch()
  for (let i = 0; i < frames(0.5); i++) w.update('N', -1, FRAME)
  w.reset()
  assert.equal(w.update('N', -1, FRAME), null)
})

// Handbrake warning
const DRIVING = { handbrake: true, engineOn: true, gear: 1, throttle: 0.4, engage: 1 }

test('drivingAgainstHandbrake: handbrake on, in gear, throttle and clutch up', () => {
  assert.equal(drivingAgainstHandbrake(DRIVING), true)
  assert.equal(drivingAgainstHandbrake({ ...DRIVING, gear: 'R' }), true)
  assert.equal(drivingAgainstHandbrake({ ...DRIVING, handbrake: false }), false)
  assert.equal(drivingAgainstHandbrake({ ...DRIVING, gear: 'N' }), false, 'revving in N is fine')
  assert.equal(drivingAgainstHandbrake({ ...DRIVING, engineOn: false }), false)
  assert.equal(drivingAgainstHandbrake({ ...DRIVING, throttle: 0 }), false)
  assert.equal(drivingAgainstHandbrake({ ...DRIVING, engage: 0 }), false, 'clutch pressed')
})

test('drivingAgainstHandbrake: the hill-hold bite window (pedal 0.57-0.60) does not warn', () => {
  for (let p = 0.57; p <= 0.6001; p += 0.01) {
    assert.equal(drivingAgainstHandbrake({ ...DRIVING, throttle: 0.3, engage: clutchEngage(p) }), false, `pedal ${p.toFixed(2)}`)
  }
})

test('HandbrakeWatch: warns after HANDBRAKE_WARN_AFTER_S, clears as soon as it stops', () => {
  const w = new HandbrakeWatch()
  for (let i = 0; i < frames(HANDBRAKE_WARN_AFTER_S) - 1; i++) assert.equal(w.update(DRIVING, FRAME), null)
  assert.equal(w.update(DRIVING, FRAME), HANDBRAKE_TEXT)
  assert.equal(w.update({ ...DRIVING, handbrake: false }, FRAME), null)
  assert.equal(w.update(DRIVING, FRAME), null, 'timer starts again')
  w.reset()
  assert.equal(w.update(DRIVING, FRAME), null)
})

test('HandbrakeWatch.stallText: blames the handbrake only for a stall right after driving against it', () => {
  const w = new HandbrakeWatch()
  assert.equal(w.stallText(), null, 'never drove against it')
  w.update(DRIVING, FRAME)
  assert.equal(w.stallText(), HANDBRAKE_STALL_TEXT)
  for (let i = 0; i < frames(HANDBRAKE_STALL_WINDOW_S) + 2; i++) w.update({ ...DRIVING, handbrake: false }, FRAME)
  assert.equal(w.stallText(), null, 'too long ago')
  w.update(DRIVING, FRAME)
  w.reset()
  assert.equal(w.stallText(), null)
})

/** Releases the clutch over `releaseS` with the handbrake on; returns the warnings seen. */
function driveOffWithHandbrake(throttle, releaseS) {
  const car = new Drivetrain()
  car.requestGear(1, 1)
  const w = new HandbrakeWatch()
  const seen = { warn: false, stallText: null }
  for (let i = 0; i < frames(3) && car.engineOn; i++) {
    const clutch = releaseS ? Math.max(0, 1 - (i * FRAME) / releaseS) : 0
    car.step(FRAME, { throttle, brake: 0, clutch, handbrake: true, slope: 0, v: car.v })
    if (!car.engineOn) { seen.stallText = w.stallText(); break }
    if (w.update({ handbrake: true, engineOn: car.engineOn, gear: car.gear, throttle, engage: car.engage }, FRAME)) seen.warn = true
  }
  return seen
}

test('HandbrakeWatch with a real Drivetrain: releasing the clutch with gas warns, then names the stall cause', () => {
  for (const [throttle, releaseS] of [[0.5, 1], [0.8, 1], [0.3, 1.5]]) {
    const seen = driveOffWithHandbrake(throttle, releaseS)
    assert.equal(seen.stallText, HANDBRAKE_STALL_TEXT, `gas ${throttle}, ${releaseS} s: stall blamed on the handbrake`)
  }
  assert.equal(driveOffWithHandbrake(0.8, 1).warn, true, 'gas 0.8 over 1 s lasts long enough for the warning')
})
