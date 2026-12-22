import * as THREE from 'three';
import type { CarSpec } from '../config/cars';
import type { Drivetrain } from '../physics/drivetrain';
import type { Vehicle } from '../physics/vehicle';
import { cabinLook } from './cabin';
import { Driver } from './driver';
import { patch, U, type PatchOptions } from './shared';
import { Windshield, type WiperPose } from './windshield';

export type LightMode = 'auto' | 'on' | 'off';
export interface CarView {
  steer: number; throttle: number; brake: number; braking: boolean; reverse: boolean; lights: number; indicator: number;
  /** the camera sits in the cabin: show the driver's own hands */
  inside: boolean; time: number; dt: number; dirt: number; snow: number; power: number;
}
const EXTERIOR = /^(body|door|mirror_[LR]|charge|hub|rim|tyre|wheel|disc|caliper|wiper|lamp)/;
const v3 = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);

const SHELL: PatchOptions = {
  steady: true,
  vertPars: 'varying vec3 vLp;varying float vInn;', vert: 'vLp=position; vInn=step(.70,position.y)*step(abs(position.z+.2),1.45)*step(dot(normalize(normal),normalize(position-vec3(0.,.55,-.1))),-.15);', key: 'shell',
  fragPars: 'varying vec3 vLp; varying float vInn; uniform float uDirt; float eBead;',
  // the inside face of the roof shell belongs to the cabin: dark, dry and matt
  color: `if(vInn>.5) diffuseColor.rgb=vec3(.012); else { vec2 q=abs(vEvNor.y)>.6?vLp.xz:abs(vEvNor.x)>.5?vLp.zy:vLp.xy; eBead=0.;
    float low=smoothstep(.62,.12,vLp.y); float d=uDirt*(.12+low)*smoothstep(.25,.7,texture2D(uNoise,q*.7).r+low*.3); vec3 dc=uPlanet<.5?vec3(.16,.125,.085):uPal[0]*.8; diffuseColor.rgb=mix(diffuseColor.rgb,dc,clamp(d,0.,.8)); }`,
  rough: 'if(vInn>.5){ roughnessFactor=.9; metalnessFactor=0.; } else { float up=normalize(vEvNor).y; float s=uSnow*smoothstep(.55,.85,up+.35*(texture2D(uNoise,vLp.xz*.9).r-.5))*uCarSnow; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.84,.87,.92),s); roughnessFactor=mix(roughnessFactor,.8,s); metalnessFactor*=1.-s; }',
  normal: `if(vInn<.5&&gl_FrontFacing&&uWet*(1.-uIndoor)>.02){ vec2 q=abs(vEvNor.y)>.6?vLp.xz:abs(vEvNor.x)>.5?vLp.zy:vLp.xy; vec2 p=q*62.; vec2 g=floor(p),f=fract(p)-.5; float n=hash12(g); vec2 o=(vec2(hash12(g+3.),hash12(g+7.))-.5)*.45; float rd=.16+.28*hash12(g+1.); vec2 e=f-o; float k=length(e)/rd; if(n<uWet*.8&&k<1.){ float fd=1.-smoothstep(3.,14.,distance(vEvPos,cameraPosition)); vec3 t1=normalize(cross(normal,vec3(.3,.9,.2))),t2=cross(normal,t1); normal=normalize(normal+(t1*e.x+t2*e.y)/rd*k*1.1*fd); } }`,
};

/** Loads the car, owns every animated part, its lamps, screens and the glass. */
export class CarModel {
  readonly root = new THREE.Group();
  /** Headlights live outside `root`: hiding the car for the probe must not change the number of lights, which would recompile every shader. */
  readonly lamps = new THREE.Group();
  readonly nodes = new Map<string, THREE.Object3D>();
  windshield!: Windshield;
  readonly wipers: WiperPose[] = [];
  readonly spots: THREE.SpotLight[] = [];
  readonly paint = { value: new THREE.Color('#4d5a61') };
  private readonly mats = new Map<string, THREE.Material>();
  private readonly dirt = { value: 0 };
  private readonly carSnow = { value: 1 };
  private readonly rest = new Map<string, { p: THREE.Vector3; q: THREE.Quaternion }>();
  private readonly q = new THREE.Quaternion();
  private readonly spinQ = new THREE.Quaternion();
  private sweep = 0;
  private sweepDir = 0;
  private hold = 0;
  wiperMode: 'off' | 'intermittent' | 'slow' | 'fast' | 'auto' = 'auto';
  wiperActive: 0 | 1 | 2 = 0;
  wiperPhase = 0; // for audio: changes sign at each reversal
  readonly screens: { driver: THREE.MeshBasicMaterial; center: THREE.MeshBasicMaterial } = { driver: new THREE.MeshBasicMaterial({ toneMapped: false }), center: new THREE.MeshBasicMaterial({ toneMapped: false }) };
  screenGain = 1;
  readonly ambient = new THREE.Color('#ff9a4a');

