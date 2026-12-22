import * as THREE from 'three';
import { patch } from '../render/shared';
import { newRoadPoint, roadSurface } from '../world/road';
import type { World } from '../world/world';

const COLORS = ['#b9bdbd', '#24292d', '#7b1f20', '#2b4a63', '#e0ddd3', '#4a5a44'];
interface Car { s: number; dir: 1 | -1; v: number; cruise: number; color: THREE.Color; on: boolean }

/** Sparse, polite traffic: kinematic cars on the spline, drawn from the LOD models. */
export class Traffic {
  readonly group = new THREE.Group();
  private readonly cars: Car[] = []; private meshes: THREE.InstancedMesh[] = [];
  enabled = false;
  private readonly p = newRoadPoint(); private readonly m = new THREE.Matrix4(); private readonly q = new THREE.Quaternion(); private readonly e = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly v = new THREE.Vector3(); private readonly one = new THREE.Vector3(1, 1, 1);
  constructor() { for (let i = 0; i < 7; i++) this.cars.push({ s: 0, dir: i % 5 < 2 ? 1 : -1, v: 20, cruise: 22.5 + (i * 7) % 6, color: new THREE.Color(COLORS[i % COLORS.length]), on: false }); }
  load(lods: THREE.Object3D[]): void {
    const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.25 }), {
      key: 'traffic', cover: true, vertPars: 'attribute float aKind; varying float vK;', vert: 'vK=aKind;', fragPars: 'varying float vK; uniform float uLamp;', uniforms: { uLamp: this.lamp },
      emissive: 'if(vK>.5) totalEmissiveRadiance+=(vK<1.5?vec3(1.,.95,.86)*(4.+26.*uLamp):vec3(1.,.03,.02)*(1.+5.*uLamp));',
    });
    for (const root of lods) {
      root.updateMatrixWorld(true); const P: number[] = [], N: number[] = [], C: number[] = [], K: number[] = [], I: number[] = []; const v = new THREE.Vector3(), nm = new THREE.Matrix3();
      const add = (o: THREE.Mesh, M: THREE.Matrix4) => { const g = o.geometry as THREE.BufferGeometry, mt = o.material as THREE.MeshStandardMaterial, base = P.length / 3, a = g.getAttribute('position')!, n = g.getAttribute('normal')!; nm.getNormalMatrix(M); const k = mt.name === 'led_white' || mt.name === 'led_drl' ? 1 : mt.name === 'led_red' ? 2 : 0, c = mt.name === 'paint' ? new THREE.Color(1, 1, 1) : mt.name.startsWith('glass') ? new THREE.Color(0.01, 0.012, 0.014) : mt.color; const tag = mt.name === 'paint' ? 0 : -1; for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(M); P.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z); C.push(c.r, c.g, c.b); K.push(k || tag); } const ix = g.index!; for (let i = 0; i < ix.count; i++) I.push(base + ix.getX(i)); };
      root.traverse(o => { if (!(o instanceof THREE.Mesh)) return; let top: THREE.Object3D = o; while (top.parent && top.parent !== root) top = top.parent; if (/wheel/.test(top.name || o.name)) { for (const s of [-1, 1]) for (const z of [-1.5, 1.45]) add(o, new THREE.Matrix4().makeTranslation(s * 0.83, 0.34, z).multiply(new THREE.Matrix4().makeRotationY(s < 0 ? Math.PI : 0)).multiply(o.matrixWorld)); } else add(o, o.matrixWorld); });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I);
      const im = new THREE.InstancedMesh(g, mat, 7); im.frustumCulled = false; im.castShadow = im.receiveShadow = true; im.count = 0; for (let i = 0; i < 7; i++) im.setColorAt(i, this.cars[i]!.color); this.meshes.push(im); this.group.add(im);
    }
  }
  readonly lamp = { value: 0 };
  /** Returns the gap to the next car in our lane and its speed. */
  readonly ahead = { gap: 1e9, speed: 0 };
  /** Advance the cars. Runs on the physics clock, so it behaves the same at any frame rate. */
  simulate(dt: number, w: World, s: number, d: number, speed: number): void {
    this.ahead.gap = 1e9; const road = w.terrain.road, E = road.halfWidth;
    for (const c of this.cars) {
      if (!this.enabled) { c.on = false; continue; }
      const rel = c.s - s;
      if (!c.on || rel > 1700 || rel < -500) { c.on = true; c.s = s + (c.dir > 0 && Math.random() < 0.35 ? -350 : 700 + Math.random() * 950); c.v = c.cruise; if (this.cars.some(o => o !== c && o.on && o.dir === c.dir && Math.abs(o.s - c.s) < 60)) { c.on = false; continue; } }
      road.at(c.s + c.dir * 25, this.p); let want = Math.min(c.cruise, Math.sqrt(2.4 / Math.max(1e-4, Math.abs(this.p.k)))); const lane = c.dir > 0 ? E / 2 : -E / 2;
      const near = (c.s - s) * -c.dir; if (near > 0 && near < 45 && Math.abs(d - lane) < 1.9) want = Math.min(want, Math.max(0, speed * c.dir + (near - 9) * 0.4)); // brake for the player
      for (const o of this.cars) { const g = (o.s - c.s) * c.dir; if (o !== c && o.on && o.dir === c.dir && g > 0 && g < 40) want = Math.min(want, o.v * Math.min(1, g / 30)); }
      c.v += Math.max(-5 * dt, Math.min(1.6 * dt, want - c.v)); c.s += c.v * c.dir * dt;
      if (c.dir > 0 && c.s > s && c.s - s < this.ahead.gap) { this.ahead.gap = c.s - s - 4.8; this.ahead.speed = c.v; }
    }
  }
  update(w: World, s: number, night: number): void {
    this.lamp.value = night; const counts = this.meshes.map(() => 0), road = w.terrain.road, E = road.halfWidth;
    for (const c of this.cars) {
      if (!c.on) continue; const lane = c.dir > 0 ? E / 2 : -E / 2, D = Math.abs(c.s - s), li = D < 160 || this.meshes.length < 2 ? 0 : 1, im = this.meshes[li]; if (!im || D > 1500) continue;
      road.at(c.s, this.p); const x = this.p.x + Math.cos(this.p.h) * lane, z = this.p.z + Math.sin(this.p.h) * lane; this.v.set(x - w.origin.x, roadSurface(this.p, lane) - w.origin.y, z - w.origin.z);
      this.e.set(Math.atan(this.p.g) * c.dir, -this.p.h + (c.dir < 0 ? Math.PI : 0), -this.p.bank * c.dir); this.m.compose(this.v, this.q.setFromEuler(this.e), this.one); const k = counts[li]!++; im.setMatrixAt(k, this.m); im.setColorAt(k, c.color);
    }
    this.meshes.forEach((im, i) => { im.count = counts[i]!; im.visible = im.count > 0; if (im.count) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } });
  }
  /** Nearby cars as (s, lateral) boxes for collisions. */
  near(s: number, halfWidth: number): { s: number; d: number; v: number }[] { return this.cars.filter(c => c.on && Math.abs(c.s - s) < 12).map(c => ({ s: c.s, d: c.dir * halfWidth / 2, v: c.v * c.dir })); }
}
