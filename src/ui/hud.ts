/**
 * In-game HUD: objectives, party rail, turn track, ability bar, inventory, inspect card, target preview,
 * interaction prompt, chronicle / dice history and camera controls.
 * Everything is diffed against the previous model so frequent pushes never flicker or steal hover / focus.
 */
import type { AbilityButton, CameraModeName, HeroCard, HudModel, InspectCard, ItemCard, OrderName, TurnToken } from './api';
import { clamp, cls, esc, h, isOpen, keyed, open, pct, rich, roman, setAttr, setHtml, setText, signed, toPct } from './dom';
import { icon } from './icons';
import { abilityTip, heroTip, itemKind, ORDERS, orderOf, pipsHtml, renderChips, ring, type Ring, type UiCtx } from './parts';
import { setTip } from './tooltip';

export interface Hud {
  el: HTMLElement;
  /** the dice panel is mounted here so it stacks above the chronicle */
  diceSlot: HTMLElement;
  dispose(): void;
  update(m: HudModel): void;
  model(): HudModel | null;
  toggleInventory(force?: boolean): void;
  /** close the top-most transient popover; true if something closed */
  dismiss(): boolean;
  cycleHero(dir: 1 | -1): void;
  hotkeyAbility(n: number): void;
  endTurn(): void;
}

const CAMERAS: { id: CameraModeName; label: string; tip: string }[] = [
  { id: 'tabletop', label: 'Tabletop', tip: 'The whole diorama, as seen from your chair.' },
  { id: 'tactical', label: 'Tactical', tip: 'Straight down — clearest for planning moves.' },
  { id: 'immersive', label: 'Immersive', tip: 'Down among the miniatures.' },
];