  /** lit instrument faces of a car with real needles */
  readonly dials = new THREE.MeshStandardMaterial({ roughness: 0.2, metalness: 0 });
  readonly needles = { rpm: 0, speed: 0, fuel: 0, oil: 0, water: 0 };

  constructor(readonly spec: CarSpec) {
    patch(this.dials, { key: 'dials', noFog: true, steady: true }); const len = spec.front + spec.rear;
    for (const m of [this.screens.driver, this.screens.center]) { m.onBeforeCompile = x => { x.fragmentShader = x.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a=0.;'); }; }
    // soft occlusion under the car: shadow maps alone leave it floating on overcast days
    const cs = new THREE.Mesh(new THREE.PlaneGeometry(2.5, len + 0.8).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'varying vec2 q;void main(){q=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 q;void main(){vec2 d=abs(q)-vec2(.66,${(len / 2 - 0.36).toFixed(3)});float r=length(max(d,0.))+min(max(d.x,d.y),0.);float a=smoothstep(.52,-.30,r);gl_FragColor=vec4(0.,0.,0.,a*a*.86);}` }));
    cs.position.y = 0.022; cs.renderOrder = 1; this.root.add(cs);
    for (const s of [-1, 1]) {
      const l = new THREE.SpotLight(0xfff1de, 0, 210, 0.60, 0.25, 1.15); l.map = beam; l.shadow.mapSize.set(8, 8);
      l.position.set(s * spec.lamp[0], spec.lamp[1], spec.lamp[2]); l.target.position.set(s * 1.6, 0.35, -36);
      this.spots.push(l); this.lamps.add(l, l.target);
    }
  }

  private convert(src: THREE.MeshStandardMaterial, exterior: boolean): THREE.Material {
    const key = src.name + (exterior ? '#e' : '#i');
    const hit = this.mats.get(key);
    if (hit) return hit;
    let m: THREE.MeshStandardMaterial;
    const n = src.name;
    const U1 = { uDirt: this.dirt, uCarSnow: this.carSnow };
    const shell: PatchOptions = { ...SHELL, uniforms: U1, fragPars: SHELL.fragPars + 'uniform float uCarSnow;' };
    if (n === 'paint') {
      m = new THREE.MeshPhysicalMaterial({ color: this.paint.value, metalness: 0.72, roughness: 0.27, clearcoat: 1, clearcoatRoughness: 0.015, envMapIntensity: 1.25 });
      m.color = this.paint.value;
    } else {
      m = new THREE.MeshStandardMaterial();
      m.color.copy(src.color); m.metalness = src.metalness; m.roughness = src.roughness; m.map = src.map;
      if (n === 'trim_black') m.roughness = 0.1;
      if (!exterior && n === 'trim_black') m.roughness = 0.22;
    }
    m.normalMap = src.normalMap; m.normalScale.copy(src.normalScale); m.aoMap = src.aoMap; m.aoMapIntensity = exterior ? 1 : 1.15;
    // trim is thin sheet geometry: draw both faces so no seam ever shows the road
    m.side = exterior && n === 'paint' ? src.side : THREE.DoubleSide; if (!exterior && n === 'headliner') m.color.setRGB(0.115, 0.112, 0.108); m.name = n;
    if (n.startsWith('led_') || n === 'ambient_light') { m.emissive.copy(src.emissive); m.emissiveIntensity = 0; }
    if (n === 'mirror') { m.roughness = 0.02; m.metalness = 1; m.envMapIntensity = 0.9; }
    if (exterior) patch(m, shell);
    else {
      // The cabin receives sky light only through its windows
      m.envMapIntensity = n === 'mirror' ? 0.9 : 0.62; m.normalMap = null; m.map = null;
      patch(m, cabinLook(n));
    }
    this.mats.set(key, m);
    return m;
  }

  load(gltf: THREE.Object3D, r: THREE.WebGLRenderer): void {
    this.root.add(gltf);
    gltf.updateMatrixWorld(true);
    const swaps: (() => void)[] = [];
    gltf.traverse(o => {
      if (o.name && !this.nodes.has(o.name)) this.nodes.set(o.name, o);
      if (!(o instanceof THREE.Mesh)) return;
      let top: THREE.Object3D = o; while (top.parent && top.parent !== gltf) top = top.parent;
      const name = top.name || o.name, src = o.material as THREE.MeshStandardMaterial, exterior = EXTERIOR.test(name);
      o.castShadow = !/glass|windscreen|lens|screen|light/.test(name); o.receiveShadow = true;
      if (src.name === 'glass_windscreen') { const ws = top.userData.size ? top : o; swaps.push(() => this.glass(ws, o, r)); }
      else if (src.name === 'glass') { o.userData.side = true; o.renderOrder = 20; }
      else if (src.name === 'lamp_glass') { o.material = new THREE.MeshStandardMaterial({ color: 0xcfd8dd, transparent: true, opacity: 0.16, roughness: 0.03, metalness: 0.1 }); o.renderOrder = 18; o.castShadow = false; patch(o.material as THREE.MeshStandardMaterial, { key: 'lampglass', steady: true }); }
      else if (src.name === 'screen_driver') o.material = this.spec.petrol ? this.dials : this.screens.driver;
      else if (src.name === 'screen_center') o.material = this.screens.center;
      else o.material = this.convert(src, exterior && !/seat|interior/.test(name));
    });
    swaps.forEach(f => f());
    const side = this.windshield.material('side');
    gltf.traverse(o => { if (o instanceof THREE.Mesh && o.userData.side) o.material = side; });
    for (const k of ['steering_wheel', 'pedal_throttle', 'pedal_brake', 'stalk_L', 'stalk_R', 'gear_selector', 'wiper_L', 'wiper_R', 'hub_FL', 'hub_FR', 'hub_RL', 'hub_RR', 'needle_rpm', 'needle_speed', 'needle_fuel', 'needle_oil', 'needle_water']) {
      const n = this.nodes.get(k); if (n) this.rest.set(k, { p: n.position.clone(), q: n.quaternion.clone() });
    }
  }
  private org = new THREE.Vector3(); private Udir = new THREE.Vector3(); private Vdir = new THREE.Vector3();
  private glass(info: THREE.Object3D, mesh: THREE.Mesh, r: THREE.WebGLRenderer): void {
    const e = info.userData as { org: number[]; U: number[]; V: number[]; size: number[] };
    this.org = v3(e.org); this.Udir = v3(e.U); this.Vdir = v3(e.V);
    this.windshield = new Windshield(r, new THREE.Vector2(e.size[0], e.size[1]));
    mesh.material = this.windshield.material('front'); mesh.renderOrder = 22; mesh.castShadow = false;
    for (const k of ['wiper_L', 'wiper_R']) {
      const n = this.nodes.get(k)!, d = n.position.clone().sub(this.org), x = n.userData as { r0?: number; len?: number };
      this.wipers.push({ pivot: new THREE.Vector2(d.dot(this.Udir), d.dot(this.Vdir)), r0: x.r0 ?? 0.055, r1: (x.r0 ?? 0.055) + (x.len ?? 0.6), angle: 0.075, prev: 0.075 });
    }
  }
  private driver: Driver | null = null;
  /** Gloves and sleeves reuse the cabin's leather and cloth grain. */
  loadDriver(root: THREE.Object3D): void {
    const w = this.rest.get('steering_wheel'); if (!w) return; const src = new Map<string, THREE.MeshStandardMaterial>();
    root.traverse(o => { if (o instanceof THREE.Mesh) { const m = o.material as THREE.MeshStandardMaterial; src.set(m.name, m); } });
    this.driver = new Driver(root, w.p, w.q, name => this.convert(src.get(name)!, false), this.spec.roundWheel);
    this.driver.group.visible = false; this.root.add(this.driver.group);
  }
  private emit(name: string, v: number): void { for (const s of ['#e', '#i']) { const m = this.mats.get(name + s) as THREE.MeshStandardMaterial | undefined; if (m) m.emissiveIntensity = v; } }
  private set(k: string, axis: THREE.Vector3, a: number): void {
    const n = this.nodes.get(k), r = this.rest.get(k); if (!n || !r) return;
    n.quaternion.copy(r.q).multiply(this.q.setFromAxisAngle(axis, a));
  }

  /** Advance the wiper mechanism. rain is the current intensity on the glass. */
  private wipe(dt: number, water: number): void {
    let period = 0, pause = 0;
    const m = this.wiperMode;
    if (m === 'fast') period = 1.0; else if (m === 'slow') period = 1.55; else if (m === 'intermittent') { period = 1.45; pause = 3.2; }
    else if (m === 'auto' && water > 0.02) { period = water > 0.62 ? 1.0 : 1.5; pause = water > 0.4 ? 0 : 0.8 + (1 - water / 0.4) * 4.2; }
    const MAX = 1.32;
    if (this.sweepDir === 0) {
      if (period > 0) { this.hold -= dt; if (this.hold <= 0) { this.sweepDir = 1; this.wiperPhase++; } }
    } else {
      this.sweep += (this.sweepDir * dt * 2) / (period || 1.5);
      if (this.sweep >= 1) { this.sweep = 1; this.sweepDir = -1; this.wiperPhase++; }
      if (this.sweep <= 0) { this.sweep = 0; if (period > 0 && pause === 0) { this.sweepDir = 1; this.wiperPhase++; } else { this.sweepDir = 0; this.hold = pause; } }
    }
    this.wiperActive = this.sweepDir === 0 && period === 0 ? 0 : period > 0 && period < 1.2 ? 2 : 1;
    const a = MAX * (0.5 - 0.5 * Math.cos(this.sweep * Math.PI));
    for (const [i, k] of (['wiper_L', 'wiper_R'] as const).entries()) { this.set(k, Y, -a); const w = this.wipers[i]; if (w) { w.prev = w.angle; w.angle = 0.075 + a; } }
  }

  braking = false;
  update(v: Vehicle<Drivetrain>, s: CarView, rain: number, snow: number, air: number, g: number, warm: number, indoor: boolean): void {
    for (const [i, tag] of ['FL', 'FR', 'RL', 'RR'].entries()) {
      const w = v.wheels[i]!, h = this.nodes.get('hub_' + tag), r = this.rest.get('hub_' + tag), sp = this.nodes.get('wheel_' + tag);
      if (!h || !r || !sp) continue;
      h.position.copy(r.p); h.position.y += w.compression;
      h.quaternion.copy(this.q.setFromAxisAngle(Y, -w.steer)).multiply(r.q);
      sp.quaternion.copy(this.spinQ.setFromAxisAngle(X, w.left ? w.angle : -w.angle));
    }
    this.set('steering_wheel', NZ, s.steer * 13); if (this.driver) { this.driver.group.visible = s.inside; if (s.inside) this.driver.update(s.steer * 13, s.dt); }
    this.set('pedal_throttle', X, s.throttle * 0.26); this.set('pedal_brake', X, s.brake * 0.22);
    this.set('stalk_R', X, this.wiperMode === 'off' ? 0 : -0.12); this.set('stalk_L', NZ, s.indicator * 0.16);
    this.set('gear_selector', X, s.reverse ? -0.16 : 0.08);
    if (this.spec.petrol) for (const k of ['rpm', 'speed', 'fuel', 'oil', 'water'] as const) this.set('needle_' + k, NZ, this.needles[k]);
    const sheltered = indoor ? 0 : 1;
    this.wipe(s.dt, Math.max(rain * sheltered, snow * 0.8 * sheltered));
    this.windshield?.update(s.dt, rain * sheltered, snow * sheltered, Math.abs(v.speed), air, g, warm, this.wipers);
    const L = s.lights; this.braking = s.braking;
    this.emit('led_drl', 5 + 9 * L); this.emit('led_white', 26 * L); this.emit('led_red', 1.2 + 4.5 * L); this.emit('led_brake', s.braking ? 26 : 0.35 * L); this.emit('led_reverse', s.reverse ? 8 : 0);
    this.emit('led_amber', s.indicator !== 0 && s.time % 0.8 < 0.4 ? 14 : 0); this.emit('ambient_light', 0.06 + 0.42 * U.uNight.value);
    for (const l of this.spots) l.intensity = L * 330;
    this.dirt.value = s.dirt; this.carSnow.value = s.snow;
    const gl = this.screenGain; this.screens.driver.color.setScalar(gl); this.screens.center.color.setScalar(gl); this.dials.emissive.setScalar(gl * (0.05 + 0.26 * U.uNight.value + 0.10 * L));
    U.uCar.value.copy(this.root.matrixWorld).invert();
  }
  /** Place the model: root origin is on the ground below the centre of gravity. */
  pose(p: THREE.Vector3, q: THREE.Quaternion, origin: THREE.Vector3): void {
    this.root.quaternion.copy(q);
    this.root.position.set(0, -this.spec.chassis.cgHeight, 0).applyQuaternion(q).add(p).sub(origin);
    this.root.updateMatrixWorld(true); this.lamps.position.copy(this.root.position); this.lamps.quaternion.copy(q); this.lamps.updateMatrixWorld(true);
  }
  setPaint(c: string): void { this.paint.value.set(c); }
}
/** Low-beam pattern: sharp cut-off, brightest just below it, dim in front of the bumper. */
const beam = (() => {
  const n = 128, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x / (n - 1)) * 2 - 1, v = (y / (n - 1)) * 2 - 1, below = -(v - 0.015 - Math.max(0, u) * 0.05);
    const cut = Math.min(1, Math.max(0, below / 0.035 + 0.5)), fall = Math.exp(-Math.max(0, below) * 7.5), wide = Math.exp(-u * u * (3 + 5 * fall)), i = 255 * Math.min(1, cut * (0.96 * fall + 0.035) * wide + 0.012 * Math.exp(-u * u * 5) * (1 - cut));
    d.set([i, i, i, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(d, n, n); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), NZ = new THREE.Vector3(0, 0, -1);
