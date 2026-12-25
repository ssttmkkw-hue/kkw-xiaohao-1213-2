/**
 * Interface workbench (dev/ui.html) — mounts the real UI layer over a screenshot of the tabletop and drives it with
 * mock view-models, so every state can be inspected and screenshotted without WebGL.
 *
 * URL parameters
 *   view=title | setup | howto | credits | loading | explore | interaction | combat | targeting | invalid | enemy | inspect |
 *        inventory | order | log | rolls | tip | dialogue | narrator | enemy-talk | choice | dice-await | dice-rolling |
 *        dice-result | pause | pause-confirm | settings | summary | cinematic | banner | toasts | icons | stress
 *   ctl=full|companions     control mode                     hero=knight|mage|ranger|cleric   selected hero
 *   roll=ok|fail|crit|fumble (dice-result)                   kind=chapter|combat|boss|victory|defeat|discovery|turn (banner)
 *   tab=graphics|audio|gameplay|access (settings)            outcome=defeat (summary)
 *   ts=1.4  text scale      reduced=1  reduced motion        bg=dark|bright  scene brightness     nav=1  show the view switcher
 *   hold=1  keep banners on screen for screenshots           typed=1  finish the typewriter at once
 * `window.__ready` is set once the view has rendered; `window.__ui` / `window.__state` are exposed for poking.
 */
import { ABILITIES } from '../content/abilities';
import { ITEMS } from '../content/items';
import { STATUSES } from '../content/statuses';
import { UNITS } from '../content/units';
import { DEFAULT_SETTINGS, type Settings } from '../game/settings';
import { createUi, icon, ICON_NAMES } from '../ui';
import type { AbilityButton, BannerKind, ChoiceView, DialogueView, DiceView, HeroCard, HudModel, InspectCard, ItemCard, LogLine, OrderName, StatusChip, SummaryView, TurnToken, UiHandlers } from '../ui/api';

declare global { interface Window { __ready?: boolean; __ui?: unknown; __state?: unknown } }

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'title';
const flag = (k: string): boolean => params.get(k) === '1';

