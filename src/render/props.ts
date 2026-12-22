import * as THREE from 'three';
import type { RoadData } from '../world/build';
import { INST, KIND_ID, KINDS, TREE_COUNT, type Kind } from '../world/kinds';
import type { Scatter, World } from '../world/world';
import { GLSL_COMMON, patch, U, type PatchOptions } from './shared';
import { GROUND_GLSL } from './surfaces';

export interface PropQuality { lod0: number; lod1: number; grass: number; grassDensity: number; far: number }

/** Visible range per kind (metres) before quality scaling. Trees continue as impostors. */
const RANGE: Partial<Record<Kind, number>> = {
  bush: 210, heather: 130, sage: 170, cactus: 320, rock_a: 260, rock_b: 260, boulder: 700, crystal: 600, tendril: 140, icestone: 260,
  rail: 620, post: 420, sign_left: 420, sign_right: 420, sign_info: 700, pole: 800, deck: 1800, pier: 1800, portal: 1800,
  house_a: 2200, house_b: 2200, barn: 2200, turbine: 5000, habitat: 2200, lander: 2000, antenna: 2200, solar: 1200, probe: 900, obelisk: 2600,
};
const SOLID: Partial<Record<Kind, number>> = { oak: 0.45, birch: 0.2, maple: 0.34, spruce: 0.28, pine: 0.32, acacia: 0.24, glowcap: 0.4, frond: 0.24, cactus: 0.2, rock_a: 0.7, rock_b: 0.7, boulder: 1.9, crystal: 0.7, pole: 0.17, house_a: 5.2, house_b: 5.6, barn: 7, turbine: 2.2, habitat: 4.6, lander: 3.4, antenna: 1.4, solar: 1.2, probe: 0.9, obelisk: 1 };
const MAX_RANGE = 5000;

const SEASON_GLSL = /* glsl */ `
// c: class*8, slot: species slot, t: per-instance tint, l: per-leaf random
vec3 foliageTint(vec3 base, float c, float slot, float t, float l){
  float s=mod(uSeason,4.); vec4 w=max(vec4(0.),1.-abs(vec4(s,s-1.,s-2.,s-3.))); w.x+=max(0.,s-3.);
  if(uPlanet>.5) return base;
  vec3 su=base*mix(.86,1.16,t);
  vec3 sp=mix(base*vec3(1.32,1.42,1.05),vec3(.55,.33,.37),step(.22,slot)*step(slot,.42)*step(.80,t)*.9);
  vec3 a0=mix(vec3(.30,.115,.022),vec3(.36,.21,.035),t), a1=mix(vec3(.46,.31,.035),vec3(.38,.33,.06),t), a2=mix(vec3(.44,.075,.020),vec3(.48,.20,.025),t);
  vec3 au=slot<.2?a0:slot<.5?a1:a2; au*=.72+.6*l; au=mix(au,su,step(.78,fract(t*7.3+l*.35))*.6);
  vec3 wi=vec3(.16,.10,.05)*(.7+.5*l);
  if(c>2.5){ sp=su*vec3(1.08,1.12,1.); au=su*vec3(1.05,.95,.9); wi=su*vec3(.86,.9,.98); }
  if(slot>.85) { au=mix(su,vec3(.26,.22,.09),.5); wi=au; }
  return sp*w.x+su*w.y+au*w.z+wi*w.w;
}
float leafDrop(float slot){ // fraction of leaves gone
  if(uPlanet>.5||slot>.85) return 0.;
  float s=mod(uSeason,4.); float a=smoothstep(1.7,2.9,s)*.98; float b=1.-smoothstep(3.1,3.95,s); return s<3.?a:min(.98,b*.98);
}
float dith(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); }
`;
const VERT_PARS = /* glsl */ `
attribute vec4 iA,iB,_col,_fx; varying vec4 vC,vF; varying vec3 vI; varying float vDist; uniform vec4 uLod; uniform float uRoadHalf;
#ifndef USE_UV
varying vec2 vPuv; 
#else
varying vec2 vPuv;
#endif
mat2 ry; vec3 iPitch(vec3 p){ float c=cos(iB.z),s=sin(iB.z); return vec3(p.x,p.y*c-p.z*s,p.y*s+p.z*c); }
vec3 iRoll(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(p.x*c-p.y*s,p.x*s+p.y*c,p.z); }
`;
const VERT_N = /* glsl */ `
{ float c=cos(iB.x),s=sin(iB.x); ry=mat2(c,-s,s,c);
#ifdef K_ROLL
  objectNormal=iRoll(objectNormal,-iB.y);
#endif
  objectNormal=iPitch(objectNormal); objectNormal.xz=ry*objectNormal.xz; }`;
