import type { WorldParams } from '../config/planets';
import { clamp, hash2, lerp, Rng, smooth } from './noise';
import { biomeAt, macroHeight } from './landform';

/** Spacing of road nodes along the centre line, metres. */
export const DS = 2;
export const BLOCK = 256;
const STRIDE = 7; // x, z, y, heading, curvature, grade, bank
const MAX_HEADING = 1.12; // the road always makes progress along -Z, so it can never cross itself

export type FeatureType = 'bridge' | 'tunnel' | 'lake';
export interface Feature {
  id: number;
  type: FeatureType;
  s0: number; s1: number;
  /** reference point, heading and road height there */
  x: number; z: number; y: number; h: number;
  side: number; // lakes: +1 right, -1 left
  size: number; // bridge: gorge depth, tunnel: hill height, lake: lateral radius
  len: number; // half length along the road
}

export interface RoadPoint { s: number; d: number; x: number; z: number; y: number; h: number; k: number; g: number; bank: number }
export const newRoadPoint = (): RoadPoint => ({ s: 0, d: 0, x: 0, z: 0, y: 0, h: 0, k: 0, g: 0, bank: 0 });

interface GenState {
  rng: number;
  i: number; x: number; z: number; y: number; h: number; k: number; g: number; bank: number;
  segLeft: number; kTarget: number; ramp: number;
  sinceFeature: number; nextFeature: number;
  flat: number; // nodes for which the grade is held near zero
  queue: { len: number; k: number }[];
  pending: { type: FeatureType; half: number; at: number; size: number; side: number } | null;
}

/** One direction of the endless road (dir = +1 forward from s=0, -1 backward). */
class Stream {
  blocks = new Map<number, Float64Array>();
  snapshots: GenState[] = [];
  blockZ: number[] = [];
  features: Feature[] = [];
  private st: GenState;
  constructor(readonly dir: 1 | -1, readonly p: WorldParams) {
    this.st = {
      rng: hash2(p.seed, dir, 991), i: 0, x: 0, z: 0, y: macroHeight(p, 0, 0), h: 0, k: 0, g: 0, bank: 0,
      segLeft: 90, kTarget: 0, ramp: 1, sinceFeature: 0, nextFeature: 1100, flat: 40, queue: [], pending: null,
    };
  }
  get count(): number { return this.snapshots.length; }

  block(b: number): Float64Array {
    const hit = this.blocks.get(b);
    if (hit) return hit;
    while (this.count <= b) this.generate(this.count);
    return this.blocks.get(b) ?? this.generate(b);
  }

  private generate(b: number): Float64Array {
    const isNew = b >= this.count;
    let st = this.st;
    if (isNew) this.snapshots.push(structuredClone(st));
    else st = structuredClone(this.snapshots[b]!);
    const out = new Float64Array(BLOCK * STRIDE);
    if (isNew) this.blockZ.push(st.z);
    for (let n = 0; n < BLOCK; n++) {
      const o = n * STRIDE;
      out[o] = st.x; out[o + 1] = st.z; out[o + 2] = st.y; out[o + 3] = st.h; out[o + 4] = st.k * this.dir;
      out[o + 5] = st.g * this.dir; out[o + 6] = st.bank * this.dir;
      this.advance(st, isNew);
    }
    if (isNew) this.st = st;
    this.blocks.set(b, out);
    return out;
  }

