import { describe, expect, it } from 'vitest';
import { DT, MOTOR, PACK, REGEN_MODES, VEHICLE } from '../src/config/vehicle';
import { Battery, CAPACITY_C, NOMINAL_ENERGY, storedEnergy } from '../src/physics/battery';
import { BASE_OMEGA, MAX_OMEGA, maxTorque, motorEfficiency, motorLoss, RPM } from '../src/physics/motor';
import { PlaneGround, type SurfaceType } from '../src/physics/surface';
import { EARTH_ENV, newControls, Vehicle, type Environment } from '../src/physics/vehicle';

const KWH = 3.6e6;
const kmh = (v: number) => v / 3.6;

function car(speed = 0, soc = 0.8) {
  const v = new Vehicle();
  v.powertrain.battery.reset(soc, 25);
  v.velocity.set(0, 0, -speed);
  for (const w of v.wheels) w.omega = speed / VEHICLE.wheelRadius;
  v.speed = speed;
  return v;
}
/** PI speed hold */
function cruise(target: number, seconds: number, env: Environment = EARTH_ENV, type: SurfaceType = 'dry', soc = 0.8) {
  const v = car(target, soc), c = newControls(), g = new PlaneGround(type);
  let integ = 0.1;
  const run = (s: number) => {
    for (let i = 0; i < s / DT; i++) {
      const e = target - v.speed;
      integ = Math.min(1, Math.max(0, integ + e * 0.05 * DT));
      c.throttle = Math.min(1, Math.max(0, integ + e * 0.3));
      v.step(c, env, g, DT);
    }
  };
  run(20);
  const e0 = v.powertrain.ledger.batteryOut, d0 = v.distance;
  run(seconds);
  return { v, kwh100: ((v.powertrain.ledger.batteryOut - e0) / KWH / (v.distance - d0)) * 1e5 };
}

describe('battery', () => {
  it('is an ~80 kWh pack', () => {
    expect(NOMINAL_ENERGY / KWH).toBeGreaterThan(77);
    expect(NOMINAL_ENERGY / KWH).toBeLessThan(84);
    expect(CAPACITY_C / 3600).toBeCloseTo(230);
  });
  it('solves current from the quadratic and sags under load, then recovers', () => {
    const b = new Battery(0.6, 25);
    const v0 = b.voltage;
    const voc = b.ocv, r = b.resistance, P = 150e3;
    const s = b.step(P, DT);
    expect(s.current).toBeCloseTo((voc - Math.sqrt(voc * voc - 4 * r * P)) / (2 * r), 6);
    expect(s.power).toBeCloseTo(P, 3);
    for (let i = 0; i < 20 / DT; i++) b.step(P, DT);
    const loaded = b.voltage;
    expect(loaded).toBeLessThan(v0 - 15);
    b.step(0, DT);
    const jump = b.voltage;
    for (let i = 0; i < 200 / DT; i++) b.step(0, DT);
    expect(jump).toBeGreaterThan(loaded);
    expect(b.voltage).toBeGreaterThan(jump + 2);
  });
  it('coulomb counts exactly', () => {
    const b = new Battery(0.9, 25);
    let q = 0;
    for (let i = 0; i < 60 / DT; i++) q += b.step(40e3, DT).current * DT;
    expect(0.9 - b.soc).toBeCloseTo(q / CAPACITY_C, 9);
  });
  it('handles impossible power requests at the maximum power point', () => {
    const b = new Battery(0.3, -20);
    const s = b.step(5e7, DT);
    expect(Number.isFinite(s.current)).toBe(true);
    expect(s.power).toBeLessThanOrEqual((b.ocv ** 2) / (4 * b.resistance) * 1.05);
  });
  it('limits power when empty, cold and hot, and charge when full or cold', () => {
    const at = (soc: number, t: number) => { const b = new Battery(soc, t); return [b.dischargeLimit, b.chargeLimit] as const; };
    const [d, c] = at(0.6, 25);
    expect(d).toBeGreaterThan(220e3 / 0.93);
    expect(c).toBeGreaterThan(75e3);
    expect(at(0.03, 25)[0]).toBeLessThan(d * 0.35);
    expect(at(0.6, -15)[0]).toBeLessThan(d * 0.7);
    expect(at(0.6, 58)[0]).toBeLessThan(d * 0.4);
    expect(at(0.995, 25)[1]).toBeLessThan(c * 0.05);
    expect(at(0.6, -10)[1]).toBeLessThan(c * 0.1);
  });
  it('has higher resistance when cold or empty', () => {
    expect(new Battery(0.5, 25).resistance).toBeCloseTo(PACK.r0, 3);
    expect(new Battery(0.5, -10).resistance).toBeGreaterThan(PACK.r0 * 2);
    expect(new Battery(0.03, 25).resistance).toBeGreaterThan(PACK.r0 * 1.4);
  });
});

