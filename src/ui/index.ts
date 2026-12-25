/**
 * Tabletop Realms — 2D interface layer.
 * `createUi(parent, handlers, settings)` mounts a pointer-transparent overlay above the WebGL canvas and
 * implements the `GameUi` contract from ./api: the game pushes view-models, the UI reports intents.
 */
import '@fontsource/cinzel/400.css';
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cinzel/900.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/700.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import '@fontsource/cormorant-garamond/600-italic.css';
import './ui.css';
import './hud.css';
import './screens.css';

import type { Settings } from '../game/settings';
import type { GameUi, HudModel, UiHandlers } from './api';
import { h, open } from './dom';
import { createDialogue } from './dialogue';
import { createDice } from './dicePanel';
import { createHud } from './hud';
import { createOverlays } from './overlays';
import type { UiCtx } from './parts';
import { createInfo, createPause } from './pause';
import { createSettings } from './settingsPanel';
import { createSummary } from './summary';
import { createTitle, type TitleUi } from './title';
import { createTooltips } from './tooltip';

export type * from './api';
export { icon, ICON_NAMES } from './icons';

/** Extras beyond the GameUi contract (used by the dev demo page; harmless for the game). */
export interface GameUiExtras {
  openSettings(tab?: string): void;
  openInfo(kind: 'howto' | 'credits'): void;
  openSetup: TitleUi['openSetup'];
  toggleInventory(force?: boolean): void;
}

