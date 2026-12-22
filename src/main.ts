import { Game } from './game/game';

// read before the game rewrites the address into a shareable link
const debug = import.meta.env.DEV || new URLSearchParams(location.search).has('debug');
const canvas = document.getElementById('view') as HTMLCanvasElement;
function fail(e: unknown): void {
  const p = document.querySelector('.boot p') ?? document.body.appendChild(document.createElement('p'));
  p.textContent = 'Endless Volt needs WebGL 2 with hardware acceleration. Please update your browser or enable graphics acceleration, then reload.';
  console.error(e);
}
try {
  const game = new Game(canvas);
  if (debug) (window as unknown as { volt: Game }).volt = game;
  const loop = (t: number) => { requestAnimationFrame(loop); game.tick(t); };
  requestAnimationFrame(loop);
  game.load().then(() => { const wait = () => (game.state.started ? game.ui.ready() : setTimeout(wait, 40)); wait(); }, fail);
} catch (e) { fail(e); }
