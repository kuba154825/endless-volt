import * as THREE from 'three';
import { pass, shader } from './fsq';
import { GLSL_COMMON, U } from './shared';

/** One wiper in windscreen UV space: the blade runs from r0 to r1 along `angle` around `pivot`. */
export interface WiperPose { pivot: THREE.Vector2; r0: number; r1: number; angle: number; prev: number }

const W = 768, H = 512;

/**
 * Windscreen water simulation in windscreen UV space.
 * Texture A: R = height of small static droplets, G = running / merged water, B = residual film (wiper streaks), A = snow.
 * Texture B: drop particles (position, radius, velocity) advected by gravity and airflow and splatted into A.
 */
export class Windshield {
  private a: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  readonly uniforms = {
    uWater: { value: null as THREE.Texture | null }, uWsOn: { value: 0 },
    uWsPx: { value: new THREE.Vector2(1 / W, 1 / H) }, uFrost: { value: 0 }, uWsAspect: { value: 1.6 },
  };
  private readonly sim: THREE.ShaderMaterial;
  private readonly N = 420;
  private readonly drops: Float32Array; // x y r vx vy wet
  private readonly dropGeo: THREE.InstancedBufferGeometry;
  private readonly dropAttr: THREE.InstancedBufferAttribute;
  private readonly dropScene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private seed = 1;
  amount = 0;
  snow = 0;

