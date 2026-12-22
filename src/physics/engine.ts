import { ENGINE as E, CARS, type Chassis } from '../config/cars';
import { AUX } from '../config/vehicle';
import type { Drivetrain } from './drivetrain';
import type { EnergyLedger, PowertrainInput, PowertrainOutput } from './powertrain';

const RPM = 30 / Math.PI;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Full-load crank torque, Nm. */
export function fullTorque(rpm: number): number {
  const T = E.torque; if (rpm <= T[0]![0]) return T[0]![1] * clamp(rpm / T[0]![0], 0, 1);
  for (let i = 1; i < T.length; i++) if (rpm <= T[i]![0]) { const [a, x] = T[i - 1]!, [b, y] = T[i]!; return lerp(x, y, (rpm - a) / (b - a)); }
  return T[T.length - 1]![1];
}
export const frictionTorque = (rpm: number): number => E.frictionBase + E.frictionSlope * rpm;

/** Petrol engine, dual-clutch gearbox, tank and accessories. Pure, renderer independent. */
export class GasPowertrain implements Drivetrain {
  readonly ledger: EnergyLedger = { batteryOut: 0, motorLoss: 0, gearLoss: 0, aux: 0, wheelOut: 0, regenIn: 0, traction: 0, climate: 0, thermal: 0 };
  litres: number = E.tankLitres;
  /** engaged gear, 0-based */
  gear = 0;
  omega = E.idle / RPM;
  torque = 0;
  /** share of the available torque in use, 0..1 */
  load = 0;
  /** boost pressure, bar */
  boost = 0;
  oilC = 62; waterC = 78;
  fuelPower = 0;
  shifting = false;
  /** overrun fuel cut */
  cut = false;
  readonly limp = false;
  private locked = false; private charge = 0; private demand = 0; private dwell = 0; private slipTime = 0; private lastDir = 1;
  private readonly out: PowertrainOutput = { wheelTorque: 0, frictionForce: 0 };
  constructor(private readonly c: Chassis = CARS.r6.chassis) {}

  get empty(): boolean { return this.litres <= 0; }
  get level(): number { return this.litres / E.tankLitres; }
  get sourcePower(): number { return this.fuelPower; }
  get shaftTorque(): number { return this.torque; }
  get shaftOmega(): number { return this.omega; }
  get rpm(): number { return this.omega * RPM; }
  get reflectedInertia(): number { const r = this.ratio; return 0.35 + (this.locked ? E.inertia * r * r : 0); }
  /** Overall ratio of the engaged gear, always positive. */
  get ratio(): number { return (this.lastDir < 0 ? E.reverse : E.gears[this.gear]!) * E.final; }

  reset(level = 1): void {
    this.litres = E.tankLitres * level; this.gear = 0; this.omega = E.idle / RPM; this.torque = this.load = this.boost = this.charge = this.demand = this.dwell = 0; this.locked = this.shifting = false;
  }

  private select(i: PowertrainInput, wheel: number, dt: number): void {
    this.demand += (i.throttle - this.demand) * Math.min(1, dt / (i.throttle > this.demand ? 0.12 : 1.4)); this.dwell += dt;
    if (i.gear < 0 || wheel < 0.5) { if (this.gear !== 0 && this.dwell > 0.2) { this.gear = 0; this.engage(); } return; }
    if (this.shifting || this.dwell < 0.3) return;
    const d = this.demand, G = E.gears, at = (g: number) => wheel * G[g]! * E.final * RPM, now = at(this.gear);
    const up = i.sport ? lerp(3300, 7350, d ** 1.2) : lerp(1720, 7250, d ** 1.7), down = i.sport ? lerp(2000, 4250, d) : lerp(960, 4150, d ** 1.9);
    if (now > up && this.gear < G.length - 1 && at(this.gear + 1) > 1000) { this.gear++; this.engage(); }
    else if (now < down && this.gear > 0 && at(this.gear - 1) < up * 0.97 && at(this.gear - 1) < E.redline) { this.gear--; this.engage(); }
  }
  private engage(): void { this.locked = false; this.shifting = true; this.dwell = 0; this.slipTime = 0; }

