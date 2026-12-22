import * as THREE from 'three';

/** Rim of the steering wheel in its own plane, matching the modelled ring (full circle or flat-bottomed). */
const R = 0.178;
let round = false;
function rim(a: number, o: THREE.Vector2): THREE.Vector2 {
  const x = Math.cos(a) * R, y = Math.sin(a) * R; return o.set(x, !round && y < -0.14 ? -0.14 - (-y - 0.14) * 0.25 : y);
}
const clamp = THREE.MathUtils.clamp, ease = (t: number) => t * t * (3 - 2 * t);
/** hand: grip = angle on the wheel, seen = angle in the driver's view (counter-clockwise, 0 = 3 o'clock) */
interface Hand { side: 1 | -1; home: number; grip: number; seen: number; from: number; to: number; t: number; mesh: THREE.Object3D; fore: THREE.Object3D; upper: THREE.Object3D; shoulder: THREE.Vector3; wrist: THREE.Vector3 }
const WRIST = new THREE.Vector3(0.0548, -0.016, 0.112), FORE = 0.27, UPPER = 0.3;
/** How far a hand may travel from home before it lets go: over the top (arm crosses) and down towards the lap. */
const OVER = 1.62, UNDER = 1.25;

/** Gloved hands that hold the rim, travel with it, cross over in turns and re-grip one at a time. */
export class Driver {
  readonly group = new THREE.Group();
  private readonly hands: Hand[] = [];
  private prev = 0; private calm = 0;
  private readonly p = new THREE.Vector2(); private readonly q = new THREE.Vector2(); private readonly v = new THREE.Vector3(); private readonly e = new THREE.Vector3(); private readonly d = new THREE.Vector3(); private readonly n = new THREE.Vector3(); private readonly x = new THREE.Vector3(); private readonly y = new THREE.Vector3(); private readonly z = new THREE.Vector3(); private readonly qa = new THREE.Quaternion(); private readonly qb = new THREE.Quaternion();
  /** wheel hub at rest: position and orientation in car space */
  constructor(root: THREE.Object3D, private readonly hub: THREE.Vector3, private readonly tilt: THREE.Quaternion, material: (name: string) => THREE.Material, roundWheel = false) {
    round = roundWheel;
    root.updateMatrixWorld(true); const get = (n: string): THREE.Object3D => { const o = root.getObjectByName(n)!; o.traverse(c => { if (c instanceof THREE.Mesh) { c.material = material((c.material as THREE.Material).name); c.castShadow = c.receiveShadow = true; c.frustumCulled = false; } }); return o; };
    const fore = get('arm_fore'), upper = get('arm_upper');
    for (const side of [1, -1] as const) {
      const home = side > 0 ? 0.42 : Math.PI - 0.42, f = side > 0 ? fore : fore.clone(), u = side > 0 ? upper : upper.clone();
      const h: Hand = { side, home, grip: home, seen: home, from: 0, to: 0, t: 1, mesh: get(side > 0 ? 'hand_R' : 'hand_L'), fore: f, upper: u, shoulder: new THREE.Vector3(hub.x + side * 0.215, 0.80, 0.30), wrist: new THREE.Vector3() };
      this.group.add(h.mesh, f, u); this.hands.push(h);
    }
  }
  /** wheel: rotation of the steering wheel, + = clockwise (right turn). */
  update(wheel: number, dt: number): void {
    const rate = dt > 0 ? (wheel - this.prev) / dt : 0; this.prev = wheel; this.calm = Math.abs(rate) < 0.25 && Math.abs(wheel) < 0.35 ? this.calm + dt : 0;
    let busy = this.hands.some(h => h.t < 1);
    for (const h of this.hands) {
      const off = h.t < 1 ? 0 : (h.grip - wheel - h.home) * h.side; // + = up and over the top
      // only a hand that never let go may be carried over the top; after a re-grip it stays on its own side
      const own = Math.abs(h.grip - h.home) < 0.4, far = off > (own ? OVER : 0.7) || off < -(own ? UNDER : 0.75), tidy = this.calm > 0.7 && Math.abs(off) > 0.16;
      if (h.t >= 1 && (far || tidy) && !(busy && Math.abs(off) < 2.6)) {
        // land a little ahead of the movement so that the next stretch is comfortable
        const lead = tidy ? 0 : -Math.sign(off) * 0.35; h.from = h.grip - wheel; h.to = h.home + lead * h.side; h.t = 0; busy = true;
      }
      if (h.t < 1) { h.t = Math.min(1, h.t + dt / (this.calm > 0.5 ? 0.42 : 0.24)); h.seen = h.from + (h.to - h.from) * ease(h.t); h.grip = h.seen + wheel; } else h.seen = h.grip - wheel;
      this.pose(h, wheel, Math.sin(Math.min(1, h.t) * Math.PI) * (h.t < 1 ? 0.052 : 0));
    }
  }
  private pose(h: Hand, wheel: number, lift: number): void {
    const { p, q, v, e, d, n, x, y, z } = this, s = h.side, a = h.seen + wheel;
    // point and direction of the rim, taken on the real wheel shape and turned back into view
    rim(a - 0.02, p); rim(a + 0.02, q); const c = Math.cos(-wheel), k = Math.sin(-wheel), tx = q.x - p.x, ty = q.y - p.y; rim(a, p);
    const px = p.x * c - p.y * k, py = p.x * k + p.y * c; const ang = Math.atan2(tx * k + ty * c, tx * c - ty * k) - (s > 0 ? Math.PI / 2 : -Math.PI / 2);
    this.qa.setFromAxisAngle(Z, ang); v.set(px, py, lift);
    // elbow: hangs down and slightly out from the line shoulder to hand
    const hand = e.copy(v).applyQuaternion(this.tilt).add(this.hub); n.set(s * WRIST.x, WRIST.y, WRIST.z).applyQuaternion(this.qa).applyQuaternion(this.tilt).add(hand);
    const S = d.copy(h.shoulder), reach = n.distanceTo(S), max = (FORE + UPPER) * 0.985; if (reach > max) S.lerp(n, 1 - max / reach); // the driver leans in
    this.elbow(S, n, s, z);
    // turn the wrist towards the elbow: this is what lets the arm cross the wheel naturally
    x.set(s, 0, 0).applyQuaternion(this.qa).applyQuaternion(this.tilt); y.set(0, 1, 0).applyQuaternion(this.qa).applyQuaternion(this.tilt); const to = this.w.subVectors(z, hand).normalize(), back = this.b.set(0, 0, 1).applyQuaternion(this.tilt);
    const yaw = clamp(Math.atan2(to.dot(y), Math.max(0.05, to.dot(back))) * 0.62, -0.62, 0.45), roll = clamp((Math.atan2(to.dot(x), Math.max(0.05, to.dot(back))) - 0.42) * 0.45, -0.42, 0.30);
    this.qb.setFromAxisAngle(this.w.set(s, 0, 0), -yaw * s).premultiply(this.qc.setFromAxisAngle(Y, roll * s)); 
    h.mesh.quaternion.copy(this.tilt).multiply(this.qa).multiply(this.qb); h.mesh.position.copy(hand);
    h.wrist.set(s * WRIST.x, WRIST.y, WRIST.z).applyQuaternion(h.mesh.quaternion).add(hand);
    S.copy(h.shoulder); const r2 = h.wrist.distanceTo(S); if (r2 > max) S.lerp(h.wrist, 1 - max / r2); this.elbow(S, h.wrist, s, z);
    this.bone(h.fore, this.w.copy(h.wrist).lerp(z, -0.06), z); this.bone(h.upper, z, S);
  }
  private elbow(S: THREE.Vector3, W: THREE.Vector3, s: number, out: THREE.Vector3): void {
    const D = clamp(W.distanceTo(S), 0.12, (FORE + UPPER) * 0.999), a = (UPPER * UPPER - FORE * FORE + D * D) / (2 * D), h = Math.sqrt(Math.max(0, UPPER * UPPER - a * a)); const dir = this.b.subVectors(W, S).normalize(), pole = this.w.set(s * 0.55, -1, 0.1); pole.addScaledVector(dir, -pole.dot(dir)).normalize(); out.copy(S).addScaledVector(dir, a).addScaledVector(pole, h);
  }
  /** Lay a sleeve (modelled along local +Z in glTF space) from a to b. */
  private bone(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void { o.position.copy(a); o.quaternion.setFromUnitVectors(Z, this.b.subVectors(b, a).normalize()); }
  private readonly w = new THREE.Vector3(); private readonly b = new THREE.Vector3(); private readonly qc = new THREE.Quaternion();
}
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
