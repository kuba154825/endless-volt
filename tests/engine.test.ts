import { describe, expect, it } from 'vitest';
import { CARS, ENGINE } from '../src/config/cars';
import { DT } from '../src/config/vehicle';
import { GasPowertrain } from '../src/physics/engine';
import { PlaneGround, type SurfaceType } from '../src/physics/surface';
import { EARTH_ENV, newControls, Vehicle } from '../src/physics/vehicle';

const C = CARS.r6.chassis, kmh = (v: number) => v / 3.6;
function car(speed = 0) {
  const g = new GasPowertrain(C), v = new Vehicle(C, g); v.velocity.set(0, 0, -speed); for (const w of v.wheels) w.omega = speed / C.wheelRadius; v.speed = speed; return { v, g };
}
function hold(target: number, seconds: number) {
  const { v, g } = car(target), c = newControls(), ground = new PlaneGround('dry'); let integ = 0.15, shifts = 0, last = g.gear;
  const run = (s: number) => { for (let i = 0; i < s / DT; i++) { const e = target - v.speed; integ = Math.min(1, Math.max(0, integ + e * 0.05 * DT)); c.throttle = Math.min(1, Math.max(0, integ + e * 0.3)); v.step(c, EARTH_ENV, ground, DT); if (g.gear !== last) { shifts++; last = g.gear; } } };
  run(25); shifts = 0; const l0 = g.litres, d0 = v.distance; run(seconds); return { l100: ((l0 - g.litres) / (v.distance - d0)) * 1e5, shifts, gear: g.gear + 1, rpm: g.rpm };
}

