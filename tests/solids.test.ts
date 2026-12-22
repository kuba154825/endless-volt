import { expect, it } from 'vitest';
import { PLANET_IDS } from '../src/config/planets';
import { Builder, ROAD_NODES, SCATTER } from '../src/world/build';
import { INST, KINDS, SOLID } from '../src/world/kinds';
import { newRoadPoint } from '../src/world/road';

it('keeps every solid object clear of both lanes', () => {
  const p = newRoadPoint(), bad = new Set<string>(); let n = 0;
  for (const planet of PLANET_IDS) for (const seed of [11, 4242]) {
    const b = new Builder({ seed, planet, biome: 'auto', roadWidth: 7.4, curviness: 1.3, hilliness: 1, density: 1 }), E = b.t.road.halfWidth;
    const check = (d: Float32Array, ox: number, oz: number) => { for (let i = 0; i < d.length; i += INST) { const kind = KINDS[d[i + 7]!]!, r = SOLID[kind]; if (!r) continue; n++; const dist = b.t.road.nearest(ox + d[i]!, oz + d[i + 2]!, 60, p); if (dist - r * d[i + 3]! < E - 0.4) bad.add(`${planet} ${kind} at s=${p.s.toFixed(0)} edge ${(dist - r * d[i + 3]!).toFixed(1)} m from centre`); } };
    for (let i = 0; i < 14 * 1000 / 2; i += ROAD_NODES) { const r = b.road(i); check(r.inst, r.ox, r.oz); if (i % (ROAD_NODES * 8) === 0) { const x = Math.floor(r.ox / SCATTER) * SCATTER, z = Math.floor(r.oz / SCATTER) * SCATTER; check(b.scatter(x, z), x, z); } }
  }
  console.log(n, 'solids checked,', bad.size, 'in the way', [...bad].slice(0, 12)); expect([...bad]).toEqual([]);
});
