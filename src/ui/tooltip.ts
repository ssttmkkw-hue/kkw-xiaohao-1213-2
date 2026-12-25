/**
 * Rule-card tooltips. Any element inside the UI root may carry a tooltip via `setTip(el, () => html)`;
 * one delegated listener shows a single shared card, so tooltips survive model updates without flicker.
 */
import { clamp, h } from './dom';

type TipFn = () => string;
const tips = new WeakMap<Element, TipFn>();

/** Attach (or clear) tooltip content. `side` is the preferred placement. */
export function setTip(el: HTMLElement, content: TipFn | string | null, side: 'top' | 'right' | 'left' | 'bottom' = 'top'): void {
  if (content === null) { tips.delete(el); el.removeAttribute('data-tip'); return; }
  tips.set(el, typeof content === 'string' ? () => content : content);
  if (el.getAttribute('data-tip') !== side) el.setAttribute('data-tip', side);
}

export interface Tooltips { el: HTMLElement; hide(): void; refresh(): void; dispose(): void }

export function createTooltips(root: HTMLElement): Tooltips {
  const el = h('div', 'tr-tip', { role: 'tooltip', 'data-open': 'false' });
  let anchor: HTMLElement | null = null;
  let html = '';
  let timer = 0;
  let lastHide = 0;

  const place = (): void => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth, hh = el.offsetHeight, gap = 10, vw = window.innerWidth, vh = window.innerHeight;
    let side = anchor.getAttribute('data-tip') ?? 'top';
    if (side === 'top' && r.top - hh - gap < 6) side = 'bottom';
    if (side === 'bottom' && r.bottom + hh + gap > vh - 6) side = 'top';
    if (side === 'right' && r.right + w + gap > vw - 6) side = 'left';
    if (side === 'left' && r.left - w - gap < 6) side = 'right';
    let x = 0, y = 0;
    if (side === 'top') { x = r.left + r.width / 2 - w / 2; y = r.top - hh - gap; }
    else if (side === 'bottom') { x = r.left + r.width / 2 - w / 2; y = r.bottom + gap; }
    else if (side === 'right') { x = r.right + gap; y = r.top + r.height / 2 - hh / 2; }
    else { x = r.left - w - gap; y = r.top + r.height / 2 - hh / 2; }
    el.style.left = `${Math.round(clamp(x, 8, Math.max(8, vw - w - 8)))}px`;
    el.style.top = `${Math.round(clamp(y, 8, Math.max(8, vh - hh - 8)))}px`;
    el.dataset.side = side;
  };

  const show = (a: HTMLElement): void => {
    const fn = tips.get(a);
    if (!fn) return;
    const next = fn();
    if (!next) return;
    anchor = a; html = next;
    el.innerHTML = next;
    el.dataset.open = 'true';
    place();
  };
  const hide = (): void => {
    window.clearTimeout(timer);
    if (anchor) lastHide = performance.now();
    anchor = null;
    el.dataset.open = 'false';
  };
  const request = (a: HTMLElement, immediate: boolean): void => {
    if (a === anchor) return;
    window.clearTimeout(timer);
    const warm = performance.now() - lastHide < 350 || anchor !== null;
    if (immediate || warm) show(a);
    else timer = window.setTimeout(() => { if (a.isConnected) show(a); }, 260);
  };

  const find = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null);
  const onOver = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    const a = find(e.target);
    if (a) request(a, false); else hide();
  };
  const onOut = (e: PointerEvent): void => {
    const to = find(e.relatedTarget);
    if (!to) hide();
  };
  const onFocus = (e: FocusEvent): void => {
    const a = find(e.target);
    if (a && a.matches(':focus-visible')) request(a, true);
  };
  const onBlur = (): void => hide();
  const onDown = (): void => hide();

  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerout', onOut);
  root.addEventListener('focusin', onFocus);
  root.addEventListener('focusout', onBlur);
  root.addEventListener('pointerdown', onDown);

  return {
    el,
    hide,
    /** re-evaluate the open tooltip after a model push */
    refresh(): void {
      if (!anchor) return;
      if (!anchor.isConnected || anchor.closest('[inert]')) { hide(); return; }
      const fn = tips.get(anchor);
      const next = fn ? fn() : '';
      if (!next) { hide(); return; }
      if (next !== html) { html = next; el.innerHTML = next; }
      place();
    },
    dispose(): void {
      window.clearTimeout(timer);
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerout', onOut);
      root.removeEventListener('focusin', onFocus);
      root.removeEventListener('focusout', onBlur);
      root.removeEventListener('pointerdown', onDown);
    },
  };
}
