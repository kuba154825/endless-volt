import * as THREE from 'three';
import type { CarSpec } from '../config/cars';
import type { Terrain } from '../world/terrain';
import { newInfo } from '../world/terrain';
import { newRoadPoint } from '../world/road';

export const CAMERAS = ['Cockpit', 'Chase', 'Hood', 'Cinematic', 'Orbit'] as const;
export interface CamInput { x: number; y: number; wheel: number; dragging: boolean }
const UP = new THREE.Vector3(0, 1, 0);
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

/** All camera rigs work in world space (doubles) and only subtract the floating origin at the end. */
export class Cameras {
  mode = 1;
  private readonly eye: THREE.Vector3; private readonly hood: THREE.Vector3;
  constructor(car: CarSpec) { this.eye = new THREE.Vector3(...car.eye); this.hood = new THREE.Vector3(...car.hood); this.dist = car.chase; }
  readonly pos = new THREE.Vector3(); readonly quat = new THREE.Quaternion(); fov = 62;
  private yaw = 0; private pitch = 0; private idle = 0;
  private chaseYaw = 0; private chasePitch = 0; private orbitYaw = 2.5; private orbitPitch = 0.22; private dist = 6.4; private init = true;
  private readonly spot = new THREE.Vector3(); private spotT = 99; private spotFov = 40; private readonly head = new THREE.Vector3(); private t = 0;
  private readonly a = new THREE.Vector3(); private readonly b = new THREE.Vector3(); private readonly e = new THREE.Euler(0, 0, 0, 'YXZ'); private readonly m = new THREE.Matrix4(); private readonly info = newInfo(); private readonly rp = newRoadPoint();
  readonly free = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 50 };
  get inside(): boolean { return this.mode === 0; }
  cut(): void { this.init = true; this.spotT = 99; }
  next(): string { this.mode = (this.mode + 1) % CAMERAS.length; this.cut(); this.yaw = this.pitch = 0; return CAMERAS[this.mode]!; }

  /** carPos is the ground point below the centre of gravity. */
  update(dt: number, carPos: THREE.Vector3, carQ: THREE.Quaternion, speed: number, accLong: number, accLat: number, s: number, terrain: Terrain, inp: CamInput, baseFov: number, rough: number): void {
    this.t += dt;
    const lookX = inp.x * 0.0032, lookY = inp.y * 0.0028;
    if (inp.x || inp.y) this.idle = 0; else this.idle += dt;
    const f = this.a.set(0, 0, -1).applyQuaternion(carQ), heading = Math.atan2(f.x, -f.z), calm = speed / 60;
    switch (this.mode) {
      case 0: {
        this.yaw = THREE.MathUtils.clamp(this.yaw - lookX, -2.5, 2.5); this.pitch = THREE.MathUtils.clamp(this.pitch - lookY, -0.75, 0.6);
        if (this.idle > 1.6 && !inp.dragging && speed > 2) { this.yaw = damp(this.yaw, 0, 1.8, dt); this.pitch = damp(this.pitch, 0, 1.8, dt); }
        // the head lags a little behind the car
        this.head.x = damp(this.head.x, THREE.MathUtils.clamp(-accLat * 0.0022, -0.02, 0.02), 5, dt); this.head.z = damp(this.head.z, THREE.MathUtils.clamp(accLong * 0.0028, -0.022, 0.022), 5, dt);
        this.head.y = damp(this.head.y, (Math.sin(this.t * 23) + Math.sin(this.t * 31.7)) * 0.0006 * (calm + rough * 60 * Math.min(1, calm * 3)), 30, dt);
        this.pos.copy(this.eye).add(this.head); if (Math.abs(this.yaw) > 1.2) this.pos.x += Math.sign(this.yaw) * -0.04; this.pos.applyQuaternion(carQ).add(carPos);
        this.quat.copy(carQ).multiply(Q1.setFromEuler(this.e.set(this.pitch - 0.115, this.yaw - accLat * 0.0012, -accLat * 0.0010)));
        this.fov = baseFov; break;
      }
      case 2: {
        this.pos.copy(this.hood).applyQuaternion(carQ).add(carPos); this.quat.copy(carQ).multiply(Q1.setFromEuler(this.e.set(-0.05, 0, 0))); this.fov = baseFov + 4; break;
      }
      case 1: {
        this.yaw -= lookX; this.pitch = THREE.MathUtils.clamp(this.pitch + lookY, -0.15, 0.9); if (this.idle > 2.2 && !inp.dragging) { this.yaw = damp(this.yaw, 0, 1.6, dt); this.pitch = damp(this.pitch, 0, 1.6, dt); }
        this.dist = THREE.MathUtils.clamp(this.dist * (1 + inp.wheel * 0.0007), 4.4, 16);
        const slope = Math.asin(THREE.MathUtils.clamp(f.y, -0.5, 0.5));
        if (this.init) { this.chaseYaw = heading; this.chasePitch = slope; } let d = heading - this.chaseYaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.chaseYaw += d * (1 - Math.exp(-dt * (2.6 + calm * 3))); this.chasePitch = damp(this.chasePitch, slope, 2.5, dt);
        const yaw = this.chaseYaw - this.yaw, pitch = 0.15 + this.pitch - this.chasePitch * 0.75, L = this.dist * (1 + calm * 0.16 + THREE.MathUtils.clamp(accLong * 0.008, -0.05, 0.07));
        this.b.copy(carPos).y += 0.98; this.pos.set(this.b.x - Math.sin(yaw) * Math.cos(pitch) * L, this.b.y + Math.sin(pitch) * L + 0.22, this.b.z + Math.cos(yaw) * Math.cos(pitch) * L);
        this.clear(terrain, 0.5); this.aim(this.b, f.x * 1.2, 0.12, f.z * 1.2); this.fov = baseFov - 6 + calm * 9; break;
      }
      case 4: {
        this.orbitYaw -= lookX; this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + lookY, -0.12, 1.4); this.dist = THREE.MathUtils.clamp(this.dist * (1 + inp.wheel * 0.0007), 3.2, 45); if (this.idle > 6) this.orbitYaw += dt * 0.06;
        this.b.copy(carPos).y += 0.6; const p = this.orbitPitch, y = this.orbitYaw; this.pos.set(this.b.x + Math.sin(y) * Math.cos(p) * this.dist, this.b.y + Math.sin(p) * this.dist, this.b.z + Math.cos(y) * Math.cos(p) * this.dist); this.inTunnel(terrain, carPos); this.clear(terrain, 0.35); this.aim(this.b, 0, 0, 0); this.fov = baseFov - 16; break;
      }
      case 3: {
        this.spotT += dt; const away = this.spot.distanceTo(carPos);
        if (this.spotT > 12 || (this.spotT > 2.5 && away > 95) || away > 260) {
          this.spotT = 0; const dir = speed < -1 ? -1 : 1, road = terrain.road, E = road.halfWidth; let ok = false;
          for (let k = 0; k < 6 && !ok; k++) { const r = Math.random, ahead = dir * (28 + Math.min(70, Math.abs(speed) * 2.4) * (0.7 + r() * 0.6)), side = (r() < 0.5 ? -1 : 1) * (E + 0.35 + r() * 0.75); road.at(s + ahead, this.rp); this.spot.set(this.rp.x + Math.cos(this.rp.h) * side, 0, this.rp.z + Math.sin(this.rp.h) * side); terrain.query(this.spot.x, this.spot.z, 0, this.info); this.spot.y = Math.max(this.info.h, this.info.waterY) + 1.15 + r() ** 2 * 2.6; ok = this.info.tunnel <= 0 && Math.abs(this.spot.y - this.rp.y) < 9; if (this.info.tunnel > 0) { this.spot.copy(carPos).add(this.b.set(0, 2.2, 7).applyQuaternion(carQ)); } }
          this.spotFov = 24 + Math.random() * 20;
        }
        this.pos.copy(this.spot); this.b.copy(carPos).y += 0.7; const D = Math.max(6, this.pos.distanceTo(this.b)); this.aim(this.b, 0, 0, 0); this.fov = THREE.MathUtils.clamp(this.spotFov * (22 / D) ** 0.45, 11, 58); break;
      }
    }
    this.init = false;
  }
  updateFree(dt: number, inp: CamInput, keys: ReadonlySet<string>, terrain: Terrain): void {
    const F = this.free; F.yaw -= inp.x * 0.0026 * (F.fov / 60); F.pitch = THREE.MathUtils.clamp(F.pitch - inp.y * 0.0026 * (F.fov / 60), -1.5, 1.5); F.fov = THREE.MathUtils.clamp(F.fov + inp.wheel * 0.02, 12, 95);
    const k = (c: string) => (keys.has(c) ? 1 : 0), v = (keys.has('ShiftLeft') ? 22 : 5) * dt; this.quat.setFromEuler(this.e.set(F.pitch, F.yaw, 0)); this.a.set(k('KeyD') - k('KeyA'), 0, k('KeyS') - k('KeyW')).multiplyScalar(v).applyQuaternion(this.quat); F.pos.add(this.a); F.pos.y += (k('KeyE') - k('KeyQ')) * v; this.pos.copy(F.pos); this.clear(terrain, 0.25); F.pos.copy(this.pos); this.fov = F.fov;
  }
  beginFree(): void { this.e.setFromQuaternion(this.quat); this.free.pos.copy(this.pos); this.free.yaw = this.e.y; this.free.pitch = this.e.x; this.free.fov = this.fov; }
  private aim(t: THREE.Vector3, dx: number, dy: number, dz: number): void { this.m.lookAt(this.pos, this.a.set(t.x + dx, t.y + dy, t.z + dz), UP); this.quat.setFromRotationMatrix(this.m); }
  /** In a tunnel the orbiting camera comes closer instead of leaving through the wall. */
  private inTunnel(t: Terrain, car: THREE.Vector3): void {
    t.query(car.x, car.z, 0, this.info); if (this.info.tunnel <= 0) return; for (let i = 0; i < 14; i++) { t.query(this.pos.x, this.pos.z, 0, this.info); if (this.info.d < t.road.halfWidth + 0.8) return; this.pos.lerp(this.b, 0.12); }
  }
  private clear(t: Terrain, h: number): void { t.query(this.pos.x, this.pos.z, 0, this.info); if (this.info.tunnel > 0 && this.info.d < t.road.halfWidth + 2) { t.road.at(this.info.s, this.rp); this.pos.y = THREE.MathUtils.clamp(this.pos.y, this.rp.y + h, this.rp.y + 4.6); return; } if (this.info.onBridge) return; const g = Math.max(this.info.h, this.info.waterY) + h; if (this.pos.y < g) this.pos.y = g; }
}
const Q1 = new THREE.Quaternion();
