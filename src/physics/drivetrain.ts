import type { EnergyLedger, PowertrainInput, PowertrainOutput } from './powertrain';

/** What the vehicle and the game need from any source of drive, battery or petrol. */
export interface Drivetrain {
  readonly ledger: EnergyLedger;
  readonly limp: boolean;
  readonly empty: boolean;
  /** 0..1, charge or fuel */
  readonly level: number;
  /** Power drawn from battery or tank, W. */
  readonly sourcePower: number;
  readonly shaftTorque: number;
  readonly shaftOmega: number;
  /** Rotating inertia of the drive unit as felt at all driven wheels together, kg m^2. */
  readonly reflectedInertia: number;
  step(i: PowertrainInput, dt: number): PowertrainOutput;
  reset(level?: number): void;
}
