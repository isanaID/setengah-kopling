// Logitech G29 force feedback over WebHID (Chrome / Edge desktop, secure context).
// The Gamepad API cannot drive wheel force feedback, so we talk to the wheel directly using the
// "classic" Logitech FFB command set (same commands the Linux hid-lg4ff driver sends).
//
// Commands (7-byte output reports):
//   f8 81 lo hi 00 00 00  set rotation range (degrees)
//   f5 00 00 00 00 00 00  built-in autocenter OFF
//   fe 0d k  k  s  00 00  + 14 00.. built-in autocenter ON
//   11 08 xx 80 00 00 00  constant force in slot 1, xx = 0x80 ± level (0x80 = none)
//   13 00 00 00 00 00 00  stop slot 1
//   f8 12 mm 00 00 00 00  rev LEDs bitmask (5 LEDs)
//   f8 0a .. / f8 09 05 01 01  switch a wheel in compatibility mode to native G29 mode

const LOGITECH = 0x046d;
const COMPAT_PIDS = [0xc294];           // "Driving Force" compatibility identity

export class G29FFB {
  constructor() {
    this.dev = null;
    this.reportId = 0;
    this.gain = 1;
    this.invert = false;
    this.enabled = true;
    this.pending = 0; this.sent = null; this.busy = false; this.lastSendT = 0;
    this.ledMask = -1;
    this.status = 'tidak terhubung';
    if ('hid' in navigator) {
      navigator.hid.addEventListener('disconnect', e => { if (e.device === this.dev) { this.dev = null; this.status = 'terputus'; this.onStatus?.(); } });
      navigator.hid.addEventListener('connect', e => { if (!this.dev && e.device.vendorId === LOGITECH) this.attach(e.device); });
    }
  }

  get supported() { return 'hid' in navigator; }
  get connected() { return !!this.dev?.opened; }

  async connect() {
    if (!this.supported) throw new Error('Browser ini tidak mendukung WebHID. Pakai Chrome atau Edge di desktop.');
    const [dev] = await navigator.hid.requestDevice({ filters: [{ vendorId: LOGITECH }] });
    if (!dev) throw new Error('Tidak ada perangkat yang dipilih.');
    await this.attach(dev);
  }

  // Reconnect silently to a previously granted wheel
  async autoConnect() {
    if (!this.supported) return;
    const devs = await navigator.hid.getDevices();
    const d = devs.find(x => x.vendorId === LOGITECH);
    if (d) await this.attach(d).catch(err => console.warn('[ffb] auto-connect failed', err));
  }

  async attach(dev) {
    if (!dev.opened) await dev.open();
    this.dev = dev;
    const out = dev.collections.flatMap(c => c.outputReports || []);
    this.reportId = out.length ? out[0].reportId : 0;
    this.status = `${dev.productName} (PID 0x${dev.productId.toString(16)})`;
    if (COMPAT_PIDS.includes(dev.productId)) {
      // Ask the wheel to re-enumerate as a native G29; the 'connect' event re-attaches it.
      this.status = 'mode kompatibilitas, beralih ke mode native…';
      await this.raw([0xf8, 0x0a, 0, 0, 0, 0, 0]);
      await this.raw([0xf8, 0x09, 0x05, 0x01, 0x01, 0, 0]);
      this.onStatus?.();
      return;
    }
    await this.setRange(900);
    await this.autocenter(false);
    await this.raw([0x11, 0x08, 0x80, 0x80, 0, 0, 0]);
    this.sent = 0;
    this.onStatus?.();
  }

  raw(bytes) {
    if (!this.dev?.opened) return Promise.resolve();
    return this.dev.sendReport(this.reportId, new Uint8Array(bytes)).catch(err => {
      console.warn('[ffb] sendReport failed', err); this.status = 'gagal kirim: ' + err.message; this.onStatus?.();
    });
  }

  setRange(deg) { deg = Math.max(40, Math.min(900, deg | 0)); return this.raw([0xf8, 0x81, deg & 0xff, deg >> 8, 0, 0, 0]); }

  async autocenter(on, strength = 0.4) {
    if (!on) return this.raw([0xf5, 0, 0, 0, 0, 0, 0]);
    const k = Math.round(strength * 15) & 0x0f, s = Math.round(strength * 255);
    await this.raw([0xfe, 0x0d, k, k, s, 0, 0]);
    return this.raw([0x14, 0, 0, 0, 0, 0, 0]);
  }

  // force: -1..1, + pushes the rim to the right (flip with invert if your wheel disagrees)
  setForce(force) { this.pending = Math.max(-1, Math.min(1, force)); this.flush(); }

