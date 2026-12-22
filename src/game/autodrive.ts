import type { Controls } from '../physics/vehicle';
import type { Drivetrain } from '../physics/drivetrain';
import type { Vehicle } from '../physics/vehicle';
import { newRoadPoint, type Road } from '../world/road';

/** Lane following with preview: smooth pure-pursuit steering, curve-aware speed, natural use of regen. */
export class Autodrive {
  on = false;
  cruise = 88 / 3.6;
  private steer = 0; private pedal = 0;
  private readonly p = newRoadPoint(); private readonly q = newRoadPoint();
  target = 0;
  engage(steer: number): void { this.on = true; this.steer = steer; this.pedal = 0; }
  /** grip: usable friction, gap: distance to a slower car ahead and its speed. */
  drive(v: Vehicle<Drivetrain>, road: Road, s: number, d: number, laneOffset: number, grip: number, g: number, gap: number, gapSpeed: number, c: Controls, dt: number): void {
    const speed = Math.max(0, v.speed);
    // comfortable lateral acceleration, limited by the surface
    const lat = Math.min(3.1, 0.42 * grip * g), dec = Math.min(1.5, 0.3 * grip * g);
    let want = Math.min(this.cruise, Math.max(8, Math.sqrt(grip * g) * 10.5));
    const horizon = 40 + (speed * speed) / (2 * dec) * 1.2;
    for (let a = 0; a < horizon; a += 8) { const k = Math.abs(road.at(s + a, this.q).k); if (k > 1e-4) { const vk = Math.sqrt(lat / k); want = Math.min(want, Math.sqrt(vk * vk + 2 * dec * a)); } }
    if (gap < 120) want = Math.min(want, Math.max(0, gapSpeed + (gap - 12 - speed * 1.6) * 0.25));
    this.target = want;
    const look = 5 + speed * 0.62; road.at(s + look, this.p);
    const tx = this.p.x + Math.cos(this.p.h) * laneOffset, tz = this.p.z + Math.sin(this.p.h) * laneOffset;
    const q = v.orientation; // heading of the car
    const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    const dx = tx - v.position.x, dz = tz - v.position.z, L2 = dx * dx + dz * dz;
    const side = dx * -fz + dz * fx; // + = to the right
    const kappa = (2 * side) / Math.max(1, L2);
    const wheel = Math.atan(kappa * v.chassis.wheelbase * (1 + 0.0022 * speed * speed)) + (laneOffset - d) * 0.0012;
    const latMax = 0.92 * grip * g, lock = Math.min(0.6, Math.atan((v.chassis.wheelbase * latMax) / Math.max(1, speed * speed)) + 0.055);
    const st = Math.max(-1, Math.min(1, wheel / lock));
    this.steer += (st - this.steer) * Math.min(1, dt * 7);
    c.steer = this.steer;
    const e = want - speed; const ff = e > -0.8 ? 0.10 + (speed / 60) ** 2 * 0.32 : 0;
    const pd = Math.max(-1, Math.min(0.62, e * 0.16 + (e > -0.8 ? ff + Math.max(-0.08, road.at(s + 10, this.q).g * 1.7) : 0)));
    this.pedal += Math.max(-dt * 1.6, Math.min(dt * 0.75, pd - this.pedal));
    c.throttle = Math.max(0, this.pedal); c.brake = Math.max(0, -this.pedal - 0.06) * 0.5; c.gear = 1;
  }
}