  constructor(private readonly r: THREE.WebGLRenderer, readonly size: THREE.Vector2) {
    const mk = () => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.a = [mk(), mk()];
    const wip = () => new THREE.Vector4();
    this.uniforms.uWsAspect.value = size.x / size.y;
    this.sim = shader(`varying vec2 vUv; uniform sampler2D t; uniform float dt,rain,snow,speed,time,warm,visc; uniform vec2 asp; uniform vec4 w0,w1; uniform vec2 p0,p1; uniform float seed;
      float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      // swept sector between the previous and current blade angle: x = cleared 0..1, y = trailing edge line
      vec3 wipe(vec2 q,vec2 pv,vec4 w){ vec2 d=q-pv; float r=length(d); if(r<w.x||r>w.y) return vec3(0.); float a=atan(d.y,d.x); float lo=min(w.z,w.w),hi=max(w.z,w.w); float e=.004/r; float in_=smoothstep(lo-e,lo+e*.2,a)*smoothstep(hi+e,hi-e*.2,a); float moved=step(1e-5,hi-lo);
        float edge=smoothstep(.010,.0,abs(r-w.y+.006))+smoothstep(.008,.0,abs(r-w.x-.004)); return vec3(in_*moved,edge*in_*moved,r); }
      void main(){
        vec2 q=vUv*asp; vec4 c=texture2D(t,vUv);
        // static beads evaporate slowly, runs drain, film dries
        float flow=(.05+speed*.0009)*dt; vec4 up=texture2D(t,vUv+vec2(0.,(speed>22.?-1.:1.)*flow*.35));
        c.g=mix(c.g,up.g,.5)*exp(-dt*.9); c.r*=exp(-dt*(.10+speed*.004)); c.b*=exp(-dt*(.55+speed*.012));
        // new small beads
        if(rain>0.){ for(int k=0;k<2;k++){ float s=k==0?70.:125.; vec2 g=floor(q*s+float(k)*7.3),f=fract(q*s+float(k)*7.3)-.5; float n=h12(g+seed*13.7+float(k)*31.); float p=rain*dt*(k==0?.20:.30); if(n<p){ vec2 o=(vec2(h12(g+seed),h12(g+seed+5.))-.5)*.5; float rad=.16+.24*h12(g+2.7+seed); float d=length((f-o)*vec2(1.,.86)); c.r=max(c.r,smoothstep(rad,rad*.35,d)*(.35+.65*rad*2.4)); } } }
        if(snow>0.){ for(int k=0;k<2;k++){ float s=k==0?46.:80.; vec2 g=floor(q*s+float(k)*3.1),f=fract(q*s+float(k)*3.1)-.5; float n=h12(g+seed*7.7+float(k)*11.); if(n<snow*dt*.9){ float rad=.30+.3*h12(g+seed); float d=length(f-(vec2(h12(g+1.),h12(g+2.))-.5)*.4); c.a=min(1.,c.a+smoothstep(rad,rad*.3,d)*.55); } } }
        float melt=dt*(.012+warm*.05); float m=min(c.a,melt); c.a-=m; c.r=min(1.,c.r+m*.6*step(h12(floor(q*90.)),.35));
        for(int k=0;k<2;k++){
          vec3 w=wipe(q,k==0?p0:p1,k==0?w0:w1);
          if(w.x>0.){
            float had=clamp(c.r+c.g+c.a,0.,1.);
            float streak=smoothstep(.80,.97,h12(vec2(floor(w.z*330.),k==0?3.:9.)))*.55+.18;
            c.r*=1.-w.x; c.a*=1.-w.x*.985; c.g*=1.-w.x; c.b=max(c.b*(1.-w.x*.3),had*streak*w.x*.55);
            c.g=max(c.g,w.y*had*.75); }
        }
        gl_FragColor=clamp(c,0.,1.);
      }`, {
      t: { value: null }, dt: { value: 0 }, rain: { value: 0 }, snow: { value: 0 }, speed: { value: 0 }, time: { value: 0 }, warm: { value: 0 }, visc: { value: 1 }, seed: { value: 0 },
      asp: { value: size }, w0: { value: wip() }, w1: { value: wip() }, p0: { value: new THREE.Vector2() }, p1: { value: new THREE.Vector2() },
    });
    this.drops = new Float32Array(this.N * 6);
    this.dropGeo = new THREE.InstancedBufferGeometry();
    this.dropGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); this.dropGeo.setIndex([0, 1, 2, 0, 2, 3]);
    this.dropAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.N * 4), 4); this.dropAttr.setUsage(THREE.DynamicDrawUsage);
    this.dropGeo.setAttribute('iD', this.dropAttr);
    const m = new THREE.ShaderMaterial({
      uniforms: { asp: { value: size } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'attribute vec4 iD; varying vec2 q; varying float s; uniform vec2 asp; void main(){ q=position.xy; s=iD.w; vec2 p=iD.xy+position.xy*iD.z*vec2(1.,1.+min(s*2.2,1.4)); gl_Position=vec4(p/asp*2.-1.,0.,1.); }',
      fragmentShader: 'varying vec2 q; varying float s; void main(){ float d=length(vec2(q.x*(1.+.35*q.y*min(s*2.,1.)),q.y)); float h=sqrt(max(0.,1.-d*d)); if(d>1.) discard; gl_FragColor=vec4(0.,h,0.,0.); }',
    });
    const mesh = new THREE.Mesh(this.dropGeo, m); mesh.frustumCulled = false; this.dropScene.add(mesh);
    for (let i = 0; i < this.N; i++) this.drops[i * 6 + 2] = 0;
    this.clear();
  }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  clear(): void {
    const prev = this.r.getRenderTarget(), c = this.r.getClearColor(new THREE.Color()), a = this.r.getClearAlpha();
    this.r.setClearColor(0, 0);
    for (const t of this.a) { this.r.setRenderTarget(t); this.r.clear(); }
    this.r.setClearColor(c, a); this.r.setRenderTarget(prev); this.amount = 0; this.snow = 0;
    this.drops.fill(0);
    this.uniforms.uWater.value = this.a[0].texture;
  }

  /**
   * rain/snow: 0..1 intensity hitting the glass, speed in m/s, air relative to Earth, g in m/s².
   */
  update(dt: number, rain: number, snow: number, speed: number, air: number, g: number, warm: number, wipers: readonly WiperPose[]): void {
    const s = this.sim.uniforms, D = this.drops, N = this.N, [w, h] = [this.size.x, this.size.y];
    // impact rate grows with speed because the car drives into the rain
    const flux = rain * (0.55 + Math.min(1.5, speed / 28));
    this.amount = Math.max(flux, this.amount - dt * 0.06); this.snow = Math.max(snow, this.snow - dt * 0.03);
    const active = this.amount > 0.001 || this.snow > 0.001;
    this.uniforms.uWsOn.value = active ? 1 : 0;
    if (!active) return;
    // --- larger drops: land, merge, run down or get pushed up by the airflow
    let births = flux * dt * 95;
    const lift = 0.5 * 1.225 * air * speed * speed * 0.0011, pull = g / 9.81;
    const push = lift - 0.42 * pull; // + = up the glass
    for (let i = 0; i < N; i++) {
      const k = i * 6;
      if (D[k + 2]! <= 0) {
        if (births > this.rnd()) { births--; D[k] = this.rnd() * w; D[k + 1] = this.rnd() * h; D[k + 2] = 0.0035 + 0.006 * this.rnd() ** 2; D[k + 3] = D[k + 4] = 0; D[k + 5] = this.rnd(); }
        continue;
      }
      let r = D[k + 2]!;
      const x = D[k]!, y = D[k + 1]!;
      const crit = 0.0062 * (0.75 + 0.6 * D[k + 5]!); // surface tension holds small drops
      if (r > crit || Math.abs(push) > 0.9) {
        const drive = push * (r / 0.006) * 0.42, outward = (x / w - 0.5) * Math.max(0, lift) * 0.35;
        D[k + 4] = D[k + 4]! + (drive - D[k + 4]!) * Math.min(1, dt * 3.5);
        D[k + 3] = D[k + 3]! + (outward + (this.rnd() - 0.5) * 0.16 - D[k + 3]!) * Math.min(1, dt * 5);
        r -= Math.hypot(D[k + 3]!, D[k + 4]!) * dt * 0.0045; // leaves a trail
      } else { D[k + 3] = D[k + 3]! * 0.8; D[k + 4] = D[k + 4]! * 0.8; r -= dt * 0.00012; r += flux * dt * 0.0008; }
      const nx = x + D[k + 3]! * dt, ny = y + D[k + 4]! * dt;
      D[k] = nx; D[k + 1] = ny;
      if (nx < 0 || nx > w || ny < -0.02 || ny > h + 0.02 || r < 0.0022) r = 0;
      for (const p of wipers) {
        if (p.angle === p.prev) continue;
        const dx = nx - p.pivot.x, dy = ny - p.pivot.y, d = Math.hypot(dx, dy);
        if (d < p.r0 || d > p.r1) continue;
        const a = Math.atan2(dy, dx), lo = Math.min(p.angle, p.prev) - 0.02, hi = Math.max(p.angle, p.prev) + 0.02;
        if (a > lo && a < hi) r = 0;
      }
      D[k + 2] = Math.min(r, 0.012);
    }
    for (let i = 0; i < N; i++) {
      const k = i * 6; if (D[k + 2]! <= 0.006) continue;
      for (let j = i + 1; j < Math.min(N, i + 60); j++) {
        const m = j * 6; if (D[m + 2]! <= 0) continue;
        const dx = D[k]! - D[m]!, dy = D[k + 1]! - D[m + 1]!, rr = D[k + 2]! + D[m + 2]!;
        if (dx * dx + dy * dy < rr * rr * 0.7) { D[k + 2] = Math.min(0.012, Math.cbrt(D[k + 2]! ** 3 + D[m + 2]! ** 3)); D[m + 2] = 0; }
      }
    }
    const at = this.dropAttr.array;
    for (let i = 0; i < N; i++) { const k = i * 6; at[i * 4] = D[k]!; at[i * 4 + 1] = D[k + 1]!; at[i * 4 + 2] = D[k + 2]!; at[i * 4 + 3] = Math.abs(D[k + 4]!); }
    this.dropAttr.needsUpdate = true;

    s.t!.value = this.a[0].texture; s.dt!.value = Math.min(dt, 0.05); s.rain!.value = flux; s.snow!.value = snow * (1 + speed / 20); s.speed!.value = speed; s.warm!.value = warm; s.seed!.value = this.rnd() * 97;
    wipers.forEach((p, i) => { (s[`w${i}`]!.value as THREE.Vector4).set(p.r0, p.r1, p.prev, p.angle); (s[`p${i}`]!.value as THREE.Vector2).copy(p.pivot); });
    pass(this.r, this.sim, this.a[1]);
    const prev = this.r.getRenderTarget(), auto = this.r.autoClear; this.r.autoClear = false;
    this.r.setRenderTarget(this.a[1]); this.r.render(this.dropScene, this.cam); this.r.setRenderTarget(prev); this.r.autoClear = auto;
    this.a.reverse();
    this.uniforms.uWater.value = this.a[0].texture;
  }

  /**
   * Glass as premultiplied layers: film, beads, snow, then the reflection. Dry glass stays perfectly sharp because
   * only water samples the previous frame (`uSceneTex`), offset by the surface slope of the droplet.
   */
  material(kind: 'front' | 'side'): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { ...U, ...this.uniforms, uInside: glassInside }, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, // keep the motion-blur mask
      defines: kind === 'front' ? { FRONT: 1 } : {},
      vertexShader: 'varying vec2 vW; varying vec3 vP,vN,vL; varying vec4 vS; void main(){ vW=uv; vL=position; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normalize(mat3(modelMatrix)*normal); vS=projectionMatrix*viewMatrix*w; gl_Position=vS; }',
      fragmentShader: `varying vec2 vW; varying vec3 vP,vN,vL; varying vec4 vS; ${GLSL_COMMON} uniform sampler2D uWater,uSceneTex; uniform float uWsOn,uFrost,uInside; uniform vec2 uWsPx;
        vec4 water(vec2 p){
        #ifdef FRONT
          return texture2D(uWater,p);
        #else
          // side and rear glass: procedural beads that creep backwards
          vec4 r=vec4(0.); for(int k=0;k<2;k++){ float s=k==0?42.:78.; vec2 q=p*s; q.x+=k==0?floor(uTime*1.5)*0.:0.; vec2 g=floor(q),f=fract(q)-.5; float n=hash12(g+float(k)*17.); float life=fract(uTime*(.03+.05*n)+n*7.); vec2 o=(vec2(hash12(g+3.),hash12(g+8.))-.5)*.5; float rad=(.14+.26*hash12(g+1.))*smoothstep(0.,.1,life)*smoothstep(1.,.7,life); float d=length((f-o)*vec2(1.,.8)); r.r=max(r.r,step(n,uWet*.62+uRain*.3)*smoothstep(rad,rad*.3,d)); }
          r.a=uSnow*uSnow*smoothstep(.62,.80,texture2D(uNoise,p*.9).r+.25*uSnow*step(p.y,.2)); return r;
        #endif
        }
        float ht(vec2 p){ vec4 c=water(p); return c.r*.55+c.g; }
        vec4 over(vec4 b,vec3 c,float a){ return vec4(c*a+b.rgb*(1.-a),a+b.a*(1.-a)); }
        void main(){
          #ifdef FRONT
          vec2 P=vW; vec2 e=uWsPx;
          #else
          vec2 P=abs(vL.x)>.45?vL.zy:vL.xz; vec2 e=vec2(.0014);
          #endif
          vec3 V=normalize(cameraPosition-vP); vec3 N=normalize(vN); if(dot(N,V)<0.) N=-N; vec2 sc=vS.xy/vS.w*.5+.5;
          float F=.035+.965*pow(1.-max(dot(N,V),0.),5.); vec3 R=reflect(-V,N); vec3 env=skyAt(normalize(vec3(R.x,abs(R.y)+.02,R.z)));
          float dist=distance(vP,cameraPosition); vec4 o=vec4(0.);
          #ifndef FRONT
          o=over(o,vec3(.004,.006,.006),uInside>.5?.10:.34);
          #endif
          #ifdef FRONT
          if(uWsOn>.5){
          #else
          if(uWet>.02||uSnow>.05){
          #endif
            vec4 w=water(P); float h=w.r*.55+w.g; vec2 g=vec2(ht(P+vec2(e.x,0.))-ht(P-vec2(e.x,0.)),ht(P+vec2(0.,e.y))-ht(P-vec2(0.,e.y))); float wet=smoothstep(.05,.20,h); if(uInside<.5) g.x=-g.x;
            float film=clamp(w.b*.95,0.,1.);
            if(film>.01){ vec3 bl=(texture2D(uSceneTex,sc+vec2(.005,.002)).rgb+texture2D(uSceneTex,sc-vec2(.005,-.002)).rgb+texture2D(uSceneTex,sc+vec2(-.002,.006)).rgb+texture2D(uSceneTex,sc+vec2(.002,-.006)).rgb)*.25; o=over(o,bl*1.02+skyAt(vec3(0.,.5,-.86))*.03,film*.85); }
            if(wet>.01){
              float k=1./max(.4,dist); vec2 a=clamp(sc-g*.13*k,.003,.997), b=clamp(sc-g*.34*k,.003,.997);
              vec3 c=mix(texture2D(uSceneTex,a).rgb,texture2D(uSceneTex,b).rgb,.55); float sl=length(g);
              c*=1.-.45*smoothstep(.12,.75,sl)*smoothstep(-.2,.5,-g.y+.2); c+=skyAt(vec3(0.,1.,0.))*smoothstep(.12,.6,g.y)*.30;
              vec3 Nw=normalize(N+vec3(g.x,0.,-g.y)*1.6); c+=uSunCol*pow(max(dot(reflect(-uSunDir,Nw),V),0.),40.)*.05; o=over(o,c,wet*.97); }
            float sn=smoothstep(.10,.55,w.a); if(sn>.01){ vec3 light=skyAt(vec3(0.,1.,0.))*2.4+uSunCol*.10*max(uSunDir.y,0.); o=over(o,light*(uInside>.5?.55:.95)*(.80+.35*texture2D(uNoise,P*6.).b),sn*.97); }
          }
          #ifdef FRONT
          float fr=uFrost*smoothstep(.30,.0,min(min(vW.x,1.-vW.x),min(vW.y,1.-vW.y))+.35*(texture2D(uNoise,vW*2.).r-.4)); o=over(o,skyAt(vec3(0.,1.,0.))*2.,fr*.6);
          #endif
          float rf=(uInside>.5?F*.10:F)*(1.-uIndoor*.8); o=vec4(o.rgb*(1.-rf)+env*rf,o.a+rf*(1.-o.a));
          gl_FragColor=o;
        }`,
    });
  }
}
/** 1 while the camera sits in the cabin; shared by every pane. */
export const glassInside = { value: 1 };