const VERT = /* glsl */ `
{ vec3 q=position; float cls=floor(_col.a*8.+.5);
#ifdef K_WIDE
  q.x+=sign(q.x)*step(2.8,abs(q.x))*(uRoadHalf-3.7);
#endif
#ifdef K_TALL
  if(q.y<-1.6) q.y-=max(0.,iB.y-3.1);
#endif
  if(cls>6.5){ float a=uTime*(.55+.5*uWind.z); vec2 h=q.xy-vec2(0.,82.); float c=cos(a),s=sin(a); q.xy=vec2(0.,82.)+vec2(h.x*c-h.y*s,h.x*s+h.y*c); }
  q*=iA.w;
#ifdef K_ROLL
  q=iRoll(q,-iB.y);
#endif
  q=iPitch(q); q.xz=ry*q.xz;
  vec3 w=iA.xyz+q; vec3 wp=(modelMatrix*vec4(iA.xyz,1.)).xyz;
  if(cls>1.5&&_fx.g>0.){ float ph=dot(wp.xz+uOrg,vec2(.071,.053)); float g=uWind.z*(.55+.45*sin(uTime*.9+ph)); float sway=_fx.g*_fx.g*iA.w;
    w.xz+=uWind.xy*sway*g*.22; float f=_fx.g*uWind.z*.055*iA.w; w+=vec3(sin(uTime*5.1+position.x*3.+ph*9.),sin(uTime*6.3+position.z*2.7),cos(uTime*4.7+position.y*3.+ph*7.))*f; }
  transformed=w; vC=vec4(_col.rgb,cls); vF=_fx; vPuv=uv; vI=vec3(iB.y,fract(iB.y*13.7+iA.w*3.1),0.); vDist=distance(wp,uEye); }`;
const FRAG_PARS = `varying vec4 vC,vF; varying vec3 vI; varying float vDist; varying vec2 vPuv; uniform sampler2D uFoliage; uniform vec4 uLod; ${SEASON_GLSL}`;
const FRAG_CUT = /* glsl */ `
  { float d=dith(); if(uLod.x>0.&&smoothstep(uLod.x-uLod.y,uLod.x,vDist)<d) discard; if(smoothstep(uLod.z-uLod.w,uLod.z,vDist)>=d) discard; }
  float leaf=step(1.5,vC.a)*step(vC.a,3.5); vec4 tx=vC.a>.5&&vC.a<3.5?texture2D(uFoliage,vPuv):vec4(1.);
  if(leaf>.5){ vec2 px=vPuv*2048.; float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px))))); if(tx.a*(1.+mip*.28)<.45) discard; if(vC.a<2.5&&vF.r<leafDrop(vF.a)) discard; }`;

function propOptions(foliage: { value: THREE.Texture | null }, lod: THREE.Vector4, half: { value: number }, defs: string, key: string): PatchOptions {
  return {
    key: 'prop' + key, uniforms: { uFoliage: foliage, uLod: { value: lod }, uRoadHalf: half },
    vertPars: defs + VERT_PARS, vertNormal: VERT_N, vert: VERT, fragPars: FRAG_PARS,
    color: `${FRAG_CUT}
      vec3 al=vC.rgb*tx.rgb; if(leaf>.5) al=foliageTint(vC.rgb,vC.a,vF.a,vI.x,vF.r)*tx.rgb*1.55;
      if(uPlanet>.5&&vF.a>.95&&vC.a>.5&&vC.a<1.5) al*=uPal[2]*2.6; 
      if(uPlanet<.5&&vF.a>.95&&vC.a>.5&&vC.a<1.5&&uBiome.w>.01) al*=mix(vec3(1.),vec3(.95,.62,.42),uBiome.w);
      al*=mix(.55,1.,vF.b); diffuseColor=vec4(al,1.);
      float up=normalize(vEvNor).y; float sn=uSnow*smoothstep(.25,.75,up+(leaf>.5?.35:0.)+.4*(texture2D(uNoise,vEvPos.xz*.21+vPuv).g-.5)); if(vC.a>3.5&&vC.a<4.5) sn*=.3;
      diffuseColor.rgb*=1.-.28*uWet*(1.-leaf*.5); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.86,.92),sn*(leaf>.5?.72:.95));`,
    rough: `roughnessFactor=vC.a>4.5&&vC.a<5.5?.42:leaf>.5?.72:.85; metalnessFactor=vC.a>4.5&&vC.a<5.5?.85*(1.-sn):0.; roughnessFactor=mix(roughnessFactor,.35,uWet*.5*(1.-sn));`,
    normal: 'if(leaf>.5) normal=normalize(vNormal);',
    emissive: `if(vC.a>3.5&&vC.a<4.5){ float on=uPlanet>3.5?.25+.75*uNight:vF.a>.85?uNight*step(.3,vI.y):smoothstep(.0,.3,uNight+.15); totalEmissiveRadiance+=vC.rgb*on*(uPlanet>3.5?.85:2.2); }
      if(vC.a>5.5&&vC.a<6.5) totalEmissiveRadiance+=vC.rgb*.02;`,
    final: `if(leaf>.5){ float back=pow(max(dot(normalize(vEvPos-cameraPosition),uSunDir),0.),3.); outgoingLight+=diffuseColor.rgb*uSunCol*(.06+.42*back)*vF.b*cloudShadow(vEvPos)*step(0.,uSunDir.y)*(1.-uSnow*.5); }`,
  };
}

