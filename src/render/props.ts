import * as THREE from 'three';
import type { RoadData } from '../world/build';
import { INST, KIND_ID, KINDS, SOLID, TREE_COUNT, type Kind } from '../world/kinds';
import type { Scatter, World } from '../world/world';
import { GLSL_COMMON, patch, U, type PatchOptions } from './shared';
import { GROUND_GLSL } from './surfaces';

export interface PropQuality { lod0: number; lod1: number; grass: number; grassDensity: number; far: number }

/** Visible range per kind (metres) before quality scaling. Trees continue as impostors. */
const RANGE: Partial<Record<Kind, number>> = {
  fern: 62, foxglove: 80, umbel: 70, shrub: 95, shrub2: 110, ivybush: 60, tallgrass: 60, log: 160, stump: 130, cliff_a: 700, cliff_b: 600, cliff_c: 700, pylon: 3200, boat: 1800,
  bush: 210, heather: 130, sage: 170, cactus: 320, rock_a: 260, rock_b: 260, boulder: 700, crystal: 600, tendril: 140, icestone: 260,
  rail: 620, post: 420, sign_left: 420, sign_right: 420, sign_info: 700, pole: 800, deck: 1800, pier: 1800, portal: 1800,
  house_a: 2200, house_b: 2200, barn: 2200, turbine: 5000, habitat: 2200, lander: 2000, antenna: 2200, solar: 1200, probe: 900, obelisk: 2600,
};
const LEAFY = new Set<Kind>(['oak', 'birch', 'maple', 'spruce', 'pine', 'acacia', 'frond', 'fern', 'foxglove', 'umbel', 'shrub', 'shrub2', 'ivybush', 'tallgrass', 'bush', 'heather', 'sage']);
const FLAT = new Set<Kind>(['fern', 'ivybush', 'heather', 'sage', 'tallgrass', 'foxglove', 'umbel', 'tendril', 'post', 'stump']);
const BIG = new Set<Kind>(['cliff_a', 'cliff_b', 'cliff_c', 'boulder', 'pylon', 'portal', 'house_a', 'house_b', 'barn', 'habitat', 'lander', 'antenna', 'obelisk', 'deck']);

const SEASON_GLSL = /* glsl */ `
// c: class*8, slot: species slot, t: per-instance tint, l: per-leaf random
vec3 foliageTint(vec3 base, float c, float slot, float t, float l){
  float s=mod(uSeason,4.); vec4 w=max(vec4(0.),1.-abs(vec4(s,s-1.,s-2.,s-3.))); w.x+=max(0.,s-3.);
  if(uPlanet>.5) return base;
  vec3 su=base*mix(vec3(.80,.86,.86),vec3(1.10,1.08,.92),t);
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
attribute vec4 iA,iB,_col,_fx; varying vec4 vC,vF; varying vec3 vI,vO,vON; varying float vDist,vYaw; uniform vec4 uLod; uniform float uRoadHalf;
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
  vON=objectNormal; objectNormal=iPitch(objectNormal); objectNormal.xz=ry*objectNormal.xz; }`;
const VERT = /* glsl */ `
{ vec3 q=position; float cls=floor(_col.a*8.+.5);
#ifdef K_WIDE
  q.x+=sign(q.x)*step(2.8,abs(q.x))*(uRoadHalf-3.7);
#endif
#ifdef K_TALL
  if(q.y<-1.6) q.y-=max(0.,iB.y-3.1);
#endif
  if(cls>6.5){ float a=uTime*(.55+.5*uWind.z); vec2 h=q.xy-vec2(0.,82.); float c=cos(a),s=sin(a); q.xy=vec2(0.,82.)+vec2(h.x*c-h.y*s,h.x*s+h.y*c); }
  vYaw=iB.x; q*=iA.w;
#ifdef K_ROLL
  q=iRoll(q,-iB.y);
#endif
  q=iPitch(q); q.xz=ry*q.xz;
  vec3 w=iA.xyz+q; vec3 wp=(modelMatrix*vec4(iA.xyz,1.)).xyz;
  if(cls>1.5&&_fx.g>0.){ float ph=dot(wp.xz+uOrg,vec2(.071,.053)); float g=uWind.z*(.55+.45*sin(uTime*.9+ph)); float sway=_fx.g*_fx.g*iA.w;
    w.xz+=uWind.xy*sway*g*.22; float f=_fx.g*uWind.z*.055*iA.w; w+=vec3(sin(uTime*5.1+position.x*3.+ph*9.),sin(uTime*6.3+position.z*2.7),cos(uTime*4.7+position.y*3.+ph*7.))*f; }
  vO=position*iA.w+iA.w*7.3; transformed=w; vC=vec4(_col.rgb,cls); vF=_fx; vPuv=uv; vI=vec3(iB.y,fract(iB.y*13.7+iA.w*3.1),0.); vDist=distance(wp,uEye); }`;
