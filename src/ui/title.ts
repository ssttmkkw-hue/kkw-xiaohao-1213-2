/** Loading screen, title menu and the "gather the party" adventure setup. */
import type { GameUi } from './api';
import { clamp, cls, esc, h, isOpen, keyed, open, setAttr, setHtml, setText } from './dom';
import { icon } from './icons';
import type { UiCtx } from './parts';

type TitleOpts = Parameters<GameUi['showTitle']>[0];
type HeroPick = TitleOpts['heroes'][number];

export interface TitleUi {
  el: HTMLElement;
  showLoading(progress: number, label: string): void;
  showTitle(opts: TitleOpts): void;
  hide(): void;
  isOpen(): boolean;
  /** Escape: step back from setup to the menu; true if handled */
  back(): boolean;
  /** dev / deep-link: open the setup step directly */
  openSetup(mode?: 'full' | 'companions', heroId?: string): void;
}

export function createTitle(ctx: UiCtx): TitleUi {
  const { handlers } = ctx;

  // ───────── loading ─────────
  const loadFill = h('i');
  const loadLabel = h('p', 'tr-loading-label');
  const loadBar = h('div', 'tr-loading-bar', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 }, loadFill);
  const loading = h('div', 'tr-loading', { 'data-open': 'false' },
    h('div', 'tr-loading-inner', null,
      h('i', 'tr-loading-crest', { html: icon('lantern') }),
      h('h1', 'tr-loading-title', null, h('span', null, { text: 'Tabletop' }), h('b', 'tr-gold-text', { text: 'Realms' })),
      loadBar, loadLabel));

  // ───────── title ─────────
  const embers = h('div', 'tr-embers', { 'aria-hidden': 'true' });
  for (let i = 0; i < 22; i++) {
    const r = (n: number): number => { const x = Math.sin((i + 1) * 12.9898 * n) * 43758.5453; return x - Math.floor(x); };
    const e = h('i');
    e.style.cssText = `left:${(r(1) * 100).toFixed(1)}%;--d:${(7 + r(2) * 9).toFixed(1)}s;--w:${(-2 + r(3) * 4).toFixed(1)}rem;--s:${(0.14 + r(4) * 0.2).toFixed(2)}rem;animation-delay:${(-r(5) * 16).toFixed(1)}s;`;
    embers.append(e);
  }
  const btnNew = h('button', 'tr-menu-item', { type: 'button' }, h('span', null, { text: 'New Adventure' }));
  const contLabel = h('small');
  const btnCont = h('button', 'tr-menu-item', { type: 'button' }, h('span', null, { text: 'Continue' }), contLabel);
  const btnSettings = h('button', 'tr-menu-item', { type: 'button' }, h('span', null, { text: 'Settings' }));
  const btnHow = h('button', 'tr-menu-item', { type: 'button' }, h('span', null, { text: 'How to Play' }));
  const btnCredits = h('button', 'tr-menu-item', { type: 'button' }, h('span', null, { text: 'Credits' }));
  const version = h('p', 'tr-title-ver');
  const menu = h('nav', 'tr-menu tr-title-menu', { 'aria-label': 'Main menu' }, btnNew, btnCont, btnSettings, btnHow, btnCredits);
  const titleCol = h('div', 'tr-title-col', null,
    h('i', 'tr-title-crest', { html: icon('lantern') }),
    h('h1', 'tr-title-logo', { 'aria-label': 'Tabletop Realms' }, h('span', 'tr-title-top', { text: 'Tabletop' }), h('span', 'tr-title-main tr-gold-text', { text: 'Realms' })),
    h('div', 'tr-rule', null, h('i')),
    h('p', 'tr-title-sub', { text: 'The Mystery of the Forgotten Lantern' }),
    menu, version);
  const title = h('div', 'tr-title', { 'data-open': 'false' }, h('div', 'tr-title-shade'), embers, titleCol);

  // ───────── setup ─────────
  let opts: TitleOpts | null = null;
  let mode: 'full' | 'companions' = 'full';
  let heroId = '';
  const modeFull = h('button', 'tr-mode', { type: 'button', role: 'radio' },
    h('i', 'tr-mode-icon', { html: icon('crown') }), h('span', null, null, h('b', null, { text: 'Full Party Control' }), h('small', null, { text: 'Command all four heroes yourself — every move, every spell. The classic tactical experience.' })));
  const modeComp = h('button', 'tr-mode', { type: 'button', role: 'radio' },
    h('i', 'tr-mode-icon', { html: icon('swap') }), h('span', null, null, h('b', null, { text: 'Hero + AI Companions' }), h('small', null, { text: 'Play one hero. Your companions act on their own and follow the standing orders you give them.' })));
  const picks = h('div', 'tr-picks', { role: 'radiogroup', 'aria-label': 'Choose your hero' });
  const pickNote = h('p', 'tr-setup-note');
  const btnBack = h('button', 'tr-btn tr-btn--quiet', { type: 'button' }, h('i', null, { html: icon('chevron-left') }), h('span', null, { text: 'Back' }));
  const btnBegin = h('button', 'tr-btn tr-btn--primary tr-setup-begin', { type: 'button' }, h('span', null, { text: 'Begin the Adventure' }));
  const setup = h('div', 'tr-setup', { 'data-open': 'false' },
    h('div', 'tr-setup-inner', null,
      h('header', 'tr-setup-head', null, h('h2', 'tr-gold-text', { text: 'Gather the Party' }), h('p', null, { text: 'Four travellers stand at the edge of Lanternbrook. How will you guide them?' })),
      h('div', 'tr-modes', { role: 'radiogroup', 'aria-label': 'Control mode' }, modeFull, modeComp),
      h('div', 'tr-rule', null, h('i')),
      picks, pickNote,
      h('footer', 'tr-setup-foot', null, btnBack, btnBegin)));

  function renderSetup(): void {
    if (!opts) return;
    setAttr(modeFull, 'aria-checked', mode === 'full' ? 'true' : 'false');
    setAttr(modeComp, 'aria-checked', mode === 'companions' ? 'true' : 'false');
    cls(picks, 'is-full', mode === 'full');
    keyed<HeroPick>(picks, opts.heroes, (x) => x.id,
      (x) => h('button', 'tr-pick tr-parch', { type: 'button', role: 'radio', 'data-id': x.id },
        h('span', 'tr-pick-art'), h('span', 'tr-pick-ribbon'), h('span', 'tr-pick-body', null, h('b'), h('em'), h('span', 'tr-pick-role'), h('small'))),
      (card, x) => {
        const [art, ribbon, body] = Array.from(card.children) as HTMLElement[];
        setHtml(art, x.portrait ? `<img src="${esc(x.portrait)}" alt="" draggable="false">` : `<span>${esc(x.name[0] ?? '?')}</span>`);
        const mine = mode === 'companions' && x.id === heroId;
        setText(ribbon, mode === 'full' ? '' : mine ? 'Your hero' : 'Companion');
        cls(card, 'is-mine', mine);
        cls(card, 'is-other', mode === 'companions' && !mine);
        setText(body.children[0], x.name);
        setText(body.children[1], x.title);
        setText(body.children[2], x.role);
        setText(body.children[3], x.personality);
        setAttr(card, 'aria-checked', mine ? 'true' : 'false');
        setAttr(card, 'aria-label', `${x.name}, ${x.title}, ${x.role}. ${x.personality}`);
        setAttr(card, 'tabindex', mode === 'full' ? '-1' : '0');
      });
    const me = opts.heroes.find((x) => x.id === heroId);
    setText(pickNote, mode === 'full' ? 'You will command the whole fellowship. Switch at any time from the party rail.' : `You will play ${me?.name ?? 'your chosen hero'}. Choose a different hero by selecting their card.`);
  }
  modeFull.addEventListener('click', () => { mode = 'full'; renderSetup(); });
  modeComp.addEventListener('click', () => { mode = 'companions'; if (!heroId && opts) heroId = opts.heroes[0]?.id ?? ''; renderSetup(); });
  picks.addEventListener('click', (e) => {
    const id = (e.target as Element).closest<HTMLElement>('.tr-pick')?.dataset.id;
    if (!id) return;
    heroId = id; mode = 'companions'; renderSetup();
  });
  btnBack.addEventListener('click', () => { open(setup, false); open(title, true); });
  btnBegin.addEventListener('click', () => {
    if (!opts) return;
    handlers.newGame({ controlMode: mode, heroId: heroId || opts.heroes[0]?.id || '' });
  });

  function openSetup(m?: 'full' | 'companions', id?: string): void {
    if (!opts) return;
    if (m) mode = m;
    if (id) heroId = id;
    if (!heroId) heroId = opts.heroes[0]?.id ?? '';
    renderSetup();
    open(title, false); open(loading, false); open(setup, true);
  }
  btnNew.addEventListener('click', () => openSetup());
  btnCont.addEventListener('click', () => handlers.continueGame());
  btnSettings.addEventListener('click', () => ctx.openSettings());
  btnHow.addEventListener('click', () => ctx.openInfo('howto'));
  btnCredits.addEventListener('click', () => ctx.openInfo('credits'));

  const el = h('div', 'tr-layer tr-screen', null, title, setup, loading);

  return {
    el,
    showLoading(progress, label): void {
      const p = clamp(progress > 1 ? progress / 100 : progress, 0, 1);
      loadFill.style.width = `${(p * 100).toFixed(1)}%`;
      setAttr(loadBar, 'aria-valuenow', String(Math.round(p * 100)));
      setText(loadLabel, label);
      open(title, false); open(setup, false); open(loading, true);
    },
    showTitle(o): void {
      opts = o;
      btnCont.disabled = !o.canContinue;
      setText(contLabel, o.canContinue ? o.continueLabel : 'No saved adventure yet');
      setText(version, `${o.version} · original art, music & sound, made procedurally`);
      if (!o.heroes.some((x) => x.id === heroId)) heroId = o.heroes[0]?.id ?? '';
      open(loading, false); open(setup, false); open(title, true);
    },
    hide(): void { open(loading, false); open(title, false); open(setup, false); },
    isOpen: () => isOpen(title) || isOpen(setup) || isOpen(loading),
    back(): boolean {
      if (isOpen(setup)) { open(setup, false); open(title, true); return true; }
      return false;
    },
    openSetup,
  };
}
