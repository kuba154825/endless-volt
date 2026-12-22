// Automated 30-minute autodrive: 1800 simulated seconds under time-warp, checking for gaps, crashes, NaN, resets and leaks.
// node tools/soak.mjs [planet] [minutes] [warp]
import { launch } from './browser.mjs';
import { preview } from 'vite';
const planet = process.argv[2] ?? 'earth', minutes = +(process.argv[3] ?? 30), warp = +(process.argv[4] ?? 24);
const s = await preview({ preview: { port: +(process.env.PORT ?? 5301) }, logLevel: 'error' }), url = s.resolvedUrls.local[0];
const { browser, page } = await launch({ width: 1280, height: 720, args: ['--js-flags=--expose-gc'] }); const problems = [];
page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/ReadPixels/.test(m.text())) problems.push(m.text().slice(0, 300)); }); page.on('pageerror', e => problems.push(e.stack));
await page.goto(`${url}?debug&seed=4242&quality=${process.env.Q ?? 'medium'}&planet=${planet}`); await page.waitForFunction(() => window.volt?.state.started, null, { timeout: 60000 });
await page.evaluate(([w, tr]) => { const g = volt; g.settings.cruise = 100; g.auto.cruise = 100 / 3.6; g.setup({ camera: 1, auto: true, speed: 20, traffic: tr }); g.climate.autoWeather = true; g.climate.cycleSeasons = true; g.settings.dynamicResolution = false;
  window.S = { gaps: 0, off: 0, maxD: 0, resets: 0, nan: 0, t: 0, lastS: g.state.s, stuck: 0, log: [], seen: new Set() }; const S = window.S, ray = () => { const v = g.vehicle, w = g.world; if (!w.ready(v.position.x, v.position.z, g.ground.s)) S.gaps++; };
  const step = g.climate.update.bind(g.climate); g.climate.update = dt => { S.t += dt; step(dt); const st = g.ground; S.seen.add(g.climate.weather + '/' + g.climate.seasonName); if (!Number.isFinite(g.vehicle.speed + g.vehicle.position.y)) S.nan++; if (Math.abs(st.d) > w0) S.off++; S.maxD = Math.max(S.maxD, Math.abs(st.d)); ray(); const note = k => { if (S.log.length < 14 && S.t - (S.lastNote ?? -99) > 4) { S.lastNote = S.t; S.log.push({ k, t: +S.t.toFixed(0), s: +st.s.toFixed(1), d: +st.d.toFixed(2), v: +(g.vehicle.speed * 3.6).toFixed(1), gap: +Math.min(999, g.traffic.ahead.gap).toFixed(1), gv: g.traffic.ahead.speed, thr: g.controls.throttle, brk: g.controls.brake, want: g.auto.target, w: g.climate.weather, snow: +g.climate.snowCover.toFixed(2), grip: g.vehicle.wheels[0].ground.grip, y: g.world.terrain.road.at(st.s, {}).g }); } };
    if (g.vehicle.speed < 1) { S.stuck += dt; if (S.t > 20) note('stuck'); } if (Math.abs(st.d) > w0) note('off'); if (g.vehicle.powertrain.battery.soc < 0.06) { S.resets++; g.vehicle.recharge(); } if (!g.auto.on) { g.auto.engage(0); S.reengaged = (S.reengaged ?? 0) + 1; } };
  const w0 = g.world.terrain.road.halfWidth; g.timeWarp = w; }, [warp, process.env.TRAFFIC !== '0']);
const t0 = Date.now(), samples = []; let last = -1;
for (;;) {
  await page.waitForTimeout(3000); const r = await page.evaluate(() => { globalThis.gc?.(); const s = volt.state; return { t: S.t, km: s.trip, heap: s.heap / 1e6, geos: s.geos, tex: s.tex, pend: s.pending, v: s.v, tiles: s.world.tiles, gaps: S.gaps, off: S.off }; });
  samples.push(r); if (Math.floor(r.t / 300) !== last) { last = Math.floor(r.t / 300); console.log(`${(r.t / 60).toFixed(1)} min  ${r.km.toFixed(1)} km  ${r.v.toFixed(0)} km/h  heap ${r.heap.toFixed(0)} MB  geometries ${r.geos}  textures ${r.tex}  pending ${r.pend}`); }
  if (r.t >= minutes * 60 || Date.now() - t0 > 240000 || problems.length > 5) break;
}
const f = await page.evaluate(() => ({ ...S, seen: [...S.seen].length, dist: volt.state.trip })); const q = samples.filter(x => x.t > 300), a = q.slice(0, Math.ceil(q.length / 3)), b = q.slice(-Math.ceil(q.length / 3)), mean = (l, k) => l.reduce((x, y) => x + y[k], 0) / l.length;
const res = { simulatedMinutes: +(f.t / 60).toFixed(1), realSeconds: Math.round((Date.now() - t0) / 1000), km: +f.dist.toFixed(1), framesWithGap: f.gaps, framesOffRoad: f.off, maxLateral: +f.maxD.toFixed(2), recharges: f.resets, stuckSeconds: Math.round(f.stuck), reengaged: f.reengaged ?? 0, weatherSeasonCombos: f.seen, notes: f.log, heapGrowthMB: +(mean(b, 'heap') - mean(a, 'heap')).toFixed(1), geometryGrowth: Math.round(mean(b, 'geos') - mean(a, 'geos')), textureGrowth: Math.round(mean(b, 'tex') - mean(a, 'tex')), problems };
console.log(JSON.stringify(res, null, 1)); await browser.close(); await s.close(); process.exit(problems.length || f.nan ? 1 : 0);