const FRAG_PARS = `varying vec4 vC,vF; varying vec3 vI,vO,vON; vec3 pBump; varying float vDist,vYaw; varying vec2 vPuv; uniform sampler2D uFoliage; uniform vec4 uLod; ${SEASON_GLSL}`;
const FRAG_CUT = /* glsl */ `
  float cov=1.; pBump=vec3(0.);
  { float d=dith(); if(uLod.x>0.&&smoothstep(uLod.x-uLod.y,uLod.x,vDist)<d) discard; if(smoothstep(uLod.z-uLod.w,uLod.z,vDist)>=d) discard; }
  float leaf=step(1.5,vC.a)*step(vC.a,3.5); vec4 tx=vec4(1.); if(leaf>.5) tx=texture2D(uFoliage,vPuv); else if(vC.a>.5&&vC.a<1.5){ // bark repeats inside its atlas tile
    const vec2 CL=vec2(8.,4.); vec2 b=floor(vPuv*CL),l=fract(vPuv*CL); l.y=abs(fract(l.y*(vF.a>.9?.5:3.5))*2.-1.); vec2 gx=dFdx(vPuv*CL),gy=dFdy(vPuv*CL); gx.y*=7.; gy.y*=7.; float ed=step(.5,length(gx)+length(gy)); tx=ed>.5?texture2D(uFoliage,vPuv):textureGrad(uFoliage,(b+mix(vec2(.012),vec2(.988),l))/CL,gx/CL,gy/CL); }
  if(leaf>.5){ vec2 px=vPuv*vec2(4096.,2048.); float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px))))); float ca=tx.a*(1.+mip*.16)-.30*smoothstep(.6,3.,mip)*texture2D(uNoise,vPuv*vec2(56.,28.)).g; cov=uA2C>.5?clamp((ca-.44)/max(fwidth(ca),.0002)+.5,0.,1.):step(.44,ca); if(cov<.03) discard; if(vC.a<2.5&&vF.r<leafDrop(vF.a)) discard; }`;