// ───────────────────────── placeholder portraits ─────────────────────────
type Look = { skin: string; cloth: string; trim: string; hair: string; kind: 'helm' | 'hat' | 'hood' | 'cowl' | 'goblin' | 'skull' | 'stone' | 'spirit' | 'villager' };
const LOOKS: Record<string, Look> = {
  knight: { skin: '#e2b48c', cloth: '#8f9bb0', trim: '#e9c46a', hair: '#5a3a22', kind: 'helm' },
  mage: { skin: '#e9c3a2', cloth: '#4a4fa8', trim: '#b9a7ff', hair: '#2a2340', kind: 'hat' },
  ranger: { skin: '#d9a57c', cloth: '#3f7a4c', trim: '#d9713c', hair: '#7a3f1d', kind: 'hood' },
  cleric: { skin: '#edd0b5', cloth: '#e9e4d4', trim: '#9fd0e8', hair: '#c9b48a', kind: 'cowl' },
  goblin: { skin: '#7fae4c', cloth: '#6b4a2a', trim: '#c9a04a', hair: '#3a2a16', kind: 'goblin' },
  goblin_chief: { skin: '#6f9c3f', cloth: '#7a2f24', trim: '#e9c46a', hair: '#3a2a16', kind: 'goblin' },
  skeleton: { skin: '#e4dcc4', cloth: '#4a4a52', trim: '#8fa0a8', hair: '#e4dcc4', kind: 'skull' },
  thornling: { skin: '#9fd08a', cloth: '#2f5a3a', trim: '#d8f0a0', hair: '#2f5a3a', kind: 'spirit' },
  sentinel: { skin: '#8c8f96', cloth: '#55585f', trim: '#7fd8ff', hair: '#55585f', kind: 'stone' },
  maren: { skin: '#e2bd9c', cloth: '#7a5a8a', trim: '#e9c46a', hair: '#b9b0a6', kind: 'villager' },
  bram: { skin: '#e0a882', cloth: '#a8562f', trim: '#f0d9a0', hair: '#6b3a1c', kind: 'villager' },
};
const portraitCache = new Map<string, string>();
function portrait(id: string): string {
  const hit = portraitCache.get(id);
  if (hit) return hit;
  const L = LOOKS[id] ?? LOOKS.maren;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const bg = g.createRadialGradient(128, 104, 16, 128, 128, 190);
  bg.addColorStop(0, '#5a4530'); bg.addColorStop(0.55, '#2a1d12'); bg.addColorStop(1, '#0a0604');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
  const ell = (x: number, y: number, rx: number, ry: number, fill: string): void => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); };
  // shoulders
  g.beginPath(); g.moveTo(28, 262); g.quadraticCurveTo(40, 176, 128, 170); g.quadraticCurveTo(216, 176, 228, 262); g.closePath(); g.fillStyle = L.cloth; g.fill();
  g.beginPath(); g.moveTo(96, 176); g.lineTo(128, 214); g.lineTo(160, 176); g.lineWidth = 9; g.strokeStyle = L.trim; g.stroke();
  // neck + head
  g.fillStyle = L.skin; g.fillRect(110, 146, 36, 34);
  ell(128, 112, L.kind === 'goblin' ? 48 : 44, L.kind === 'stone' ? 54 : 50, L.skin);
  if (L.kind === 'goblin') { for (const s of [-1, 1]) { g.beginPath(); g.moveTo(128 + s * 44, 104); g.lineTo(128 + s * 98, 78); g.lineTo(128 + s * 46, 128); g.closePath(); g.fillStyle = L.skin; g.fill(); } }
  // eyes
  const eye = L.kind === 'stone' || L.kind === 'spirit' ? L.trim : L.kind === 'skull' ? '#120b06' : L.kind === 'goblin' ? '#f6e27a' : '#2a1a10';
  ell(110, 112, L.kind === 'skull' ? 10 : 6, L.kind === 'skull' ? 12 : 6, eye); ell(146, 112, L.kind === 'skull' ? 10 : 6, L.kind === 'skull' ? 12 : 6, eye);
  if (L.kind === 'stone') { g.shadowColor = L.trim; g.shadowBlur = 24; ell(128, 196, 12, 12, L.trim); g.shadowBlur = 0; }
  // headgear
  g.fillStyle = L.kind === 'hat' ? L.cloth : L.kind === 'helm' ? '#b9c2cf' : L.kind === 'hood' ? L.cloth : L.kind === 'cowl' ? L.cloth : L.hair;
  if (L.kind === 'helm') { g.beginPath(); g.arc(128, 104, 50, Math.PI, 0); g.lineTo(178, 124); g.lineTo(160, 96); g.lineTo(96, 96); g.lineTo(78, 124); g.closePath(); g.fill(); g.fillStyle = L.trim; g.fillRect(122, 40, 12, 40); }
  else if (L.kind === 'hat') { g.beginPath(); g.moveTo(54, 86); g.lineTo(202, 86); g.lineTo(150, 70); g.lineTo(168, 2); g.lineTo(104, 70); g.closePath(); g.fill(); g.fillStyle = L.trim; g.fillRect(100, 66, 56, 8); }
  else if (L.kind === 'hood' || L.kind === 'cowl') { g.beginPath(); g.arc(128, 110, 60, Math.PI * 0.95, Math.PI * 0.05); g.lineTo(176, 160); g.quadraticCurveTo(190, 100, 128, 68); g.quadraticCurveTo(66, 100, 80, 160); g.closePath(); g.fill(); }
  else if (L.kind === 'villager') { g.beginPath(); g.arc(128, 100, 48, Math.PI * 1.02, Math.PI * 1.98); g.quadraticCurveTo(128, 78, 82, 96); g.closePath(); g.fill(); }
  else if (L.kind === 'spirit') { for (const s of [-1, 0, 1]) { g.beginPath(); g.moveTo(128 + s * 30, 70); g.lineTo(128 + s * 44, 22); g.lineTo(128 + s * 14, 66); g.closePath(); g.fillStyle = L.trim; g.fill(); } }
  // vignette
  const v = g.createRadialGradient(128, 120, 70, 128, 128, 180);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.75)');
  g.fillStyle = v; g.fillRect(0, 0, 256, 256);
  const url = c.toDataURL('image/png');
  portraitCache.set(id, url);
  return url;
}

// ───────────────────────── mock world ─────────────────────────
const chip = (id: keyof typeof STATUSES, duration: number): StatusChip => {
  const s = STATUSES[id];
  return { id, name: s.name, icon: s.icon, description: s.description, duration, good: s.kind === 'buff' };
};

function details(id: string): string[] {
  const a = ABILITIES[id];
  const out: string[] = [];
  if (a.damage) out.push(`${a.damage.dice}${a.damage.stat !== 'none' ? ` + ${a.damage.stat}` : ''}${a.damage.bonus ? ` + ${a.damage.bonus}` : ''} ${a.damage.type} damage`);
  if (a.heal) out.push(`Heals ${a.heal.dice}${a.heal.stat !== 'none' ? ` + ${a.heal.stat}` : ''}`);
  if (a.roll === 'attack') out.push('Attack roll: d20 + Accuracy vs Defence');
  if (a.area) out.push(a.area.shape === 'burst' ? `Burst — ${a.area.radius * 2 + 1}×${a.area.radius * 2 + 1} tiles` : a.area.shape === 'line' ? `Line — ${a.area.radius} tiles` : `Aura — ${a.area.radius} tiles around you`);
  if (a.extraTargets) out.push(`Up to ${a.extraTargets + 1} targets`);
  return out;
}

