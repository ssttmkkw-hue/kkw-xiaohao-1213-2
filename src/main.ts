import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/600-italic.css';
import { Game } from './game/game';

function fatal(message: string): void {
  const el = document.getElementById('fatal')!;
  el.style.display = 'grid';
  el.textContent = message;
}

async function boot(): Promise<void> {
  const host = document.getElementById('app')!, canvas = document.getElementById('scene') as HTMLCanvasElement;
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) { fatal('Tabletop Realms needs WebGL 2. Please try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration enabled.'); return; }
  const game = new Game(host, canvas);
  (window as unknown as { __tr: Game }).__tr = game;
  await game.init();
  document.getElementById('boot')?.remove();
}
boot().catch((e) => { console.error(e); fatal(`Something went wrong while setting the table: ${e instanceof Error ? e.message : String(e)}`); });