/** Leaves only need soft ambient light: skip the costly glossy environment lookup. */
const SOFT_ENV = `#if defined( RE_IndirectDiffuse ) && defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )\n irradiance+=getIBLIrradiance( geometryNormal );\n#endif`;
function propOptions(foliage: { value: THREE.Texture | null }, lod: THREE.Vector4, half: { value: number }, defs: string, key: string, solid: boolean): PatchOptions {
  return {
    key: 'prop' + key + (solid ? 'z' : ''), ...(solid ? { softEnv: SOFT_ENV } : {}), uniforms: { uFoliage: foliage, uLod: { value: lod }, uRoadHalf: half },
    vertPars: defs + VERT_PARS, vertNormal: VERT_N, vert: VERT, fragPars: FRAG_PARS,
    color: `${solid ? FRAG_CUT.replace(/if\([^;]*?\) discard;/g, '').replace(/discard;/g, ';') : FRAG_CUT}
      vec3 al=vC.rgb*tx.rgb; if(leaf>.5&&vF.a>.95) al=tx.rgb*vC.rgb; else if(leaf>.5) al=foliageTint(vC.rgb,vC.a,vF.a,vI.x,vF.r)*tx.rgb*1.55;
      if(uPlanet>.5&&vF.a>.95&&vC.a>.5&&vC.a<1.5) al*=uPal[2]*2.6; 
      if(uPlanet<.5&&vF.a>.95&&vC.a>.5&&vC.a<1.5&&uBiome.w>.01) al*=mix(vec3(1.),vec3(.95,.62,.42),uBiome.w);
      if(uPlanet<.5&&vF.a>.95&&vC.a>.5&&vC.a<1.5){ // stone: triplanar photo-style rock with moss on the ledges
        vec3 an=abs(vON); an=pow(an,vec3(4.)); an/=an.x+an.y+an.z; vec3 q=vO/2.6; float nr=1.-smoothstep(60.,170.,vDist);
        // sample only the projections that contribute; gradients are taken outside the branches
        vec3 gx=dFdx(q),gy=dFdy(q); an=max(an-.12,0.); an/=an.x+an.y+an.z; vec4 rc=vec4(0.),r2=vec4(0.); vec3 nx=vec3(.5),ny=vec3(.5),nz=vec3(.5);
        if(an.x>0.){ rc+=textureGrad(uGC,vec3(q.zy,3.),gx.zy,gy.zy)*an.x; r2+=textureGrad(uGC,vec3(q.zy*.27+.3,3.),gx.zy*.27,gy.zy*.27)*an.x; if(nr>0.) nx=textureGrad(uGN,vec3(q.zy,3.),gx.zy,gy.zy).rgb; }
        if(an.y>0.){ rc+=textureGrad(uGC,vec3(q.xz,3.),gx.xz,gy.xz)*an.y; r2+=textureGrad(uGC,vec3(q.xz*.27+.3,3.),gx.xz*.27,gy.xz*.27)*an.y; if(nr>0.) ny=textureGrad(uGN,vec3(q.xz,3.),gx.xz,gy.xz).rgb; }
        if(an.z>0.){ rc+=textureGrad(uGC,vec3(q.xy,3.),gx.xy,gy.xy)*an.z; r2+=textureGrad(uGC,vec3(q.xy*.27+.3,3.),gx.xy*.27,gy.xy*.27)*an.z; if(nr>0.) nz=textureGrad(uGN,vec3(q.xy,3.),gx.xy,gy.xy).rgb; }
        al=vC.rgb*rc.rgb*(.35+1.9*r2.g)*mix(1.,nx.b*an.x+ny.b*an.y+nz.b*an.z,nr)*mix(vec3(1.),vec3(1.12,.93,.80),smoothstep(.35,.7,texture2D(uNoise,vO.xz*.05+vI.y).r)); al=mix(al,al*vec3(1.0,.70,.48),uBiome.w);
        pBump=(vec3(0.,nx.g-.5,nx.r-.5)*an.x+vec3(ny.r-.5,0.,ny.g-.5)*an.y+vec3(nz.r-.5,nz.g-.5,0.)*an.z)*1.7*nr;
        float mo=smoothstep(.42,.80,vON.y+.5*(texture2D(uNoise,vO.xz*.16).r-.5)+.35*(r2.a-.5))*clamp(uBiome.x*1.1+uBiome.y*.5+uBiome.z*.3,0.,1.)*(1.-uSnow); if(mo>.01){ vec4 ms=texture(uGC,vec3(vO.xz/1.1,1.)); al=mix(al,ms.rgb*1.25,mo); pBump*=1.-mo*.6; }
        al*=mix(1.,.62,uDamp*.7+uWet*.3);
      }
      al*=mix(.42,1.,vF.b); if(vC.a>.5&&vC.a<1.5&&vF.a<.9){ float lu=tx.g; pBump=vec3(dFdx(lu),dFdy(lu),0.)*1.4*(1.-smoothstep(8.,40.,vDist)); if(uBiome.x>.05) al=mix(al,vec3(.070,.095,.026)*(.5+tx.g*1.6),smoothstep(.25,.75,texture2D(uNoise,vO.xz*.9+vO.y*.35).r)*uBiome.x*.55*smoothstep(3.5,.0,vO.y)); }
      diffuseColor=vec4(al,cov);
      float up=normalize(vEvNor).y; float sn=uSnow*smoothstep(.25,.75,up+(leaf>.5?.35:0.)+.4*(texture2D(uNoise,vEvPos.xz*.21+vPuv).g-.5)); if(vC.a>3.5&&vC.a<4.5) sn*=.3;
      diffuseColor.rgb*=1.-.28*uWet*(1.-leaf*.5); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.86,.92),sn*(leaf>.5?.72:.95));`,
    rough: `roughnessFactor=vC.a>4.5&&vC.a<5.5?.36:leaf>.5?mix(.70,.42,max(uWet,uDamp*.6)):.85-.35*uDamp; metalnessFactor=vC.a>4.5&&vC.a<5.5?.85*(1.-sn):0.; roughnessFactor=mix(roughnessFactor,.35,uWet*.5*(1.-sn));`,
    normal: 'if(leaf>.5) normal=normalize(vNormal); else if(vC.a>.5&&vC.a<1.5){ if(vF.a>.9){ vec3 w=inverseTransformDirection(normal,viewMatrix); float c=cos(vYaw),s=sin(vYaw); vec3 b=pBump; b.xz=mat2(c,-s,s,c)*b.xz; normal=normalize((viewMatrix*vec4(normalize(w+b),0.)).xyz); } else normal=normalize(normal-vec3(pBump.xy,0.)); } evTrans=leaf*vF.b*(1.-uSnow*.6)*(vC.a>2.5?.42:.95);',
    emissive: `if(vC.a>3.5&&vC.a<4.5){ float on=uPlanet>3.5?.25+.75*uNight:vF.a>.85?uNight*step(.3,vI.y):smoothstep(.0,.3,uNight+.15); totalEmissiveRadiance+=vC.rgb*on*(uPlanet>3.5?.85:2.2); }
      if(vC.a>5.5&&vC.a<6.5) totalEmissiveRadiance+=vC.rgb*.02;`,
  };
}

