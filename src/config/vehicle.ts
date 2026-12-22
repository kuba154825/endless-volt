/** Single source of truth for every physical constant of the car. SI units unless noted. */
export const DT = 1 / 120;
export const AMBIENT_REF_C = 20;

export const VEHICLE = {
  mass: 1800,
  cdA: 0.54,
  crr: 0.01,
  wheelRadius: 0.34,
  wheelInertia: 1.3, // per wheel incl. tyre and disc, kg m^2
  wheelbase: 2.95,
  cgToFront: 1.5,
  track: 1.64,
  cgHeight: 0.46,
  inertia: { pitch: 2700, yaw: 3000, roll: 720 },
  frontDriveShare: 0.4,
  regenFrontShare: 0.55,
  frictionFrontShare: 0.63,
  maxFrictionBrakeForce: 19500, // N at the contact patches, dry-road capable
  liftCoefficientArea: -0.06, // slight downforce, m^2
} as const;

export const MOTOR = {
  peakPower: 220e3,
  peakTorque: 400,
  maxRpm: 16000,
  /** Above this motor speed field weakening also reduces the available power. */
  fieldWeakeningRpm: 10900,
  gear: 9,
  gearEfficiency: 0.98,
  gearDragTorque: 0.9, // Nm at the motor shaft, churning
  inverterFixedLoss: 90, // W while active
  rotorInertia: 0.045,
  regenPower: 70e3,
} as const;

export const PACK = {
  series: 96,
  parallel: 46,
  cellAh: 5,
  /** 25 degC, mid SoC pack DC resistance: this is the fast ohmic part. */
  r0: 0.052,
  r1: 0.014, tau1: 8,
  r2: 0.018, tau2: 120,
  heatCapacity: 430e3, // J/K for ~470 kg of pack
  ambientUA: 12, // W/K
  coolingPowerThermal: 6000,
  coolingCOP: 3,
  heatingPower: 4500,
  cellVmax: 4.2,
  cellVmin: 2.85,
  maxDischargePower: 262e3,
  maxChargePower: 90e3,
  coolAbove: 34,
  heatBelow: 6,
} as const;

export const AUX = {
  electronics: 170, // computers, pumps, screens
  screens: 45,
  headlights: 110,
  wipersSlow: 35,
  wipersFast: 70,
  climateMax: 3200,
  climatePerDeg: 38,
  climateComfortC: 21,
} as const;

export type RegenMode = 'off' | 'low' | 'high' | 'one-pedal';
export const REGEN_MODES: readonly RegenMode[] = ['off', 'low', 'high', 'one-pedal'];
/** Lift-off deceleration requested in m/s^2. */
export const REGEN_DECEL: Record<RegenMode, number> = { off: 0, low: 0.6, high: 1.5, 'one-pedal': 2.3 };
