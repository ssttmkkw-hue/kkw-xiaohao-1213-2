/** Tiny DOM helpers for the hand-written UI layer (no framework). */

type Child = Node | string | null | undefined | false;

/** Create an element: h('div', 'cls a b', { role: 'button' }, child, 'text') */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string | null, attrs?: Record<string, string | number | boolean | null | undefined> | null, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v === null || v === undefined || v === false) continue;
    if (k === 'html') el.innerHTML = String(v);
    else if (k === 'text') el.textContent = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Escape, then turn *emphasis* into <em>. Used for dialogue / lore text. */
export function rich(s: string): string {
  return esc(s).replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
}

const lastHtml = new WeakMap<Element, string>();
/** innerHTML only when the markup really changed (keeps hover / animations stable). Returns true if it changed. */
export function setHtml(el: Element, html: string): boolean {
  if (lastHtml.get(el) === html) return false;
  lastHtml.set(el, html);
  el.innerHTML = html;
  return true;
}
export function setText(el: Element, text: string): boolean {
  if (el.textContent === text) return false;
  el.textContent = text;
  return true;
}
export function setAttr(el: Element, name: string, value: string | null): void {
  if (value === null) { if (el.hasAttribute(name)) el.removeAttribute(name); } else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
export function cls(el: Element, name: string, on: boolean): void {
  if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}
/** Soft show / hide: CSS animates on [data-open]. */
export function open(el: HTMLElement, on: boolean): void {
  const v = on ? 'true' : 'false';
  if (el.dataset.open !== v) { el.dataset.open = v; if (on) el.removeAttribute('inert'); else el.setAttribute('inert', ''); }
}
export const isOpen = (el: HTMLElement): boolean => el.dataset.open === 'true';

const keyedMaps = new WeakMap<Element, Map<string, HTMLElement>>();
/**
 * Keyed list reconciliation: elements are created once per key, re-ordered in place and updated,
 * so hover, focus and running transitions survive frequent model pushes.
 */
export function keyed<T>(
  parent: HTMLElement, items: readonly T[], key: (item: T, i: number) => string,
  create: (item: T, i: number) => HTMLElement, update: (el: HTMLElement, item: T, i: number) => void,
): void {
  let map = keyedMaps.get(parent);
  if (!map) { map = new Map(); keyedMaps.set(parent, map); }
  const seen = new Set<string>();
  let cursor: Element | null = parent.firstElementChild;
  items.forEach((item, i) => {
    let k = key(item, i);
    while (seen.has(k)) k += '\u0001';
    seen.add(k);
    let el = map!.get(k);
    if (!el) { el = create(item, i); map!.set(k, el); }
    update(el, item, i);
    if (el === cursor) cursor = cursor.nextElementSibling;
    else parent.insertBefore(el, cursor);
  });
  for (const [k, el] of map) if (!seen.has(k)) { el.remove(); map.delete(k); }
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const pct = (v: number): string => `${Math.round(clamp(v, 0, 1) * 100)}%`;
/** Chances may arrive as fractions (0..1) or whole percents (0..100): show a whole percent either way. */
export const toPct = (v: number): number => Math.round(clamp(v <= 1 ? v * 100 : v, 0, 100));
export const signed = (v: number): string => (v >= 0 ? `+${v}` : `\u2212${Math.abs(v)}`);
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export const roman = (n: number): string => ROMAN[n] ?? String(n);

/** Keep a fixed-position box inside the viewport. */
export function placeInViewport(el: HTMLElement, x: number, y: number, margin = 10): void {
  const w = el.offsetWidth, hh = el.offsetHeight;
  const nx = clamp(x, margin, Math.max(margin, window.innerWidth - w - margin));
  const ny = clamp(y, margin, Math.max(margin, window.innerHeight - hh - margin));
  el.style.left = `${Math.round(nx)}px`;
  el.style.top = `${Math.round(ny)}px`;
}
