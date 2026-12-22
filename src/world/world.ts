import * as THREE from 'three';
import type { WorldParams } from '../config/planets';
import { applyPalette, kerbMaterial, roadMaterial, terrainMaterial, tunnelMaterial, waterMaterial } from '../render/surfaces';
import { patch, U } from '../render/shared';
import { PLANET_IDS } from '../config/planets';
import { GRASS, GRID, INST, ROAD_NODES, SCATTER, TILE, tileIndices, TV, type MeshData, type RoadData, type TileData, type TunnelDef } from './build';
import { DS } from './road';
import { Terrain } from './terrain';
import type { Job } from './worker';

export interface WorldQuality { terrainRadius: number; roadAhead: number; treeRadius: number; grassRadius: number; underRadius: number; splitK: number }
interface Pending { id: number; job: Job; pri: number; done: (d: unknown) => void; cancelled: boolean }

/** Prioritised pool of chunk workers. */
class Pool {
  private workers: { w: Worker; busy: number }[] = [];
  private queue: Pending[] = [];
  private flight = new Map<number, Pending>();
  private results: (() => void)[] = [];
  private next = 1;
  private gen = 0;
  constructor(n: number) {
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      const e = { w, busy: 0 };
      w.onmessage = (m: MessageEvent<{ id: number; gen: number; data: unknown }>) => {
        e.busy--;
        const p = this.flight.get(m.data.id);
        this.flight.delete(m.data.id);
        if (p && !p.cancelled && m.data.gen === this.gen) this.results.push(() => p.done(m.data.data));
        this.pump();
      };
      this.workers.push(e);
    }
  }
  init(params: WorldParams): void {
    this.gen++;
    for (const p of this.queue) p.cancelled = true;
    for (const p of this.flight.values()) p.cancelled = true;
    this.queue = []; this.results = [];
    for (const e of this.workers) e.w.postMessage({ k: 'init', params, gen: this.gen } satisfies Job);
  }
  add(job: DistributiveOmit<Job, 'id'>, pri: number, done: (d: unknown) => void): Pending {
    const id = this.next++;
    const p: Pending = { id, job: { ...job, id } as Job, pri, done, cancelled: false };
    this.queue.push(p);
    return p;
  }
  pump(): void {
    if (!this.queue.length) return;
    const free = this.workers.filter(w => w.busy < 2);
    if (!free.length) return;
    this.queue = this.queue.filter(p => !p.cancelled);
    this.queue.sort((a, b) => b.pri - a.pri); // best last
    for (let k = 0; k < 2; k++) for (const e of free) {
      if (e.busy >= 2) continue;
      const p = this.queue.pop();
      if (!p) return;
      this.flight.set(p.id, p); e.busy++;
      e.w.postMessage(p.job);
    }
  }
  /** Apply finished chunks within a time budget. */
  apply(ms: number): void {
    const t = performance.now();
    while (this.results.length && performance.now() - t < ms) this.results.shift()!();
  }
  get load(): number { return this.queue.length + this.flight.size + this.results.length; }
}
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

interface Node { x: number; z: number; size: number; mesh: THREE.Mesh | null; job: Pending | null; kids: Node[] | null; seen: number }
export interface Scatter { x: number; z: number; data: Float32Array | null; job: Pending | null; user: unknown }
interface RoadChunk { i: number; job: Pending | null; data: RoadData | null; group: THREE.Group | null }

export interface WorldListener {
  scatterReady(c: Scatter): void;
  scatterGone(c: Scatter): void;
  roadReady(i: number, d: RoadData): void;
  roadGone(i: number): void;
  underReady(c: Scatter): void;
  underGone(c: Scatter): void;
  grassReady(c: Scatter): void;
  grassGone(c: Scatter): void;
}

