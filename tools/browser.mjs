// Launches an installed Chromium browser (GPU, headless) with a throw-away profile for automated checks.
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
const local = process.env.LOCALAPPDATA ?? '';
const candidates = [process.env.EV_BROWSER,
  `${local}/BraveSoftware/Brave-Browser/Application/brave.exe`,
  'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
export async function launch({ width = 1280, height = 720, args = [] } = {}) {
  const executablePath = candidates.find(p => p && existsSync(p));
  if (!executablePath) throw new Error('No Chromium browser found; set EV_BROWSER');
  const browser = await chromium.launch({ executablePath, headless: true, args: [
    '--headless=new', '--ignore-gpu-blocklist', '--enable-gpu', '--force_high_performance_gpu', '--use-angle=d3d11',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--enable-precise-memory-info', ...args] });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  return { browser, page };
}
export async function serve(port = 5199) {
  const s = await createServer({ server: { port, strictPort: false, hmr: false }, logLevel: 'error' });
  await s.listen();
  return { url: s.resolvedUrls.local[0], close: () => s.close() };
}
