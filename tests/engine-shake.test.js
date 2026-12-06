import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EngineShake, lugLevel, LUG_START_RPM, STALL_RPM } from '../src/engine-shake.js'
import { Drivetrain } from '../src/drivetrain.js'

const FRAME = 1 / 60

/** Largest |force| over `seconds` with a fixed state. */
function peak(shake, state, seconds = 1) {
  let max = 0
  for (let t = 0; t < seconds; t += FRAME) max = Math.max(max, Math.abs(shake.update(FRAME, state)))
  return max
}

const inGear = (rpm, extra = {}) => ({ engineOn: true, gear: 2, engage: 1, locked: true, rpm, ...extra })

test('lugLevel: 0 from LUG_START_RPM up, 1 at the stall rpm, rising in between', () => {
  assert.equal(lugLevel(LUG_START_RPM), 0)
  assert.equal(lugLevel(2500), 0)
  assert.equal(lugLevel(STALL_RPM), 1)
  assert.ok(lugLevel(800) < lugLevel(650) && lugLevel(650) < lugLevel(500))
})

test('no shake above LUG_START_RPM with the clutch locked', () => {
  assert.equal(peak(new EngineShake(), inGear(1500)), 0)
})

test('lugging shake is faint near idle and strong near the stall point', () => {
  const nearIdle = peak(new EngineShake(), inGear(800))
  const nearStall = peak(new EngineShake(), inGear(480))
  assert.ok(nearIdle > 0 && nearIdle < 0.06, `800 rpm: ${nearIdle}`)
  assert.ok(nearStall > 0.2, `480 rpm: ${nearStall}`)
})

test('no shake in neutral, with the clutch pressed, or with the engine off', () => {
  assert.equal(peak(new EngineShake(), inGear(500, { gear: 'N' })), 0)
  assert.equal(peak(new EngineShake(), inGear(500, { engage: 0, locked: false })), 0)
  assert.equal(peak(new EngineShake(), inGear(500, { engineOn: false })), 0)
})

test('a slipping clutch at the bite point gives a light tremor', () => {
  const p = peak(new EngineShake(), inGear(1500, { engage: 0.3, locked: false }))
  assert.ok(p > 0.02 && p < 0.08, `bite tremor ${p}`)
})

test('stall lurch: a kick that dies out within half a second, then nothing with the engine off', () => {
  const shake = new EngineShake()
  shake.stall()
  const off = inGear(0, { engineOn: false })
  assert.ok(Math.abs(shake.update(FRAME, off)) > 0.3)
  for (let t = 0; t < 0.5; t += FRAME) shake.update(FRAME, off)
  assert.equal(shake.update(FRAME, off), 0)
})

test('reset clears a running lurch', () => {
  const shake = new EngineShake()
  shake.stall()
  shake.reset()
  assert.equal(shake.update(FRAME, inGear(0, { engineOn: false })), 0)
})

test('2nd gear slowing uphill at 8%: the shake is clearly felt for over a second before the stall', () => {
  const d = new Drivetrain()
  d.requestGear(2, 1)
  const slope = Math.atan(0.08)
  let v = 16 / 3.6
  d.omegaE = (v * 1.9 * 4.1) / 0.3   // clutch out, engine in step with the wheels
  const shake = new EngineShake()
  let felt = 0
  for (let t = 0; t < 20 && d.engineOn; t += FRAME) {
    // the idle governor holds ~790 rpm on the hill alone; a light brake adds the load that drags it down
    v = d.step(FRAME, { throttle: 0, brake: 0.15, clutch: 0, handbrake: false, v, slope })
    const s = { engineOn: d.engineOn, gear: d.gear, engage: d.engage, locked: d.locked, rpm: d.rpm }
    if (d.engineOn && 0.3 * lugLevel(s.rpm) >= 0.03) felt += FRAME
    shake.update(FRAME, s)
  }
  assert.equal(d.engineOn, false, 'the engine should stall in this scenario')
  assert.ok(felt > 1, `shake felt for ${felt.toFixed(2)} s before the stall`)
})
