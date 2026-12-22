import { AUX, MOTOR, PACK, REGEN_DECEL, VEHICLE, type RegenMode } from '../config/vehicle';
import { Battery } from './battery';
import type { Drivetrain } from './drivetrain';
import { limitTorqueByPower, maxTorque, motorLoss, MAX_OMEGA } from './motor';

export interface PowertrainInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  regenMode: RegenMode;
  /** +1 drive, -1 reverse, 0 neutral */
  gear: -1 | 0 | 1;
  /** Mean driven wheel angular velocity, rad/s, + = forward. */
  wheelOmega: number;
  /** Peak usable friction coefficient of the surface; limits regen on slippery roads. */
  grip: number;
  gravity: number;
  ambientC: number;
  headlights: boolean;
  wipers: 0 | 1 | 2;
  climate: boolean;
  /** 0..1 torque scale requested by traction control. */
  tractionLimit: number;
  /** 0..1 regen scale requested by ABS. */
  regenLimit: number;
  /** Insulated pack for other planets: ambient exchange is scaled down. */
  insulation: number;
  /** Petrol car: hold lower gears. */
  sport?: boolean;
}

export interface PowertrainOutput {
  /** Torque at the wheels from the motor (sum of both axles), Nm, + = forward. */
  wheelTorque: number;
  /** Friction brake force demand at the contact patches, N, >= 0. */
  frictionForce: number;
}

export interface EnergyLedger {
  batteryOut: number; // net terminal energy, J
  motorLoss: number;
  gearLoss: number;
  aux: number;
  wheelOut: number; // net mechanical energy to wheels
  regenIn: number; // energy that went back to the terminals
  traction: number; // terminal energy used for driving
  climate: number;
  thermal: number;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Battery + inverter + motor + gearbox + auxiliaries + thermal management. Pure, renderer independent. */
export class Powertrain implements Drivetrain {
  readonly battery = new Battery();
  motorTorque = 0;
  motorTempC = 30;
  motorPowerDC = 0;
  motorOmega = 0;
  auxPower = 0;
  climatePower = 0;
  thermalPower = 0;
  packHeaterW = 0;
  packCoolerW = 0;
  limp = false;
  empty = false;
  readonly ledger: EnergyLedger = { batteryOut: 0, motorLoss: 0, gearLoss: 0, aux: 0, wheelOut: 0, regenIn: 0, traction: 0, climate: 0, thermal: 0 };
  private cabinC = 20;
  private readonly out: PowertrainOutput = { wheelTorque: 0, frictionForce: 0 };

  reset(level = 1): void {
    this.battery.reset(level, 25);
    this.motorTorque = 0;
    this.motorTempC = 30;
    this.motorPowerDC = 0;
    this.cabinC = 20;
    this.limp = this.empty = false;
  }

  private auxiliaries(i: PowertrainInput, dt: number): number {
    const b = this.battery;
    if (b.soc <= 0) { this.climatePower = this.thermalPower = this.packHeaterW = this.packCoolerW = 0; return 0; }
    let p = AUX.electronics + AUX.screens;
    if (i.headlights) p += AUX.headlights;
    if (i.wipers) p += i.wipers === 2 ? AUX.wipersFast : AUX.wipersSlow;
    const saver = smooth(0.0, 0.05, b.soc);
    this.climatePower = 0;
    if (i.climate) {
      const ambient = clamp(i.ambientC, -60, 60); // cabin is insulated on other worlds
      const hold = AUX.climatePerDeg * Math.abs(ambient - AUX.climateComfortC);
      const pull = 260 * Math.abs(this.cabinC - AUX.climateComfortC);
      this.climatePower = Math.min(AUX.climateMax, hold + pull) * saver;
      const gain = this.climatePower - hold;
      this.cabinC += (Math.sign(AUX.climateComfortC - this.cabinC) * gain * dt) / 60e3;
    } else this.cabinC += ((i.ambientC - this.cabinC) * dt) / 900;
    this.packHeaterW = PACK.heatingPower * (1 - smooth(PACK.heatBelow - 4, PACK.heatBelow + 2, b.tempC)) * saver;
    this.packCoolerW = PACK.coolingPowerThermal * smooth(PACK.coolAbove, PACK.coolAbove + 8, Math.max(b.tempC, this.motorTempC - 50)) * saver;
    this.thermalPower = this.packHeaterW + this.packCoolerW / PACK.coolingCOP;
    return p + this.climatePower + this.thermalPower;
  }

