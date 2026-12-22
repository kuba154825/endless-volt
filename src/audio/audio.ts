import type { SurfaceType } from '../physics/surface';

export interface AudioState {
  speed: number; motorRpm: number; torque: number; throttle: number; surface: SurfaceType; wet: number; slide: number; contact: boolean;
  rain: number; wind: number; snow: number; indoor: number; cockpit: boolean; airDensity: number; wiperPhase: number; night: number; season: number;
  planet: string; biomeForest: number; indicator: boolean;
  /** petrol car only */
  engine: { rpm: number; load: number; cut: boolean; boost: number } | null;
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
type Band = { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };

/**
 * Everything is synthesised. Signal flow:
 *   structure (motor, tyres felt through the car) ---------------------> master
 *   air (wind, rain, spray, thunder, ambience) -> medium gain -> cabin low-pass -> master
 * In a vacuum the air bus is silent; only the structure bus remains.
 */
export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode; private air!: GainNode; private cabin!: BiquadFilterNode; private structure!: GainNode; private structureLp!: BiquadFilterNode; private musicBus!: GainNode;
  private noise!: AudioBuffer; private brown!: AudioBuffer;
  private osc: { o: OscillatorNode; g: GainNode; mul: number; lvl: number }[] = [];
  private bands: Record<string, Band> = {};
  private volume = 0.8; private musicVol = 0.35; private muted = false;
  private lastWiper = 0; private nextChord = 0; private nextBird = 4; private nextTick = 0; private chord = 0; private reverb!: ConvolverNode; private nextDrop = 0;
  get running(): boolean { return this.ctx?.state === 'running'; }

  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3.5; comp.connect(c.destination);
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(comp); this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, c.currentTime + 0.1, 0.8);
    this.cabin = c.createBiquadFilter(); this.cabin.type = 'lowpass'; this.cabin.frequency.value = 900; this.cabin.connect(this.master);
    this.air = c.createGain(); this.air.connect(this.cabin);
    this.structureLp = c.createBiquadFilter(); this.structureLp.type = 'lowpass'; this.structureLp.frequency.value = 6000; this.structureLp.connect(this.master);
    this.structure = c.createGain(); this.structure.connect(this.structureLp);
    this.musicBus = c.createGain(); this.musicBus.gain.value = this.musicVol * 0.5; this.musicBus.connect(comp);
    const L = c.sampleRate * 4; this.noise = c.createBuffer(1, L, c.sampleRate); this.brown = c.createBuffer(1, L, c.sampleRate);
    const n = this.noise.getChannelData(0), b = this.brown.getChannelData(0); let l = 0;
    for (let i = 0; i < L; i++) { n[i] = Math.random() * 2 - 1; l = (l + 0.02 * n[i]!) / 1.02; b[i] = l * 3.4; }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; b[i] = b[i]! * k + b[L - 2000 + i]! * (1 - k); } // seamless loop
    // motor: gear mesh orders and inverter whine
    for (const [mul, lvl, type] of [[1, 0.05, 'sine'], [8, 0.075, 'sine'], [12.02, 0.05, 'triangle'], [24.05, 0.028, 'sine'], [48.1, 0.010, 'sine']] as const) {
      const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = 40; g.gain.value = 0; o.connect(g).connect(this.structure); o.start(); this.osc.push({ o, g, mul, lvl });
    }
    this.flatSix(c);
    const band = (name: string, buf: AudioBuffer, type: BiquadFilterType, f: number, q: number, to: AudioNode) => {
      const src = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain(); src.buffer = buf; src.loop = true; src.playbackRate.value = 0.94 + Math.random() * 0.12; filter.type = type; filter.frequency.value = f; filter.Q.value = q; gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(to); src.start(0, Math.random() * 3); this.bands[name] = { src, filter, gain };
    };
    band('roll', this.brown, 'lowpass', 220, 0.6, this.structure); band('tread', this.noise, 'bandpass', 900, 0.7, this.structure); band('gravel', this.noise, 'bandpass', 2400, 0.5, this.structure); band('squeal', this.noise, 'bandpass', 760, 9, this.structure);
    band('wind', this.noise, 'bandpass', 500, 0.45, this.air); band('windLow', this.brown, 'lowpass', 160, 0.5, this.air); band('spray', this.noise, 'highpass', 2600, 0.4, this.air); band('rain', this.noise, 'highpass', 3000, 0.3, this.air); band('roof', this.noise, 'bandpass', 1350, 0.8, this.structure); band('ambient', this.brown, 'bandpass', 330, 0.5, this.air); band('leaves', this.noise, 'bandpass', 3400, 0.6, this.air);
    band('wiper', this.noise, 'bandpass', 420, 1.6, this.structure);
    // reverb impulse for music and thunder
    const ir = c.createBuffer(2, c.sampleRate * 4, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2; }
    this.reverb = c.createConvolver(); this.reverb.buffer = ir; const rg = c.createGain(); rg.gain.value = 0.55; this.reverb.connect(rg).connect(this.musicBus);
  }
  private six: { osc: OscillatorNode[]; soft: GainNode; hard: GainNode; drive: GainNode; tone: BiquadFilterNode; body: BiquadFilterNode; out: GainNode; intake: GainNode; pulse: GainNode; breath: BiquadFilterNode; hiss: GainNode } | null = null; private nextPop = 0; private lastRpm = 0;
  /** Boxer engine from one repeating four-stroke cycle: harmonic n of rpm/120 is engine order n/2, so 6, 12, 18 are the firings and 3, 9, 15 the uneven beat of the two banks. */
  private flatSix(c: AudioContext): void {
    const wave = (h: Record<number, number>) => { const re = new Float32Array(40), im = new Float32Array(40); for (const [k, a] of Object.entries(h)) { const n = Number(k), p = (n * 2.399) % 6.283; re[n] = a * Math.cos(p); im[n] = a * Math.sin(p); } return c.createPeriodicWave(re, im); };
    const soft = wave({ 1: 0.05, 2: 0.07, 3: 0.34, 4: 0.06, 5: 0.05, 6: 1, 7: 0.05, 9: 0.26, 12: 0.42, 15: 0.10, 18: 0.16, 24: 0.06 }), hard = wave({ 1: 0.05, 2: 0.06, 3: 0.42, 5: 0.10, 6: 0.85, 7: 0.10, 8: 0.09, 9: 0.62, 11: 0.14, 12: 0.80, 13: 0.12, 15: 0.50, 18: 0.58, 21: 0.32, 24: 0.36, 27: 0.20, 30: 0.22, 33: 0.12, 36: 0.14 });
    const g = (v: number) => { const x = c.createGain(); x.gain.value = v; return x; }, bq = (t: BiquadFilterType, f: number, q: number, db = 0) => { const x = c.createBiquadFilter(); x.type = t; x.frequency.value = f; x.Q.value = q; x.gain.value = db; return x; };
    const s = g(0), h = g(0), drive = g(1), shape = c.createWaveShaper(), curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(1.9 * x + 0.22 * x * x); } shape.curve = curve; shape.oversample = '2x';
    const body = bq('peaking', 190, 1.1, 5), tone = bq('lowpass', 900, 0.8), out = g(0); drive.connect(shape).connect(body).connect(tone).connect(out).connect(this.structure); s.connect(drive); h.connect(drive);
    const osc = ([[soft, s, -3], [soft, s, 4], [hard, h, 0], [hard, h, 7]] as const).map(([w, to, det]) => { const o = c.createOscillator(); o.setPeriodicWave(w); o.frequency.value = 7; o.detune.value = det; o.connect(to); o.start(); return o; });
    // induction: breath gated by the firing pulses, and turbo hiss on top
    const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true; const breath = bq('bandpass', 500, 0.9), intake = g(0), pulse = g(0), hiss = g(0), hp = bq('bandpass', 5200, 1.4); osc[0]!.connect(pulse).connect(intake.gain); n.connect(breath).connect(intake).connect(this.structure); n.connect(hp).connect(hiss).connect(this.structure); n.start();
    this.six = { osc, soft: s, hard: h, drive, tone, body, out, intake, pulse, breath, hiss };
  }
  private engine(e: NonNullable<AudioState['engine']>, cockpit: boolean): void {
    const x = this.six!, t = this.ctx!.currentTime, rev = clamp(e.rpm / 7400, 0, 1.05), L = e.cut ? 0 : clamp(e.load, 0, 1), on = clamp(e.rpm / 400, 0, 1), set = (p: AudioParam, v: number, k = 0.04) => p.setTargetAtTime(v, t, k);
    for (const o of x.osc) set(o.frequency, clamp(e.rpm / 120, 1, 90), 0.018);
    set(x.soft.gain, 0.34 * (1 - 0.65 * L)); set(x.hard.gain, 0.10 + 0.52 * L * (0.45 + 0.55 * rev)); set(x.drive.gain, 0.65 + 0.9 * L); set(x.body.frequency, 130 + 260 * rev, 0.1);
    set(x.tone.frequency, (380 + 1500 * rev + 3600 * L * (0.25 + 0.75 * rev)) * (cockpit ? 0.72 : 1.15)); set(x.out.gain, on * (0.075 + 0.075 * rev + 0.20 * L * (0.45 + 0.55 * rev)) * (cockpit ? 0.8 : 1), 0.05);
    set(x.breath.frequency, 260 + 1500 * rev); set(x.intake.gain, on * 0.05 * L * (0.3 + rev)); set(x.pulse.gain, on * 0.10 * L * (0.3 + rev)); set(x.hiss.gain, 0.010 * clamp(e.boost, 0, 1.2) * rev * (cockpit ? 1 : 0.6), 0.15);
    // unburnt mixture lights up in the hot pipes when the throttle snaps shut, and a dull thud on fast upshifts
    if (e.cut && e.rpm > 3300 && t > this.nextPop) { this.nextPop = t + 0.05 + Math.random() * 0.34; if (Math.random() < 0.55) this.pop((0.05 + 0.10 * Math.random()) * rev * (cockpit ? 0.6 : 1), 260 + Math.random() * 900); }
    if (L > 0.6 && this.lastRpm - e.rpm > 420 && e.rpm > 2500 && t > this.nextPop) { this.nextPop = t + 0.3; this.pop(0.13 * (cockpit ? 0.6 : 1), 420); } this.lastRpm = e.rpm;
  }
  private pop(level: number, f: number): void {
    const c = this.ctx!, t = c.currentTime, n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); n.buffer = this.noise; b.type = 'lowpass'; b.frequency.value = f; b.Q.value = 2.2; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level * 3, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.075); n.connect(b).connect(g).connect(this.structure); n.start(t, Math.random() * 3); n.stop(t + 0.09);
  }
  setVolumes(v: number, music: number, muted: boolean): void {
    this.volume = v; this.musicVol = music; this.muted = muted; const c = this.ctx; if (!c) return;
    this.master.gain.setTargetAtTime(muted ? 0 : v, c.currentTime, 0.1); this.musicBus.gain.setTargetAtTime(muted ? 0 : music * 0.5, c.currentTime, 0.2);
  }
  private set(name: string, gain: number, f?: number): void { const b = this.bands[name]!, t = this.ctx!.currentTime; b.gain.gain.setTargetAtTime(Math.max(0, gain), t, 0.06); if (f) b.filter.frequency.setTargetAtTime(clamp(f, 30, 16000), t, 0.08); }

  update(s: AudioState): void {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const t = c.currentTime, v = Math.abs(s.speed), air = clamp(s.airDensity / 1.225, 0, 2.2), vac = s.airDensity < 0.001;
    // --- motor: pitch follows rpm, level follows torque; regeneration sits a little higher and purer
    const f = Math.abs(s.motorRpm) / 60, load = clamp(Math.abs(s.torque) / 400, 0, 1), regen = s.torque * s.motorRpm < 0;
    for (const [i, o] of this.osc.entries()) {
      const hz = f * o.mul * (regen && i > 1 ? 1.004 : 1), lvl = s.engine ? 0 : o.lvl * (0.10 + 1.25 * Math.sqrt(load)) * clamp(f / 12, 0, 1) * (hz > 9000 ? 0 : hz > 4500 ? (9000 - hz) / 4500 : 1) * (regen ? (i === 1 ? 1.25 : 0.7) : 1);
      o.o.frequency.setTargetAtTime(clamp(hz, 12, 12000), t, 0.03); o.g.gain.setTargetAtTime(lvl * (s.cockpit ? 0.6 : 1), t, 0.05);
    }
    if (s.engine) this.engine(s.engine, s.cockpit);
    // --- tyres
    const roll = s.contact ? clamp(v / 42, 0, 1.2) : 0, loose = s.surface === 'gravel' || s.surface === 'regolith' ? 1 : s.surface === 'grass' ? 0.5 : 0, snow = s.surface === 'snow' || s.surface === 'ice' ? 1 : 0;
    this.set('roll', 0.34 * roll ** 1.1 * (1 + loose * 0.8) * (1 - snow * 0.35), 110 + v * 5 + loose * 60);
    this.set('tread', 0.055 * roll ** 1.4 * (1 - loose) * (1 - snow * 0.75), 620 + v * 16);
    this.set('gravel', loose * 0.13 * Math.sqrt(roll) + snow * 0.05 * Math.sqrt(roll), snow ? 1500 : 2300);
    this.set('squeal', s.slide > 1.15 && !loose && !snow ? clamp((s.slide - 1.15) * 0.16, 0, 0.16) * (1 - s.wet * 0.8) * clamp(v / 8, 0, 1) : 0, 640 + v * 5);
    // --- air
    this.air.gain.setTargetAtTime(vac ? 0 : clamp(Math.sqrt(air), 0.08, 1.35), t, 0.3);
    this.cabin.frequency.setTargetAtTime(s.cockpit ? 720 : 15000, t, 0.12); this.structureLp.frequency.setTargetAtTime(vac ? 420 : s.cockpit ? 3200 : 9000, t, 0.12); this.structure.gain.setTargetAtTime(s.cockpit || vac ? 1 : 0.72, t, 0.12);
    const boost = s.cockpit ? 1.9 : 1;
    this.set('wind', 0.12 * clamp(v / 46, 0, 1.4) ** 2 * boost + 0.012 * s.wind, 330 + v * 13); this.set('windLow', (0.05 * s.wind * (1 - s.indoor) + 0.17 * clamp(v / 50, 0, 1.3) ** 2) * boost, 130 + v * 2);
    this.set('spray', 0.09 * s.wet * clamp(v / 30, 0, 1) * boost, 2200); const R = s.rain * (1 - s.indoor);
    this.set('rain', 0.075 * R * (s.cockpit ? 0.9 : 1.2), 2800); this.set('roof', s.cockpit ? 0.12 * R : 0.015 * R, 1200 + R * 500);
    this.set('ambient', 0.030 * (1 - clamp(v / 30, 0, 0.8)) * (1 + s.indoor * 2), s.indoor > 0.3 ? 180 : 330); this.set('leaves', 0.012 * s.biomeForest * s.wind * (1 - clamp(v / 35, 0, 0.9)) * (s.season > 2.6 ? 0.3 : 1), 3300);
    // single drops on the roof give rain its texture
    if (R > 0.03 && s.cockpit && t > this.nextDrop) { this.nextDrop = t + 0.02 + Math.random() * 0.12 / R; this.tap(0.012 + Math.random() * 0.03, 700 + Math.random() * 1700); }
    // --- wipers: a soft swish and a thump at each reversal
    if (s.wiperPhase !== this.lastWiper) { this.lastWiper = s.wiperPhase; const g = this.bands.wiper!.gain.gain; g.cancelScheduledValues(t); g.setValueAtTime(0.002, t); g.linearRampToValueAtTime(s.cockpit ? 0.05 : 0.012, t + 0.18); g.linearRampToValueAtTime(0.001, t + 0.62); if (s.cockpit) this.tap(0.05, 95); }
    if (s.indicator && t > this.nextTick) { this.nextTick = t + 0.4; this.tap(0.03, 1900); }
    // --- birds by day, crickets on warm nights
    if (s.planet === 'earth' && t > this.nextBird && v < 32 && s.rain < 0.1) { this.nextBird = t + 2.5 + Math.random() * 9; if (s.night < 0.3 && s.season < 2.4) this.bird(); else if (s.night > 0.6 && s.season > 0.5 && s.season < 1.7) this.cricket(); }
    if (s.planet === 'nyx' && t > this.nextBird) { this.nextBird = t + 4 + Math.random() * 8; this.glass(); }
    if (this.musicVol > 0.01 && !this.muted && t > this.nextChord - 0.5) this.music(s);
  }
  private tap(level: number, f: number): void {
    const c = this.ctx!, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.05); g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07); o.connect(g).connect(this.structure); o.start(t); o.stop(t + 0.08);
  }
  private bird(): void {
    const c = this.ctx!, n = 2 + Math.floor(Math.random() * 5), base = 2300 + Math.random() * 1900, pan = c.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.air);
    for (let i = 0; i < n; i++) { const t = c.currentTime + i * (0.11 + Math.random() * 0.09), o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.3), t); o.frequency.exponentialRampToValueAtTime(base * (0.8 + Math.random() * 0.5), t + 0.08); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.014, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1); o.connect(g).connect(pan); o.start(t); o.stop(t + 0.12); }
  }
  private cricket(): void { const c = this.ctx!; for (let i = 0; i < 14; i++) { const t = c.currentTime + i * 0.055 + Math.floor(i / 4) * 0.16, o = c.createOscillator(), g = c.createGain(); o.frequency.value = 4300; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.005, t + 0.01); g.gain.linearRampToValueAtTime(0.0001, t + 0.035); o.connect(g).connect(this.air); o.start(t); o.stop(t + 0.04); } }
  private glass(): void { const c = this.ctx!, t = c.currentTime, f = [523, 659, 784, 988][Math.floor(Math.random() * 4)]!; for (const m of [1, 2.76]) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f * m; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.012 / m, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 3); o.connect(g).connect(this.air); o.start(t); o.stop(t + 3.1); } }
  thunder(power: number): void {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.brown; s.loop = true; f.type = 'lowpass'; f.frequency.setValueAtTime(260 + power * 1400, t); f.frequency.exponentialRampToValueAtTime(70, t + 4); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.5 * power + 0.18, t + 0.04 + (1 - power) * 0.5);
    for (let i = 1; i < 7; i++) g.gain.linearRampToValueAtTime((0.2 + Math.random() * 0.9) * (1.2 * power + 0.15) * (1 - i / 8), t + i * (0.45 + Math.random() * 0.3)); g.gain.linearRampToValueAtTime(0, t + 6.5);
    s.connect(f).connect(g).connect(this.air); s.start(t, Math.random() * 2); s.stop(t + 6.6);
  }
  chime(kind: 'reset' | 'auto' | 'off'): void {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const seq = kind === 'reset' ? [392, 587, 784] : kind === 'auto' ? [523, 784] : [659, 440];
    seq.forEach((f, i) => { const t = c.currentTime + i * 0.12, o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7); o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.75); });
  }
  /** Slow generative pads and a sparse melody; mode follows the time of day and the planet. */
  private music(s: AudioState): void {
    const c = this.ctx!, t = Math.max(c.currentTime + 0.05, this.nextChord), dur = 9 + Math.random() * 3; this.nextChord = t + dur;
    const root = ({ earth: s.night > 0.5 ? 45 : 48, mars: 43, moon: 41, titan: 40, nyx: 46 } as Record<string, number>)[s.planet] ?? 48;
    const scale = s.planet === 'earth' ? (s.night > 0.5 || s.rain > 0.3 ? [0, 2, 3, 5, 7, 9, 10] : [0, 2, 4, 7, 9, 11, 14]) : s.planet === 'nyx' ? [0, 2, 4, 6, 7, 9, 11] : [0, 2, 3, 7, 8, 10, 12];
    this.chord = (this.chord + [3, 4, 5, 2][Math.floor(Math.random() * 4)]!) % 7; const deg = (i: number) => root + scale[((this.chord + i) % 7 + 7) % 7]! + 12 * Math.floor((this.chord + i) / 7), hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(420, t); lp.frequency.linearRampToValueAtTime(1100, t + dur * 0.5); lp.frequency.linearRampToValueAtTime(380, t + dur + 3); lp.connect(this.reverb); lp.connect(this.musicBus);
    for (const [i, n] of [0, 2, 4, 6].entries()) for (const det of [-5, 5]) { const o = c.createOscillator(), g = c.createGain(); o.type = i ? 'triangle' : 'sine'; o.frequency.value = hz(deg(n) + (i === 0 ? -12 : 0)); o.detune.value = det + Math.random() * 3; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045, t + 3.2); g.gain.setValueAtTime(0.045, t + dur - 1); g.gain.linearRampToValueAtTime(0, t + dur + 3.4); o.connect(g).connect(lp); o.start(t); o.stop(t + dur + 3.5); }
    const notes = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < notes; i++) { const at = t + 1 + Math.random() * (dur - 2), f = hz(deg(Math.floor(Math.random() * 7)) + 24); for (const [m, l] of [[1, 0.05], [2, 0.014], [3.01, 0.005]] as const) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f * m; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(l, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + 3.4 / m); o.connect(g); g.connect(this.reverb); g.connect(this.musicBus); o.start(at); o.stop(at + 3.5); } }
  }
}
