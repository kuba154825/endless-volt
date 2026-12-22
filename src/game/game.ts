import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Audio } from '../audio/audio';
import { PLANETS, PLANET_IDS, type PlanetId, type Season, type Weather, type WorldParams } from '../config/planets';
import { CARS, ENGINE } from '../config/cars';
import { DT, REGEN_MODES } from '../config/vehicle';
import { storedEnergy } from '../physics/battery';
import type { Drivetrain } from '../physics/drivetrain';
import { GasPowertrain } from '../physics/engine';
import { Powertrain } from '../physics/powertrain';
import { EARTH_ENV, newControls, Vehicle, type Environment } from '../physics/vehicle';
import { CABIN, CABIN_LAYERS, cabinLight } from '../render/cabin';
import { CarModel } from '../render/car';
import { RPM_MAX, speedMax, SWEEP } from '../render/dials';
import { Bolt, Fall, Spray } from '../render/particles';
import { Post } from '../render/post';
import { Probe } from '../render/probe';
import { uOrgY } from '../render/surfaces';
import { Props } from '../render/props';
import { Screens, type Telemetry } from '../render/screens';
import { U } from '../render/shared';
import { Sky } from '../render/sky';
import { makeNoiseTextures } from '../render/textures';
import { glassInside } from '../render/windshield';
import { Ui, type Flow } from '../ui/ui';
import { INST, KIND_ID } from '../world/kinds';
import { biomeAt } from '../world/landform';
import { newRoadPoint, roadSurface } from '../world/road';
import { SHOULDER } from '../world/terrain';
import { World } from '../world/world';
import { Autodrive } from './autodrive';
import { CAMERAS, Cameras } from './cameras';
import { Climate, WEATHER_LABEL } from './climate';
import { GameGround } from './ground';
import { Input, type Drive } from './input';
import { loadSettings, PRESETS, saveSettings, shareUrl, type Quality, type Settings } from './settings';
import { Traffic } from './traffic';

const clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;
const WIPER_MODES = ['auto', 'off', 'intermittent', 'slow', 'fast'] as const;
const BIOME_NAMES = ['meadow', 'forest', 'alpine', 'highland', 'desert'];

