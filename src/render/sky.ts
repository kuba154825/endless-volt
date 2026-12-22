import * as THREE from 'three';
import type { Planet } from '../config/planets';
import { pass, shader } from './fsq';
import { GLSL_COMMON, U } from './shared';
import { makeCloudVolume } from './textures';

const HALF = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };

const ATMO = /* glsl */ `
uniform vec3 uRay, uMieCol, uSun, uMoonDir; uniform vec4 uAtm; // mie, g, amount, sun irradiance
uniform vec3 uSunTint; uniform float uOver, uMoonE, uDk, uMsk;
const float RP=6360e3, RA=6440e3, HR=8000., HM=1300.;
float sph(vec3 o, vec3 d, float r){ float b=dot(o,d), c=dot(o,o)-r*r, h=b*b-c; return h<0.?-1.:-b+sqrt(h); }
vec3 ozone(){ return uAtm.z>0.&&uPlanet<.5 ? vec3(.65e-6,1.88e-6,.085e-6) : vec3(0.); }
vec2 depthTo(vec3 p, vec3 s){
  float L=sph(p,s,RA), ds=L/7.; vec2 o=vec2(0.);
  for(int i=0;i<7;i++){ float h=length(p+s*(float(i)+.5)*ds)-RP; if(h<-2000.) return vec2(1e9); o+=exp(-max(h,0.)/vec2(HR,HM))*ds; }
  return o;
}
vec3 scatter(vec3 dir, vec3 s, float E){
  vec3 o=vec3(0.,RP+400.,0.); float L=sph(o,dir,RA); float ground=-1.;
  { float b=dot(o,dir), c=dot(o,o)-RP*RP, h=b*b-c; if(h>0.&&b<0.) ground=-b-sqrt(h); }
  if(ground>0.) L=ground;
  const int N=20; float mu=dot(dir,s), g=uAtm.y;
  float pr=.0596831*(1.+mu*mu), pm=.1193662*(1.-g*g)*(1.+mu*mu)/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  vec3 bR=uRay, bM=uAtm.x*uMieCol, bMe=vec3(uAtm.x*1.1)/mix(vec3(1.),uMieCol,.6); vec3 R=vec3(0.),M=vec3(0.),MS=vec3(0.); vec2 od=vec2(0.); float prev=0.;
  for(int i=0;i<N;i++){
    float f=(float(i)+1.)/float(N); float t=L*f*f; float ds=t-prev; vec3 p=o+dir*(prev+ds*.5); prev=t;
    float h=max(length(p)-RP,0.); vec2 rho=exp(-h/vec2(HR,HM))*ds; od+=rho;
    vec2 ol=depthTo(p,s);
    vec3 T=exp(-(bR+ozone()*.9)*(od.x+ol.x)-bMe*(od.y+ol.y));
    vec3 Tv=exp(-(bR+ozone()*.9)*od.x-bMe*od.y);
    R+=rho.x*T; M+=rho.y*T;
    MS+=(rho.x*bR+rho.y*bM)*Tv*smoothstep(-.16,.35,dot(normalize(p),s));
  }
  return E*(R*bR*pr+M*bM*pm+MS*.052*uMsk*mix(vec3(1.),uSunTint,.7));
}`;

const LUT_FRAG = `varying vec2 vUv;${GLSL_COMMON}${ATMO}
void main(){
  float v=vUv.y*2.-1.; float el=sign(v)*v*v*1.5707963, az=(vUv.x-.5)*6.2831853;
  vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));
  vec3 c=vec3(0.);
  if(uAtm.z>0.){
    d.y=max(d.y,-.02); d=normalize(d);
    c=scatter(d,uSun,uAtm.w)+scatter(d,uMoonDir,uMoonE)*vec3(.8,.9,1.1);
    // overcast deck: flat, brighter towards zenith
    float day=smoothstep(-.12,.35,uSun.y);
    vec3 grey=(vec3(.62,.66,.72)*mix(vec3(1.),uMieCol,.8))*(.16+.84*day)*day*uAtm.w*.052*(.72+.45*max(d.y,0.))*(1.-.52*uDk);
    float l=dot(c,vec3(.3,.5,.2));
    c=mix(c,mix(grey,vec3(l)*.55,.25)+c*.05,uOver);
    c+=vec3(.0011,.0016,.003)*(1.-day)*(.4+.6*uAtm.z);
  }
  gl_FragColor=vec4(c,1.);
}`;

