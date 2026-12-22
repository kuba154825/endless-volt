/** Seeded gradient noise in doubles; identical on the main thread and in the workers. */
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
export const rand2 = (x: number, y: number, seed: number) => hash2(x, y, seed) / 4294967296;

const GX = new Float64Array(64), GY = new Float64Array(64);
for (let i = 0; i < 64; i++) { GX[i] = Math.cos((i / 64) * Math.PI * 2); GY[i] = Math.sin((i / 64) * Math.PI * 2); }

/** Perlin-style noise, approximately in [-1, 1]. */
export function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const g = (a: number, b: number, dx: number, dy: number) => {
    const h = hash2(a, b, seed) & 63;
    return GX[h]! * dx + GY[h]! * dy;
  };
  const a = g(ix, iy, fx, fy), b = g(ix + 1, iy, fx - 1, fy);
  const c = g(ix, iy + 1, fx, fy - 1), d = g(ix + 1, iy + 1, fx - 1, fy - 1);
  return (a + (b - a) * u + (c + (d - c) * u - a - (b - a) * u) * v) * 1.45;
}

export function fbm(x: number, y: number, oct: number, seed: number, gain = 0.5, lac = 2.03): number {
  let s = 0, a = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y, seed + i * 101); n += a;
    x = x * lac + 17.3; y = y * lac - 9.1; a *= gain;
  }
  return s / n;
}
/** Ridged multifractal, 0..1 with sharp crests. */
export function ridged(x: number, y: number, oct: number, seed: number): number {
  let s = 0, a = 0.55, prev = 1;
  for (let i = 0; i < oct; i++) {
    let r = 1 - Math.abs(noise2(x, y, seed + i * 57));
    r *= r;
    s += r * a * prev; prev = r;
    x = x * 2.07 + 5.7; y = y * 2.07 + 1.3; a *= 0.5;
  }
  return s;
}
/** Small deterministic PRNG with copyable state. */
export class Rng {
  constructor(public s: number) {}
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
}
