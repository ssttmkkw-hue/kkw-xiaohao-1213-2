/** End-of-adventure chronicle: outcome, epilogue, the party, decisions, secrets and statistics. */
import type { SummaryView } from './api';
import { esc, h, isOpen, open, rich, setHtml } from './dom';
import { icon } from './icons';
import { ringHtml, type UiCtx } from './parts';

export interface SummaryUi { el: HTMLElement; show(v: SummaryView): void; hide(): void; isOpen(): boolean }

export function createSummary(ctx: UiCtx): SummaryUi {
  const { handlers } = ctx;
  const head = h('header', 'tr-sum-head');
  const left = h('div', 'tr-sum-left tr-scroll', { tabindex: 0 });
  const right = h('div', 'tr-sum-right tr-scroll', { tabindex: 0 });
  const again = h('button', 'tr-btn tr-btn--ink', { type: 'button' }, h('i', null, { html: icon('restart') }), h('span', null, { text: 'Play Again' }));
  const title = h('button', 'tr-btn tr-btn--ink', { type: 'button' }, h('i', null, { html: icon('home') }), h('span', null, { text: 'Return to Title' }));
  const time = h('span', 'tr-sum-time');
  again.addEventListener('click', () => handlers.restartAdventure());
  title.addEventListener('click', () => handlers.quitToTitle());
  const sheet = h('article', 'tr-sum tr-parch', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Adventure summary' },
    head, h('div', 'tr-sum-cols', null, left, h('i', 'tr-sum-div'), right), h('footer', 'tr-sum-foot', null, time, h('span', 'tr-sum-btns', null, title, again)));
  const el = h('div', 'tr-scrim tr-sum-scrim', { 'data-open': 'false' }, sheet);

  return {
    el,
    show(v): void {
      const bad = /defeat|fall|lost|dark/i.test(v.outcome) && !/victor|triumph|restored/i.test(v.outcome);
      sheet.dataset.tone = bad ? 'defeat' : 'victory';
      const missing = v.secrets.total - v.secrets.found.length;
      setHtml(head, `<span class="tr-sum-outcome">${esc(v.outcome)}</span><h1>${esc(v.title)}</h1><div class="tr-rule tr-rule--ink"><i></i></div>`);
      setHtml(left,
        `<div class="tr-sum-epilogue">${v.epilogue.map((p) => `<p>${rich(p)}</p>`).join('')}</div>` +
        (v.decisions.length ? `<h3>${icon('feather')}Choices that shaped the tale</h3><ul class="tr-sum-list">${v.decisions.map((d) => `<li>${rich(d)}</li>`).join('')}</ul>` : '') +
        '');
      setHtml(right,
        `<h3>${icon('crown')}The fellowship</h3><div class="tr-sum-heroes">${v.heroes.map((x) => `<div class="tr-sum-hero">${ringHtml(x.portrait, x.name)}<div><b>${esc(x.name)}</b>${x.lines.map((l) => `<span>${rich(l)}</span>`).join('')}</div></div>`).join('')}</div>` +
        `<h3>${icon('d20')}By the numbers</h3><dl class="tr-sum-stats">${v.stats.map((s) => `<div><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`).join('')}</dl>` +
        `<h3>${icon('eye')}Secrets uncovered <b>${v.secrets.found.length} / ${v.secrets.total}</b></h3>` +
        (v.secrets.found.length ? `<ul class="tr-sum-list tr-sum-list--secret">${v.secrets.found.map((d) => `<li>${rich(d)}</li>`).join('')}</ul>` : `<p class="tr-sum-none">None this time — Lanternbrook keeps its secrets well.</p>`) +
        (missing > 0 ? `<p class="tr-sum-none">${missing} still wait${missing === 1 ? 's' : ''} to be found.</p>` : ''));
      setHtml(time, `${icon('hourglass')}<span>Time at the table</span><b>${esc(v.playTime)}</b>`);
      left.scrollTop = 0; right.scrollTop = 0;
      if (!isOpen(el)) { open(el, true); again.focus({ preventScroll: true }); }
    },
    hide(): void { open(el, false); },
    isOpen: () => isOpen(el),
  };
}