export class Game {
  readonly settings: Settings = loadSettings();
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.05, 16000);
  readonly spec = CARS[this.settings.car]; private readonly gas = this.spec.petrol ? new GasPowertrain(this.spec.chassis) : null; private readonly ev = this.spec.petrol ? null : new Powertrain();
  readonly climate = new Climate(); readonly vehicle = new Vehicle<Drivetrain>(this.spec.chassis, (this.gas ?? this.ev)!); readonly car = new CarModel(this.spec); readonly auto = new Autodrive(); readonly audio = new Audio(); readonly cams = new Cameras(this.spec); readonly traffic = new Traffic(); readonly screens = new Screens();
  readonly world: World; readonly props: Props; readonly ui: Ui; readonly input: Input;
  private readonly sky: Sky; private readonly post: Post; private readonly suns = [0, 1, 2].map(() => new THREE.DirectionalLight(0xffffff, 1)); private probe: Probe; private probeAcc = 0; private readonly sunCol = new THREE.Color(); private readonly ground: GameGround;
  private readonly rain: Fall; private readonly snow: Fall; private leaves: Fall; private readonly dust: Fall; private readonly motes: Fall; private readonly spray = new Spray(); private readonly bolt = new Bolt();
  readonly controls = newControls(); private readonly drive: Drive = { throttle: 0, brake: 0, steer: 0, analog: false };
  private env: Environment = { ...EARTH_ENV };
  private steer = 0; private thr = 0; private brk = 0; private acc = 0; private reverse = false; private still = 0; private lights = 0; lightMode: 'auto' | 'on' | 'off' = 'auto';
  private readonly p0 = new THREE.Vector3(); private readonly q0 = new THREE.Quaternion(); private readonly pos = new THREE.Vector3(); private readonly quat = new THREE.Quaternion(); private readonly base = new THREE.Vector3(); private readonly camPrev = new THREE.Vector3();
  private readonly v1 = new THREE.Vector3(); private readonly v2 = new THREE.Vector3(); private readonly v3 = new THREE.Vector3(); private readonly col = new THREE.Color(); private readonly rp = newRoadPoint();
  private exposure = 0.4; private envAge = 999; private frame = 0; private scale = 1; private ms = 16; private slow = 0; private photo = false; private photoEv = 0; private fade = 1; private fadeTo = 0; private resetAt = -1; private started = false;
  private readonly graph = new Float32Array(72); private graphHead = 0; private graphKm = 0; private graphE = 0; private avg = this.gas ? 0.78 : 0.165; private avgE = 0; private avgD = 0; private tripE = 0; private tripD = 0; private tripT = 0;
  private readonly flow: Flow = { drag: 0, rolling: 0, motor: 0, brakes: 0, climate: 0, other: 0, regen: 0, battery: 0 }; private lastLoss = { d: 0, r: 0, b: 0, s: 0, m: 0, c: 0, a: 0, g: 0 };
  private readonly solid: number[] = []; private readonly solidAt = new THREE.Vector2(1e9, 0); private readonly rails = new Map<number, Set<number>>(); private railSet = new Set<number>();
  private mirrorRt: THREE.WebGLRenderTarget | null = null; private readonly mirrorCam = new THREE.PerspectiveCamera(26, 3.6, 0.6, 1500);
  private biome = [1, 0, 0, 0, 0]; readonly times: number[] = []; ready = false;
  timeWarp = 1; error: string | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    const s = this.settings, q = PRESETS[s.quality];
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance', reversedDepthBuffer: true, preserveDrawingBuffer: false }));
    r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; r.setPixelRatio(1);
    U.uRev.value = r.capabilities.reversedDepthBuffer ? 1 : 0; if (!U.uRev.value) this.camera.near = 0.09;
    const t = makeNoiseTextures(); U.uNoise.value = t.noise; U.uDetail.value = t.detail;
    this.sky = new Sky(r, q.clouds, q.probe); this.post = new Post(r, q.samples);
    this.world = new World({ terrainRadius: q.terrain, roadAhead: q.road, treeRadius: q.trees, grassRadius: q.grass ? q.grass + 24 : 0, underRadius: q.under + 20, splitK: q.split }, {
      underReady: c => this.props.underReady(c), underGone: c => this.props.underGone(c),
      scatterReady: c => this.props.scatterReady(c), scatterGone: c => this.props.scatterGone(c), grassReady: c => this.props.grassReady(c), grassGone: c => this.props.grassGone(c),
      roadReady: (i, d) => { this.props.roadReady(i, d); this.addRails(i, d.inst, d.ox, d.oz); }, roadGone: i => { this.props.roadGone(i); this.rails.delete(i); this.mergeRails(); },
    });
    this.props = new Props(this.world, { lod0: q.lod0, lod1: q.lod1, grass: q.grass, grassDensity: q.grassDensity, far: q.far });
    this.ground = new GameGround(this.climate); this.ground.tunnelAt = x => this.world.isInTunnel(x);
    this.probe = new Probe(r, q.probe); this.shadowSetup(); this.props.shadowCams = this.suns.map(l => l.shadow.camera); this.post.flags = { ao: q.ao, shafts: q.shafts, blur: q.blur * 0.8, ssrFull: q.ssrFull };
    this.rain = new Fall('rain', q.fall, [46, 22, 46]); this.snow = new Fall('snow', q.fall, [34, 18, 34]); this.leaves = new Fall('leaf', q.leaves, [44, 15, 44]); this.dust = new Fall('dust', 130, [60, 14, 60]); this.motes = new Fall('spark', 220, [30, 9, 30]);
    this.scene.add(this.sky.dome, this.world.group, this.props.group, this.car.root, this.car.lamps, ...this.suns, ...this.suns.map(x => x.target), this.rain.mesh, this.snow.mesh, this.leaves.mesh, this.dust.mesh, this.motes.mesh, this.spray.mesh, this.bolt.mesh, this.traffic.group);
    this.car.screens.driver.map = this.screens.driver; this.car.dials.map = this.car.dials.emissiveMap = this.screens.dials.texture; this.car.screens.center.map = this.screens.center;
    this.input = new Input(canvas);
    this.ui = new Ui(s, { change: k => this.changed(k), setHour: h => { this.climate.hour = h % 24; }, setSeason: x => this.climate.setSeason(x), setWeather: w => this.climate.setWeather(w), climate: () => ({ hour: this.climate.hour, season: this.climate.seasonName, weather: this.climate.weather }), key: c => this.key(c), capture: () => this.capture(), photoFov: v => { this.cams.free.fov = v; }, photoExposure: v => { this.photoEv = v; } });
    this.ui.setGpu(this.gpu);
    this.input.onKey = c => this.key(c); this.input.onActivity = () => this.ui.activity(); this.input.onFirstGesture = () => { this.audio.start(); this.audio.setVolumes(s.volume, s.music, s.muted); };
    this.input.mouseSteer = s.mouseSteer; this.cams.mode = clamp(s.camera, 0, CAMERAS.length - 1);
    addEventListener('resize', () => this.resize()); addEventListener('visibilitychange', () => { if (document.hidden) saveSettings(s); this.last = performance.now(); });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); location.reload(); });
    this.car.setPaint(this.gas ? s.paintR6 : s.paint); this.controls.regenMode = s.regen; this.controls.sport = s.sport; this.traffic.enabled = s.traffic; this.auto.cruise = s.cruise / 3.6;
    this.climate.timeScale = s.dayCycle ? 1 : 0; this.climate.cycleSeasons = s.seasonCycle; this.climate.autoWeather = s.autoWeather;
    let at = 0; try { at = Number(sessionStorage.getItem('ev-resume')) || 0; sessionStorage.removeItem('ev-resume'); } catch { /* blocked storage */ }
    this.resize(); this.newWorld(at);
  }
  private shadowSetup(): void {
    const q = PRESETS[this.settings.quality];
    this.suns.forEach((l, i) => { const sh = l.shadow, R = q.cascades[i]!; l.castShadow = true; sh.mapSize.setScalar(i === 0 ? Math.min(2048, q.shadow) : q.shadow); sh.map?.dispose(); sh.map = null; sh.autoUpdate = false; sh.needsUpdate = true; sh.bias = [-0.0004, -0.0004, -0.0009][i]!; sh.normalBias = [0.012, 0.05, 0.22][i]!; sh.radius = [1.5, 1.4, 1.2][i]!; Object.assign(sh.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 760 }); sh.camera.updateProjectionMatrix(); });
  }
  private params(): WorldParams { const s = this.settings; return { seed: s.seed, planet: s.planet, biome: s.biome, roadWidth: s.roadWidth, curviness: s.curviness, hilliness: s.hilliness, density: s.density }; }

  /** Build a new world and put the car at its start. */
  newWorld(atS = 0): void {
    const s = this.settings, p = PLANETS[s.planet]; this.rails.clear(); this.railSet.clear();
    this.world.reset(this.params()); this.ground.terrain = this.world.terrain; this.climate.setPlanet(s.planet); this.sky.setPlanet(p);
    this.env = { gravity: p.gravity, airDensity: p.airDensity, ambientC: p.tempC, gripScale: p.gripScale, insulation: p.insulation, windX: 0, windZ: 0 };
    this.placeOnRoad(atS); this.envAge = 999; this.started = false; this.fade = 1; this.fadeTo = 1; this.solidAt.set(1e9, 0); this.car.windshield?.clear();
    this.probe.reset(); this.vehicle.recharge(); this.world.rebase(this.vehicle.position.x + 5e3, 0, 0); this.syncOrigin();
    try { history.replaceState(null, '', shareUrl(s)); } catch { /* sandboxed frames cannot change the address */ }
    saveSettings(s);
  }
  private placeOnRoad(s: number): void {
    const road = this.world.terrain.road, p = road.at(s, this.rp), lane = road.halfWidth / 2, x = p.x + Math.cos(p.h) * lane, z = p.z + Math.sin(p.h) * lane, tb = Math.tan(p.bank), n = this.v1.set(-p.g * Math.sin(p.h) + tb * Math.cos(p.h), 1, p.g * Math.cos(p.h) + tb * Math.sin(p.h)).normalize();
    this.vehicle.place(x, roadSurface(p, lane) + 0.01, z, p.h, n); this.p0.copy(this.vehicle.position); this.q0.copy(this.vehicle.orientation); this.steer = this.thr = this.brk = 0; this.reverse = false; this.controls.gear = 1; this.cams.cut();
  }
  /** R: fade, stand the car on the road where it is, full battery. */
  reset(): void { if (this.resetAt < 0) { this.resetAt = 0.22; this.fadeTo = 1; } }
  private doReset(): void {
    const v = this.vehicle; this.world.terrain.road.nearest(v.position.x, v.position.z, 400, this.rp); const s = this.rp.s; this.placeOnRoad(s); v.recharge(); this.audio.chime('reset'); this.ui.toast(this.gas ? 'Full tank' : 'Recharged · 100%'); this.fadeTo = 0;
  }
  private syncOrigin(): void { this.world.reposition(); this.props.rebased(); this.post.cut(); this.suns.forEach(l => { l.shadow.needsUpdate = true; }); uOrgY.value = this.world.origin.y; this.forceShadows = true; }
  private forceShadows = true;

  async load(): Promise<void> {
    const r = this.renderer, base = import.meta.env.BASE_URL, ktx = new KTX2Loader().setTranscoderPath(`${base}basis/`).setWorkerLimit(2).detectSupport(r), g = new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);
    const props = Promise.all([ktx.loadAsync(`${base}assets/foliage.ktx2`), g.loadAsync(`${base}assets/scenery.glb`)]).then(([f, s]) => { f.colorSpace = THREE.SRGBColorSpace; f.anisotropy = 4; this.props.load(s.scene, f, r); });
    const ground = (async () => { const names = ['forest', 'moss', 'meadow', 'rock', 'asphalt', 'dirt']; for (const [k, u] of [['c', U.uGC], ['n', U.uGN]] as const) u.value = stack(await Promise.all(names.map(n => ktx.loadAsync(`${base}assets/ground/${n}_${k}.ktx2`))), k === 'c'); })();
    const [car, driver] = await Promise.all([this.spec.asset, 'driver'].map(n => g.loadAsync(`${base}assets/${n}.glb`))); this.car.load(car!.scene, r); this.car.loadDriver(driver!.scene); this.mirrors();
    await props; await ground; this.scene.environment = this.sky.bakeEnvironment(); await r.compileAsync(this.scene, this.camera).catch(() => undefined);
    this.ready = true;
    void Promise.all([g.loadAsync(`${base}assets/car_lod1.glb`), g.loadAsync(`${base}assets/car_lod2.glb`)]).then(async l => { this.traffic.load(l.map(x => x.scene));
      // cabin detail arrives after the first frame so that it never delays the start
      const [c, n] = await Promise.all(['c', 'n'].map(async k => stack(await Promise.all(CABIN_LAYERS.map(x => ktx.loadAsync(`${base}assets/cabin/${x}_${k}.ktx2`))), false))); CABIN.uCabC.value = c!; CABIN.uCabN.value = n!; this.cabinReady = true; ktx.dispose(); });
  }

  cabinReady = false;
  /** Another car means other physics, model and cameras: start again at the same spot. */
  private switchCar(): void { saveSettings(this.settings); try { sessionStorage.setItem('ev-resume', String(this.ground.s)); } catch { /* start at the beginning */ } const u = new URL(location.href); u.searchParams.delete('car'); location.replace(u.toString()); }

  // ---------------------------------------------------------------- settings and keys
  private changed(k: keyof Settings): void {
    const s = this.settings;
    switch (k) {
      case 'planet': if (s.planet !== 'earth') s.biome = 'auto'; this.newWorld(); break;
      case 'seed': case 'biome': case 'curviness': case 'hilliness': case 'density': case 'roadWidth': this.newWorld(); break;
      case 'quality': this.setQuality(s.quality); break;
      case 'traffic': this.traffic.enabled = s.traffic; break;
      case 'volume': case 'music': case 'muted': this.audio.setVolumes(s.volume, s.music, s.muted); break;
      case 'regen': this.controls.regenMode = s.regen; break; case 'paint': case 'paintR6': this.car.setPaint(this.gas ? s.paintR6 : s.paint); break; case 'sport': this.controls.sport = s.sport; break; case 'car': this.switchCar(); return; case 'cruise': this.auto.cruise = s.cruise / 3.6; break;
      case 'dayCycle': this.climate.timeScale = s.dayCycle ? 1 : 0; break; case 'seasonCycle': this.climate.cycleSeasons = s.seasonCycle; break; case 'autoWeather': this.climate.autoWeather = s.autoWeather; break;
      case 'mouseSteer': this.input.mouseSteer = s.mouseSteer; break; default: break;
    }
    saveSettings(s);
  }
  setQuality(q: Quality): void {
    const p = PRESETS[q]; this.settings.quality = q; this.scale = 1; this.post.samples = p.samples; Object.assign(this.world.q, { terrainRadius: p.terrain, roadAhead: p.road, treeRadius: p.trees, grassRadius: p.grass ? p.grass + 24 : 0, underRadius: p.under + 20, splitK: p.split });
    this.props.setQuality({ lod0: p.lod0, lod1: p.lod1, grass: p.grass, grassDensity: p.grassDensity, far: p.far }); this.shadowSetup(); this.post.flags = { ao: p.ao, shafts: p.shafts, blur: p.blur * 0.8, ssrFull: p.ssrFull }; this.probe = new Probe(this.renderer, p.probe); this.sky.setEnvSize(p.probe); this.scene.environment = null; this.envAge = 999; this.scene.remove(this.leaves.mesh); this.leaves.mesh.geometry.dispose(); this.leaves = new Fall('leaf', p.leaves, [44, 15, 44]); this.scene.add(this.leaves.mesh); this.newWorld(this.ground.s); this.resize(true);
  }
  private key(c: string): void {
    const s = this.settings, u = this.ui;
    if (this.photo && c !== 'KeyP' && c !== 'KeyH' && c !== 'Escape' && c !== 'Enter') return;
    switch (c) {
      case 'KeyR': this.reset(); break;
      case 'KeyC': u.toast(this.cams.next()); s.camera = this.cams.mode; saveSettings(s); break;
      case 'KeyF': if (this.auto.on) { this.auto.on = false; this.audio.chime('off'); u.toast('You have control'); } else { this.auto.engage(this.steer); this.audio.chime('auto'); u.toast(`Autodrive · ${s.kmh ? s.cruise + ' km/h' : Math.round(s.cruise * 0.621371) + ' mph'}`); } break;
      case 'KeyV': { const m = this.car; m.wiperMode = WIPER_MODES[(WIPER_MODES.indexOf(m.wiperMode) + 1) % WIPER_MODES.length]!; u.toast(`Wipers ${m.wiperMode}`); break; }
      case 'KeyL': this.lightMode = this.lightMode === 'auto' ? 'on' : this.lightMode === 'on' ? 'off' : 'auto'; u.toast(`Lights ${this.lightMode}`); break;
      case 'KeyB': if (this.gas) { s.sport = !s.sport; this.changed('sport'); u.toast(s.sport ? 'Sport' : 'Tour'); break; } s.regen = REGEN_MODES[(REGEN_MODES.indexOf(s.regen) + 1) % 4]!; this.changed('regen'); u.toast(`Regen ${s.regen}`); break;
      case 'KeyT': { const h = this.climate.hour, n = [6.2, 9.5, 13, 18.4, 21.5].find(x => x > h + 0.3) ?? 6.2; this.climate.hour = n; u.toast(`${String(Math.floor(n)).padStart(2, '0')}:${String(Math.round((n % 1) * 60)).padStart(2, '0')}`); break; }
      case 'KeyN': u.toast(WEATHER_LABEL[this.climate.nextWeatherKey()]); break;
      case 'KeyE': u.toggleEnergy(); break; case 'KeyH': u.toggleHidden(); break; case 'KeyP': this.togglePhoto(); break; case 'Enter': if (this.photo) this.capture(); break;
      case 'Escape': if (this.photo) this.togglePhoto(); else { u.toggleSettings(); this.input.enabled = !u.open; } break; default: break;
    }
    if (u.open) u.refresh();
  }
  private togglePhoto(): void { this.photo = !this.photo; if (this.photo) { this.ui.toggleSettings(false); this.cams.beginFree(); } else this.photoEv = 0; this.input.enabled = !this.photo; this.ui.setPhoto(this.photo); }
  capture(): void { this.render(0); this.canvas.toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `endless-volt-${this.settings.seed}-${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); this.ui.toast('Image saved'); }); }
  resize(force = false): void {
    const p = PRESETS[this.settings.quality], dpr = Math.min(devicePixelRatio || 1, 2); let w = innerWidth * dpr, h = innerHeight * dpr; const k = Math.min(1, Math.sqrt(p.maxPixels / (w * h))) * p.scale; w = Math.round(w * k); h = Math.round(h * k);
    this.renderer.setSize(w, h, false); this.post.resize(Math.max(64, Math.round((w * this.scale) / 2) * 2), Math.max(64, Math.round((h * this.scale) / 2) * 2), force); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- collisions
  private addRails(i: number, inst: Float32Array, ox: number, oz: number): void {
    const set = new Set<number>(); for (let k = 0; k < inst.length; k += INST) if (inst[k + 7] === KIND_ID.rail) { this.world.terrain.road.nearest(ox + inst[k]!, oz + inst[k + 2]!, 30, this.rp); set.add(Math.round((this.rp.s - 2) / 4) * 2 + (this.rp.d > 0 ? 1 : 0)); }
    if (set.size) { this.rails.set(i, set); this.mergeRails(); }
  }
  private mergeRails(): void { this.railSet = new Set(); for (const s of this.rails.values()) for (const k of s) this.railSet.add(k); }
  private collide(dt: number): void {
    const v = this.vehicle, P = v.position; if (Math.hypot(P.x - this.solidAt.x, P.z - this.solidAt.y) > 6) { this.solidAt.set(P.x, P.z); this.props.colliders(P.x, P.z, 12, this.solid); }
    const f = this.v1.set(0, 0, -1).applyQuaternion(v.orientation), rx = -f.z, rz = f.x, L = Math.hypot(f.x, f.z) || 1, fx = f.x / L, fz = f.z / L, sx = rx / L, sz = rz / L;
    const push = (nx: number, nz: number, depth: number, arm: number) => { P.x += nx * depth; P.z += nz * depth; const vn = v.velocity.x * nx + v.velocity.z * nz; if (vn < 0) { v.velocity.x -= nx * vn * 1.12; v.velocity.z -= nz * vn * 1.12; const cross = nx * sx + nz * sz; v.angular.y += clamp(-cross * arm * vn * 0.14, -0.5, 0.5) * -1; v.velocity.multiplyScalar(1 - Math.min(0.02, -vn * dt * 0.05)); } };
    for (let i = 0; i < this.solid.length; i += 3) {
      const dx = this.solid[i]! - P.x, dz = this.solid[i + 1]! - P.z, r = this.solid[i + 2]!, a = dx * fx + dz * fz, b = dx * sx + dz * sz, ca = clamp(a, -this.spec.rear, this.spec.front), cb = clamp(b, -this.spec.half, this.spec.half), ex = a - ca, ey = b - cb, d = Math.hypot(ex, ey);
      if (d >= r) continue; let na = -ex, nb = -ey; if (d < 1e-4) { na = 0; nb = b > 0 ? -1 : 1; } else { na /= d; nb /= d; } push(na * fx + nb * sx, na * fz + nb * sz, r - d, ca);
    }
    // guardrails, parapets and tunnel walls as continuous walls along the road
    const E = this.world.terrain.road.halfWidth, g = this.ground; if (Math.abs(g.d) < E + SHOULDER + 2) {
      const feats = this.world.terrain.features(P.z);
      for (const [a, b] of [[this.spec.front, this.spec.half], [this.spec.front, -this.spec.half], [-this.spec.rear, this.spec.half], [-this.spec.rear, -this.spec.half]] as const) {
        const x = P.x + fx * a + sx * b, z = P.z + fz * a + sz * b; this.world.terrain.road.nearest(x, z, 40, this.rp); const d = this.rp.d, s = this.rp.s, side = d > 0 ? 1 : 0; let lim = 1e9;
        if (this.railSet.has(Math.floor(s / 4) * 2 + side)) lim = E + 0.70; for (const q of feats) if ((q.type === 'bridge' && s > q.s0 - 3 && s < q.s1 + 3) || (q.type === 'tunnel' && s > q.s0 && s < q.s1)) lim = E + SHOULDER + (q.type === 'bridge' ? 0.05 : 0.2);
        const over = Math.abs(d) - lim; if (over > 0 && over < 1.6) { const sg = d > 0 ? -1 : 1; push(Math.cos(this.rp.h) * sg, Math.sin(this.rp.h) * sg, over, a); }
      }
    }
    // other cars
    for (const o of this.traffic.near(g.s, E)) { const ds = g.s - o.s, dd = g.d - o.d; if (Math.abs(ds) < 4.7 && Math.abs(dd) < 1.88) { this.world.terrain.road.at(g.s, this.rp); const h = this.rp.h; if (4.7 - Math.abs(ds) < (1.88 - Math.abs(dd)) * 2) { const sg = Math.sign(ds || 1); push(Math.sin(h) * sg, -Math.cos(h) * sg, (4.7 - Math.abs(ds)) * 0.5, 0); } else { const sg = Math.sign(dd || 1); push(Math.cos(h) * sg, Math.sin(h) * sg, (1.88 - Math.abs(dd)) * 0.5, 0); } } }
  }

  // ---------------------------------------------------------------- simulation
  private driver(dt: number): void {
    const i = this.input.read(this.drive), c = this.controls, v = this.vehicle, sp = v.speed;
    if (this.auto.on && (Math.abs(i.steer) > 0.05 || i.brake > 0.1)) { this.auto.on = false; this.audio.chime('off'); this.ui.toast('You have control'); }
    // Brake pedal becomes reverse once the car has stopped for a moment
    if (Math.abs(sp) < 0.4) this.still += dt; else this.still = 0;
    if (!this.reverse && i.brake > 0.5 && this.still > 0.35 && !this.auto.on) this.reverse = true; if (this.reverse && (i.throttle > 0.1 && sp > -0.6)) this.reverse = false;
    let t = i.throttle, b = i.brake; if (this.reverse) { t = i.brake; b = i.throttle; }
    const up = i.analog ? 14 : 2.6; this.thr += clamp(t - this.thr, -dt * 7, dt * up); this.brk += clamp(b - this.brk, -dt * 8, dt * (i.analog ? 14 : 3.4));
    // keyboard steering: quick near the centre, slower with speed, always returns gently
    const target = i.steer, rate = i.analog ? 9 : target === 0 ? 3.4 : (3.1 / (1 + Math.abs(sp) * 0.028)) * (Math.sign(target) !== Math.sign(this.steer) && this.steer !== 0 ? 2.1 : 1); this.steer += clamp(target - this.steer, -dt * rate, dt * rate);
    c.gear = this.reverse ? -1 : 1; c.throttle = this.thr; c.brake = this.brk; c.steer = Math.sign(this.steer) * Math.abs(this.steer) ** (i.analog ? 1 : 1.25);
    c.headlights = this.lights > 0.5; c.wipers = this.car.wiperActive; c.climate = this.settings.climate;
    if (this.auto.on) { this.auto.drive(v, this.world.terrain.road, this.ground.s, this.ground.d, this.world.terrain.road.halfWidth / 2, v.wheels[0]!.ground.grip * this.env.gripScale, this.env.gravity, this.traffic.ahead.gap, this.traffic.ahead.speed, c, dt); this.steer = c.steer; this.thr = c.throttle; this.brk = c.brake; this.reverse = false; if (Math.abs(this.ground.d) > 60) this.auto.on = false; }
  }
  private trafficTick = 0;
  private step(dt: number): void {
    const v = this.vehicle; if (this.trafficTick++ % 4 === 0) this.traffic.simulate(dt * 4, this.world, this.ground.s, this.ground.d, v.speed); this.p0.copy(v.position); this.q0.copy(v.orientation); this.driver(dt); v.step(this.controls, this.env, this.ground, dt); this.ground.sample(v.position.x, v.position.z, v.position.y - 0.5, v.wheels[0]!.ground); this.collide(dt);
    // water is soft: the car slows down and can be reset
    const i = this.waterDepth(); if (i > 0.35) v.velocity.multiplyScalar(1 - Math.min(0.05, i * 0.03));
    if (this.vehicle.position.y < this.ground.terrain.road.at(this.ground.s, this.rp).y - 90) this.reset();
  }
  private readonly wi = { h: 0, d: 0, s: 0, lake: 0, waterY: -1e9, onBridge: false, tunnel: 0 }; private wt = 0; private wd = 0; private wasWet = false;
  private waterDepth(): number { if (this.wt-- <= 0) { this.wt = 20; const p = this.vehicle.position; this.world.terrain.query(p.x, p.z, 0, this.wi, false); this.wd = this.wi.onBridge || this.wi.waterY < -1e8 ? 0 : Math.max(0, this.wi.waterY - (p.y - 0.5)); if (this.wd > 0.8 && !this.wasWet && this.wi.d > 12) { this.ui.hint('A little too deep. Press <kbd>R</kbd> to return to the road.', 5); this.wasWet = true; } if (this.wd <= 0) this.wasWet = false; } return this.wd; }

  private readonly fences: WebGLSync[] = [];
  /** Graphics adapter the browser gave us, for the settings panel. */
  get gpu(): string { const gl = this.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); const n = e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; return /ANGLE \([^,]*, ([^(]+?) \(?/.exec(n)?.[1]?.replace(/ Direct3D.*/, '').trim() ?? n; }
  private last = performance.now();
  /** One displayed frame. */
  readonly tick = (now: number): void => {
    // never queue more than two frames on the GPU: that is what makes heavy scenes stutter instead of just running slower
    const gl = this.renderer.getContext() as WebGL2RenderingContext; while (this.fences.length && gl.getSyncParameter(this.fences[0]!, gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(this.fences.shift()!);
    if (this.fences.length > 1 && now - this.last < 250) return; for (const f of this.fences.splice(3)) gl.deleteSync(f);
    const raw = Math.min(0.25, Math.max(0.0005, (now - this.last) / 1000)); this.last = now; if (this.times.length > 20000) this.times.splice(0, 10000); this.times.push(raw * 1000); this.advance(Math.min(raw, 0.1)); const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); if (f) { this.fences.push(f); gl.flush(); } this.adapt(raw * 1000);
  };
  advance(real: number): void {
    const dt = this.photo ? 0 : real * this.timeWarp, v = this.vehicle; this.frame++;
    if (this.resetAt >= 0 && (this.resetAt -= real) < 0) this.doReset();
    const P0 = v.position; this.world.update(P0.x, P0.z, this.ground.s, this.started ? 2.2 : 12);
    if (!this.started) { this.world.terrain.sample(P0.x, P0.z, P0.y, v.wheels[0]!.ground); this.ground.s = this.world.terrain.last.s; if (this.ready && this.world.ready(P0.x, P0.z, this.ground.s)) { this.started = true; this.fadeTo = 0; this.acc = 0; this.climate.settle(); } }
    if (this.started && dt > 0) { this.acc += dt; const max = Math.ceil(20 * Math.max(1, this.timeWarp)); let n = 0; while (this.acc >= DT && n++ < max) { this.step(DT); this.acc -= DT; } if (this.acc > DT) this.acc = 0; }
    const a = clamp(this.acc / DT, 0, 1); this.pos.lerpVectors(this.p0, v.position, a); this.quat.slerpQuaternions(this.q0, v.orientation, a);
    if (this.started && dt > 0) { this.climate.update(dt); this.telemetry(dt); }
    this.fade += clamp(this.fadeTo - this.fade, -real * 1.9, real * 5); this.ui.fade(this.started ? this.fade : 1); this.view(real, dt); if (this.ready) this.render(real);
  }

  private telemetry(dt: number): void {
    const v = this.vehicle, l = v.powertrain.ledger, km = (Math.abs(v.speed) * dt) / 1000, e = (v.powertrain.sourcePower * dt) / 3.6e6; this.tripE += e; this.tripD += km; this.tripT += Math.abs(v.speed) > 0.3 ? dt : 0; this.graphKm += km; this.graphE += e; this.avgE += e; this.avgD += km;
    if (this.graphKm > 0.1) { this.graph[this.graphHead] = (this.graphE / this.graphKm) * 100; this.graphHead = (this.graphHead + 1) % this.graph.length; this.graphKm = this.graphE = 0; }
    if (this.avgD > 0.5) { this.avg = clamp(this.avg + (this.avgE / this.avgD - this.avg) * 0.12, 0.05, 4); this.avgE = this.avgD = 0; }
    const L = this.lastLoss, n = { d: v.loss.drag, r: v.loss.rolling + v.loss.slip + v.loss.damper, b: v.loss.brake, s: 0, m: l.motorLoss + l.gearLoss, c: l.climate + l.thermal, a: l.aux - l.climate - l.thermal, g: l.regenIn }, k = Math.min(1, dt * 3.5), f = this.flow, mix = (o: number, x: number) => o + (x - o) * k;
    f.drag = mix(f.drag, (n.d - L.d) / dt); f.rolling = mix(f.rolling, (n.r - L.r) / dt); f.brakes = mix(f.brakes, (n.b - L.b) / dt); f.motor = mix(f.motor, (n.m - L.m) / dt); f.climate = mix(f.climate, (n.c - L.c) / dt); f.other = mix(f.other, (n.a - L.a) / dt); f.regen = mix(f.regen, (n.g - L.g) / dt); this.lastLoss = n;
  }
  get tele(): Telemetry {
    const v = this.vehicle, p = v.powertrain, b = this.ev?.battery, G = this.gas, c = this.climate, f = this.v3.set(0, 0, -1).applyQuaternion(v.orientation), h = c.hour, bi = this.biome.indexOf(Math.max(...this.biome));
    return { speed: v.speed, kmh: this.settings.kmh, power: (G ? G.torque * G.omega : p.sourcePower) / 1000, regen: 0, soc: p.level, level: p.level, rangeKm: (b ? storedEnergy(b.soc) * 0.96 : G!.litres * ENGINE.joulesPerLitre) / 3.6e6 / this.avg, ambientC: c.tempC, packC: b?.tempC ?? 0, motorC: this.ev?.motorTempC ?? 0, gear: this.reverse ? 'R' : 'D', road: this.roadAhead(f.x, f.z),
      petrol: G ? { gear: this.reverse ? 'R' : String(G.gear + 1), rpm: G.rpm, litres: G.litres, oilC: G.oilC, waterC: G.waterC, boost: G.boost, sport: this.controls.sport, perKm: this.tripD > 0.2 ? ((this.tripE * 3.6e6) / ENGINE.joulesPerLitre / this.tripD) * 100 : 0 } : null, tripKm: this.tripD, tripKwh: this.tripE, tripTime: this.tripT, regenMode: this.controls.regenMode, autodrive: this.auto.on, limp: p.limp, empty: p.empty, graph: this.graph, graphHead: this.graphHead, planet: c.planet.name, clock: `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`, weather: WEATHER_LABEL[c.weather], wiper: this.car.wiperMode, lights: this.lights > 0.3, heading: Math.atan2(f.x, -f.z), gravity: c.planet.gravity, volts: b?.voltage ?? 0, amps: b?.current ?? 0, torque: p.shaftTorque, cruise: Math.round(this.settings.kmh ? this.settings.cruise : this.settings.cruise * 0.621371), track: c.planet.id === 'earth' ? BIOME_NAMES[bi]! : '' };
  }

  private readonly ahead = new Float32Array(82);
  /** Centre line of the next 640 m, relative to the car. */
  private roadAhead(fx: number, fz: number): Float32Array {
    const P = this.vehicle.position, r = this.world.terrain.road, L = Math.hypot(fx, fz) || 1; for (let i = 0; i < 41; i++) { r.at(this.ground.s + (i - 5) * 16, this.rp); const x = this.rp.x - P.x, z = this.rp.z - P.z; this.ahead[i * 2] = (x * -fz + z * fx) / L; this.ahead[i * 2 + 1] = (x * fx + z * fz) / L; } return this.ahead;
  }

  /** Everything visual that depends on the simulation state. */
  private view(real: number, dt: number): void {
    const v = this.vehicle, c = this.climate, n = c.now, P = PLANETS[this.settings.planet], w = this.world, S = this.settings, q = PRESETS[S.quality], g = this.ground;
    const under = w.isInTunnel(g.s) * (Math.abs(g.d) < w.terrain.road.halfWidth + 3 ? 1 : 0); this.base.set(0, -this.spec.chassis.cgHeight, 0).applyQuaternion(this.quat).add(this.pos);
    const bm = biomeAt(w.params, this.pos.x, this.pos.z).w, k = Math.min(1, real * 2); for (let i = 0; i < 5; i++) this.biome[i]! += (bm[i]! - this.biome[i]!) * (this.frame < 5 ? 1 : k); c.biomeTemp = -7 * this.biome[2]! - 2 * this.biome[3]! + 9 * this.biome[4]!;
    if (this.photo) this.cams.updateFree(real, this.input.look, this.input.keys, w.terrain); else this.cams.update(real, this.base, this.quat, v.speed, v.accelLong, v.accelLat, g.s, w.terrain, this.input.look, S.fov, v.wheels[0]!.ground.roughness); this.input.look.x = this.input.look.y = this.input.look.wheel = 0;
    const cam = this.cams, inside = cam.inside && !this.photo;
    if (w.rebase(cam.pos.x, cam.pos.y, cam.pos.z)) { this.v1.copy(w.origin); this.syncOrigin(); this.spray.shift(this.v2.subVectors(this.v1, this.oldOrigin)); } this.oldOrigin.copy(w.origin);
    this.camera.position.subVectors(cam.pos, w.origin); this.camera.quaternion.copy(cam.quat); if (Math.abs(this.camera.fov - cam.fov) > 0.01) { this.camera.fov = cam.fov; this.camera.updateProjectionMatrix(); } this.camera.updateMatrixWorld(true);
    U.uEye.value.copy(this.camera.position); this.props.setView(this.camera); this.props.update(cam.pos.x, cam.pos.y, cam.pos.z); U.uBiome.value.set(this.biome[1]!, this.biome[2]!, this.biome[3]!, this.biome[4]!);
    // --- wind, weather uniforms
    const gust = 0.75 + 0.25 * Math.sin(this.time * 0.31) * Math.sin(this.time * 0.17), ws = n.wind * (P.airDensity > 0.001 ? 1 : 0), wx = Math.cos(0.7), wz = Math.sin(0.7); this.env.windX = wx * ws * gust * 2.2; this.env.windZ = wz * ws * gust * 2.2; this.env.ambientC = c.tempC; if (dt > 0) this.time += dt;
    U.uTime.value = this.time % 3600; U.uWind.value.set(wx, wz, P.atmosphere > 0 ? ws * gust * Math.min(1.2, 0.4 + P.airDensity * 0.5) : 0, 0); U.uSeason.value = P.seasons ? c.season : 1; U.uSnow.value = c.snowCover; U.uWet.value = c.wet; U.uPuddle.value = c.puddle; U.uRain.value = n.rain; U.uIndoor.value = under; const wood = P.seasons ? clamp(this.biome[1]! + 0.55 * this.biome[2]! + 0.25 * this.biome[0]!, 0, 1) : 0; U.uDamp.value = wood * (1 - c.snowCover) * 0.92; U.uSsr.value = q.ssr && Math.max(c.wet, U.uDamp.value) > 0.05 ? 1 : 0;
    // --- light
    const day = clamp((c.sunDir.y + 0.1) / 0.4, 0, 1), night = smooth(-c.sunDir.y, -0.10, 0.09); U.uNight.value = P.id === 'moon' ? night : Math.max(night, n.over * 0.35 * (1 - day)); U.uSunDir.value.copy(c.sunDir);
    const de = this.biome[4]!, sn = c.snowCover; this.col.setRGB(...(P.id === 'earth' ? [(0.12 + 0.24 * de) * (1 - sn) + 0.7 * sn, (0.125 + 0.10 * de) * (1 - sn) + 0.72 * sn, (0.075 + 0.05 * de) * (1 - sn) + 0.78 * sn] : [U.uPal.value[0]!.r * 0.8, U.uPal.value[0]!.g * 0.8, U.uPal.value[0]!.b * 0.8]) as [number, number, number]);
    const lum = this.sky.sunColor.g * Math.max(0, c.sunDir.y) * (1 - 0.9 * n.over) * 0.32 + this.sky.ambient.g * 2.2 + 0.004; this.groundCol.copy(this.col).multiplyScalar(lum);
    this.sky.update({ sunDir: c.sunDir, moonDir: c.moonDir, coverage: P.id === 'mars' ? 0.02 : n.cover, overcast: clamp(n.over + n.dust * 0.3, 0, 1), density: n.dens, flash: c.flash, ground: this.groundCol, starRotation: (c.hour / 24) * 6.283 }, dt, this.env.windX * 4 + 6, this.env.windZ * 4, !this.started);
    const useMoon = this.sky.sunColor.r + this.sky.sunColor.g < 0.06, src = useMoon ? c.moonDir : c.sunDir, L = useMoon ? this.sky.moonColor : this.sky.sunColor, vis = 1 - 0.97 * clamp(n.over * 1.08 + n.dust * 0.55, 0, 1); this.sunCol.copy(L).multiplyScalar(vis); if (src.y < 0.01) this.sunCol.multiplyScalar(clamp(src.y / 0.01, 0, 1)); U.uSunCol.value.copy(this.sky.sunColor).multiplyScalar(vis);
    if (c.flash > 0.02) this.sunCol.addScalar(c.flash * 2.2 * (0.3 + night)); U.uCloud.value.z = n.cover; U.uCloud.value.w = P.id === 'earth' || P.id === 'nyx' ? 0.8 * (1 - n.over) * smooth(n.cover, 0.12, 0.35) : 0;
    // cascades: the near one follows the car, the far ones refresh in turn; each keeps the matrix it was drawn with
    const fwd = this.v1.set(0, 0, -1).applyQuaternion(this.camera.quaternion).setY(0).normalize(), carR = this.v2.subVectors(this.base, w.origin), lz = this.v3.copy(src).normalize(), lx = this.tmp1.set(0, 1, 0).cross(lz).normalize(), ly = this.tmp2.copy(lz).cross(lx);
    this.suns.forEach((l, i) => {
      l.color.copy(this.sunCol); const every = [1, 2, 5][i]!; if (!this.forceShadows && this.frame % every !== (i === 2 ? 3 : i === 1 ? 1 : 0)) return; const R = q.cascades[i]!, tx = (R * 2) / l.shadow.mapSize.x;
      this.c0.copy(i === 0 && this.camera.position.distanceTo(carR) < 30 ? carR : this.camera.position).addScaledVector(fwd, i === 0 ? R * 0.35 : R * 0.72);
      const ax = Math.round(this.c0.dot(lx) / tx) * tx, ay = Math.round(this.c0.dot(ly) / tx) * tx, az = this.c0.dot(lz); l.target.position.set(0, 0, 0).addScaledVector(lx, ax).addScaledVector(ly, ay).addScaledVector(lz, az); l.position.copy(l.target.position).addScaledVector(lz, 380); l.target.updateMatrixWorld(); l.updateMatrixWorld(); l.shadow.needsUpdate = true; this.props.cast(i, l.target.position.x, l.target.position.y, l.target.position.z, R, lx, ly);
    }); this.forceShadows = false;
    // --- fog
    const fogD = P.haze * 0.000028 + n.fog * 0.0034 + 0.00035 * U.uDamp.value + n.rain * 0.00032 + n.snow * 0.0016 + n.dust * 0.0052, low = P.atmosphere > 0 ? 0.00009 * P.haze + n.fog * 0.004 : 0; U.uFog.value.set(P.atmosphere > 0 ? low : 0, 0.028, this.base.y - w.origin.y, P.atmosphere > 0 ? fogD : 0); if (n.dust > 0.01) U.uFogTint.value.setRGB(1 + 0.15 * n.dust, 1 - 0.12 * n.dust, 1 - 0.28 * n.dust); else U.uFogTint.value.setRGB(1, 1, 1);
    // --- environment map: refreshed on a schedule, never every frame
    if (this.ready) {
      if (q.probeFaces > 0 && this.started) {
        this.probeAcc += q.probeFaces; const first = !this.probe.texture, k = first ? 6 : Math.floor(this.probeAcc); this.probeAcc %= 1;
        if (k > 0) { if (first) this.scene.environment = this.sky.bakeEnvironment(); if (this.probe.update(this.scene, this.c0.set(0, 1.25, 0).add(this.v2.subVectors(this.base, w.origin)), k, () => { this.car.root.visible = false; this.props.probe(true); this.fx(false); }, () => { this.car.root.visible = true; this.props.probe(false); this.fx(true); })) this.scene.environment = this.probe.texture; }
      } else if (++this.envAge > (this.started ? q.envEvery : 6)) { this.envAge = 0; this.scene.environment = this.sky.bakeEnvironment(); }
    }
    const live = !!this.probe.texture && q.probeFaces > 0; this.scene.environmentIntensity = (live ? 1.12 : 1 - 0.88 * under) * (1 + c.flash * 1.4);
    // --- car
    const wantLights = this.lightMode === 'on' || (this.lightMode === 'auto' && (day < 0.42 || under > 0.2 || n.fog > 0.4 || n.rain > 0.5 || n.snow > 0.5 || n.dust > 0.4)) ? 1 : 0; this.lights += clamp(wantLights - this.lights, -real * 3, real * 4);
    glassInside.value = inside ? 1 : 0; this.car.pose(this.pos, this.quat, w.origin); const pw = v.powertrain, G = this.gas;
    if (G) { const N = this.car.needles, sw = (x: number) => (clamp(x, 0, 1.02) * 2 - 1), unit = S.kmh ? 3.6 : 2.23694; N.rpm = sw(G.rpm / 1000 / RPM_MAX) * SWEEP; N.speed = sw((Math.abs(v.speed) * unit) / speedMax(S.kmh)) * SWEEP; N.fuel = sw(G.level) * 1.9; N.oil = sw((G.oilC - 40) / 120) * 1.9; N.water = sw((G.waterC - 50) / 80) * 1.9; }
    this.car.update(v, { steer: v.steerAngle, throttle: this.controls.throttle, brake: this.controls.brake, braking: this.controls.brake > 0.03 || (v.accelLong < -1.3 && this.controls.throttle < 0.02), reverse: this.reverse, lights: this.lights, indicator: 0, inside, time: this.time, dt, dirt: P.id === 'moon' || P.id === 'mars' ? 0.5 : 0.10 + 0.25 * c.snowCover, snow: clamp(1.1 - Math.abs(v.speed) / 26, 0.15, 1), power: pw.sourcePower }, n.rain, n.snow, P.airDensity / 1.225, P.gravity, c.climateHeat, under > 0.5);
    // --- exposure: partial eye adaptation
    const sceneL = this.sky.sunColor.g * Math.max(0, c.sunDir.y) * vis + this.sky.ambient.g * 3.4 * (1 - 0.25 * n.over) + this.sky.moonColor.g * Math.max(0, c.moonDir.y) * 1.2 + 0.03 + c.snowCover * 0.9 * day * (0.5 + vis * 3), inTun = sceneL * (1 - under) + 1.1 * under; let ex = clamp(0.60 * (11 / inTun) ** 0.72, 0.40, 9); if (P.id === 'moon') ex = night > 0.5 ? 3 : 0.5; if (P.id === 'titan') ex *= 1.1; if (P.id === 'nyx') ex = Math.min(ex, 5.2); ex *= 1 - 0.30 * clamp(n.dens / 1.4, 0, 1) * day;
    if (this.post.hasMeter && this.started) { const key = 0.145 + 0.05 * c.snowCover + 0.025 * n.over - 0.045 * night, m = clamp(key / Math.max(this.post.metered, 1e-3), 0.12, 14); ex = clamp(ex ** 0.42 * m ** 0.58, 0.16, P.id === 'nyx' ? 5.2 : 9); }
    this.exposure += (ex - this.exposure) * (this.exposure > 0 && this.started && this.fade < 0.98 ? 1 - Math.exp(-real * 1.7) : 1); this.car.screenGain = 0.95 / this.exposure * (inside ? 1 : 0.8);
    cabinLight.value.copy(this.sky.ambient).multiplyScalar(0.85).add(this.col.copy(this.sunCol).multiplyScalar(0.075 * (0.4 + Math.max(0, c.sunDir.y)))).multiplyScalar(1 - 0.75 * under).addScalar((0.30 * night + 0.10 * under) / Math.max(0.5, this.exposure));
    this.weatherFx(dt, P.id, under, night); this.traffic.update(w, g.s, this.lights > 0.4 || night > 0.4 ? 1 : 0);
    if (this.frame % 4 === 0 && this.ready) this.screens.update(this.tele); this.ui.update(this.tele, this.flow, inside, real);
    if (c.thunderIn > 0 && (c.thunderIn -= dt) <= 0) this.audio.thunder(c.thunderPower);
    const wh = v.wheels, contact = wh.some(x => x.contact); this.audio.update({ speed: v.speed, motorRpm: pw.shaftOmega * 9.5493, torque: pw.shaftTorque, engine: G ? { rpm: G.rpm, load: G.load, cut: G.cut, boost: G.boost } : null, throttle: this.controls.throttle, surface: wh[0]!.ground.type, wet: c.wet * (1 - under), slide: v.gripUsed, contact, rain: n.rain, wind: ws, snow: n.snow, indoor: under, cockpit: inside, airDensity: P.airDensity, wiperPhase: this.car.wiperPhase, night, season: c.season, planet: P.id, biomeForest: this.biome[1]!, indicator: false });
  }
  private time = 0; private readonly oldOrigin = new THREE.Vector3(); private readonly groundCol = new THREE.Color(); private readonly c0 = new THREE.Vector3(); private readonly tmp1 = new THREE.Vector3(); private readonly tmp2 = new THREE.Vector3();

  private fx(on: boolean): void { for (const m of [this.rain.mesh, this.snow.mesh, this.leaves.mesh, this.dust.mesh, this.motes.mesh, this.spray.mesh]) m.layers.set(on ? 0 : 5); }
  private weatherFx(dt: number, planet: PlanetId, under: number, night: number): void {
    const c = this.climate, n = c.now, P = c.planet, v = this.vehicle, cam = this.cams.pos, d = this.v1.subVectors(cam, this.camPrev); this.camPrev.copy(cam); if (d.length() > 40) d.set(0, 0, 0); const cv = this.v2.copy(d).multiplyScalar(dt > 0 ? 1 / dt : 0), wx = this.env.windX, wz = this.env.windZ, out = 1 - under;
    // ambient light on particles
    const A = this.col.copy(this.sky.ambient).multiplyScalar(1.15 - 0.5 * n.over).addScalar(0.002); A.r += this.sunCol.r * 0.05; A.g += this.sunCol.g * 0.05; A.b += this.sunCol.b * 0.05; const head = this.lights;
    // terminal velocity scales with sqrt(g / rho): Titan's methane falls like snow
    const vt = Math.sqrt((P.gravity / 9.81) / Math.max(0.05, P.airDensity / 1.225)), titan = planet === 'titan', rv = this.v3.set(wx * 1.6, -8.8 * vt, wz * 1.6);
    this.rain.update(dt, n.rain * out, rv, d, cv, A, head, titan ? 2.6 : 1); this.snow.update(dt, n.snow * out, rv.set(wx * 1.5, -1.3 - 0.4 * n.wind, wz * 1.5), d, cv, this.tint.copy(A).multiplyScalar(1.15), head);
    const s = c.season, au = P.seasons ? clamp(1 - Math.abs(s - 2) * 1.25, 0, 1) : 0, forest = this.biome[1]! + this.biome[0]! * 0.4; this.leaves.mesh.material.uniforms.uTint!.value.setRGB(0.62, 0.30, 0.05); this.leaves.update(dt, P.seasons ? clamp((0.16 + 0.84 * au) * (1 - c.snowCover) * forest * out * (0.45 + n.wind * 0.35), 0, 1) : 0, rv.set(wx * 1.3, -0.85, wz * 1.3), d, cv, this.tint.copy(A).multiplyScalar(0.8), head);
    const mars = planet === 'mars'; this.dust.mesh.material.uniforms.uTint!.value.set(mars ? '#d08a5c' : '#ffffff'); this.dust.update(dt, n.dust, rv.set(wx * 4.5, -0.1, wz * 4.5), d, cv, A, head * 0.3);
    const fire = P.id === 'nyx' ? 0.4 + 0.6 * night : P.seasons ? Math.max(night * clamp(1 - Math.abs(s - 1) * 1.5, 0, 1) * (1 - n.rain) * forest * 0.35, (1 - night) * clamp(1 - Math.min(s, 4 - s) * 1.3, 0, 1) * 0.5 * (1 - n.over)) : 0; this.motes.mesh.material.uniforms.uTint!.value.set(P.id === 'nyx' ? '#7dffe9' : night > 0.5 ? '#d9ff70' : '#fff6d8'); this.motes.update(dt, fire * out, rv.set(wx * 0.5, 0.03, wz * 0.5), d, cv, this.tint.setScalar(P.id === 'nyx' || night > 0.5 ? 0.9 : 0.5 * A.g + 0.1), 0);
    // tyre spray
    const sp = Math.abs(v.speed), o = this.world.origin; if (dt > 0 && sp > 4) {
      const g = v.wheels[2]!.ground.type, wet = c.wet * out, off = !this.ground.onRoad; let kind: 'water' | 'snow' | 'dust' | null = null; if (c.snowCover * out > 0.25) kind = 'snow'; else if (wet > 0.25 && !off) kind = 'water'; else if (g === 'gravel' || g === 'regolith' || (off && wet < 0.2 && P.id !== 'nyx')) kind = 'dust'; else if ((planet === 'mars' || planet === 'moon') && sp > 12) kind = 'dust';
      if (kind) { const k = this.spray.due((kind === 'water' ? wet * 3.2 : kind === 'snow' ? 3.4 * c.snowCover : off ? 3.4 : 1.1) * Math.min(sp, 45), dt); const pal = U.uPal.value[0]!; for (let i = 0; i < k; i++) { const w = v.wheels[2 + (i % 2)]!, p = w.contactPoint; if (!w.contact) continue; const thr = 0.24 * v.speed; const f = this.tmp1.set(0, 0, -1).applyQuaternion(v.orientation); this.spray.emit(p.x - o.x - f.x * 0.35, p.y - o.y + 0.08, p.z - o.z - f.z * 0.35, f.x * thr, 0.7 + sp * 0.045, f.z * thr, kind === 'water' ? 0.20 : 0.26, kind === 'water' ? [0.85, 0.9, 0.95] : kind === 'snow' ? [1, 1, 1.05] : planet === 'earth' ? [0.42, 0.34, 0.25] : [pal.r * 1.6, pal.g * 1.6, pal.b * 1.6], kind === 'water' ? 0.13 : kind === 'snow' ? 0.24 : 0.20); } }
    }
    this.spray.update(dt, this.tint.copy(A).multiplyScalar(1.7), P.gravity, P.airDensity / 1.225, wx, wz);
    if (c.boltAt) this.bolt.strike(this.tmp1.copy(c.boltAt).add(this.camera.position)); this.bolt.update(c.flash);
  }
  private readonly tint = new THREE.Color();

  // ---------------------------------------------------------------- rendering
  private mirrors(): void {
    this.mirrorRt = new THREE.WebGLRenderTarget(640, 160, { type: THREE.HalfFloatType, samples: 2 });
    for (const [name, off] of [['mirror_inner', 0], ['mirror_glass_L', -0.3], ['mirror_glass_R', 0.3]] as const) {
      const n = this.car.nodes.get(name); let mesh: THREE.Mesh | null = null; n?.traverse(o => { if (o instanceof THREE.Mesh) mesh = o; }); const m = mesh as THREE.Mesh | null; if (!m) continue; const g = m.geometry as THREE.BufferGeometry; g.computeBoundingBox(); const b = g.boundingBox!;
      m.material = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { ...U, t: { value: this.mirrorRt.texture }, a: { value: b.min.clone() }, b: { value: b.max.clone() }, off: { value: off }, on: this.mirrorOn }, vertexShader: 'varying vec2 q;varying vec3 n,p;uniform vec3 a,b;void main(){q=(position.xy-a.xy)/(b.xy-a.xy);n=normalize(mat3(modelMatrix)*normal);p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 q;varying vec3 n,p;uniform sampler2D t,uSky;uniform float off,on;void main(){ vec2 u=vec2((1.-q.x)*(off==0.?.62:.36)+(off==0.?.19:off<0.?.62:.02),q.y*.86+.07); vec3 r=reflect(normalize(p-cameraPosition),n); float el=asin(clamp(abs(r.y),0.,1.))/1.5707963; vec3 e=texture2D(uSky,vec2(atan(r.x,-r.z)/6.2831853+.5,.5+.5*sqrt(el))).rgb; gl_FragColor=vec4(mix(e*.8,texture2D(t,u).rgb*.88,on),0.); }` });
    }
  }
  private readonly mirrorOn = { value: 0 };
  private renderMirror(): void {
    const q = PRESETS[this.settings.quality], on = q.mirrors && this.cams.inside && !this.photo && !!this.mirrorRt; this.mirrorOn.value = on ? 1 : 0; if (!on || this.frame % 3) return;
    const m = this.mirrorCam, r = this.renderer; m.position.set(0, 1.05, 2.3).applyMatrix4(this.car.root.matrixWorld); m.quaternion.copy(this.car.root.quaternion).multiply(FLIP); m.updateMatrixWorld(); this.car.root.visible = false; this.props.rear(m); this.props.probe(true, true); const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; const vis = [this.rain.mesh.visible, this.snow.mesh.visible]; this.rain.mesh.visible = this.snow.mesh.visible = false;
    r.setRenderTarget(this.mirrorRt); r.clear(); r.render(this.scene, m); r.setRenderTarget(null); r.shadowMap.autoUpdate = sh; this.car.root.visible = true; this.props.probe(false); this.rain.mesh.visible = vis[0]!; this.snow.mesh.visible = vis[1]!; U.uEye.value.copy(this.camera.position);
  }
  render(real: number): void {
    const r = this.renderer, p = this.post, c = p.comp.uniforms; const cl0 = this.climate; r.info.reset(); this.renderMirror();
    U.uTail.value.set(this.lights > 0.3 || cl0.now.over > 0.3 ? 1 : 0.35, this.car.braking ? 1 : 0); r.setRenderTarget(p.scene); r.clear(); r.render(this.scene, this.camera); r.setRenderTarget(null);
    if (!this.photo && (U.uSsr.value > 0.5 || this.climate.wet > 0.02 || this.car.windshield?.uniforms.uWsOn.value)) p.keepHistory(this.camera);
    const cl = this.climate, night = U.uNight.value, P = cl.planet, low1 = P.id === 'earth' ? (1 - clamp(cl.sunDir.y * 2.2, 0, 1)) * (1 - night * 0.7) : 0; c.exposure!.value = this.exposure * 2 ** this.photoEv; c.time!.value = this.time % 97; c.vig!.value = 0.62; c.bloom!.value = 0.035 + 0.05 * night + 0.05 * cl.now.fog; c.mood!.value = P.id === 'earth' ? 1 : 0.25; c.sat!.value = P.id === 'moon' ? 0.9 : 1.13 - 0.16 * cl.now.over; (c.tint!.value as THREE.Color).setRGB(1 + 0.07 * low1 + 0.035 * U.uDamp.value, 1, 1 - 0.13 * low1 - 0.07 * U.uDamp.value); c.contrast!.value = 1.30 - 0.05 * cl.now.fog;
    // shafts need air: thicker in woods, at low sun and after rain
    const low = 1 - clamp(cl.sunDir.y * 1.5, 0, 1), dens = P.atmosphere > 0 ? (0.00035 * P.haze + 0.0021 * U.uDamp.value * (0.45 + 0.9 * low) + 0.0010 * cl.wet + 0.004 * cl.now.fog + 0.0025 * cl.now.dust) * (1 - 0.9 * U.uIndoor.value) : 0;
    p.finish({ cam: this.camera, shadows: this.suns, sun: this.vol.copy(this.sunCol), sunDir: this.sky.sunColor.r + this.sky.sunColor.g < 0.06 ? cl.moonDir : cl.sunDir, ambient: this.volA.copy(this.sky.ambient).multiplyScalar(0.10), density: dens, base: this.base.y - this.world.origin.y, dt: real, still: this.photo, cabin: this.cams.inside && !this.photo }); 
  }
  private readonly vol = new THREE.Color(); private readonly volA = new THREE.Color();
  private readonly win = { t: 0, n: 0 };
  /** Judge by true average frame time over a second: long frames count in full. */
  private adapt(ms: number): void {
    if (!this.started || document.hidden || ms > 1500) return; const w = this.win; w.t += ms; w.n++; if (w.t < 1000) return; this.ms = w.t / w.n; w.t = w.n = 0;
    if (!this.settings.dynamicResolution) { if (this.scale !== 1) { this.scale = 1; this.resize(); } return; }
    const ultra = this.settings.quality === 'ultra', hi = ultra ? 32 : 19, lo = ultra ? 24 : 14.5; let s = this.scale; if (this.ms > hi) s = Math.max(0.6, s - Math.min(0.15, (this.ms / hi - 1) * 0.4 + 0.03)); else if (this.ms < lo && s < 1 && ++this.slow > 4) s = Math.min(1, s + 0.05); else return;
    this.slow = 0; if (Math.abs(s - this.scale) > 0.01) { this.scale = s; this.resize(); }
  }


  // ---------------------------------------------------------------- automation hooks (tests and screenshots)
  setup(o: { planet?: PlanetId; season?: Season; weather?: Weather; hour?: number; camera?: number; s?: number; seed?: number; biome?: Settings['biome']; speed?: number; auto?: boolean; quality?: Quality; look?: [number, number]; soc?: number; traffic?: boolean }): void {
    const S = this.settings; if (o.planet && PLANET_IDS.includes(o.planet)) S.planet = o.planet; if (o.biome) S.biome = o.biome; if (o.seed) S.seed = o.seed; if (o.quality) this.setQuality(o.quality); if (o.weather) this.climate.weather = o.weather; if (o.traffic !== undefined) this.traffic.enabled = S.traffic = o.traffic;
    if (o.season) { this.climate.setSeason(o.season); this.climate.season = this.climate.seasonTarget; } if (o.planet || o.biome || o.seed || o.s !== undefined) this.newWorld(o.s ?? 0); if (o.hour !== undefined) this.climate.hour = o.hour; this.climate.settle(); this.exposure = -1; if (o.camera !== undefined) { this.cams.mode = o.camera; this.cams.cut(); }
    if (o.auto !== undefined) { if (o.auto) this.auto.engage(0); else this.auto.on = false; } if (o.speed) { const v = this.vehicle; v.velocity.set(0, 0, -o.speed).applyQuaternion(v.orientation); v.wheels.forEach(w => { w.omega = o.speed! / this.spec.chassis.wheelRadius; }); v.speed = o.speed; } if (o.soc !== undefined) this.vehicle.powertrain.reset(o.soc); if (o.look) { this.input.look.x = o.look[0]; this.input.look.y = o.look[1]; }
  }
  get state() { const v = this.vehicle, m = this.renderer.info; return { started: this.started, s: this.ground.s, d: this.ground.d, v: v.speed * 3.6, soc: v.powertrain.level, gear: this.gas?.gear ?? 0, rpm: this.gas?.rpm ?? 0, cabin: this.cabinReady, ms: this.ms, scale: this.scale, calls: m.render.calls, tris: m.render.triangles, geos: m.memory.geometries, tex: m.memory.textures, exp: this.exposure, temp: this.climate.tempC, pending: this.world.pending, world: this.world.stats, onRoad: this.ground.onRoad, trip: this.tripD, auto: this.auto.on, heap: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0 }; }
}
/** Join equally sized compressed textures into one array texture so that a single sampler serves every ground material. */
function stack(t: THREE.CompressedTexture[], srgb: boolean): THREE.CompressedArrayTexture {
  const m = t[0]!.mipmaps!.map((lv, l) => { const n = lv.data.byteLength, d = new Uint8Array(n * t.length); t.forEach((x, i) => { const s = x.mipmaps![l]!.data; d.set(new Uint8Array(s.buffer, s.byteOffset, s.byteLength), i * n); }); return { data: d, width: lv.width, height: lv.height }; });
  const o = new THREE.CompressedArrayTexture(m as unknown as THREE.CompressedTextureMipmap[], m[0]!.width, m[0]!.height, t.length, t[0]!.format as THREE.CompressedPixelFormat, THREE.UnsignedByteType);
  o.wrapS = o.wrapT = THREE.RepeatWrapping; o.minFilter = THREE.LinearMipmapLinearFilter; o.magFilter = THREE.LinearFilter; o.anisotropy = 8; o.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; o.needsUpdate = true; t.forEach(x => x.dispose()); return o;
}
const FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

