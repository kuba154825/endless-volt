import { Quaternion, Vector3 } from 'three';
import { CARS, type Chassis } from '../config/cars';
import type { RegenMode } from '../config/vehicle';
import type { Drivetrain } from './drivetrain';
import { Powertrain, type PowertrainInput } from './powertrain';
import { newSample, type Ground, type GroundSample } from './surface';

export interface Environment {
  gravity: number;
  airDensity: number;
  ambientC: number;
  /** multiplies surface grip; low-gravity worlds use special tyres */
  gripScale: number;
  insulation: number;
  windX: number;
  windZ: number;
}
export const EARTH_ENV: Environment = { gravity: 9.81, airDensity: 1.225, ambientC: 20, gripScale: 1, insulation: 1, windX: 0, windZ: 0 };

export interface Controls {
  throttle: number;
  brake: number;
  /** -1 left .. +1 right, already smoothed */
  steer: number;
  gear: -1 | 0 | 1;
  regenMode: RegenMode;
  headlights: boolean;
  wipers: 0 | 1 | 2;
  climate: boolean;
  sport: boolean;
}
export const newControls = (): Controls => ({ throttle: 0, brake: 0, steer: 0, gear: 1, regenMode: 'low', headlights: false, wipers: 0, climate: true, sport: false });

export interface Wheel {
  readonly local: Vector3; // hub position at rest, body space
  readonly front: boolean;
  readonly left: boolean;
  omega: number;
  angle: number;
  steer: number;
  compression: number;
  load: number;
  contact: boolean;
  slipRatio: number;
  slipAngle: number;
  slide: number; // 0..1+, normalised combined slip
  fx: number;
  fy: number;
  abs: number;
  readonly ground: GroundSample;
  readonly contactPoint: Vector3;
}

