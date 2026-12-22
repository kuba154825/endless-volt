import type { SurfaceType } from '../physics/surface';

export type PlanetId = 'earth' | 'mars' | 'moon' | 'titan' | 'nyx';
export interface Planet {
  id: PlanetId;
  name: string;
  gravity: number;
  airDensity: number;
  /** mean surface temperature shown and used for heating load, degC */
  tempC: number;
  gripScale: number;
  insulation: number; // 1 = normal ambient exchange, 0 = isolated pack
  offroad: SurfaceType;
  roadSurface: SurfaceType;
  /** scattering: rayleigh and mie coefficients relative to Earth and their tint */
  rayleigh: [number, number, number];
  mie: number;
  mieColor: [number, number, number];
  mieG: number;
  atmosphere: number; // 0 = none
  haze: number; // base fog density multiplier
  sunColor: [number, number, number];
  sunIntensity: number;
  sunSize: number;
  dayLengthS: number;
  weather: readonly Weather[];
  seasons: boolean;
}
export type Weather = 'clear' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'storm' | 'snow' | 'blizzard' | 'dust';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export const PLANETS: Record<PlanetId, Planet> = {
  earth: {
    id: 'earth', name: 'Earth', gravity: 9.81, airDensity: 1.225, tempC: 18, gripScale: 1, insulation: 1, offroad: 'grass', roadSurface: 'dry',
    rayleigh: [5.8e-6, 13.5e-6, 33.1e-6], mie: 4e-6, mieColor: [1, 1, 1], mieG: 0.78, atmosphere: 1, haze: 1,
    sunColor: [1, 0.98, 0.95], sunIntensity: 20, sunSize: 0.0047, dayLengthS: 1200,
    weather: ['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'storm', 'snow', 'blizzard'], seasons: true,
  },
  mars: {
    id: 'mars', name: 'Mars', gravity: 3.71, airDensity: 0.02, tempC: -58, gripScale: 1.45, insulation: 0.05, offroad: 'regolith', roadSurface: 'dry',
    // Dust scatters red broadly and leaves blue in the forward peak around the sun
    rayleigh: [6e-6, 3.6e-6, 1.7e-6], mie: 11e-6, mieColor: [0.86, 0.9, 1.0], mieG: 0.72, atmosphere: 1, haze: 1.6,
    sunColor: [1, 0.95, 0.9], sunIntensity: 13, sunSize: 0.0031, dayLengthS: 1230,
    weather: ['clear', 'dust'], seasons: false,
  },
  moon: {
    id: 'moon', name: 'Moon', gravity: 1.62, airDensity: 0, tempC: -20, gripScale: 2.0, insulation: 0, offroad: 'regolith', roadSurface: 'dry',
    rayleigh: [0, 0, 0], mie: 0, mieColor: [1, 1, 1], mieG: 0.7, atmosphere: 0, haze: 0,
    sunColor: [1, 0.99, 0.97], sunIntensity: 21, sunSize: 0.0047, dayLengthS: 2400,
    weather: ['clear'], seasons: false,
  },
  titan: {
    id: 'titan', name: 'Titan', gravity: 1.35, airDensity: 5.4, tempC: -179, gripScale: 2.3, insulation: 0, offroad: 'regolith', roadSurface: 'dry',
    rayleigh: [13e-6, 7.4e-6, 1.7e-6], mie: 22e-6, mieColor: [1, 0.72, 0.34], mieG: 0.55, atmosphere: 1, haze: 4.2,
    sunColor: [1, 0.85, 0.6], sunIntensity: 13, sunSize: 0.003, dayLengthS: 1500,
    weather: ['clear', 'cloudy', 'drizzle', 'rain'], seasons: false,
  },
  nyx: {
    id: 'nyx', name: 'Nyx', gravity: 6.4, airDensity: 0.82, tempC: 11, gripScale: 1.15, insulation: 0.6, offroad: 'grass', roadSurface: 'dry',
    rayleigh: [16e-6, 7e-6, 27e-6], mie: 5e-6, mieColor: [0.7, 1, 0.95], mieG: 0.7, atmosphere: 1, haze: 1.3,
    sunColor: [0.95, 0.85, 1], sunIntensity: 17, sunSize: 0.006, dayLengthS: 1300,
    weather: ['clear', 'cloudy', 'fog', 'drizzle', 'rain'], seasons: false,
  },
};
export const PLANET_IDS = Object.keys(PLANETS) as PlanetId[];

export type Biome = 'auto' | 'meadow' | 'forest' | 'alpine' | 'highland' | 'desert';
export const BIOMES: readonly Biome[] = ['auto', 'meadow', 'forest', 'alpine', 'highland', 'desert'];

export interface WorldParams {
  seed: number;
  planet: PlanetId;
  biome: Biome;
  roadWidth: number;
  curviness: number;
  hilliness: number;
  density: number;
}