  step(i: PowertrainInput, dt: number): PowertrainOutput {
    const c = this.c, dir = i.gear, speed = Math.abs(i.wheelOmega) * c.wheelRadius;
    if (dir !== 0 && dir !== this.lastDir) { this.lastDir = dir; this.gear = 0; this.locked = false; }
    const wheel = i.wheelOmega * this.lastDir; this.select(i, wheel, dt);
    const ratio = this.ratio, sync = Math.max(0, wheel * ratio), idle = E.idle / RPM, fuelled = this.litres > 0;
    let w = this.omega;

    // --- accessories hang on the belt; cabin heat is free, cooling is not
    const cooling = i.climate ? clamp((clamp(i.ambientC, -60, 60) - AUX.climateComfortC) * 70, 0, 2400) : 0;
    const electric = AUX.electronics + AUX.screens + (i.headlights ? AUX.headlights : 0) + (i.wipers ? (i.wipers === 2 ? AUX.wipersFast : AUX.wipersSlow) : 0) + smooth(90, 104, this.waterC) * 380;
    const aux = w > 40 ? electric / E.alternatorEfficiency + cooling : 0, belt = aux / Math.max(40, w);

    // --- what the driver asks of the engine
    const rpm = w * RPM, fric = frictionTorque(rpm) + belt, full = fullTorque(rpm), reverseLimit = dir < 0 ? 0.42 * (1 - smooth(7, 10, speed)) : 1;
    const pedal = dir === 0 ? 0 : clamp(i.throttle, 0, 1) * i.tractionLimit * reverseLimit, natural = 0.42;
    // the first part of the torque is there at once, the rest waits for the turbos
    this.charge += (Math.max(0, pedal - natural) / (1 - natural) - this.charge) * Math.min(1, dt / (pedal > this.charge ? E.turboTau * (1 + 1.6 * (1 - smooth(1500, 3200, rpm))) : 0.07)); const gain = Math.min(pedal, natural + (1 - natural) * this.charge);
    let gross = gain * (full + fric); // indicated torque
    if (rpm > E.limiter) gross = 0;
    const holdIdle = Math.max(0, fric + (idle - w) * 2.2); // idle controller
    let clutch = 0; // torque passed on by the clutch, at the crank side

    if (this.locked && (sync < idle * 0.92 || dir === 0)) this.locked = false;
    this.cut = false;
    if (!fuelled) { gross = 0; clutch = this.locked ? -fric : 0; if (!this.locked) w = Math.max(0, w - (fric / E.inertia) * dt); }
    else if (this.locked) {
      if (gross < 1 && rpm > 1250) this.cut = true; else gross = Math.max(gross, Math.min(holdIdle, fric));
      clutch = gross - fric;
    } else if (this.shifting && w < sync) {
      gross = clamp(fric + (E.inertia * (sync - w)) / 0.045, 0, full + fric); w += ((gross - fric) / E.inertia) * dt; // blip up to the lower gear's speed
      if (w > sync) w = sync;
    } else {
      // slipping: launch, or the engine coming down after an upshift
      const target = this.shifting ? sync : Math.max(sync, idle + (pedal * 2700) / RPM); gross = Math.max(gross, w < idle * 1.02 ? holdIdle : 0);
      const pass = dir !== 0 && (pedal > 0.004 || this.shifting) ? clamp(gross - fric + (E.inertia * (w - target)) / 0.07, 0, E.clutchCapacity) : 0; clutch = w > sync ? pass : 0;
      if (!pass && gross <= holdIdle && w > idle * 1.02) gross = 0; w = Math.max(0, w + ((gross - fric - clutch) / E.inertia) * dt);
    }
    if (dir === 0) clutch = 0;
    const slip = this.locked ? 0 : clutch * (w - sync); this.slipTime += dt;
    if (this.locked) w = sync;
    else if (dir !== 0 && sync > idle * 0.96 && Math.abs(w - sync) < 4) { this.locked = true; this.shifting = false; w = sync; }
    else if (this.shifting && this.slipTime > 0.45) this.shifting = false;
    if (!fuelled && !this.locked && w < 20) w = 0;

    // --- fuel: Willans line, indicated work over a constant efficiency
    const heatIn = fuelled ? (gross * this.omega) / E.efficiency : 0, burnt = Math.min(this.litres, (heatIn * dt) / E.joulesPerLitre); this.litres -= burnt; this.fuelPower = (burnt * E.joulesPerLitre) / dt; if (this.litres < 1e-9) this.litres = 0;

    // --- gearbox
    const shaft = clutch >= 0 ? clutch * E.gearEfficiency : clutch / E.gearEfficiency, wheelTorque = shaft * ratio * this.lastDir, pIn = clutch * sync, pWheel = wheelTorque * i.wheelOmega;
    this.torque = gross - fric; this.load = clamp(gross / (full + fric), 0, 1); this.boost += (Math.max(0, this.charge * smooth(1300, 2600, rpm) * 1.15) - this.boost) * Math.min(1, dt / 0.12);

    // --- temperatures: warm-up over a couple of minutes, then load dependent
    const heat = this.fuelPower / 330e3; this.oilC += ((fuelled ? 84 + 46 * Math.sqrt(heat) : i.ambientC) - this.oilC) * dt / 95; this.waterC += ((fuelled ? 88 + 12 * heat : i.ambientC) - this.waterC) * dt / 45;

    const l = this.ledger, auxE = Math.min(aux, fuelled ? aux : 0) * dt;
    l.batteryOut += this.fuelPower * dt; l.aux += auxE; l.climate += Math.min(cooling * dt, auxE); l.gearLoss += (pIn - pWheel + Math.max(0, slip)) * dt; l.wheelOut += pWheel * dt; if (this.fuelPower > 0) l.traction += this.fuelPower * dt;
    l.motorLoss += Math.max(0, this.fuelPower - (gross - fric) * this.omega) * dt - auxE;
    this.omega = w;

    this.out.wheelTorque = wheelTorque; this.out.frictionForce = i.brake * c.maxFrictionBrakeForce * Math.sqrt(i.gravity / 9.81);
    return this.out;
  }
}
