import type { WorldParams } from '../config/planets';
import { Builder } from './build';

export type Job =
  | { k: 'init'; params: WorldParams; gen: number }
  | { k: 'tile'; id: number; x: number; z: number; size: number }
  | { k: 'road'; id: number; i: number }
  | { k: 'scatter'; id: number; x: number; z: number }
  | { k: 'under'; id: number; x: number; z: number }
  | { k: 'grass'; id: number; x: number; z: number };

let b: Builder | null = null, gen = 0, jobs = 0;
const ctx = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage(m: unknown, t: Transferable[]): void };
function buffers(o: unknown, out: Set<ArrayBuffer>): void {
  if (ArrayBuffer.isView(o)) out.add(o.buffer as ArrayBuffer);
  else if (o && typeof o === 'object') for (const v of Object.values(o)) buffers(v, out);
}
ctx.onmessage = (e: MessageEvent<Job>) => {
  const m = e.data;
  if (m.k === 'init') { b = new Builder(m.params); gen = m.gen; return; }
  if (!b) return;
  let data: unknown;
  if (m.k === 'tile') data = b.tile(m.x, m.z, m.size);
  else if (m.k === 'road') data = b.road(m.i);
  else if (m.k === 'scatter') data = b.scatter(m.x, m.z);
  else if (m.k === 'under') data = b.under(m.x, m.z);
  else data = b.grass(m.x, m.z);
  if (++jobs % 200 === 0) {
    const z = m.k === 'road' ? m.i * 2 : -m.z;
    const s = m.k === 'road' ? z : b.t.road.indexAtZ(m.z) * 2;
    b.t.road.prune(s, 12000);
  }
  const t = new Set<ArrayBuffer>();
  buffers(data, t);
  ctx.postMessage({ id: m.id, gen, data }, [...t]);
};
