import { describe, expect, it } from 'vitest';
import { PLANET_IDS, type WorldParams } from '../src/config/planets';
import { newRoadPoint, Road, DS } from '../src/world/road';
import { newInfo, Terrain } from '../src/world/terrain';
import { newSample } from '../src/physics/surface';

const P = (o: Partial<WorldParams> = {}): WorldParams => ({ seed: 1234, planet: 'earth', biome: 'auto', roadWidth: 7.4, curviness: 1, hilliness: 1, density: 1, ...o });

describe('road', () => {
  it('is deterministic, continuous and within limits for 60 km', () => {
    const a = new Road(P()), b = new Road(P());
    const p = newRoadPoint(), q = newRoadPoint();
    let prev = { ...a.node(-2000, p) }, maxK = 0, maxG = 0, maxDk = 0, turn = 0;
    for (let i = -1999; i < 30000; i++) {
      a.node(i, p);
      const step = Math.hypot(p.x - prev.x, p.z - prev.z);
      expect(step).toBeCloseTo(DS, 1);
      expect(p.z).toBeLessThan(prev.z);
      maxK = Math.max(maxK, Math.abs(p.k)); maxG = Math.max(maxG, Math.abs(p.g)); maxDk = Math.max(maxDk, Math.abs(p.k - prev.k));
      turn += Math.abs(p.k) * DS;
      prev = { ...p };
    }
    b.node(29999, q); a.node(29999, p);
    expect(q).toEqual(p);
    console.log({ minRadius: 1 / maxK, maxGrade: maxG, maxDk, degPerKm: (turn * 57.3) / 64 });
    expect(maxK).toBeLessThan(1 / 45); expect(maxG).toBeLessThan(0.08); expect(maxDk).toBeLessThan(0.0021);
  });
  it('regenerates pruned blocks identically', () => {
    const r = new Road(P({ seed: 5 })), p = newRoadPoint();
    const before = { ...r.node(4000, p) };
    r.node(20000, p); r.prune(40000, 3000);
    expect(r.blockCount).toBeLessThan(20);
    expect({ ...r.node(4000, p) }).toEqual(before);
  });
  it('projects points back onto the road', () => {
    const r = new Road(P({ curviness: 2 })), p = newRoadPoint(), o = newRoadPoint();
    for (let s = -3000; s < 20000; s += 37.3) for (const d of [-9, 0, 4.2, 18]) {
      r.at(s, p);
      r.nearest(p.x + Math.cos(p.h) * d, p.z + Math.sin(p.h) * d, 100, o);
      expect(Math.abs(o.s - s)).toBeLessThan(0.1); expect(Math.abs(o.d - d)).toBeLessThan(0.05);
    }
  });
});

describe('terrain', () => {
  it('meets the road everywhere, on every planet', () => {
    for (const planet of PLANET_IDS) {
      const t = new Terrain(P({ planet })), p = newRoadPoint(), i = newInfo(), g = newSample();
      let worst = 0, cover = -99, kinds = new Set<string>();
      for (let s = 0; s < 16000; s += 23) {
        t.road.at(s, p);
        for (const f of t.features(p.z)) kinds.add(f.type);
        for (const d of [-5.4, -2, 0, 2, 5.4]) {
          const x = p.x + Math.cos(p.h) * d, z = p.z + Math.sin(p.h) * d;
          t.sample(x, z, p.y, g);
          worst = Math.max(worst, Math.abs(g.y - (p.y - d * Math.tan(p.bank))));
          t.query(x, z, 4, i);
          if (i.tunnel === 0) cover = Math.max(cover, i.h - g.y);
        }
      }
      console.log(planet, 'road error', worst.toFixed(3), 'terrain above road', cover.toFixed(3), [...kinds].join());
      expect(worst).toBeLessThan(0.05);
      expect(cover).toBeLessThan(-0.1);
    }
  });
  it('is continuous: no cliffs from nearest-point jumps near the road', () => {
    const t = new Terrain(P({ curviness: 2 })), i = newInfo(), p = newRoadPoint();
    let worst = 0;
    for (let s = 0; s < 9000; s += 61) {
      t.road.at(s, p);
      if (t.features(p.z).some(f => f.type !== 'lake' && Math.abs(f.s0 + f.len - s) < f.len + 120)) continue;
      let prev = NaN;
      for (let d = -200; d < 200; d += 1) {
        const h = t.query(p.x + Math.cos(p.h) * d, p.z + Math.sin(p.h) * d, 0, i).h;
        if (!Number.isNaN(prev)) worst = Math.max(worst, Math.abs(h - prev));
        prev = h;
      }
    }
    console.log('steepest 1 m step', worst.toFixed(2));
    expect(worst).toBeLessThan(3);
  });
});
