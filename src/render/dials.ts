import * as THREE from 'three';
import type { Telemetry } from './screens';

/** Instruments of the Halden R6: aged ivory faces, printed once. The needles are real parts of the model. */
const W = 1024, H = 768, INK = '#1d1a16', RED = '#b3301a';
export const RPM_MAX = 8, SWEEP = 2.25; // rad either side of twelve o'clock
export const speedMax = (kmh: boolean): number => (kmh ? 320 : 200);
const F = '"Bahnschrift","DIN Alternate","Roboto Condensed","Segoe UI",sans-serif';
export class Dials {
  readonly texture: THREE.CanvasTexture; private readonly g: CanvasRenderingContext2D; private units: boolean | null = null; private last = '';
  constructor() { const c = document.createElement('canvas'); c.width = W; c.height = H; this.g = c.getContext('2d')!; const t = (this.texture = new THREE.CanvasTexture(c)); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; }
  private face(x: number, y: number, r: number, seed: number): void {
    const g = this.g, k = g.createRadialGradient(x - r * 0.15, y - r * 0.2, r * 0.1, x, y, r * 1.02); k.addColorStop(0, '#ebe1c8'); k.addColorStop(0.62, '#e2d6b9'); k.addColorStop(0.9, '#cdbd97'); k.addColorStop(1, '#a08d67');
    g.fillStyle = '#0c0b0a'; g.beginPath(); g.arc(x, y, r * 1.03, 0, 7); g.fill(); g.fillStyle = k; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    // years behind glass: foxing, a faint tide mark, hairline crazing
    let s = seed; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647); g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    for (let i = 0; i < 90; i++) { const a = R() * 6.283, d = r * Math.sqrt(R()), q = r * (0.004 + 0.03 * R() ** 4); g.fillStyle = `rgba(112,78,34,${0.05 + 0.16 * R()})`; g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, q, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(120,88,44,.13)'; g.lineWidth = r * 0.05; g.beginPath(); g.arc(x + r * 0.3, y + r * 0.45, r * 0.62, 0, 7); g.stroke(); g.lineWidth = 1; g.strokeStyle = 'rgba(70,50,25,.16)'; for (let i = 0; i < 9; i++) { let a = R() * 6.283, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; g.beginPath(); g.moveTo(px, py); a += Math.PI; for (let j = 0; j < 9; j++) { a += (R() - 0.5) * 0.9; px += Math.cos(a) * r * 0.05; py += Math.sin(a) * r * 0.05; g.lineTo(px, py); } g.stroke(); } g.restore();
  }
  private text(s: string, x: number, y: number, px: number, c = INK, w = 600): void { const g = this.g; g.font = `${w} ${px}px ${F}`; g.fillStyle = c; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y); }
  private ticks(x: number, y: number, r: number, n: number, sub: number, sweep: number, red = 1e9): void {
    const g = this.g; for (let i = 0; i <= n * sub; i++) { const major = i % sub === 0, a = -sweep + (2 * sweep * i) / (n * sub) - Math.PI / 2, L = major ? 0.13 : 0.07; g.strokeStyle = i / sub >= red ? RED : INK; g.lineWidth = r * (major ? 0.022 : 0.009); g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.95, y + Math.sin(a) * r * 0.95); g.lineTo(x + Math.cos(a) * r * (0.95 - L), y + Math.sin(a) * r * (0.95 - L)); g.stroke(); }
  }
  private print(kmh: boolean): void {
    const g = this.g; g.fillStyle = '#0c0b0a'; g.fillRect(0, 0, W, H);
    const big = (x: number, seed: number, n: number, sub: number, label: (i: number) => string, unit: string, size: number, red?: number) => { const y = 256, r = 250; this.face(x, y, r, seed); if (red) { g.strokeStyle = 'rgba(179,48,26,.85)'; g.lineWidth = r * 0.055; g.beginPath(); g.arc(x, y, r * 0.925, -SWEEP + (2 * SWEEP * red) / n - Math.PI / 2, SWEEP - Math.PI / 2); g.stroke(); } this.ticks(x, y, r, n, sub, SWEEP, red); for (let i = 0; i <= n; i++) { const s = label(i); if (!s) continue; const a = -SWEEP + (2 * SWEEP * i) / n - Math.PI / 2; this.text(s, x + Math.cos(a) * r * 0.68, y + Math.sin(a) * r * 0.68, size, red && i >= red ? RED : INK); } this.text(unit, x, y + r * 0.36, 23, '#5a4c36', 500); };
    big(256, 7, RPM_MAX, 5, i => String(i), 'r/min ×1000', 60, 7.4); this.text('HALDEN', 256, 180, 22, '#5a4c36', 500);
    const top = speedMax(kmh), st = kmh ? 20 : 10, n = top / st; big(768, 19, n, 2, i => (i % 2 ? '' : String(i * st)), kmh ? 'km/h' : 'mph', 40); this.text('R6', 768, 180, 24, RED, 700);
    const small = (x: number, seed: number, name: string, a: string, b: string, red: number) => { const y = 640, r = 122; this.face(x, y, r, seed); if (red) { g.strokeStyle = 'rgba(179,48,26,.85)'; g.lineWidth = r * 0.08; g.beginPath(); const e = (v: number) => -1.9 + 3.8 * v - Math.PI / 2; if (red > 0) g.arc(x, y, r * 0.9, e(red), e(1)); else g.arc(x, y, r * 0.9, e(0), e(-red)); g.stroke(); } this.ticks(x, y, r, 4, 2, 1.9); this.text(a, x - r * 0.55, y + r * 0.42, 30); this.text(b, x + r * 0.52, y + r * 0.42, 30); this.text(name, x, y + r * 0.72, 24, '#5a4c36', 600); };
    small(128, 31, 'FUEL', 'E', 'F', -0.12); small(384, 47, 'OIL °C', '40', '160', 0.85); small(640, 59, 'WATER', '50', '130', 0.82);
  }
  update(t: Telemetry): void {
    const p = t.petrol; if (!p) return; let dirty = false; if (this.units !== t.kmh) { this.units = t.kmh; this.print(t.kmh); this.last = ''; dirty = true; }
    const key = `${p.gear}|${p.sport}|${t.autodrive}|${t.lights}|${Math.floor(t.tripKm * 10)}|${Math.floor(t.level * 20)}|${t.clock}`;
    if (key !== this.last) { this.last = key; dirty = true; const g = this.g, x = 880; g.fillStyle = '#120d08'; g.fillRect(790, 526, 180, 232); this.text(p.gear, x, 604, 126, '#ffb060', 500); this.text(t.autodrive ? 'AUTO' : p.sport ? 'SPORT' : 'TOUR', x, 684, 34, t.autodrive ? '#8fd6c4' : '#e0914a', 600); this.text((t.kmh ? t.tripKm : t.tripKm * 0.621371).toFixed(1), x, 728, 32, t.level < 0.12 ? '#ff6a3a' : '#b98a5c', 500); }
    if (dirty) this.texture.needsUpdate = true;
  }
}
