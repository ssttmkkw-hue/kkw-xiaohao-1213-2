/** Settings: grouped, applied immediately (every change is a `changeSettings(patch)`), mirrored from `applySettings`. */
import type { Settings } from '../game/settings';
import { h, isOpen, open, setAttr, setText } from './dom';
import { icon } from './icons';
import type { UiCtx } from './parts';

export interface SettingsUi { el: HTMLElement; open(tab?: string): void; close(): void; isOpen(): boolean; apply(s: Settings): void }

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
type NumKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type VolKey = keyof Settings['volumes'];

type Row =
  | { kind: 'toggle'; key: BoolKey; label: string; desc: string }
  | { kind: 'seg'; key: 'quality' | 'diceStyle' | 'minis'; label: string; desc: string; options: [string, string][] }
  | { kind: 'slider'; key: NumKey; label: string; desc: string; min: number; max: number; step: number; fmt: (v: number) => string }
  | { kind: 'volume'; key: VolKey; label: string; desc: string };

const mult = (v: number): string => `${v.toFixed(2).replace(/0$/, '')}×`;
const percent = (v: number): string => `${Math.round(v * 100)}%`;

const GROUPS: { id: string; label: string; icon: string; blurb: string; rows: Row[] }[] = [
  { id: 'graphics', label: 'Graphics', icon: 'sparkles', blurb: 'How richly the table is rendered.', rows: [
    { kind: 'seg', key: 'quality', label: 'Quality', desc: 'Shadows, lighting and resolution. Lower it if the table stutters.', options: [['performance', 'Performance'], ['balanced', 'Balanced'], ['high', 'High'], ['ultra', 'Ultra']] },
    { kind: 'toggle', key: 'dof', label: 'Depth of field', desc: 'Soft tilt-shift focus that makes the diorama feel miniature.' },
    { kind: 'toggle', key: 'hideTable', label: 'Hide the table', desc: 'Show only the board, floating in the dark.' },
  ] },
  { id: 'audio', label: 'Audio', icon: 'volume', blurb: 'Balance the voices of the table.', rows: [
    { kind: 'volume', key: 'master', label: 'Master', desc: 'Everything at once.' },
    { kind: 'volume', key: 'music', label: 'Music', desc: 'The adaptive score.' },
    { kind: 'volume', key: 'sfx', label: 'Effects', desc: 'Dice, blades, spells and footsteps.' },
    { kind: 'volume', key: 'ambience', label: 'Ambience', desc: 'Hearth, wind, birdsong and the room around the table.' },
    { kind: 'volume', key: 'voice', label: 'Voices', desc: 'The murmured voices of heroes and villagers.' },
  ] },
  { id: 'gameplay', label: 'Gameplay', icon: 'd20', blurb: 'Pace and presentation of play.', rows: [
    { kind: 'slider', key: 'animSpeed', label: 'Animation speed', desc: 'How briskly miniatures move and act.', min: 0.75, max: 2.5, step: 0.25, fmt: mult },
    { kind: 'slider', key: 'diceSpeed', label: 'Dice speed', desc: 'How quickly thrown dice tumble and settle.', min: 0.5, max: 2.5, step: 0.25, fmt: mult },
    { kind: 'toggle', key: 'quickDice', label: 'Quick dice', desc: 'Skip the throw — dice appear in the tray already resolved.' },
    { kind: 'seg', key: 'diceStyle', label: 'Dice set', desc: 'The dice you bring to the table.', options: [['ivory', 'Ivory'], ['sapphire', 'Sapphire'], ['obsidian', 'Obsidian'], ['ember', 'Ember'], ['moonstone', 'Moonstone']] },
    { kind: 'seg', key: 'minis', label: 'Miniatures', desc: 'Living figures that animate, or static sculpts moved like real game pieces.', options: [['living', 'Living'], ['piece', 'Physical Piece']] },
    { kind: 'toggle', key: 'barks', label: 'Speech bubbles', desc: 'Short remarks from heroes and foes during play.' },
    { kind: 'toggle', key: 'damageNumbers', label: 'Damage numbers', desc: 'Floating numbers above miniatures when they are hurt or healed.' },
    { kind: 'toggle', key: 'cinematics', label: 'Cinematic camera', desc: 'Dramatic framing for reveals, critical hits and the boss.' },
  ] },
  { id: 'access', label: 'Accessibility', icon: 'eye', blurb: 'Make the table comfortable for you.', rows: [
    { kind: 'slider', key: 'textScale', label: 'Text size', desc: 'Scales all interface text.', min: 0.9, max: 1.4, step: 0.05, fmt: percent },
    { kind: 'toggle', key: 'highContrast', label: 'High-contrast overlays', desc: 'Stronger tile highlights and outlines on the board.' },
    { kind: 'toggle', key: 'showGrid', label: 'Always show grid', desc: 'Keep a faint tile grid visible at all times.' },
    { kind: 'toggle', key: 'reducedMotion', label: 'Reduced motion', desc: 'Calms camera moves, flashes and interface animation.' },
    { kind: 'toggle', key: 'cameraShake', label: 'Camera shake', desc: 'Jolts on heavy impacts.' },
  ] },
];

