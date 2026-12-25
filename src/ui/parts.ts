/** Small shared view fragments: portrait rings, pips, status chips, tooltip cards. */
import type { Settings } from '../game/settings';
import type { AbilityButton, HeroCard, ItemCard, StatusChip, TeamSide, UiHandlers } from './api';
import { esc, h, keyed, rich, setAttr } from './dom';
import { icon } from './icons';
import { setTip } from './tooltip';

/** What every screen / panel gets handed. */
export interface UiCtx {
  handlers: UiHandlers;
  settings(): Settings;
  openSettings(): void;
  openInfo(kind: 'howto' | 'credits'): void;
}

export interface Ring { el: HTMLElement; set(portrait: string, name: string, team?: TeamSide | 'narrator'): void }

/** Brass (heroes) / crimson (enemies) / pewter (neutral) portrait ring. */
export function ring(extraClass = ''): Ring {
  const img = h('img', null, { alt: '', draggable: 'false', decoding: 'async' });
  const ph = h('span', 'tr-ring-ph');
  const el = h('span', `tr-ring ${extraClass}`.trim(), null, ph);
  let cur = '', curTeam = '';
  return {
    el,
    set(portrait, name, team = 'heroes') {
      if (team !== curTeam) { if (curTeam) el.classList.remove(`tr-ring--${curTeam}`); el.classList.add(`tr-ring--${team}`); curTeam = team; }
      if (portrait !== cur) {
        cur = portrait;
        if (portrait) { img.src = portrait; if (img.parentNode !== el) { ph.remove(); el.prepend(img); } }
        else if (ph.parentNode !== el) { img.remove(); el.prepend(ph); }
      }
      const initial = (name.replace(/^(Ser|Sister|The)\s+/i, '')[0] ?? '?').toUpperCase();
      if (ph.textContent !== initial) ph.textContent = initial;
    },
  };
}

export function ringHtml(portrait: string, name: string, team: TeamSide | 'narrator' = 'heroes', extra = ''): string {
  const inner = portrait ? `<img src="${esc(portrait)}" alt="" draggable="false">` : `<span class="tr-ring-ph">${esc((name[0] ?? '?').toUpperCase())}</span>`;
  return `<span class="tr-ring tr-ring--${team} ${extra}">${inner}</span>`;
}

export function pipsHtml(on: number, max: number): string {
  let s = '';
  for (let i = 0; i < max; i++) s += `<i class="${i < on ? 'on' : ''}"></i>`;
  return s;
}

export function statusTip(s: StatusChip): string {
  const dur = s.duration > 0 ? `${s.duration} round${s.duration === 1 ? '' : 's'} remaining` : 'Until removed';
  return `<h4>${esc(s.name)}</h4><small>${s.good ? 'Boon' : 'Affliction'} · ${dur}</small><p>${rich(s.description)}</p>`;
}

/** Keyed status chips with individual tooltips; overflow collapses into a “+n” chip. */
export function renderChips(parent: HTMLElement, statuses: readonly StatusChip[], max = 8, side: 'top' | 'right' | 'left' | 'bottom' = 'top'): void {
  type Entry = StatusChip | { more: StatusChip[] };
  const shown: Entry[] = statuses.length > max ? [...statuses.slice(0, max - 1), { more: statuses.slice(max - 1) }] : [...statuses];
  keyed<Entry>(parent, shown, (s) => ('more' in s ? '+more' : s.id),
    (s) => ('more' in s ? h('span', 'tr-chip tr-chip--more') : h('span', `tr-chip ${s.good ? 'is-good' : ''}`, { html: icon(s.icon || s.id), role: 'img' })),
    (el, s) => {
      if ('more' in s) {
        const txt = `+${s.more.length}`;
        if (el.textContent !== txt) el.textContent = txt;
        setTip(el, () => `<h4>More effects</h4><ul>${s.more.map((x) => `<li><b>${esc(x.name)}</b>${x.duration > 0 ? ` (${x.duration})` : ''} — ${rich(x.description)}</li>`).join('')}</ul>`, side);
        return;
      }
      el.classList.toggle('is-good', s.good);
      let b = el.querySelector('b');
      if (s.duration > 0) { if (!b) { b = document.createElement('b'); el.append(b); } const t = String(s.duration); if (b.textContent !== t) b.textContent = t; } else if (b) b.remove();
      setAttr(el, 'aria-label', `${s.name}${s.duration > 0 ? `, ${s.duration} rounds` : ''}`);
      setTip(el, () => statusTip(s), side);
    });
}

