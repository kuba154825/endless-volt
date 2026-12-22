import * as THREE from 'three';
import { GLSL_COMMON, U } from './shared';

const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };

export type FallKind = 'rain' | 'snow' | 'leaf' | 'dust' | 'spark';
const KIND: Record<FallKind, number> = { rain: 0, snow: 1, leaf: 2, dust: 3, spark: 4 };

/** Precipitation in a camera-centred box that wraps in world space, so drops never travel with the car. */
export class Fall {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly off = new THREE.Vector3();
  private readonly box: THREE.Vector3;
  constructor(readonly kind: FallKind, readonly count: number, box: [number, number, number]) {
    const g = quad(), s = new Float32Array(count * 4);
    for (let i = 0; i < s.length; i++) s[i] = Math.random();
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
    this.box = new THREE.Vector3(...box);
    const m = new THREE.ShaderMaterial({
      defines: { KIND: KIND[kind] }, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      uniforms: { ...U, uOff: { value: new THREE.Vector3() }, uBox: { value: this.box }, uVel: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uLight: { value: new THREE.Color() }, uHead: { value: 0 }, uSize: { value: 1 }, uTint: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `attribute vec4 aS; varying vec2 q; varying float a; varying vec3 col; ${GLSL_COMMON} uniform mat4 uCar; uniform vec3 uOff,uBox,uVel,uLight,uTint; uniform float uAmount,uHead,uSize;
        void main(){
          q=position.xy; vec3 r=mod(aS.xyz*uBox+uOff,uBox)-uBox*.5; vec3 wp=cameraPosition+r; a=step(aS.w,uAmount);
          #if KIND==1
            wp.xz+=vec2(sin(uTime*1.3+aS.w*50.),cos(uTime*1.1+aS.w*70.))*.22;
          #elif KIND==2
            wp+=vec3(sin(uTime*1.1+aS.w*50.)*.7,sin(uTime*2.+aS.w*31.)*.15,cos(uTime*.9+aS.w*70.)*.7);
          #elif KIND==4
            wp+=vec3(sin(uTime*.6+aS.w*50.),sin(uTime*.9+aS.w*31.)*.6,cos(uTime*.5+aS.w*70.))*1.1;
          #endif
          vec3 c=(uCar*vec4(wp,1.)).xyz; if(abs(c.x)<1.02&&c.y>-.1&&c.y<1.36&&c.z>-2.45&&c.z<2.5) a=0.; if(a>0.&&inTunnel(wp)>.5) a=0.;
          vec3 V=normalize(cameraPosition-wp); float d=length(r);
          #if KIND==0
            vec3 ax=uVel; float len=length(ax); ax/=max(len,.01); vec3 s=normalize(cross(ax,V)); float w=(.0016+.0011*aS.x)*uSize*(1.+d*.10); vec3 p=wp+s*position.x*w-ax*(position.y-.5)*clamp(len*.016,.02*uSize,.95); a*=.30*smoothstep(.35,1.4,d)*(1.-smoothstep(uBox.x*.32,uBox.x*.5,d));
          #else
            vec3 s=normalize(cross(vec3(0.,1.,0.),V)),u=cross(V,s); float w=.012;
            #if KIND==1
              w=(.0075+.011*aS.x*aS.x)*(1.+d*.05); vec3 st=uVel*.010; vec3 p=wp+(s*position.x+u*(position.y*2.-1.))*w+st*(position.y-.5); a*=.92;
            #elif KIND==2
              float t=uTime*2.4*(aS.x+.4)+aS.w*40.; vec3 n1=vec3(cos(t),sin(t*.7),sin(t)); w=.035+.03*aS.y; vec3 p=wp+(n1*position.x+normalize(cross(n1,vec3(.2,1.,.3)))*(position.y*2.-1.)*1.2)*w;
            #elif KIND==3
              w=.6+2.4*aS.x; vec3 p=wp+(s*position.x+u*(position.y*2.-1.)*.6)*w; a*=.055*smoothstep(1.,6.,d);
            #else
              w=.012+.012*aS.x; vec3 p=wp+(s*position.x+u*(position.y*2.-1.))*w; a*=.5+.5*sin(uTime*2.+aS.w*90.);
            #endif
            a*=smoothstep(.3,.9,d)*(1.-smoothstep(uBox.x*.36,uBox.x*.5,d));
          #endif
          // caught in the headlights
          float cone=smoothstep(.70,.96,dot(normalize(c-vec3(0.,.7,-1.9)),vec3(0.,-.03,-1.)))*step(c.z,-1.9)*uHead/(1.+dot(c,c)*.006); col=uLight+vec3(1.,.93,.82)*cone*1.1;
          #if KIND==2
            col*=mix(uTint,uTint*vec3(1.2,.5,.4),aS.y);
          #else
            col*=uTint;
          #endif
          gl_Position=a>0.?projectionMatrix*viewMatrix*vec4(p,1.):vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: `varying vec2 q; varying float a; varying vec3 col; void main(){
          #if KIND==0
            float k=(1.-q.x*q.x)*smoothstep(0.,.25,q.y)*smoothstep(1.,.7,q.y); gl_FragColor=vec4(col,a*k);
          #elif KIND==2
            vec2 p=vec2(q.x,q.y*2.-1.); if(abs(p.x)>.75*(1.-p.y*p.y)) discard; gl_FragColor=vec4(col,a);
          #else
            float r=length(vec2(q.x,q.y*2.-1.)); gl_FragColor=vec4(col,a*smoothstep(1.,.15,r));
          #endif
        }`,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 15; this.mesh.visible = false;
  }
  /** vel: drop velocity in the world, cam/camVel: camera motion, all in m and m/s. */
  update(dt: number, amount: number, vel: THREE.Vector3, camDelta: THREE.Vector3, camVel: THREE.Vector3, light: THREE.Color, head: number, size = 1): void {
    this.mesh.visible = amount > 0.004;
    const b = this.box, o = this.off, u = this.mesh.material.uniforms;
    o.x = wrap(o.x + vel.x * dt - camDelta.x, b.x); o.y = wrap(o.y + vel.y * dt - camDelta.y, b.y); o.z = wrap(o.z + vel.z * dt - camDelta.z, b.z);
    (u.uOff!.value as THREE.Vector3).copy(o); (u.uVel!.value as THREE.Vector3).subVectors(vel, camVel); u.uAmount!.value = amount; (u.uLight!.value as THREE.Color).copy(light); u.uHead!.value = head; u.uSize!.value = size;
  }
}
const wrap = (v: number, m: number) => ((v % m) + m) % m;

/** Soft sprites thrown up by the tyres: water spray, snow powder, dust. */
export class Spray {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly N = 360;
  private readonly p: Float32Array; // x y z vx vy vz life size
  private readonly a: THREE.InstancedBufferAttribute; private readonly b: THREE.InstancedBufferAttribute;
  private next = 0; private acc = 0;
  constructor() {
    const g = quad(); this.p = new Float32Array(this.N * 9);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.N * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(this.N * 4), 4);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { ...U, uLight: { value: new THREE.Color() } },
      vertexShader: `attribute vec4 iA,iB; varying vec2 q; varying vec4 c; varying vec3 wP; void main(){ q=vec2(position.x,position.y*2.-1.); c=iB; vec3 V=normalize(cameraPosition-iA.xyz),s=normalize(cross(vec3(0.,1.,0.),V)),u=cross(V,s); wP=iA.xyz+(s*q.x+u*q.y)*iA.w; gl_Position=iA.w>0.?projectionMatrix*viewMatrix*vec4(wP,1.):vec4(2.); }`,
      fragmentShader: `varying vec2 q; varying vec4 c; varying vec3 wP; ${GLSL_COMMON} uniform vec3 uLight; void main(){ float r=length(q); float n=texture2D(uNoise,q*.22+c.a*3.).r; float a=smoothstep(1.,.1,r+(n-.5)*.7)*c.a; gl_FragColor=vec4(applyFog(c.rgb*uLight,wP),a); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 14;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, rgb: readonly [number, number, number], alpha: number): void {
    const k = this.next * 9, p = this.p; this.next = (this.next + 1) % this.N; const r = () => Math.random() - 0.5;
    p[k] = x + r() * 0.2; p[k + 1] = y; p[k + 2] = z + r() * 0.2; p[k + 3] = vx + r() * 1.6; p[k + 4] = vy * (0.6 + Math.random() * 0.8); p[k + 5] = vz + r() * 1.6; p[k + 6] = 1; p[k + 7] = size * (0.7 + Math.random() * 0.6);
    this.b.array.set([...rgb, alpha], this.next === 0 ? (this.N - 1) * 4 : (this.next - 1) * 4); p[k + 8] = alpha;
  }
  /** rate: particles per second, returns how many to emit this frame */
  due(rate: number, dt: number): number { this.acc += rate * dt; const n = Math.floor(this.acc); this.acc -= n; return Math.min(n, 12); }
  shift(d: THREE.Vector3): void { for (let i = 0; i < this.N; i++) { this.p[i * 9]! -= d.x; this.p[i * 9 + 1]! -= d.y; this.p[i * 9 + 2]! -= d.z; } }
  update(dt: number, light: THREE.Color, gravity: number, air: number, wx: number, wz: number): void {
    const p = this.p, a = this.a.array, b = this.b.array; let any = false;
    const drag = Math.exp(-dt * 2.2 * Math.min(2, air)), life = air < 0.05 ? 1.3 : 0.85;
    for (let i = 0; i < this.N; i++) {
      const k = i * 9; if (p[k + 6]! <= 0) { a[i * 4 + 3] = 0; continue; }
      any = true; p[k + 6]! -= dt * life; p[k + 3] = p[k + 3]! * drag + wx * (1 - drag); p[k + 5] = p[k + 5]! * drag + wz * (1 - drag); p[k + 4] = p[k + 4]! * drag - gravity * dt * (air < 0.05 ? 1 : 0.12);
      p[k]! += p[k + 3]! * dt; p[k + 1]! += p[k + 4]! * dt; p[k + 2]! += p[k + 5]! * dt;
      const l = Math.max(0, p[k + 6]!); a[i * 4] = p[k]!; a[i * 4 + 1] = p[k + 1]!; a[i * 4 + 2] = p[k + 2]!; a[i * 4 + 3] = l > 0 ? p[k + 7]! * (1 + (1 - l) * 3.2) : 0; b[i * 4 + 3] = p[k + 8]! * l * Math.min(1, (1 - l) * 8);
    }
    this.mesh.visible = any; if (any) { this.a.needsUpdate = this.b.needsUpdate = true; }
    (this.mesh.material.uniforms.uLight!.value as THREE.Color).copy(light);
  }
}

/** A single forked lightning bolt. */
export class Bolt {
  readonly mesh: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(240 * 3), 3));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: new THREE.Color(40, 46, 60), transparent: true, toneMapped: false, blending: THREE.AdditiveBlending })); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 950;
  }
  strike(at: THREE.Vector3): void {
    const a = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute; let n = 0;
    const seg = (p: THREE.Vector3, len: number, steps: number, depth: number) => { const q = p.clone(); for (let i = 0; i < steps && n < 238; i++) { const r = q.clone().add(new THREE.Vector3((Math.random() - 0.5) * len * 1.1, -len, (Math.random() - 0.5) * len * 1.1)); a.setXYZ(n++, q.x, q.y, q.z); a.setXYZ(n++, r.x, r.y, r.z); if (depth < 2 && Math.random() < 0.16) seg(r, len * 0.7, 8, depth + 1); q.copy(r); } };
    seg(at.clone().setY(at.y + 1300), 34, 40, 0); a.needsUpdate = true; this.mesh.geometry.setDrawRange(0, n);
  }
  update(flash: number): void { this.mesh.visible = flash > 0.12; this.mesh.material.opacity = Math.min(1, flash * 1.3); }
}