interface Pool { mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; n: number; cap: number }
interface Source { wx: number; wy: number; wz: number; r: number; data: Float32Array; kinds: Map<number, number[]> }

const IMP_W = 128, IMP_H = 256, YAWS = 8;

/** Draws every instanced object in the world: near meshes from pooled buffers, far trees as impostors, grass tufts. */
export class Props {
  readonly group = new THREE.Group();
  private geos = new Map<string, THREE.BufferGeometry>();
  private pools = new Map<string, Pool>();
  private sources = new Map<object | number, Source>();
  private readonly foliage = { value: null as THREE.Texture | null };
  private impostorMat!: THREE.MeshStandardMaterial;
  private impGeo!: THREE.BufferGeometry;
  private readonly dims: THREE.Vector4[] = [];
  private grassGeo: THREE.BufferGeometry[] = [];
  private grassMat!: THREE.MeshStandardMaterial;
  private last = new THREE.Vector3(1e9, 0, 0);
  private dirty = true;
  readonly impRange = { value: new THREE.Vector4() };
  private readonly grassU = { value: new THREE.Vector4() };
  constructor(private readonly world: World, public q: PropQuality) {}

  load(root: THREE.Object3D, foliage: THREE.Texture, r: THREE.WebGLRenderer): void {
    this.foliage.value = foliage;
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const src = o.geometry as THREE.BufferGeometry, g = new THREE.BufferGeometry();
      const p = src.getAttribute('position'), pos = new Float32Array(p.count * 3), v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).toArray(pos, i * 3);
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      for (const k of ['normal', 'uv', '_col', '_fx']) {
        const a = src.getAttribute(k); if (!a) continue;
        const n = a.itemSize, d = new Float32Array(a.count * n);
        for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) d[i * n + c] = a.getComponent(i, c);
        g.setAttribute(k, new THREE.BufferAttribute(d, n));
      }
      g.setIndex(src.index);
      g.computeBoundingBox();
      this.geos.set(o.name, g);
    });
    this.buildImpostors(r);
    this.buildGrass();
    this.dirty = true;
  }
  get ready(): boolean { return this.geos.size > 0; }

  private ranges(kind: Kind, lod: number): THREE.Vector4 {
    const { lod0, lod1, far } = this.q;
    if (KIND_ID[kind] < TREE_COUNT) return lod === 0 ? new THREE.Vector4(0, 1, lod0, lod0 * 0.16) : new THREE.Vector4(lod0, lod0 * 0.16, lod1, lod1 * 0.12);
    const R = (RANGE[kind] ?? 300) * Math.min(1.4, far), has1 = this.geos.has(`${kind}_lod1`);
    if (!has1) return new THREE.Vector4(0, 1, R, R * 0.12);
    return lod === 0 ? new THREE.Vector4(0, 1, lod0, 6) : new THREE.Vector4(lod0, 6, R, R * 0.18);
  }
  private pool(kind: Kind, lod: number): Pool | null {
    const key = `${kind}_lod${lod}`;
    let p = this.pools.get(key);
    if (p) return p;
    const base = this.geos.get(key);
    if (!base) return null;
    const cap = 64;
    const geo = new THREE.InstancedBufferGeometry();
    for (const k of Object.keys(base.attributes)) geo.setAttribute(k, base.getAttribute(k)!);
    geo.setIndex(base.index);
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', a); geo.setAttribute('iB', b); geo.instanceCount = 0;
    const defs = (kind === 'deck' || kind === 'portal' ? '#define K_WIDE\n' : '') + (kind === 'pier' ? '#define K_TALL\n' : '') + (kind === 'deck' ? '#define K_ROLL\n' : '');
    const lodv = this.ranges(kind, lod), opt = propOptions(this.foliage, lodv, this.world.halfWidth, defs, defs.replace(/\W|define/g, ''));
    const mat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), opt);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.receiveShadow = true;
    mesh.castShadow = !['heather', 'tendril', 'post', 'turbine'].includes(kind);
    mesh.customDepthMaterial = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), {
      key: 'propd' + defs.replace(/\W|define/g, ''), uniforms: opt.uniforms!, noFog: true, vertPars: '#include <beginnormal_vertex>\n'.slice(0, 0) + defs + VERT_PARS,
      vert: `vec3 objectNormal=vec3(0.,1.,0.);${VERT_N}${VERT}`, fragPars: FRAG_PARS, color: '',
    });
    // the depth shader has no color_fragment stage: cut leaves after its alpha map stage instead
    const dm = mesh.customDepthMaterial, before = dm.onBeforeCompile;
    dm.onBeforeCompile = (s, r) => {
      before.call(dm, s, r);
      s.vertexShader = s.vertexShader.replace(/vEvPos=\(modelMatrix[^;]*;\s*vEvNor=[^;]*;/, '').replace('varying vec3 vEvPos;varying vec3 vEvNor;', '');
      s.fragmentShader = s.fragmentShader.replace('varying vec3 vEvPos;varying vec3 vEvNor;', '').replace('#include <alphamap_fragment>', `
        { if(vDist>uLod.z||vDist<uLod.x-uLod.y*.5) discard; float leaf=step(1.5,vC.a)*step(vC.a,3.5); if(leaf>.5){ if(texture2D(uFoliage,vPuv).a<.4) discard; if(vC.a<2.5&&vF.r<leafDrop(vF.a)) discard; } }`);
    };
    mesh.userData.lodv = lodv; mesh.userData.kind = kind; mesh.userData.lod = lod;
    p = { mesh, geo, a, b, n: 0, cap };
    this.group.add(mesh);
    this.pools.set(key, p);
    return p;
  }
  setQuality(q: PropQuality): void {
    this.q = q;
    for (const p of this.pools.values()) (p.mesh.userData.lodv as THREE.Vector4).copy(this.ranges(p.mesh.userData.kind as Kind, p.mesh.userData.lod as number));
    this.dirty = true;
  }
  private push(p: Pool, x: number, y: number, z: number, d: Float32Array, i: number): void {
    if (p.n >= p.cap) {
      p.cap *= 2;
      for (const k of ['a', 'b'] as const) {
        const na = new THREE.InstancedBufferAttribute(new Float32Array(p.cap * 4), 4); na.setUsage(THREE.DynamicDrawUsage);
        (na.array as Float32Array).set(p[k].array as Float32Array); p[k] = na; p.geo.setAttribute(k === 'a' ? 'iA' : 'iB', na);
      }
      p.geo.dispose(); // force the VAO to pick up the larger buffers
    }
    const o = p.n * 4, a = p.a.array, b = p.b.array;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = d[i + 3]!;
    b[o] = d[i + 4]!; b[o + 1] = d[i + 5]!; b[o + 2] = d[i + 6]!; b[o + 3] = 0;
    p.n++;
  }

  // ---- world events
  private addSource(key: object | number, wx: number, wy: number, wz: number, r: number, data: Float32Array): Source {
    const kinds = new Map<number, number[]>();
    for (let i = 0; i < data.length; i += INST) { const k = data[i + 7]!; let l = kinds.get(k); if (!l) kinds.set(k, (l = [])); l.push(i); }
    const s = { wx, wy, wz, r, data, kinds };
    this.sources.set(key, s); this.dirty = true;
    return s;
  }
  roadReady(i: number, d: RoadData): void { if (d.inst.length) this.addSource(i, d.ox, d.oy, d.oz, 130, d.inst); }
  roadGone(i: number): void { this.sources.delete(i); this.dirty = true; }
  scatterReady(c: Scatter): void {
    const s = this.addSource(c, c.x, 0, c.z, 0, c.data!);
    let n = 0;
    for (const [k, l] of s.kinds) if (k < TREE_COUNT) n += l.length;
    if (!n || !this.impGeo) { c.user = null; if (n) this.waiting.push(c); return; }
    this.makeImpostors(c, s, n);
  }
  private waiting: Scatter[] = [];
  private makeImpostors(c: Scatter, s: Source, n: number): void {
    const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    let k = 0, lo = 1e9, hi = -1e9;
    for (const [kind, l] of s.kinds) if (kind < TREE_COUNT) for (const i of l) {
      const d = s.data;
      a[k * 4] = d[i]!; a[k * 4 + 1] = d[i + 1]!; a[k * 4 + 2] = d[i + 2]!; a[k * 4 + 3] = d[i + 3]!;
      b[k * 4] = d[i + 4]!; b[k * 4 + 1] = d[i + 5]!; b[k * 4 + 2] = kind; k++;
      lo = Math.min(lo, d[i + 1]!); hi = Math.max(hi, d[i + 1]!);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', this.impGeo.getAttribute('position')!); g.setAttribute('normal', this.impGeo.getAttribute('normal')!); g.setAttribute('uv', this.impGeo.getAttribute('uv')!); g.setIndex(this.impGeo.index);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4));
    g.instanceCount = n;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(128, (lo + hi) / 2 + 8, 128), 190 + (hi - lo) / 2);
    const m = new THREE.Mesh(g, this.impostorMat);
    m.matrixAutoUpdate = false; m.userData.world = new THREE.Vector3(c.x, 0, c.z);
    this.placeStatic(m); this.group.add(m); c.user = m;
  }
  private placeStatic(m: THREE.Object3D): void {
    m.position.subVectors(m.userData.world as THREE.Vector3, this.world.origin); m.updateMatrix(); m.updateMatrixWorld(true);
  }
  scatterGone(c: Scatter): void {
    this.sources.delete(c); this.dirty = true;
    const m = c.user as THREE.Mesh | null;
    if (m) { this.group.remove(m); m.geometry.dispose(); }
    c.user = null; this.waiting = this.waiting.filter(w => w !== c);
  }
  grassReady(c: Scatter): void {
    const d = c.data!;
    if (!d.length || !this.grassGeo.length) return;
    const g = new THREE.InstancedBufferGeometry(), base = this.grassGeo[0]!;
    for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.getAttribute(k)!);
    g.setIndex(base.index);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(d, 4));
    let lo = 1e9, hi = -1e9; for (let i = 1; i < d.length; i += 4) { lo = Math.min(lo, d[i]!); hi = Math.max(hi, d[i]!); }
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(32, (lo + hi) / 2, 32), 47 + (hi - lo) / 2);
    const m = new THREE.Mesh(g, this.grassMat);
    m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.world = new THREE.Vector3(c.x, 0, c.z); m.userData.count = d.length / 4;
    g.instanceCount = Math.floor((d.length / 4) * Math.min(1, this.q.grassDensity));
    this.placeStatic(m); this.group.add(m); c.user = m;
  }
  grassGone(c: Scatter): void { const m = c.user as THREE.Mesh | null; if (m) { this.group.remove(m); m.geometry.dispose(); } c.user = null; }
  rebased(): void { for (const m of this.group.children) if (m.userData.world) this.placeStatic(m); this.dirty = true; }

  /** Refill the near pools when the camera moved enough. */
  update(x: number, y: number, z: number): void {
    this.impRange.value.set(this.q.lod1, this.q.lod1 * 0.12, 1, 0);
    this.grassU.value.set(this.q.grass, this.q.grass * 0.4, 0, 0);
    if (!this.ready) return;
    if (this.waiting.length) { for (const c of this.waiting) { const s = this.sources.get(c); if (s) this.makeImpostors(c, s, [...s.kinds].reduce((a, [k, l]) => a + (k < TREE_COUNT ? l.length : 0), 0)); } this.waiting = []; }
    if (!this.dirty && Math.hypot(x - this.last.x, y - this.last.y, z - this.last.z) < 4) return;
    this.dirty = false; this.last.set(x, y, z);
    const o = this.world.origin, { lod0, lod1 } = this.q;
    for (const p of this.pools.values()) p.n = 0;
    for (const s of this.sources.values()) {
      const cx = s.r ? s.wx : s.wx + 128, cz = s.r ? s.wz : s.wz + 128, cd = Math.hypot(cx - x, cz - z) - (s.r || 182);
      if (cd > MAX_RANGE) continue;
      const bx = s.wx - o.x, by = s.wy - o.y, bz = s.wz - o.z;
      for (const [k, list] of s.kinds) {
        const kind = KINDS[k]!, tree = k < TREE_COUNT;
        const reach = (tree ? lod1 : (RANGE[kind] ?? 300) * Math.min(1.4, this.q.far)) + 6;
        if (cd > reach) continue;
        const p0 = this.pool(kind, 0), p1 = this.pool(kind, 1);
        if (!p0) continue;
        for (const i of list) {
          const wx = s.wx + s.data[i]!, wz = s.wz + s.data[i + 2]!, d = Math.hypot(wx - x, s.wy + s.data[i + 1]! - y, wz - z);
          if (d > reach) continue;
          const lx = bx + s.data[i]!, ly = by + s.data[i + 1]!, lz = bz + s.data[i + 2]!;
          if (!p1) { this.push(p0, lx, ly, lz, s.data, i); continue; }
          if (d < lod0 + 5) this.push(p0, lx, ly, lz, s.data, i);
          if (d > lod0 * 0.84 - 11) this.push(p1, lx, ly, lz, s.data, i);
        }
      }
    }
    for (const p of this.pools.values()) {
      p.geo.instanceCount = p.n; p.mesh.visible = p.n > 0;
      if (p.n) for (const t of [p.a, p.b]) { t.clearUpdateRanges(); t.addUpdateRange(0, p.n * 4); t.needsUpdate = true; }
    }
  }

  // ---- impostors: 8 yaw frames per species, once in leaf and once bare
  private buildImpostors(r: THREE.WebGLRenderer): void {
    const W = IMP_W * YAWS, H = IMP_H * TREE_COUNT;
    const mk = () => new THREE.WebGLRenderTarget(W, H, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, anisotropy: 4 });
    const targets = [mk(), mk(), mk()];
    const cam = new THREE.OrthographicCamera(), scene = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
      uniforms: { t: this.foliage, mode: { value: 0 }, yaw: { value: 0 } }, side: THREE.DoubleSide,
      vertexShader: `attribute vec4 _col,_fx; varying vec4 vC,vF; varying vec2 vU; varying vec3 vN; uniform float yaw; void main(){ float c=cos(yaw),s=sin(yaw); vec3 p=position; p.xz=mat2(c,-s,s,c)*p.xz; vec3 n=normal; n.xz=mat2(c,-s,s,c)*n.xz; vC=vec4(_col.rgb,floor(_col.a*8.+.5)); vF=_fx; vU=uv; vN=n; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: `varying vec4 vC,vF; varying vec2 vU; varying vec3 vN; uniform sampler2D t; uniform float mode; void main(){ bool leaf=vC.a>1.5&&vC.a<3.5; vec4 x=vC.a>.5&&vC.a<3.5?texture2D(t,vU):vec4(1.); if(leaf&&x.a<.4) discard; if(mode>1.5&&leaf&&vC.a<2.5) discard;
        if(mode<.5||mode>1.5){ vec3 c=vC.rgb*x.rgb*(leaf?1.:1.); if(leaf) c=x.rgb*vF.b; else c*=vF.b; if(vC.a>3.5&&vC.a<4.5) c=vC.rgb; gl_FragColor=vec4(sqrt(c),1.); }
        else { float cls=leaf?(vC.a<2.5?.35:.65):(vC.a>3.5&&vC.a<4.5?1.:0.); gl_FragColor=vec4(normalize(vN).xz*.5+.5,vF.r*.98+.01,cls); } }`,
    });
    const prevT = r.getRenderTarget(), prevC = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha(), auto = r.autoClear;
    r.autoClear = false;
    targets.forEach((rt, mode) => {
      mat.uniforms.mode!.value = mode; r.setRenderTarget(rt); rt.scissorTest = false; rt.viewport.set(0, 0, W, H);
      r.setClearColor(mode === 1 ? 0x808000 : 0x35402a, 0); r.clear();
      for (let k = 0; k < TREE_COUNT; k++) {
        const g = this.geos.get(`${KINDS[k]}_lod0`); if (!g) continue;
        const b = g.boundingBox!, h = b.max.y + 0.3, w = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) * 1.04;
        this.dims[k] = new THREE.Vector4(w, h, 0, 0);
        Object.assign(cam, { left: -w, right: w, top: h, bottom: -0.2, near: 0, far: 60 }); cam.position.set(0, 0, 30); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; scene.add(mesh);
        for (let y = 0; y < YAWS; y++) { mat.uniforms.yaw!.value = (y / YAWS) * Math.PI * 2; rt.viewport.set(y * IMP_W, k * IMP_H, IMP_W, IMP_H); r.setRenderTarget(rt); r.render(scene, cam); }
        scene.remove(mesh);
      }
    });
    r.setRenderTarget(prevT); r.setClearColor(prevC, prevA); r.autoClear = auto;
    const q = new THREE.PlaneGeometry(2, 1); q.translate(0, 0.5, 0); this.impGeo = q;
    const slots = KINDS.slice(0, TREE_COUNT).map(k => { const f = this.geos.get(`${k}_lod0`)?.getAttribute('_fx'); return f ? f.getW(f.count - 1) : 0; });
    const cols = KINDS.slice(0, TREE_COUNT).map(k => { const g = this.geos.get(`${k}_lod0`), c = new THREE.Vector3(0.1, 0.1, 0.05); if (g) { const a = g.getAttribute('_col')!; let n = 0; c.set(0, 0, 0); for (let i = 0; i < a.count; i++) { const cl = Math.round(a.getW(i) * 8); if (cl === 2 || cl === 3) { c.x += a.getX(i); c.y += a.getY(i); c.z += a.getZ(i); n++; } } c.multiplyScalar(1 / Math.max(1, n)); } return c; });
    for (let k = 0; k < TREE_COUNT; k++) this.dims[k] ??= new THREE.Vector4(1, 1, 0, 0);
    this.impostorMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.8 }), {
      key: 'impostor',
      uniforms: { uI0: { value: targets[0]!.texture }, uI1: { value: targets[1]!.texture }, uI2: { value: targets[2]!.texture }, uDim: { value: this.dims }, uSlot: { value: slots }, uCol: { value: cols }, uRange: this.impRange },
      vertPars: `attribute vec4 iA,iB; uniform vec4 uDim[${TREE_COUNT}]; uniform vec4 uRange; varying vec2 vQ; varying vec3 vI; varying float vDist; varying vec2 vRot;`,
      vertNormal: 'objectNormal=vec3(0.,1.,0.);',
      vert: `{ int k=int(iB.z+.5); vec4 D=uDim[k]; vec3 wp=(modelMatrix*vec4(iA.xyz,1.)).xyz; vec3 v=uEye-wp; vDist=length(v); vec2 f=normalize(v.xz); vec2 r=vec2(f.y,-f.x);
        float az=atan(f.x,f.y); float yf=mod((-az+iB.x)/6.2831853*${YAWS}.+.5+${YAWS * 4}.,${YAWS}.); float fr=floor(yf);
        transformed=iA.xyz+vec3(r.x*position.x*D.x,position.y*(D.y+.2)-.2,r.y*position.x*D.x)*iA.w+vec3(f.x,0.,f.y)*.4;
        float ph=dot(wp.xz+uOrg,vec2(.071,.053)); transformed.xz+=uWind.xy*uWind.z*(.55+.45*sin(uTime*.9+ph))*position.y*position.y*.16*iA.w;
        if(vDist<uRange.x-uRange.y-14.) transformed=iA.xyz-vec3(0.,1e4,0.);
        vQ=vec2((fr+position.x*.5+.5)/${YAWS}.,(iB.z+position.y)/${TREE_COUNT}.); vI=vec3(iB.y,iB.z,iA.w); vRot=f; }`,
      fragPars: `uniform sampler2D uI0,uI1,uI2; uniform float uSlot[${TREE_COUNT}]; uniform vec3 uCol[${TREE_COUNT}]; uniform vec4 uRange; varying vec2 vQ; varying vec3 vI; varying float vDist; varying vec2 vRot; vec3 iN; float iL; ${SEASON_GLSL}`,
      color: `{ if(smoothstep(uRange.x-uRange.y,uRange.x,vDist)<dith()) discard; int k=int(vI.y+.5); float slot=uSlot[k];
        vec4 a=texture2D(uI0,vQ), b=texture2D(uI1,vQ); vec2 px=vQ*vec2(${W}.,${H}.); float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px))))); float cut=.42-.05*min(mip,4.);
        float leafy=step(.2,b.a/max(a.a,.01))*step(b.a/max(a.a,.01),.85); bool dec=vI.y<2.5||(vI.y>4.5&&vI.y<5.5);
        if(dec){ float dr=leafDrop(slot); vec4 c=texture2D(uI2,vQ); if(dr>.01&&b.b/max(b.a,.3)*.5<dr*.62){ a=c; leafy=0.; b=vec4(.5,.5,0.,0.); cut*=.6; } }
        if(a.a<cut) discard; vec3 al=a.rgb*a.rgb/max(a.a,.3);
        vec3 gl=vec3(0.); if(leafy>.5) al*=foliageTint(uCol[k],dec?2.:3.,slot,vI.x,fract(b.b*3.))*1.55; else if(uPlanet>.5) al*=1.;
        vec2 n=(b.rg/max(b.a>0.?1.:1.,1.))*2.-1.; iN=normalize(vec3(n.x*vRot.y+n.y*vRot.x,.55,-n.x*vRot.x+n.y*vRot.y)); iL=leafy;
        diffuseColor=vec4(al,1.); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.90),uSnow*(leafy>.5?.62:.35)*smoothstep(.2,.8,iN.y+.2)); }`,
      normal: 'normal=normalize((viewMatrix*vec4(iN,0.)).xyz);',
      emissive: 'if(vI.y>5.5){ float g=max(diffuseColor.g,diffuseColor.b)-diffuseColor.r; totalEmissiveRadiance+=diffuseColor.rgb*smoothstep(.12,.4,g)*(.25+.75*uNight)*1.4; }',
      final: 'if(iL>.5){ float back=pow(max(dot(normalize(vEvPos-cameraPosition),uSunDir),0.),3.); outgoingLight+=diffuseColor.rgb*uSunCol*(.05+.32*back)*cloudShadow(vEvPos)*step(0.,uSunDir.y); }',
    });
  }

  private buildGrass(): void {
    const g = this.geos.get('grass_lod0'); if (!g) return;
    this.grassGeo = [this.geos.get('grass_lod1') ?? g, g];
    this.grassMat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), {
      key: 'grass', uniforms: { uGr: this.grassU },
      vertPars: 'attribute vec4 iA,_col,_fx; uniform vec4 uGr; varying vec4 vG; varying vec3 vT;',
      vertNormal: 'objectNormal=normalize(objectNormal*vec3(1.,1.6,1.));',
      vert: `{ float sc=fract(iA.w)*1.3+.12, ro=floor(iA.w)/255.*6.2832; vec3 wp=(modelMatrix*vec4(iA.xyz,1.)).xyz; float d=distance(wp,uEye); float k=1.-smoothstep(uGr.x-uGr.y,uGr.x,d+8.*fract(iA.w*7.7));
        float c=cos(ro),s=sin(ro); vec3 q=position; q.xz=mat2(c,-s,s,c)*q.xz; q*=sc*k*vec3(1.5,1.12*(1.-.62*uSnow),1.5)*mix(1.,step(.45,fract(iA.w*5.1)),step(.4,uSnow)); float ph=dot(wp.xz+uOrg,vec2(.16,.11));
        float g=uWind.z*(.5+.5*sin(uTime*1.7+ph)+.25*sin(uTime*5.3+ph*5.)); q.xz+=uWind.xy*_fx.g*_fx.g*g*.13; q.y-=_fx.g*_fx.g*g*.03;
        transformed=iA.xyz+q; vG=vec4(_fx.g,_col.r,fract(iA.w*3.3),d); vT=iA.xyz; }`,
      fragPars: `varying vec4 vG; varying vec3 vT; ${GROUND_GLSL}`,
      color: `{ vec4 n1=texture2D(uNoise,vT.xz/128.),n2=texture2D(uNoise,vT.xz/32.),nL=texture2D(uNoise,(vEvPos.xz+uOrg)/2048.); vec3 c=meadowColor(uBiome,vec4(mix(n1.r,nL.r,.5),n2.g,.5,mix(n1.a,n2.a,.5)),0.);
        c*=(.62+.95*vG.x)*vG.y*(.86+.3*vG.z); if(uPlanet<.5){ vec3 tip=seasonMix(vec3(.24,.31,.07),vec3(.30,.28,.10),vec3(.36,.24,.09),vec3(.30,.26,.17)); c=mix(c,tip,vG.x*vG.x*.42*(.4+vG.z)); 
          float fl=step(.965,fract(vG.z*17.3+vT.x*.7))*step(.86,vG.x)*max(0.,1.-abs(mod(uSeason,4.)-.45)*1.1); c=mix(c,mix(vec3(.85,.72,.10),vec3(.75,.75,.85),step(.5,fract(vG.z*91.))),fl); }
        c=mix(c,vec3(.80,.84,.90),uSnow*smoothstep(.0,.8,vG.x)*.85); diffuseColor.rgb=c*(1.-.2*uWet); }`,
      emissive: 'if(uPlanet>3.5) totalEmissiveRadiance+=vec3(.06,.55,.5)*vG.x*vG.x*uNight*.35*step(.6,vG.z);',
      final: 'float back=pow(max(dot(normalize(vEvPos-cameraPosition),uSunDir),0.),4.); outgoingLight+=diffuseColor.rgb*uSunCol*vG.x*(.05+.5*back)*cloudShadow(vEvPos)*step(0.,uSunDir.y);',
      normal: 'normal=normalize(vNormal);',
    });
  }
  /** Solid objects near a point: x, z, radius. */
  colliders(x: number, z: number, reach: number, out: number[]): void {
    out.length = 0;
    for (const s of this.sources.values()) {
      if (Math.hypot((s.r ? s.wx : s.wx + 128) - x, (s.r ? s.wz : s.wz + 128) - z) > (s.r || 182) + reach) continue;
      for (const [k, list] of s.kinds) {
        const r = SOLID[KINDS[k]!]; if (!r) continue;
        for (const i of list) { const wx = s.wx + s.data[i]!, wz = s.wz + s.data[i + 2]!; if (Math.hypot(wx - x, wz - z) < reach + r * s.data[i + 3]!) out.push(wx, wz, r * s.data[i + 3]!); }
      }
    }
  }
  get counts(): Record<string, number> { const o: Record<string, number> = {}; for (const [k, p] of this.pools) if (p.n) o[k] = p.n; return o; }
}
export { GLSL_COMMON, U };
