import { VEHICLE } from './vehicle';

/** Everything the rigid body needs to know about a car. SI units. */
export interface Chassis {
  mass: number; cdA: number; crr: number; wheelRadius: number; wheelInertia: number; wheelbase: number; cgToFront: number; track: number; cgHeight: number;
  inertia: { pitch: number; yaw: number; roll: number };
  frontDriveShare: number; frictionFrontShare: number; maxFrictionBrakeForce: number; liftCoefficientArea: number;
  /** tyre compound relative to the standard road tyre */
  grip: number;
  /** ride frequency on Earth, Hz */
  rideFrequency: number;
}
export type CarId = 'r6' | 'volt';
export interface CarSpec {
  id: CarId; name: string; petrol: boolean; asset: string; chassis: Chassis;
  /** driver's eye and bonnet camera, metres from the ground point below the centre of gravity (x right, y up, z back) */
  eye: readonly [number, number, number]; hood: readonly [number, number, number]; chase: number;
  lamp: readonly [number, number, number];
  /** collision box: nose, tail, half width */
  front: number; rear: number; half: number;
  /** the steering wheel is a full circle */
  roundWheel: boolean; paints: readonly string[];
}

const COUPE: Chassis = {
  mass: 1520, cdA: 0.6, crr: 0.0105, wheelRadius: 0.34, wheelInertia: 1.35, wheelbase: 2.48, cgToFront: 1.285, track: 1.62, cgHeight: 0.43,
  inertia: { pitch: 1950, yaw: 2150, roll: 520 }, frontDriveShare: 0.3, frictionFrontShare: 0.6, maxFrictionBrakeForce: 18500, liftCoefficientArea: -0.12, grip: 1.07, rideFrequency: 1.65,
};

export const CARS: Record<CarId, CarSpec> = {
  r6: {
    id: 'r6', name: 'Halden R6', petrol: true, asset: 'r6_lod0', chassis: COUPE, eye: [-0.345, 1.0, 0.235], hood: [0, 0.99, -0.78], chase: 5.6, lamp: [0.62, 0.6, -1.86],
    front: 2.16, rear: 2.24, half: 0.95, roundWheel: true, paints: ['#4d5a61', '#7a1f22', '#c9ccca', '#1b2023', '#b9581a', '#24452f', '#d9c9a0', '#1d3f6b'],
  },
  volt: {
    id: 'volt', name: 'Volt GT', petrol: false, asset: 'car_lod0', chassis: { ...VEHICLE, grip: 1, rideFrequency: 1.45 }, eye: [-0.37, 1.035, 0.235], hood: [0, 1.0, -1.18], chase: 6.4, lamp: [0.68, 0.62, -2.05],
    front: 2.4, rear: 2.35, half: 0.94, roundWheel: false, paints: ['#1d5b78', '#7a1f22', '#c9ccca', '#22282b', '#c56a1c', '#2f5a3c', '#e3d9c2', '#4b3a74'],
  },
};
export const CAR_IDS = Object.keys(CARS) as CarId[];

/** 3.0 litre twin-turbo flat six and its seven-speed dual-clutch gearbox. */
export const ENGINE = {
  idle: 850, redline: 7400, limiter: 7700,
  /** full-load torque at the crank, rpm -> Nm */
  torque: [[600, 170], [1000, 250], [1500, 370], [2000, 460], [2300, 490], [5200, 490], [5800, 468], [6500, 442], [7000, 408], [7700, 340]] as readonly (readonly [number, number])[],
  /** friction and pumping torque: base + slope * rpm, Nm */
  frictionBase: 48, frictionSlope: 0.0095,
  /** indicated efficiency (slope of the Willans line) */
  efficiency: 0.385,
  inertia: 0.13, turboTau: 0.16,
  tankLitres: 62, joulesPerLitre: 34.2e6,
  gears: [3.91, 2.29, 1.65, 1.3, 1.08, 0.88, 0.62], final: 3.44, reverse: 3.55, gearEfficiency: 0.955,
  clutchCapacity: 720, alternatorEfficiency: 0.62,
} as const;