const CLOUD_FRAG = `precision highp sampler3D; varying vec2 vUv;${GLSL_COMMON}
uniform sampler3D uVol; uniform vec4 uCl; uniform vec3 uSunL,uAmb,uSunD; uniform vec2 uOff; uniform float uDense;
float dens(vec3 p, bool fine){
  float h=(p.y-1300.)/1900.; if(h<0.||h>1.) return 0.;
  vec2 q=p.xz*.000115+uOff;
  float cov=texture2D(uNoise,q*.31).r*.65+texture2D(uNoise,q*.93+.37).a*.35;
  float shape=smoothstep(0.,.12,h)*smoothstep(1.,.35,h);
  float base=texture(uVol,vec3(q.x*2.3,h*.8,q.y*2.3)).r;
  float d=(base*.75+cov*.9)*shape-(1.16-uCl.x*.98);
  if(d<=0.) return 0.;
  if(fine) d-=(1.-texture(uVol,vec3(p.xz*.0011+uOff*3.,p.y*.0011)).g)*.12*(1.-uCl.x*.5);
  return clamp(d*3.4,0.,1.)*uDense;
}
void main(){
  float v=vUv.y; float el=v*v*1.5707963+.004, az=(vUv.x-.5)*6.2831853;
  vec3 d=vec3(sin(az)*cos(el),sin(el),-cos(az)*cos(el));
  // curved shell so clouds sink to the horizon
  float R=9.e5; float b=d.y*R; float t0=-b+sqrt(b*b+2.*R*1300.), t1=-b+sqrt(b*b+2.*R*3200.);
  const int N=36; float ds=(t1-t0)/float(N); float t=t0+ds*hash12(gl_FragCoord.xy);
  float T=1.; vec3 L=vec3(0.); float mu=dot(d,uSunD); float wd=0.,wt=0.;
  float ph=mix(.55+.45*mu*mu, 1.9*pow(max(mu,0.),7.)+2.2*pow(max(mu,0.),60.), .5)+.3;
  for(int i=0;i<N;i++){
    vec3 p=d*t; p.y+=dot(p.xz,p.xz)/(2.*R);
    float k=dens(p,true);
    if(k>.003){
      float od=0.; for(int j=1;j<=4;j++){ float s=float(j*j)*42.; vec3 q=p+uSunD*s; od+=dens(q,false)*float(2*j)*42.; }
      float a=k*ds*.0042; float dT=exp(-a);
      float beer=max(exp(-od*.0052),.34*exp(-od*.0011)); float powder=1.-exp(-od*.008-k*2.5);
      float h=clamp((p.y-1300.)/1900.,0.,1.);
      vec3 S=uSunL*beer*ph*mix(1.,powder,.4)+uAmb*(.38+.75*h);
      L+=T*S*(1.-dT); wd+=t*T*(1.-dT); wt+=T*(1.-dT); T*=dT; if(T<.015) break;
    }
    t+=ds;
  }
  float dist=wt>0.?wd/wt:0.; float fade=exp(-dist*.000028*(1.+uCl.y*2.));
  vec3 hz=skyAt(normalize(vec3(d.x,max(d.y,.03),d.z)));
  gl_FragColor=vec4(mix(hz*(1.-T),L,fade),T);
}`;