const TARGETING: Record<AbilityButton['targeting'], string> = { enemy: 'Foe', ally: 'Ally', self: 'Self', tile: 'Area' };

export function abilityTip(a: AbilityButton): string {
  const meta = [
    `<span>${icon('ap')}${a.apCost} AP</span>`,
    a.targeting === 'self' ? `<span>${icon('hand')}Self</span>` : `<span>${icon('mark')}${TARGETING[a.targeting]} · Range ${a.range}</span>`,
    a.cooldown > 0 ? `<span>${icon('hourglass')}Cooldown ${a.cooldown}</span>` : '',
  ].join('');
  const details = a.details.length ? `<ul>${a.details.map((d) => `<li>${rich(d)}</li>`).join('')}</ul>` : '';
  const cd = a.cooldownLeft > 0 ? `<div class="tr-tip-warn">Ready in ${a.cooldownLeft} turn${a.cooldownLeft === 1 ? '' : 's'}</div>` : '';
  const warn = !a.usable && a.reason && a.cooldownLeft <= 0 ? `<div class="tr-tip-warn">${esc(a.reason)}</div>` : '';
  return `<h4>${esc(a.name)}</h4><div class="tr-tip-meta">${meta}</div><p>${rich(a.description)}</p>${details}${cd}${warn}`;
}

export function heroTip(c: HeroCard): string {
  const st = c.stats;
  const stat = (label: string, v: number | string): string => `<span>${label}<b>${v}</b></span>`;
  return `<h4>${esc(c.name)}</h4><small>${esc(c.title)} · ${esc(c.role)}</small>` +
    `<div class="tr-tip-stats">${stat('Might', st.might)}${stat('Magic', st.magic)}${stat('Finesse', st.finesse)}${stat('Spirit', st.spirit)}${stat('Accuracy', st.accuracy)}${stat('Armor', c.armor)}</div>` +
    (c.personality ? `<p><em>${rich(c.personality)}</em></p>` : '') +
    (c.controller === 'ai' ? `<ul><li>Companion — acts on your standing order</li></ul>` : '');
}

const KIND: Record<ItemCard['kind'], string> = { consumable: 'Consumable', quest: 'Keepsake', equipment: 'Equipment', charm: 'Charm' };
const RARITY: Record<ItemCard['rarity'], string> = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', relic: 'Relic' };
export const itemKind = (i: ItemCard): string => `${RARITY[i.rarity]} ${KIND[i.kind]}`;

export const ORDERS: { id: 'follow' | 'defend' | 'focus' | 'stayBack' | 'healFirst'; label: string; short: string; icon: string; blurb: string }[] = [
  { id: 'follow', label: 'Follow', short: 'Follow', icon: 'boot', blurb: 'Stay close and fight alongside you.' },
  { id: 'defend', label: 'Defend', short: 'Defend', icon: 'shield', blurb: 'Hold the line and guard wounded allies.' },
  { id: 'focus', label: 'Focus target', short: 'Focus', icon: 'mark', blurb: 'Bring down whatever you attack.' },
  { id: 'stayBack', label: 'Stay back', short: 'Stay back', icon: 'step', blurb: 'Keep distance; strike only from safety.' },
  { id: 'healFirst', label: 'Prioritize healing', short: 'Heal first', icon: 'heal', blurb: 'Mend and protect before attacking.' },
];
export const orderOf = (id: string): (typeof ORDERS)[number] => ORDERS.find((o) => o.id === id) ?? ORDERS[0];
