// node tools/run-shots.mjs <list.json> <outDir>: drives the real game through a list of states and saves screenshots.
import { launch, serve } from './browser.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
const list = JSON.parse(readFileSync(process.argv[2], 'utf8')), out = process.argv[3] ?? '.tmp/shots', W = +(process.env.W ?? 1280), H = +(process.env.H ?? 720);
mkdirSync(out, { recursive: true });
const s = await serve(+(process.env.PORT ?? 5201)), { browser, page } = await launch({ width: W, height: H });
let bad = 0;
page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall due to ReadPixels/.test(m.text())) { bad++; console.log(`[${m.type()}]`, m.text().slice(0, 2500)); } }); page.on('pageerror', e => { bad++; console.log('ERR', e.stack?.slice(0, 1500)); });
const t0 = Date.now(); await page.goto(`${s.url}?seed=${process.env.SEED ?? 11}&quality=${process.env.Q ?? 'high'}`);
try { await page.waitForFunction(() => window.volt?.state.started, null, { timeout: 45000 }); } catch { console.log('did not start', await page.evaluate(() => ({ r: window.volt?.ready, st: window.volt?.state }))); }
console.log('playable after', Date.now() - t0, 'ms (dev server)');
await page.evaluate(() => { volt.settings.dynamicResolution = false; volt.settings.dayCycle = false; volt.climate.timeScale = 0; });
for (const [name, o, wait = 1.6, warp = 1] of list) {
  if (o.find) o.s = await page.evaluate(([f, b, long, off]) => { const g = volt, P = { ...g.params(), biome: b ?? g.settings.biome }; const T = new g.world.terrain.constructor(P); T.road.indexAtZ(-26000); const l = T.road.featuresNear(-26000, 0, 0).filter(x => x.type === f && x.s0 > 200 && (!long || x.len > 60)).sort((x, y) => x.s0 - y.s0); return l.length ? l[0].s0 + (off ?? -30) : 300; }, [o.find, o.biome, o.long, o.off]);
  await page.evaluate(([a]) => { volt.setup(a); volt.timeWarp = 1; }, [o]);
  await page.waitForFunction(() => volt.state.started && volt.world.pending < 3, null, { timeout: 30000 }).catch(() => console.log('slow', name));
  if (o.speed || o.look || o.soc !== undefined) await page.evaluate(([a]) => volt.setup({ speed: a.speed, look: a.look, soc: a.soc, auto: a.auto, hour: a.hour }), [o]);
  await page.evaluate(w => { volt.timeWarp = w; }, warp); await page.waitForTimeout(wait * 1000); await page.evaluate(() => { volt.timeWarp = 1; });
  if (!process.env.UI) await page.evaluate(() => { document.getElementById('ui').style.display = 'none'; });
  await page.waitForTimeout(120); await page.screenshot({ path: `${out}/${name}.png` });
  const st = await page.evaluate(() => volt.state); console.log(name, `v=${st.v.toFixed(0)} s=${st.s.toFixed(0)} d=${st.d.toFixed(1)} ms=${st.ms.toFixed(1)} calls=${st.calls} tris=${(st.tris / 1e6).toFixed(2)}M exp=${st.exp.toFixed(2)} T=${st.temp.toFixed(0)}`);
}
await browser.close(); await s.close(); console.log('console problems:', bad); process.exit(0);
