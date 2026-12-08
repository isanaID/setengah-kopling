// Body rotation of the car mesh (src/car-pose.js), worked out by hand: Node has no three.js here
// (no node_modules, tests/cockpit-rig.test.js:1-4), so the rotation matrix is built below from
// its three factors instead of from THREE.Matrix4.
//
// The car mesh uses Euler order 'YXZ' (src/car-mesh.js). In three.js r187 that order means
//   R = Ry(e.y) · Rx(e.x) · Rz(e.z)
// (Matrix4.makeRotationFromEuler, branch order === 'YXZ': its y row is
//  [cos x · sin z, cos x · cos z, −sin x], which is the y row of the product below).
// With e = bodyEuler(car) = { x: −pitch, y: h, z: roll }:
//   R = Ry(h) · Rx(−pitch) · Rz(roll)
// Car-local axes: +z is the front, +x is the car's LEFT (src/car-mesh.js:27 'Car-local left is +x
// (front is +z)', where the left indicators sit at x = +0.85; src/cockpit-pose.js:5). Ry(h) maps
// local +x to world (cos h, 0, −sin h), the game's left of heading h.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bodyEuler, BODY_ORDER } from '../src/car-pose.js'

const near = (actual, expected, eps, msg) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: ${actual} vs ${expected} (eps ${eps})`)

/** Row-major 3x3 product a·b. */
const mul = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) =>
  a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]))
const rx = (t) => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)]
const ry = (t) => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)]
const rz = (t) => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1]
/** R = Ry(e.y) · Rx(e.x) · Rz(e.z): the 'YXZ' matrix. */
const yxz = (e) => mul(mul(ry(e.y), rx(e.x)), rz(e.z))
const apply = (m, [x, y, z]) => [
  m[0] * x + m[1] * y + m[2] * z,
  m[3] * x + m[4] * y + m[5] * z,
  m[6] * x + m[7] * y + m[8] * z,
]

const HALF_TRACK = 0.85
const LEFT = [HALF_TRACK, 0, 0]
const RIGHT = [-HALF_TRACK, 0, 0]
const FRONT = [0, 0, 1]

test('the body rotation order is YXZ, the order the car mesh is set to', () => {
  assert.equal(BODY_ORDER, 'YXZ')
})

test('bodyEuler maps heading to y, pitch to −x and roll to z', () => {
  const e = bodyEuler({ h: 0.7, pitch: 0.05, roll: 0.1 })
  assert.deepEqual(e, { x: -0.05, y: 0.7, z: 0.1 })
})

test('roll 0.1 raises the car-local left point above the right point', () => {
  for (const h of [0, 0.7, Math.PI, -2.1]) {
    for (const pitch of [0, 0.05, -0.12]) {
      const m = yxz(bodyEuler({ h, pitch, roll: 0.1 }))
      const left = apply(m, LEFT)
      const right = apply(m, RIGHT)
      assert.ok(left[1] > right[1], `left higher at h ${h}, pitch ${pitch}: ${left[1]} vs ${right[1]}`)
      near(left[1] - right[1], 2 * HALF_TRACK * Math.cos(pitch) * Math.sin(0.1), 1e-12, 'rise across the track')
    }
  }
})

test('negative roll raises the right side, zero roll keeps both sides level', () => {
  const lowered = yxz(bodyEuler({ h: 0.4, pitch: 0.03, roll: -0.1 }))
  assert.ok(apply(lowered, RIGHT)[1] > apply(lowered, LEFT)[1])
  const level = yxz(bodyEuler({ h: 0.4, pitch: 0.03, roll: 0 }))
  near(apply(level, LEFT)[1], apply(level, RIGHT)[1], 1e-15, 'level')
})

test('roll leaves heading and pitch unchanged: the car front points the same way', () => {
  for (const h of [0, 0.7, Math.PI, -2.1]) {
    const pitch = 0.08
    const rolled = apply(yxz(bodyEuler({ h, pitch, roll: 0.1 })), FRONT)
    const flat = apply(yxz(bodyEuler({ h, pitch, roll: 0 })), FRONT)
    rolled.forEach((v, i) => near(v, flat[i], 1e-15, `front axis ${i} at h ${h}`))
    // Heading: forward is (sin h, cos h) on the ground; pitch: + = nose up.
    near(Math.atan2(rolled[0], rolled[2]), Math.atan2(Math.sin(h), Math.cos(h)), 1e-12, `heading at h ${h}`)
    near(Math.asin(rolled[1]), pitch, 1e-12, `pitch at h ${h}`)
  }
})

test('heading h maps the car-local left (+x) to the game left (cos h, −sin h)', () => {
  for (const h of [0, 0.7, Math.PI, -2.1]) {
    const left = apply(yxz(bodyEuler({ h, pitch: 0, roll: 0 })), [1, 0, 0])
    near(left[0], Math.cos(h), 1e-12, `left x at h ${h}`)
    near(left[1], 0, 1e-12, `left y at h ${h}`)
    near(left[2], -Math.sin(h), 1e-12, `left z at h ${h}`)
  }
})