describe('motor', () => {
  it('has constant torque, constant power and field weakening regions', () => {
    const w = (v: number) => (kmh(v) / VEHICLE.wheelRadius) * MOTOR.gear;
    expect(BASE_OMEGA / MOTOR.gear * VEHICLE.wheelRadius * 3.6).toBeCloseTo(75, 0);
    expect(maxTorque(w(40))).toBe(MOTOR.peakTorque);
    expect(maxTorque(w(90)) * w(90)).toBeCloseTo(MOTOR.peakPower, 0);
    expect(maxTorque(w(150)) * w(150)).toBeCloseTo(MOTOR.peakPower, 0);
    expect(maxTorque(w(200)) * w(200)).toBeLessThan(MOTOR.peakPower * 0.85);
    expect(maxTorque(MAX_OMEGA)).toBe(0);
    expect(MAX_OMEGA * RPM).toBeCloseTo(MOTOR.maxRpm);
  });
  it('has a plausible efficiency map with positive losses everywhere', () => {
    expect(motorEfficiency(150, 700)).toBeGreaterThan(0.94);
    expect(motorEfficiency(400, 100)).toBeLessThan(0.8);
    for (let t = -400; t <= 400; t += 50) for (let o = 0; o <= 1700; o += 100) expect(motorLoss(t, o)).toBeGreaterThanOrEqual(0);
  });
});

