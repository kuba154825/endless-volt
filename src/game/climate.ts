import * as THREE from 'three';
import { PLANETS, SEASONS, type Planet, type PlanetId, type Season, type Weather } from '../config/planets';

interface Sky { cover: number; over: number; dens: number; fog: number; rain: number; snow: number; wind: number; dust: number; storm: number }
const W: Record<Weather, Sky> = {
  clear: { cover: 0.3, over: 0, dens: 0, fog: 0, rain: 0, snow: 0, wind: 0.6, dust: 0, storm: 0 },
  cloudy: { cover: 0.62, over: 0.42, dens: 0.35, fog: 0.05, rain: 0, snow: 0, wind: 0.9, dust: 0, storm: 0 },
  fog: { cover: 0.5, over: 0.72, dens: 0.3, fog: 1, rain: 0, snow: 0, wind: 0.25, dust: 0, storm: 0 },
  drizzle: { cover: 0.74, over: 0.8, dens: 0.5, fog: 0.2, rain: 0.28, snow: 0, wind: 0.7, dust: 0, storm: 0 },
  rain: { cover: 0.9, over: 0.94, dens: 0.9, fog: 0.32, rain: 0.75, snow: 0, wind: 1.2, dust: 0, storm: 0 },
  storm: { cover: 1, over: 0.98, dens: 1.4, fog: 0.38, rain: 1, snow: 0, wind: 2.1, dust: 0, storm: 1 },
  snow: { cover: 0.82, over: 0.86, dens: 0.4, fog: 0.42, rain: 0, snow: 0.55, wind: 0.6, dust: 0, storm: 0 },
  blizzard: { cover: 1, over: 0.97, dens: 0.8, fog: 1.35, rain: 0, snow: 1, wind: 2.6, dust: 0, storm: 0 },
  dust: { cover: 0, over: 0.45, dens: 0, fog: 0, rain: 0, snow: 0, wind: 2.6, dust: 1, storm: 0 },
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const SEASON_TEMP = [12, 23, 10, -5];

/** Time of day, seasons and weather, with every quantity blended gradually. */
export class Climate {
  planet: Planet = PLANETS.earth;
  hour = 9.5;
  timeScale = 1; // 0 = frozen
  season = 1; // 0..4 continuous
  seasonTarget = 1;
  cycleSeasons = false;
  weather: Weather = 'clear';
  autoWeather = false;
  readonly now: Sky = { ...W.clear };
  wet = 0;
  puddle = 0;
  snowCover = 0;
  tempC = 20;
  flash = 0;
  /** seconds until thunder is heard after the last flash, <0 when idle */
  thunderIn = -1;
  thunderPower = 0;
  boltAt: THREE.Vector3 | null = null;
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  readonly moonDir = new THREE.Vector3(0, -1, 0);
  biomeTemp = 0;
  private nextWeather = 240;
  private nextFlash = 5;

  setPlanet(id: PlanetId): void {
    this.planet = PLANETS[id];
    if (!this.planet.weather.includes(this.weather)) this.weather = 'clear';
    Object.assign(this.now, W[this.weather]);
    this.wet = this.puddle = 0; this.snowCover = this.snowTarget(); this.updateTemp(1e3); this.sun();
  }
  setSeason(s: Season): void { this.seasonTarget = SEASONS.indexOf(s); this.cycleSeasons = false; }
  get seasonName(): Season { return SEASONS[Math.round(this.season) % 4]!; }
  setWeather(w: Weather): void { this.weather = w; this.nextWeather = 200 + Math.random() * 260; }
  nextWeatherKey(): Weather { const l = this.planet.weather; const w = l[(l.indexOf(this.weather) + 1) % l.length]!; this.setWeather(w); return w; }
  /** Jump to the settled state of the current choice. */
  settle(): void {
    Object.assign(this.now, W[this.weather]); this.season = this.seasonTarget; this.wet = this.now.rain > 0 ? Math.min(1, 0.4 + this.now.rain) : 0; this.puddle = this.now.rain > 0.5 ? this.now.rain : 0;
    this.updateTemp(1e3); this.snowCover = this.snowTarget(); this.sun();
  }
  /** How quickly snow melts on warm glass. */
  get climateHeat(): number { return clamp((this.tempC + 12) / 30, 0.1, 1); }
  private winter(): number { const d = Math.abs(((this.season % 4) + 4) % 4 - 3); return this.planet.seasons ? clamp(1.15 - d * 1.5, 0, 1) : 0; }
  private snowTarget(): number {
    if (!this.planet.seasons) return 0;
    return clamp(Math.max(this.winter() * 0.72, this.now.snow > 0.05 ? 0.55 + this.now.snow * 0.45 : 0), 0, 1);
  }
  private updateTemp(k: number): void {
    const p = this.planet;
    let t = p.tempC;
    if (p.seasons) {
      const s = ((this.season % 4) + 4) % 4, i = Math.floor(s), f = s - i;
      t = SEASON_TEMP[i]! * (1 - f) + SEASON_TEMP[(i + 1) % 4]! * f + 5 * Math.sin(((this.hour - 9) / 24) * Math.PI * 2) - this.now.over * 2.5 + this.biomeTemp;
      if (this.now.snow > 0.1) t = Math.min(t, -2 - 6 * this.now.snow); else if (this.now.rain > 0.1) t = Math.max(t, 3);
    } else t += (p.id === 'moon' ? 95 : 12) * Math.sin(((this.hour - 9) / 24) * Math.PI * 2);
    this.tempC += (t - this.tempC) * Math.min(1, k);
  }
  private sun(): void {
    // latitude 47°, declination follows the season
    const lat = 0.82, dec = this.planet.seasons ? 0.38 * Math.sin(((this.season - 0.0) / 4) * Math.PI * 2 + 0.1) : 0.1;
    const H = ((this.hour - 12) / 24) * Math.PI * 2;
    const dir = (h: number, d: number, o: THREE.Vector3) => o.set(-Math.cos(d) * Math.sin(h) * -1, Math.sin(lat) * Math.sin(d) + Math.cos(lat) * Math.cos(d) * Math.cos(h), Math.cos(d) * Math.cos(h) * Math.sin(lat) - Math.sin(d) * Math.cos(lat)).normalize();
    dir(H, dec, this.sunDir); this.sunDir.applyAxisAngle(UP, 2.2);
    dir(H + Math.PI * 0.86, 0.22, this.moonDir); this.moonDir.applyAxisAngle(UP, 2.2);
  }

  update(dt: number): void {
    const p = this.planet;
    this.hour = (this.hour + (dt * this.timeScale * 24) / p.dayLengthS + 24) % 24;
    if (p.seasons) {
      if (this.cycleSeasons) { this.season = (this.season + dt / 420) % 4; this.seasonTarget = Math.round(this.season) % 4; }
      else { let d = this.seasonTarget - this.season; if (d > 2) d -= 4; if (d < -2) d += 4; this.season = (this.season + clamp(d, -dt * 0.22, dt * 0.22) + 4) % 4; }
    }
    if (this.autoWeather && (this.nextWeather -= dt) < 0) {
      const w = this.winter(), l = p.weather.filter(x => (x === 'snow' || x === 'blizzard' ? w > 0.5 : (x === 'rain' || x === 'drizzle' || x === 'storm') && p.seasons ? w < 0.5 : true));
      this.setWeather(Math.random() < 0.35 ? 'clear' : l[Math.floor(Math.random() * l.length)]!);
    }
    const t = W[this.weather], k = 1 - Math.exp(-dt / 7);
    for (const key of Object.keys(t) as (keyof Sky)[]) this.now[key] += (t[key] - this.now[key]) * k;
    this.wet = clamp(this.wet + dt * (this.now.rain > 0.03 ? (0.3 + this.now.rain) / 16 : -1 / 80), 0, this.now.rain > 0.03 ? Math.min(1, 0.45 + this.now.rain) : 1);
    this.puddle = clamp(this.puddle + dt * (this.now.rain > 0.4 ? this.now.rain / 45 : -1 / 150), 0, 1);
    const st = this.snowTarget(); this.snowCover += clamp(st - this.snowCover, -dt / 30, dt / 22);
    this.updateTemp(dt / 12); this.sun();
    // lightning
    this.flash *= Math.exp(-dt * 7); if (this.flash > 0.05 && Math.random() < dt * 9) this.flash = Math.min(1.6, this.flash + 0.6);
    this.boltAt = null;
    if (this.now.storm > 0.4 && (this.nextFlash -= dt) < 0) {
      this.nextFlash = 5 + Math.random() * 16; const d = 700 + Math.random() * 4200, a = Math.random() * Math.PI * 2;
      this.flash = 1.3 * Math.exp(-d / 5000); this.thunderIn = d / 340; this.thunderPower = Math.exp(-d / 2600); this.boltAt = new THREE.Vector3(Math.sin(a) * d, 0, -Math.cos(a) * d);
    }
  }
}
const UP = new THREE.Vector3(0, 1, 0);
export const WEATHER_LABEL: Record<Weather, string> = { clear: 'Clear', cloudy: 'Cloudy', fog: 'Fog', drizzle: 'Drizzle', rain: 'Heavy rain', storm: 'Thunderstorm', snow: 'Snow', blizzard: 'Blizzard', dust: 'Dust storm' };
