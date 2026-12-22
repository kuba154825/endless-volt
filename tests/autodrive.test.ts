import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { CARS } from '../src/config/cars';
import { DT } from '../src/config/vehicle';
import type { Drivetrain } from '../src/physics/drivetrain';
import { GasPowertrain } from '../src/physics/engine';
import { PLANETS, PLANET_IDS, type PlanetId, type Weather } from '../src/config/planets';
import { Autodrive } from '../src/game/autodrive';
import { Climate } from '../src/game/climate';
import { GameGround } from '../src/game/ground';
import { Traffic } from '../src/game/traffic';
import { newControls, Vehicle } from '../src/physics/vehicle';
import { newRoadPoint, roadSurface } from '../src/world/road';
import { Terrain } from '../src/world/terrain';
import type { World } from '../src/world/world';

/** Real driving code, real road, real surfaces; no renderer. */
function drive(planet: PlanetId, seconds: number, opt: { traffic?: boolean; weather?: Weather; season?: number; seed?: number; curves?: number; petrol?: boolean } = {}) {
  const terrain = new Terrain({ seed: opt.seed ?? 4242, planet, biome: 'auto', roadWidth: 7.4, curviness: opt.curves ?? 1, hilliness: 1, density: 1 }), road = terrain.road, P = PLANETS[planet];
  const climate = new Climate(); climate.setPlanet(planet); climate.season = climate.seasonTarget = opt.season ?? 1; climate.weather = opt.weather ?? 'clear'; climate.settle();
  const g = new GameGround(climate); g.terrain = terrain; const v: Vehicle<Drivetrain> = opt.petrol ? new Vehicle(CARS.r6.chassis, new GasPowertrain()) : new Vehicle(), c = newControls(), a = new Autodrive(), tr = new Traffic(); tr.enabled = !!opt.traffic; const world = { terrain, origin: new Vector3() } as unknown as World;
  const p = road.at(0, newRoadPoint()), lane = road.halfWidth / 2; v.place(p.x + lane, roadSurface(p, lane), p.z, p.h); a.engage(0); a.cruise = 100 / 3.6;
  const env = { gravity: P.gravity, airDensity: P.airDensity, ambientC: P.tempC, gripScale: P.gripScale, insulation: P.insulation, windX: 1, windZ: 1 };
  let still = 0, longest = 0, maxD = 0, off = 0, note = '';
  for (let i = 0; i < seconds / DT; i++) {
    if (i % 4 === 0) tr.simulate(DT * 4, world, g.s, g.d, v.speed);
    a.drive(v, road, g.s, g.d, lane, v.wheels[0]!.ground.grip * env.gripScale, env.gravity, tr.ahead.gap, tr.ahead.speed, c, DT); v.step(c, env, g, DT); g.sample(v.position.x, v.position.z, v.position.y - 0.5, v.wheels[0]!.ground);
    if (v.powertrain.level < 0.1) v.recharge();
    if (i * DT > 15) { if (v.speed < 1) { still += DT; if (still > longest) { longest = still; note = `s=${g.s.toFixed(0)} d=${g.d.toFixed(2)} gap=${tr.ahead.gap.toFixed(1)} gv=${tr.ahead.speed.toFixed(1)} want=${a.target.toFixed(1)} thr=${c.throttle.toFixed(2)} brk=${c.brake.toFixed(2)} ${v.wheels[0]!.ground.type} grip=${v.wheels[0]!.ground.grip.toFixed(2)}`; } } else still = 0; maxD = Math.max(maxD, Math.abs(g.d)); if (Math.abs(g.d) > road.halfWidth) off++; }
  }
  const r = { km: +(v.distance / 1000).toFixed(1), longestStop: +longest.toFixed(1), maxD: +maxD.toFixed(2), off, note }; console.log(planet, JSON.stringify(opt), JSON.stringify(r)); return r;
}
describe('autodrive', () => {
  for (const planet of PLANET_IDS) it(`drives ${planet} without stopping or leaving the road`, () => { const r = drive(planet, 600); expect(r.longestStop).toBeLessThan(3); expect(r.maxD).toBeLessThan(3.7); expect(r.km).toBeGreaterThan(6); });
  for (const planet of PLANET_IDS) it(`drives ${planet} in the petrol car`, () => { const r = drive(planet, 400, { petrol: true }); expect(r.longestStop).toBeLessThan(3); expect(r.maxD).toBeLessThan(3.7); expect(r.km).toBeGreaterThan(4); });
  it('keeps the petrol car on snow and ice', () => { for (const [weather, season] of [['storm', 1], ['blizzard', 3]] as const) { const r = drive('earth', 400, { weather, season, petrol: true }); expect(r.longestStop).toBeLessThan(3); expect(r.maxD).toBeLessThan(3.7); } });
  it('copes with rain, snow and ice', () => { for (const [weather, season] of [['storm', 1], ['blizzard', 3], ['snow', 3]] as const) { const r = drive('earth', 400, { weather, season }); expect(r.longestStop).toBeLessThan(3); expect(r.maxD).toBeLessThan(3.7); } });
  it('never gets stuck in traffic', () => { for (const seed of [4242, 7, 99]) { const r = drive('earth', 1500, { traffic: true, seed }); expect(r.longestStop, r.note).toBeLessThan(6); expect(r.km).toBeGreaterThan(20); } });
});
