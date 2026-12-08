// Player car: kinematic bicycle model with a grip limit. Physics only, no three.js: the cockpit
// and car meshes live in car-mesh.js and copy x, y, z, h, pitch, roll and wheelDeg from here each frame.
import { Drivetrain } from './drivetrain.js';
import { heightAt, pitchAt, rollAt, contactLift, worldHasRoll, hasGroundAt } from './active-world.js';

export const CAR = {
  wheelbase: 2.65,
  steerRatio: 15,         // steering-wheel degrees per road-wheel degree
  maxGripLat: 7.5,        // m/s^2 lateral before the model saturates (understeer)
  length: 4.3, width: 1.8,
  track: 1.7,             // m between left and right wheel contacts (roll on crossfall)
};

// Same constant and product as THREE.MathUtils.degToRad in vendor three r187, so results are bit-identical.
const DEG2RAD = Math.PI / 180;

export class PlayerCar {
  constructor() {
    this.pitch = 0;          // rad, + = nose up; set in sync()
    this.roll = 0;           // rad, + = left side up; set in sync(), always 0 outside hasRoll worlds
    this.y = 0;              // m, ride height; set in sync()
    this.wheelDeg = 0;       // steering-wheel angle, degrees (+ = right); set in update(), kept by reset()
    this.drivetrain = new Drivetrain();   // engine, clutch, gearbox, forward speed
    this.reset(0, 0, 0);
  }

  reset(x, z, h) {
    this.x = x; this.z = z; this.h = h;
    this.v = 0;              // signed m/s along heading
    this.yawRate = 0;
    this.latAccel = 0;
    this.slip = 0;           // 0..1 how far past grip
    this.roadWheel = 0;      // radians
    this.drivetrain.reset(); // engine running at idle, neutral
    this.sync();
  }

  /** Selected gear: 'N' | 1..6 | 'R' (owned by the drivetrain). */
  get gear() { return this.drivetrain.gear; }

  get forward() { return { x: Math.sin(this.h), z: Math.cos(this.h) }; }
  get speed() { return Math.abs(this.v); }

  // input: steer -1..1 (+ = right), throttle 0..1, brake 0..1, clutch 0..1|null (auto), handbrake, wheelRangeDeg
  // limits {minV, maxV} (m/s, optional): clamps the speed after the drivetrain, before the car moves
  // (map edge stop, map-edge.js)
  update(dt, input, surfaceDrag = 0, limits = null) {
    const wheelDeg = input.steer * input.wheelRangeDeg / 2;
    this.wheelDeg = wheelDeg;
    this.roadWheel = (wheelDeg / CAR.steerRatio) * DEG2RAD;

    // Longitudinal speed comes from the drivetrain (engine, clutch, gears, brakes, drag, slope)
    const slope = pitchAt(this.x, this.z, this.h, CAR.wheelbase);
    this.v = this.drivetrain.step(dt, { ...input, v: this.v, surfaceDrag, slope });
    if (limits) this.v = Math.min(limits.maxV, Math.max(limits.minV, this.v));

    // Bicycle-model yaw rate, saturated by lateral grip
    let yaw = -(this.v / CAR.wheelbase) * Math.tan(this.roadWheel);
    const lat = Math.abs(this.v * yaw);
    this.slip = 0;
    if (lat > CAR.maxGripLat) { this.slip = Math.min(1, (lat - CAR.maxGripLat) / CAR.maxGripLat); yaw *= CAR.maxGripLat / lat; }
    this.yawRate = yaw;
    this.latAccel = this.v * yaw;
    this.h += yaw * dt;
    this.x += Math.sin(this.h) * this.v * dt;
    this.z += Math.cos(this.h) * this.v * dt;
    this.sync();
  }

  sync() {
    if (worldHasRoll()) { this.syncOnAsphalt(); return; }
    // Ride height = mean road height under the front and rear axles; pitch from the same pair.
    const half = CAR.wheelbase / 2;
    const fx = Math.sin(this.h) * half, fz = Math.cos(this.h) * half;
    this.y = (heightAt(this.x + fx, this.z + fz) + heightAt(this.x - fx, this.z - fz)) / 2;
    this.pitch = pitchAt(this.x, this.z, this.h, CAR.wheelbase);
    this.roll = 0;
  }

  // Real map: ride height = mean ground height under the four wheels plus the asphalt lift,
  // pitch from the axles, roll from the crossfall across the track. If any of the 8 sampled points
  // lies on a tile that is not loaded (heightAt reads 0 there), fall back to the axle mean plus the
  // lift with roll 0; the map-edge guard keeps the axle points on loaded ground.
  syncOnAsphalt() {
    const half = CAR.wheelbase / 2, side = CAR.track / 2;
    const fx = Math.sin(this.h) * half, fz = Math.cos(this.h) * half;
    const lx = Math.cos(this.h) * side, lz = -Math.sin(this.h) * side;
    const { x, z } = this;
    this.pitch = pitchAt(x, z, this.h, CAR.wheelbase);
    if (!groundUnder(x, z, fx, fz, lx, lz)) {
      this.y = (heightAt(x + fx, z + fz) + heightAt(x - fx, z - fz)) / 2 + contactLift();
      this.roll = 0;
      return;
    }
    const sum = heightAt(x + fx + lx, z + fz + lz) + heightAt(x + fx - lx, z + fz - lz)
      + heightAt(x - fx + lx, z - fz + lz) + heightAt(x - fx - lx, z - fz - lz);
    this.y = sum / 4 + contactLift();
    this.roll = rollAt(x, z, this.h, CAR.track);
  }
}

// true when every point syncOnAsphalt samples has loaded ground: the four wheels, the two axle
// points (pitchAt) and the two roll points (rollAt).
function groundUnder(x, z, fx, fz, lx, lz) {
  return hasGroundAt(x + fx + lx, z + fz + lz) && hasGroundAt(x + fx - lx, z + fz - lz)
    && hasGroundAt(x - fx + lx, z - fz + lz) && hasGroundAt(x - fx - lx, z - fz - lz)
    && hasGroundAt(x + fx, z + fz) && hasGroundAt(x - fx, z - fz)
    && hasGroundAt(x + lx, z + lz) && hasGroundAt(x - lx, z - lz);
}