describe('petrol car', () => {
  it('reaches 100 km/h in 3.5-4.6 s and shifts up through the gears', () => {
    const { v, g } = car(), c = newControls(), ground = new PlaneGround('dry'); c.throttle = 1; let t = 0, t100 = 0, t200 = 0, top = 0;
    while (t < 60) { v.step(c, EARTH_ENV, ground, DT); t += DT; if (!t100 && v.speed > kmh(100)) t100 = t; if (!t200 && v.speed > kmh(200)) t200 = t; top = Math.max(top, g.rpm); }
    console.log(`0-100 ${t100.toFixed(2)} s, 0-200 ${t200.toFixed(1)} s, top ${(v.speed * 3.6).toFixed(0)} km/h in gear ${g.gear + 1}, peak ${top.toFixed(0)} rpm`);
    expect(t100).toBeGreaterThan(3.4); expect(t100).toBeLessThan(4.6); expect(t200).toBeLessThan(15); expect(v.speed * 3.6).toBeGreaterThan(280); expect(v.speed * 3.6).toBeLessThan(335); expect(top).toBeLessThan(ENGINE.limiter + 250);
  });
  it('has believable consumption and settles in one gear', () => {
    for (const [s, a, b] of [[50, 4.5, 9], [100, 6, 9], [130, 7.5, 11.5]] as const) { const r = hold(kmh(s), 60); console.log(`${s} km/h: ${r.l100.toFixed(1)} L/100 km, gear ${r.gear}, ${r.rpm.toFixed(0)} rpm`); expect(r.l100).toBeGreaterThan(a); expect(r.l100).toBeLessThan(b); expect(r.shifts).toBe(0); }
  });
  it('turns every joule of fuel into work or heat', () => {
    const { v, g } = car(), c = newControls(), ground = new PlaneGround('dry');
    for (let i = 0; i < 90 / DT; i++) { const t = i * DT; c.throttle = Math.max(0, Math.sin(t * 0.35)); c.brake = Math.max(0, -Math.sin(t * 0.35) - 0.6); v.step(c, EARTH_ENV, ground, DT); }
    const l = g.ledger, out = l.motorLoss + l.gearLoss + l.aux + l.wheelOut; console.log('balance', (out / l.batteryOut).toFixed(4)); expect(Math.abs(out / l.batteryOut - 1)).toBeLessThan(0.02);
    expect((ENGINE.tankLitres - g.litres) * ENGINE.joulesPerLitre / l.batteryOut).toBeCloseTo(1, 6);
  });
  it('cuts fuel and slows the car on a trailing throttle', () => {
    const { v, g } = car(kmh(120)), c = newControls(), ground = new PlaneGround('dry'); for (let i = 0; i < 3 / DT; i++) v.step(c, EARTH_ENV, ground, DT); const f = g.litres, s = v.speed; for (let i = 0; i < 2 / DT; i++) v.step(c, EARTH_ENV, ground, DT);
    expect(g.cut).toBe(true); expect(f - g.litres).toBeLessThan(1e-6); expect((s - v.speed) / 2).toBeGreaterThan(0.4); expect((s - v.speed) / 2).toBeLessThan(1.6);
  });
  it('idles standing still, drives backwards, and stops for good only when the tank is dry', () => {
    const { v, g } = car(), c = newControls(), ground = new PlaneGround('dry'); for (let i = 0; i < 10 / DT; i++) v.step(c, EARTH_ENV, ground, DT);
    expect(Math.abs(g.rpm - ENGINE.idle)).toBeLessThan(80); expect(Math.abs(v.speed)).toBeLessThan(0.05); const perHour = (g.fuelPower / ENGINE.joulesPerLitre) * 3600; expect(perHour).toBeGreaterThan(0.6); expect(perHour).toBeLessThan(2.5);
    c.gear = -1; c.throttle = 0.6; for (let i = 0; i < 6 / DT; i++) v.step(c, EARTH_ENV, ground, DT); expect(v.speed).toBeLessThan(-2); expect(v.speed).toBeGreaterThan(-13);
    c.gear = 1; c.throttle = 1; for (let i = 0; i < 8 / DT; i++) v.step(c, EARTH_ENV, ground, DT); g.litres = 0.02; for (let i = 0; i < 400 / DT; i++) v.step(c, EARTH_ENV, ground, DT); expect(g.empty).toBe(true); expect(g.litres).toBe(0); expect(v.speed).toBeLessThan(2); expect(g.rpm).toBeLessThan(1);
    g.reset(); for (let i = 0; i < 4 / DT; i++) v.step(c, EARTH_ENV, ground, DT); expect(v.speed).toBeGreaterThan(12);
  });
  it('kicks down, and holds lower gears in Sport', () => {
    const t = hold(kmh(90), 5); const { v, g } = car(kmh(90)), c = newControls(), ground = new PlaneGround('dry'); c.sport = true; c.throttle = 0.2; for (let i = 0; i < 6 / DT; i++) v.step(c, EARTH_ENV, ground, DT); expect(g.gear + 1).toBeLessThan(t.gear);
    const k = car(kmh(90)); c.sport = false; c.throttle = 0.15; for (let i = 0; i < 5 / DT; i++) k.v.step(c, EARTH_ENV, ground, DT); const before = k.g.gear; c.throttle = 1; for (let i = 0; i < 1.5 / DT; i++) k.v.step(c, EARTH_ENV, ground, DT); expect(k.g.gear).toBeLessThan(before);
  });
  it('survives anything on every surface', () => {
    let seed = 5; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const s of ['dry', 'wet', 'snow', 'ice', 'gravel'] as SurfaceType[]) { const { v, g } = car(), c = newControls(), ground = new PlaneGround(s); for (let i = 0; i < 40 / DT; i++) { if (i % 60 === 0) { c.throttle = R() < 0.3 ? 0 : R(); c.brake = R() < 0.7 ? 0 : R(); c.steer = R() * 2 - 1; c.sport = R() < 0.5; c.gear = R() < 0.92 ? 1 : R() < 0.5 ? -1 : 0; } v.step(c, EARTH_ENV, ground, DT); if (!Number.isFinite(g.omega + g.litres + v.speed) || g.omega < 0 || g.rpm > 9500) throw new Error(`${s} t=${(i * DT).toFixed(2)} rpm=${g.rpm} v=${v.speed}`); } }
  });
});
