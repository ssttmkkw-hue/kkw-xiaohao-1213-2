/** Banners (chapter cards, combat, boss, victory …), toasts and the cinematic letterbox. */
import type { BannerKind } from './api';
import { esc, h, open } from './dom';
import { icon } from './icons';
import type { UiCtx } from './parts';

export interface Overlays {
  banners: HTMLElement; toasts: HTMLElement; cine: HTMLElement;
  banner(kind: BannerKind, title: string, subtitle?: string, holdSeconds?: number): Promise<void>;
  toast(text: string, kind?: 'info' | 'loot' | 'warn' | 'secret' | 'objective'): void;
  setCinematic(on: boolean): void;
  isCinematic(): boolean;
  dispose(): void;
}

const HOLD: Record<BannerKind, number> = { chapter: 3.2, combat: 1.5, boss: 2.6, victory: 2.6, defeat: 3, discovery: 2.2, turn: 0.95 };
const BANNER_ICON: Partial<Record<BannerKind, string>> = { combat: 'swords', boss: 'skull', victory: 'crown', defeat: 'skull', discovery: 'eye' };
const TOAST_ICON = { info: 'lantern', loot: 'bag', warn: 'warn', secret: 'eye', objective: 'flag' } as const;
const TOAST_LABEL = { info: '', loot: 'Found', warn: '', secret: 'Secret', objective: 'Objective' } as const;

export function createOverlays(ctx: UiCtx): Overlays {
  const banners = h('div', 'tr-layer tr-banners', { 'aria-live': 'polite' });
  const toasts = h('div', 'tr-toasts', { role: 'status', 'aria-live': 'polite' });
  const skip = h('button', 'tr-skip', { type: 'button', 'aria-label': 'Skip (Escape)' }, h('span', null, { text: 'Skip' }), h('i', null, { html: icon('chevron-right') }), h('span', 'tr-key', { text: 'Esc' }));
  skip.addEventListener('click', () => ctx.handlers.skip());
  const cine = h('div', 'tr-layer tr-cine', { 'data-open': 'false' }, h('i', 'tr-cine-bar tr-cine-bar--top'), h('i', 'tr-cine-bar tr-cine-bar--bottom'), skip);

  const reduced = (): boolean => ctx.settings().reducedMotion || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): number => { const id = window.setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };

  let chain: Promise<void> = Promise.resolve();
  let finishTurn: (() => void) | null = null;
  let disposed = false;
  const pending = new Set<() => void>();   // resolvers of banners in flight — settled on dispose so awaiting game code never hangs

  function show(kind: BannerKind, title: string, subtitle: string | undefined, hold: number): Promise<void> {
    return new Promise<void>((settle) => {
      if (disposed) { settle(); return; }
      const resolve = (): void => { pending.delete(resolve); settle(); };
      pending.add(resolve);
      const hostile = /enem|foe|boss|sentinel|goblin/i.test(title);
      const ic = BANNER_ICON[kind];
      const el = h('div', `tr-banner tr-banner--${kind}${kind === 'turn' && hostile ? ' is-hostile' : ''}`, { role: 'status' });
      const sub = subtitle ? `<p class="tr-banner-sub">${esc(subtitle)}</p>` : '';
      if (kind === 'chapter') {
        el.innerHTML = `<div class="tr-banner-inner">${sub}<div class="tr-rule"><i></i></div><h1 class="tr-gold-text">${esc(title)}</h1><div class="tr-rule"><i></i></div></div>`;
      } else if (kind === 'turn') {
        el.innerHTML = `<div class="tr-banner-inner"><h1>${esc(title)}</h1>${sub}</div>`;
      } else {
        el.innerHTML = `<div class="tr-banner-inner">${ic ? `<i class="tr-banner-icon">${icon(ic)}</i>` : ''}<h1 class="${kind === 'defeat' || kind === 'boss' ? '' : 'tr-gold-text'}">${esc(title)}</h1>${sub}</div>`;
      }
      banners.append(el);
      void el.offsetWidth;
      el.classList.add('is-in');
      const fast = reduced();
      const tIn = fast ? 120 : kind === 'chapter' ? 900 : kind === 'turn' ? 260 : 520;
      const tOut = fast ? 120 : kind === 'chapter' ? 800 : kind === 'turn' ? 260 : 460;
      let done = false;
      let holdTimer = 0;
      const out = (): void => {
        if (done) return; done = true;
        window.clearTimeout(holdTimer); timers.delete(holdTimer);
        if (finishTurn === out) finishTurn = null;
        el.classList.remove('is-in'); el.classList.add('is-out');
        later(() => { el.remove(); resolve(); }, tOut);
      };
      holdTimer = later(out, tIn + hold * 1000);
      if (kind === 'turn') finishTurn = out;
    });
  }

  return {
    banners, toasts, cine,
    banner(kind, title, subtitle, holdSeconds): Promise<void> {
      // a new turn banner hurries the previous one along instead of queueing behind it
      if (kind === 'turn' && finishTurn) finishTurn();
      const run = (): Promise<void> => show(kind, title, subtitle, holdSeconds ?? HOLD[kind]);
      const p = chain.then(run, run);
      chain = p;
      return p;
    },
    toast(text, kind = 'info'): void {
      const label = TOAST_LABEL[kind];
      const el = h('div', `tr-toast tr-toast--${kind}`, null,
        h('i', 'tr-toast-icon', { html: icon(TOAST_ICON[kind]) }),
        h('span', null, null, label ? h('b', null, { text: label }) : null, h('span', null, { text: text })));
      toasts.append(el);
      while (toasts.children.length > 4) toasts.firstElementChild!.remove();
      void el.offsetWidth;
      el.classList.add('is-in');
      const life = 2600 + Math.min(3200, text.length * 45);
      later(() => { el.classList.remove('is-in'); el.classList.add('is-out'); later(() => el.remove(), reduced() ? 60 : 420); }, life);
    },
    setCinematic(on): void { open(cine, on); },
    isCinematic: () => cine.dataset.open === 'true',
    dispose(): void {
      disposed = true;
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      for (const r of [...pending]) r();
      banners.replaceChildren(); toasts.replaceChildren();
    },
  };
}