interface DemoState {
  mode: HudModel['mode']; controlMode: 'full' | 'companions'; playerHeroId: string; selectedId: string;
  armed: string | null; armedItem: string | null; orders: Record<string, OrderName>; camera: HudModel['cameraMode'];
  dialogueIndex: number; dialogue: DialogueView[] | null; choice: ChoiceView | null; dice: DiceView | null;
  inspect: InspectCard | null; preview: HudModel['preview']; interaction: HudModel['interaction']; hint: string;
  activeId: string; round: number; busy: boolean; stress: boolean; paused: boolean; log: LogLine[];
}

const HEROES = ['knight', 'mage', 'ranger', 'cleric'] as const;
const HP: Record<string, [number, number]> = { knight: [24, 30], mage: [7, 18], ranger: [22, 22], cleric: [0, 24] };
const AP: Record<string, number> = { knight: 2, mage: 3, ranger: 1, cleric: 0 };
const STAT: Record<string, StatusChip[]> = {
  knight: [chip('guarding', 1), chip('blessed', 2)],
  mage: [chip('burning', 2), chip('shielded', 3)],
  ranger: [chip('evasive', 1)],
  cleric: [],
};
const COOLDOWN: Record<string, number> = { shield_bash: 2, frost_field: 1, multi_shot: 3 };

const st: DemoState = {
  mode: 'combat', controlMode: (params.get('ctl') as 'full' | 'companions') ?? 'full', playerHeroId: 'knight', selectedId: params.get('hero') ?? 'knight',
  armed: null, armedItem: null, orders: { knight: 'defend', mage: 'focus', ranger: 'follow', cleric: 'healFirst' }, camera: 'tabletop',
  dialogueIndex: 0, dialogue: null, choice: null, dice: null, inspect: null, preview: null, interaction: null,
  hint: '', activeId: 'knight', round: 3, busy: false, stress: false, paused: false,
  log: [
    { seq: 1, kind: 'story', text: 'The trail of cold light ends at a ring of standing stones.' },
    { seq: 2, kind: 'system', text: 'Combat begins — Round 1.' },
    { seq: 3, kind: 'action', text: 'Fenn looses a Precision Shot at the Goblin Raider.' },
    { seq: 4, kind: 'roll', text: 'd20 (14) + 6 = 20 vs Defence 11 — hit for 7 pierce.' },
    { seq: 5, kind: 'combat', text: 'Goblin Raider is Marked.' },
    { seq: 6, kind: 'action', text: 'Grikk bellows the Sigil-Snatcher\'s Howl.' },
    { seq: 7, kind: 'combat', text: 'Ilyra Vey is set Burning by a thrown torch.' },
    { seq: 8, kind: 'loot', text: 'Found: Lanternbrook Tonic ×1.' },
    { seq: 9, kind: 'combat', text: 'Sister Maelis falls! An ally can still rouse her.' },
    { seq: 10, kind: 'roll', text: 'Ser Garrick — Sword Strike: natural 20. *Critical!* 14 slash.' },
    { seq: 11, kind: 'system', text: 'Round 3 — Ser Garrick\'s turn.' },
  ],
};

function hero(id: string): HeroCard {
  const u = UNITS[id];
  const [hp, maxHp] = HP[id];
  const active = st.mode === 'combat' && st.activeId === id;
  const controller: 'player' | 'ai' = st.controlMode === 'full' || st.playerHeroId === id ? 'player' : 'ai';
  const ap = st.mode === 'combat' ? AP[id] : 3;
  const abilities: AbilityButton[] = u.abilities.map((aid, i) => {
    const a = ABILITIES[aid];
    const cd = st.mode === 'combat' ? COOLDOWN[aid] ?? 0 : 0;
    const noAp = a.apCost > ap;
    const usable = st.mode === 'combat' ? !cd && !noAp && active : false;
    return {
      id: aid, name: a.name, icon: a.icon, description: a.description, apCost: a.apCost, cooldown: a.cooldown, cooldownLeft: cd,
      range: a.range, targeting: a.targeting, details: details(aid),
      usable, reason: usable ? undefined : st.mode !== 'combat' ? 'Only in battle' : cd ? `On cooldown (${cd})` : noAp ? 'Not enough action points' : 'Not this hero\'s turn',
      armed: st.armed === aid && st.selectedId === id, hotkey: String(i + 1),
    };
  });
  let statuses = st.mode === 'combat' ? STAT[id] : [];
  let name = u.name;
  if (st.stress && id === 'mage') { name = 'Ilyra Vey of the Meridian Observatory'; statuses = [chip('burning', 2), chip('chilled', 1), chip('slowed', 2), chip('shielded', 3), chip('blessed', 2), chip('marked', 1), chip('evasive', 1), chip('exposed', 2)]; }
  return {
    id, name, title: u.title ?? '', role: u.role ?? '', portrait: portrait(id), hp: st.mode === 'combat' ? hp : Math.max(hp, 9), maxHp, ap, maxAp: 3,
    movesLeft: active ? Math.max(0, u.stats.move - 1) : u.stats.move, move: u.stats.move, armor: u.stats.armor,
    stats: { might: u.stats.might, magic: u.stats.magic, finesse: u.stats.finesse, spirit: u.stats.spirit, accuracy: u.stats.accuracy },
    statuses, downed: st.mode === 'combat' && hp <= 0, active, selected: st.selectedId === id, controller, order: st.orders[id],
    personality: u.personality ?? '', lore: u.lore ?? '', abilities,
  };
}