export function createHud(ctx: UiCtx): Hud {
  const { handlers } = ctx;
  let model: HudModel | null = null;
  let invOpen = false;
  let logOpen = false;
  let logTab: 'log' | 'rolls' = 'log';

  const el = h('div', 'tr-layer tr-hud', { 'data-open': 'false' });

  // ═════════════ objectives (top-left) ═════════════
  const objHead = h('div', 'tr-obj-head');
  const objList = h('ul', 'tr-obj-list', { 'aria-label': 'Objectives' });
  const obj = h('section', 'tr-obj', { 'aria-label': 'Chapter and objectives' }, objHead, objList);

  function updateObjectives(m: HudModel): void {
    const board = m.boardName && m.boardName !== m.chapterTitle ? `<span class="tr-obj-board">${esc(m.boardName)}</span>` : '';
    setHtml(objHead, `<span class="tr-obj-chapter">Chapter ${roman(m.chapter)}</span><h2 class="tr-obj-title">${esc(m.chapterTitle)}</h2>${board}`);
    keyed(objList, m.objectives, (o) => o.id,
      () => h('li', 'tr-obj-item', null, h('i', 'tr-obj-mark', { html: icon('check') }), h('span')),
      (li, o) => { cls(li, 'is-done', o.done); setText(li.lastElementChild!, o.text); });
  }

  // ═════════════ party rail (left) ═════════════
  interface HeroRefs { ring: Ring; name: HTMLElement; order: HTMLButtonElement; hp: HTMLElement; hpNum: HTMLElement; pips: HTMLElement; move: HTMLElement; chips: HTMLElement; sig: string }
  const heroRefs = new WeakMap<HTMLElement, HeroRefs>();
  const ctlBtn = h('button', 'tr-ctl', { type: 'button', 'aria-haspopup': 'menu' });
  const partyList = h('div', 'tr-party-list', { role: 'list' });
  const party = h('section', 'tr-party', { 'aria-label': 'Party' }, ctlBtn, partyList);

  function createHero(c: HeroCard): HTMLElement {
    const r = ring();
    const name = h('span', 'tr-hero-name');
    const order = h('button', 'tr-order', { type: 'button', 'aria-haspopup': 'menu' });
    const hp = h('span', 'tr-hp', { role: 'meter', 'aria-valuemin': 0 }, h('i', 'tr-hp-lag'), h('i', 'tr-hp-fill'), h('b'));
    const pips = h('span', 'tr-pips');
    const move = h('span', 'tr-hero-move');
    const chips = h('span', 'tr-hero-chips');
    const card = h('div', 'tr-hero', { role: 'button', tabindex: 0, 'data-id': c.id },
      h('span', 'tr-hero-portrait', null, r.el, h('span', 'tr-hero-ai', { text: 'AI', title: '' }), h('span', 'tr-hero-skull', { html: icon('skull') })),
      h('span', 'tr-hero-body', null,
        h('span', 'tr-hero-top', null, name),
        hp,
        h('span', 'tr-hero-row', null, order, pips, move, chips)));
    heroRefs.set(card, { ring: r, name, order, hp, hpNum: hp.lastElementChild as HTMLElement, pips, move, chips, sig: '' });
    return card;
  }

  function updateHero(card: HTMLElement, c: HeroCard, m: HudModel): void {
    const r = heroRefs.get(card)!;
    const companion = m.controlMode === 'companions' && c.controller === 'ai';
    cls(card, 'is-active', c.active);
    cls(card, 'is-selected', c.selected);
    cls(card, 'is-downed', c.downed);
    cls(card, 'is-ai', c.controller === 'ai');
    cls(card, 'is-companion', companion);
    r.ring.set(c.portrait, c.name, 'heroes');
    setText(r.name, c.name);
    const frac = c.maxHp > 0 ? clamp(c.hp / c.maxHp, 0, 1) : 0;
    r.hp.style.setProperty('--v', pct(frac));
    cls(r.hp, 'is-low', !c.downed && frac <= 0.34);
    setAttr(r.hp, 'aria-valuenow', String(c.hp)); setAttr(r.hp, 'aria-valuemax', String(c.maxHp)); setAttr(r.hp, 'aria-label', 'Health');
    setText(r.hpNum, c.downed ? 'Downed' : `${c.hp} / ${c.maxHp}`);
    setHtml(r.pips, pipsHtml(c.ap, c.maxAp));
    setAttr(r.pips, 'aria-label', `${c.ap} of ${c.maxAp} action points`);
    setHtml(r.move, `${icon('boot')}<b>${c.movesLeft}</b>`);
    setAttr(r.move, 'aria-label', `${c.movesLeft} of ${c.move} movement left`);
    renderChips(r.chips, c.statuses, companion ? 4 : 5, 'right');
    const o = orderOf(c.order);
    r.order.hidden = !companion;
    if (companion) { setHtml(r.order, `${icon(o.icon)}<span>${esc(o.short)}</span>${icon('chevron-down')}`); setAttr(r.order, 'aria-label', `Order for ${c.name}: ${o.label}. Change order`); }
    setAttr(card, 'aria-label', `${c.name}, ${c.role}. ${c.downed ? 'Downed' : `${c.hp} of ${c.maxHp} health`}${c.active ? ', taking their turn' : ''}${c.controller === 'ai' ? ', companion' : ''}`);
    setAttr(card, 'aria-pressed', c.selected ? 'true' : 'false');
    setTip(r.ring.el, () => heroTip(c), 'right');
  }

  const heroIdOf = (t: EventTarget | null): string | null => (t instanceof Element ? t.closest<HTMLElement>('.tr-hero')?.dataset.id ?? null : null);
  partyList.addEventListener('click', (e) => {
    const id = heroIdOf(e.target);
    if (!id) return;
    const orderBtn = (e.target as Element).closest<HTMLElement>('.tr-order');
    if (orderBtn) { toggleOrderMenu(id, orderBtn); return; }
    if ((e as MouseEvent).detail >= 2) return;
    handlers.selectHero(id);
  });
  partyList.addEventListener('dblclick', (e) => { const id = heroIdOf(e.target); if (id && !(e.target as Element).closest('.tr-order')) handlers.focusUnit(id); });
  partyList.addEventListener('contextmenu', (e) => { const id = heroIdOf(e.target); if (id) { e.preventDefault(); handlers.focusUnit(id); } });
  partyList.addEventListener('auxclick', (e) => { const id = heroIdOf(e.target); if (id && e.button === 1) { e.preventDefault(); handlers.focusUnit(id); } });
  partyList.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLElement && e.target.classList.contains('tr-hero') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault(); e.stopPropagation();
      const id = e.target.dataset.id!;
      if (e.shiftKey) handlers.focusUnit(id); else handlers.selectHero(id);
    }
  });
  partyList.addEventListener('pointerover', (e) => { const id = heroIdOf(e.target); if (id && id !== hoverId) { hoverId = id; handlers.hoverUnit(id); } });
  partyList.addEventListener('pointerleave', () => { if (hoverId) { hoverId = null; handlers.hoverUnit(null); } });
  let hoverId: string | null = null;

  // popover menu (orders / control mode)
  const pop = h('div', 'tr-pop tr-plate', { role: 'menu', 'data-open': 'false' });
  let popOwner: HTMLElement | null = null;
  function closePop(): boolean {
    if (!isOpen(pop)) return false;
    open(pop, false); popOwner?.setAttribute('aria-expanded', 'false'); popOwner = null; return true;
  }
  function openPop(owner: HTMLElement, build: () => void): void {
    if (popOwner === owner) { closePop(); return; }
    closePop();
    pop.replaceChildren(); build();
    popOwner = owner; owner.setAttribute('aria-expanded', 'true');
    open(pop, true);
    const r = (owner.closest('.tr-hero') ?? owner).getBoundingClientRect();
    const w = pop.offsetWidth, hh = pop.offsetHeight;
    pop.style.left = `${Math.round(clamp(r.right + 10, 8, window.innerWidth - w - 8))}px`;
    pop.style.top = `${Math.round(clamp(r.top - 8, 8, window.innerHeight - hh - 8))}px`;
  }
  function popItem(iconName: string, label: string, blurb: string, checked: boolean, act: () => void): HTMLElement {
    const b = h('button', 'tr-pop-item', { type: 'button', role: 'menuitemradio', 'aria-checked': checked ? 'true' : 'false' },
      h('i', 'tr-pop-icon', { html: icon(iconName) }), h('span', null, null, h('b', null, { text: label }), h('small', null, { text: blurb })));
    b.addEventListener('click', () => { closePop(); act(); });
    return b;
  }
  function toggleOrderMenu(heroId: string, owner: HTMLElement): void {
    openPop(owner, () => {
      const c = model?.party.find((p) => p.id === heroId);
      if (!c) return;
      pop.append(h('div', 'tr-pop-title', { text: `Standing order — ${c.name}` }));
      for (const o of ORDERS) pop.append(popItem(o.icon, o.label, o.blurb, c.order === o.id, () => handlers.setOrder(heroId, o.id as OrderName)));
      pop.append(h('div', 'tr-pop-sep'));
      pop.append(popItem('crown', `Play as ${c.name}`, 'Take direct command of this hero.', false, () => handlers.setControl('companions', heroId)));
    });
  }
  ctlBtn.addEventListener('click', () => {
    openPop(ctlBtn, () => {
      if (!model) return;
      const me = model.party.find((p) => p.id === model!.playerHeroId) ?? model.party[0];
      pop.append(h('div', 'tr-pop-title', { text: 'Who commands the party?' }));
      pop.append(popItem('crown', 'Full party control', 'You command all four heroes.', model.controlMode === 'full', () => handlers.setControl('full')));
      pop.append(popItem('swap', 'Hero + AI companions', `You play ${me?.name ?? 'one hero'}; the others follow your orders.`, model.controlMode === 'companions', () => handlers.setControl('companions', model!.playerHeroId || me?.id)));
    });
  });
  const onDocDown = (e: PointerEvent): void => {
    if (!isOpen(pop)) return;
    const t = e.target as Node;
    if (pop.contains(t) || popOwner?.contains(t)) return;
    closePop();
  };
  document.addEventListener('pointerdown', onDocDown, true);

  function updateParty(m: HudModel): void {
    setHtml(ctlBtn, `${icon(m.controlMode === 'full' ? 'crown' : 'swap')}<span>${m.controlMode === 'full' ? 'Full Party' : 'Hero + Companions'}</span>${icon('chevron-down')}`);
    setAttr(ctlBtn, 'aria-label', `Party control: ${m.controlMode === 'full' ? 'full party' : 'hero and AI companions'}. Change`);
    keyed(partyList, m.party, (c) => c.id, createHero, (card, c) => updateHero(card, c, m));
  }

  // ═════════════ turn-order track (top centre) ═════════════
  const roundEl = h('div', 'tr-track-round');
  const trackList = h('div', 'tr-track-list', { role: 'list' });
  const track = h('section', 'tr-track', { 'aria-label': 'Turn order', 'data-open': 'false' }, roundEl, trackList);
  const tokRings = new WeakMap<HTMLElement, Ring>();

  function updateTrack(m: HudModel): void {
    const show = m.turnOrder.length > 0 && (m.mode === 'combat' || m.round > 0) && m.mode !== 'ended';
    open(track, show);
    if (!show) return;
    setHtml(roundEl, `<span>Round</span><b>${m.round}</b>`);
    keyed<TurnToken>(trackList, m.turnOrder, (t) => t.id,
      (t) => {
        const r = ring();
        const tok = h('button', 'tr-tok', { type: 'button', 'data-id': t.id, role: 'listitem' }, r.el, h('span', 'tr-tok-hp', null, h('i')), h('span', 'tr-tok-skull', { html: icon('skull') }), h('span', 'tr-tok-name'));
        tokRings.set(tok, r);
        return tok;
      },
      (tok, t) => {
        tokRings.get(tok)!.set(t.portrait, t.name, t.team);
        cls(tok, 'is-active', t.active); cls(tok, 'is-downed', t.downed);
        cls(tok, 'is-enemy', t.team === 'enemies');
        (tok.children[1].firstElementChild as HTMLElement).style.width = pct(t.hpFrac);
        setText(tok.lastElementChild!, t.name);
        setAttr(tok, 'aria-label', `${t.name}${t.active ? ', acting now' : ''}${t.downed ? ', downed' : ''}`);
        if (t.active) tok.setAttribute('aria-current', 'true'); else tok.removeAttribute('aria-current');
        setTip(tok, () => `<h4>${esc(t.name)}</h4><small>${t.team === 'enemies' ? 'Foe' : t.team === 'heroes' ? 'Hero' : 'Bystander'}${t.downed ? ' · downed' : t.active ? ' · acting now' : ''}</small>`, 'bottom');
      });
  }
  const tokId = (t: EventTarget | null): string | null => (t instanceof Element ? t.closest<HTMLElement>('.tr-tok')?.dataset.id ?? null : null);
  let hoverTok: string | null = null;
  trackList.addEventListener('pointerover', (e) => { const id = tokId(e.target); if (id !== hoverTok) { hoverTok = id; handlers.hoverUnit(id); } });
  trackList.addEventListener('pointerleave', () => { if (hoverTok) { hoverTok = null; handlers.hoverUnit(null); } });
  trackList.addEventListener('focusin', (e) => { const id = tokId(e.target); if (id) handlers.hoverUnit(id); });
  trackList.addEventListener('focusout', () => handlers.hoverUnit(null));
  trackList.addEventListener('click', (e) => { const id = tokId(e.target); if (id) handlers.focusUnit(id); });

  // ═════════════ top-right: camera + menu ═════════════
  const camSeg = h('div', 'tr-seg tr-cam', { role: 'radiogroup', 'aria-label': 'Camera' });
  for (const c of CAMERAS) {
    const b = h('button', null, { type: 'button', role: 'radio', 'data-cam': c.id, text: c.label });
    setTip(b, `<h4>${c.label} view</h4><p>${c.tip}</p>`, 'bottom');
    b.addEventListener('click', () => handlers.setCameraMode(c.id));
    camSeg.append(b);
  }
  const menuBtn = h('button', 'tr-round', { type: 'button', 'aria-label': 'Pause and menu (Escape)', html: icon('pause') });
  menuBtn.addEventListener('click', () => handlers.pause(true));
  setTip(menuBtn, '<div><b>Menu</b> <span class="tr-key tr-key--ink">Esc</span></div>', 'bottom');
  const topRight = h('div', 'tr-topright', null, h('span', 'tr-cam-icon', { html: icon('camera') }), camSeg, menuBtn);

  function updateCamera(m: HudModel): void {
    for (const b of Array.from(camSeg.children)) setAttr(b, 'aria-checked', (b as HTMLElement).dataset.cam === m.cameraMode ? 'true' : 'false');
  }

  // ═════════════ inspect card (right) ═════════════
  const inspHead = h('div', 'tr-insp-head');
  const inspChips = h('div', 'tr-insp-chips');
  const inspBody = h('div', 'tr-insp-body');
  const insp = h('aside', 'tr-insp tr-parch', { 'aria-label': 'Inspecting', 'data-open': 'false' }, inspHead, inspChips, inspBody);

  function updateInspect(i: InspectCard | null, show: boolean): void {
    open(insp, !!i && show);
    if (!i) return;
    insp.dataset.team = i.team;
    const frac = i.maxHp > 0 ? clamp(i.hp / i.maxHp, 0, 1) : 0;
    setHtml(inspHead,
      `<span class="tr-ring tr-ring--${i.team}">${i.portrait ? `<img src="${esc(i.portrait)}" alt="" draggable="false">` : `<span class="tr-ring-ph">${esc(i.name[0] ?? '?')}</span>`}</span>` +
      `<div class="tr-insp-id"><h3>${esc(i.name)}</h3><span>${esc(i.title)}</span><em>${esc(i.role)}</em></div>` +
      `<div class="tr-insp-vitals"><span class="tr-hp ${frac <= 0.34 ? 'is-low' : ''}" style="--v:${pct(frac)}"><i class="tr-hp-fill"></i><b>${i.hp} / ${i.maxHp}</b></span>` +
      `<span class="tr-insp-stat" title="Armor">${icon('shield')}<b>${i.armor}</b></span><span class="tr-insp-stat" title="Movement">${icon('boot')}<b>${i.move}</b></span></div>`);
    renderChips(inspChips, i.statuses, 8, 'left');
    inspChips.hidden = i.statuses.length === 0;
    setHtml(inspBody,
      (i.lore ? `<p class="tr-insp-lore">${rich(i.lore)}</p>` : '') +
      (i.notes.length ? `<ul class="tr-insp-notes">${i.notes.map((n) => `<li>${rich(n)}</li>`).join('')}</ul>` : '') +
      (i.abilities.length ? `<div class="tr-insp-abil">${i.abilities.map((a) => `<div><i>${icon(a.icon)}</i><span><b>${esc(a.name)}</b> ${rich(a.description)}</span></div>`).join('')}</div>` : ''));
  }

  // ═════════════ ability bar (bottom centre) ═════════════
  const barRing = ring('tr-bar-ring');
  const barName = h('span', 'tr-bar-name');
  const barPips = h('span', 'tr-pips');
  const barMove = h('span', 'tr-bar-move');
  const barHero = h('div', 'tr-bar-hero', null, barRing.el, h('div', 'tr-bar-id', null, barName, h('span', 'tr-bar-res', null, barPips, barMove)));
  const abilList = h('div', 'tr-abils', { role: 'toolbar', 'aria-label': 'Abilities' });
  const bagBtn = h('button', 'tr-ab tr-ab--bag', { type: 'button', 'aria-label': 'Satchel (I)', 'aria-expanded': 'false' },
    h('span', 'tr-ab-face', null, h('i', 'tr-ab-icon', { html: icon('bag') }), h('span', 'tr-key tr-ab-key', { text: 'I' }), h('b', 'tr-ab-count')),
    h('span', 'tr-ab-name', { text: 'Satchel' }));
  bagBtn.addEventListener('click', () => toggleInventory());
  const endBtn = h('button', 'tr-btn tr-btn--primary tr-end', { type: 'button' }, h('span', null, { text: 'End Turn' }), h('span', 'tr-key tr-key--ink', { text: 'E' }));
  endBtn.addEventListener('click', () => endTurn());
  const bar = h('section', 'tr-bar tr-plate', { 'aria-label': 'Selected hero', 'data-open': 'false' },
    barHero, h('i', 'tr-bar-sep'), abilList, h('i', 'tr-bar-sep'), bagBtn, endBtn);
  const hint = h('div', 'tr-hint', { role: 'status', 'aria-live': 'polite', 'data-open': 'false' });

  const abilSig = new WeakMap<HTMLElement, string>();
  function createAbility(a: AbilityButton): HTMLElement {
    const b = h('button', 'tr-ab', { type: 'button', 'data-id': a.id },
      h('span', 'tr-ab-face', null, h('i', 'tr-ab-icon'), h('span', 'tr-key tr-ab-key'), h('span', 'tr-ab-cost tr-pips'), h('span', 'tr-ab-cd', null, h('b'))),
      h('span', 'tr-ab-name'));
    return b;
  }
  function updateAbility(b: HTMLElement, a: AbilityButton, locked: boolean): void {
    const sig = `${a.name}|${a.icon}|${a.apCost}|${a.cooldown}|${a.cooldownLeft}|${a.usable}|${a.armed}|${a.hotkey}|${locked}`;
    setTip(b, () => abilityTip(a), 'top');
    if (abilSig.get(b) === sig) return;
    abilSig.set(b, sig);
    const face = b.firstElementChild as HTMLElement;
    setHtml(face.children[0], icon(a.icon));
    setText(face.children[1], a.hotkey);
    setHtml(face.children[2], pipsHtml(a.apCost, a.apCost));
    const cd = face.children[3] as HTMLElement;
    cd.hidden = a.cooldownLeft <= 0;
    cd.style.setProperty('--cd', pct(a.cooldown > 0 ? a.cooldownLeft / a.cooldown : 0));
    setText(cd.firstElementChild!, String(a.cooldownLeft));
    setText(b.lastElementChild!, a.name);
    cls(b, 'is-armed', a.armed);
    cls(b, 'is-off', !a.usable && !a.armed);
    cls(b, 'is-cooling', a.cooldownLeft > 0);
    setAttr(b, 'aria-pressed', a.armed ? 'true' : 'false');
    setAttr(b, 'aria-disabled', !a.usable && !a.armed ? 'true' : null);
    setAttr(b, 'aria-keyshortcuts', a.hotkey);
    setAttr(b, 'aria-label', `${a.name}, ${a.apCost} action point${a.apCost === 1 ? '' : 's'}${a.cooldownLeft > 0 ? `, ready in ${a.cooldownLeft} turns` : ''}${!a.usable && a.reason ? `, unavailable: ${a.reason}` : ''}${a.armed ? ', armed — choose a target' : ''}`);
  }
  function pressAbility(id: string): void {
    const a = selectedHero()?.abilities.find((x) => x.id === id);
    if (!a || !model) return;
    if (a.armed) { handlers.armAbility(null); return; }
    if (!a.usable || model.busy) { nudge(abilList.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)); return; }
    handlers.armAbility(id);
  }
  function nudge(n: HTMLElement | null): void {
    if (!n) return;
    n.classList.remove('is-nudge'); void n.offsetWidth; n.classList.add('is-nudge');
  }
  abilList.addEventListener('click', (e) => { const id = (e.target as Element).closest<HTMLElement>('.tr-ab')?.dataset.id; if (id) pressAbility(id); });
  bar.addEventListener('contextmenu', (e) => { e.preventDefault(); cancelArmed(); });

  const selectedHero = (): HeroCard | undefined => model?.party.find((c) => c.id === model!.selectedId) ?? model?.party.find((c) => c.selected);
  function cancelArmed(): boolean {
    if (!model) return false;
    if (model.inventory.some((i) => i.armed)) { handlers.armItem(null); return true; }
    if (selectedHero()?.abilities.some((a) => a.armed)) { handlers.armAbility(null); return true; }
    return false;
  }
  function endTurn(): void { if (model && model.canEndTurn && !model.busy && model.mode === 'combat') handlers.endTurn(); }

  function updateBar(m: HudModel, show: boolean): void {
    const hero = selectedHero();
    open(bar, show && !!hero);
    open(hint, show && !!m.hint);
    if (m.hint) setText(hint, m.hint);
    if (!hero) return;
    const combat = m.mode === 'combat';
    barRing.set(hero.portrait, hero.name, 'heroes');
    setText(barName, hero.name);
    setHtml(barPips, pipsHtml(hero.ap, hero.maxAp));
    setHtml(barMove, `${icon('boot')}<b>${hero.movesLeft}</b><small>/ ${hero.move}</small>`);
    setAttr(barMove, 'aria-label', `${hero.movesLeft} of ${hero.move} movement remaining`);
    setTip(barMove, `<h4>Movement</h4><p>Tiles this hero can still walk this turn.</p>`, 'top');
    setTip(barPips, `<h4>Action points</h4><p>Spent on abilities and items. They return at the start of each turn.</p>`, 'top');
    cls(bar, 'is-explore', !combat);
    const locked = m.busy || (combat && !m.playerTurn);
    cls(bar, 'is-locked', locked);
    keyed(abilList, hero.abilities, (a) => a.id, createAbility, (b, a) => updateAbility(b, a, locked));
    const count = m.inventory.reduce((n, i) => n + i.qty, 0);
    setText(bagBtn.querySelector('.tr-ab-count')!, count > 0 ? String(count) : '');
    cls(bagBtn, 'is-armed', invOpen);
    setAttr(bagBtn, 'aria-expanded', invOpen ? 'true' : 'false');
    setTip(bagBtn, `<h4>Satchel</h4><p>${m.inventory.length ? `${m.inventory.length} kind${m.inventory.length === 1 ? '' : 's'} of item carried by the party.` : 'Nothing yet. Lanternbrook is generous to those who ask.'}</p>`, 'top');
    endBtn.hidden = !combat;
    endBtn.disabled = !m.canEndTurn || m.busy;
    setAttr(endBtn, 'aria-label', 'End turn (E or Enter)');
  }

  // ═════════════ inventory (above the bar) ═════════════
  const invList = h('div', 'tr-inv-list tr-scroll');
  const invEmpty = h('p', 'tr-inv-empty', { text: 'The satchel is empty — for now.' });
  const invCount = h('span', 'tr-inv-count');
  const invClose = h('button', 'tr-round tr-round--sm', { type: 'button', 'aria-label': 'Close satchel', html: icon('close') });
  invClose.addEventListener('click', () => toggleInventory(false));
  const inv = h('section', 'tr-inv tr-plate', { 'aria-label': 'Satchel', 'data-open': 'false' },
    h('header', 'tr-inv-head', null, h('i', null, { html: icon('bag') }), h('h3', null, { text: 'The Party Satchel' }), invCount, invClose), invList, invEmpty);

  function createItem(i: ItemCard): HTMLElement {
    const use = h('button', 'tr-btn tr-btn--sm tr-item-use', { type: 'button' });
    return h('article', 'tr-item', { 'data-id': i.id, 'data-rarity': i.rarity },
      h('span', 'tr-item-icon', null, h('i'), h('b')),
      h('div', 'tr-item-text', null, h('h4'), h('small'), h('p')), use);
  }
  function updateItem(card: HTMLElement, i: ItemCard, locked: boolean): void {
    card.dataset.rarity = i.rarity;
    cls(card, 'is-armed', i.armed);
    const [ic, text, use] = Array.from(card.children) as [HTMLElement, HTMLElement, HTMLButtonElement];
    setHtml(ic.children[0], icon(i.icon));
    setText(ic.children[1], i.qty > 1 ? `×${i.qty}` : '');
    setText(text.children[0], i.name);
    setText(text.children[1], itemKind(i));
    setHtml(text.children[2], rich(i.description));
    const canShow = i.kind === 'consumable' || i.kind === 'charm' || i.usable;
    use.hidden = !canShow;
    setText(use, i.armed ? 'Cancel' : 'Use');
    const off = !i.armed && (!i.usable || locked);
    cls(use, 'is-off', off);
    setAttr(use, 'aria-disabled', off ? 'true' : null);
    setAttr(use, 'aria-label', i.armed ? `Cancel using ${i.name}` : `Use ${i.name}`);
    setTip(use, off && i.reason ? `<div class="tr-tip-warn" style="margin:0">${esc(i.reason)}</div>` : null, 'top');
  }
  invList.addEventListener('click', (e) => {
    const use = (e.target as Element).closest<HTMLElement>('.tr-item-use');
    const id = use?.closest<HTMLElement>('.tr-item')?.dataset.id;
    if (!use || !id || !model) return;
    const item = model.inventory.find((x) => x.id === id);
    if (!item) return;
    if (item.armed) { handlers.armItem(null); return; }
    if (!item.usable || model.busy) { nudge(use); return; }
    handlers.armItem(id);
    toggleInventory(false);   // get out of the way: the next click chooses who receives it (a figure, or a hero's card)
  });
  function toggleInventory(force?: boolean): void {
    const next = force ?? !invOpen;
    if (next === invOpen) return;
    invOpen = next;
    if (model) update(model);
  }
  function updateInventory(m: HudModel, show: boolean): void {
    open(inv, invOpen && show);
    if (!invOpen) return;
    const locked = m.busy || (m.mode === 'combat' && !m.playerTurn);
    keyed(invList, m.inventory, (i) => i.id, createItem, (card, i) => updateItem(card, i, locked));
    invEmpty.hidden = m.inventory.length > 0;
    invList.hidden = m.inventory.length === 0;
    cls(inv, 'is-many', m.inventory.length > 8);
    setText(invCount, m.inventory.length ? `${m.inventory.reduce((n, i) => n + i.qty, 0)} items` : '');
    cls(inv, 'is-many', m.inventory.length > 6);
  }

  // ═════════════ target preview (near the target) ═════════════
  const preview = h('aside', 'tr-preview tr-plate', { 'aria-live': 'polite', 'data-open': 'false' });
  function updatePreview(m: HudModel, show: boolean): void {
    const p = m.preview;
    open(preview, !!p && show);
    if (!p) return;
    cls(preview, 'is-invalid', !p.valid);
    const hit = p.hitChance !== undefined ? `<div class="tr-pv-hit"><b>${toPct(p.hitChance)}<small>%</small></b><span>to hit</span></div>` : '';
    const rows = [
      p.damage ? `<div class="tr-pv-row">${icon('sword')}<span><b>${esc(p.damage)}</b> damage</span></div>` : '',
      p.heal ? `<div class="tr-pv-row is-heal">${icon('heal')}<span><b>${esc(p.heal)}</b> healing</span></div>` : '',
      p.critChance !== undefined ? `<div class="tr-pv-row is-crit">${icon('sparkles')}<span><b>${toPct(p.critChance)}%</b> critical</span></div>` : '',
    ].join('');
    const mods = p.modifiers.length ? `<ul class="tr-pv-mods">${p.modifiers.map((x) => `<li class="${x.value < 0 ? 'is-neg' : ''}"><span>${esc(x.label)}</span><b>${signed(x.value)}</b></li>`).join('')}</ul>` : '';
    const notes = p.notes.length ? `<ul class="tr-pv-notes">${p.notes.map((n) => `<li>${rich(n)}</li>`).join('')}</ul>` : '';
    const reason = !p.valid ? `<div class="tr-pv-reason">${icon('cross')}<span>${esc(p.reason ?? 'Not a valid target')}</span></div>` : '';
    setHtml(preview, `<h4>${esc(p.title).replace('→', '<i>→</i>')}</h4>${p.valid ? `<div class="tr-pv-main">${hit}<div class="tr-pv-rows">${rows}</div></div>${mods}${notes}` : reason}`);
    // anchor beside the target, flipping to stay on screen and clear of the ability bar
    const w = preview.offsetWidth, hh = preview.offsetHeight, rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
    const gap = rem * 2.4;
    let x = p.x + gap;
    if (x + w > window.innerWidth - 10) x = p.x - gap - w;
    const y = clamp(p.y - hh * 0.62, rem * 4.2, window.innerHeight - hh - rem * 9.5);
    preview.style.transform = `translate(${Math.round(clamp(x, 10, window.innerWidth - w - 10))}px, ${Math.round(y)}px)`;
  }

  // ═════════════ interaction prompt (above an object) ═════════════
  const interName = h('h4');
  const interOpts = h('div', 'tr-inter-opts');
  const interClose = h('button', 'tr-inter-close', { type: 'button', 'aria-label': 'Dismiss', html: icon('close') });
  interClose.addEventListener('click', () => handlers.dismissInteraction());
  const inter = h('aside', 'tr-inter tr-plate', { 'aria-label': 'Interaction', 'data-open': 'false' }, h('header', null, null, h('i', null, { html: icon('hand') }), interName, interClose), interOpts);
  type InterOpt = NonNullable<HudModel['interaction']>['options'][number];
  function updateInteraction(m: HudModel, show: boolean): void {
    const it = m.interaction;
    open(inter, !!it && show);
    if (!it) return;
    setText(interName, it.name);
    keyed<InterOpt>(interOpts, it.options, (o) => o.id,
      (o) => h('button', 'tr-inter-opt', { type: 'button', 'data-id': o.id }, h('span'), h('span', 'tr-check')),
      (b, o) => {
        setText(b.children[0], o.label);
        const badge = b.children[1] as HTMLElement;
        badge.hidden = !o.check;
        if (o.check) setHtml(badge, `${icon('d20')}<b>${esc(o.check.stat)} ${o.check.dc}</b><em>${toPct(o.check.chance)}%</em>`);
        setAttr(b, 'aria-label', o.check ? `${o.label}. ${o.check.stat} check, difficulty ${o.check.dc}, ${toPct(o.check.chance)} percent chance` : o.label);
      });
    inter.dataset.object = it.objectId;
    const w = inter.offsetWidth, hh = inter.offsetHeight, rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
    let y = it.y - hh - rem * 1.2;
    const below = y < rem * 4;
    if (below) y = it.y + rem * 1.6;
    cls(inter, 'is-below', below);
    const x = clamp(it.x - w / 2, 10, window.innerWidth - w - 10);
    inter.style.transform = `translate(${Math.round(x)}px, ${Math.round(clamp(y, 10, window.innerHeight - hh - 10))}px)`;
    inter.style.setProperty('--notch', `${Math.round(clamp(it.x - x, 18, w - 18))}px`);
  }
  interOpts.addEventListener('click', (e) => {
    const id = (e.target as Element).closest<HTMLElement>('.tr-inter-opt')?.dataset.id;
    if (id && model?.interaction) handlers.interact(model.interaction.objectId, id);
  });

  // ═════════════ chronicle + dice history (bottom-right) ═════════════
  const logToggle = h('button', 'tr-log-toggle', { type: 'button', 'aria-expanded': 'false' });
  const logTicker = h('div', 'tr-log-ticker', { 'aria-hidden': 'true' });
  const logTabs = h('div', 'tr-seg tr-log-tabs', { role: 'tablist' },
    h('button', null, { type: 'button', role: 'tab', 'data-tab': 'log', text: 'Chronicle' }), h('button', null, { type: 'button', role: 'tab', 'data-tab': 'rolls', text: 'Dice' }));
  const logFull = h('div', 'tr-log-full tr-scroll', { role: 'log', 'aria-label': 'Adventure log', tabindex: 0 });
  const logPanel = h('div', 'tr-log-panel tr-plate', { 'data-open': 'false' }, logTabs, logFull);
  const log = h('section', 'tr-log', { 'aria-label': 'Chronicle' }, logPanel, logTicker, logToggle);
  logToggle.addEventListener('click', () => { logOpen = !logOpen; if (model) update(model); if (logOpen) logFull.scrollTop = logFull.scrollHeight; });
  logTabs.addEventListener('click', (e) => { const t = (e.target as HTMLElement).dataset.tab as 'log' | 'rolls' | undefined; if (t) { logTab = t; if (model) update(model); logFull.scrollTop = t === 'log' ? logFull.scrollHeight : 0; } });

  const logLineHtml = (l: HudModel['log'][number]): string => `<p class="tr-ll tr-ll--${l.kind}">${rich(l.text)}</p>`;
  function updateLog(m: HudModel, show: boolean): void {
    open(log, show);
    open(logPanel, logOpen);
    cls(log, 'is-open', logOpen);
    setHtml(logToggle, `${icon('feather')}<span>Chronicle</span>${icon(logOpen ? 'chevron-down' : 'chevron-up')}`);
    setAttr(logToggle, 'aria-expanded', logOpen ? 'true' : 'false');
    setAttr(logToggle, 'aria-label', logOpen ? 'Close the chronicle' : 'Open the chronicle and dice history');
    setHtml(logTicker, logOpen ? '' : m.log.slice(-3).map(logLineHtml).join(''));
    if (!logOpen) return;
    for (const b of Array.from(logTabs.children)) setAttr(b, 'aria-checked', (b as HTMLElement).dataset.tab === logTab ? 'true' : 'false');
    const stick = logFull.scrollHeight - logFull.scrollTop - logFull.clientHeight < 30;
    let changed: boolean;
    if (logTab === 'log') {
      changed = setHtml(logFull, m.log.length ? m.log.slice(-60).map(logLineHtml).join('') : '<p class="tr-ll tr-ll--system">The chronicle is blank. Every tale starts somewhere.</p>');
      if (changed && stick) logFull.scrollTop = logFull.scrollHeight;
    } else {
      setHtml(logFull, m.rollHistory.length ? m.rollHistory.slice(0, 40).map((r) => {
        const verdict = r.crit ? 'crit' : r.fumble ? 'fumble' : r.success === true ? 'ok' : r.success === false ? 'fail' : 'plain';
        const word = r.crit ? 'Critical' : r.fumble ? 'Fumble' : r.success === true ? 'Success' : r.success === false ? 'Failure' : '';
        return `<div class="tr-roll tr-roll--${verdict}"><span class="tr-roll-die">${icon('d20')}<b>${r.natural}</b></span><span class="tr-roll-label">${esc(r.label)}</span>` +
          `<span class="tr-roll-total"><b>${r.total}</b>${r.target !== undefined ? `<small>vs ${r.target}</small>` : ''}</span><em>${word}</em></div>`;
      }).join('') : '<p class="tr-ll tr-ll--system">No dice have been thrown yet.</p>');
    }
  }

  const diceSlot = h('div', 'tr-dice-slot');
  const br = h('div', 'tr-br', null, diceSlot, log);
  el.append(obj, party, track, topRight, insp, br, hint, inv, bar, preview, inter, pop);

  // ═════════════ update ═════════════
  function update(m: HudModel): void {
    model = m;
    el.dataset.mode = m.mode;
    const talking = m.mode === 'dialogue' || m.mode === 'choice';
    const ended = m.mode === 'ended';
    const play = !talking && !ended;
    cls(el, 'is-talking', talking);
    cls(el, 'is-busy', m.busy);
    cls(el, 'is-companions', m.controlMode === 'companions');
    cls(el, 'is-combat', m.mode === 'combat');
    updateObjectives(m);
    updateParty(m);
    updateTrack(m);
    updateCamera(m);
    updateInspect(m.inspect, play);
    updateBar(m, play);
    updateInventory(m, play);
    updatePreview(m, play);
    updateInteraction(m, play);
    updateLog(m, play);
    if (isOpen(pop) && (!popOwner || !popOwner.isConnected || !play)) closePop();
  }

  return {
    el,
    diceSlot,
    dispose(): void { document.removeEventListener('pointerdown', onDocDown, true); },
    update,
    model: () => model,
    toggleInventory,
    dismiss(): boolean {
      if (closePop()) return true;
      if (cancelArmed()) return true;
      if (invOpen) { toggleInventory(false); return true; }
      if (model?.interaction) { handlers.dismissInteraction(); return true; }
      if (logOpen) { logOpen = false; if (model) update(model); return true; }
      return false;
    },
    cycleHero(dir): void {
      if (!model) return;
      const pool = model.party.filter((c) => !c.downed && (model!.controlMode === 'full' || c.controller === 'player'));
      const list = pool.length > 1 ? pool : model.party.filter((c) => !c.downed);
      if (!list.length) return;
      const i = list.findIndex((c) => c.id === model!.selectedId);
      handlers.selectHero(list[(i + dir + list.length) % list.length].id);
    },
    hotkeyAbility(n): void {
      const hero = selectedHero();
      if (!hero) return;
      const a = hero.abilities.find((x) => x.hotkey === String(n)) ?? hero.abilities[n - 1];
      if (a) pressAbility(a.id);
    },
    endTurn,
  };
}
