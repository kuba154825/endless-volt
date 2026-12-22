import type { WorldParams } from '../config/planets';
import { clamp, fbm, hash2, lerp, noise2, rand2, ridged, smooth } from './noise';

/** Biome weights: 0 meadow, 1 forest, 2 alpine, 3 highland, 4 desert. */
export interface BiomeMix { w: number[] }
const ORDER = ['meadow', 'forest', 'alpine', 'highland', 'desert'] as const;
/** 12 of 20 cells are forest: about 60 % of the drive, the rest is shared by the open biomes. */
const SEQ = [1, 1, 2, 1, 1, 0, 1, 3, 1, 1, 4, 1, 0, 1, 2, 1, 3, 1, 0, 1];
const STARTS = [0, 3, 8]; // always begin among trees
const CELL = 5200;
const mix: BiomeMix = { w: [1, 0, 0, 0, 0] };

export function biomeAt(p: WorldParams, x: number, z: number): BiomeMix {
  const w = mix.w;
  w[0] = w[1] = w[2] = w[3] = w[4] = 0;
  if (p.planet !== 'earth') { w[0] = 1; return mix; }
  const fixed = ORDER.indexOf(p.biome as (typeof ORDER)[number]);
  if (fixed >= 0) { w[fixed] = 1; return mix; }
  const u = -z / CELL + 0.16 * noise2(x / 2600, z / 2600, p.seed + 77) + 0.35;
  const c = Math.floor(u), f = u - c;
  const pick = (i: number) => SEQ[(((i + STARTS[hash2(1, 2, p.seed) % 3]!) % 20) + 20) % 20]!;
  const t = smooth(0.72, 1, f);
  w[pick(c)]! += 1 - t; w[pick(c + 1)]! += t;
  return mix;
}

/** Low-frequency landform the road tries to follow. */
export function macroHeight(p: WorldParams, x: number, z: number): number {
  const S = p.seed, H = p.hilliness;
  switch (p.planet) {
    case 'earth': {
      const w = biomeAt(p, x, z).w;
      const amp = 16 * w[0]! + 30 * w[1]! + 66 * w[2]! + 44 * w[3]! + 14 * w[4]!;
      return H * amp * (fbm(x / 1500, z / 1500, 2, S + 1) + 0.32 * noise2(x / 420, z / 420, S + 4));
    }
    case 'mars': return H * 26 * (fbm(x / 1700, z / 1700, 2, S + 1) + 0.3 * noise2(x / 500, z / 500, S + 4));
    case 'moon': return H * 20 * (fbm(x / 1300, z / 1300, 2, S + 1) + 0.35 * noise2(x / 380, z / 380, S + 4));
    case 'titan': return H * 15 * (fbm(x / 1400, z / 1400, 2, S + 1) + 0.35 * noise2(x / 420, z / 420, S + 4));
    case 'nyx': return H * 30 * (fbm(x / 1300, z / 1300, 2, S + 1) + 0.35 * noise2(x / 400, z / 400, S + 4));
  }
}

function crater(x: number, z: number, cell: number, seed: number, fill: number): number {
  const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
  let h = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const a = cx + i, b = cz + j;
    if (rand2(a, b, seed) > fill) continue;
    const r = cell * (0.16 + 0.3 * rand2(a, b, seed + 1) ** 2);
    const px = (a + 0.25 + 0.5 * rand2(a, b, seed + 2)) * cell, pz = (b + 0.25 + 0.5 * rand2(a, b, seed + 3)) * cell;
    const d = Math.hypot(x - px, z - pz) / r;
    if (d > 2.1) continue;
    const bowl = d < 1 ? -0.2 * (1 - d * d) * r : 0;
    const rim = 0.055 * r * Math.exp(-((d - 1) ** 2) / (d < 1 ? 0.03 : 0.16));
    h += bowl + rim * (1 - smooth(1.6, 2.1, d));
  }
  return h;
}

/**
 * Full natural terrain. `D` is the distance to a low-passed version of the road,
 * so mountains rise away from the road and the road runs through valleys.
 */
