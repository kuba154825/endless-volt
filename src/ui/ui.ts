import './style.css';
import { BIOMES, PLANET_IDS, PLANETS, SEASONS, type Season, type Weather } from '../config/planets';
import { CAR_IDS, CARS } from '../config/cars';
import { REGEN_MODES } from '../config/vehicle';
import { WEATHER_LABEL } from '../game/climate';
import { shareUrl, type Settings } from '../game/settings';
import type { Telemetry } from '../render/screens';

export interface UiHooks {
  change(key: keyof Settings): void;
  setHour(h: number): void; setSeason(s: Season): void; setWeather(w: Weather): void;
  climate(): { hour: number; season: Season; weather: Weather };
  key(code: string): void; capture(): void; photoFov(v: number): void; photoExposure(v: number): void;
}
export interface Flow { drag: number; rolling: number; motor: number; brakes: number; climate: number; other: number; regen: number; battery: number }
const GLYPH = '<svg viewBox="-32 -32 64 64" aria-hidden="true"><path d="M-24 -5 L-2 -24 L2 -6 L24 -1 L2 24 L-2 5Z" fill="#7fe0d2"/></svg>';
const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', html = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** HUD, settings, energy panel, photo bar and messages. Plain DOM, updated only when a value changes. */
export class Ui {
  readonly root = document.getElementById('ui')!;
  private readonly hud = el('div', 'hud'); private readonly msg = el('div', 'msg'); private readonly toastEl = el('div', 'toast'); private readonly hintEl = el('div', 'hint');
  private readonly energy = el('div', 'panel energy'); private readonly set = el('div', 'panel set'); private readonly photo = el('div', 'panel photo'); private readonly gear = el('button', 'gear'); private readonly fadeEl = el('div', 'fade'); private readonly boot = el('div', 'boot');
  private readonly n: Record<string, HTMLElement> = {}; private readonly last: Record<string, string> = {}; private toastT = 0; private calm = 0; private gearT = 0; private refreshers: (() => void)[] = [];
  open = false; hidden = false; private readonly petrol: boolean;

