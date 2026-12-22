import type { WorldParams } from '../config/planets';
import { biomeAt } from './landform';
import { INST, KIND_ID as K, type Kind } from './kinds';
import { clamp, fbm, hash2, noise2, rand2, Rng, smooth } from './noise';
import { DS, newRoadPoint, roadSurface, type Feature } from './road';
import { newInfo, SHOULDER, Terrain, VERGE } from './terrain';

export const GRID = 32;
export const TILE = 128;
export const ROAD_NODES = 64;
export const SCATTER = 256;
export const GRASS = 64;
export const S_WRAP = 1536;

export interface TileData { pos: Float32Array; nor: Int8Array; morph: Float32Array; mask: Uint8Array; mask2: Uint8Array; minY: number; maxY: number }
export interface MeshData { pos: Float32Array; nor: Float32Array; uv: Float32Array; idx: Uint16Array; mask?: Uint8Array; mask2?: Uint8Array }
export interface RoadData { ox: number; oy: number; oz: number; road: MeshData; verge: MeshData; kerb: MeshData | null; tunnel: MeshData | null; inst: Float32Array; water: WaterDef[]; tunnels: TunnelDef[] }
export interface WaterDef { id: number; x: number; y: number; z: number; h: number; sx: number; sz: number; round: boolean }
export interface TunnelDef { id: number; pts: Float64Array /* x,z,y,h at 5 points */; s0: number; s1: number }

/** Vertices per side of a tile; the outer ring is the skirt. */
export const TV = GRID + 3;
export function tileIndices(): Uint16Array {
  const out: number[] = [];
  for (let j = 0; j < TV - 1; j++) for (let i = 0; i < TV - 1; i++) {
    const a = j * TV + i, b = a + 1, c = a + TV, d = c + 1;
    out.push(a, c, b, b, c, d);
  }
  return new Uint16Array(out);
}

export class Builder {
  readonly t: Terrain;
  private readonly info = newInfo();
  private readonly rp = newRoadPoint();
  constructor(readonly p: WorldParams) { this.t = new Terrain(p); }

