// Rotation of the car body mesh from the PlayerCar pose, without three.js so Node can test it
// (tests/car-pose.test.js). car-mesh.js sets mesh.rotation.order = BODY_ORDER and copies
// bodyEuler(car) onto mesh.rotation each frame.
//
// Order 'YXZ' in three.js r187 is R = Ry(y) · Rx(x) · Rz(z): yaw first, then pitch about the car's
// own lateral axis, then roll about its own long axis. Car-local +z is the front and +x the left
// (car-mesh.js), so rotation.z = +roll lifts the left side and rotation.x = −pitch lifts the nose.

/** Euler order of the car body mesh. */
export const BODY_ORDER = 'YXZ'

/**
 * @param {{ h: number, pitch: number, roll: number }} car heading, pitch (+ = nose up) and roll
 *   (+ = left side up), all in radians
 * @returns {{ x: number, y: number, z: number }} Euler angles for order BODY_ORDER
 */
export function bodyEuler(car) {
  return { x: -car.pitch, y: car.h, z: car.roll }
}