const DOME_FRAG = `varying vec3 vDir;${GLSL_COMMON}
uniform sampler2D uC0,uC1; uniform float uMix,uStars,uSunSize,uEnv,uRot,uCloudOn; uniform vec3 uSunDisc,uMoonDir,uGround; uniform float uMoonOn,uFlash;
// 3D value noise from two slices of the shared 2D noise texture: far cheaper to compile and run than hashing corners
float vnoise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 u=i.xy+f.xy; float a=textureLod(uNoise,(u+i.z*vec2(37.,17.)+.5)/256.,0.).b,b=textureLod(uNoise,(u+(i.z+1.)*vec2(37.,17.)+.5)/256.,0.).b; return mix(a,b,f.z); }
float fb(vec3 p){ return vnoise(p)*.5+vnoise(p*2.1+3.)*.25+vnoise(p*4.3+7.)*.13+vnoise(p*8.7)*.07; }
vec3 stars(vec3 d){
  float c=cos(uRot),s=sin(uRot); d=vec3(d.x,d.y*c-d.z*s,d.y*s+d.z*c);
  vec3 col=vec3(0.);
  for(int k=0;k<2;k++){
    float sc=k==0?95.:190.; vec3 a=abs(d); vec2 uv; float f;
    if(a.x>a.y&&a.x>a.z){uv=d.yz/a.x;f=d.x>0.?0.:1.;}else if(a.y>a.z){uv=d.xz/a.y;f=d.y>0.?2.:3.;}else{uv=d.xy/a.z;f=d.z>0.?4.:5.;}
    vec2 g=floor(uv*sc),q=fract(uv*sc)-.5; float h=hash12(g+f*71.+float(k)*213.);
    if(h>.955){ vec2 o=vec2(hash12(g+3.1),hash12(g+9.7))-.5; float m=pow((h-.955)/.045,5.)*2.4+.10; float r=length(q-o*.7); col+=m*exp(-r*r*(k==0?160.:90.))*mix(vec3(1.,.8,.6),vec3(.7,.85,1.2),hash12(g+5.)); }
  }
  float mw=exp(-pow(dot(d,normalize(vec3(.35,.5,.78))),2.)*14.); float n=fb(d*5.);
  col+=vec3(.06,.065,.085)*mw*smoothstep(.25,.75,n)*1.1;
  return col;
}
// lit sphere drawn in the sky; returns normal in xyz, coverage in w
vec4 ball(vec3 d, vec3 c, float r, out vec3 n){ float m=dot(d,c); vec3 q=d-c*m; float k=length(q)/sin(r); n=vec3(0.); if(m<0.||k>1.02) return vec4(0.); n=normalize(q/sin(r)-c*sqrt(max(0.,1.-k*k))); return vec4(1.,1.,1.,smoothstep(1.02,.985,k)); }
void main(){
  vec3 d=normalize(vDir);
  vec3 c=skyAt(vec3(d.x,max(d.y,uEnv>.5?.0:-.015),d.z));
  float vis=1.;
  vec3 extra=vec3(0.);
  float bright=dot(c,vec3(.333));
  float starV=uStars*exp(-bright*90.);
#ifndef ENV
  if(uEnv<.5&&starV>.002&&d.y>-.05) extra+=stars(d)*starV*(uPlanet>1.5&&uPlanet<2.5?.55:.05);
  if(uEnv<.5){
    vec3 n;
    if(uPlanet<.5||uPlanet>3.5){
      if(uMoonOn>.5){
        vec4 b=ball(d,uMoonDir,uPlanet>3.5?.05:.0125,n);
        if(b.w>0.){ float alb=.75+.35*(fb(n*3.+4.)-.5)*2.-.35*smoothstep(.5,.62,fb(n*2.2)); vec3 lc=uPlanet>3.5?vec3(.75,.55,.9):vec3(1.,.97,.9); float lit=max(dot(n,uSunDir),0.); extra=mix(extra,lc*alb*(lit*1.1+.004),b.w); vis=1.-b.w*.0; }
      }
    }
    if(uPlanet>3.5){ // Nyx: second moon and rings
      vec4 b=ball(d,normalize(vec3(-.62,.42,-.66)),.021,n); if(b.w>0.) extra=mix(extra,vec3(.5,.85,.8)*(.7+.5*fb(n*4.))*(max(dot(n,uSunDir),0.)+.01),b.w);
      vec3 rn=normalize(vec3(.42,.32,.85)); float h=dot(d,rn)+.12; float w=.105; if(abs(h)<w&&d.y>-.05){ float u=(h+w)/(2.*w); float a=.35+.65*texture2D(uNoise,vec2(u*.9,.31)).r; a*=smoothstep(0.,.05,u)*smoothstep(1.,.93,u)*(1.-.85*smoothstep(.03,.0,abs(u-.62))); extra+=vec3(.62,.55,.78)*a*(.10+.32*max(uSunDir.y+.25,0.))*smoothstep(-.05,.12,d.y); }
    }
    if(uPlanet>1.5&&uPlanet<2.5){ // Earth above the Moon
      vec3 ec=normalize(vec3(.34,.40,-.85)); vec4 b=ball(d,ec,.042,n);
      if(b.w>0.){ float land=smoothstep(.5,.56,fb(n*2.6+1.7)); float cl=smoothstep(.45,.72,fb(vec3(n.x*3.,n.y*6.,n.z*3.)+9.)); vec3 al=mix(vec3(.02,.07,.22),mix(vec3(.10,.18,.05),vec3(.35,.27,.14),fb(n*5.)),land); al=mix(al,vec3(.95),smoothstep(.82,.9,abs(n.y))); al=mix(al,vec3(1.),cl*.85); float lit=max(dot(n,uSunDir),0.); float rim=pow(1.-max(dot(n,-ec),0.),3.); extra=mix(extra,al*lit*5.5+vec3(.2,.45,1.)*rim*(lit+.03)*4.,b.w); }
      else extra+=vec3(.15,.35,.9)*.10*exp(-max(0.,acos(clamp(dot(d,ec),-1.,1.))-.042)*320.);
    }
  }
#endif
  float mu=dot(d,uSunDir); float ang=acos(clamp(mu,-1.,1.));
  float disc=smoothstep(uSunSize*1.12,uSunSize*.9,ang);
  extra+=uSunDisc*disc*(uEnv>.5?0.:1.)*smoothstep(-.03,.0,d.y);
  c+=extra;
  if(uCloudOn>.5&&d.y>-.01){
    float el=max(d.y,0.004); vec2 uv=vec2(atan(d.x,-d.z)/6.2831853+.5,sqrt(asin(min(el,1.))/1.5707963));
    vec4 k=mix(texture2D(uC0,uv),texture2D(uC1,uv),uMix);
    c=c*k.a+k.rgb;
  }
  c+=uFlash*vec3(.7,.8,1.)*(.35+.65*texture2D(uNoise,d.xz*.35).r);
  // height fog also covers the sky near the horizon
  float a=fogAmount(3800.,max(d.y,0.)); c=mix(c,skyAt(normalize(vec3(d.x,max(d.y,0.)*.8+.035,d.z)))*uFogTint,a*step(.00001,uFog.x+uFog.w));
  if(uEnv>.5) c=mix(c,uGround,smoothstep(.02,-.04,d.y));
  gl_FragColor=vec4(c,1.);
}`;