describe('vehicle', () => {
  it('settles at rest without drifting', () => {
    const v = car(), c = newControls(), g = new PlaneGround();
    for (let i = 0; i < 5 / DT; i++) v.step(c, EARTH_ENV, g, DT);
    expect(Math.hypot(v.position.x, v.position.z)).toBeLessThan(0.02);
    expect(v.position.y).toBeCloseTo(VEHICLE.cgHeight, 1);
  });
  it('holds on a 10% slope', () => {
    const v = car(), c = newControls(), g = new PlaneGround('dry', 0.1);
    v.place(0, 0, 0, 0);
    c.brake = 0.4;
    for (let i = 0; i < 2 / DT; i++) v.step(c, EARTH_ENV, g, DT);
    const z = v.position.z;
    for (let i = 0; i < 10 / DT; i++) v.step(c, EARTH_ENV, g, DT);
    expect(Math.abs(v.position.z - z)).toBeLessThan(0.05);
  });
  it('uses 13-15 kWh/100 km at 100 km/h', () => {
    const r = cruise(kmh(100), 120);
    console.log('100 km/h:', r.kwh100.toFixed(2), 'kWh/100 km');
    expect(r.kwh100).toBeGreaterThan(13); expect(r.kwh100).toBeLessThan(15);
  });
  it('uses 18-20 kWh/100 km at 130 km/h', () => {
    const r = cruise(kmh(130), 120);
    console.log('130 km/h:', r.kwh100.toFixed(2), 'kWh/100 km');
    expect(r.kwh100).toBeGreaterThan(18); expect(r.kwh100).toBeLessThan(20);
  });
  it('uses more in rain and snow, less on Mars, more on Titan', () => {
    const base = cruise(kmh(90), 40).kwh100;
    const wet = cruise(kmh(90), 40, EARTH_ENV, 'wet').kwh100;
    const snow = cruise(kmh(90), 40, { ...EARTH_ENV, ambientC: -5 }, 'snow').kwh100;
    const mars = cruise(kmh(90), 40, { ...EARTH_ENV, gravity: 3.71, airDensity: 0.02, gripScale: 1.4, insulation: 0 }, 'regolith').kwh100;
    const titan = cruise(kmh(90), 40, { ...EARTH_ENV, gravity: 1.35, airDensity: 5.4, gripScale: 2, insulation: 0 }, 'wet').kwh100;
    console.log({ base, wet, snow, mars, titan });
    expect(wet).toBeGreaterThan(base * 1.05);
    expect(snow).toBeGreaterThan(wet);
    expect(mars).toBeLessThan(base * 0.75);
    expect(titan).toBeGreaterThan(base * 2);
  });
  it('reaches 100 km/h in 5-6 s and accelerates less at speed', () => {
    const v = car(0, 0.9), c = newControls(), g = new PlaneGround();
    for (let i = 0; i < 1 / DT; i++) v.step(c, EARTH_ENV, g, DT);
    c.throttle = 1;
    let t = 0, a30 = 0, a150 = 0;
    while (v.speed < kmh(100) && t < 20) { v.step(c, EARTH_ENV, g, DT); t += DT; if (v.speed < kmh(30)) a30 = v.accelLong; }
    let t2 = t;
    while (v.speed < kmh(150) && t2 < 60) { v.step(c, EARTH_ENV, g, DT); t2 += DT; a150 = v.accelLong; }
    console.log('0-100:', t.toFixed(2), 's  0-150:', t2.toFixed(2), 's', 'a30', a30.toFixed(2), 'a150', a150.toFixed(2));
    expect(t).toBeGreaterThan(5); expect(t).toBeLessThan(6);
    expect(a150).toBeLessThan(a30 * 0.6);
  });
  it('recovers 50-75% of kinetic energy in a gentle stop from 100 km/h', () => {
    const v = car(kmh(100), 0.6), c = newControls(), g = new PlaneGround();
    c.regenMode = 'high'; c.climate = false;
    const ke = v.kineticEnergy(), e0 = v.powertrain.ledger.batteryOut, soc = v.powertrain.battery.soc;
    let t = 0;
    while (v.speed > 0.3 && t < 60) { c.brake = v.speed < 3 ? 0.1 : 0; v.step(c, EARTH_ENV, g, DT); t += DT; }
    const share = (e0 - v.powertrain.ledger.batteryOut) / ke;
    console.log('regen share:', share.toFixed(3), 'in', t.toFixed(1), 's');
    expect(share).toBeGreaterThan(0.5); expect(share).toBeLessThan(0.75);
    expect(v.powertrain.battery.soc).toBeGreaterThan(soc);
  });
  it('charges when driving downhill', () => {
    const v = car(kmh(60), 0.5), c = newControls(), g = new PlaneGround('dry', -0.07);
    c.regenMode = 'low';
    v.place(0, 0, 0, 0); v.velocity.set(0, -1.1, -16);
    for (const w of v.wheels) w.omega = 16 / 0.34;
    for (let i = 0; i < 60 / DT; i++) { c.brake = v.speed > 17 ? 0.05 : 0; v.step(c, EARTH_ENV, g, DT); }
    expect(v.powertrain.battery.soc).toBeGreaterThan(0.5);
  });
  it('conserves energy within 1%', () => {
    for (const grade of [0, 0.04, -0.03]) {
      const v = car(0, 0.7), c = newControls(), g = new PlaneGround('dry', grade);
      v.place(0, 0, 0, 0);
      c.brake = 0.3;
      for (let i = 0; i < 2 / DT; i++) v.step(c, EARTH_ENV, g, DT);
      const l = v.powertrain.ledger;
      const mech = () => v.kineticEnergy() + VEHICLE.mass * 9.81 * v.position.y + v.springEnergy(9.81);
      const lossOf = () => l.motorLoss + l.gearLoss + l.aux + v.loss.drag + v.loss.rolling + v.loss.brake + v.loss.slip + v.loss.damper;
      const chem = () => storedEnergy(v.powertrain.battery.soc);
      const e0 = mech(), b0 = l.batteryOut, l0 = lossOf(), ch0 = chem(), bl0 = v.powertrain.battery.lossJ, p0 = v.powertrain.battery.polarisationEnergy;
      let through = 0;
      for (let i = 0; i < 90 / DT; i++) {
        const t = i * DT, s = t % 45;
        c.throttle = s < 12 ? 0.8 : s < 28 ? 0.25 : 0;
        c.brake = s > 38 ? 0.35 : 0; c.regenMode = 'high';
        v.step(c, EARTH_ENV, g, DT);
        through += Math.abs(v.powertrain.batteryPower) * DT;
      }
      const err = l.batteryOut - b0 - (mech() - e0) - (lossOf() - l0);
      const cell = ch0 - chem() - (l.batteryOut - b0) - (v.powertrain.battery.lossJ - bl0) - (v.powertrain.battery.polarisationEnergy - p0);
      console.log(`grade ${grade}: car error ${(err / through * 100).toFixed(3)}%  cell error ${(cell / through * 100).toFixed(3)}%`);
      expect(Math.abs(err) / through).toBeLessThan(0.01);
      expect(Math.abs(cell) / through).toBeLessThan(0.01);
    }
  });
  it('fades into limp mode and coasts to a stop when empty, then R restores it', () => {
    const v = car(kmh(90), 0.03), c = newControls(), g = new PlaneGround();
    c.throttle = 1;
    let t = 0, limp = false, worst = 0, prev = v.accelLong;
    while (!(v.powertrain.empty && v.speed < 0.3) && t < 3600) {
      v.step(c, EARTH_ENV, g, DT); t += DT; limp ||= v.powertrain.limp;
      if (t > 2) worst = Math.max(worst, Math.abs(v.accelLong - prev)); prev = v.accelLong;
    }
    console.log('empty after', t.toFixed(0), 's,', (v.distance / 1000).toFixed(1), 'km');
    expect(limp).toBe(true);
    expect(v.powertrain.empty).toBe(true);
    expect(v.speed).toBeLessThan(0.3);
    expect(worst).toBeLessThan(0.6);
    v.recharge();
    expect(v.powertrain.battery.soc).toBe(1);
    expect(v.powertrain.empty).toBe(false);
  });
  it('never produces NaN or free energy in random states', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const types: SurfaceType[] = ['dry', 'wet', 'snow', 'ice', 'gravel', 'grass', 'regolith'];
    for (let k = 0; k < 40; k++) {
      const v = car(rnd() * 60, rnd() < 0.2 ? 0 : rnd()), c = newControls();
      v.powertrain.battery.tempC = -30 + rnd() * 90;
      const g = new PlaneGround(types[k % 7]!, (rnd() - 0.5) * 0.2);
      v.place(0, 0, 0, rnd() * 6);
      v.velocity.set((rnd() - 0.5) * 20, 0, -rnd() * 60);
      v.angular.set(0, (rnd() - 0.5) * 3, 0);
      const env = { ...EARTH_ENV, gravity: [9.81, 3.71, 1.62, 1.35][k % 4]!, airDensity: [1.225, 0.02, 0, 5.4][k % 4]!, ambientC: -40 + rnd() * 80 };
      const b = v.powertrain.battery;
      const e0 = storedEnergy(b.soc) + b.polarisationEnergy;
      for (let i = 0; i < 15 / DT; i++) {
        if (i % 60 === 0) { c.throttle = rnd() > 0.4 ? rnd() : 0; c.brake = rnd() > 0.7 ? rnd() : 0; c.steer = rnd() * 2 - 1; c.gear = rnd() > 0.9 ? -1 : 1; c.regenMode = REGEN_MODES[Math.floor(rnd() * 4)]!; }
        v.step(c, env, g, DT);
        expect(Number.isFinite(v.speed + b.soc + b.voltage + b.tempC + v.position.y)).toBe(true);
        expect(b.soc).toBeGreaterThanOrEqual(0); expect(b.soc).toBeLessThanOrEqual(1);
      }
      const l = v.powertrain.ledger;
      const net = e0 - storedEnergy(b.soc) - b.polarisationEnergy - l.batteryOut;
      expect(net).toBeGreaterThan(-3000); // what left the terminals was paid for by chemistry
      expect(l.motorLoss).toBeGreaterThanOrEqual(0);
      expect(v.position.y).toBeGreaterThan(-60);
    }
  });
  it('brakes from 100 km/h in a sensible distance and stays straight', () => {
    for (const [type, lo, hi] of [['dry', 33, 48], ['wet', 45, 70], ['snow', 70, 130]] as const) {
      const v = car(kmh(100)), c = newControls(), g = new PlaneGround(type);
      for (let i = 0; i < 0.5 / DT; i++) v.step(c, EARTH_ENV, g, DT);
      const d0 = v.distance; c.brake = 1; let t = 0;
      while (v.speed > 0.2 && t < 30) { v.step(c, EARTH_ENV, g, DT); t += DT; }
      console.log(type, 'braking distance', (v.distance - d0).toFixed(1));
      expect(v.distance - d0).toBeGreaterThan(lo); expect(v.distance - d0).toBeLessThan(hi);
      expect(Math.abs(v.position.x)).toBeLessThan(0.5);
    }
  });
  it('stays controllable with full steering at speed on every surface', () => {
    for (const type of ['dry', 'wet', 'snow', 'ice', 'grass'] as const) {
      const v = car(kmh(type === 'dry' ? 120 : 80)), c = newControls(), g = new PlaneGround(type);
      let maxBeta = 0;
      for (let i = 0; i < 6 / DT; i++) {
        const t = i * DT; c.steer = Math.min(1, t * 2) * (t < 3 ? 1 : -1); c.throttle = 0.3;
        v.step(c, EARTH_ENV, g, DT);
        const f = v.velocity.clone().normalize();
        const beta = Math.acos(Math.min(1, Math.abs(v.speed) / Math.max(1e-6, v.velocity.length())));
        if (f.length() > 0) maxBeta = Math.max(maxBeta, beta);
      }
      console.log(type, 'max sideslip deg', (maxBeta * 57.3).toFixed(1), 'lat g', (v.accelLat / 9.81).toFixed(2));
      expect(maxBeta).toBeLessThan(type === 'ice' ? 0.6 : 0.3);
    }
  });
});