export function createUi(parent: HTMLElement, handlers: UiHandlers, settings: Settings): GameUi & GameUiExtras {
  let cur = settings;
  let screen: 'boot' | 'title' | 'hud' | 'summary' = 'boot';
  let hovering = false;
  let gestured = false;
  let disposed = false;

  const html = document.documentElement;
  html.classList.add('tr-rem');
  const root = h('div', 'tr-ui', { 'data-screen': screen });

  const gesture = (): void => { if (!gestured) { gestured = true; handlers.userGesture(); } };

  const ctx: UiCtx = {
    handlers,
    settings: () => cur,
    openSettings: () => settingsUi.open(),
    openInfo: (kind) => info.open(kind),
  };

  const tips = createTooltips(root);
  const hud = createHud(ctx);
  const dialogue = createDialogue(ctx);
  const dice = createDice(ctx);
  const overlays = createOverlays(ctx);
  const title = createTitle(ctx);
  const summary = createSummary(ctx);
  const pause = createPause(ctx);
  const settingsUi = createSettings(ctx);
  const info = createInfo();

  hud.diceSlot.append(dice.el);
  const modals = h('div', 'tr-layer tr-modals', null, summary.el, pause.el, settingsUi.el, info.el);
  root.append(hud.el, dialogue.el, overlays.cine, overlays.banners, overlays.toasts, title.el, modals, tips.el);
  parent.append(root);

  const modalOpen = (): boolean => title.isOpen() || summary.isOpen() || pause.isOpen() || settingsUi.isOpen() || info.isOpen();
  const setScreen = (s: typeof screen): void => { screen = s; root.dataset.screen = s; };

  // ───────────────────────── pointer bookkeeping ─────────────────────────
  const overUi = (t: EventTarget | null): boolean => t instanceof Node && t !== root && root.contains(t);
  const onPointerOver = (e: PointerEvent): void => { hovering = overUi(e.target); };
  const onPointerDown = (e: PointerEvent): void => { gesture(); hovering = overUi(e.target); };
  const onPointerUp = (e: PointerEvent): void => { if (e.pointerType !== 'mouse') window.setTimeout(() => { hovering = false; }, 0); };
  const onPointerGone = (): void => { hovering = false; };
  document.addEventListener('pointerover', onPointerOver, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('pointercancel', onPointerGone, true);
  html.addEventListener('pointerleave', onPointerGone);
  window.addEventListener('blur', onPointerGone);

  // Mouse clicks must not leave focus parked on a HUD button (Space / Enter are game keys).
  const onClick = (e: MouseEvent): void => {
    if (e.detail === 0 || modalOpen()) return;
    const a = document.activeElement;
    if (a instanceof HTMLElement && root.contains(a) && a.tagName !== 'INPUT') a.blur();
  };
  root.addEventListener('click', onClick);

  // Right-click anywhere cancels a readied ability / item.
  const onContext = (e: MouseEvent): void => {
    if (screen !== 'hud' || modalOpen()) return;
    const m = hud.model();
    if (!m) return;
    const armed = m.inventory.some((i) => i.armed) || m.party.some((c) => c.abilities.some((a) => a.armed));
    if (armed) { e.preventDefault(); if (m.inventory.some((i) => i.armed)) handlers.armItem(null); else handlers.armAbility(null); }
    else if (overUi(e.target)) e.preventDefault();
  };
  window.addEventListener('contextmenu', onContext);

  // ───────────────────────── keyboard ─────────────────────────
  function escape(): void {
    tips.hide();
    if (info.isOpen()) { info.close(); return; }
    if (settingsUi.isOpen()) { settingsUi.close(); return; }
    if (pause.isOpen()) { if (!pause.back()) handlers.pause(false); return; }
    if (summary.isOpen()) return;
    if (title.isOpen()) { title.back(); return; }
    if (screen !== 'hud') return;
    if (overlays.isCinematic()) { handlers.skip(); return; }
    if (hud.dismiss()) return;
    handlers.pause(true);
  }

  const onKey = (e: KeyboardEvent): void => {
    gesture();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const t = e.target instanceof HTMLElement ? e.target : null;
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const onControl = !!t && root.contains(t) && (typing || t.tagName === 'BUTTON' || t.getAttribute('role') === 'button');

    if (k === 'F5' || k === 'F9') {
      if (screen === 'hud' && !summary.isOpen() && !title.isOpen()) { e.preventDefault(); if (!e.repeat) { if (k === 'F5') handlers.saveGame(); else handlers.loadGame(); } }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); if (!e.repeat) escape(); return; }
    if (modalOpen() || screen !== 'hud') return;          // menus: native focus navigation only

    const activate = k === ' ' || k === 'Enter';
    if (activate && onControl) return;                    // let the focused control do its thing
    if (typing) return;

    if (k === ' ' && dice.canThrow()) { e.preventDefault(); if (!e.repeat) dice.throwNow(); return; }   // waiting dice always win the Space key
    if (dialogue.isOpen()) {
      if (dialogue.isChoice()) { if (/^[1-9]$/.test(k)) { e.preventDefault(); if (!e.repeat) dialogue.chooseKey(Number(k)); } return; }
      if (activate) { e.preventDefault(); if (!e.repeat) dialogue.advance(); }
      return;
    }
    if (overlays.isCinematic()) { if (activate) { e.preventDefault(); if (!e.repeat) handlers.skip(); } return; }
    if (k === ' ') { e.preventDefault(); if (!e.repeat) dice.throwNow(); return; }
    if (/^[1-4]$/.test(k)) { e.preventDefault(); if (!e.repeat) hud.hotkeyAbility(Number(k)); return; }
    if (k === 'e' || k === 'E' || k === 'Enter') { e.preventDefault(); if (!e.repeat) hud.endTurn(); return; }
    if (k === 'i' || k === 'I') { e.preventDefault(); if (!e.repeat) hud.toggleInventory(); return; }
    if (k === 'Tab') {
      const a = document.activeElement;
      if (a instanceof HTMLElement && a !== document.body && root.contains(a)) return;   // keyboard user is inside the UI: normal tabbing
      e.preventDefault(); hud.cycleHero(e.shiftKey ? -1 : 1);
    }
  };
  window.addEventListener('keydown', onKey);

  const onResize = (): void => {
    // 'compact' when the window is small relative to the (text-scaled) layout unit
    const rem = parseFloat(getComputedStyle(html).fontSize) || 14;
    root.classList.toggle('is-compact', window.innerWidth / rem < 85 || window.innerHeight / rem < 46);
    const m = hud.model();
    if (m && screen === 'hud') hud.update(m);
    tips.refresh();
  };
  window.addEventListener('resize', onResize);

  // ───────────────────────── settings → presentation ─────────────────────────
  function applySettings(s: Settings): void {
    cur = s;
    const ts = Math.min(1.6, Math.max(0.8, s.textScale || 1));
    // text grows fully; panels grow half as fast so a large text size still fits a small window
    const layout = 1 + (ts - 1) * 0.5;
    html.style.setProperty('--tr-layout', layout.toFixed(4));
    html.style.setProperty('--tr-font', (ts / layout).toFixed(4));
    root.classList.toggle('is-reduced', s.reducedMotion);
    root.classList.toggle('is-lite', s.quality === 'performance');
    root.classList.toggle('is-contrast', s.highContrast);
    settingsUi.apply(s);
    onResize();
  }
  applySettings(settings);

  const api: GameUi & GameUiExtras = {
    root,
    get pointerOverUi(): boolean { return hovering || modalOpen() || dialogue.isOpen(); },
    showLoading(progress, label): void { title.showLoading(progress, label); },
    showTitle(opts): void {
      setScreen('title');
      open(hud.el, false); summary.hide(); pause.set(false); overlays.setCinematic(false); root.classList.remove('is-cinematic');
      title.showTitle(opts);
    },
    showHud(): void {
      setScreen('hud');
      title.hide(); summary.hide();
      open(hud.el, true);
    },
    update(model: HudModel): void {
      hud.update(model);
      dialogue.update(model);
      dice.update(model.dice);
      tips.refresh();
    },
    banner: (kind, bannerTitle, subtitle, holdSeconds) => overlays.banner(kind, bannerTitle, subtitle, holdSeconds),
    toast: (text, kind) => overlays.toast(text, kind),
    showSummary(view): void {
      setScreen('summary');
      title.hide(); pause.set(false); open(hud.el, false); overlays.setCinematic(false); root.classList.remove('is-cinematic');
      summary.show(view);
    },
    setPaused(on, opts): void { pause.set(on, opts); if (!on) { settingsUi.close(); } },
    applySettings,
    setCinematic(on): void { overlays.setCinematic(on); root.classList.toggle('is-cinematic', on); if (on) tips.hide(); },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerGone, true);
      html.removeEventListener('pointerleave', onPointerGone);
      window.removeEventListener('blur', onPointerGone);
      window.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      hud.dispose(); dialogue.dispose(); overlays.dispose(); tips.dispose();
      root.remove();
      html.classList.remove('tr-rem');
      html.style.removeProperty('--tr-layout'); html.style.removeProperty('--tr-font');
    },
    // extras
    openSettings: (tab) => settingsUi.open(tab),
    openInfo: (kind) => info.open(kind),
    openSetup: (m, id) => title.openSetup(m, id),
    toggleInventory: (force) => hud.toggleInventory(force),
  };
  return api;
}
