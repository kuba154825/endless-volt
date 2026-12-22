// dev helper: node tools/look.mjs shots.json  -> renders look-dev frames from .tmp/look.html
import { launch, serve } from './browser.mjs';
import { readFileSync } from 'node:fs';
const shots = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const s = await serve(), { browser, page } = await launch({ width: 960, height: 540 });
page.on('console', m => { if (!/vite/.test(m.text())) console.log(m.text().slice(0, 1500)); }); page.on('pageerror', e => console.log('ERR', e.stack));
await page.goto(s.url + '.tmp/look.html'); await page.waitForFunction(() => window.ok, null, { timeout: 30000 });
for (const [name, o, w] of shots) { const t = Date.now(); const r = await page.evaluate(([a, b]) => window.set(a, b), [o, w]); console.log(name, JSON.stringify(r), Date.now() - t, 'ms'); await page.screenshot({ path: `.tmp/${name}.png` }); }
await browser.close(); await s.close(); process.exit(0);
