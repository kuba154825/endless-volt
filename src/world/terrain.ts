import type { WorldParams } from '../config/planets';
import type { GroundSample } from '../physics/surface';
import { naturalHeight } from './landform';
import { clamp, lerp, noise2, smooth } from './noise';
import { newRoadPoint, Road, roadSurface, type Feature, type RoadPoint } from './road';

export const SHOULDER = 1.3;
export const VERGE = 11; // the road mesh carries its own verge this far beyond the asphalt edge

export interface TerrainInfo {
  h: number;
  d: number; // unsigned distance to the centre line (large when far)
  s: number;
  lake: number; // 0..1 inside / near water
  waterY: number;
  onBridge: boolean;
  tunnel: number; // 0..1 inside the hill
}
export const newInfo = (): TerrainInfo => ({ h: 0, d: 1e4, s: 0, lake: 0, waterY: -1e9, onBridge: false, tunnel: 0 });

/** Height field = natural landform + features + road corridor. Deterministic and stateless per query. */
export class Terrain {
  readonly road: Road;
  private feats: Feature[] = [];
  private fz0 = 1; private fz1 = 0;
  private lowKey = new Map<number, number>();
  constructor(readonly p: WorldParams) { this.road = new Road(p); }

  private readonly rp = newRoadPoint();
  private readonly np = newRoadPoint();

  /** x of a heavily smoothed road, sampled every 128 m of z. */
  private lowX(k: number): number {
    let v = this.lowKey.get(k);
    if (v === undefined) {
      v = 0;
      for (let j = -3; j <= 3; j++) v += this.road.node(this.road.indexAtZ(k * 128 + j * 90), this.np).x / 7;
      if (this.lowKey.size > 4000) this.lowKey.clear();
      this.lowKey.set(k, v);
    }
    return v;
  }
  valleyDistance(x: number, z: number): number {
    const u = z / 128, k = Math.floor(u), f = u - k;
    const a = this.lowX(k - 1), b = this.lowX(k), c = this.lowX(k + 1), d = this.lowX(k + 2);
    const m = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    return Math.abs(x - m);
  }

  features(z: number): Feature[] {
    if (z < this.fz0 || z > this.fz1) {
      this.fz0 = Math.floor(z / 512) * 512; this.fz1 = this.fz0 + 512;
      this.feats = this.road.featuresNear(this.fz0, this.fz1);
    }
    return this.feats;
  }