  constructor(private readonly s: Settings, private readonly h: UiHooks) {
    const gas = (this.petrol = CARS[s.car].petrol); this.hud.classList.toggle('gas', gas);
    this.hud.innerHTML = `<div class="side l"><b data-n="soc"></b><span class="cell"><i data-n="cell"></i></span><small data-n="range"></small></div><div class="speed"><b data-n="speed">0</b><span data-n="unit"></span><div class="pw"><u></u><i data-n="pw"></i></div></div><div class="side"><b data-n="gear"></b><small data-n="mode"></small></div>`;
    this.msg.innerHTML = '<h2 data-n="mh"></h2><p data-n="mp"></p>'; this.msg.setAttribute('role', 'status'); this.toastEl.setAttribute('role', 'status');
    this.energy.innerHTML = `<h3>${gas ? 'Engine' : 'Energy'}</h3>${(gas ? [['volts', 'Engine speed'], ['amps', 'Power'], ['esoc', 'Fuel'], ['packc', 'Oil'], ['motorc', 'Water'], ['torque', 'Torque'], ['cons', 'Average use']] : [['volts', 'Pack voltage'], ['amps', 'Current'], ['esoc', 'State of charge'], ['packc', 'Battery'], ['motorc', 'Motor'], ['torque', 'Motor torque'], ['cons', 'Average use']]).map(([k, l]) => `<div class="row"><span>${l}</span><b data-n="${k}"></b></div>`).join('')}<div class="flow">${[['drag', 'Air drag'], ['rolling', 'Tyres'], ['motor', gas ? 'Engine heat' : 'Drivetrain'], ['brakes', 'Brakes'], ['climate', 'Climate'], ['other', 'Systems'], ['regen', 'Recovered']].filter(x => !(gas && x[0] === 'regen')).map(([k, l]) => `<div class="bar"><span>${l}</span><div><i data-n="b_${k}"></i></div><span data-n="v_${k}"></span></div>`).join('')}</div>`;
    this.gear.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="13" cy="17" r="2"/></svg>'; this.gear.setAttribute('aria-label', 'Settings'); this.gear.onclick = () => this.h.key('Escape');
    const touch = el('div', 'touch'); for (const [l, k] of [['Cam', 'KeyC'], ['Auto', 'KeyF'], ['R', 'KeyR'], ['Wipe', 'KeyV'], ['Sky', 'KeyN']] as const) { const b = el('button'); b.textContent = l; b.onclick = () => this.h.key(k); touch.append(b); }
    this.photo.innerHTML = '<span>Photo mode</span>'; const slider = (label: string, a: number, b: number, v: number, st: number, f: (v: number) => void) => { const l = el('label'); l.textContent = label; const i = el('input'); i.type = 'range'; i.min = String(a); i.max = String(b); i.step = String(st); i.value = String(v); i.oninput = () => f(+i.value); l.append(i); this.photo.append(l); };
    slider('Zoom', 12, 95, 50, 1, v => this.h.photoFov(v)); slider('Light', -2, 2, 0, 0.05, v => this.h.photoExposure(v)); const cb = el('button', 'btn'); cb.textContent = 'Save image'; cb.onclick = () => this.h.capture(); this.photo.append(cb);
    this.boot.innerHTML = `<div>${GLYPH}<p>Warming up the road</p></div>`;
    this.root.append(this.hud, this.msg, this.hintEl, this.toastEl, this.energy, this.photo, this.gear, touch, this.set, this.fadeEl, this.boot);
    this.root.querySelectorAll<HTMLElement>('[data-n]').forEach(e => { this.n[e.dataset.n!] = e; });
    this.build(); this.energy.classList.toggle('on', s.energyPanel);
    addEventListener('pointermove', () => { this.gearT = 2.5; });
  }
  ready(): void { this.boot.classList.add('off'); setTimeout(() => this.boot.remove(), 1500); setTimeout(() => this.hint('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> drive &nbsp; <kbd>F</kbd> autodrive &nbsp; <kbd>C</kbd> camera &nbsp; <kbd>Esc</kbd> settings', 9), 1300); }
  hint(html: string, sec: number): void { this.hintEl.innerHTML = html; this.hintEl.classList.add('on'); setTimeout(() => this.hintEl.classList.remove('on'), sec * 1000); }
  toast(t: string): void { this.toastEl.textContent = t; this.toastEl.classList.add('on'); this.toastT = 1.9; }
  /** Two graphics chips in one PC: browsers often pick the slow one. */
  setGpu(name: string): void { const weak = /Intel|Radeon\(TM\) Graphics|Vega|Iris|UHD|SwiftShader|Basic Render/i.test(name) && !/Arc|RX/i.test(name); this.gpuLine.textContent = name; if (weak) { this.gpuLine.append(el('small', '', 'This is the slower built-in chip. In Windows: Settings, Display, Graphics, add your browser, choose High performance.')); setTimeout(() => this.hint('Your browser is using the slower built-in graphics chip. Open settings to see how to switch.', 9), 11000); } }
  private readonly gpuLine = el('output', 'gpu');
  fade(v: number): void { this.fadeEl.style.opacity = String(v); }
  toggleHidden(): void { this.hidden = !this.hidden; this.root.classList.toggle('hidden', this.hidden); }
  toggleSettings(v = !this.open): void { this.open = v; this.set.classList.toggle('on', v); if (v) this.refresh(); }
  setPhoto(on: boolean): void { this.photo.classList.toggle('on', on); this.hud.style.display = on ? 'none' : ''; }
  toggleEnergy(): void { this.s.energyPanel = !this.s.energyPanel; this.energy.classList.toggle('on', this.s.energyPanel); this.h.change('energyPanel'); }
  activity(): void { this.calm = 0; }
  private put(k: string, v: string): void { if (this.last[k] !== v) { this.last[k] = v; this.n[k]!.textContent = v; } }
  private width(k: string, v: number): void { const t = `${Math.round(v * 200) / 2}%`; if (this.last[`w${k}`] !== t) { this.last[`w${k}`] = t; this.n[k]!.style.width = t; } }