  private planSegment(st: GenState): void {
    const rng = new Rng(st.rng), p = this.p;
    const biome = biomeAt(p, st.x, st.z);
    const twisty = clamp(p.curviness * lerp(1, 1.7, biome.w[2]!) * lerp(1, 0.72, biome.w[4]!), 0, 3);
    if (!st.queue.length) {
      if (st.sinceFeature > st.nextFeature && !st.pending) {
        const r = rng.next();
        const mountain = biome.w[2]! * 0.35 + biome.w[1]! * 0.12;
        const noLake = p.planet === 'mars' || p.planet === 'moon' || biome.w[4]! > 0.5;
        const type: FeatureType = r < 0.32 + mountain ? 'tunnel' : noLake || r < 0.68 ? 'bridge' : 'lake';
        const half = type === 'bridge' ? (rng.next() < 0.6 ? 66 : rng.range(36, 58)) : type === 'tunnel' ? rng.range(70, 190) : rng.range(190, 420);
        const size = type === 'bridge' ? rng.range(15, 34) : type === 'tunnel' ? rng.range(34, 62) : rng.range(170, 420);
        const lead = type === 'lake' ? 60 : 130;
        const kf = type === 'tunnel' ? rng.range(-1, 1) / 900 : type === 'lake' ? rng.range(-1, 1) / 700 : 0;
        const side = rng.next() < 0.5 ? -1 : 1;
        st.pending = { type, half, at: Math.round((lead + half) / DS), size, side };
        st.queue.push({ len: lead, k: 0 }, { len: half * 2 + 20, k: this.safe(st, kf, half * 2) }, { len: 50, k: 0 });
        st.flat = Math.round((lead * 2 + half * 2) / DS);
        st.sinceFeature = 0; st.nextFeature = rng.range(1300, 3000);
      } else {
        const pStraight = clamp(0.34 - 0.13 * twisty, 0.08, 0.5);
        if (rng.next() < pStraight) st.queue.push({ len: rng.range(70, 330) / (0.6 + 0.4 * twisty), k: 0 });
        else {
          const tight = rng.next();
          const rMin = lerp(150, 52, clamp(twisty / 2, 0, 1));
          const radius = rMin * Math.exp(tight * 1.75);
          const angle = rng.range(0.25, 0.75 + 0.35 * Math.min(2, twisty));
          const back = 0.5 + 0.42 * clamp(Math.abs(st.h) / 0.7, 0, 1);
          let sign = rng.next() < back ? -Math.sign(st.h || rng.next() - 0.5) : Math.sign(st.h || 1);
          if (twisty < 0.05) sign = 0;
          const k = this.safe(st, sign / radius, angle * radius);
          st.queue.push({ len: Math.max(30, angle * radius), k });
          if (rng.next() < 0.45) st.queue.push({ len: angle * radius * rng.range(0.7, 1.1), k: -k * rng.range(0.6, 1.1) });
          if (rng.next() < 0.4) st.queue.push({ len: rng.range(30, 90), k: 0 });
        }
      }
    }
    const q = st.queue.shift()!;
    // Re-check at execution time: the heading may have moved since it was queued.
    st.kTarget = this.safe(st, q.k, q.len);
    st.segLeft = Math.max(10, Math.round(q.len / DS));
    st.ramp = Math.max(1 / 9000, Math.abs(st.kTarget - st.k) / Math.max(24, Math.min(90, q.len * 0.45)));
    st.rng = rng.s;
  }
  /** Limit a turn so that the heading stays within bounds. */
  private safe(st: GenState, k: number, len: number): number {
    const end = st.h + k * len;
    if (end > MAX_HEADING) return Math.min(k, (MAX_HEADING - st.h) / len);
    if (end < -MAX_HEADING) return Math.max(k, (-MAX_HEADING - st.h) / len);
    return k;
  }

  private advance(st: GenState, record: boolean): void {
    if (st.segLeft-- <= 0) this.planSegment(st);
    // clothoid: curvature changes linearly with distance
    st.k += clamp(st.kTarget - st.k, -st.ramp * DS, st.ramp * DS);
    if (Math.abs(st.h) > MAX_HEADING + 0.12 && Math.sign(st.k) === Math.sign(st.h)) st.k *= 0.9;
    const h = st.h + st.k * DS * 0.5;
    st.x += Math.sin(h) * DS * this.dir;
    st.z -= Math.cos(h) * DS * this.dir;
    st.h += st.k * DS;
    // grade follows the smoothed terrain with limited slope and limited vertical curvature
    const look = 70;
    const tx = st.x + Math.sin(st.h) * look * this.dir, tz = st.z - Math.cos(st.h) * look * this.dir;
    let want = clamp((macroHeight(this.p, tx, tz) - st.y) / (look + 45), -1, 1);
    const gMax = 0.065 * (0.5 + 0.5 * Math.min(1.6, this.p.hilliness));
    want = clamp(want, -gMax, gMax);
    if (st.flat > 0) { st.flat--; want *= 0.12; }
    st.g += clamp((want - st.g) * 0.035, -0.0017, 0.0017);
    st.y += st.g * DS;
    const bankT = clamp(st.k * 9.5, -0.085, 0.085);
    st.bank += (bankT - st.bank) * 0.06;
    st.sinceFeature += DS;
    st.i++;
    const pd = st.pending;
    if (pd && --pd.at <= 0) {
      if (record) {
        const s = st.i * DS * this.dir;
        this.features.push({
          id: this.features.length * 2 + (this.dir > 0 ? 0 : 1), type: pd.type, s0: s - pd.half, s1: s + pd.half,
          x: st.x, z: st.z, y: st.y, h: st.h, side: pd.side, size: pd.size, len: pd.half,
        });
      }
      st.pending = null;
    }
  }

  prune(keepFrom: number, keepTo: number): void {
    for (const b of this.blocks.keys()) if (b < keepFrom || b > keepTo) this.blocks.delete(b);
  }
}

export class Road {
  private readonly fwd: Stream;
  private readonly bwd: Stream;
  readonly halfWidth: number;
  constructor(readonly p: WorldParams) {
    this.fwd = new Stream(1, p);
    this.bwd = new Stream(-1, p);
    this.halfWidth = p.roadWidth / 2;
  }

