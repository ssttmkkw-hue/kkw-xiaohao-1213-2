/** Pause menu, plus the How-to-Play / Credits reading sheets. */
import type { SaveSlotView } from './api';
import { h, isOpen, open, setHtml, setText, esc } from './dom';
import { icon } from './icons';
import type { UiCtx } from './parts';

export interface PauseUi { el: HTMLElement; set(on: boolean, opts?: { canRestartEncounter: boolean; save: SaveSlotView; defeat?: boolean }): void; isOpen(): boolean; back(): boolean }

export function createPause(ctx: UiCtx): PauseUi {
  const { handlers } = ctx;
  const item = (label: string, iconName: string, act: () => void, extra = ''): HTMLButtonElement => {
    const b = h('button', `tr-menu-item ${extra}`, { type: 'button' }, h('span', null, null, h('i', 'tr-menu-ico', { html: icon(iconName) }), label));
    b.addEventListener('click', act);
    return b;
  };
  const resume = item('Resume', 'play', () => handlers.pause(false));
  const save = item('Save', 'save', () => handlers.saveGame());
  const load = item('Load', 'load', () => handlers.loadGame());
  const restartEnc = item('Restart Encounter', 'restart', () => handlers.restartEncounter());
  const restartAdv = item('Restart Adventure', 'flag', () => showConfirm(true), 'is-danger');
  const settings = item('Settings', 'gear', () => ctx.openSettings());
  const howto = item('How to Play', 'book', () => ctx.openInfo('howto'));
  const quit = item('Quit to Title', 'home', () => handlers.quitToTitle());
  const menu = h('nav', 'tr-menu', { 'aria-label': 'Pause menu' }, resume, save, load, restartEnc, restartAdv, settings, howto, quit);

  const slot = h('div', 'tr-pause-slot');
  const keys = h('p', 'tr-pause-keys', null,
    h('span', 'tr-key', { text: 'F5' }), ' quick save  ', h('span', 'tr-key', { text: 'F9' }), ' quick load  ', h('span', 'tr-key', { text: 'Esc' }), ' resume');

  const yes = h('button', 'tr-btn tr-btn--danger', { type: 'button' }, h('span', null, { text: 'Begin anew' }));
  const no = h('button', 'tr-btn tr-btn--primary', { type: 'button' }, h('span', null, { text: 'Keep playing' }));
  const confirm = h('div', 'tr-pause-confirm', { role: 'alertdialog', 'aria-label': 'Restart the adventure?', hidden: true },
    h('i', 'tr-pause-confirm-icon', { html: icon('hourglass') }),
    h('p', null, null, h('b', null, { text: 'Restart the whole adventure?' }), h('span', null, { text: 'The party returns to Lanternbrook and the story starts over. Your saved game is kept until you save again.' })),
    h('div', 'tr-pause-confirm-btns', null, no, yes));
  const showConfirm = (on: boolean): void => { confirm.hidden = !on; menu.hidden = on; slot.hidden = on; keys.hidden = on || panel.dataset.defeat === 'true'; if (on) no.focus({ preventScroll: true }); };
  yes.addEventListener('click', () => { showConfirm(false); handlers.restartAdventure(); });
  no.addEventListener('click', () => showConfirm(false));

  const heading = h('h2', 'tr-modal-title tr-gold-text', { text: 'Paused' });
  const fallen = h('p', 'tr-pause-fallen', { hidden: true, text: 'The lantern-light gutters. But tales like this one are told more than once.' });
  const panel = h('div', 'tr-modal tr-plate tr-pause', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Paused' },
    h('i', 'tr-corner'), h('i', 'tr-corner'), h('i', 'tr-corner'), h('i', 'tr-corner'),
    heading, h('div', 'tr-rule', null, h('i')), fallen, menu, confirm, slot, keys);
  const el = h('div', 'tr-scrim', { 'data-open': 'false' }, panel);

  return {
    el,
    set(on, opts): void {
      if (on) {
        showConfirm(false);
        const defeat = !!opts?.defeat;
        setText(heading, defeat ? 'The Party Has Fallen' : 'Paused'); fallen.hidden = !defeat;
        resume.hidden = defeat; save.hidden = defeat; keys.hidden = defeat; panel.dataset.defeat = String(defeat);
        restartEnc.hidden = !(opts?.canRestartEncounter ?? false);
        const s = opts?.save;
        load.disabled = !(s?.exists ?? false);
        setHtml(slot, s && s.exists
          ? `<i>${icon('book')}</i><span><small>Saved adventure</small><b>${esc(s.label)}</b><em>${esc(s.when)}</em></span>`
          : `<i>${icon('book')}</i><span><small>Saved adventure</small><b>Nothing saved yet</b><em>Press F5 at any time to keep your place.</em></span>`);
        if (!isOpen(el)) { open(el, true); (defeat ? (restartEnc.hidden ? load : restartEnc) : resume).focus({ preventScroll: true }); }
      } else open(el, false);
    },
    isOpen: () => isOpen(el),
    back(): boolean { if (!confirm.hidden) { showConfirm(false); return true; } return false; },
  };
}

// ───────────────────────── How to Play / Credits ─────────────────────────
export interface InfoUi { el: HTMLElement; open(kind: 'howto' | 'credits'): void; close(): void; isOpen(): boolean }

