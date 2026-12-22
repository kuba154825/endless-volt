import * as THREE from 'three';
import { pass, shader } from './fsq';
import { U } from './shared';

const rt = (w: number, h: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });

/** HDR scene target, bloom pyramid, light shafts, AgX tone mapping, grading and gentle sharpening. */
export class Post {
  scene: THREE.WebGLRenderTarget;
  history: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private readonly down = shader(`varying vec2 vUv;uniform sampler2D t;uniform vec2 px;uniform float first;
    vec3 s(vec2 o){vec3 c=min(texture2D(t,vUv+o*px).rgb,vec3(60.));if(first>.5){float l=max(c.r,max(c.g,c.b));c/=1.+l*.02;}return c;}
    void main(){vec3 c=s(vec2(0.))*.25;c+=(s(vec2(-1.,-1.))+s(vec2(1.,-1.))+s(vec2(-1.,1.))+s(vec2(1.,1.)))*.125;c+=(s(vec2(-2.,0.))+s(vec2(2.,0.))+s(vec2(0.,2.))+s(vec2(0.,-2.)))*.0625;gl_FragColor=vec4(c,1.);}`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  private readonly up = shader(`varying vec2 vUv;uniform sampler2D t;uniform vec2 px;uniform float w;
    void main(){vec3 c=texture2D(t,vUv).rgb*.25;for(int i=0;i<4;i++){vec2 o=i==0?vec2(1.,1.):i==1?vec2(-1.,1.):i==2?vec2(1.,-1.):vec2(-1.,-1.);c+=texture2D(t,vUv+o*px).rgb*.1875;}gl_FragColor=vec4(c*w,1.);}`,
    { t: { value: null }, px: { value: new THREE.Vector2() }, w: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
  private readonly copy = shader('varying vec2 vUv;uniform sampler2D t;void main(){gl_FragColor=texture2D(t,vUv);}', { t: { value: null } });
  readonly comp = shader(`varying vec2 vUv;uniform sampler2D tS,tB,tD;uniform float exposure,bloom,vig,sat,fade,sharp,grain,time,shaft,contrast,rev;uniform vec2 px,sunUv;uniform vec3 tint,sunC;
    float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    vec3 agx(vec3 v){
      const mat3 a=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
      v=a*v;v=clamp(log2(max(v,vec3(1e-10))),-12.47393,4.026069);v=(v+12.47393)/16.5;
      vec3 x2=v*v,x4=x2*x2;v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
      float l=dot(v,vec3(.2126,.7152,.0722));v=pow(max(v,vec3(0.)),vec3(contrast));v=l+(v-l)*sat;
      const mat3 b=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
      return b*v;}
    void main(){
      vec3 c=texture2D(tS,vUv).rgb;
      if(sharp>0.){vec3 n=(texture2D(tS,vUv+vec2(px.x,0.)).rgb+texture2D(tS,vUv-vec2(px.x,0.)).rgb+texture2D(tS,vUv+vec2(0.,px.y)).rgb+texture2D(tS,vUv-vec2(0.,px.y)).rgb)*.25;vec3 d=c-n;float lim=.12*max(max(c.r,c.g),c.b);c+=clamp(d*sharp,-lim,lim);c=max(c,vec3(0.));}
      vec3 b=texture2D(tB,vUv).rgb;
      c=mix(c,b,bloom);
      if(shaft>0.){float s=0.;vec2 d=(sunUv-vUv)/22.;vec2 p=vUv+d*h(gl_FragCoord.xy);float w=1.;for(int i=0;i<20;i++){float z=texture2D(tD,p).r;s+=(rev>.5?step(z,1e-6):step(.99999,z))*w;w*=.94;p+=d;}c+=sunC*s*.05*shaft*exp(-length((sunUv-vUv)*vec2(1.7,1.))*2.6);}
      c*=exposure*tint;
      c=agx(c);
      vec2 q=vUv-.5;c*=1.-vig*dot(q,q)*1.5;
      c=clamp(c,0.,1.);
      c=pow(c,vec3(2.2));c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
      c+=(h(gl_FragCoord.xy+fract(time)*97.)-.5)*(grain+1./255.);
      gl_FragColor=vec4(c*fade,1.);}`,
    { tS: { value: null }, tB: { value: null }, tD: { value: null }, exposure: { value: 0.2 }, bloom: { value: 0.045 }, vig: { value: 0.35 }, sat: { value: 1.18 }, contrast: { value: 1.22 }, fade: { value: 1 }, sharp: { value: 0.3 }, grain: { value: 0.006 }, time: { value: 0 }, shaft: { value: 0 }, rev: U.uRev, px: { value: new THREE.Vector2() }, sunUv: { value: new THREE.Vector2() }, tint: { value: new THREE.Color(1, 1, 1) }, sunC: { value: new THREE.Color() } });
  private w = 0; private h = 0;

  constructor(private readonly r: THREE.WebGLRenderer, public samples = 4) {
    this.scene = this.makeScene(16, 16);
    this.history = rt(8, 8, { minFilter: THREE.LinearFilter });
  }
  private makeScene(w: number, h: number): THREE.WebGLRenderTarget {
    const d = new THREE.DepthTexture(w, h, THREE.FloatType);
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: d, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }
  resize(w: number, h: number, force = false): void {
    if (w === this.w && h === this.h && !force) return;
    this.w = w; this.h = h;
    this.scene.depthTexture?.dispose(); this.scene.dispose();
    this.scene = this.makeScene(w, h);
    this.history.dispose();
    this.history = this.makeHistory(w >> 1, h >> 1);
    this.mips.forEach(m => m.dispose()); this.mips = [];
    let a = w >> 1, b = h >> 1;
    for (let i = 0; i < 6 && Math.min(a, b) > 6; i++) { this.mips.push(rt(a, b)); a >>= 1; b >>= 1; }
    U.uSceneTex.value = this.history.texture; U.uSceneDepth.value = this.history.depthTexture;
  }
  private depthMat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,1.,1.);}', fragmentShader: 'varying vec2 vUv;uniform sampler2D t;uniform highp sampler2D d;void main(){gl_FragColor=texture2D(t,vUv);gl_FragDepth=texture2D(d,vUv).r;}', uniforms: { t: { value: null }, d: { value: null } }, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true });
  private makeHistory(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType), minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }

  /** Keep last frame colour and depth for screen-space reflections in puddles. */
  keepHistory(cam: THREE.PerspectiveCamera): void {
    this.depthMat.uniforms.t!.value = this.scene.texture; this.depthMat.uniforms.d!.value = this.scene.depthTexture;
    pass(this.r, this.depthMat, this.history);
    U.uPrevVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    U.uPrevInv.value.copy(U.uPrevVP.value).invert();
  }

  finish(target: THREE.WebGLRenderTarget | null = null): void {
    const r = this.r, m = this.mips;
    let src: THREE.Texture = this.scene.texture, w = this.w, h = this.h;
    m.forEach((t, i) => {
      this.down.uniforms.t!.value = src; this.down.uniforms.px!.value.set(1 / w, 1 / h); this.down.uniforms.first!.value = i === 0 ? 1 : 0;
      pass(r, this.down, t); src = t.texture; w = t.width; h = t.height;
    });
    for (let i = m.length - 1; i > 0; i--) {
      this.up.uniforms.t!.value = m[i]!.texture; this.up.uniforms.px!.value.set(1 / m[i]!.width, 1 / m[i]!.height); this.up.uniforms.w!.value = 0.85;
      pass(r, this.up, m[i - 1]!);
    }
    const c = this.comp.uniforms;
    c.tS!.value = this.scene.texture; c.tB!.value = m[0]?.texture ?? null; c.tD!.value = this.scene.depthTexture; c.px!.value.set(1 / this.w, 1 / this.h);
    // the pyramid sums six levels; normalise so bloom is energy preserving
    pass(r, this.norm(), target);
  }
  private norm(): THREE.Material { return this.comp; }
  blit(t: THREE.Texture, to: THREE.WebGLRenderTarget | null): void { this.copy.uniforms.t!.value = t; pass(this.r, this.copy, to); }
}
