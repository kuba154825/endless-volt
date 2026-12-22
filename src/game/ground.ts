import { SURFACES, type Ground, type GroundSample, type SurfaceProps, type SurfaceType } from '../physics/surface';
import type { Terrain } from '../world/terrain';
import type { Climate } from './climate';

/** Bridges the world and the tyres: which surface, how wet, how much snow. */
export class GameGround implements Ground {
  terrain!: Terrain; tunnelAt: (s: number) => number = () => 0;
  s = 0; d = 0; onRoad = true;
  constructor(private readonly climate: Climate) {}
  private readonly mix: SurfaceProps = { grip: 1, crr: 0, peak: 1, roughness: 0 };
  private blend(b: SurfaceProps, t: number): void { const m = this.mix; m.grip += (b.grip - m.grip) * t; m.crr += (b.crr - m.crr) * t; m.peak += (b.peak - m.peak) * t; m.roughness += (b.roughness - m.roughness) * t; }
  sample(x: number, z: number, yHint: number, o: GroundSample): void {
    const r = this.terrain.sample(x, z, yHint, o), E = this.terrain.road.halfWidth, a = Math.abs(r.d), c = this.climate, m = this.mix;
    this.s = r.s; this.d = r.d;
    const dry = 1 - this.tunnelAt(r.s), wet = c.wet * dry, snow = c.snowCover * dry; let type: SurfaceType = 'dry';
    Object.assign(m, SURFACES.dry);
    const off = a > E + 0.1; this.onRoad = !off;
    if (off) { type = a < E + 1.4 ? 'gravel' : c.planet.offroad; this.blend(SURFACES[type], 1); if (type === 'grass') { m.grip -= 0.14 * wet; m.crr += 0.012 * wet; } }
    else if (c.planet.offroad === 'regolith') this.blend(SURFACES.regolith, 0.25);
    if (!off && wet > 0.02) { this.blend(SURFACES.wet, wet); type = wet > 0.4 ? 'wet' : type; if (c.tempC < -1) { this.blend(SURFACES.ice, wet * 0.6); if (wet > 0.4) type = 'ice'; } }
    if (snow > 0.02) { const track = off ? 1 : 0.8; this.blend(SURFACES.snow, Math.min(1, snow * 1.25) * track); if (snow > 0.35) type = 'snow'; }
    o.grip = m.grip; o.crr = m.crr; o.peak = m.peak; o.roughness = m.roughness; o.type = type;
  }
}