export function naturalHeight(p: WorldParams, x: number, z: number, D: number, detail: boolean): number {
  const S = p.seed, H = p.hilliness;
  let h = macroHeight(p, x, z);
  const open = 0.25 + 0.75 * smooth(20, 320, D);
  switch (p.planet) {
    case 'earth': {
      const w = biomeAt(p, x, z).w;
      const [me, fo, al, hi, de] = [w[0]!, w[1]!, w[2]!, w[3]!, w[4]!];
      const roll = 13 * me + 22 * fo + 22 * al + 26 * hi + 9 * de;
      h += H * open * roll * fbm(x / 430, z / 430, 3, S + 9);
      const far = smooth(140, 1500, D);
      if (al > 0.001) h += al * H * (620 * far * ridged(x / 2700, z / 2700, 6, S + 21) + 50 * smooth(60, 420, D) * ridged(x / 640, z / 640, 4, S + 23));
      if (hi > 0.001) h += hi * H * 260 * smooth(200, 2100, D) * (0.35 + fbm(x / 1900, z / 1900, 5, S + 31));
      if (fo > 0.001) h += fo * H * (150 * smooth(160, 1500, D) * (0.4 + fbm(x / 1700, z / 1700, 4, S + 35)) + 760 * smooth(1300, 4200, D) * ridged(x / 3100, z / 3100, 6, S + 25) + 16 * smooth(9, 60, D) * (0.5 + noise2(x / 120, z / 120, S + 26)));
      if (me > 0.001) h += me * H * 110 * smooth(300, 2600, D) * (0.4 + fbm(x / 1900, z / 1900, 4, S + 37));
      if (de > 0.001) {
        const m = fbm(x / 900, z / 900, 4, S + 41) * 0.5 + 0.5;
        const mesa = smooth(0.56, 0.6, m) * 62 + smooth(0.66, 0.7, m) * 48;
        h += de * H * (smooth(110, 330, D) * mesa + 5 * open * Math.abs(noise2(x / 95 + 2 * noise2(x / 300, z / 300, S), z / 210, S + 44)));
      }
      break;
    }
    case 'mars': {
      const m = fbm(x / 1100, z / 1100, 5, S + 51) * 0.5 + 0.5;
      const wall = smooth(110, 700, D);
      const raw = wall * (240 * m + 60 * smooth(0.5, 0.56, m));
      // horizontal strata
      const st = 17, q = raw / st, f = q - Math.floor(q);
      h += H * lerp(raw, (Math.floor(q) + smooth(0.55, 0.95, f)) * st, 0.72 * smooth(8, 40, raw));
      h += H * open * 8 * fbm(x / 260, z / 260, 3, S + 52) + crater(x, z, 420, S + 53, 0.3) * smooth(50, 170, D);
      break;
    }
    case 'moon': {
      h += H * open * 12 * fbm(x / 330, z / 330, 3, S + 61);
      h += smooth(38, 150, D) * (crater(x, z, 700, S + 62, 0.55) + crater(x, z, 230, S + 63, 0.5)) + open * crater(x, z, 62, S + 64, 0.45) * smooth(16, 50, D);
      h += H * 330 * smooth(400, 2900, D) * (fbm(x / 2400, z / 2400, 4, S + 65) * 0.5 + 0.42) ** 1.4;
      break;
    }
    case 'titan': {
      h += H * open * 9 * fbm(x / 380, z / 380, 3, S + 71);
      h += H * open * 7 * Math.abs(noise2(x / 130 + noise2(x / 500, z / 500, S), z / 420, S + 73));
      h += H * 170 * smooth(300, 2400, D) * Math.max(0, fbm(x / 1500, z / 1500, 4, S + 74) + 0.15);
      break;
    }
    case 'nyx': {
      const t = fbm(x / 520, z / 520, 3, S + 81) * 0.5 + 0.5;
      const terr = (Math.floor(t * 9) + smooth(0.5, 1, t * 9 - Math.floor(t * 9))) / 9;
      h += H * smooth(30, 200, D) * 60 * (terr - 0.45);
      h += H * 420 * smooth(260, 1500, D) * Math.max(0, ridged(x / 1300, z / 1300, 3, S + 83) - 0.42) ** 1.25;
      break;
    }
  }
  if (detail) h += open * 0.9 * noise2(x / 34, z / 34, S + 5) + open * 0.35 * noise2(x / 11, z / 11, S + 6);
  return h;
}
export { clamp };