const SUSPENSION = {
  travel: 0.1, // droop below static, m
  bump: 0.085, // usable compression above static before the bump stop
  damping: 0.42, // ratio in bump
  reboundScale: 1.5,
  antiRollFront: 26000,
  antiRollRear: 19000,
  bumpStop: 160000,
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const UP = new Vector3(0, 1, 0);

/** Smooth friction curve: 1 at rho=1, gentle fall-off so slides stay catchable. */
function slipCurve(rho: number): number {
  if (rho < 1) return Math.min(1, rho * (1.6 - 0.6 * rho * rho * rho));
  return 0.86 + 0.14 * Math.exp(-(rho - 1) * 0.55);
}

export class Vehicle<P extends Drivetrain = Powertrain> {
  readonly position = new Vector3(); // centre of gravity
  readonly orientation = new Quaternion();
  readonly velocity = new Vector3();
  readonly angular = new Vector3(); // world space
  readonly wheels: Wheel[] = [];
  steerAngle = 0;
  speed = 0; // signed forward speed, m/s
  accelLong = 0;
  accelLat = 0;
  dragPower = 0;
  distance = 0;
  frictionBrakePower = 0;
  absActive = false;
  tcActive = false;
  escActive = false;
  /** integrated loss terms for the energy panel and conservation tests, J */
  readonly loss = { drag: 0, rolling: 0, brake: 0, slip: 0, damper: 0 };

  private tc = 1;
  private readonly fwd = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();
  private readonly force = new Vector3();
  private readonly torque = new Vector3();
  private readonly t1 = new Vector3();
  private readonly t2 = new Vector3();
  private readonly t3 = new Vector3();
  private readonly t4 = new Vector3();
  private readonly n = new Vector3();
  private readonly q = new Quaternion();
  private readonly ptIn: PowertrainInput = {
    throttle: 0, brake: 0, regenMode: 'low', gear: 1, wheelOmega: 0, grip: 1, gravity: 9.81, ambientC: 20,
    headlights: false, wipers: 0, climate: true, tractionLimit: 1, regenLimit: 1, insulation: 1,
  };

  constructor(readonly chassis: Chassis = CARS.volt.chassis, readonly powertrain: P = new Powertrain() as Drivetrain as P) {
    this.position.y = chassis.cgHeight;
    for (const [front, left] of [[true, true], [true, false], [false, true], [false, false]] as const) {
      this.wheels.push({
        local: new Vector3((left ? -1 : 1) * this.chassis.track / 2, this.chassis.wheelRadius - this.chassis.cgHeight, front ? -this.chassis.cgToFront : this.chassis.wheelbase - this.chassis.cgToFront),
        front, left, omega: 0, angle: 0, steer: 0, compression: 0, load: 0, contact: false, slipRatio: 0, slipAngle: 0,
        slide: 0, fx: 0, fy: 0, abs: 1, ground: newSample(), contactPoint: new Vector3(),
      });
    }
  }

  /** Put the car on its wheels at a point, facing `heading` (0 = -Z, + = towards +X). */
  place(x: number, y: number, z: number, heading: number, normal: Vector3 = UP): void {
    this.t1.set(Math.sin(heading), 0, -Math.cos(heading));
    this.t1.addScaledVector(normal, -this.t1.dot(normal)).normalize();
    this.orientation.setFromUnitVectors(this.t2.set(0, 0, -1), this.t1);
    this.t2.set(0, 1, 0).applyQuaternion(this.orientation);
    this.q.setFromUnitVectors(this.t2, normal);
    this.orientation.premultiply(this.q).normalize();
    this.position.set(x, y, z).addScaledVector(normal, this.chassis.cgHeight);
    this.velocity.set(0, 0, 0);
    this.angular.set(0, 0, 0);
    this.speed = this.steerAngle = 0;
    this.tc = 1;
    for (const w of this.wheels) { w.omega = 0; w.steer = 0; w.compression = 0; w.abs = 1; w.load = 0; }
  }

  recharge(): void { this.powertrain.reset(); }

  get gripUsed(): number { return Math.max(...this.wheels.map(w => w.slide)); }

  /** Translational + rotational kinetic energy, J. */
  kineticEnergy(): number {
    const I = this.chassis.inertia;
    this.t1.copy(this.angular).applyQuaternion(this.q.copy(this.orientation).invert());
    let e = 0.5 * this.chassis.mass * this.velocity.lengthSq() + 0.5 * (I.pitch * this.t1.x ** 2 + I.yaw * this.t1.y ** 2 + I.roll * this.t1.z ** 2);
    const Iw = this.chassis.wheelInertia + this.powertrain.reflectedInertia / 4;
    for (const w of this.wheels) e += 0.5 * Iw * w.omega ** 2;
    return e;
  }
  springEnergy(g: number): number {
    const k = (this.chassis.mass / 4) * (2 * Math.PI * this.chassis.rideFrequency) ** 2 * (g / 9.81);
    let e = 0;
    const stat = this.staticDeflection(g, k);
    for (const w of this.wheels) e += 0.5 * k * (w.compression + stat) ** 2;
    return e;
  }
  private staticDeflection(g: number, k: number): number { return (this.chassis.mass * g) / 4 / k; }

  step(c: Controls, env: Environment, ground: Ground, dt: number): void {
    const m = this.chassis.mass, g = env.gravity, R = this.chassis.wheelRadius;
    const { fwd, right, up, force, torque, t1, t2, t3, t4, n } = this;
    fwd.set(0, 0, -1).applyQuaternion(this.orientation);
    right.set(1, 0, 0).applyQuaternion(this.orientation);
    up.set(0, 1, 0).applyQuaternion(this.orientation);
    force.set(0, -m * g, 0);
    torque.set(0, 0, 0);
    const v = this.velocity, speed = v.dot(fwd);
    const absSpeed = Math.abs(speed);

    // --- Aerodynamics
    t1.set(v.x - env.windX, v.y, v.z - env.windZ);
    const air = t1.length();
    const dragMag = 0.5 * env.airDensity * this.chassis.cdA * air;
    force.addScaledVector(t1, -dragMag);
    this.dragPower = dragMag * t1.dot(v);
    this.loss.drag += this.dragPower * dt;
    force.addScaledVector(up, 0.5 * env.airDensity * this.chassis.liftCoefficientArea * air * air);

    // --- Steering: the lock shrinks with speed so full keyboard input stays inside the grip limit
    let gripAvg = 0;
    for (const w of this.wheels) gripAvg += w.ground.grip * 0.25;
    gripAvg *= env.gripScale * this.chassis.grip;
    const latMax = 0.92 * gripAvg * g;
    const curveLock = Math.atan((this.chassis.wheelbase * latMax) / Math.max(1, speed * speed)) + 0.055 * Math.min(1.6, this.wheels[0]!.ground.peak);
    const lock = Math.min(0.6, curveLock);
    this.steerAngle = c.steer * lock;

    // --- Powertrain
    const pt = this.powertrain;
    const w = this.wheels;
    const fs = this.chassis.frontDriveShare;
    const meanOmega = ((w[0]!.omega + w[1]!.omega) * fs + (w[2]!.omega + w[3]!.omega) * (1 - fs)) / 2;
    const i = this.ptIn;
    i.throttle = c.throttle; i.brake = c.brake; i.regenMode = c.regenMode; i.gear = c.gear; i.wheelOmega = meanOmega;
    i.grip = gripAvg; i.gravity = g; i.ambientC = env.ambientC; i.headlights = c.headlights; i.wipers = c.wipers;
    i.climate = c.climate; i.tractionLimit = this.tc; i.insulation = env.insulation; i.sport = c.sport;
    i.regenLimit = Math.min(w[0]!.abs, w[1]!.abs, w[2]!.abs, w[3]!.abs);
    const out = pt.step(i, dt);
    const axleTorque = [out.wheelTorque * fs, out.wheelTorque * (1 - fs)];

    // --- Stability control: compare yaw rate with what the driver asks for
    const yawRate = -this.angular.dot(up); // + = turning right
    const target = clamp((speed * Math.tan(this.steerAngle)) / (this.chassis.wheelbase * (1 + 0.0022 * speed * speed)), -(gripAvg * g) / Math.max(4, absSpeed), (gripAvg * g) / Math.max(4, absSpeed));
    const yawErr = yawRate - target;
    this.escActive = absSpeed > 6 && Math.abs(yawErr) > 0.1;
    let escWheel = -1, escForce = 0;
    if (this.escActive) {
      const over = Math.abs(yawRate) > Math.abs(target);
      const turningRight = yawErr > 0; // rotating too far to the right
      // oversteer -> brake the outer front, understeer -> brake the inner rear
      escWheel = over ? (turningRight ? 0 : 1) : (turningRight ? 2 : 3);
      escForce = Math.min(5200, (Math.abs(yawErr) - 0.1) * 16000) * Math.min(1, gripAvg);
    }

    // --- Suspension
    const k = (m / 4) * (2 * Math.PI * this.chassis.rideFrequency) ** 2 * (g / 9.81);
    const stat = this.staticDeflection(g, k);
    const cd = 2 * SUSPENSION.damping * Math.sqrt((k * m) / 4);
    for (const wh of w) {
      t1.copy(wh.local).applyQuaternion(this.orientation).add(this.position); // hub at static height
      ground.sample(t1.x, t1.z, t1.y - R, wh.ground);
      const gs = wh.ground;
      n.set(gs.nx, gs.ny, gs.nz);
      const denom = Math.max(0.3, up.dot(n));
      const gap = ((t1.y - gs.y) * gs.ny) / denom - R; // distance along the body axis from tyre bottom to ground
      const comp = clamp(-gap, -SUSPENSION.travel, 0.32);
      wh.contact = -gap > -SUSPENSION.travel;
      t2.copy(t1).addScaledVector(up, -(R + gap)); // contact point
      wh.contactPoint.copy(t2);
      t3.copy(t2).sub(this.position);
      t4.copy(this.angular).cross(t3).add(v); // contact patch velocity
      const cv = -t4.dot(n) / denom;
      wh.compression = comp;
      let f = 0;
      if (wh.contact) {
        f = k * (comp + stat);
        const damp = cd * (cv > 0 ? 1 : SUSPENSION.reboundScale) * cv;
        f += damp;
        this.loss.damper += damp * cv * dt;
        if (comp > SUSPENSION.bump) f += (comp - SUSPENSION.bump) * SUSPENSION.bumpStop + cv * 5000;
      }
      wh.load = Math.max(0, f);
    }
    for (let a = 0; a < 4; a += 2) {
      const l = w[a]!, r = w[a + 1]!;
      if (!l.contact || !r.contact) continue;
      const f = (l.compression - r.compression) * (a ? SUSPENSION.antiRollRear : SUSPENSION.antiRollFront) * (g / 9.81);
      l.load = Math.max(0, l.load + f);
      r.load = Math.max(0, r.load - f);
    }

    // --- Tyres
    this.absActive = false;
    let brakePower = 0, spin = 0;
    for (let wi = 0; wi < 4; wi++) {
      const wh = w[wi]!;
      const gs = wh.ground;
      const target = wh.front ? this.steerAngle : 0;
      // Slight Ackermann
      wh.steer = wh.front ? target * (1 + (wh.left ? -1 : 1) * 0.12 * target) : 0;
      const Iw = this.chassis.wheelInertia + this.powertrain.reflectedInertia / 4;
      const drive = axleTorque[wh.front ? 0 : 1]! / 2;
      const share = wh.front ? this.chassis.frictionFrontShare : 1 - this.chassis.frictionFrontShare;
      let brakeF = (out.frictionForce * share) / 2;
      brakeF *= wh.abs;
      if (wi === escWheel) brakeF += escForce;
      if (!wh.contact || wh.load <= 0) {
        wh.fx = wh.fy = wh.slide = wh.slipRatio = wh.slipAngle = 0;
        const bt = brakeF * R;
        wh.omega += (drive * dt) / Iw;
        const d = (bt * dt) / Iw;
        wh.omega = Math.abs(wh.omega) <= d ? 0 : wh.omega - Math.sign(wh.omega) * d;
        wh.angle += wh.omega * dt;
        continue;
      }
      n.set(gs.nx, gs.ny, gs.nz);
      // contact frame
      const cs = Math.cos(wh.steer), sn = Math.sin(wh.steer);
      t1.copy(fwd).multiplyScalar(cs).addScaledVector(right, sn);
      t1.addScaledVector(n, -t1.dot(n)).normalize();
      t2.copy(t1).cross(n).normalize(); // right
      t3.copy(wh.contactPoint).sub(this.position);
      t4.copy(this.angular).cross(t3).add(v);
      const vl = t4.dot(t1), vs = t4.dot(t2);
      const mu = gs.grip * env.gripScale * this.chassis.grip * clamp(1.08 - 0.02 * (wh.load / ((m * g) / 4)) * 4, 0.9, 1.06);
      const kPeak = 0.085 * gs.peak, aPeak = 0.115 * gs.peak;
      const ref = Math.max(Math.abs(vl), 2.5);
      const Fmax = mu * wh.load;

      const fxAt = (om: number) => {
        const sx = (om * R - vl) / ref / kPeak, sy = -vs / ref / aPeak;
        const rho = Math.hypot(sx, sy);
        if (rho < 1e-9) return [0, 0, 0] as const;
        const f = (Fmax * slipCurve(rho)) / rho;
        return [f * sx, f * sy, rho] as const;
      };
      const roll = (this.chassis.crr + gs.crr) * wh.load * R * clamp(wh.omega * 4, -1, 1);
      // Implicit wheel spin: tyre stiffness is far faster than the time step at low speed.
      const [fx0] = fxAt(wh.omega);
      const h = 0.05 + Math.abs(wh.omega) * 1e-3;
      const slope = Math.max(0, (fxAt(wh.omega + h)[0] - fx0) / h);
      const den = Iw / dt + slope * R;
      let dOmega = (drive - fx0 * R - roll) / den;
      const bt = brakeF * R;
      let om = wh.omega + dOmega;
      const maxBrake = bt / den;
      if (Math.abs(om) <= maxBrake) om = 0; else om -= Math.sign(om) * maxBrake;
      const brakeTorque = (wh.omega + dOmega - om) * den; // actual torque used
      dOmega = om - wh.omega;
      const omMid = (wh.omega + om) / 2;
      brakePower += Math.abs(brakeTorque * omMid);
      this.loss.brake += Math.abs(brakeTorque * omMid) * dt;
      this.loss.rolling += Math.abs(roll * omMid) * dt;
      const [fx, fy, rho] = fxAt(om);
      wh.omega = om;
      wh.angle += om * dt;
      wh.fx = fx; wh.fy = fy; wh.slide = rho;
      wh.slipRatio = (om * R - vl) / ref;
      wh.slipAngle = -vs / ref;
      this.loss.slip += Math.max(0, fx * (om * R - vl) - fy * vs) * dt;

      // ABS and traction control
      if (wh.slipRatio * Math.sign(vl || 1) < -kPeak * 1.15 && absSpeed > 2) { wh.abs = Math.max(0.12, wh.abs - 14 * dt); this.absActive = true; }
      else wh.abs = Math.min(1, wh.abs + 5 * dt);
      spin = Math.max(spin, Math.abs(wh.slipRatio) * (Math.sign(wh.slipRatio) === Math.sign(drive) && drive !== 0 ? 1 : 0) / kPeak);

      // Apply at a slightly raised point: less body roll than a real strut, calmer motion.
      t3.addScaledVector(up, 0.1);
      t4.copy(n).multiplyScalar(wh.load);
      force.add(t4);
      torque.add(t4.cross(t3).negate());
      t4.copy(t1).multiplyScalar(fx).addScaledVector(t2, fy);
      force.add(t4);
      torque.add(t4.cross(t3).negate());
    }
    this.frictionBrakePower = brakePower;
    this.tcActive = spin > 1.1;
    this.tc = this.tcActive ? Math.max(0.08, this.tc - 9 * dt * (spin - 1)) : Math.min(1, this.tc + 2.2 * dt);

    // Gentle yaw and roll damping keeps slides forgiving
    torque.addScaledVector(up, -this.angular.dot(up) * 900);
    torque.addScaledVector(up, clamp(yawErr, -0.6, 0.6) * (absSpeed > 8 ? 2600 : 0) * Math.min(1, gripAvg));
    torque.addScaledVector(fwd, -this.angular.dot(fwd) * 700);

    // --- Integrate
    t1.copy(force).multiplyScalar(1 / m);
    const prev = t2.copy(v);
    v.addScaledVector(t1, dt);
    this.q.copy(this.orientation).invert();
    t3.copy(torque).applyQuaternion(this.q);
    t4.copy(this.angular).applyQuaternion(this.q);
    const I = this.chassis.inertia;
    // Euler's equations in body space (x pitch, y yaw, z roll)
    t4.set(
      t4.x + ((t3.x + (I.yaw - I.roll) * t4.y * t4.z) / I.pitch) * dt,
      t4.y + ((t3.y + (I.roll - I.pitch) * t4.z * t4.x) / I.yaw) * dt,
      t4.z + ((t3.z + (I.pitch - I.yaw) * t4.x * t4.y) / I.roll) * dt);
    t4.x = clamp(t4.x, -4, 4); t4.y = clamp(t4.y, -4, 4); t4.z = clamp(t4.z, -4, 4);
    this.angular.copy(t4.applyQuaternion(this.orientation));

    // Auto-hold: a stopped car on its wheels stays put instead of creeping on numeric slip.
    const grounded = w.every(x => x.contact);
    if (grounded && c.throttle < 0.01 && v.length() < 0.22) {
      n.set(w[0]!.ground.nx, w[0]!.ground.ny, w[0]!.ground.nz);
      const vn = v.dot(n);
      v.copy(n).multiplyScalar(vn);
      this.angular.y *= 0.5;
      for (const wh of w) wh.omega = 0;
    }
    this.position.addScaledVector(v, dt);
    const av = this.angular;
    this.q.set((av.x * dt) / 2, (av.y * dt) / 2, (av.z * dt) / 2, 0).multiply(this.orientation);
    const o = this.orientation;
    o.set(o.x + this.q.x, o.y + this.q.y, o.z + this.q.z, o.w + this.q.w).normalize();

    // Safety net: never sink through the world
    let deepest = 0;
    for (const wh of w) deepest = Math.max(deepest, wh.compression - 0.2);
    if (deepest > 0) { this.position.y += deepest; if (v.y < 0) v.y *= 0.2; }

    this.speed = v.dot(fwd);
    this.distance += Math.abs(this.speed) * dt;
    const s = Math.min(1, dt * 12);
    this.accelLong += (t1.copy(v).sub(prev).multiplyScalar(1 / dt).dot(fwd) - this.accelLong) * s;
    this.accelLat += (t1.dot(right) - this.accelLat) * s;
    if (!Number.isFinite(this.position.x + this.position.y + this.position.z + o.w + av.x + this.speed)) {
      throw new Error('vehicle state diverged');
    }
  }
}