  tile(x0: number, z0: number, size: number): TileData {
    const n = GRID, cell = size / n, t = this.t, info = this.info, p = this.p;
    const N = n + 3; // one extra sample on each side for normals and morphing
    const H = new Float64Array(N * N), L = new Float32Array(N * N), DD = new Float32Array(N * N);
    const detail = cell <= 8;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      t.query(x0 + (i - 1) * cell, z0 + (j - 1) * cell, cell, info, detail);
      H[j * N + i] = info.h; DD[j * N + i] = info.d;
      L[j * N + i] = info.waterY > -1e8 ? clamp(1 - (info.h - info.waterY) / 1.6, 0, 1) : 0;
    }
    const count = TV * TV;
    const pos = new Float32Array(count * 3), nor = new Int8Array(count * 4), morph = new Float32Array(count);
    const mask = new Uint8Array(count * 4), mask2 = new Uint8Array(count * 4);
    let minY = 1e9, maxY = -1e9;
    const h = (i: number, j: number) => H[(j + 1) * N + i + 1]!;
    for (let jj = 0; jj < TV; jj++) for (let ii = 0; ii < TV; ii++) {
      const v = jj * TV + ii;
      const i = clamp(ii - 1, 0, n), j = clamp(jj - 1, 0, n);
      const skirt = ii === 0 || jj === 0 || ii === TV - 1 || jj === TV - 1;
      const y = h(i, j);
      pos[v * 3] = i * cell; pos[v * 3 + 1] = skirt ? y - cell * 1.6 - 1 : y; pos[v * 3 + 2] = j * cell;
      if (!skirt) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
      const nx = h(i - 1, j) - h(i + 1, j), nz = h(i, j - 1) - h(i, j + 1), ny = 2 * cell;
      const l = Math.hypot(nx, ny, nz);
      nor[v * 4] = (nx / l) * 127; nor[v * 4 + 1] = (ny / l) * 127; nor[v * 4 + 2] = (nz / l) * 127;
      const oi = i & 1, oj = j & 1;
      let m = y;
      if (oi && oj) m = (h(i + 1, j - 1) + h(i - 1, j + 1)) / 2;
      else if (oi) m = (h(i - 1, j) + h(i + 1, j)) / 2;
      else if (oj) m = (h(i, j - 1) + h(i, j + 1)) / 2;
      morph[v] = m - y;
      const wx = x0 + i * cell, wz = z0 + j * cell;
      const w = biomeAt(p, wx, wz).w;
      mask[v * 4] = w[1]! * 255; mask[v * 4 + 1] = w[2]! * 255; mask[v * 4 + 2] = w[3]! * 255; mask[v * 4 + 3] = w[4]! * 255;
      const cav = (h(i - 1, j) + h(i + 1, j) + h(i, j - 1) + h(i, j + 1) - 4 * y) / cell;
      mask2[v * 4] = L[(j + 1) * N + i + 1]! * 255;
      mask2[v * 4 + 1] = 255 * (1 - smooth(this.t.road.halfWidth + 1.5, this.t.road.halfWidth + 9, DD[(j + 1) * N + i + 1]!));
      mask2[v * 4 + 2] = clamp(128 + cav * 160, 0, 255);
      mask2[v * 4 + 3] = this.forest(wx, wz) * 255;
    }
    return { pos, nor, morph, mask, mask2, minY, maxY };
  }

  /** 0..1 tree cover, shared by scatter and ground colour. */
  forest(x: number, z: number): number {
    const p = this.p;
    if (p.planet !== 'earth' && p.planet !== 'nyx') return 0;
    const w = biomeAt(p, x, z).w;
    const n = fbm(x / 210, z / 210, 3, p.seed + 301) * 0.5 + 0.5;
    if (p.planet === 'nyx') return smooth(0.5, 0.85, n) * 0.12; // scattered life, never a forest
    const thr = 0.66 * w[0]! + 0.12 * w[1]! + 0.44 * w[2]! + 0.68 * w[3]! + 0.8 * w[4]!;
    return smooth(thr - 0.07, thr + 0.13, n);
  }

  road(i0: number): RoadData {
    const { t, p } = this, road = t.road, E = road.halfWidth, rp = this.rp, info = this.info;
    const rows = ROAD_NODES / 2 + 1;
    const org = { ...road.node(i0 + ROAD_NODES / 2, rp) };
    const ox = org.x, oy = org.y, oz = org.z;
    const cols = [-(E + SHOULDER), -E, -E * 0.5, 0, E * 0.5, E, E + SHOULDER];
    const rd = grid(rows, cols.length);
    const out = [0, 1.3, 3, 5.5, 8.4, VERGE];
    const vg: MeshData = { ...grid(rows * 2, out.length), mask: new Uint8Array(rows * 2 * out.length * 4), mask2: new Uint8Array(rows * 2 * out.length * 4) };
    const inst: number[] = [];
    const feats = t.features(oz);
    const sBase = Math.floor((i0 * DS) / S_WRAP) * S_WRAP;
    const skip = new Uint8Array(rows * 2 * out.length);
    const inFeature = (s: number, type: Feature['type'], pad: number) => feats.find(f => f.type === type && s > f.s0 - pad && s < f.s1 + pad);

    for (let r = 0; r < rows; r++) {
      const i = i0 + r * 2, s = i * DS;
      const c = { ...road.node(i, rp) };
      const ch = Math.cos(c.h), sh = Math.sin(c.h), tb = Math.tan(c.bank);
      const nx = -c.g * sh + tb * ch, nz = c.g * ch + tb * sh, nl = Math.hypot(nx, 1, nz);
      for (let k = 0; k < cols.length; k++) {
        const d = cols[k]!, v = r * cols.length + k;
        const drop = Math.abs(d) > E + 0.1 ? 0.05 : 0;
        rd.pos.set([c.x + ch * d - ox, roadSurface(c, d) - drop - oy, c.z + sh * d - oz], v * 3);
        rd.nor.set([nx / nl, 1 / nl, nz / nl], v * 3);
        rd.uv.set([d, s - sBase], v * 2);
      }
      const bridge = !!inFeature(s, 'bridge', -3), tunnel = !!inFeature(s, 'tunnel', 0);
      for (let side = 0; side < 2; side++) for (let k = 0; k < out.length; k++) {
        const v = (r + side * rows) * out.length + k;
        const d = (side ? 1 : -1) * (E + SHOULDER + out[k]!);
        const x = c.x + ch * d, z = c.z + sh * d;
        const at = (a: number, b: number) => t.query(a, b, 0, info, false).h;
        let y = k === 0 ? roadSurface(c, d) - 0.05 : at(x, z);
        const e = 0.8, hx = at(x + e, z) - at(x - e, z), hz = at(x, z + e) - at(x, z - e), l = Math.hypot(hx, 2 * e, hz);
        if (k === out.length - 1) y -= 0.7;
        vg.pos.set([x - ox, y - oy, z - oz], v * 3);
        vg.nor.set([-hx / l, (2 * e) / l, -hz / l], v * 3);
        vg.uv.set([d, s - sBase], v * 2);
        const w = biomeAt(p, x, z).w;
        vg.mask!.set([w[1]! * 255, w[2]! * 255, w[3]! * 255, w[4]! * 255], v * 4);
        vg.mask2!.set([0, 255 * (1 - smooth(0.4, 5, out[k]!)), 128, this.forest(x, z) * 255], v * 4);
        if (bridge || tunnel) skip[v] = 1;
      }
    }
    rd.idx = gridIndex(rows, cols.length, null, false);
    const a = gridIndex(rows, out.length, skip, true), b = gridIndex(rows, out.length, skip.subarray(rows * out.length), false, rows * out.length);
    vg.idx = new Uint16Array(a.length + b.length); vg.idx.set(a); vg.idx.set(b, a.length);

    const kerb = this.kerb(i0, feats, ox, oy, oz, sBase);
    this.furniture(i0, feats, ox, oy, oz, inst);

    let tunnel: MeshData | null = null;
    const water: WaterDef[] = [], tunnels: TunnelDef[] = [];
    const sA = i0 * DS, sB = (i0 + ROAD_NODES) * DS;
    for (const f of feats) {
      const mid = (f.s0 + f.s1) / 2;
      if (f.type === 'tunnel' && f.s1 > sA && f.s0 < sB) {
        tunnel = this.tube(f, Math.max(f.s0, sA), Math.min(f.s1, sB), ox, oy, oz, sBase);
        if (mid >= sA && mid < sB) {
          const pts = new Float64Array(20);
          for (let q = 0; q < 5; q++) { const c = road.at(f.s0 + ((f.s1 - f.s0) * q) / 4, rp); pts.set([c.x, c.z, c.y, c.h], q * 4); }
          tunnels.push({ id: f.id, pts, s0: f.s0, s1: f.s1 });
        }
      }
      if (mid < sA || mid >= sB) continue;
      const sh = Math.sin(f.h), ch = Math.cos(f.h);
      if (f.type === 'lake') {
        const cl = (f.size + 16) * f.side;
        water.push({ id: f.id, x: f.x + ch * cl, y: f.y - 4.0, z: f.z + sh * cl, h: f.h, sx: f.size * 1.32, sz: f.len * 1.15 * 1.32, round: true });
      } else if (f.type === 'bridge' && p.planet !== 'mars' && p.planet !== 'moon' && p.biome !== 'desert') {
        water.push({ id: f.id, x: f.x, y: f.y - f.size, z: f.z, h: f.h, sx: 470, sz: f.len * 1.25, round: false });
      }
    }
    return { ox, oy, oz, road: rd, verge: vg, kerb, tunnel, inst: new Float32Array(inst), water, tunnels };
  }

  /** Which side of the road carries rock faces here: noise along s, per side. */
  private rocky(s: number, side: number): number {
    const p = this.p; if (p.planet !== 'earth') return 0;
    this.t.road.at(s, this.q2); const w = biomeAt(p, this.q2.x, this.q2.z).w;
    return smooth(0.02, 0.22, noise2(s / 170, side * 37.7, p.seed + 71)) * (w[1]! + 0.8 * w[2]!);
  }
  private readonly q2 = newRoadPoint();
  private hasKerb(s: number, side: number): boolean {
    const p = this.p; if (p.planet !== 'earth') return false;
    this.t.road.at(s, this.q2); const w = biomeAt(p, this.q2.x, this.q2.z).w;
    return w[1]! + w[2]! * 0.6 > 0.45 && rand2(Math.floor(s / 384), side, p.seed + 91) < (side > 0 ? 0.85 : 0.4);
  }
  /** Low stone kerb blocks along the asphalt edge. */
  private kerb(i0: number, feats: Feature[], ox: number, oy: number, oz: number, sBase: number): MeshData | null {
    const E = this.t.road.halfWidth, c = newRoadPoint(), prof = [[0.06, -0.03], [0.09, 0.105], [0.12, 0.128], [0.33, 0.128], [0.36, 0.10], [0.38, -0.16]] as const, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const side of [-1, 1]) for (let r = 0; r < ROAD_NODES; r += 2) {
      const s = (i0 + r) * DS; if (!this.hasKerb(s, side) || feats.some(f => (f.type === 'bridge' || f.type === 'tunnel') && s > f.s0 - 6 && s < f.s1 + 2)) continue;
      const b = pos.length / 3;
      for (const q of [0, 1]) {
        this.t.road.at(s + q * 2 * DS, c); const ch = Math.cos(c.h), sh = Math.sin(c.h);
        for (let k = 0; k < prof.length; k++) { const d = side * (E + prof[k]![0]); pos.push(c.x + ch * d - ox, roadSurface(c, d) + prof[k]![1] - oy, c.z + sh * d - oz); const nx = k < 2 ? -side : k > 3 ? side : 0, ny = k < 2 ? 0.25 : 1, l = Math.hypot(nx, ny); nor.push((nx * ch) / l, ny / l, (nx * sh) / l); uv.push(k * 0.13, c.s - sBase); }
      }
      for (let k = 0; k < prof.length - 1; k++) { const a = b + k, d = a + prof.length; if (side > 0) idx.push(a, a + 1, d, a + 1, d + 1, d); else idx.push(a, d, a + 1, a + 1, d, d + 1); }
    }
    return idx.length ? { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint16Array(idx) } : null;
  }

  private tube(f: Feature, sa: number, sb: number, ox: number, oy: number, oz: number, sBase: number): MeshData {
    const road = this.t.road, E = road.halfWidth, W = E + SHOULDER + 0.35;
    const prof: [number, number][] = [[-W, -0.3], [-W, 1.1], [-W, 2.6]];
    for (let k = 1; k < 12; k++) { const a = Math.PI - (k / 12) * Math.PI; prof.push([Math.cos(a) * W, 2.6 + Math.sin(a) * 3.9]); }
    prof.push([W, 2.6], [W, 1.1], [W, -0.3]);
    const n = Math.max(2, Math.ceil((sb - sa) / 4) + 1), m = grid(n, prof.length);
    const c = newRoadPoint();
    let acc = 0;
    for (let r = 0; r < n; r++) {
      road.at(sa + ((sb - sa) * r) / (n - 1), c);
      acc = 0;
      const ch = Math.cos(c.h), sh = Math.sin(c.h);
      for (let k = 0; k < prof.length; k++) {
        const [d, y] = prof[k]!, v = r * prof.length + k;
        if (k) acc += Math.hypot(d - prof[k - 1]![0], y - prof[k - 1]![1]);
        m.pos.set([c.x + ch * d - ox, roadSurface(c, d) + y - oy, c.z + sh * d - oz], v * 3);
        const nl = Math.hypot(d / (W * W), k < 3 || k > prof.length - 4 ? 0 : (y - 2.6) / 15);
        const nd = -d / (W * W) / nl, ny = k < 3 || k > prof.length - 4 ? 0 : -(y - 2.6) / 15 / nl;
        m.nor.set([nd * ch, ny, nd * sh], v * 3);
        m.uv.set([acc, c.s - sBase], v * 2);
      }
    }
    m.idx = gridIndex(n, prof.length, null, true);
    void f;
    return m;
  }

  private furniture(i0: number, feats: Feature[], ox: number, oy: number, oz: number, out: number[]): void {
    const { t, p } = this, road = t.road, E = road.halfWidth, info = this.info, c = newRoadPoint(), q = newRoadPoint();
    const put = (kind: Kind, s: number, d: number, dy = 0, yaw = 0, scale = 1, pitch = 0, tint = 0, ground = false) => {
      road.at(s, c);
      const x = c.x + Math.cos(c.h) * d, z = c.z + Math.sin(c.h) * d;
      const y = ground ? t.query(x, z, 0, info, false).h : roadSurface(c, d);
      out.push(x - ox, y + dy - oy, z - oz, scale, -c.h + yaw, tint, pitch, K[kind]);
    };
    const earth = p.planet === 'earth';
    const sA = i0 * DS, sB = (i0 + ROAD_NODES) * DS;
    const inside = (s: number, type: Feature['type'], pad: number) => feats.some(f => f.type === type && s > f.s0 - pad && s < f.s1 + pad);

    // bridges: deck modules, piers; tunnels: portals
    for (const f of feats) {
      if (f.type === 'bridge') {
        const L = 8, n = Math.ceil((f.s1 - f.s0 + 8) / L);
        const start = (f.s0 + f.s1) / 2 - (n * L) / 2;
        for (let k = 0; k < n; k++) {
          const s = start + (k + 0.5) * L;
          if (s < sA || s >= sB) continue;
          road.at(s, c);
          put('deck', s, 0, 0, 0, 1, Math.atan(c.g), c.bank);
          if (k % 4 === 2 && k > 0 && k < n - 1) {
            const g = t.query(c.x, c.z, 0, info, false).h;
            const hgt = c.y - 1.5 - g + 1.5;
            if (hgt > 3.5) put('pier', s, 0, -1.5, 0, 1, 0, hgt);
          }
        }
        const mid = (f.s0 + f.s1) / 2; if (f.len > 60 && mid >= sA && mid < sB) { road.at(mid, c); put('pylon', mid, 0, 0, 0, 1, Math.atan(c.g)); }
      } else if (f.type === 'lake') {
        const mid = (f.s0 + f.s1) / 2; if (earth && mid >= sA && mid < sB) { const r = new Rng(hash2(f.id, 3, p.seed)), n = 4 + Math.floor(r.next() * 6), cl = (f.size + 16) * f.side; for (let k = 0; k < n; k++) { const a = r.next() * 6.28, u = 0.75 * Math.sqrt(r.next()), al = Math.cos(a) * u * f.len, la = cl + Math.sin(a) * u * f.size; out.push(f.x + Math.sin(f.h) * al + Math.cos(f.h) * la - ox, f.y - 4.0 - oy, f.z - Math.cos(f.h) * al + Math.sin(f.h) * la - oz, 0.8 + 0.5 * r.next(), r.next() * 6.28, r.next(), 0, K.boat); } }
      } else if (f.type === 'tunnel') {
        if (f.s0 >= sA && f.s0 < sB) put('portal', f.s0, 0, 0, 0);
        if (f.s1 >= sA && f.s1 < sB) put('portal', f.s1, 0, 0, Math.PI);
      }
    }
    // guardrails where the ground falls away or the curve is tight
    for (let s = Math.ceil(sA / 4) * 4; s < sB; s += 4) {
      if (inside(s, 'bridge', 6) || inside(s, 'tunnel', 3)) continue;
      road.at(s + 2, q);
      for (const side of [-1, 1]) {
        const o = side * (E + SHOULDER + 7);
        const drop = q.y - t.query(q.x + Math.cos(q.h) * o, q.z + Math.sin(q.h) * o, 0, info, false).h;
        const nearBridge = inside(s, 'bridge', 34) || inside(s, 'lake', 6) && feats.some(f => f.type === 'lake' && f.side === side && s > f.s0 && s < f.s1);
        const w = biomeAt(p, q.x, q.z).w, woods = earth ? w[1]! + w[2]! * 0.8 : 0, rock = this.rocky(s, side) > 0.4;
        const run = woods > 0.45 && !rock && rand2(Math.floor((s + side * 61) / 256), side + 5, p.seed + 17) < (side < 0 ? 0.92 : 0.62);
        if (drop > 2.6 || nearBridge || run || (q.k * -side > 1 / 95 && drop > 0.3)) put('rail', s + 2, side * (E + 0.78), -0.05, side > 0 ? 0 : Math.PI, 1, side > 0 ? Math.atan(q.g) : -Math.atan(q.g));
      }
    }
    if (p.planet !== 'moon') for (let s = Math.ceil(sA / 48) * 48; s < sB; s += 48) {
      if (inside(s, 'bridge', 8) || inside(s, 'tunnel', 4)) continue;
      for (const side of [-1, 1]) put('post', s, side * (E + SHOULDER + 0.55), -0.12, side > 0 ? 0 : Math.PI, 1, 0, 0);
    } else for (let s = Math.ceil(sA / 64) * 64; s < sB; s += 64) put('post', s, (s / 64) % 2 ? E + 1.8 : -E - 1.8, -0.12, (s / 64) % 2 ? 0 : Math.PI);
    // chevrons through tight bends
    for (let s = Math.ceil(sA / 24) * 24; s < sB; s += 24) {
      road.at(s, q);
      if (Math.abs(q.k) > 1 / 120 && !inside(s, 'tunnel', 10) && !inside(s, 'bridge', 10)) {
        const side = q.k > 0 ? -1 : 1;
        put(q.k > 0 ? 'sign_right' : 'sign_left', s, side * (E + SHOULDER + 1.7), 0, side * 0.35, 1, 0, 0, true);
      }
    }
    // rock faces, boulders, logs and stumps right beside the road
    if (earth) for (let s = Math.ceil(sA / 3.2) * 3.2; s < sB; s += 3.2) for (const side of [-1, 1]) {
      const kx = Math.round(s / 3.2), u = rand2(kx, side, p.seed + 31), v = rand2(kx, side, p.seed + 32), t2 = rand2(kx, side, p.seed + 33);
      if (inside(s, 'bridge', 12) || inside(s, 'tunnel', 16) || feats.some(f => f.type === 'lake' && f.side === side && s > f.s0 - 30 && s < f.s1 + 30)) continue;
      const rk = this.rocky(s, side), at = (kind: Kind, d: number, sc: number, sink: number, yaw: number) => { road.at(s, q); const x = q.x + Math.cos(q.h) * side * d, z = q.z + Math.sin(q.h) * side * d, y = t.query(x, z, 0, info, false).h; if (info.waterY > y - 0.3 && info.waterY > -1e8) return; out.push(x - ox, y - sink * sc - oy, z - oz, sc, yaw, t2, 0, K[kind]); };
      if (rk > 0.05) {
        if (u < rk * 0.86) at(v < 0.4 ? 'cliff_a' : v < 0.72 ? 'cliff_b' : 'cliff_c', E + SHOULDER + 3.1 + 1.3 * t2, 0.52 + 0.48 * v * rk + 0.22 * t2, 0.55, -q.h + Math.PI / 2 + (t2 - 0.5) * 1.5 + (u > 0.4 ? Math.PI : 0));
        if (v < rk * 0.75) at(u < 0.5 ? 'cliff_a' : 'cliff_c', E + SHOULDER + 7.4 + 2.6 * t2, 0.85 + 0.75 * u, 0.4, u * 6.28);
        if (t2 < rk * 0.7) at(v < 0.5 ? 'rock_a' : 'rock_b', E + 1.75 + u * 1.1, 0.35 + 0.55 * v, 0.2, v * 6.28);
      } else { road.at(s, q); const w = biomeAt(p, q.x, q.z).w; if (u < 0.028 * w[1]!) at('log', E + 5 + 9 * v, 0.7 + 0.5 * t2, 0.1, t2 * 6.28); else if (u < 0.06 * w[1]!) at('stump', E + 4 + 10 * v, 0.7 + 0.6 * t2, 0.1, t2 * 6.28); else if (u < 0.11 * w[1]!) at('boulder', E + 4.5 + 9 * v, 0.35 + 0.5 * t2, 0.35, t2 * 6.28); }
    }
    // info signs, pole lines and buildings
    const cellS = Math.floor(sA / 1024), r = new Rng(hash2(cellS, 7, p.seed));
    const poles = earth && r.next() < 0.45, pSide = r.next() < 0.5 ? 1 : -1;
    const signAt = cellS * 1024 + 150 + Math.floor(r.next() * 700);
    if (earth && signAt >= sA && signAt < sB && !inside(signAt, 'bridge', 20) && !inside(signAt, 'tunnel', 30)) put('sign_info', signAt, E + SHOULDER + 2.2, 0, 0, 1, 0, 0, true);
    if (poles) for (let s = Math.ceil(sA / 40) * 40; s < sB; s += 40) {
      if (!inside(s, 'bridge', 30) && !inside(s, 'tunnel', 60)) put('pole', s, pSide * (E + 10.5), -0.2, 0, 1, 0, 0, true);
    }
    const blds: Kind[] = earth ? ['house_a', 'house_b', 'barn', 'turbine', 'turbine'] : p.planet === 'mars' ? ['habitat', 'antenna', 'solar', 'habitat'] : p.planet === 'moon' ? ['lander', 'solar', 'antenna', 'habitat'] : p.planet === 'titan' ? ['probe', 'antenna', 'habitat'] : ['obelisk', 'obelisk'];
    const nb = 1 + Math.floor(r.next() * 3);
    let bs = cellS * 1024 + r.next() * 500;
    for (let k = 0; k < nb; k++) {
      bs += 60 + r.next() * 240;
      const kind = blds[Math.floor(r.next() * blds.length)]!;
      const side = r.next() < 0.5 ? 1 : -1, far = kind === 'turbine' ? 160 + r.next() * 260 : 34 + r.next() * 60, yaw = r.next() * 6.28, tint = r.next();
      if (bs < sA || bs >= sB) continue;
      road.at(bs, q);
      const x = q.x + Math.cos(q.h) * side * far, z = q.z + Math.sin(q.h) * side * far;
      const w = biomeAt(p, x, z).w;
      t.query(x, z, 0, info, false);
      const h0 = info.h, wet = info.waterY > h0 - 2 && info.waterY > -1e8;
      let lo = h0, hi = h0;
      for (const [a, b] of [[7, 7], [-7, 7], [7, -7], [-7, -7]] as const) { const y = t.query(x + a, z + b, 0, info, false).h; lo = Math.min(lo, y); hi = Math.max(hi, y); }
      const limit = kind === 'turbine' || kind === 'antenna' ? 9 : 2.6;
      if (wet || hi - lo > limit || (earth && w[2]! > 0.6 && kind !== 'house_b') || (earth && w[4]! > 0.5 && kind !== 'barn' && kind !== 'turbine')) continue;
      out.push(x - ox, lo - oy, z - oz, 1, kind === 'turbine' ? 0.6 : yaw, tint, 0, K[kind]);
    }
  }

  /** Strip between the road and a lake shore, kept open so that the water is seen. */
  private lakeView(x: number, z: number): boolean {
    for (const f of this.t.features(z)) if (f.type === 'lake') { const dx = x - f.x, dz = z - f.z, a = dx * Math.sin(f.h) - dz * Math.cos(f.h), l = (dx * Math.cos(f.h) + dz * Math.sin(f.h)) * f.side; if (Math.abs(a) < f.len * 1.05 && l > 3 && l < 95) return true; }
    return false;
  }

  /** Trees, bushes and rocks on a jittered grid. Positions are relative to the chunk corner. */
  scatter(x0: number, z0: number): Float32Array {
    const { t, p } = this, info = this.info, out: number[] = [], S = p.seed;
    const E = t.road.halfWidth;
    const earth = p.planet === 'earth', nyx = p.planet === 'nyx';
    const step = 8 / Math.sqrt(clamp(p.density, 0.15, 2.5));
    const n = Math.ceil(SCATTER / step);
    const gx0 = Math.floor(x0 / step), gz0 = Math.floor(z0 / step);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const gx = gx0 + i, gz = gz0 + j;
      const x = (gx + 0.12 + 0.76 * rand2(gx, gz, S + 1)) * step, z = (gz + 0.12 + 0.76 * rand2(gx, gz, S + 2)) * step;
      if (x < x0 || z < z0 || x >= x0 + SCATTER || z >= z0 + SCATTER) continue;
      const u = rand2(gx, gz, S + 3), v = rand2(gx, gz, S + 4), tint = rand2(gx, gz, S + 5), rot = rand2(gx, gz, S + 6) * 6.2832;
      const f = this.forest(x, z);
      const w = biomeAt(p, x, z).w;
      if (this.lakeView(x, z) && u < 0.93) continue;
      let kind: Kind | null = null, scale = 1, clear = 5.5, maxSlope = 0.75, sink = 0.1;
      if (earth) {
        const treeP = f * (0.75 * w[0]! + 0.92 * w[1]! + 0.8 * w[2]! + 0.55 * w[3]!) + 0.012 * w[0]! + 0.02 * w[1]! + 0.01 * w[2]! + 0.006 * w[3]! + 0.012 * w[4]!;
        if (u < treeP) {
          const m = noise2(x / 160, z / 160, S + 8) * 0.5 + 0.5, a = v * 0.6 + m * 0.4;
          if (w[4]! > 0.5) kind = 'acacia';
          else if (w[2]! > 0.5) kind = a < 0.75 ? 'spruce' : a < 0.9 ? 'pine' : 'birch';
          else if (w[3]! > 0.5) kind = a < 0.55 ? 'pine' : a < 0.8 ? 'birch' : 'spruce';
          else if (w[1]! > 0.5) kind = a < 0.20 ? 'spruce' : a < 0.48 ? 'oak' : a < 0.70 ? 'maple' : a < 0.92 ? 'birch' : 'pine';
          else kind = a < 0.4 ? 'oak' : a < 0.64 ? 'maple' : a < 0.86 ? 'birch' : 'pine';
          scale = 0.74 + 0.46 * rand2(gx, gz, S + 7);
          clear = w[1]! > 0.4 ? 2.5 + 1.2 * tint : kind === 'oak' || kind === 'maple' ? 6 : 4.5; scale *= w[0]! > 0.6 ? 0.8 : 1;
        } else {
          const b = rand2(gx, gz, S + 9);
          const bushP = 0.05 + 0.42 * f + 0.1 * w[3]! + 0.13 * w[4]!;
          const rockP = 0.012 + 0.06 * w[2]! + 0.03 * w[3]! + 0.05 * w[4]!;
          if (b < bushP) { kind = w[4]! > 0.5 ? (v < 0.86 ? 'sage' : 'cactus') : w[3]! > 0.5 ? 'heather' : v < 0.4 ? 'shrub2' : v < 0.75 ? 'shrub' : 'fern'; scale = 0.6 + 0.8 * v; clear = 2.6; }
          else if (b > 1 - rockP) { kind = v < 0.45 ? 'rock_a' : v < 0.85 ? 'rock_b' : 'boulder'; scale = 0.5 + 1.3 * tint * tint; clear = 3.5; maxSlope = 2; sink = 0.25; }
        }
      } else if (nyx) {
        if (u < f * 0.8 + 0.015) { kind = v < 0.55 ? 'glowcap' : 'frond'; scale = 0.6 + 0.9 * tint; clear = 6; }
        else { const b = rand2(gx, gz, S + 9); if (b < 0.16) { kind = 'tendril'; scale = 0.6 + v; clear = 2.6; } else if (b > 0.965) { kind = 'crystal'; scale = 0.6 + 1.6 * tint * tint; clear = 5; maxSlope = 2; } }
      } else {
        const b = rand2(gx, gz, S + 9), field = noise2(x / 90, z / 90, S + 8) * 0.5 + 0.5;
        const dens = p.planet === 'moon' ? 0.05 : p.planet === 'titan' ? 0.2 : 0.1;
        if (b < dens * (0.3 + 1.7 * field)) {
          kind = p.planet === 'titan' ? 'icestone' : v < 0.45 ? 'rock_a' : v < 0.88 ? 'rock_b' : 'boulder';
          scale = 0.35 + 1.5 * tint ** 3; clear = 2.8 + scale * 1.2; maxSlope = 2; sink = 0.2;
        }
      }
      if (!kind) continue;
      const q = t.query(x, z, 0, info);
      if (q.d < E + clear + (scale > 1 ? scale : 0) || q.onBridge) continue;
      if (q.waterY > -1e8 && q.h < q.waterY + 0.5) continue;
      if (q.tunnel > 0 && q.d < E + 9) continue;
      const h = q.d < E + VERGE ? q.h : t.meshHeight(x, z);
      const e = 2.5, hx = (t.meshHeight(x + e, z) - t.meshHeight(x - e, z)) / (2 * e), hz = (t.meshHeight(x, z + e) - t.meshHeight(x, z - e)) / (2 * e);
      const sl = Math.hypot(hx, hz);
      if (sl > maxSlope) continue;
      if (kind === 'spruce' && h > 420 + 80 * v) continue; // tree line
      out.push(x - x0, h - sink * scale * (1 + sl), z - z0, scale, rot, tint, 0, K[kind]);
    }
    return new Float32Array(out);
  }

  /** Dense undergrowth beside the road: ferns, shrubs, flowers and tall grass in natural drifts. */
  under(x0: number, z0: number): Float32Array {
    const { t, p } = this, info = this.info, S = p.seed + 900, E = t.road.halfWidth, out: number[] = [];
    if (p.planet !== 'earth' || t.road.nearest(x0 + GRASS / 2, z0 + GRASS / 2, 130, this.rp) > 92) return new Float32Array(0);
    const step = 1.0 / Math.sqrt(clamp(p.density, 0.3, 1.6)), n = Math.ceil(GRASS / step), gx0 = Math.floor(x0 / step), gz0 = Math.floor(z0 / step);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const gx = gx0 + i, gz = gz0 + j, x = (gx + rand2(gx, gz, S)) * step, z = (gz + rand2(gx, gz, S + 1)) * step;
      if (x < x0 || z < z0 || x >= x0 + GRASS || z >= z0 + GRASS) continue;
      const w = biomeAt(p, x, z).w, u = rand2(gx, gz, S + 2);
      const cover = 0.80 * w[1]! + 0.20 * w[0]! + 0.34 * w[2]! + 0.30 * w[3]! + 0.05 * w[4]!; if (u > cover) continue;
      const d = t.road.nearest(x, z, 46, this.rp); if (d < E + SHOULDER + 0.15 || d > E + 42) continue;
      const strip = 1 - 0.80 * smooth(E + 9, E + 26, d); if (u > cover * strip) continue;
      const v = rand2(gx, gz, S + 3), tint = rand2(gx, gz, S + 4), drift = noise2(x / 7, z / 7, S + 5), bloom = noise2(x / 13, z / 13, S + 6), edge = smooth(E + SHOULDER, E + SHOULDER + 2.2, d);
      let kind: Kind, sc: number; const low = w[1]! > 0.3 && this.lakeView(x, z);
      if (low && (v > 0.3 || bloom < 0.42)) { kind = v < 0.7 ? 'tallgrass' : 'fern'; sc = 0.28 + 0.2 * tint; }
      else if (w[4]! > 0.5) { kind = 'sage'; sc = 0.5 + 0.4 * v; }
      else if (bloom > 0.24 && v < 0.55 && (w[1]! + w[0]! + w[2]!) > 0.5) { kind = bloom > 0.42 || tint < 0.4 ? 'foxglove' : 'umbel'; sc = 0.6 + 0.5 * tint; }
      else if (w[1]! > 0.4 || w[2]! > 0.5) { kind = drift > 0.06 ? 'fern' : v < 0.30 ? 'shrub' : v < 0.52 ? 'shrub2' : v < 0.70 ? 'ivybush' : v < 0.86 ? 'tallgrass' : 'fern'; sc = (0.62 + 0.62 * tint) * (0.45 + 0.55 * edge); }
      else { kind = w[3]! > 0.5 && v < 0.6 ? 'heather' : v < 0.72 ? 'tallgrass' : 'shrub'; sc = 0.55 + 0.5 * tint; }
      let y: number; if (d < E + VERGE - 1) { const q = t.query(x, z, 0, info, false); if (q.tunnel > 0 || q.onBridge || (q.waterY > q.h - 0.1 && q.waterY > -1e8)) continue; y = q.h; } else { t.query(x, z, 0, info, false); if (info.waterY > info.h - 0.2 && info.waterY > -1e8) continue; y = t.meshHeight(x, z); }
      out.push(x - x0, y - 0.03, z - z0, sc, rand2(gx, gz, S + 7) * 6.2832, tint, 0, K[kind]);
    }
    return new Float32Array(out);
  }

  /** Grass tufts, x y z and packed (rotation + scale). Ordered randomly so a prefix is a lower density. */
  grass(x0: number, z0: number): Float32Array {
    const { t, p } = this, info = this.info, S = p.seed + 500, E = t.road.halfWidth;
    if (p.planet !== 'earth' && p.planet !== 'nyx') return new Float32Array(0);
    const step = 0.86, n = Math.floor(GRASS / step), items: number[][] = [];
    // skip tiles far from the road completely
    if (t.road.nearest(x0 + GRASS / 2, z0 + GRASS / 2, 130, this.rp) > 115) return new Float32Array(0);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const gx = Math.floor(x0 / step) + i, gz = Math.floor(z0 / step) + j;
      const x = x0 + (i + rand2(gx, gz, S)) * step, z = z0 + (j + rand2(gx, gz, S + 1)) * step;
      const w = biomeAt(p, x, z).w;
      const patch = noise2(x / 9, z / 9, S + 2) * 0.5 + 0.5;
      const cover = p.planet === 'nyx' ? 0.5 : (0.95 * w[0]! + 0.7 * w[1]! + 0.62 * w[2]! + 0.7 * w[3]! + 0.14 * w[4]!) * (0.45 + 0.75 * patch);
      if (rand2(gx, gz, S + 3) > cover) continue;
      const d = t.road.nearest(x, z, 40, this.rp);
      if (d < E + SHOULDER + 0.35) continue;
      let y: number;
      if (d < E + VERGE - 1) { const q = t.query(x, z, 0, info, false); if (q.tunnel > 0 || q.onBridge) continue; y = q.h; if (q.waterY > y - 0.1 && q.waterY > -1e8) continue; }
      else { y = t.meshHeight(x, z); const q = t.features(z); if (q.length) { t.query(x, z, 0, info, false); if (info.waterY > y - 0.15 && info.waterY > -1e8) continue; } }
      const edge = smooth(E + SHOULDER, E + SHOULDER + 2.6, d);
      const sc = (0.5 + 0.5 * rand2(gx, gz, S + 4)) * (0.45 + 0.55 * edge) * (0.7 + 0.5 * patch);
      items.push([x - x0, y, z - z0, Math.floor(rand2(gx, gz, S + 5) * 255) + clamp(sc / 1.3, 0, 0.99), rand2(gx, gz, S + 6)]);
    }
    items.sort((a, b) => a[4]! - b[4]!);
    const o = new Float32Array(items.length * 4);
    items.forEach((it, k) => o.set([it[0]!, it[1]!, it[2]!, it[3]!], k * 4));
    return o;
  }
}

function grid(rows: number, cols: number): MeshData {
  const n = rows * cols;
  return { pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), uv: new Float32Array(n * 2), idx: new Uint16Array(0) };
}
function gridIndex(rows: number, cols: number, skip: Uint8Array | null, flip: boolean, base = 0): Uint16Array {
  const o: number[] = [];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
    if (skip && (skip[a] || skip[b] || skip[d] || skip[e])) continue;
    if (flip) o.push(base + a, base + d, base + b, base + b, base + d, base + e);
    else o.push(base + a, base + b, base + d, base + b, base + e, base + d);
  }
  return new Uint16Array(o);
}
export { INST };