function tokens(): TurnToken[] {
  const order: [string, string, string, number, boolean][] = [
    ['knight', 'knight', 'Ser Garrick', 0.8, false], ['g1', 'goblin', 'Goblin Raider', 0.4, false], ['ranger', 'ranger', 'Fenn', 1, false],
    ['chief', 'goblin_chief', 'Grikk', 0.9, false], ['mage', 'mage', 'Ilyra Vey', 0.39, false], ['g2', 'goblin', 'Goblin Raider', 1, false],
    ['cleric', 'cleric', 'Sister Maelis', 0, true], ['g3', 'goblin', 'Goblin Raider', 0, true],
  ];
  if (st.stress) order.push(['t1', 'thornling', 'Thornling', 0.7, false], ['s1', 'skeleton', 'Skeleton Guardian', 1, false]);
  return order.map(([id, look, name, hpFrac, downed]) => ({ id, name, portrait: portrait(look), team: look in { knight: 1, mage: 1, ranger: 1, cleric: 1 } ? 'heroes' : 'enemies', active: id === st.activeId, downed, hpFrac }));
}

function inventory(count = 6): ItemCard[] {
  const ids = ['healing_potion', 'honey_cakes', 'whetstone', 'kite_charm', 'scout_journal', 'lantern_sigil', 'spirit_seed', 'fire_scroll', 'moonwater', 'warden_bracer', 'forgotten_lantern'];
  const qty: Record<string, number> = { healing_potion: 3, honey_cakes: 2 };
  const out: ItemCard[] = ids.slice(0, count).map((id) => {
    const it = ITEMS[id];
    const usable = !!it.use && !st.busy;
    return { id, name: it.name, description: it.description, icon: it.icon, qty: qty[id] ?? 1, kind: it.kind, rarity: it.rarity, usable, reason: it.use ? undefined : it.kind === 'equipment' ? 'Worn — always in effect' : 'A keepsake for the right moment', armed: st.armedItem === id };
  });
  if (count > 11) out.push({ id: 'x', name: 'A Suspiciously Long-Named Curio of Uncertain Provenance', description: 'Nobody remembers picking this up. It rattles.', icon: 'mystery', qty: 12, kind: 'quest', rarity: 'common', usable: false, reason: 'It does nothing. Probably.', armed: false });
  return out;
}

const goblinInspect = (): InspectCard => {
  const u = UNITS.goblin_chief;
  return {
    id: 'chief', name: u.name, title: u.title ?? '', role: u.role ?? '', team: 'enemies', portrait: portrait('goblin_chief'), hp: 18, maxHp: 20, armor: u.stats.armor, move: u.stats.move,
    statuses: [chip('marked', 2), chip('blessed', 1)], lore: u.lore ?? '',
    notes: ['Carries the Lantern Sigil', 'Goblins within 3 tiles fight harder while he stands'],
    abilities: u.abilities.map((id) => ({ name: ABILITIES[id].name, icon: ABILITIES[id].icon, description: ABILITIES[id].description })),
  };
};

function model(): HudModel {
  const combat = st.mode === 'combat' || (st.dialogue !== null && view === 'enemy-talk');
  const party = HEROES.map(hero);
  const d = st.dialogue ? st.dialogue[Math.min(st.dialogueIndex, st.dialogue.length - 1)] : null;
  const active = party.find((p) => p.active);
  const playerTurn = st.mode !== 'combat' || (!!active && active.controller === 'player');
  return {
    mode: d ? 'dialogue' : st.choice ? 'choice' : st.mode, boardName: st.mode === 'combat' || view === 'enemy' ? 'The Standing Stones' : 'Lanternbrook Village',
    chapter: st.mode === 'combat' ? 2 : 1, chapterTitle: st.mode === 'combat' ? 'The Whisperwood' : 'Lanternbrook', round: combat ? st.round : 0,
    busy: st.busy, playerTurn, controlMode: st.controlMode, playerHeroId: st.playerHeroId, party,
    turnOrder: combat ? tokens() : [], selectedId: st.selectedId, inspect: st.inspect,
    objectives: st.mode === 'combat'
      ? [{ id: 'a', text: 'Follow the trail of cold light', done: true }, { id: 'b', text: 'Defeat Grikk and recover the Lantern Sigil', done: false }, { id: 'c', text: 'Optional — find what is crying in the glade', done: false }]
      : [{ id: 'a', text: 'Speak with Caretaker Maren at the lantern shrine', done: true }, { id: 'b', text: 'Optional — prepare in the village: visit the inn, the market and the forge', done: false }, { id: 'c', text: 'Take the north road into the Whisperwood', done: false }],
    inventory: inventory(st.stress ? 12 : view === 'inventory' ? 8 : 6), log: st.log,
    hint: st.hint || (st.armed ? `Choose a target for ${ABILITIES[st.armed].name} — right-click to cancel` : st.armedItem ? `Choose who receives ${ITEMS[st.armedItem].name} — right-click to cancel` : ''),
    canEndTurn: st.mode === 'combat' && playerTurn && !st.busy, preview: st.preview, interaction: st.interaction, dialogue: d, choice: d ? null : st.choice, dice: st.dice,
    cameraMode: st.camera,
    rollHistory: [
      { label: 'Ser Garrick — Sword Strike', natural: 20, total: 25, target: 12, success: true, crit: true, fumble: false },
      { label: 'Goblin Raider — Rusty Shiv', natural: 9, total: 13, target: 15, success: false, crit: false, fumble: false },
      { label: 'Ilyra Vey — Read the frost-traces', natural: 15, total: 19, target: 14, success: true, crit: false, fumble: false },
      { label: 'Fenn — Piercing Arrow', natural: 1, total: 7, target: 12, success: false, crit: false, fumble: true },
      { label: 'Grikk — Notched Cleaver', natural: 12, total: 17, target: 15, success: true, crit: false, fumble: false },
    ],
  };
}