  flush() {
    if (!this.connected || this.busy) return;
    const f = this.enabled ? this.pending * this.gain * (this.invert ? -1 : 1) : 0;
    const level = Math.round(f * 127);
    const now = performance.now();
    if (level === this.sent && now - this.lastSendT < 250) return;
    this.busy = true; this.lastSendT = now; this.sent = level;
    // Sign convention of byte 2 is not verified on hardware here; "Balik arah FFB" in settings flips it.
    this.raw([0x11, 0x08, 0x80 - level, 0x80, 0, 0, 0]).finally(() => { this.busy = false; });
  }

  // 0..1 → G29 rev LEDs
  setRevLeds(frac) {
    if (!this.connected) return;
    const n = Math.max(0, Math.min(5, Math.round(frac * 5)));
    const mask = (1 << n) - 1;
    if (mask === this.ledMask) return;
    this.ledMask = mask;
    this.raw([0xf8, 0x12, mask, 0, 0, 0, 0]);
  }

  async stop() {
    if (!this.connected) return;
    await this.raw([0x13, 0, 0, 0, 0, 0, 0]);
    await this.raw([0xf8, 0x12, 0, 0, 0, 0, 0]);
    this.sent = null; this.ledMask = -1;
  }
}

// Self-centring tuning. The built-in G29 autocenter is off, so this is the only return-to-centre
// force. The G29's geared drive swallows small forces, so the pull must be clear at small angles.
// Like a real car there is no pull when parked: self-aligning torque needs rolling tyres.
const CENTRE_FAST = 0.85;        // strength at CENTRE_FULL_SPEED and above (0..1 of full force)
const CENTRE_FULL_SPEED = 40 / 3.6;   // m/s
const CENTRE_RAMP_SPEED = 15 / 3.6;   // m/s; ramp ∝ 1 - e^(-v/this), normalised to 1 at CENTRE_FULL_SPEED (0.52 at 10 km/h)
const CENTRE_ANGLE_DEG = 40;     // rim degrees where the curve reaches ~76% (tanh 1)
const CENTRE_LINEAR = 0.15;      // share that keeps growing linearly up to CENTRE_LINEAR_DEG
const CENTRE_LINEAR_DEG = 450;   // rim degrees, fixed so the force depends on rim angle only, not on range

// Power-steering resistance: opposes turning the wheel (depends on rim speed, not position), so a
// parked wheel feels a little heavy but stays where it is left. Lighter once the tyres roll.
const RESIST_STILL = 0.15;       // parked
const RESIST_ROLL = 0.03;        // from RESIST_FADE_SPEED up
const RESIST_FADE_SPEED = 10 / 3.6;   // m/s
const RESIST_VEL_DEG = 30;       // rim °/s where resistance reaches ~76% (tanh 1); smooth near 0 to avoid chatter

// Force model: speed-dependent self-centring (stand-in for self-aligning torque) that is zero when
// parked, rises fast at small rim angles then levels off, lighter when the front tyres saturate;
// power-steering resistance to turning; kerb / verge rumble; collision jolts; env.engine = engine
// vibration force from EngineShake, added as is.
// env.rangeDeg = wheel rotation range (default 900). input.steerVel is in steer units per second.
export function computeForce(car, input, env, t) {
  const v = car.speed;
  const steer = input.steer;                         // -1..1, + = right
  const halfRange = (env.rangeDeg ?? 900) / 2;
  const rimDeg = steer * halfRange;                  // degrees from centre, + = right
  const grip = 1 - 0.65 * car.slip;                  // understeer → wheel goes light
  const ramp = Math.min(1, (1 - Math.exp(-v / CENTRE_RAMP_SPEED)) / (1 - Math.exp(-CENTRE_FULL_SPEED / CENTRE_RAMP_SPEED)));
  const strength = CENTRE_FAST * ramp * grip;
  const shape = (1 - CENTRE_LINEAR) * Math.tanh(rimDeg / CENTRE_ANGLE_DEG)
    + CENTRE_LINEAR * Math.max(-1, Math.min(1, rimDeg / CENTRE_LINEAR_DEG));
  const rimVel = (input.steerVel ?? 0) * halfRange;  // rim °/s, + = turning right
  const resist = RESIST_ROLL + (RESIST_STILL - RESIST_ROLL) * Math.max(0, 1 - v / RESIST_FADE_SPEED);
  let f = -strength * shape - resist * Math.tanh(rimVel / RESIST_VEL_DEG);
  if (env.rumble) f += Math.sin(t * 90) * 0.12 * Math.min(1, v / 5);
  if (env.kerb) f += Math.sin(t * 140) * 0.25 * Math.min(1, v / 4);
  if (env.jolt > 0) f += env.jolt * env.joltDir;
  if (env.engine) f += env.engine;                   // engine vibration (engine-shake.js)
  return Math.max(-1, Math.min(1, f)) || 0;          // || 0 turns -0 into 0
}
