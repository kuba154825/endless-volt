import { PACK } from '../config/vehicle';

/** NMC cell open-circuit voltage against state of charge. */
const OCV_SOC = [0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const OCV_V = [3.0, 3.18, 3.33, 3.45, 3.55, 3.61, 3.655, 3.71, 3.79, 3.88, 3.98, 4.08, 4.185];

export function lerpTable(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]!) return ys[0]!;
  for (let i = 1; i < xs.length; i++) {
    const x1 = xs[i]!;
    if (x <= x1) {
      const x0 = xs[i - 1]!;
      return ys[i - 1]! + ((ys[i]! - ys[i - 1]!) * (x - x0)) / (x1 - x0);
    }
  }
  return ys[ys.length - 1]!;
}
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const CAPACITY_C = PACK.parallel * PACK.cellAh * 3600;
export const cellOcv = (soc: number) => lerpTable(OCV_SOC, OCV_V, soc);

/** Total chemical energy (J) stored between empty and `soc`, by integrating OCV over charge. */
export function storedEnergy(soc: number): number {
  let e = 0;
  const x = clamp(soc, 0, 1);
  for (let i = 1; i < OCV_SOC.length; i++) {
    const a = OCV_SOC[i - 1]!, b = Math.min(OCV_SOC[i]!, x);
    if (b <= a) break;
    e += ((cellOcv(a) + cellOcv(b)) / 2) * (b - a);
  }
  return e * PACK.series * CAPACITY_C;
}
export const NOMINAL_ENERGY = storedEnergy(1);

export interface BatteryStep {
  /** Terminal power actually delivered (+) or absorbed (-), W. */
  power: number;
  current: number;
  voltage: number;
  heat: number;
}

/**
 * Pack-level Thevenin model: OCV(SoC) - R0(SoC,T)·I - V1 - V2.
 * SoC changes only through coulomb counting.
 */
export class Battery {
  soc: number;
  tempC: number;
  v1 = 0;
  v2 = 0;
  current = 0;
  voltage: number;
  /** Integrated losses inside the pack (J). */
  lossJ = 0;
  outJ = 0;
  inJ = 0;

  constructor(soc = 1, tempC = 25) {
    this.soc = soc;
    this.tempC = tempC;
    this.voltage = this.ocv;
  }

  reset(soc = 1, tempC = 25): void {
    this.soc = soc;
    this.tempC = tempC;
    this.v1 = this.v2 = this.current = 0;
    this.voltage = this.ocv;
  }

  get ocv(): number { return cellOcv(this.soc) * PACK.series; }

  private resistanceFactor(): number {
    const t = clamp(this.tempC, -40, 70);
    const cold = Math.exp(clamp((25 - t) * 0.027, -0.45, 1.7));
    const low = 1 + 0.9 * Math.exp(-this.soc / 0.07) + 0.12 * smooth(0.85, 1, this.soc);
    return cold * low;
  }
  get resistance(): number { return PACK.r0 * this.resistanceFactor(); }

  /** Energy held in the RC over-potential; needed for exact energy bookkeeping. */
  get polarisationEnergy(): number {
    const f = this.resistanceFactor();
    return (0.5 * PACK.tau1 * this.v1 ** 2) / (PACK.r1 * f) + (0.5 * PACK.tau2 * this.v2 ** 2) / (PACK.r2 * f);
  }

  /** Discharge power the BMS allows right now (W, >= 0). */
  get dischargeLimit(): number {
    if (this.soc <= 0) return 0;
    const voc = this.ocv - this.v1 - this.v2;
    const r = this.resistance;
    const vmin = PACK.cellVmin * PACK.series;
    const byVoltage = voc > vmin ? (vmin * (voc - vmin)) / r : 0;
    const byPhysics = (voc * voc) / (4 * r) * 0.98;
    const socFade = 0.12 * smooth(0, 0.008, this.soc) + 0.88 * smooth(0.008, 0.12, this.soc);
    const cold = 0.35 + 0.65 * smooth(-20, 12, this.tempC);
    const hot = 1 - 0.85 * smooth(48, 60, this.tempC);
    return Math.max(0, Math.min(byVoltage, byPhysics, PACK.maxDischargePower * socFade * cold * hot));
  }

  /** Charge power the BMS accepts right now (W, >= 0). */
  get chargeLimit(): number {
    const voc = this.ocv - this.v1 - this.v2;
    const vmax = PACK.cellVmax * PACK.series;
    const byVoltage = vmax > voc ? (vmax * (vmax - voc)) / this.resistance : 0;
    const socFade = 1 - smooth(0.9, 1, this.soc);
    const cold = smooth(-12, 14, this.tempC);
    const hot = 1 - 0.9 * smooth(46, 58, this.tempC);
    return Math.max(0, Math.min(byVoltage, PACK.maxChargePower * socFade * cold * hot));
  }

  /**
   * Advance by dt with terminal power request P (W, + = discharge).
   * I = (Voc - sqrt(Voc² - 4RP)) / 2R with Voc including the RC voltages.
   */
  step(requested: number, dt: number): BatteryStep {
    const r = this.resistance;
    const f = r / PACK.r0;
    const ocv = this.ocv;
    const voc = ocv - this.v1 - this.v2;
    let P = Number.isFinite(requested) ? requested : 0;
    if (this.soc <= 0 && P > 0) P = 0;
    const pMax = (voc * voc) / (4 * r);
    if (P > pMax) P = pMax; // the physical maximum-power point
    let I = (voc - Math.sqrt(Math.max(0, voc * voc - 4 * r * P))) / (2 * r);
    // Never move more charge than the cells can give or take in this step.
    I = clamp(I, (-(1 - this.soc) * CAPACITY_C) / dt, (this.soc * CAPACITY_C) / dt);
    const V = voc - I * r;
    const power = V * I;

    const r1 = PACK.r1 * f, r2 = PACK.r2 * f;
    const heat = I * I * r + (this.v1 * this.v1) / r1 + (this.v2 * this.v2) / r2;
    const a1 = Math.exp(-dt / PACK.tau1), a2 = Math.exp(-dt / PACK.tau2);
    this.v1 = this.v1 * a1 + I * r1 * (1 - a1);
    this.v2 = this.v2 * a2 + I * r2 * (1 - a2);
    this.soc = clamp(this.soc - (I * dt) / CAPACITY_C, 0, 1);
    this.current = I;
    this.voltage = V;
    this.lossJ += heat * dt;
    if (power > 0) this.outJ += power * dt; else this.inJ -= power * dt;
    return { power, current: I, voltage: V, heat };
  }

  thermal(heatW: number, ambientC: number, activeW: number, dt: number): void {
    this.tempC += ((heatW + activeW - PACK.ambientUA * (this.tempC - ambientC)) * dt) / PACK.heatCapacity;
  }
}