  update(t: Telemetry, f: Flow, cockpit: boolean, dt: number): void {
    const v = Math.abs(t.speed) * (t.kmh ? 3.6 : 2.23694), low = t.soc < 0.1; this.put('speed', String(Math.round(v))); this.put('unit', t.kmh ? 'km/h' : 'mph');
    this.put('soc', `${(t.soc * 100).toFixed(low ? 1 : 0)}%`); this.width('cell', t.soc); this.hud.classList.toggle('low', low); this.put('range', `${Math.round(t.kmh ? t.rangeKm : t.rangeKm * 0.621371)} ${t.kmh ? 'km' : 'mi'} range`);
    const G = t.petrol; if (G) { this.put('gear', G.gear); this.put('mode', t.autodrive ? 'Autodrive' : G.sport ? 'Sport' : 'Tour'); } else { this.put('gear', t.autodrive ? 'Auto' : t.gear); this.put('mode', `Regen ${t.regenMode}`); }
    const p = t.power >= 0 ? Math.min(1, t.power / 220) : Math.max(-1, t.power / 70), pw = this.n.pw!; pw.className = G ? (G.rpm > 6900 ? 'red' : '') : p < 0 ? 'r' : ''; if (G) { pw.style.left = '0'; pw.style.width = `${Math.min(100, G.rpm / 78).toFixed(1)}%`; } else if (p >= 0) { pw.style.left = '30%'; pw.style.width = `${Math.sqrt(p) * 70}%`; } else { const w = Math.sqrt(-p) * 30; pw.style.left = `${30 - w}%`; pw.style.width = `${w}%`; }
    this.calm += dt; const alert = low || t.limp || t.empty; this.hud.classList.toggle('calm', this.calm > 7 && !alert); this.hud.classList.toggle('cab', cockpit); this.hud.classList.toggle('alert', t.empty);
    if ((this.toastT -= dt) < 0) this.toastEl.classList.remove('on'); this.gear.classList.toggle('on', (this.gearT -= dt) > 0 || this.open);
    if (t.empty && v < 1) { this.put('mh', G ? 'Out of fuel' : 'Out of charge'); this.put('mp', G ? 'Press R to fill up and carry on' : 'Press R to recharge and carry on'); this.msg.classList.add('on'); } else this.msg.classList.remove('on');
    if (this.s.energyPanel) {
      if (G) { this.put('volts', `${Math.round(G.rpm / 10) * 10} rpm`); this.put('amps', `${Math.round(t.power)} kW`); this.put('esoc', `${G.litres.toFixed(1)} L`); this.put('packc', `${G.oilC.toFixed(0)} °C`); this.put('motorc', `${G.waterC.toFixed(0)} °C`); this.put('torque', `${t.torque.toFixed(0)} Nm`); this.put('cons', G.perKm > 0 ? (t.kmh ? `${G.perKm.toFixed(1)} L/100 km` : `${(235.215 / G.perKm).toFixed(1)} mpg`) : '–'); }
      else { this.put('volts', `${t.volts.toFixed(0)} V`); this.put('amps', `${t.amps.toFixed(0)} A`); this.put('esoc', `${(t.soc * 100).toFixed(2)}%`); this.put('packc', `${t.packC.toFixed(1)} °C`); this.put('motorc', `${t.motorC.toFixed(0)} °C`); this.put('torque', `${t.torque.toFixed(0)} Nm`); this.put('cons', t.tripKm > 0.05 ? `${((t.tripKwh / t.tripKm) * 100).toFixed(1)} kWh/100 km` : '–'); }
      const max = Math.max(8000, f.drag, f.rolling, f.motor, f.brakes, f.climate, f.regen); for (const k of ['drag', 'rolling', 'motor', 'brakes', 'climate', 'other', 'regen'] as const) { if (G && k === 'regen') continue; this.width(`b_${k}`, Math.min(1, Math.max(0, f[k]) / max)); this.put(`v_${k}`, `${(f[k] / 1000).toFixed(1)} kW`); }
    }
  }

