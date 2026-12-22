import { BIOMES, PLANET_IDS, type Biome, type PlanetId } from '../config/planets';
import { CAR_IDS, type CarId } from '../config/cars';
import { REGEN_MODES, type RegenMode } from '../config/vehicle';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export interface Settings {
  seed: number; planet: PlanetId; biome: Biome; roadWidth: number; curviness: number; hilliness: number; density: number; traffic: boolean;
  quality: Quality; dynamicResolution: boolean; kmh: boolean; volume: number; music: number; muted: boolean; camera: number; regen: RegenMode;
  car: CarId; sport: boolean; paint: string; paintR6: string; cruise: number; dayCycle: boolean; seasonCycle: boolean; autoWeather: boolean; climate: boolean; mouseSteer: boolean; fov: number; energyPanel: boolean;
}
export const DEFAULTS: Settings = {
  seed: 0, planet: 'earth', biome: 'auto', roadWidth: 7.4, curviness: 1, hilliness: 1, density: 1, traffic: false, quality: 'high', dynamicResolution: true, kmh: true,
  volume: 0.8, music: 0.35, muted: false, camera: 1, regen: 'low', car: 'r6', sport: false, paint: '#1d5b78', paintR6: '#4d5a61', cruise: 90, dayCycle: true, seasonCycle: false, autoWeather: false, climate: true, mouseSteer: false, fov: 62, energyPanel: false,
};
const KEY = 'endless-volt';
export function loadSettings(): Settings {
  const s: Settings = { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) if (typeof raw[k] === typeof DEFAULTS[k]) (s as unknown as Record<string, unknown>)[k] = raw[k];
  } catch { /* corrupted storage falls back to defaults */ }
  if (!PLANET_IDS.includes(s.planet)) s.planet = 'earth';
  if (!BIOMES.includes(s.biome)) s.biome = 'auto';
  if (!CAR_IDS.includes(s.car)) s.car = 'r6';
  if (!REGEN_MODES.includes(s.regen)) s.regen = 'low';
  if (!(s.quality in PRESETS)) s.quality = 'high';
  const q = new URLSearchParams(location.search), num = (k: string, a: number, b: number) => { const v = q.get(k); if (v === null) return undefined; const n = Number(v); return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : undefined; };
  s.seed = Math.floor(num('seed', 1, 2 ** 31 - 1) ?? (s.seed || 1 + Math.floor(Math.random() * 999999)));
  const pl = q.get('planet'); if (pl && PLANET_IDS.includes(pl as PlanetId)) s.planet = pl as PlanetId;
  const bi = q.get('biome'); if (bi && BIOMES.includes(bi as Biome)) s.biome = bi as Biome;
  s.curviness = num('curves', 0, 2) ?? s.curviness; s.hilliness = num('hills', 0, 2) ?? s.hilliness; s.roadWidth = num('width', 6, 11) ?? s.roadWidth;
  const cq = q.get('car'); if (cq && CAR_IDS.includes(cq as CarId)) s.car = cq as CarId;
  const ql = q.get('quality'); if (ql && ql in PRESETS) s.quality = ql as Quality;
  return s;
}
export function saveSettings(s: Settings): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage may be blocked */ } }
/** The link reproduces the road exactly. */
export function shareUrl(s: Settings): string {
  const u = new URL(location.href); u.search = '';
  u.searchParams.set('seed', String(s.seed)); if (s.planet !== 'earth') u.searchParams.set('planet', s.planet); if (s.biome !== 'auto') u.searchParams.set('biome', s.biome);
  if (s.curviness !== 1) u.searchParams.set('curves', String(s.curviness)); if (s.hilliness !== 1) u.searchParams.set('hills', String(s.hilliness)); if (s.roadWidth !== 7.4) u.searchParams.set('width', String(s.roadWidth));
  return u.toString();
}

export interface Preset {
  scale: number; samples: number; terrain: number; split: number; road: number; trees: number; lod0: number; lod1: number; grass: number; grassDensity: number; far: number;
  /** cascade map size and the reach of the three cascades in metres */
  shadow: number; cascades: [number, number, number]; ssr: boolean; ssrFull: boolean; under: number; probe: number; probeFaces: number; ao: number; blur: number; leaves: number; fall: number; clouds: number; shafts: number; envEvery: number; mirrors: boolean; maxPixels: number;
}
export const PRESETS: Record<Quality, Preset> = {
  low: { scale: 0.7, samples: 0, terrain: 3200, split: 0.85, road: 1300, trees: 900, lod0: 24, lod1: 80, grass: 0, grassDensity: 0, far: 0.55, shadow: 1024, cascades: [12, 45, 130], ssr: false, ssrFull: false, under: 34, probe: 64, probeFaces: 0, ao: 0, blur: 0, leaves: 120, fall: 1500, clouds: 768, shafts: 0, envEvery: 180, mirrors: false, maxPixels: 1280 * 720 },
  medium: { scale: 0.85, samples: 2, terrain: 4600, split: 1.0, road: 1700, trees: 1250, lod0: 36, lod1: 125, grass: 48, grassDensity: 0.55, far: 0.8, shadow: 1536, cascades: [12, 50, 170], ssr: true, ssrFull: false, under: 52, probe: 64, probeFaces: 0.25, ao: 0.8, blur: 0.6, leaves: 260, fall: 3000, clouds: 1024, shafts: 0.6, envEvery: 90, mirrors: false, maxPixels: 1920 * 1080 },
  high: { scale: 1, samples: 4, terrain: 6000, split: 1.15, road: 2200, trees: 1600, lod0: 40, lod1: 150, grass: 74, grassDensity: 0.9, far: 1, shadow: 1536, cascades: [12, 50, 180], ssr: true, ssrFull: false, under: 60, probe: 128, probeFaces: 0.34, ao: 0.9, blur: 0.9, leaves: 520, fall: 5200, clouds: 1536, shafts: 1, envEvery: 60, mirrors: true, maxPixels: 2560 * 1440 },
  ultra: { scale: 1, samples: 4, terrain: 8000, split: 1.4, road: 2800, trees: 2300, lod0: 85, lod1: 290, grass: 105, grassDensity: 1, far: 1.35, shadow: 3072, cascades: [12, 60, 260], ssr: true, ssrFull: true, under: 112, probe: 192, probeFaces: 0.5, ao: 1, blur: 1, leaves: 1100, fall: 9000, clouds: 2048, shafts: 1, envEvery: 40, mirrors: true, maxPixels: 3840 * 2160 },
};