export interface SkyState {
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  coverage: number;
  overcast: number;
  density: number;
  flash: number;
  ground: THREE.Color;
  starRotation: number;
}

/** Atmosphere LUT, amortised volumetric cloud dome, stars and planets, and the environment map. */
export class Sky {
  readonly lut = new THREE.WebGLRenderTarget(256, 128, { ...HALF, wrapS: THREE.RepeatWrapping });
  private clouds: THREE.WebGLRenderTarget[];
  private readonly lutMat: THREE.ShaderMaterial;
  private readonly cloudMat: THREE.ShaderMaterial;
  readonly dome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly envDome: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly envScene = new THREE.Scene();
  private cube!: THREE.WebGLCubeRenderTarget;
  private cubeCam!: THREE.CubeCamera;
  private readonly pmrem: THREE.PMREMGenerator;
  private env: [THREE.WebGLRenderTarget | null, THREE.WebGLRenderTarget | null] = [null, null];
  private slice = 0;
  private readonly slices = 24;
  private front = 0;
  private lutAge = 99;
  readonly sunColor = new THREE.Color();
  readonly moonColor = new THREE.Color();
  readonly ambient = new THREE.Color();
  private readonly offset = new THREE.Vector2();
  private planet!: Planet;

  constructor(private readonly r: THREE.WebGLRenderer, width = 1536, envSize = 64) {
    this.setEnvSize(envSize);
    U.uSky.value = this.lut.texture;
    const crt = () => new THREE.WebGLRenderTarget(width, width / 4, { ...HALF, wrapS: THREE.RepeatWrapping });
    this.clouds = [crt(), crt(), crt()];
    this.lutMat = shader(LUT_FRAG, { ...U, uRay: { value: new THREE.Vector3() }, uMieCol: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3() }, uMoonDir: { value: new THREE.Vector3() }, uAtm: { value: new THREE.Vector4() }, uSunTint: { value: new THREE.Color(1, 1, 1) }, uOver: { value: 0 }, uMoonE: { value: 0 }, uDk: { value: 0 }, uMsk: { value: 1 } });
    this.cloudMat = shader(CLOUD_FRAG, { ...U, uVol: { value: makeCloudVolume() }, uCl: { value: new THREE.Vector4() }, uSunL: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uSunD: { value: new THREE.Vector3() }, uOff: { value: this.offset }, uDense: { value: 1 } });
    const mk = (env: number) => new THREE.ShaderMaterial({
      vertexShader: 'varying vec3 vDir;uniform float uRev;void main(){vDir=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);gl_Position=vec4(p.xy,uRev>.5?p.w*1e-7:p.w*.999999,p.w);}',
      fragmentShader: DOME_FRAG, defines: env ? { ENV: 1 } : {}, side: THREE.BackSide, depthWrite: false, toneMapped: false,
      uniforms: { ...U, uC0: { value: null }, uC1: { value: null }, uMix: { value: 0 }, uStars: { value: 1 }, uSunSize: { value: 0.0047 }, uEnv: { value: env }, uRot: { value: 0 }, uCloudOn: { value: 1 }, uSunDisc: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3() }, uGround: { value: new THREE.Color() }, uMoonOn: { value: 1 }, uFlash: { value: 0 } },
    });
    const g = new THREE.SphereGeometry(1, 32, 16);
    this.dome = new THREE.Mesh(g, mk(0));
    this.dome.frustumCulled = false; this.dome.renderOrder = 900;
    this.envDome = new THREE.Mesh(g, mk(1));
    this.envDome.frustumCulled = false;
    this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(r);
  }

  /** Must match the light probe: a different size would force every material to recompile. */
  setEnvSize(n: number): void { this.cube?.dispose(); this.env.forEach(e => e?.dispose()); this.env = [null, null]; this.cube = new THREE.WebGLCubeRenderTarget(n, { type: THREE.HalfFloatType, generateMipmaps: false }); this.cubeCam = new THREE.CubeCamera(0.1, 10, this.cube); }

  setPlanet(p: Planet): void {
    this.planet = p;
    const u = this.lutMat.uniforms;
    u.uRay!.value.fromArray(p.rayleigh); u.uMieCol!.value.fromArray(p.mieColor);
    u.uAtm!.value.set(p.mie, p.mieG, p.atmosphere, p.sunIntensity);
    u.uSunTint!.value.fromArray(p.sunColor); u.uMsk!.value = p.id === 'mars' ? 3.4 : p.id === 'titan' ? 1.5 : 1;
    for (const d of [this.dome, this.envDome]) { d.material.uniforms.uSunSize!.value = p.sunSize * 1.6; d.material.uniforms.uCloudOn!.value = p.atmosphere > 0 && p.id !== 'mars' ? 1 : p.id === 'mars' ? 1 : 0; }
    this.lutAge = 99; this.slice = 0;
  }

  /** Direct transmittance towards a light at elevation sin = y. */
  private transmit(y: number, out: THREE.Color, E: number): void {
    const p = this.planet;
    if (p.atmosphere <= 0) { const k = clamp01((y + 0.005) / 0.01) * E; out.setRGB(p.sunColor[0] * k, p.sunColor[1] * k, p.sunColor[2] * k); return; }
    const deg = Math.asin(Math.max(-1, Math.min(1, y))) * 57.2958;
    const am = 1 / (Math.max(y, 0) + 0.50572 * Math.max(0.1, deg + 6.07995) ** -1.6364);
    const vis = clamp01((deg + 0.9) / 1.4);
    const oz = p.id === 'earth' ? [0.0195, 0.056, 0.0026] : [0, 0, 0];
    const f = (i: number) => E * vis * p.sunColor[i]! * Math.exp(-(p.rayleigh[i]! * 8000 + oz[i]! + (p.mie * 1.1 * 1300) / (0.4 + 0.6 * p.mieColor[i]!)) * am);
    out.setRGB(f(0), f(1), f(2));
  }

  update(s: SkyState, dt: number, windX: number, windZ: number, force = false): void {
    const p = this.planet, u = this.lutMat.uniforms, r = this.r;
    this.transmit(s.sunDir.y, this.sunColor, p.sunIntensity);
    const moonE = p.id === 'nyx' ? 0.16 : p.id === 'earth' ? 0.085 : 0;
    this.transmit(s.moonDir.y, this.moonColor, moonE);
    this.moonColor.r *= 0.72; this.moonColor.g *= 0.86; this.moonColor.b *= 1.12;
    this.offset.x += windX * dt * 0.00016; this.offset.y += windZ * dt * 0.00016;
    U.uCloud.value.x = (this.offset.x * 0.31) % 1; U.uCloud.value.y = (this.offset.y * 0.31) % 1;

    if (force || ++this.lutAge > 3) {
      this.lutAge = 0;
      u.uSun!.value.copy(s.sunDir); u.uMoonDir!.value.copy(s.moonDir); u.uOver!.value = s.overcast; u.uDk!.value = Math.min(1, s.density / 1.4); u.uMoonE!.value = moonE;
      pass(r, this.lutMat, this.lut);
    }
    // clouds: one vertical slice per frame, cross-faded between finished maps
    const c = this.cloudMat.uniforms;
    const day = clamp01((s.sunDir.y + 0.12) / 0.4);
    const useMoon = this.sunColor.r + this.sunColor.g < 0.05;
    const L = useMoon ? this.moonColor : this.sunColor;
    this.ambient.setRGB(0.5, 0.62, 0.85).multiplyScalar(p.sunIntensity * 0.055 * (0.012 + day * 0.988));
    this.ambient.r *= p.mieColor[0]; this.ambient.g *= p.mieColor[1]; this.ambient.b *= p.mieColor[2];
    c.uAmb!.value.copy(this.ambient).multiplyScalar(1 - 0.42 * s.density);
    c.uSunL!.value.copy(L).multiplyScalar(0.33 * (1 - 0.8 * s.overcast));
    c.uSunD!.value.copy(useMoon ? s.moonDir : s.sunDir);
    c.uCl!.value.set(s.coverage, p.haze - 1, 0, 0); c.uDense!.value = 1 + s.density;
    if (p.atmosphere > 0) {
      const n = force ? this.slices : 1;
      for (let i = 0; i < n; i++) {
        const t = this.clouds[(this.front + 2) % 3]!;
        const w = t.width / this.slices;
        t.scissorTest = true; t.scissor.set(Math.floor(this.slice * w), 0, Math.ceil(w), t.height);
        pass(r, this.cloudMat, t);
        if (++this.slice >= this.slices) { this.slice = 0; this.front = (this.front + 1) % 3; }
      }
    }
    for (const d of [this.dome, this.envDome]) {
      const q = d.material.uniforms;
      q.uC0!.value = this.clouds[this.front]!.texture; q.uC1!.value = this.clouds[(this.front + 1) % 3]!.texture;
      q.uMix!.value = this.slice / this.slices;
      q.uMoonDir!.value.copy(s.moonDir); q.uRot!.value = s.starRotation; q.uFlash!.value = s.flash;
      q.uStars!.value = p.id === 'titan' ? 0 : 1; q.uMoonOn!.value = 1;
      q.uSunDisc!.value.copy(this.sunColor).multiplyScalar(60 * (1 - s.overcast));
      q.uGround!.value.copy(s.ground);
    }
  }

  /** Re-render the image based lighting; returns the texture for scene.environment. */
  bakeEnvironment(): THREE.Texture {
    const [a, b] = this.env;
    this.cubeCam.update(this.r, this.envScene);
    const t = b ? this.pmrem.fromCubemap(this.cube.texture, b as unknown as THREE.WebGLCubeRenderTarget) : this.pmrem.fromCubemap(this.cube.texture);
    this.env = [t, a];
    return t.texture;
  }
}
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
