/** Dice panel: the "throw" prompt, and the arithmetic of a roll once the 3D dice have settled. */
import type { DiceView } from './api';
import { esc, h, open, setHtml, signed } from './dom';
import { icon } from './icons';
import type { UiCtx } from './parts';

export interface DiceUi { el: HTMLElement; update(d: DiceView | null): void; canThrow(): boolean; throwNow(): void }

const WRY = ['The dice have opinions.', 'Best not to speak of it.', 'Somewhere, a goblin giggles.', 'Gravity wins this round.', 'A learning experience.'];
const GLORY = ['The table holds its breath.', 'Fortune leans in close.', 'One for the chronicle.', 'The candles flare.'];
const pick = (list: string[], seed: string): string => {
  let n = 0;
  for (let i = 0; i < seed.length; i++) n = (n * 31 + seed.charCodeAt(i)) >>> 0;
  return list[n % list.length];
};

export function createDice(ctx: UiCtx): DiceUi {
  const { handlers } = ctx;
  const label = h('div', 'tr-dice-label');
  const body = h('div', 'tr-dice-body');
  const throwBtn = h('button', 'tr-dice-throw', { type: 'button', 'aria-label': 'Throw the dice (Space)' },
    h('i', 'tr-dice-throw-die', { html: icon('d20') }), h('span', null, null, h('b', null, { text: 'Throw the dice' }), h('small', null, null, 'Click, or press ', h('span', 'tr-key', { text: 'Space' }))));
  const el = h('section', 'tr-dice tr-plate', { 'aria-label': 'Dice', 'aria-live': 'polite', 'data-open': 'false' }, h('i', 'tr-dice-rays'), label, throwBtn, body);
  let cur: DiceView | null = null;

  const canThrow = (): boolean => !!cur && cur.phase === 'awaiting' && cur.byPlayer;
  const throwNow = (): void => { if (canThrow()) handlers.throwDice(); };
  throwBtn.addEventListener('click', throwNow);

  function resultHtml(d: DiceView): string {
    const verdict = d.crit ? 'crit' : d.fumble ? 'fumble' : d.success === true ? 'ok' : d.success === false ? 'fail' : 'plain';
    const word = d.crit ? 'Critical!' : d.fumble ? 'Fumble' : d.success === true ? 'Success' : d.success === false ? 'Failure' : '';
    const quip = d.crit ? pick(GLORY, d.label) : d.fumble ? pick(WRY, d.label) : '';
    let math = '';
    if (d.natural !== undefined) {
      const mods = d.modifiers.length ? d.modifiers : d.modifier ? [{ label: 'Modifier', value: d.modifier }] : [];
      math = `<div class="tr-dice-math"><span class="tr-dice-nat" aria-label="Natural ${d.natural}">${icon('d20')}<b>${d.natural}</b></span>` +
        `<div class="tr-dice-sum">` +
        (mods.length ? `<ul>${mods.map((m) => `<li class="${m.value < 0 ? 'is-neg' : ''}"><b>${signed(m.value)}</b><span>${esc(m.label)}</span></li>`).join('')}</ul>` : '<ul><li><span>No modifiers</span></li></ul>') +
        `</div>` +
        `<div class="tr-dice-total"><small>Total</small><b>${d.total ?? d.natural + d.modifier}</b>${d.target !== undefined ? `<span>vs ${esc(d.targetLabel ?? 'Target')} <b>${d.target}</b></span>` : ''}</div></div>`;
    }
    const verdictHtml = word ? `<div class="tr-dice-verdict">${d.crit ? icon('sparkles') : ''}<b>${word}</b>${d.crit ? icon('sparkles') : ''}${quip ? `<small>${quip}</small>` : ''}</div>` : '';
    const extra = d.extra.length ? `<div class="tr-dice-extra">${d.extra.map((x) => `<span class="tr-dice-x"><i>${esc(x.die)}</i><b>${x.value}</b>${x.label ? `<em>${esc(x.label)}</em>` : ''}</span>`).join('')}</div>` : '';
    el.dataset.verdict = verdict;
    return math + verdictHtml + extra;
  }

  return {
    el,
    canThrow,
    throwNow,
    update(d): void {
      cur = d;
      open(el, !!d);
      if (!d) return;
      el.dataset.phase = d.phase;
      setHtml(label, esc(d.label).replace(' — ', '<i> — </i>'));
      throwBtn.hidden = !(d.phase === 'awaiting' && d.byPlayer);
      if (d.phase === 'result') setHtml(body, resultHtml(d));
      else {
        el.dataset.verdict = 'none';
        setHtml(body, d.phase === 'rolling' || !d.byPlayer ? `<div class="tr-dice-rolling">${icon('d20')}<span>${d.byPlayer ? 'The dice tumble' : 'The foe rolls'}<i>.</i><i>.</i><i>.</i></span></div>` : '');
      }
      body.hidden = d.phase === 'awaiting' && d.byPlayer;
    },
  };
}