  /** `cell` > 0 asks for the version used by the terrain mesh, pressed below the road mesh. */
  query(x: number, z: number, cell: number, o: TerrainInfo, detail = true): TerrainInfo {
    const { p, road } = this;
    const D = this.valleyDistance(x, z);
    let h = naturalHeight(p, x, z, D, detail);
    o.lake = 0; o.waterY = -1e9; o.onBridge = false; o.tunnel = 0; o.d = 1e4; o.s = 0;
    let bridge = 0;
    const feats = this.features(z);
    for (let n = 0; n < feats.length; n++) {
      const f = feats[n]!;
      const dx = x - f.x, dz = z - f.z;
      if (dx * dx + dz * dz > 640000) continue;
      const sh = Math.sin(f.h), ch = Math.cos(f.h);
      const a = dx * sh - dz * ch, l = dx * ch + dz * sh;
      if (f.type === 'bridge') {
        const wob = 26 * noise2(l / 140, f.id * 3.7, p.seed + 5) * smooth(20, 120, Math.abs(l));
        const fade = 1 - smooth(300, 620, Math.abs(l));
        const g = (1 - smooth(f.len * 0.34, f.len * 0.98, Math.abs(a + wob))) * fade;
        if (g > 0) {
          const bed = f.y - f.size - 1.5 + 1.2 * noise2(x / 14, z / 14, p.seed + 8);
          h = lerp(h, Math.min(h, bed), g);
          if (p.planet !== 'mars' && p.planet !== 'moon' && p.biome !== 'desert' && fade > 0.3) o.waterY = f.y - f.size;
        }
        if (Math.abs(a) < f.len + 14) bridge = Math.max(bridge, 1 - smooth(f.len * 0.93, f.len + 3, Math.abs(a)));
      } else if (f.type === 'tunnel') {
        const m = (1 - smooth(f.len * 0.78, f.len + 60, Math.abs(a))) * (1 - smooth(45, 250, Math.abs(l)));
        const top = f.y + f.size * (0.86 + 0.14 * noise2(x / 60, z / 60, p.seed + 12));
        h = lerp(h, Math.max(h, top), m);
      } else {
        const R = f.size;
        const cl = (R + 27) * f.side;
        const ang = Math.atan2(l - cl, a);
        const wob = 1 + 0.13 * Math.sin(ang * 3 + f.id) + 0.07 * Math.sin(ang * 5 - f.id * 2);
        const r = Math.hypot(a / (f.len * 1.15), (l - cl) / R) / wob;
        const wy = f.y - 3.4;
        if (r < 1.8) {
          const bowl = wy - 9 * (1 - smooth(0.2, 1, r)) + 0.2;
          const rim = wy + 1.1 + (r - 1) * 9;
          const inner = r < 1 ? lerp(bowl, rim, smooth(0.93, 1, r)) : rim;
          h = lerp(inner, h, smooth(1.02, 1.75, r));
          o.waterY = wy;
          o.lake = 1 - smooth(1, 1.12, r);
        }
      }
    }

    // --- Road corridor
    const cx = road.node(road.indexAtZ(z), this.np).x;
    if (Math.abs(x - cx) < 470) {
      const rp = this.rp;
      const d = road.nearest(x, z, 150, rp);
      const E = road.halfWidth;
      o.d = d; o.s = rp.s;
      const soft = road.soft;
      const edge = E + SHOULDER + 0.7;
      const diff = Math.abs(h - soft);
      const range = clamp(diff * 2.3, 13, 120);
      const near = 1 - smooth(edge + 6, edge + 22, d);
      const plane = lerp(soft, roadSurface(rp, clamp(rp.d, -edge, edge)), near);
      const ditch = 0.42 * smooth(edge, edge + 2.4, d) * (1 - smooth(edge + 3, edge + 8, d));
      let hc = lerp(plane - ditch, h, smooth(edge + 0.5, edge + range, d));
      const wayUp = bridge > 0 && d < 60 ? Math.min(h, hc) : hc;
      hc = lerp(hc, wayUp, bridge);
      if (cell > 0) {
        const wd = Math.max(VERGE - 2, cell * 0.9);
        hc -= (0.45 + cell * 0.09) * (1 - smooth(E + wd * 0.55, E + wd, d));
      }
      let tun = 0;
      for (let n = 0; n < feats.length; n++) {
        const f = feats[n]!;
        if (f.type === 'tunnel' && rp.s > f.s0 - 1 && rp.s < f.s1 + 1) tun = Math.max(tun, Math.min(smooth(f.s0 + 1.5, f.s0 + 8, rp.s), 1 - smooth(f.s1 - 8, f.s1 - 1.5, rp.s)));
      }
      if (tun > 0) { hc = lerp(hc, Math.max(h, plane + 9.5), tun); o.tunnel = tun; }
      o.onBridge = bridge > 0.5 && d < E + 1.2;
      h = hc;
    }
    o.h = h;
    return o;
  }

  // --- Physics side: must match what is drawn -------------------------------------------------
  private grid = new Map<number, number>();
  private readonly info = newInfo();
  private corner(ix: number, iz: number): number {
    const key = (ix + 4194304) * 8388608 + (iz + 4194304);
    let v = this.grid.get(key);
    if (v === undefined) {
      if (this.grid.size > 6000) this.grid.clear();
      v = this.query(ix * 4, iz * 4, 0, this.info).h;
      this.grid.set(key, v);
    }
    return v;
  }
  /** Same triangulation as the 4 m terrain grid. */
  meshHeight(x: number, z: number): number {
    const u = x / 4, v = z / 4, ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz;
    const a = this.corner(ix, iz), b = this.corner(ix + 1, iz), c = this.corner(ix, iz + 1), d = this.corner(ix + 1, iz + 1);
    return fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  readonly last: RoadPoint = newRoadPoint();
  /** Surface under a wheel. Returns lateral distance information in `last`. */
  sample(x: number, z: number, yHint: number, o: GroundSample): RoadPoint {
    const r = this.last, E = this.road.halfWidth;
    const d = this.road.nearest(x, z, 60, r);
    const onRoad = d < E + SHOULDER + 0.5;
    let deck = onRoad;
    if (onRoad && yHint < roadSurface(r, r.d) - 3) deck = false;
    if (deck) {
      o.y = roadSurface(r, r.d);
      const tb = Math.tan(r.bank), ch = Math.cos(r.h), sh = Math.sin(r.h);
      // tangent (sh, g, -ch), right (ch, -tb, sh) -> normal
      const nx = -r.g * sh + tb * ch, nz = r.g * ch + tb * sh;
      const l = Math.hypot(nx, 1, nz);
      o.nx = nx / l; o.ny = 1 / l; o.nz = nz / l;
    } else {
      const e = 0.6;
      const verge = d < E + VERGE;
      const f = (a: number, b: number) => (verge ? this.query(a, b, 0, this.info, false).h : this.meshHeight(a, b));
      o.y = f(x, z);
      const hx = f(x + e, z) - f(x - e, z), hz = f(x, z + e) - f(x, z - e);
      const l = Math.hypot(hx, 2 * e, hz);
      o.nx = -hx / l; o.ny = (2 * e) / l; o.nz = -hz / l;
    }
    return r;
  }
}