  step(i: PowertrainInput, dt: number): PowertrainOutput {
    const b = this.battery, m = VEHICLE;
    const omega = clamp(i.wheelOmega * MOTOR.gear, -MAX_OMEGA * 1.2, MAX_OMEGA * 1.2);
    const speed = Math.abs(i.wheelOmega) * m.wheelRadius;
    this.motorOmega = omega;
    let aux = this.auxiliaries(i, dt);
    const g = MOTOR.gear;

    // --- Driver demand -> motor torque -------------------------------------------------------
    const dir = i.gear === 0 ? 0 : i.gear;
    const avail = maxTorque(omega);
    let drive = 0, regen = 0;
    if (dir !== 0) {
      const reverseLimit = dir < 0 ? 0.45 * (1 - smooth(7, 10, speed)) : 1;
      drive = dir * i.throttle * avail * i.tractionLimit * reverseLimit;
    }
    // Lift-off regen fades in as the throttle is released; the brake pedal adds more before friction.
    const lift = REGEN_DECEL[i.regenMode] * (1 - smooth(0, 0.12, i.throttle));
    const gripScale = Math.sqrt(i.gravity / 9.81);
    const pedalDecel = i.brake * (m.maxFrictionBrakeForce / m.mass) * gripScale;
    const brakeForce = (lift * gripScale * (i.gear === 0 ? 0 : 1) + pedalDecel) * m.mass;
    const fade = smooth(1.1, 2.6, speed); // regen disappears below ~8 km/h
    const gripLimit = 0.55 * i.grip * m.mass * i.gravity;
    const regenForceCap = Math.min(gripLimit, speed > 0.1 ? MOTOR.regenPower / speed : 0) * fade * i.regenLimit;
    const regenForce = Math.min(brakeForce, regenForceCap);
    const wheelSign = Math.sign(i.wheelOmega);
    if (regenForce > 0) {
      // At the shaft the gearbox loss helps to brake the car.
      regen = -wheelSign * Math.min(avail, (regenForce * m.wheelRadius * MOTOR.gearEfficiency) / g);
    }
    let torque = drive + regen;
    if (Math.abs(omega) >= MAX_OMEGA && torque * omega > 0) torque = 0;

    // --- Electrical limits -------------------------------------------------------------------
    const outMax = Math.max(0, b.dischargeLimit - aux);
    const inMax = b.chargeLimit + aux;
    if (b.soc <= 0) torque = 0;
    else torque = limitTorqueByPower(torque, omega, outMax, inMax);
    const hot = 1 - 0.7 * smooth(140, 165, this.motorTempC);
    torque *= hot;
    const active = Math.abs(torque) > 1e-6 || Math.abs(omega) > 0.5;
    const loss = active ? motorLoss(torque, omega) : 0;
    let motorDC = torque * omega + loss;
    if (b.soc <= 0) { motorDC = 0; torque = 0; }

    // --- Battery ----------------------------------------------------------------------------
    // If spinning losses alone exceed what a nearly empty pack can give, shed them.
    const res = b.step(motorDC + aux, dt);
    const delivered = res.power;
    const short = motorDC + aux - delivered;
    if (short > 1e-6) {
      // The pack could not supply everything: cut auxiliaries first, then torque.
      const cutAux = Math.min(aux, short);
      aux -= cutAux;
      const rest = short - cutAux;
      if (rest > 0) {
        motorDC -= rest;
        torque = limitTorqueByPower(torque, omega, Math.max(0, motorDC), Infinity);
      }
    }
    if (short < -1e-6) motorDC -= short; // could not absorb everything: dissipated in the motor windings
    this.motorTorque = torque;
    this.motorPowerDC = motorDC;
    this.auxPower = aux;

    // --- Gearbox ----------------------------------------------------------------------------
    const dragT = MOTOR.gearDragTorque * clamp(omega / 5, -1, 1);
    const driving = torque * omega > 0;
    const shaft = driving ? torque * MOTOR.gearEfficiency : torque / MOTOR.gearEfficiency;
    const wheelTorque = (Math.abs(omega) < 1e-9 ? torque * MOTOR.gearEfficiency : shaft) * g - dragT * g;
    const pMech = torque * omega;
    const pWheel = wheelTorque * (omega / g);

    // --- Thermal ----------------------------------------------------------------------------
    const motorHeat = Math.max(0, motorDC - pMech);
    this.motorTempC += ((motorHeat - (12 + speed * 3.2) * (this.motorTempC - Math.max(i.ambientC, -30)) * (0.25 + 0.75 * i.insulation)) * dt) / 62e3;
    b.thermal(res.heat, i.ambientC * i.insulation + 15 * (1 - i.insulation), this.packHeaterW * 0.95 - this.packCoolerW, dt);

    // --- Bookkeeping ------------------------------------------------------------------------
    const l = this.ledger;
    l.batteryOut += delivered * dt;
    l.motorLoss += motorHeat * dt;
    l.gearLoss += (pMech - pWheel) * dt;
    l.aux += aux * dt;
    l.climate += Math.min(aux, this.climatePower) * dt;
    l.thermal += Math.min(aux, this.thermalPower) * dt;
    l.wheelOut += pWheel * dt;
    if (delivered < 0) l.regenIn -= delivered * dt;
    if (motorDC > 0) l.traction += motorDC * dt;

    this.limp = b.soc < 0.05;
    this.empty = b.soc <= 0.0005 || (b.soc < 0.004 && b.dischargeLimit < 2500);

    const motorBrake = Math.max(0, -wheelTorque * wheelSign) / m.wheelRadius;
    this.out.wheelTorque = wheelTorque;
    // Regen serves the lift-off demand first, whatever is left over covers the pedal; friction does the rest.
    const pedal = pedalDecel * m.mass;
    const liftPart = lift * gripScale * m.mass;
    this.out.frictionForce = Math.max(0, pedal - Math.max(0, motorBrake - liftPart));
    if (i.regenMode === 'one-pedal' && i.throttle < 0.02 && speed < 2.6) this.out.frictionForce += liftPart * (1 - fade);
    return this.out;
  }

  /** Electrical power at the terminals right now (W, + = discharge). */
  get batteryPower(): number { return this.battery.voltage * this.battery.current; }
  get sourcePower(): number { return this.batteryPower; }
  get level(): number { return this.battery.soc; }
  get shaftTorque(): number { return this.motorTorque; }
  get shaftOmega(): number { return this.motorOmega; }
  readonly reflectedInertia = MOTOR.rotorInertia * MOTOR.gear ** 2;
}