export function createSettings(ctx: UiCtx): SettingsUi {
  const { handlers } = ctx;
  let cur: Settings = ctx.settings();
  let tab = GROUPS[0].id;
  const syncers: ((s: Settings) => void)[] = [];

  const tabs = h('div', 'tr-set-tabs', { role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Settings sections' });
  const pages = h('div', 'tr-set-pages tr-scroll');
  const tabBtns = new Map<string, HTMLElement>();
  const pageEls = new Map<string, HTMLElement>();

  for (const g of GROUPS) {
    const tb = h('button', 'tr-set-tab', { type: 'button', role: 'tab', id: `tr-tab-${g.id}`, 'aria-controls': `tr-page-${g.id}` }, h('i', null, { html: icon(g.icon) }), h('span', null, { text: g.label }));
    tb.addEventListener('click', () => selectTab(g.id));
    tabs.append(tb); tabBtns.set(g.id, tb);
    const page = h('div', 'tr-set-page', { role: 'tabpanel', id: `tr-page-${g.id}`, 'aria-labelledby': `tr-tab-${g.id}` }, h('p', 'tr-set-blurb', { text: g.blurb }));
    for (const row of g.rows) page.append(buildRow(row));
    pages.append(page); pageEls.set(g.id, page);
  }

  function buildRow(row: Row): HTMLElement {
    const id = `tr-set-${row.kind}-${row.key}`;
    const label = h('div', 'tr-set-label', null, h('b', null, { id: `${id}-l`, text: row.label }), h('small', null, { id: `${id}-d`, text: row.desc }));
    let control: HTMLElement;
    if (row.kind === 'toggle') {
      const sw = h('button', 'tr-switch', { type: 'button', role: 'switch', 'aria-labelledby': `${id}-l`, 'aria-describedby': `${id}-d` });
      sw.addEventListener('click', () => handlers.changeSettings({ [row.key]: !cur[row.key] } as Partial<Settings>));
      syncers.push((s) => setAttr(sw, 'aria-checked', s[row.key] ? 'true' : 'false'));
      control = sw;
    } else if (row.kind === 'seg') {
      const seg = h('div', 'tr-seg', { role: 'radiogroup', 'aria-labelledby': `${id}-l` });
      for (const [value, text] of row.options) {
        const b = h('button', null, { type: 'button', role: 'radio', 'data-v': value, text });
        b.addEventListener('click', () => handlers.changeSettings({ [row.key]: value } as Partial<Settings>));
        seg.append(b);
      }
      syncers.push((s) => { for (const b of Array.from(seg.children)) setAttr(b, 'aria-checked', (b as HTMLElement).dataset.v === s[row.key] ? 'true' : 'false'); });
      control = seg;
    } else {
      const isVol = row.kind === 'volume';
      const min = isVol ? 0 : row.min, max = isVol ? 1 : row.max, step = isVol ? 0.05 : row.step;
      const fmt = isVol ? percent : row.fmt;
      const input = h('input', null, { type: 'range', min, max, step, 'aria-labelledby': `${id}-l`, 'aria-describedby': `${id}-d` });
      const out = h('output');
      const paint = (v: number): void => { input.style.setProperty('--p', `${((v - min) / (max - min)) * 100}%`); setText(out, fmt(v)); setAttr(input, 'aria-valuetext', fmt(v)); };
      input.addEventListener('input', () => {
        const v = Number(input.value);
        paint(v);
        if (row.kind === 'volume') handlers.changeSettings({ volumes: { ...cur.volumes, [row.key]: v } });
        else handlers.changeSettings({ [row.key]: v } as Partial<Settings>);
      });
      syncers.push((s) => {
        const v = row.kind === 'volume' ? s.volumes[row.key] : s[row.key];
        if (document.activeElement !== input || Math.abs(Number(input.value) - v) > step / 2) input.value = String(v);
        paint(v);
      });
      control = h('div', 'tr-slider', null, input, out);
    }
    return h('div', `tr-set-row tr-set-row--${row.kind}`, null, label, control);
  }

  function selectTab(id: string): void {
    tab = pageEls.has(id) ? id : GROUPS[0].id;
    for (const [k, b] of tabBtns) { setAttr(b, 'aria-selected', k === tab ? 'true' : 'false'); setAttr(b, 'tabindex', k === tab ? '0' : '-1'); }
    for (const [k, p] of pageEls) p.hidden = k !== tab;
    pages.scrollTop = 0;
  }
  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const ids = GROUPS.map((g) => g.id);
    const next = ids[(ids.indexOf(tab) + (e.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length];
    selectTab(next); tabBtns.get(next)!.focus();
  });

  const btnReset = h('button', 'tr-btn tr-btn--quiet tr-btn--sm', { type: 'button' }, h('i', null, { html: icon('restart') }), h('span', null, { text: 'Reset to defaults' }));
  const btnDone = h('button', 'tr-btn tr-btn--primary', { type: 'button' }, h('span', null, { text: 'Done' }));
  btnReset.addEventListener('click', () => handlers.resetSettings());
  const panel = h('div', 'tr-settings tr-plate', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Settings' },
    h('i', 'tr-corner'), h('i', 'tr-corner'), h('i', 'tr-corner'), h('i', 'tr-corner'),
    h('header', 'tr-set-head', null, h('h2', 'tr-modal-title tr-gold-text', { text: 'Settings' }), h('div', 'tr-rule', null, h('i'))),
    h('div', 'tr-set-main', null, tabs, pages),
    h('footer', 'tr-set-foot', null, btnReset, h('span', 'tr-set-saved', { text: 'Changes apply at once and are remembered.' }), btnDone));
  const el = h('div', 'tr-scrim tr-settings-scrim', { 'data-open': 'false' }, panel);
  const close = (): void => open(el, false);
  btnDone.addEventListener('click', close);
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });

  const apply = (s: Settings): void => { cur = s; for (const fn of syncers) fn(s); };
  selectTab(tab);
  apply(cur);

  return {
    el,
    open(t): void { if (t) selectTab(t); apply(ctx.settings()); open(el, true); tabBtns.get(tab)?.focus({ preventScroll: true }); },
    close,
    isOpen: () => isOpen(el),
    apply,
  };
}
