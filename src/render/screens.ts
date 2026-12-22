import * as THREE from 'three';
import { REGEN_MODES } from '../config/vehicle';
import { Dials } from './dials';

export interface Telemetry {
  speed: number; kmh: boolean; power: number; regen: number; soc: number; rangeKm: number; ambientC: number; packC: number; motorC: number;
  gear: string; tripKm: number; tripKwh: number; tripTime: number; regenMode: string; autodrive: boolean; limp: boolean; empty: boolean;
  graph: Float32Array; graphHead: number; planet: string; clock: string; weather: string; wiper: string; lights: boolean; heading: number; gravity: number;
  volts: number; amps: number; torque: number; cruise: number; track: string;
  /** charge or fuel, 0..1 */
  level: number;
  petrol: { gear: string; rpm: number; litres: number; oilC: number; waterC: number; boost: number; sport: boolean; perKm: number } | null;
  /** road ahead in the car's frame: right, forward pairs, metres */
  road: Float32Array;
}
const FG = '#eef3f4', DIM = '#7f8d92', ACC = '#6fd6c8', REG = '#8fe08a', WARN = '#ffb35c', BG = '#04070a';
const FONT = '"Segoe UI Variable Display","Segoe UI",Inter,system-ui,sans-serif';

/** Live canvas textures for the driver display and the centre screen. */
export class Screens {
  readonly driver: THREE.CanvasTexture; readonly center: THREE.CanvasTexture;
  readonly dials = new Dials();
  private readonly d: CanvasRenderingContext2D; private readonly c: CanvasRenderingContext2D;
  private tick = 0;
  constructor() {
    const mk = (w: number, h: number) => { const e = document.createElement('canvas'); e.width = w; e.height = h; return e.getContext('2d')!; };
    this.d = mk(1024, 356); this.c = mk(1024, 602);
    const tex = (x: CanvasRenderingContext2D) => { const t = new THREE.CanvasTexture(x.canvas); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
    this.driver = tex(this.d); this.center = tex(this.c);
  }
  update(t: Telemetry): void {
    if (t.petrol) { this.dials.update(t); if (this.tick++ % 3 === 0) { this.drawPetrol(t, t.petrol); this.center.needsUpdate = true; } return; }
    // alternate the uploads: one canvas per call
    if (this.tick++ % 2 === 0) { this.drawDriver(t); this.driver.needsUpdate = true; } else { this.drawCenter(t); this.center.needsUpdate = true; }
  }
  private text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = FG, align: CanvasTextAlign = 'left', weight = 400): void {
    g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y);
  }
  private battery(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, soc: number): void {
    g.strokeStyle = DIM; g.lineWidth = 2; g.beginPath(); g.roundRect(x, y, w, h, 6); g.stroke(); g.fillStyle = DIM; g.fillRect(x + w + 2, y + h * 0.3, 4, h * 0.4);
    g.fillStyle = soc < 0.1 ? WARN : ACC; g.beginPath(); g.roundRect(x + 4, y + 4, Math.max(3, (w - 8) * soc), h - 8, 3); g.fill();
  }
  private drawDriver(t: Telemetry): void {
    const g = this.d, W = 1024, H = 356, cx = W / 2;
    g.fillStyle = BG; g.fillRect(0, 0, W, H);
    // power arc: left half regen, right half drive
    const R = 232, cy = 300, a0 = Math.PI * 1.13, a1 = Math.PI * 1.87, zero = Math.PI * 1.36;
    g.lineCap = 'round'; g.lineWidth = 13; g.strokeStyle = '#142027'; g.beginPath(); g.arc(cx, cy, R, a0, a1); g.stroke();
    const p = Math.max(-1, Math.min(1, t.power >= 0 ? t.power / 220 : t.power / 70));
    if (Math.abs(p) > 0.004) { const e = p > 0 ? zero + (a1 - zero) * Math.sqrt(p) : zero - (zero - a0) * Math.sqrt(-p); g.strokeStyle = p > 0 ? ACC : REG; g.beginPath(); if (p > 0) g.arc(cx, cy, R, zero, e); else g.arc(cx, cy, R, e, zero); g.stroke(); }
    g.strokeStyle = FG; g.lineWidth = 3; g.beginPath(); g.moveTo(cx + Math.cos(zero) * (R - 15), cy + Math.sin(zero) * (R - 15)); g.lineTo(cx + Math.cos(zero) * (R + 15), cy + Math.sin(zero) * (R + 15)); g.stroke();
    const v = Math.abs(t.speed) * (t.kmh ? 3.6 : 2.23694);
    this.text(g, String(Math.round(v)), cx, 244, 148, FG, 'center', 300); this.text(g, t.kmh ? 'km/h' : 'mph', cx, 284, 25, DIM, 'center');
    this.text(g, `${Math.round(t.power)} kW`, cx, 330, 27, t.power < -0.5 ? REG : FG, 'center', 500);
    // left block
    this.text(g, t.gear, 74, 122, 82, FG, 'center', 500); this.text(g, t.regenMode, 132, 92, 25, DIM); this.text(g, 'regen', 132, 120, 21, '#56646a');
    if (t.autodrive) { g.fillStyle = '#123a3a'; g.beginPath(); g.roundRect(34, 158, 192, 44, 22); g.fill(); this.text(g, `AUTO ${t.cruise}`, 130, 189, 25, ACC, 'center', 600); }
    this.text(g, `${Math.round(t.ambientC)}°C`, 36, 256, 30, FG); this.text(g, t.clock, 36, 300, 30, DIM);
    if (t.lights) this.text(g, '◐', 160, 256, 30, ACC); if (t.wiper !== 'off') this.text(g, 'wipe', 160, 298, 20, DIM);
    // right block
    this.text(g, `${(t.soc * 100).toFixed(t.soc < 0.1 ? 1 : 0)}%`, W - 36, 110, 62, t.soc < 0.1 ? WARN : FG, 'right', 400); this.battery(g, W - 176, 130, 132, 32, t.soc);
    const rng = t.kmh ? t.rangeKm : t.rangeKm * 0.621371; this.text(g, `${Math.round(rng)} ${t.kmh ? 'km' : 'mi'}`, W - 36, 224, 40, FG, 'right', 400); this.text(g, 'range', W - 36, 254, 21, '#56646a', 'right');
    this.text(g, `${t.tripKm > 0.1 ? ((t.tripKwh / t.tripKm) * 100).toFixed(1) : '–'} kWh/100`, W - 36, 304, 26, DIM, 'right');
    if (t.empty || t.limp) { g.fillStyle = 'rgba(40,22,4,.92)'; g.beginPath(); g.roundRect(cx - 190, 14, 380, 46, 23); g.fill(); this.text(g, t.empty ? 'Battery empty · press R' : 'Reduced power', cx, 46, 26, WARN, 'center', 500); }
  }
  /** Centre screen of the petrol car: the road ahead on warm paper tones, and what the engine is doing. */
  private drawPetrol(t: Telemetry, p: NonNullable<Telemetry['petrol']>): void {
    const g = this.c, W = 1024, H = 602, A = '#ffae5e', C = '#f3e7d0', M = '#9c8a70'; g.fillStyle = '#14100c'; g.fillRect(0, 0, W, H);
    g.save(); g.beginPath(); g.rect(0, 0, 590, H); g.clip(); const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#1c1a15'); bg.addColorStop(1, '#2a2419'); g.fillStyle = bg; g.fillRect(0, 0, 590, H); g.strokeStyle = 'rgba(243,231,208,.05)'; g.lineWidth = 2; for (let i = 1; i < 7; i++) { g.beginPath(); g.arc(295, 500, i * 95, 0, 7); g.stroke(); }
    const R = t.road, k = 0.74; for (const [w, c] of [[30, '#080706'], [20, '#54483a'], [5, A]] as const) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); for (let i = 0; i < R.length; i += 2) { const x = 295 + R[i]! * k, y = 500 - R[i + 1]! * k; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); }
    g.fillStyle = C; g.beginPath(); g.moveTo(295, 474); g.lineTo(313, 520); g.lineTo(295, 508); g.lineTo(277, 520); g.closePath(); g.fill(); g.restore();
    this.text(g, t.track || t.planet, 28, 50, 30, C, 'left', 600); this.text(g, `${t.weather}, ${Math.round(t.ambientC)}°C`, 28, 82, 22, M); this.text(g, t.clock, W - 30, 56, 44, C, 'right', 300);
    const row = (y: number, label: string, v: string, u: string) => { this.text(g, label, 624, y - 40, 21, M); this.text(g, v, 624, y + 6, 46, C, 'left', 400); const w = g.measureText(v).width; this.text(g, u, 634 + w, y + 6, 23, M); }; const rng = t.kmh ? t.rangeKm : t.rangeKm * 0.621371;
    row(158, 'Range', String(Math.round(rng)), t.kmh ? 'km' : 'mi'); row(262, 'Average', p.perKm > 0 ? (t.kmh ? p.perKm : 235.215 / p.perKm).toFixed(1) : '–', t.kmh ? 'L/100 km' : 'mpg'); row(366, 'Trip', (t.kmh ? t.tripKm : t.tripKm * 0.621371).toFixed(1), t.kmh ? 'km' : 'mi');
    this.text(g, 'Boost', 624, 440, 21, M); g.fillStyle = '#332a20'; g.fillRect(624, 456, 370, 18); g.fillStyle = A; g.fillRect(624, 456, 370 * Math.min(1, p.boost / 1.2), 18); this.text(g, `${p.boost.toFixed(1)} bar`, W - 30, 440, 23, C, 'right');
    const b = (x: number, s: string, on: boolean) => { g.fillStyle = on ? A : '#2b241b'; g.fillRect(x, 508, 178, 58); this.text(g, s, x + 89, 547, 26, on ? '#1a120a' : M, 'center', 600); }; b(624, 'Tour', !p.sport); b(816, 'Sport', p.sport);
  }
  private drawCenter(t: Telemetry): void {
    const g = this.c, W = 1024, H = 602;
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#071016'); bg.addColorStop(1, '#04080b'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    this.text(g, t.planet, 40, 58, 34, FG, 'left', 500); this.text(g, `${t.weather}  ·  ${Math.round(t.ambientC)}°C  ·  ${t.gravity.toFixed(2)} m/s²`, 40, 92, 23, DIM); this.text(g, t.clock, W - 40, 62, 38, FG, 'right', 300);
    const card = (x: number, y: number, w: number, h: number, title: string) => { g.fillStyle = 'rgba(255,255,255,.045)'; g.beginPath(); g.roundRect(x, y, w, h, 18); g.fill(); this.text(g, title, x + 22, y + 34, 20, DIM); };
    // consumption graph
    card(30, 118, 610, 262, 'Consumption  kWh/100 km'); const N = t.graph.length, gx = 54, gy = 350, gw = 562, gh = 172;
    g.strokeStyle = 'rgba(255,255,255,.09)'; g.lineWidth = 1; for (let i = 0; i <= 4; i++) { const y = gy - (gh * i) / 4; g.beginPath(); g.moveTo(gx, y); g.lineTo(gx + gw, y); g.stroke(); this.text(g, String(i * 15 - 15), gx + gw - 2, y - 4, 15, '#47555b', 'right'); }
    const y0 = gy - gh / 4, Y = (v: number) => gy - (gh * Math.max(0, Math.min(60, v + 15))) / 60;
    g.beginPath(); for (let i = 0; i < N; i++) { const v = t.graph[(t.graphHead + i) % N]!, x = gx + (gw * i) / (N - 1); if (i) g.lineTo(x, Y(v)); else g.moveTo(x, Y(v)); }
    g.strokeStyle = ACC; g.lineWidth = 3; g.lineJoin = 'round'; g.stroke(); g.lineTo(gx + gw, y0); g.lineTo(gx, y0); g.closePath(); const f = g.createLinearGradient(0, gy - gh, 0, gy); f.addColorStop(0, 'rgba(111,214,200,.35)'); f.addColorStop(0.75, 'rgba(111,214,200,.02)'); f.addColorStop(1, 'rgba(143,224,138,.35)'); g.fillStyle = f; g.fill();
    // battery card
    card(660, 118, 334, 262, 'Battery'); this.text(g, `${(t.soc * 100).toFixed(1)}%`, 682, 218, 62, FG, 'left', 300); this.battery(g, 684, 238, 278, 30, t.soc);
    this.text(g, `${Math.round(t.volts)} V`, 684, 312, 26); this.text(g, `${Math.round(t.amps)} A`, 824, 312, 26); this.text(g, `Pack ${t.packC.toFixed(0)}°`, 684, 352, 23, DIM); this.text(g, `Motor ${t.motorC.toFixed(0)}°`, 824, 352, 23, DIM);
    // trip
    card(30, 398, 470, 174, 'Trip'); const km = t.kmh ? t.tripKm : t.tripKm * 0.621371, u = t.kmh ? 'km' : 'mi'; this.text(g, km.toFixed(1), 52, 498, 54, FG, 'left', 300); this.text(g, u, 52, 536, 22, DIM); this.text(g, t.tripKwh.toFixed(1), 222, 498, 54, FG, 'left', 300); this.text(g, 'kWh', 222, 536, 22, DIM);
    const m = Math.floor(t.tripTime / 60); this.text(g, `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`, 380, 498, 54, FG, 'left', 300); this.text(g, 'time', 380, 536, 22, DIM);
    // regen and compass
    card(520, 398, 474, 174, 'Regeneration'); REGEN_MODES.forEach((r, i) => { const x = 542 + i * 110, on = r === t.regenMode; g.fillStyle = on ? ACC : 'rgba(255,255,255,.07)'; g.beginPath(); g.roundRect(x, 452, 100, 46, 12); g.fill(); this.text(g, r === 'one-pedal' ? '1-pedal' : r, x + 50, 482, 21, on ? '#04120f' : DIM, 'center', 600); });
    const dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][((Math.round(t.heading / (Math.PI / 4)) % 8) + 8) % 8]!; this.text(g, dir, 542, 548, 28, FG, 'left', 600); this.text(g, `${Math.round(t.torque)} Nm`, 972, 548, 26, DIM, 'right'); this.text(g, t.track, 620, 547, 20, '#56646a');
  }
}