  /** Read node i (may be negative) into out. */
  node(i: number, o: RoadPoint): RoadPoint {
    const neg = i < 0, a = neg ? -i : i;
    const b = (neg ? this.bwd : this.fwd).block(Math.floor(a / BLOCK));
    const j = (a % BLOCK) * STRIDE;
    o.s = i * DS; o.d = 0;
    o.x = b[j]!; o.z = b[j + 1]!; o.y = b[j + 2]!; o.h = b[j + 3]!; o.k = b[j + 4]!; o.g = b[j + 5]!; o.bank = b[j + 6]!;
    return o;
  }
  private readonly a = newRoadPoint();
  private readonly b = newRoadPoint();
  /** Interpolated centre-line point at arc length s (Hermite in position). */
  at(s: number, o: RoadPoint): RoadPoint {
    const i = Math.floor(s / DS), t = s / DS - i;
    const a = this.node(i, this.a), b = this.node(i + 1, this.b);
    const t2 = t * t, t3 = t2 * t;
    const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
    o.x = h0 * a.x + h1 * DS * Math.sin(a.h) + h2 * b.x + h3 * DS * Math.sin(b.h);
    o.z = h0 * a.z - h1 * DS * Math.cos(a.h) + h2 * b.z - h3 * DS * Math.cos(b.h);
    o.y = h0 * a.y + h1 * DS * a.g + h2 * b.y + h3 * DS * b.g;
    o.h = lerp(a.h, b.h, t); o.k = lerp(a.k, b.k, t); o.g = lerp(a.g, b.g, t); o.bank = lerp(a.bank, b.bank, t);
    o.s = s; o.d = 0;
    return o;
  }

  /** Node index whose z is closest to `z` (z decreases monotonically with s). */
  indexAtZ(z: number): number {
    const forward = z <= 0;
    const st = forward ? this.fwd : this.bwd;
    const sg = forward ? 1 : -1; // sg*z decreases along each stream
    const t = z * sg;
    while (st.blockZ[st.count - 1] === undefined || st.blockZ[st.count - 1]! * sg > t) st.block(st.count);
    let lo = 0, hi = st.count - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (st.blockZ[m]! * sg >= t) lo = m; else hi = m - 1; }
    const b = st.block(lo);
    let a = 0, c = BLOCK - 1;
    while (a < c) { const m = (a + c + 1) >> 1; if (b[m * STRIDE + 1]! * sg >= t) a = m; else c = m - 1; }
    return (lo * BLOCK + a) * sg;
  }

  private readonly q = newRoadPoint();
  /** Refine the closest centre-line point starting at node i. d > 0 is to the right. */
  refine(x: number, z: number, i: number, o: RoadPoint): RoadPoint {
    let s = i * DS;
    for (let n = 0; n < 7; n++) {
      const c = this.at(s, this.q);
      const along = (x - c.x) * Math.sin(c.h) - (z - c.z) * Math.cos(c.h);
      const side = (x - c.x) * Math.cos(c.h) + (z - c.z) * Math.sin(c.h);
      const den = clamp(1 - c.k * side, 0.35, 4);
      const step = clamp(along / den, -24, 24);
      s += step;
      if (Math.abs(step) < 0.004) break;
    }
    this.at(s, o);
    o.d = (x - o.x) * Math.cos(o.h) + (z - o.z) * Math.sin(o.h);
    return o;
  }

  private readonly c = newRoadPoint();
  /** Closest point on the road; also returns a smooth weighted road height in `soft`. */
  soft = 0;
  nearest(x: number, z: number, reach: number, o: RoadPoint): number {
    const i0 = this.indexAtZ(z + reach), i1 = this.indexAtZ(z - reach);
    const step = 6;
    let best = 1e18, bi = i0, sw = 0, sy = 0;
    const c = this.c;
    for (let i = Math.floor(i0 / step) * step; i <= i1 + step; i += step) {
      this.node(i, c);
      const dx = x - c.x, dz = z - c.z, d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bi = i; }
      const w = 1 / (d2 + 30);
      const w3 = w * w * w;
      sw += w3; sy += w3 * c.y;
    }
    this.soft = sy / sw;
    this.refine(x, z, bi, o);
    return Math.hypot(x - o.x, z - o.z);
  }

  /** Features whose influence may touch the z interval. */
  featuresNear(zMin: number, zMax: number, margin = 700): Feature[] {
    this.indexAtZ(zMin - margin); this.indexAtZ(zMax + margin);
    const out: Feature[] = [];
    for (const list of [this.fwd.features, this.bwd.features]) {
      // features are ordered along the stream; scan backwards from the end is enough for a moving window
      for (let i = list.length - 1; i >= 0; i--) { const f = list[i]!; if (f.z > zMin - margin && f.z < zMax + margin) out.push(f); }
    }
    return out;
  }
  prune(s: number, range: number): void {
    const b = (v: number) => Math.floor(v / DS / BLOCK);
    this.fwd.prune(b(s - range), b(s + range) + 1);
    this.bwd.prune(b(-s - range), b(-s + range) + 1);
  }
  get blockCount(): number { return this.fwd.blocks.size + this.bwd.blocks.size; }
}

/** Height of the banked carriageway at lateral offset d. */
export const roadSurface = (r: RoadPoint, d: number) => r.y - d * Math.tan(r.bank);
export { smooth };
