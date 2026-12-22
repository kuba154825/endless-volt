export type SurfaceType = 'dry' | 'wet' | 'snow' | 'ice' | 'gravel' | 'grass' | 'regolith';

export interface SurfaceProps {
  grip: number;
  /** added to the base rolling resistance coefficient */
  crr: number;
  /** slip at which the tyre peaks, relative to dry asphalt; loose surfaces are progressive */
  peak: number;
  roughness: number; // metres of high-frequency texture
}

export const SURFACES: Record<SurfaceType, SurfaceProps> = {
  dry: { grip: 1.05, crr: 0, peak: 1, roughness: 0.0006 },
  wet: { grip: 0.74, crr: 0.0025, peak: 1.1, roughness: 0.0006 },
  snow: { grip: 0.42, crr: 0.009, peak: 1.8, roughness: 0.003 },
  ice: { grip: 0.2, crr: 0.001, peak: 1.3, roughness: 0.001 },
  gravel: { grip: 0.72, crr: 0.008, peak: 1.7, roughness: 0.006 },
  grass: { grip: 0.62, crr: 0.022, peak: 1.6, roughness: 0.012 },
  regolith: { grip: 0.8, crr: 0.012, peak: 1.7, roughness: 0.008 },
};

export interface GroundSample {
  y: number;
  nx: number; ny: number; nz: number;
  grip: number;
  crr: number;
  peak: number;
  roughness: number;
  type: SurfaceType;
}

export interface Ground {
  /** Fills `out` with the surface under world point (x, z). `yHint` disambiguates bridges. */
  sample(x: number, z: number, yHint: number, out: GroundSample): void;
}

export const newSample = (): GroundSample => ({ y: 0, nx: 0, ny: 1, nz: 0, grip: 1, crr: 0, peak: 1, roughness: 0, type: 'dry' });

export function setSurface(o: GroundSample, a: SurfaceProps, type: SurfaceType): void {
  o.grip = a.grip; o.crr = a.crr; o.peak = a.peak; o.roughness = a.roughness; o.type = type;
}

/** Infinite plane, optionally sloped along -Z; used by the tests. */
export class PlaneGround implements Ground {
  constructor(public type: SurfaceType = 'dry', public grade = 0) {}
  sample(_x: number, z: number, _y: number, o: GroundSample): void {
    const s = this.grade;
    o.y = -z * s;
    const l = Math.hypot(1, s);
    o.nx = 0; o.ny = 1 / l; o.nz = s / l;
    setSurface(o, SURFACES[this.type], this.type);
  }
}