/** Streams terrain, road, scatter and grass around the car; owns the floating origin. */
export class World {
  readonly group = new THREE.Group();
  readonly origin = new THREE.Vector3();
  terrain!: Terrain;
  params!: WorldParams;
  readonly halfWidth = { value: 3.7 };
  private readonly pool: Pool;
  private roots = new Map<string, Node>();
  private readonly index: THREE.BufferAttribute;
  private geoPool: THREE.Mesh[] = [];
  private readonly mat = { terrain: terrainMaterial(), road: roadMaterial(this.halfWidth), kerb: kerbMaterial(), tunnel: tunnelMaterial(), water: waterMaterial() };
  private roads = new Map<number, RoadChunk>();
  private scatter = new Map<string, Scatter>();
  private grass = new Map<string, Scatter>();
  private under = new Map<string, Scatter>();
  private waters = new Map<number, { mesh: THREE.Mesh; i: number }>();
  private tunnels = new Map<number, { def: TunnelDef; i: number }>();
  private readonly discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  private readonly rectGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  private frame = 0;
  private tick = 0;
  private readonly depthMat: THREE.MeshDepthMaterial;

  constructor(public q: WorldQuality, private readonly listener: WorldListener, workers = Math.max(2, Math.min(5, (navigator.hardwareConcurrency || 4) - 2))) {
    this.pool = new Pool(workers);
    this.index = new THREE.BufferAttribute(tileIndices(), 1);
    this.depthMat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { noFog: true, key: 'tdepth' });
  }

  reset(params: WorldParams): void {
    this.params = params;
    this.halfWidth.value = params.roadWidth / 2;
    for (const n of this.roots.values()) this.free(n);
    this.roots.clear();
    for (const c of this.roads.values()) this.freeRoad(c);
    this.roads.clear();
    for (const c of this.scatter.values()) this.listener.scatterGone(c);
    for (const c of this.grass.values()) this.listener.grassGone(c);
    for (const c of this.under.values()) this.listener.underGone(c);
    this.scatter.clear(); this.grass.clear(); this.under.clear();
    this.terrain = new Terrain(params);
    this.pool.init(params);
    applyPalette(params.planet, PLANET_IDS.indexOf(params.planet));
    this.mat.water.uniforms.uColor!.value.set({ earth: '#0d3a40', mars: '#000', moon: '#000', titan: '#1c0f05', nyx: '#0a3a4a' }[params.planet]);
    this.tick = 0;
  }

  /** Shift the render origin so nothing is ever far from zero. Returns true when it moved. */
  rebase(x: number, y: number, z: number): boolean {
    const o = this.origin;
    if (Math.abs(x - o.x) < 700 && Math.abs(z - o.z) < 700 && Math.abs(y - o.y) < 400) return false;
    o.set(Math.round(x / 256) * 256, Math.round(y / 64) * 64, Math.round(z / 256) * 256);
    const wrap = (v: number) => ((v % 8192) + 8192) % 8192;
    U.uOrg.value.set(wrap(o.x), wrap(o.z));
    return true;
  }
  /** Reposition everything after a rebase. */
  reposition(): void {
    const o = this.origin;
    for (const m of this.group.children) {
      const w = m.userData.world as THREE.Vector3 | undefined;
      if (w) { m.position.subVectors(w, o); m.updateMatrix(); m.updateMatrixWorld(true); }
    }
  }
  private place(m: THREE.Object3D, x: number, y: number, z: number): void {
    m.userData.world = new THREE.Vector3(x, y, z);
    m.position.set(x - this.origin.x, y - this.origin.y, z - this.origin.z);
    m.matrixAutoUpdate = false; m.updateMatrix(); m.updateMatrixWorld(true);
    this.group.add(m);
  }

  update(x: number, z: number, s: number, budgetMs = 2.5): void {
    this.frame++;
    this.pool.apply(budgetMs);
    if (this.tick-- <= 0) { this.tick = 5; this.plan(x, z, s); }
    this.pool.pump();
  }
  get pending(): number { return this.pool.load; }
  /** True once ground and road around the car exist. */
  ready(x: number, z: number, s: number): boolean {
    const i = Math.floor(s / DS / ROAD_NODES) * ROAD_NODES;
    for (const k of [i, i + ROAD_NODES, i + 2 * ROAD_NODES]) if (!this.roads.get(k)?.data) return false;
    let ok = false;
    const visit = (n: Node) => {
      if (x < n.x || z < n.z || x >= n.x + n.size || z >= n.z + n.size) return;
      if (n.size === TILE && n.mesh) ok = true;
      n.kids?.forEach(visit);
    };
    for (const n of this.roots.values()) visit(n);
    return ok;
  }

  private plan(x: number, z: number, s: number): void {
    const R = 2048, q = this.q;
    const r = Math.ceil(q.terrainRadius / R);
    const cx = Math.floor(x / R), cz = Math.floor(z / R);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const k = `${cx + i},${cz + j}`;
      let n = this.roots.get(k);
      const tx = (cx + i) * R, tz = (cz + j) * R;
      if (this.dist(x, z, tx, tz, R) > q.terrainRadius) continue;
      if (!n) { n = { x: tx, z: tz, size: R, mesh: null, job: null, kids: null, seen: 0 }; this.roots.set(k, n); }
      n.seen = this.frame;
      this.visit(n, x, z, true);
    }
    for (const [k, n] of this.roots) if (n.seen !== this.frame) { this.free(n); this.roots.delete(k); }

    // road
    const i0 = Math.floor((s - q.roadAhead * 0.45) / DS / ROAD_NODES), i1 = Math.floor((s + q.roadAhead) / DS / ROAD_NODES);
    for (let i = i0; i <= i1; i++) {
      const id = i * ROAD_NODES;
      if (this.roads.has(id)) continue;
      const c: RoadChunk = { i: id, job: null, data: null, group: null };
      this.roads.set(id, c);
      c.job = this.pool.add({ k: 'road', i: id }, Math.abs(id * DS - s) * 0.35 - 200, d => this.roadDone(c, d as RoadData));
    }
    for (const [id, c] of this.roads) if (id < (i0 - 2) * ROAD_NODES || id > (i1 + 2) * ROAD_NODES) { this.freeRoad(c); this.roads.delete(id); }

    this.ring(this.scatter, SCATTER, q.treeRadius, x, z, 'scatter', c => this.listener.scatterReady(c), c => this.listener.scatterGone(c), 40);
    this.ring(this.grass, GRASS, q.grassRadius, x, z, 'grass', c => this.listener.grassReady(c), c => this.listener.grassGone(c), 90);
    this.ring(this.under, GRASS, q.underRadius, x, z, 'under', c => this.listener.underReady(c), c => this.listener.underGone(c), 60);
    // keep only the closest tunnels in the shader
    const near = [...this.tunnels.values()].filter(t => t.def.s1 > s - 900 && t.def.s0 < s + 2600).sort((a, b) => Math.abs((a.def.s0 + a.def.s1) / 2 - s) - Math.abs((b.def.s0 + b.def.s1) / 2 - s))[0];
    const o = this.origin, W = this.halfWidth.value + 2;
    for (let k = 0; k < 4; k++) {
      const A = U.uTunA.value[k]!, B = U.uTunB.value[k]!;
      if (!near) { A.w = 0; continue; }
      const p = near.def.pts, a = k * 4, b = a + 4;
      A.set(p[a]! - o.x, p[a + 2]! - o.y, p[a + 1]! - o.z, W);
      B.set(p[b]! - o.x, p[b + 2]! - o.y, p[b + 1]! - o.z, k === 0 || k === 3 ? 1.2 : 0.6);
    }
    if (this.frame % 600 < 6) this.terrain.road.prune(s, 9000);
  }
  private ring(map: Map<string, Scatter>, size: number, radius: number, x: number, z: number, kind: 'scatter' | 'grass' | 'under', add: (c: Scatter) => void, del: (c: Scatter) => void, bias: number): void {
    const r = Math.ceil(radius / size), cx = Math.floor(x / size), cz = Math.floor(z / size);
    if (radius > 0) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const tx = (cx + i) * size, tz = (cz + j) * size, d = this.dist(x, z, tx, tz, size);
      const k = `${cx + i},${cz + j}`;
      if (d > radius || map.has(k)) continue;
      const c: Scatter = { x: tx, z: tz, data: null, job: null, user: null };
      map.set(k, c);
      c.job = this.pool.add({ k: kind, x: tx, z: tz }, d * (kind !== 'scatter' ? 1.5 : 0.6) + bias, dd => { c.job = null; c.data = dd as Float32Array; add(c); });
    }
    for (const [k, c] of map) if (this.dist(x, z, c.x, c.z, size) > radius + size * 0.8) { if (c.job) c.job.cancelled = true; if (c.data) del(c); map.delete(k); }
  }
  private dist(x: number, z: number, tx: number, tz: number, s: number): number {
    return Math.hypot(Math.max(tx - x, 0, x - tx - s), Math.max(tz - z, 0, z - tz - s));
  }

  // --- terrain quadtree
  private request(n: Node, x: number, z: number): void {
    if (n.mesh || n.job) return;
    n.job = this.pool.add({ k: 'tile', x: n.x, z: n.z, size: n.size }, this.dist(x, z, n.x, n.z, n.size) - n.size * 0.25, d => { n.job = null; n.mesh = this.tileMesh(n, d as TileData); n.mesh.visible = false; });
  }
  /** Returns true when the node's area is fully covered. */
  private visit(n: Node, x: number, z: number, show: boolean): boolean {
    const want = n.size > TILE && this.dist(x, z, n.x, n.z, n.size) < n.size * this.q.splitK;
    if (want) {
      if (!n.kids) {
        const h = n.size / 2;
        n.kids = [[0, 0], [h, 0], [0, h], [h, h]].map(([a, b]) => ({ x: n.x + a!, z: n.z + b!, size: h, mesh: null, job: null, kids: null, seen: 0 }));
      }
      const all = n.kids.every(k => this.covered(k));
      if (!all) { if (!n.mesh && n.size >= 1024) this.request(n, x, z); }
      const showKids = show && (all || !n.mesh);
      let ok = true;
      for (const k of n.kids) ok = this.visit(k, x, z, showKids) && ok;
      if (n.mesh) n.mesh.visible = show && !showKids;
      return ok || !!n.mesh;
    }
    this.request(n, x, z);
    if (n.mesh) {
      n.mesh.visible = show;
      if (n.kids) { n.kids.forEach(k => this.free(k)); n.kids = null; }
      return true;
    }
    if (n.kids) { let ok = true; for (const k of n.kids) { const c = this.covered(k); this.show(k, show); ok &&= c; } return ok; }
    return false;
  }
  private covered(n: Node): boolean { return !!n.mesh || (!!n.kids && n.kids.every(k => this.covered(k))); }
  private show(n: Node, v: boolean): void { if (n.kids && n.kids.every(k => this.covered(k))) { if (n.mesh) n.mesh.visible = false; n.kids.forEach(k => this.show(k, v)); } else if (n.mesh) n.mesh.visible = v; }

  private tileMesh(n: Node, d: TileData): THREE.Mesh {
    let m = this.geoPool.pop();
    if (!m) {
      const g = new THREE.BufferGeometry(), c = TV * TV;
      g.setIndex(this.index);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(c * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(c * 4), 4, true));
      g.setAttribute('aMorph', new THREE.BufferAttribute(new Float32Array(c * 2), 2));
      g.setAttribute('aMask', new THREE.BufferAttribute(new Uint8Array(c * 4), 4, true));
      g.setAttribute('aMask2', new THREE.BufferAttribute(new Uint8Array(c * 4), 4, true));
      g.boundingSphere = new THREE.Sphere(); g.boundingBox = new THREE.Box3();
      m = new THREE.Mesh(g, this.mat.terrain);
      m.receiveShadow = true; m.customDepthMaterial = this.depthMat;
    }
    const g = m.geometry;
    const set = (k: string, a: ArrayLike<number>) => { const t = g.getAttribute(k) as THREE.BufferAttribute; t.array.set(a); t.needsUpdate = true; };
    set('position', d.pos); set('normal', d.nor); set('aMask', d.mask); set('aMask2', d.mask2);
    const mo = g.getAttribute('aMorph') as THREE.BufferAttribute;
    for (let i = 0; i < d.morph.length; i++) { mo.array[i * 2] = d.morph[i]!; mo.array[i * 2 + 1] = n.size >= 2048 ? 0 : n.size * this.q.splitK; }
    mo.needsUpdate = true;
    g.boundingBox!.min.set(0, d.minY - 6, 0); g.boundingBox!.max.set(n.size, d.maxY + 6, n.size);
    g.boundingBox!.getBoundingSphere(g.boundingSphere!);
    m.castShadow = n.size === TILE;
    this.place(m, n.x, 0, n.z);
    return m;
  }
  private free(n: Node): void {
    if (n.job) { n.job.cancelled = true; n.job = null; }
    if (n.mesh) { this.group.remove(n.mesh); this.geoPool.push(n.mesh); n.mesh = null; }
    n.kids?.forEach(k => this.free(k));
    n.kids = null;
    while (this.geoPool.length > 260) this.geoPool.pop()!.geometry.dispose();
  }

  // --- road
  private meshOf(d: MeshData, m: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2));
    if (d.mask && d.mask2) {
      g.setAttribute('aMask', new THREE.BufferAttribute(d.mask, 4, true)); g.setAttribute('aMask2', new THREE.BufferAttribute(d.mask2, 4, true));
      g.setAttribute('aMorph', new THREE.BufferAttribute(new Float32Array((d.pos.length / 3) * 2), 2));
    }
    g.setIndex(new THREE.BufferAttribute(d.idx, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    return mesh;
  }
  private roadDone(c: RoadChunk, d: RoadData): void {
    c.job = null; c.data = d;
    const g = new THREE.Group();
    // terrain textures repeat every 128 m, so verge vertices are stored relative to a snapped corner
    const sx = Math.round(d.ox / TILE) * TILE, sz = Math.round(d.oz / TILE) * TILE;
    for (const m of [d.road, d.verge, d.kerb, d.tunnel]) if (m) for (let i = 0; i < m.pos.length; i += 3) { m.pos[i]! += d.ox - sx; m.pos[i + 2]! += d.oz - sz; }
    const road = this.meshOf(d.road, this.mat.road);
    road.renderOrder = -1;
    g.add(road, this.meshOf(d.verge, this.mat.terrain));
    if (d.kerb) { const k = this.meshOf(d.kerb, this.mat.kerb); k.castShadow = true; g.add(k); }
    if (d.tunnel) { const t = this.meshOf(d.tunnel, this.mat.tunnel); t.castShadow = true; g.add(t); }
    c.group = g;
    this.place(g, sx, d.oy, sz);
    for (const w of d.water) {
      const m = new THREE.Mesh(w.round ? this.discGeo : this.rectGeo, this.mat.water);
      m.scale.set(w.sx, 1, w.sz); m.rotation.y = -w.h; m.renderOrder = 5;
      this.place(m, w.x, w.y, w.z);
      this.waters.set(w.id, { mesh: m, i: c.i });
    }
    for (const t of d.tunnels) this.tunnels.set(t.id, { def: t, i: c.i });
    this.listener.roadReady(c.i, d);
  }
  private freeRoad(c: RoadChunk): void {
    if (c.job) c.job.cancelled = true;
    if (c.group) { this.group.remove(c.group); c.group.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); }
    for (const [k, w] of this.waters) if (w.i === c.i) { this.group.remove(w.mesh); this.waters.delete(k); }
    for (const [k, t] of this.tunnels) if (t.i === c.i) this.tunnels.delete(k);
    if (c.data) this.listener.roadGone(c.i);
  }
  isInTunnel(s: number): number {
    for (const t of this.tunnels.values()) if (s > t.def.s0 && s < t.def.s1) return Math.min(1, (s - t.def.s0) / 14, (t.def.s1 - s) / 14);
    return 0;
  }
  get stats() { return { tiles: this.group.children.length, roads: this.roads.size, scatter: this.scatter.size, grass: this.grass.size, pool: this.geoPool.length, pending: this.pool.load }; }
}
export { GRID, INST };
