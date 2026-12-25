/**
 * Director harness: runs the real game (engine, presenter, dice, audio, boards) with a text-only stand-in for the HUD.
 * Used for automated playthroughs and for debugging the 3D layer in isolation.
 *   dev/play.html?auto=1&fast=1&spirit=befriend   — start a new game and let the scripted player finish it
 */
import { Game } from '../game/game';
import type { GameUi, HudModel, UiHandlers } from '../ui/api';

const q = new URLSearchParams(location.search);
const dbg = document.getElementById('dbg')!;
const lines: string[] = [];
const say = (s: string) => { lines.push(s); if (lines.length > 14) lines.shift(); };
let last: HudModel | null = null;
function stubUi(parent: HTMLElement, _h: UiHandlers): GameUi {
  const root = document.createElement('div'); parent.appendChild(root);
  const paint = () => {
    const m = last;
    dbg.textContent = (m ? `${m.boardName} · ch ${m.chapter} · ${m.mode}${m.round ? ` · round ${m.round}` : ''}${m.busy ? ' · busy' : ''}\n` +
      m.party.map((p) => `${p.active ? '▶' : p.selected ? '•' : ' '} ${p.name} ${p.hp}/${p.maxHp} ap${p.ap} mv${p.movesLeft} ${p.statuses.map((s) => s.name).join(',')}`).join('\n') +
      (m.dialogue ? `\n\n${m.dialogue.speaker || '—'}: ${m.dialogue.text}` : '') + (m.choice ? `\n\n? ${m.choice.prompt}\n${m.choice.options.map((o, i) => ` ${i + 1}. ${o.label}`).join('\n')}` : '') +
      (m.dice ? `\n\n[dice ${m.dice.phase}] ${m.dice.label} ${m.dice.natural ?? ''} → ${m.dice.total ?? ''} vs ${m.dice.target ?? ''}` : '') + `\n${m.hint}\n\n` : '') + lines.join('\n');
  };
  return {
    root, pointerOverUi: false,
    showLoading: (p, l) => { say(`loading ${(p * 100) | 0}% ${l}`); paint(); },
    showTitle: (o) => { say(`title: continue=${o.canContinue} heroes=${o.heroes.length}`); paint(); },
    showHud: () => say('hud'),
    update: (m) => { last = m; paint(); },
    banner: (k, t, s, hold = 1) => { say(`[${k}] ${t}${s ? ` — ${s}` : ''}`); paint(); return new Promise((r) => setTimeout(r, q.has('fast') ? 30 : hold * 400)); },
    toast: (t, k) => { say(`(${k ?? 'info'}) ${t}`); paint(); },
    showSummary: (v) => { say(`SUMMARY ${v.outcome}: ${v.title} · ${v.stats.map((s) => `${s.label} ${s.value}`).join(' · ')}`); paint(); },
    setPaused: (on) => say(`paused=${on}`),
    applySettings: () => {},
    setCinematic: () => {},
    dispose: () => root.remove(),
  };
}

const game = new Game(document.getElementById('app')!, document.getElementById('scene') as HTMLCanvasElement, stubUi);
const w = window as unknown as { __tr: Game; __done?: unknown; __err?: string };
w.__tr = game;
window.addEventListener('error', (e) => { w.__err = String(e.message); say(`ERROR ${e.message}`); });
window.addEventListener('unhandledrejection', (e) => { w.__err = String(e.reason); say(`REJECT ${e.reason}`); });
if (q.has('quality')) game.settings.set({ quality: q.get('quality') as 'performance' });
if (q.has('quick')) game.settings.set({ quickDice: true });
if (q.has('turbo')) game.fastFactor = Number(q.get('turbo')) || 12;
game.init().then(async () => {
  (w as unknown as { __ready: boolean }).__ready = true;
  if (!q.has('new') && !q.has('auto')) return;
  game.h.newGame({ controlMode: (q.get('control') as 'full') ?? 'full', heroId: q.get('hero') ?? 'knight' });
  if (!q.has('auto')) return;
  await new Promise((r) => setTimeout(r, 1500));
  while (game.busy) await new Promise((r) => setTimeout(r, 100));
  const res = await game.autoplay({ fast: q.has('fast'), spirit: (q.get('spirit') as 'befriend') ?? 'befriend', maxSteps: Number(q.get('steps') ?? 4000) });
  w.__done = res; say(`AUTOPLAY DONE ${JSON.stringify(res)}`);
}).catch((e) => { w.__err = String(e); console.error(e); });