// ───────────────────────── handlers: just enough behaviour to click around ─────────────────────────
let settings: Settings = { ...DEFAULT_SETTINGS, volumes: { ...DEFAULT_SETTINGS.volumes }, textScale: Number(params.get('ts') ?? 1), reducedMotion: flag('reduced') };
const say = (...a: unknown[]): void => console.log('[ui]', ...a);
const push = (): void => ui.update(model());
const SAVE = { exists: true, label: 'Chapter II — The Whisperwood', when: 'Saved 4 minutes ago · 38 min played' };
const TITLE_OPTS = {
  canContinue: !flag('fresh'), continueLabel: 'Chapter II — The Whisperwood · 38 min', version: 'v0.1.0',
  heroes: HEROES.map((id) => ({ id, name: UNITS[id].name, title: UNITS[id].title ?? '', role: UNITS[id].role ?? '', portrait: portrait(id), personality: UNITS[id].personality ?? '' })),
};

const handlers: UiHandlers = {
  newGame(o) { say('newGame', o); st.controlMode = o.controlMode; st.playerHeroId = o.heroId; st.selectedId = o.heroId; st.mode = 'explore'; ui.showHud(); push(); void ui.banner('chapter', 'Lanternbrook', 'Chapter One — A Light Gone Missing'); },
  continueGame() { say('continueGame'); st.mode = 'combat'; ui.showHud(); push(); },
  selectHero(id) { say('selectHero', id); st.selectedId = id; st.armed = null; push(); },
  armAbility(id) { say('armAbility', id); st.armed = id; st.armedItem = null; st.preview = null; push(); },
  armItem(id) { say('armItem', id); st.armedItem = id; st.armed = null; push(); },
  endTurn() { say('endTurn'); st.activeId = st.activeId === 'knight' ? 'g1' : 'knight'; st.armed = null; push(); void ui.banner('turn', st.activeId === 'knight' ? 'Your Turn' : 'Enemy Turn', st.activeId === 'knight' ? 'Ser Garrick' : 'Goblin Raider'); },
  interact(o, i) { say('interact', o, i); st.interaction = null; push(); ui.toast('Read the frost-traces at the shrine', 'secret'); },
  dismissInteraction() { say('dismissInteraction'); st.interaction = null; push(); },
  advanceDialogue() { say('advanceDialogue'); if (st.dialogue && st.dialogueIndex < st.dialogue.length - 1) st.dialogueIndex++; else { st.dialogue = null; st.dialogueIndex = 0; } push(); },
  choose(i) { say('choose', i); st.choice = null; push(); ui.toast('The spirit remembers your kindness', 'info'); },
  setOrder(id, o) { say('setOrder', id, o); st.orders[id] = o; push(); },
  setControl(m, heroId) { say('setControl', m, heroId); st.controlMode = m; if (heroId) { st.playerHeroId = heroId; st.selectedId = heroId; } push(); },
  setCameraMode(m) { say('setCameraMode', m); st.camera = m; push(); },
  focusUnit(id) { say('focusUnit', id); },
  hoverUnit(id) { say('hoverUnit', id); },
  throwDice() { say('throwDice'); if (st.dice) { st.dice = { ...st.dice, phase: 'rolling' }; push(); window.setTimeout(() => { st.dice = diceResult('ok'); push(); }, 1200); } },
  skip() { say('skip'); ui.setCinematic(false); },
  pause(on) { say('pause', on); st.paused = on; ui.setPaused(on, { canRestartEncounter: st.mode === 'combat', save: SAVE }); },
  saveGame() { say('saveGame'); ui.toast('Adventure saved', 'info'); },
  loadGame() { say('loadGame'); ui.toast('Adventure loaded', 'info'); },
  restartEncounter() { say('restartEncounter'); ui.setPaused(false); },
  restartAdventure() { say('restartAdventure'); ui.setPaused(false); ui.showTitle(TITLE_OPTS); },
  quitToTitle() { say('quitToTitle'); ui.setPaused(false); ui.showTitle(TITLE_OPTS); },
  changeSettings(patch) { say('changeSettings', patch); settings = { ...settings, ...patch, volumes: { ...settings.volumes, ...(patch.volumes ?? {}) } }; ui.applySettings(settings); },
  resetSettings() { say('resetSettings'); settings = { ...DEFAULT_SETTINGS, volumes: { ...DEFAULT_SETTINGS.volumes } }; ui.applySettings(settings); },
  userGesture() { say('userGesture'); },
};