  // ---- settings
  refresh(): void { this.refreshers.forEach(f => f()); }
  private build(): void {
    const s = this.s, h = this.h, S = this.set; S.setAttribute('role', 'dialog'); S.setAttribute('aria-label', 'Settings');
    const head = el('header'); head.innerHTML = '<h1>Endless Volt</h1>'; const x = el('button', 'btn'); x.textContent = 'Drive'; x.onclick = () => h.key('Escape'); head.append(x); S.append(head);
    const sec = (t: string) => { const e = el('section'); e.append(el('h3', '', t)); S.append(e); return e; };
    const field = (p: HTMLElement, label: string, c: HTMLElement) => { const f = el('div', 'f'), l = el('label'); l.textContent = label; c.setAttribute('aria-label', label); f.append(l, c); p.append(f); return l; };
    const seg = <T extends string>(p: HTMLElement, label: string, opts: () => readonly T[], get: () => T, set: (v: T) => void, name: (v: T) => string = cap) => { const d = el('div', 'seg'); const draw = () => { d.replaceChildren(...opts().map(o => { const b = el('button'); b.textContent = name(o); b.setAttribute('aria-pressed', String(get() === o)); b.onclick = () => { set(o); this.refresh(); b.blur(); }; return b; })); }; draw(); this.refreshers.push(draw); field(p, label, d); };
    const range = (p: HTMLElement, label: string, a: number, b: number, st: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string, commit?: () => void) => { const i = el('input'); i.type = 'range'; i.min = String(a); i.max = String(b); i.step = String(st); const l = field(p, label, i), o = el('output'); l.append(' ', o); const draw = () => { if (document.activeElement !== i) i.value = String(get()); o.textContent = fmt(get()); }; i.oninput = () => { set(+i.value); o.textContent = fmt(get()); }; i.onchange = () => { commit?.(); i.blur(); }; draw(); this.refreshers.push(draw); };
    const toggle = (p: HTMLElement, label: string, k: keyof Settings) => { const b = el('button', 'sw'); b.setAttribute('role', 'switch'); const draw = () => b.setAttribute('aria-checked', String(s[k])); b.onclick = () => { (s as unknown as Record<string, unknown>)[k] = !s[k]; draw(); h.change(k); b.blur(); }; draw(); this.refreshers.push(draw); field(p, label, b); };
    const num = (k: keyof Settings) => ({ get: () => s[k] as number, set: (v: number) => { (s as unknown as Record<string, unknown>)[k] = v; } });
    let p = sec('World');
    seg(p, 'Planet', () => PLANET_IDS, () => s.planet, v => { s.planet = v; h.change('planet'); }, v => PLANETS[v].name);
    seg(p, 'Landscape', () => (s.planet === 'earth' ? BIOMES : (['auto'] as const)), () => s.biome, v => { s.biome = v; h.change('biome'); }, v => (v === 'auto' ? 'Varied' : cap(v)));
    seg(p, 'Season', () => (PLANETS[s.planet].seasons ? SEASONS : []), () => h.climate().season, v => h.setSeason(v));
    seg(p, 'Weather', () => PLANETS[s.planet].weather, () => h.climate().weather, v => h.setWeather(v), v => WEATHER_LABEL[v]);
    range(p, 'Time', 0, 24, 0.05, () => h.climate().hour, v => h.setHour(v), v => `${String(Math.floor(v) % 24).padStart(2, '0')}:${String(Math.floor((v % 1) * 60)).padStart(2, '0')}`);
    toggle(p, 'Time passes', 'dayCycle'); toggle(p, 'Seasons change', 'seasonCycle'); toggle(p, 'Weather changes', 'autoWeather');
    p = sec('Road'); const wd = num('roadWidth'), cu = num('curviness'), hi = num('hilliness'), de = num('density'); const pct = (v: number) => `${Math.round(v * 100)}%`;
    range(p, 'Width', 6, 11, 0.2, wd.get, wd.set, v => `${v.toFixed(1)} m`, () => h.change('roadWidth')); range(p, 'Curves', 0, 2, 0.05, cu.get, cu.set, pct, () => h.change('curviness')); range(p, 'Hills', 0, 2, 0.05, hi.get, hi.set, pct, () => h.change('hilliness')); range(p, 'Scenery', 0.2, 2, 0.05, de.get, de.set, pct, () => h.change('density')); toggle(p, 'Light traffic', 'traffic');
    const sd = el('div', 'seed'), si = el('input'); si.type = 'text'; si.inputMode = 'numeric'; const apply = () => { const n = Math.floor(Number(si.value)); if (Number.isFinite(n) && n > 0) { s.seed = Math.min(n, 2 ** 31 - 1); h.change('seed'); } this.refresh(); si.blur(); }; si.onchange = apply; si.onkeydown = e => { if (e.key === 'Enter') si.blur(); e.stopPropagation(); };
    const rb = el('button', 'btn'); rb.textContent = 'New'; rb.onclick = () => { s.seed = 1 + Math.floor(Math.random() * 999999); h.change('seed'); this.refresh(); rb.blur(); }; const lb = el('button', 'btn'); lb.textContent = 'Copy link'; lb.onclick = () => { navigator.clipboard?.writeText(shareUrl(s)).then(() => this.toast('Link copied'), () => this.toast('Copy the address from the browser bar')); lb.blur(); }; sd.append(si, rb, lb); this.refreshers.push(() => { if (document.activeElement !== si) si.value = String(s.seed); }); field(p, 'Seed', sd);
    p = sec('Car'); const spec = CARS[s.car], pk = this.petrol ? 'paintR6' : 'paint'; seg(p, 'Model', () => CAR_IDS, () => s.car, v => { if (v !== s.car) { s.car = v; h.change('car'); } }, v => `${CARS[v].name}, ${CARS[v].petrol ? 'petrol' : 'electric'}`); const pt = el('div', 'paints'); const dp = () => pt.replaceChildren(...spec.paints.map(c => { const b = el('button'); b.style.backgroundColor = c; b.setAttribute('aria-label', `Paint ${c}`); b.setAttribute('aria-pressed', String(s[pk] === c)); b.onclick = () => { s[pk] = c; h.change(pk); dp(); }; return b; })); dp(); field(p, 'Paint', pt);
    if (this.petrol) seg(p, 'Drive mode', () => ['Tour', 'Sport'] as const, () => (s.sport ? 'Sport' : 'Tour'), v => { s.sport = v === 'Sport'; h.change('sport'); }); else seg(p, 'Regeneration', () => REGEN_MODES, () => s.regen, v => { s.regen = v; h.change('regen'); }, v => (v === 'one-pedal' ? 'One-pedal' : cap(v))); const cr = num('cruise'); range(p, 'Autodrive', 40, 160, 5, cr.get, v => { cr.set(v); h.change('cruise'); }, v => (s.kmh ? `${v} km/h` : `${Math.round(v * 0.621371)} mph`)); toggle(p, 'Climate control', 'climate'); toggle(p, 'Steer with mouse', 'mouseSteer');
    p = sec('Display'); seg(p, 'Quality', () => ['low', 'medium', 'high', 'ultra'] as const, () => s.quality, v => { s.quality = v; h.change('quality'); }); toggle(p, 'Adaptive sharpness', 'dynamicResolution'); field(p, 'Graphics chip', this.gpuLine); const fo = num('fov'); range(p, 'Field of view', 45, 90, 1, fo.get, v => { fo.set(v); h.change('fov'); }, v => `${v}°`);
    seg(p, 'Units', () => ['km/h', 'mph'] as const, () => (s.kmh ? 'km/h' : 'mph'), v => { s.kmh = v === 'km/h'; h.change('kmh'); }, v => v); const eb = el('button', 'btn'); eb.textContent = 'Show or hide'; eb.onclick = () => { this.toggleEnergy(); eb.blur(); }; field(p, this.petrol ? 'Engine panel' : 'Energy panel', eb);
    p = sec('Sound'); const vo = num('volume'), mu = num('music'); range(p, 'Volume', 0, 1, 0.02, vo.get, v => { vo.set(v); h.change('volume'); }, pct); range(p, 'Music', 0, 1, 0.02, mu.get, v => { mu.set(v); h.change('music'); }, pct); toggle(p, 'Mute all', 'muted');
    p = sec('Keys'); p.append(el('div', 'keys', [['W A S D', 'Drive'], ['R', this.petrol ? 'Reset and refuel' : 'Reset and recharge'], ['C', 'Camera'], ['F', 'Autodrive'], ['V', 'Wipers'], ['L', 'Lights'], ['B', this.petrol ? 'Tour / Sport' : 'Regen level'], ['T', 'Time'], ['N', 'Weather'], ['E', 'Energy'], ['P', 'Photo mode'], ['H', 'Hide display']].map(([k, d]) => `<span><kbd>${k}</kbd> ${d}</span>`).join('')));
    this.refresh();
  }
}
