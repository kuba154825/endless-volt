import * as THREE from 'three';
import { pass, shader } from './fsq';
import { GLSL_COMMON, U } from './shared';

const rt = (w: number, h: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
const v2 = () => ({ value: new THREE.Vector2() });

const RECON = /* glsl */ `
uniform mat4 uInv; uniform highp sampler2D tD; uniform float rev;
vec3 wpos(vec2 uv,float d){ vec4 p=uInv*vec4(uv*2.-1.,rev>.5?d:d*2.-1.,1.); return p.xyz/p.w; }
bool isSky(float d){ return rev>.5?d<1e-6:d>.99999; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }`;

export interface PostFlags { ao: number; shafts: number; blur: number; ssrFull: boolean }
export interface FrameInfo { cam: THREE.PerspectiveCamera; shadows: THREE.DirectionalLight[]; sun: THREE.Color; sunDir: THREE.Vector3; ambient: THREE.Color; density: number; base: number; dt: number; still: boolean; cabin: boolean }

/** HDR pipeline: AO, volumetric shafts, merge, motion blur, bloom, metered exposure, filmic grade. */
export class Post {
  scene: THREE.WebGLRenderTarget;
  history: THREE.WebGLRenderTarget;
  flags: PostFlags = { ao: 1, shafts: 1, blur: 1, ssrFull: true };
  /** average scene luminance measured on the GPU and read back asynchronously */
  metered = 0.4; hasMeter = false;
  private aoA = rt(4, 4); private aoB = rt(4, 4); private volA = rt(4, 4); private volB = rt(4, 4); private merged = rt(4, 4); private blurred = rt(4, 4);
  private mips: THREE.WebGLRenderTarget[] = [];
  private readonly meter = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private reading = false; private tick = 0;
  private readonly prevVP = new THREE.Matrix4(); private readonly vp = new THREE.Matrix4(); private readonly inv = { value: new THREE.Matrix4() }; private havePrev = false;
  private readonly common = { uInv: this.inv, tD: { value: null as THREE.Texture | null }, rev: U.uRev, uCamP: { value: new THREE.Vector3() } };

  private readonly aoMat = shader(`varying vec2 vUv;${RECON} uniform vec3 uCamP; uniform vec2 px; uniform float uProj;
    void main(){ float d=textureLod(tD,vUv,0.).r; if(isSky(d)){gl_FragColor=vec4(1.,0.,0.,1.);return;} vec3 P=wpos(vUv,d); float z=distance(P,uCamP); if(z>170.){gl_FragColor=vec4(1.,z,0.,1.);return;}
      vec3 a=wpos(vUv+vec2(px.x,0.),textureLod(tD,vUv+vec2(px.x,0.),0.).r)-P,b=P-wpos(vUv-vec2(px.x,0.),textureLod(tD,vUv-vec2(px.x,0.),0.).r),c=wpos(vUv+vec2(0.,px.y),textureLod(tD,vUv+vec2(0.,px.y),0.).r)-P,e=P-wpos(vUv-vec2(0.,px.y),textureLod(tD,vUv-vec2(0.,px.y),0.).r);
      vec3 N=normalize(cross(dot(a,a)<dot(b,b)?a:b,dot(c,c)<dot(e,e)?c:e)); if(dot(N,uCamP-P)<0.) N=-N;
      float ph=ign(gl_FragCoord.xy)*6.2831853,o=0.; for(int i=0;i<14;i++){ float f=(float(i)+.5)/14.; float R=i%2==0?.55:2.4; float r=R*f*uProj/max(z,.25); r=clamp(r,2.*px.y,.22); float an=ph+float(i)*2.3999632; vec2 uv=vUv+vec2(cos(an)*px.x/px.y,sin(an))*r; float dd=textureLod(tD,uv,0.).r; if(isSky(dd)) continue; vec3 v=wpos(uv,dd)-P; float l=length(v); o+=max(0.,dot(v/max(l,.001),N)-.10)*smoothstep(R*1.5,R*.3,l); }
      gl_FragColor=vec4(pow(clamp(1.-o/14.*2.7,0.,1.),1.35),z,0.,1.); }`, { ...this.common, px: v2(), uProj: { value: 1 } });
  private readonly aoBlur = shader(`varying vec2 vUv;uniform sampler2D t;uniform vec2 dir;void main(){vec2 c=texture2D(t,vUv).rg;float s=c.r,w=1.;for(int i=-4;i<=4;i++){if(i==0)continue;vec2 q=textureLod(t,vUv+dir*float(i),0.).rg;float k=exp(-abs(q.g-c.g)/(.03*c.g+.06))*exp(-float(i*i)*.055);s+=q.r*k;w+=k;}gl_FragColor=vec4(s/w,c.g,0.,1.);}`, { t: { value: null }, dir: v2() });

  private readonly volMat = shader(`precision highp sampler2DShadow; varying vec2 vUv;${GLSL_COMMON}${RECON} uniform vec3 uCamP,uL,uLd,uAmbV; uniform float uDens,uBase; uniform mat4 mA,mB; uniform sampler2DShadow sA,sB;
    float sh(vec3 p){ float res=1.; vec3 q=(mA*vec4(p,1.)).xyz; vec2 e=abs(q.xy-.5); if(max(e.x,e.y)<.48) res=textureLod(sA,vec3(q.xy,q.z+(rev>.5?.0004:-.0004)),0.); else { q=(mB*vec4(p,1.)).xyz; e=abs(q.xy-.5); if(max(e.x,e.y)<.49&&q.z<1.) res=textureLod(sB,vec3(q.xy,q.z+(rev>.5?.0006:-.0006)),0.); } return res; }
    void main(){ float d=textureLod(tD,vUv,0.).r; vec3 P=wpos(vUv,d); vec3 V=P-uCamP; float L=isSky(d)?230.:min(length(V),230.); V=normalize(V);
      const int N=26; float j=ign(gl_FragCoord.xy); float mu=dot(V,uLd); float g=.74; float ph=.10+.90*(1.-g*g)/pow(1.+g*g-2.*g*mu,1.5)*.30; float prev=0.; float T=1.; vec3 acc=vec3(0.);
      for(int i=0;i<N;i++){ float f=(float(i)+j)/float(N); float t=L*f*f*(.4+.6*f)+.4; float ds=t-prev; prev=t; vec3 p=uCamP+V*t; float y=p.y-uBase; float n=textureLod(uNoise,(p.xz+uOrg)*.006+p.y*.011+uWind.xy*uTime*.0025,0.).r; float rho=uDens*exp(-max(y,-4.)*.050)*(.35+1.35*n); float s=sh(p); acc+=T*rho*ds*(uL*ph*s+uAmbV); T*=exp(-rho*ds); }
      gl_FragColor=vec4(acc,L*(isSky(d)?1.:1.)); }`, { ...U, ...this.common, uL: { value: new THREE.Color() }, uLd: { value: new THREE.Vector3() }, uAmbV: { value: new THREE.Color() }, uDens: { value: 0 }, uBase: { value: 0 }, mA: { value: new THREE.Matrix4() }, mB: { value: new THREE.Matrix4() }, sA: { value: null }, sB: { value: null } });
  private readonly volBlur = shader(`varying vec2 vUv;uniform sampler2D t;uniform vec2 dir;void main(){vec4 c=texture2D(t,vUv);vec3 s=c.rgb;float w=1.;for(int i=-4;i<=4;i++){if(i==0)continue;vec4 q=textureLod(t,vUv+dir*float(i),0.);float k=exp(-abs(q.a-c.a)/(.10*c.a+1.))*exp(-float(i*i)*.07);s+=q.rgb*k;w+=k;}gl_FragColor=vec4(s/w,c.a);}`, { t: { value: null }, dir: v2() });

  private readonly mergeMat = shader(`varying vec2 vUv;uniform sampler2D tS,tA,tV;uniform float ao,vol,cabin;void main(){vec4 c=texture2D(tS,vUv);if(ao>0.&&!(cabin>.5&&c.a<.12)){float a=texture2D(tA,vUv).r;float l=dot(c.rgb,vec3(.3,.55,.15));c.rgb*=mix(1.,a,ao);}if(vol>0.)c.rgb+=texture2D(tV,vUv).rgb;gl_FragColor=c;}`, { tS: { value: null }, tA: { value: null }, tV: { value: null }, ao: { value: 1 }, vol: { value: 1 }, cabin: { value: 0 } });
  private readonly mbMat = shader(`varying vec2 vUv;${RECON} uniform sampler2D tS;uniform mat4 uPrev;uniform float amt;
    void main(){vec4 c=texture2D(tS,vUv);if(c.a<.12){gl_FragColor=c;return;}float d=texture2D(tD,vUv).r;vec3 P=wpos(vUv,isSky(d)?(rev>.5?2e-6:.99998):d);vec4 q=uPrev*vec4(P,1.);vec2 v=(vUv-(q.xy/q.w*.5+.5))*amt;float l=length(v);v*=min(1.,.045/max(l,1e-5));if(l<.0007){gl_FragColor=c;return;}
      float j=ign(gl_FragCoord.xy)-.5;vec3 s=c.rgb;float w=1.;for(int i=0;i<10;i++){float f=(float(i)+.5+j)/10.-.5;vec2 u=vUv+v*f;vec4 e=textureLod(tS,u,0.);float k=step(.12,e.a)*step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);s+=min(e.rgb,vec3(30.))*k;w+=k;}gl_FragColor=vec4(s/w,c.a);}`, { ...this.common, tS: { value: null }, uPrev: { value: this.prevVP }, amt: { value: 0.5 } });

  private readonly down = shader(`varying vec2 vUv;uniform sampler2D t;uniform vec2 px;uniform float first;
    vec3 s(vec2 o){vec3 c=min(texture2D(t,vUv+o*px).rgb,vec3(60.));if(first>.5){float l=max(c.r,max(c.g,c.b));c/=1.+l*.02;}return c;}
    void main(){vec3 c=s(vec2(0.))*.25;c+=(s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.125;c+=(s(vec2(-2.,0.))+s(vec2(2.,0.))+s(vec2(0.,2.))+s(vec2(0.,-2.)))*.0625;gl_FragColor=vec4(c,1.);}`, { t: { value: null }, px: v2(), first: { value: 0 } });
  private readonly up = shader(`varying vec2 vUv;uniform sampler2D t;uniform vec2 px;uniform float w;
    void main(){vec3 c=texture2D(t,vUv).rgb*.25;for(int i=0;i<4;i++){vec2 o=i==0?vec2(1.,1.):i==1?vec2(-1.,1.):i==2?vec2(1.,-1.):vec2(-1.,-1.);c+=texture2D(t,vUv+o*px).rgb*.1875;}gl_FragColor=vec4(c*w,1.);}`, { t: { value: null }, px: v2(), w: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
  private readonly meterMat = shader(`uniform sampler2D t;void main(){float s=0.,w=0.;for(int y=0;y<8;y++)for(int x=0;x<8;x++){vec2 u=(vec2(float(x),float(y))+.5)/8.;float k=1.-.6*length(u-vec2(.5,.45));vec3 c=texture2D(t,u).rgb;s+=k*log2(max(dot(c,vec3(.25,.6,.15)),1e-4));w+=k;}gl_FragColor=vec4(s/w,0.,0.,1.);}`, { t: { value: null } });
  readonly comp = shader(`varying vec2 vUv;uniform sampler2D tS,tB;uniform float exposure,bloom,vig,sat,fade,sharp,grain,time,contrast,mood;uniform vec2 px;uniform vec3 tint;
    float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    vec3 agx(vec3 v){
      const mat3 a=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
      v=a*v;v=clamp(log2(max(v,vec3(1e-10))),-12.47393,4.026069);v=(v+12.47393)/16.5;
      vec3 x2=v*v,x4=x2*x2;v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
      float l=dot(v,vec3(.2126,.7152,.0722));v=pow(max(v,vec3(0.)),vec3(contrast));v=l+(v-l)*sat;
      // film split tone: cool, slightly green shadows and warm highlights
      float m=dot(v,vec3(.3,.55,.15));v*=mix(vec3(1.),mix(vec3(.90,1.0,1.04),vec3(1.075,1.01,.90),smoothstep(.08,.62,m)),mood);
      const mat3 b=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
      return b*v;}
    void main(){
      vec3 c=texture2D(tS,vUv).rgb;
      if(sharp>0.){vec3 n=(texture2D(tS,vUv+vec2(px.x,0.)).rgb+texture2D(tS,vUv-vec2(px.x,0.)).rgb+texture2D(tS,vUv+vec2(0.,px.y)).rgb+texture2D(tS,vUv-vec2(0.,px.y)).rgb)*.25;vec3 d=c-n;float lim=.14*max(max(c.r,c.g),c.b);c+=clamp(d*sharp,-lim,lim);c=max(c,vec3(0.));}
      c=mix(c,texture2D(tB,vUv).rgb,bloom);
      c*=exposure*tint;
      vec2 q=vUv-.5;q.x*=1.12;c*=1.-vig*smoothstep(.12,.95,dot(q,q)*2.);
      // olive foliage: pull saturated greens towards yellow
      float gr=clamp((c.g-max(c.r,c.b))/max(c.g,1e-4),0.,1.);c=mix(c,vec3(c.r*1.10+c.g*.045,c.g*.93,c.b*.88),gr*mood);
      c=clamp(agx(c),0.,1.);
      c=pow(c,vec3(2.2));c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
      c+=(h(gl_FragCoord.xy+fract(time)*97.)-.5)*(grain+1./255.);
      gl_FragColor=vec4(c*fade,1.);}`,
    { tS: { value: null }, tB: { value: null }, exposure: { value: 0.2 }, bloom: { value: 0.045 }, vig: { value: 0.35 }, sat: { value: 1.18 }, contrast: { value: 1.22 }, mood: { value: 1 }, fade: { value: 1 }, sharp: { value: 0.35 }, grain: { value: 0.008 }, time: { value: 0 }, px: v2(), tint: { value: new THREE.Color(1, 1, 1) } });
  private w = 0; private h = 0;

  constructor(private readonly r: THREE.WebGLRenderer, public samples = 4) { this.scene = this.makeScene(16, 16); this.history = rt(8, 8); }
  private makeScene(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType), minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }
  resize(w: number, h: number, force = false): void {
    if (w === this.w && h === this.h && !force) return;
    this.w = w; this.h = h; U.uA2C.value = this.samples > 0 ? 1 : 0;
    this.scene.depthTexture?.dispose(); this.scene.dispose(); this.scene = this.makeScene(w, h);
    const k = this.flags.ssrFull ? 1 : 2; this.history.depthTexture?.dispose(); this.history.dispose(); this.history = this.makeHistory(Math.ceil(w / k), Math.ceil(h / k));
    for (const t of [this.aoA, this.aoB]) t.setSize(w >> 1, h >> 1); for (const t of [this.volA, this.volB]) t.setSize(w >> 1, h >> 1); this.merged.setSize(w, h); this.blurred.setSize(w, h);
    this.mips.forEach(m => m.dispose()); this.mips = []; let a = w >> 1, b = h >> 1;
    for (let i = 0; i < 6 && Math.min(a, b) > 6; i++) { this.mips.push(rt(a, b)); a >>= 1; b >>= 1; }
    U.uSceneTex.value = this.history.texture; U.uSceneDepth.value = this.history.depthTexture; this.havePrev = false;
  }
  private depthMat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,1.,1.);}', fragmentShader: 'varying vec2 vUv;uniform sampler2D t;uniform highp sampler2D d;void main(){gl_FragColor=texture2D(t,vUv);gl_FragDepth=texture2D(d,vUv).r;}', uniforms: { t: { value: null }, d: { value: null } }, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true });
  private makeHistory(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType), minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }
  /** Keep this frame's colour and depth for reflections and wet glass in the next one. */
  keepHistory(cam: THREE.PerspectiveCamera): void {
    this.depthMat.uniforms.t!.value = this.scene.texture; this.depthMat.uniforms.d!.value = this.scene.depthTexture; pass(this.r, this.depthMat, this.history);
    U.uPrevVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); U.uPrevInv.value.copy(U.uPrevVP.value).invert();
  }
  /** Call when the floating origin moved: last frame's matrix no longer applies. */
  cut(): void { this.havePrev = false; }

  finish(f: FrameInfo, target: THREE.WebGLRenderTarget | null = null): void {
    const r = this.r, F = this.flags, hw = this.w >> 1, hh = this.h >> 1; this.vp.multiplyMatrices(f.cam.projectionMatrix, f.cam.matrixWorldInverse); this.inv.value.copy(this.vp).invert(); this.common.tD.value = this.scene.depthTexture; this.common.uCamP.value.copy(f.cam.position);
    if (F.ao > 0) {
      const u = this.aoMat.uniforms; (u.px!.value as THREE.Vector2).set(1 / hw, 1 / hh); u.uProj!.value = f.cam.projectionMatrix.elements[5]! * 0.5; pass(r, this.aoMat, this.aoA); const b = this.aoBlur.uniforms;
      b.t!.value = this.aoA.texture; b.dir!.value.set(1 / hw, 0); pass(r, this.aoBlur, this.aoB); b.t!.value = this.aoB.texture; b.dir!.value.set(0, 1 / hh); pass(r, this.aoBlur, this.aoA);
    }
    const a = f.shadows[1], c2 = f.shadows[2], vol = F.shafts > 0 && f.density > 1e-6 && !!a?.shadow.map?.depthTexture && !!c2?.shadow.map?.depthTexture;
    if (vol) {
      const u = this.volMat.uniforms; u.mA!.value = a.shadow.matrix; u.mB!.value = c2.shadow.matrix; u.sA!.value = a.shadow.map!.depthTexture; u.sB!.value = c2.shadow.map!.depthTexture; (u.uL!.value as THREE.Color).copy(f.sun).multiplyScalar(F.shafts); u.uLd!.value.copy(f.sunDir); u.uAmbV!.value.copy(f.ambient); u.uDens!.value = f.density; u.uBase!.value = f.base; pass(r, this.volMat, this.volA);
      const b = this.volBlur.uniforms; b.t!.value = this.volA.texture; b.dir!.value.set(1 / hw, 0); pass(r, this.volBlur, this.volB); b.t!.value = this.volB.texture; b.dir!.value.set(0, 1 / hh); pass(r, this.volBlur, this.volA);
    }
    const m = this.mergeMat.uniforms; m.tS!.value = this.scene.texture; m.tA!.value = this.aoA.texture; m.tV!.value = this.volA.texture; m.ao!.value = F.ao; m.cabin!.value = f.cabin ? 1 : 0; m.vol!.value = vol ? 1 : 0; pass(r, this.mergeMat, this.merged);
    let img = this.merged; if (F.blur > 0 && this.havePrev && !f.still && f.dt > 0) { const u = this.mbMat.uniforms; u.tS!.value = this.merged.texture; u.amt!.value = Math.min(1.4, (F.blur * 0.55 * (1 / 60)) / Math.max(f.dt, 1 / 240)); pass(r, this.mbMat, this.blurred); img = this.blurred; }
    this.prevVP.copy(this.vp); this.havePrev = true;
    // bloom
    const M = this.mips; let src: THREE.Texture = img.texture, w = this.w, h = this.h;
    M.forEach((t, i) => { const u = this.down.uniforms; u.t!.value = src; u.px!.value.set(1 / w, 1 / h); u.first!.value = i === 0 ? 1 : 0; pass(r, this.down, t); src = t.texture; w = t.width; h = t.height; });
    if (!this.reading && ++this.tick % 6 === 0 && M.length > 3) { this.meterMat.uniforms.t!.value = M[M.length - 2]!.texture; pass(r, this.meterMat, this.meter); this.reading = true; const buf = new Float32Array(4); r.readRenderTargetPixelsAsync(this.meter, 0, 0, 1, 1, buf).then(() => { if (Number.isFinite(buf[0]!)) { this.metered = 2 ** buf[0]!; this.hasMeter = true; } }, () => undefined).finally(() => { this.reading = false; }); }
    for (let i = M.length - 1; i > 0; i--) { const u = this.up.uniforms; u.t!.value = M[i]!.texture; u.px!.value.set(1 / M[i]!.width, 1 / M[i]!.height); u.w!.value = 0.85; pass(r, this.up, M[i - 1]!); }
    const c = this.comp.uniforms; c.tS!.value = img.texture; c.tB!.value = M[0]?.texture ?? null; c.px!.value.set(1 / this.w, 1 / this.h); pass(r, this.comp, target);
  }
}