function diceResult(kind: string): DiceView {
  const base = { phase: 'result' as const, label: 'Ser Garrick — Sword Strike', byPlayer: true, modifier: 7, modifiers: [{ label: 'Accuracy', value: 5 }, { label: 'Blessed', value: 2 }], target: 12, targetLabel: 'Defence' };
  if (kind === 'crit') return { ...base, natural: 20, total: 27, success: true, crit: true, fumble: false, extra: [{ die: 'd8', value: 7, label: 'slash' }, { die: 'd8', value: 5, label: 'critical' }] };
  if (kind === 'fumble') return { ...base, label: 'Fenn — Piercing Arrow', natural: 1, modifier: 4, modifiers: [{ label: 'Accuracy', value: 6 }, { label: 'Long range', value: -2 }], total: 5, success: false, crit: false, fumble: true, extra: [] };
  if (kind === 'fail') return { ...base, label: 'Ilyra Vey — Calm the spirit', natural: 6, modifier: 2, modifiers: [{ label: 'Spirit', value: 2 }], total: 8, target: 13, targetLabel: 'Difficulty', success: false, crit: false, fumble: false, extra: [] };
  return { ...base, natural: 14, total: 21, success: true, crit: false, fumble: false, extra: [{ die: 'd8', value: 6, label: 'slash' }] };
}

const SUMMARY: SummaryView = {
  outcome: params.get('outcome') === 'defeat' ? 'The Light Fails' : 'Victory', title: params.get('outcome') === 'defeat' ? 'The Lantern Stays Dark' : 'The Lantern Burns Again',
  epilogue: [
    'They carried it home at dusk, wrapped in Fenn\'s scarf, and every window in Lanternbrook was already lit to meet it. Maren set the Lantern on its stone with hands that did not quite stop shaking.',
    'It caught at once — not fire, not moonlight, but something older and *kinder* than both. The frost went out of the Whisperwood by morning.',
    'Under the hill, a patient thing of stone and rune sat down at last, its watch ended, and let the dark be only dark.',
  ],
  stats: [{ label: 'Battles won', value: '4' }, { label: 'Damage dealt', value: '312' }, { label: 'Healing done', value: '96' }, { label: 'Critical hits', value: '7' }, { label: 'Fumbles', value: '3' }, { label: 'Dice thrown', value: '128' }],
  heroes: [
    { name: 'Ser Garrick', portrait: portrait('knight'), lines: ['Took 84 damage for others', 'Never once fell'] },
    { name: 'Ilyra Vey', portrait: portrait('mage'), lines: ['118 damage dealt', 'Read every inscription'] },
    { name: 'Fenn', portrait: portrait('ranger'), lines: ['Most foes felled (9)', 'Counted. Won. Again.'] },
    { name: 'Sister Maelis', portrait: portrait('cleric'), lines: ['96 health restored', 'Raised 2 fallen allies'] },
  ],
  decisions: ['Befriended the frightened spirit of the Whisperwood.', 'Shared Bram\'s honey cakes instead of eating them.', 'Let the Sentinel\'s watch end in peace.'],
  secrets: { found: ['Read the frost-traces at the shrine', 'The hollow behind the waterfall'], total: 5 },
  playTime: '1 h 12 min',
};

// ───────────────────────── mount ─────────────────────────
const scene = document.getElementById('scene')!;
if (params.get('bg')) scene.classList.add(params.get('bg')!);
const ui = createUi(document.body, handlers, settings);
window.__ui = ui; window.__state = st;

const VIEWS = ['title', 'setup', 'howto', 'credits', 'loading', 'explore', 'interaction', 'combat', 'targeting', 'invalid', 'enemy', 'inspect', 'inventory', 'order', 'log', 'rolls', 'tip', 'dialogue', 'narrator', 'enemy-talk', 'choice', 'dice-await', 'dice-rolling', 'dice-result', 'pause', 'pause-confirm', 'settings', 'summary', 'cinematic', 'banner', 'toasts', 'icons', 'stress'];
const nav = document.getElementById('nav')!;
if (flag('nav')) {
  nav.classList.add('on');
  for (const v of VIEWS) { const a = document.createElement('a'); a.href = `?view=${v}&nav=1`; a.textContent = v; if (v === view) a.className = 'cur'; nav.append(a); }
}