const K = (k: string): string => `<span class="tr-key">${k}</span>`;
const HOWTO = `
<section><h3>${icon('map')}The table</h3>
<p>The adventure unfolds on a hand-painted diorama. Click a tile to send the selected hero walking; click anything that glints — a door, a chest, a villager — to see what can be done with it.</p>
<p>Switch between the <b>Tabletop</b>, <b>Tactical</b> and <b>Immersive</b> views at the top right whenever you want a different seat.</p></section>
<section><h3>${icon('d20')}The dice decide</h3>
<p>Uncertain deeds are settled with a twenty-sided die plus your hero's talent, against a difficulty. When the prompt appears, <b>throw the dice</b> yourself — click it or press ${K('Space')}.</p>
<p>A natural <b>20</b> is a critical success. A natural <b>1</b> is a fumble, and usually a story.</p></section>
<section><h3>${icon('swords')}Battle</h3>
<p>Heroes and foes act in the order shown on the turn track. On a hero's turn, spend <b>movement</b> to walk and <b>action points</b> on abilities, then end the turn.</p>
<p>Abilities combine: chill a foe then bash it to shatter the ice; mark a target so no ally can miss it; fire melts frost and unmakes forest spirits.</p></section>
<section><h3>${icon('crown')}Companions</h3>
<p>Command all four heroes, or play one and give the others standing orders — follow, defend, focus your target, stay back, or heal first — from their cards on the party rail.</p></section>
<section class="tr-info-keys"><h3>${icon('hand')}Keys</h3>
<dl>
<div><dt>${K('1')}${K('2')}${K('3')}${K('4')}</dt><dd>Ready an ability</dd></div>
<div><dt>${K('E')} / ${K('Enter')}</dt><dd>End turn</dd></div>
<div><dt>${K('Tab')}</dt><dd>Next hero</dd></div>
<div><dt>${K('I')}</dt><dd>Open the satchel</dd></div>
<div><dt>${K('Space')}</dt><dd>Throw dice · continue dialogue</dd></div>
<div><dt>${K('Esc')}</dt><dd>Cancel · pause</dd></div>
<div><dt>${K('F5')} / ${K('F9')}</dt><dd>Quick save / load</dd></div>
<div><dt>Right-click</dt><dd>Cancel a readied ability</dd></div>
<div><dt>Drag · ${K('W')}${K('A')}${K('S')}${K('D')}</dt><dd>Slide the view</dd></div>
<div><dt>Right-drag · ${K('Z')}${K('X')} · ${K('R')}${K('F')}</dt><dd>Turn and tilt the view</dd></div>
<div><dt>Wheel · ${K('−')}${K('=')}</dt><dd>Zoom</dd></div>
<div><dt>${K('C')} · ${K('G')} · ${K('H')}</dt><dd>Next view · tile grid · find the hero</dd></div>
</dl></section>`;

const CREDITS = `
<section class="tr-info-wide"><p class="tr-info-lead">Tabletop Realms: The Lantern Realms is a small love letter to evenings spent around a table with friends, dice and a map that is slightly too big for it.</p></section>
<section><h3>${icon('sparkles')}Made from scratch</h3>
<p><b>Every piece of art and audio in this game is original and procedural.</b> The miniatures, boards, dice, candlelight, icons, music, voices and sound effects are generated by the game's own code — no third-party art, samples or recordings are used.</p></section>
<section><h3>${icon('book')}The adventure</h3>
<p><em>The Mystery of the Forgotten Lantern</em> — a tale in four chapters for a knight, a mage, a ranger and a cleric.</p></section>
<section><h3>${icon('feather')}Typefaces</h3>
<p><b>Cinzel</b> by Natanael Gama and <b>Cormorant Garamond</b> by Christian Thalmann, both under the SIL Open Font License.</p></section>
<section><h3>${icon('gear')}Built with</h3>
<p>three.js for the table, cannon-es for the tumble of the dice, TypeScript and Vite. Everything else is hand-written.</p></section>
<section class="tr-info-wide"><p class="tr-info-sign">Thank you for playing. Mind the candles.</p></section>`;

export function createInfo(): InfoUi {
  const title = h('h2', 'tr-info-title');
  const body = h('div', 'tr-info-body tr-scroll', { tabindex: 0 });
  const done = h('button', 'tr-btn tr-btn--ink', { type: 'button' }, h('span', null, { text: 'Close' }));
  const sheet = h('div', 'tr-info tr-parch', { role: 'dialog', 'aria-modal': 'true' }, title, h('div', 'tr-rule tr-rule--ink', null, h('i')), body, h('footer', null, null, done));
  const el = h('div', 'tr-scrim', { 'data-open': 'false' }, sheet);
  const close = (): void => open(el, false);
  done.addEventListener('click', close);
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
  return {
    el,
    open(kind): void {
      setText(title, kind === 'howto' ? 'How to Play' : 'Credits');
      sheet.setAttribute('aria-label', kind === 'howto' ? 'How to play' : 'Credits');
      sheet.dataset.kind = kind;
      setHtml(body, kind === 'howto' ? HOWTO : CREDITS);
      body.scrollTop = 0;
      open(el, true);
      done.focus({ preventScroll: true });
    },
    close,
    isOpen: () => isOpen(el),
  };
}
