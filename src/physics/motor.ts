import { MOTOR } from '../config/vehicle';

export const RPM = 30 / Math.PI;
export const BASE_OMEGA = MOTOR.peakPower / MOTOR.peakTorque; // rad/s, corner speed
const FW_OMEGA = MOTOR.fieldWeakeningRpm / RPM;
export const MAX_OMEGA = MOTOR.maxRpm / RPM;

/** Mechanical envelope: constant torque, then constant power, then field weakening. */
export function maxTorque(omega: number): number {
  const w = Math.abs(omega);
  if (w <= BASE_OMEGA) return MOTOR.peakTorque;
  if (w >= MAX_OMEGA) return 0;
  let p: number = MOTOR.peakPower;
  if (w > FW_OMEGA) p *= FW_OMEGA / w;
  const limiter = Math.min(1, (MAX_OMEGA - w) / (MAX_OMEGA * 0.03));
  return (p / w) * limiter;
}

/** Copper, iron, windage and inverter losses (W). Always positive: this *is* the efficiency map. */
export function motorLoss(torque: number, omega: number): number {
  const t = Math.abs(torque), w = Math.abs(omega);
  const fw = Math.max(0, w / FW_OMEGA - 1);
  const copper = 0.12 * t * t * (1 + 0.9 * fw * fw);
  const iron = 0.62 * w + 0.00052 * w * w;
  const windage = 1.1e-7 * w * w * w;
  const inverter = MOTOR.inverterFixedLoss * Math.min(1, w / 20 + t / 10) + 8 * t + 0.012 * t * w;
  // Generating at light load needs extra rotor flux current, so recovery is a little worse than driving.
  const generating = torque * omega < 0 ? 0.075 * t * w : 0;
  return copper + iron + windage + inverter + generating;
}

export function motorEfficiency(torque: number, omega: number): number {
  const mech = Math.abs(torque * omega);
  return mech <= 0 ? 0 : mech / (mech + motorLoss(torque, omega));
}

/** DC power for a given shaft torque and speed (+ = drawn from the battery). */
export const motorElectric = (torque: number, omega: number) => torque * omega + motorLoss(torque, omega);

/** Largest |torque| with the same sign as `torque` whose DC power stays within the limits. */
export function limitTorqueByPower(torque: number, omega: number, maxOut: number, maxIn: number): number {
  const p = motorElectric(torque, omega);
  if (p <= maxOut && p >= -maxIn) return torque;
  let lo = 0, hi = 1;
  for (let i = 0; i < 18; i++) {
    const m = (lo + hi) / 2;
    const q = motorElectric(torque * m, omega);
    if (q <= maxOut && q >= -maxIn) lo = m; else hi = m;
  }
  return torque * lo;
}