const vw = (f: number): number => Math.round(window.innerWidth * f);
const vh = (f: number): number => Math.round(window.innerHeight * f);
const after = (ms: number, fn: () => void): void => { window.setTimeout(fn, ms); };
const hover = (sel: string): void => { document.querySelector(sel)?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); };
const hud = (): void => { ui.showHud(); push(); };
let settle = 450;

switch (view) {
  case 'loading': ui.showLoading(0.62, 'Painting the miniatures…'); break;
  case 'title': ui.showTitle(TITLE_OPTS); break;
  case 'setup': ui.showTitle(TITLE_OPTS); ui.openSetup((params.get('ctl') as 'full' | 'companions') ?? 'companions', params.get('hero') ?? 'ranger'); break;
  case 'howto': ui.showTitle(TITLE_OPTS); ui.openInfo('howto'); break;
  case 'credits': ui.showTitle(TITLE_OPTS); ui.openInfo('credits'); break;
  case 'explore': st.mode = 'explore'; st.hint = 'Click a tile to walk there — click anything that glints to interact'; hud(); break;
  case 'interaction':
    st.mode = 'explore';
    st.interaction = { objectId: 'shrine', name: 'The Empty Lantern Shrine', x: vw(0.47), y: vh(0.33), options: [
      { id: 'examine', label: 'Look closer at the soot-stained stone' },
      { id: 'traces', label: 'Read the frost-traces', check: { stat: 'Magic', dc: 12, chance: 0.65 } },
      { id: 'pray', label: 'Offer a quiet prayer', check: { stat: 'Spirit', dc: 9, chance: 0.8 } },
    ] };
    hud(); break;
  case 'combat': hud(); break;
  case 'stress': st.stress = true; st.controlMode = 'companions'; hud(); ui.toggleInventory(true); break;
  case 'targeting':
    st.selectedId = 'knight'; st.armed = 'sword_strike';
    st.preview = { title: 'Sword Strike → Grikk', hitChance: 75, critChance: 10, damage: '6–13 slash', modifiers: [{ label: 'Accuracy', value: 5 }, { label: 'Blessed', value: 2 }, { label: 'Marked target', value: 3 }, { label: 'High ground (foe)', value: -2 }], notes: ['Grikk is Marked: +2 damage'], valid: true, x: vw(0.56), y: vh(0.42) };
    st.inspect = goblinInspect();
    hud(); break;
  case 'invalid':
    st.armed = 'heroic_charge';
    st.preview = { title: 'Heroic Charge → Goblin Raider', modifiers: [], notes: [], valid: false, reason: 'The path is blocked by the standing stone', x: vw(0.6), y: vh(0.4) };
    hud(); break;
  case 'enemy': st.activeId = 'chief'; st.busy = true; st.hint = 'Grikk is taking his turn…'; st.inspect = goblinInspect(); hud(); break;
  case 'inspect': st.inspect = goblinInspect(); hud(); break;
  case 'inventory': st.armedItem = params.get('armed'); hud(); ui.toggleInventory(true); break;
  case 'order': st.controlMode = 'companions'; hud(); after(60, () => (document.querySelectorAll<HTMLElement>('.tr-order')[1] ?? document.querySelector<HTMLElement>('.tr-order'))?.click()); break;
  case 'log': hud(); after(60, () => document.querySelector<HTMLElement>('.tr-log-toggle')?.click()); break;
  case 'rolls': hud(); after(60, () => { document.querySelector<HTMLElement>('.tr-log-toggle')?.click(); document.querySelector<HTMLElement>('.tr-log-tabs [data-tab="rolls"]')?.click(); }); break;
  case 'tip': st.selectedId = params.get('hero') ?? 'mage'; st.activeId = st.selectedId; hud(); after(80, () => hover(params.get('sel') ?? '.tr-abils .tr-ab:nth-child(2)')); settle = 900; break;
  case 'dialogue':
    st.mode = 'explore';
    st.dialogue = [
      { speaker: 'Caretaker Maren', title: 'Keeper of the Lantern', portrait: portrait('maren'), team: 'neutral', mood: 'worried', index: 1, count: 8, text: 'It has never once gone dark. Not in storm, not in war. Last night it guttered blue, and I heard something *laughing* on the roofs.' },
      { speaker: 'Ilyra Vey', title: 'The Astral Mage', portrait: portrait('mage'), team: 'heroes', mood: 'joy', index: 2, count: 8, text: 'A sealed Warden vault. Under a hill. With a guardian. Maren, you had me at "residue".' },
    ];
    hud(); break;
  case 'narrator':
    st.mode = 'explore';
    st.dialogue = [{ speaker: 'Narrator', team: 'narrator', index: 0, count: 6, text: 'Lanternbrook. For three hundred years a single lantern has burned in its square, and for three hundred years nothing worse than rain has come down the north road.' }];
    hud(); break;
  case 'enemy-talk':
    st.dialogue = [{ speaker: 'Stonebound Sentinel', title: 'Last Keeper of the Lantern', portrait: portrait('sentinel'), team: 'enemies', index: 0, count: 2, text: 'NONE. SHALL. TAKE. THE. LIGHT.' }];
    hud(); ui.setCinematic(true); break;
  case 'choice':
    st.mode = 'explore';
    st.choice = { prompt: 'Something small and bright is crying in the roots. It flinches from the lantern-frost on your boots.', speaker: 'A Frightened Spirit', portrait: portrait('thornling'), options: [
      { label: 'Offer it one of Bram\'s honey cakes', hint: 'Uses a Honey Cake. The little spirits are mad for them.', enabled: true },
      { label: 'Speak gently, as you would to a child', hint: 'Sister Maelis leads.', check: { stat: 'Spirit', dc: 11, modifier: 4, chance: 0.7 }, enabled: true },
      { label: 'Name it in the old tongue of the wood', hint: 'Ilyra thinks she can pronounce it. Probably.', check: { stat: 'Magic', dc: 15, modifier: 4, chance: 0.5 }, enabled: true },
      { label: 'Ask the Scout\'s Journal for guidance', hint: 'You have not found the journal.', enabled: false },
      { label: 'Leave it be and move on', enabled: true },
    ] };
    hud(); break;
  case 'dice-await': st.busy = true; st.dice = { phase: 'awaiting', label: 'Ser Garrick — Sword Strike', byPlayer: true, modifier: 7, modifiers: [{ label: 'Accuracy', value: 5 }, { label: 'Blessed', value: 2 }], target: 12, targetLabel: 'Defence', extra: [] }; st.hint = 'Throw the dice — click the tray or press Space'; hud(); break;
  case 'dice-rolling': st.busy = true; st.dice = { phase: 'rolling', label: 'Ser Garrick — Sword Strike', byPlayer: true, modifier: 7, modifiers: [], extra: [] }; hud(); break;
  case 'dice-result': st.busy = true; st.dice = diceResult(params.get('roll') ?? 'ok'); hud(); settle = 900; break;
  case 'pause': hud(); handlers.pause(true); break;
  case 'pause-confirm': hud(); handlers.pause(true); after(60, () => document.querySelector<HTMLElement>('.tr-pause .is-danger')?.click()); break;
  case 'settings': if (params.get('from') === 'title') ui.showTitle(TITLE_OPTS); else { hud(); handlers.pause(true); } ui.openSettings(params.get('tab') ?? 'graphics'); break;
  case 'summary': ui.showHud(); st.mode = 'ended'; push(); ui.showSummary(SUMMARY); break;
  case 'cinematic': st.busy = true; hud(); ui.setCinematic(true); settle = 1100; break;
  case 'banner': {
    const kind = (params.get('kind') ?? 'chapter') as BannerKind;
    const TEXT: Record<BannerKind, [string, string]> = {
      chapter: ['The Whisperwood', 'Chapter Two — Frost in High Summer'], combat: ['Combat!', 'Goblins burst from the thicket'], boss: ['Stonebound Sentinel', 'Last Keeper of the Lantern'],
      victory: ['Victory', 'The glade falls quiet'], defeat: ['The Party Has Fallen', 'The lantern-road goes dark'], discovery: ['A Hidden Hollow', 'Something glints behind the waterfall'], turn: [params.get('title') ?? 'Your Turn', 'Ser Garrick'],
    };
    st.mode = kind === 'chapter' || kind === 'discovery' ? 'explore' : 'combat';
    hud();
    void ui.banner(kind, TEXT[kind][0], TEXT[kind][1], flag('hold') ? 600 : undefined).then(() => say('banner finished'));
    settle = kind === 'chapter' ? 2600 : 1300;
    break;
  }
  case 'toasts':
    st.mode = 'explore'; hud();
    ui.toast('Adventure saved', 'info'); ui.toast('Whisperwood Seed', 'loot'); ui.toast('Take the north road into the Whisperwood', 'objective'); ui.toast('The hollow behind the waterfall', 'secret');
    after(200, () => ui.toast('Not enough action points', 'warn'));
    break;
  case 'icons': {
    const sheet = document.createElement('div');
    sheet.style.cssText = 'position:fixed;inset:0;z-index:50;overflow:auto;padding:18px 22px;display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px;background:#1c120b;align-content:start';
    for (const n of [...ICON_NAMES, 'does-not-exist']) {
      const cell = document.createElement('div');
      cell.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:5px;padding:9px 2px 6px;border:1px solid #4a3614;border-radius:6px;color:#f1d994;font:10px/1.2 ui-monospace,Menlo,monospace;background:#120b06';
      cell.innerHTML = `${icon(n, 40)}<span style="color:#9d8c6c">${n}</span>`;
      sheet.append(cell);
    }
    document.body.append(sheet);
    break;
  }
  default: ui.showTitle(TITLE_OPTS);
}
if (flag('typed')) after(120, () => document.querySelector<HTMLElement>('.tr-dlg')?.click());

void document.fonts.ready.then(() => after(settle, () => { window.__ready = true; }));