interface Pool { mesh: THREE.Mesh; geo: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; n: number; cap: number }
interface Source { wx: number; wy: number; wz: number; r: number; data: Float32Array; kinds: Map<number, number[]>; off: number }

const IMP_W = 128, IMP_H = 256, YAWS = 8;

/** Draws every instanced object in the world: near meshes from pooled buffers, far trees as impostors, grass tufts. */
export class Props {
  readonly group = new THREE.Group();
  private geos = new Map<string, THREE.BufferGeometry>();
  private pools = new Map<string, Pool>();
  private readonly casters: Map<string, Pool>[] = [new Map(), new Map(), new Map(), new Map()]; // three cascades, then the rear view
  /** cameras of the three shadow cascades, set by the game */
  shadowCams: THREE.Camera[] = [];
  /** store drawn instead of the view pools: 1 = light probe, 3 = mirrors, -1 = none */
  private probing = -1;
  private readonly rearF = new THREE.Frustum();
  /** nearby instances per kind, roughly sorted front to back: x y z scale rot tint pitch radius */
  private readonly near = new Map<Kind, { d: Float32Array; n: number }>();
  private readonly frustum = new THREE.Frustum(); private readonly mat4 = new THREE.Matrix4();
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
    if (KIND_ID[kind] < TREE_COUNT) {
      const three = this.geos.has(`${kind}_lod2`), mid = three ? lod0 * 2.1 : lod1;
      return lod === 0 ? new THREE.Vector4(0, 1, lod0, lod0 * 0.16) : lod === 1 ? new THREE.Vector4(lod0, lod0 * 0.16, mid, mid * 0.12) : new THREE.Vector4(mid, mid * 0.12, lod1, lod1 * 0.12);
    }
    const R = (RANGE[kind] ?? 300) * Math.min(1.4, far), has1 = this.geos.has(`${kind}_lod1`);
    if (!has1) return new THREE.Vector4(0, 1, R, R * 0.12);
    const n = Math.min(lod0, R * 0.42); return lod === 0 ? new THREE.Vector4(0, 1, n, n * 0.14) : new THREE.Vector4(n, n * 0.14, R, R * 0.2);
  }
  private pool(kind: Kind, lod: number, cascade = -1): Pool | null {
    const store = cascade < 0 ? this.pools : this.casters[cascade]!, name = `${kind}_lod${lod}`;
    let p = store.get(name);
    if (p) return p;
    const base = this.geos.get(name);
    if (!base) return null;
    const cap = 64;
    const geo = new THREE.InstancedBufferGeometry();
    for (const k of Object.keys(base.attributes)) geo.setAttribute(k, base.getAttribute(k)!);
    geo.setIndex(base.index);
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', a); geo.setAttribute('iB', b); geo.instanceCount = 0;
    const defs = (kind === 'deck' || kind === 'portal' ? '#define K_WIDE\n' : '') + (kind === 'pier' ? '#define K_TALL\n' : '') + (kind === 'deck' ? '#define K_ROLL\n' : '');
    const lodv = cascade < 0 ? this.ranges(kind, lod) : new THREE.Vector4(0, 1, 1e6, 1), opt = propOptions(this.foliage, lodv, this.world.halfWidth, defs, defs.replace(/\W|define/g, ''), LEAFY.has(kind) && cascade < 0);
    const leafy = LEAFY.has(kind) && cascade < 0;
    const mat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, alphaToCoverage: !leafy, depthFunc: leafy ? THREE.EqualDepth : THREE.LessEqualDepth, depthWrite: !leafy }), opt);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.receiveShadow = true;
    mesh.castShadow = cascade >= 0 && !['heather', 'tendril', 'post', 'turbine', 'tallgrass', 'umbel', 'foxglove', 'boat'].includes(kind) ;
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
    if (leafy) { // depth first: every pixel of foliage is then lit exactly once
      const zm = patch(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, colorWrite: false, alphaToCoverage: true }), { key: 'propz' + defs.replace(/\W|define/g, ''), uniforms: opt.uniforms!, noFog: true, vertPars: defs + VERT_PARS, vert: `vec3 objectNormal=vec3(0.,1.,0.);${VERT_N}${VERT}`, fragPars: FRAG_PARS }), f = zm.onBeforeCompile;
      zm.onBeforeCompile = (q, rr) => { f.call(zm, q, rr); q.vertexShader = q.vertexShader.replace(/vEvPos=\(modelMatrix[^;]*;\s*vEvNor=[^;]*;/, '').replace('varying vec3 vEvPos;varying vec3 vEvNor;', ''); q.fragmentShader = q.fragmentShader.replace('varying vec3 vEvPos;varying vec3 vEvNor;', '').replace('#include <alphamap_fragment>', FRAG_CUT).replace(/\}\s*$/, 'gl_FragColor=vec4(cov);}'); };
      const z = new THREE.Mesh(geo, zm); z.frustumCulled = false; z.renderOrder = -5; mesh.add(z); mesh.renderOrder = 2;
    }
    mesh.userData.lodv = lodv; mesh.userData.kind = kind; mesh.userData.lod = lod;
    p = { mesh, geo, a, b, n: 0, cap };
    const pool = p;
    if (cascade >= 0) { // drawn into its own shadow map only (and into the light probe, see `probing`)
      mesh.onBeforeRender = () => { geo.instanceCount = this.probing === cascade ? pool.n : 0; };
      mesh.onBeforeShadow = (_r, _o, _c, cam) => { geo.instanceCount = cam === this.shadowCams[cascade] ? pool.n : 0; };
    }
    this.group.add(mesh);
    store.set(name, p);
    return p;
  }
  setQuality(q: PropQuality): void {
    this.q = q;
    for (const p of this.pools.values()) (p.mesh.userData.lodv as THREE.Vector4).copy(this.ranges(p.mesh.userData.kind as Kind, p.mesh.userData.lod as number));
    this.dirty = true;
  }
  private push(p: Pool, d: Float32Array, i: number): void {
    if (p.n >= p.cap) {
      p.cap *= 2;
      for (const k of ['a', 'b'] as const) {
        const na = new THREE.InstancedBufferAttribute(new Float32Array(p.cap * 4), 4); na.setUsage(THREE.DynamicDrawUsage);
        (na.array as Float32Array).set(p[k].array as Float32Array); p[k] = na; p.geo.setAttribute(k === 'a' ? 'iA' : 'iB', na);
      }
      p.geo.dispose(); // force the VAO to pick up the larger buffers
    }
    const o = p.n * 4, a = p.a.array, b = p.b.array;
    a[o] = d[i]!; a[o + 1] = d[i + 1]!; a[o + 2] = d[i + 2]!; a[o + 3] = d[i + 3]!; b[o] = d[i + 4]!; b[o + 1] = d[i + 5]!; b[o + 2] = d[i + 6]!;
    p.n++;
  }
  private flush(pools: Map<string, Pool>): void {
    for (const p of pools.values()) { p.geo.instanceCount = p.n; p.mesh.visible = p.n > 0; if (p.n) for (const t of [p.a, p.b]) { t.clearUpdateRanges(); t.addUpdateRange(0, p.n * 4); t.needsUpdate = true; } }
  }

  // ---- world events
  private addSource(key: object | number, wx: number, wy: number, wz: number, r: number, data: Float32Array, off = 0): Source {
    const kinds = new Map<number, number[]>();
    for (let i = 0; i < data.length; i += INST) { const k = data[i + 7]!; let l = kinds.get(k); if (!l) kinds.set(k, (l = [])); l.push(i); }
    const s = { wx, wy, wz, r, data, kinds, off };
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
  underReady(c: Scatter): void { if (c.data!.length) this.addSource(c, c.x, 0, c.z, 46, c.data!, 32); }
  underGone(c: Scatter): void { this.sources.delete(c); this.dirty = true; }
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
    if (this.dirty || Math.hypot(x - this.last.x, y - this.last.y, z - this.last.z) > 5) { this.dirty = false; this.last.set(x, y, z); this.gather(x, y, z); }
    this.cull(x, y, z);
  }
  private readonly ring: number[] = []; private readonly cnt = new Uint32Array(26);
  /** Collect everything within reach, bucketed by distance so that near instances are drawn first. */
  private gather(x: number, y: number, z: number): void {
    const o = this.world.origin, { lod1 } = this.q;
    for (const l of this.near.values()) l.n = 0;
    for (let k = 0; k < KINDS.length; k++) {
      const kind = KINDS[k]!, tree = k < TREE_COUNT; if (!this.geos.has(`${kind}_lod0`)) continue;
      const reach = (tree ? lod1 : (RANGE[kind] ?? 300) * Math.min(1.4, this.q.far)) + 8, ring = this.ring; ring.length = 0; const cnt = this.cnt.fill(0);
      for (const s of this.sources.values()) {
        const list = s.kinds.get(k); if (!list) continue; const cx = s.r ? s.wx + s.off : s.wx + 128, cz = s.r ? s.wz + s.off : s.wz + 128; if (Math.hypot(cx - x, cz - z) - (s.r || 182) > reach) continue;
        for (const i of list) { const dx = s.wx + s.data[i]! - x, dy = s.wy + s.data[i + 1]! - y, dz = s.wz + s.data[i + 2]! - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d > reach) continue; const b = Math.min(24, Math.floor(Math.sqrt(d / reach) * 25)); cnt[b + 1]!++; ring.push(b, s.wx + s.data[i]! - o.x, s.wy + s.data[i + 1]! - o.y, s.wz + s.data[i + 2]! - o.z, s.data[i + 3]!, s.data[i + 4]!, s.data[i + 5]!, s.data[i + 6]!); }
      }
      const n = ring.length / 8; if (!n) continue; let l = this.near.get(kind); if (!l || l.d.length < n * 8) { l = { d: new Float32Array(Math.max(256, n * 1.5) * 8 | 0), n: 0 }; this.near.set(kind, l); }
      for (let b = 1; b < 26; b++) cnt[b]! += cnt[b - 1]!; const bb = this.geos.get(`${kind}_lod0`)!.boundingBox!, R = Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z, bb.max.y - Math.min(0, bb.min.y));
      for (let i = 0; i < ring.length; i += 8) { const b = ring[i]!, q = cnt[b]!++ * 8; for (let c = 0; c < 7; c++) l.d[q + c] = ring[i + 1 + c]!; l.d[q + 7] = R * ring[i + 4]!; }
      l.n = n;
    }
  }
  /** Pick the level of detail and drop everything outside the view. */
  private cull(x: number, y: number, z: number): void {
    const o = this.world.origin, ex = x - o.x, ey = y - o.y, ez = z - o.z, P = this.frustum.planes; for (const p of this.pools.values()) p.n = 0;
    for (const [kind, l] of this.near) {
      if (!l.n) continue; const p0 = this.pool(kind, 0), p1 = this.pool(kind, 1), p2 = this.pool(kind, 2); if (!p0) continue; const n1 = (p0.mesh.userData.lodv as THREE.Vector4).z, m1 = p1 ? (p1.mesh.userData.lodv as THREE.Vector4).z : 0, far = p2 ? (p2.mesh.userData.lodv as THREE.Vector4).z : p1 ? m1 : n1, d = l.d;
      for (let i = 0, e = l.n * 8; i < e; i += 8) {
        const px = d[i]!, py = d[i + 1]!, pz = d[i + 2]!, R = d[i + 7]!, dx = px - ex, dy = py - ey, dz = pz - ez, D = Math.sqrt(dx * dx + dy * dy + dz * dz); if (D > far) continue;
        if (D > R) { let out = false; for (let k = 0; k < 4; k++) { const q = P[k]!, n = q.normal; if (n.x * px + n.y * (py + R * 0.4) + n.z * pz + q.constant < -R) { out = true; break; } } if (out) continue; }
        if (D < n1) this.push(p0, d, i); if (p1 && D > n1 * 0.84 && D < m1) this.push(p1, d, i); if (p2 && D > m1 * 0.88) this.push(p2, d, i);
      }
    }
    this.flush(this.pools);
  }
  setView(c: THREE.Camera): void { this.frustum.setFromProjectionMatrix(this.mat4.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth); }
  /** Fill the casters of one cascade: light geometry, only what can throw a shadow into its box. */
  cast(i: number, cx: number, cy: number, cz: number, R: number, lx: THREE.Vector3, ly: THREE.Vector3): void {
    const store = this.casters[i]!; for (const p of store.values()) p.n = 0;
    // the near map serves 34 m of depth (see LIGHTS): nothing further from the sun can matter, and what stands far up-sun may be simple
    const sx = lx.y * ly.z - lx.z * ly.y, sy = lx.z * ly.x - lx.x * ly.z, sz = lx.x * ly.y - lx.y * ly.x;
    for (const [kind, l] of this.near) {
      const tree = KIND_ID[kind] < TREE_COUNT; if (i > 0 && FLAT.has(kind)) continue; if (i > 1 && !tree && !BIG.has(kind)) continue;
      const want = i === 2 ? 2 : 1, lod = this.geos.has(`${kind}_lod${want}`) ? want : this.geos.has(`${kind}_lod1`) ? 1 : 0, p = this.pool(kind, lod, i); if (!p) continue; const d = l.d, q = i === 0 && this.geos.has(`${kind}_lod2`) ? this.pool(kind, 2, 0) : null, flat = FLAT.has(kind);
      for (let k = 0, e = l.n * 8; k < e; k += 8) { const r = d[k + 7]!, dx = d[k]! - cx, dy = d[k + 1]! + r * 0.45 - cy, dz = d[k + 2]! - cz; if (Math.abs(dx * lx.x + dy * lx.y + dz * lx.z) < R + r * 0.7 && Math.abs(dx * ly.x + dy * ly.y + dz * ly.z) < R + r * 0.7) { const t = i === 0 ? dx * sx + dy * sy + dz * sz : 0; if (t < -36 - r || (flat && t > 20)) continue; this.push(q && t > 12 ? q : p, d, k); } }
    }
    this.flush(store);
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
    this.impostorMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.8, alphaToCoverage: true }), {
      key: 'impostor', softEnv: SOFT_ENV,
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
        float cv=uA2C>.5?clamp((a.a-cut)/max(fwidth(a.a),.001)+.5,0.,1.):step(cut,a.a); if(cv<.03) discard; vec3 al=a.rgb*a.rgb/max(a.a,.3);
        vec3 gl=vec3(0.); if(leafy>.5) al*=foliageTint(uCol[k],dec?2.:3.,slot,vI.x,fract(b.b*3.))*1.55; else if(uPlanet>.5) al*=1.;
        vec2 n=(b.rg/max(b.a>0.?1.:1.,1.))*2.-1.; iN=normalize(vec3(n.x*vRot.y+n.y*vRot.x,.55,-n.x*vRot.x+n.y*vRot.y)); iL=leafy;
        diffuseColor=vec4(al*.92,cv); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.80,.84,.90),uSnow*(leafy>.5?.62:.35)*smoothstep(.2,.8,iN.y+.2)); }`,
      normal: 'normal=normalize((viewMatrix*vec4(iN,0.)).xyz); evTrans=iL*.6;',
      emissive: 'if(vI.y>5.5){ float g=max(diffuseColor.g,diffuseColor.b)-diffuseColor.r; totalEmissiveRadiance+=diffuseColor.rgb*smoothstep(.12,.4,g)*(.25+.75*uNight)*1.4; }',
    });
  }

  private buildGrass(): void {
    const g = this.geos.get('grass_lod0'); if (!g) return;
    this.grassGeo = [this.geos.get('grass_lod1') ?? g, g];
    this.grassMat = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), {
      key: 'grass', softEnv: SOFT_ENV, uniforms: { uGr: this.grassU },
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
      normal: 'normal=normalize(vNormal); evTrans=vG.x*.8;',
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
  /** Light version of the scene for the reflection probe and mirrors: second-cascade casters plus impostors. */
  /** Only what a mirror camera can see, at low detail; impostors take over early. */
  rear(c: THREE.PerspectiveCamera): void {
    const store = this.casters[3]!, P = this.rearF.setFromProjectionMatrix(this.mat4.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth).planes, e = c.position; for (const p of store.values()) p.n = 0;
    for (const [kind, l] of this.near) {
      if (FLAT.has(kind) && kind !== 'fern') continue; const tree = KIND_ID[kind] < TREE_COUNT, lod = tree && this.geos.has(`${kind}_lod2`) ? 2 : this.geos.has(`${kind}_lod1`) ? 1 : 0, p = this.pool(kind, lod, 3); if (!p) continue; const d = l.d, far = tree ? 78 : BIG.has(kind) ? 260 : 60;
      for (let i = 0, n = l.n * 8; i < n; i += 8) { const x = d[i]!, y = d[i + 1]!, z = d[i + 2]!, r = d[i + 7]!; if (Math.hypot(x - e.x, y - e.y, z - e.z) > far) continue; let out = false; for (let k = 0; k < 4; k++) { const q = P[k]!, m = q.normal; if (m.x * x + m.y * (y + r * 0.4) + m.z * z + q.constant < -r) { out = true; break; } } if (!out) this.push(p, d, i); }
    }
    this.flush(store);
  }
  probe(on: boolean, rear = false): void {
    this.probing = on ? (rear ? 3 : 1) : -1; for (const p of this.pools.values()) p.mesh.visible = !on && p.n > 0; this.impRange.value.x = on ? (rear ? 74 : 48) : this.q.lod1; this.impRange.value.y = on ? 6 : this.q.lod1 * 0.12;
    for (const m of this.group.children) if (m instanceof THREE.Mesh && m.material === this.grassMat) m.visible = !on;
  }
  get counts(): Record<string, number> { const o: Record<string, number> = {}; for (const [k, p] of this.pools) if (p.n) o[k] = p.n; return o; }
}
export { GLSL_COMMON, U };
