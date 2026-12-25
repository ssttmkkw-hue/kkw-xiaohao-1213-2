import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/600-italic.css';
import { Game } from './game/game';
import { createUi } from './ui';

function fatal(message: string): void {
  const el = document.getElementById('fatal')!;
  el.style.display = 'grid';
  el.textContent = message;
}

async function boot(): Promise<void> {
  const host = document.getElementById('app')!, canvas = document.getElementById('scene') as HTMLCanvasElement;
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) { fatal('Tabletop Realms needs WebGL 2. Please try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled.'); return; }
  const game = new Game(host, canvas, createUi);
  (window as unknown as { __tr: Game }).__tr = game;
  // optional URL switches for testing: ?quality=performance|balanced|high|ultra  ?perf (statistics line)
  const q = new URLSearchParams(location.search), quality = q.get('quality');
  await game.init();
  if (quality === 'performance' || quality === 'balanced' || quality === 'high' || quality === 'ultra') game.settings.set({ quality });
  if (q.has('perf')) {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:50;padding:3px 10px;border-radius:6px;background:rgba(10,8,6,.7);color:#e8dcc0;font:12px ui-monospace,monospace;pointer-events:none;white-space:nowrap';
    document.body.appendChild(el);
    setInterval(() => { const s = game.stats(); el.textContent = `${s.fps.toFixed(s.fps < 10 ? 1 : 0)} fps · ${s.frameMs.toFixed(1)} ms · ${s.drawCalls} draws · ${(s.triangles / 1000).toFixed(0)}k tris · ${s.quality} · ${s.pixels}${Object.entries(game.buildMs).map(([k, v]) => ` · ${k} built in ${v} ms`).join('')}`; }, 500);
  }
  document.getElementById('boot')?.remove();
}
boot().catch((e) => { console.error(e); fatal(`Something went wrong while setting the table: ${e instanceof Error ? e.message : String(e)}`); });
