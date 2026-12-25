import * as THREE from 'three';
import {
  canInteract, chooseAIAction, createGame, currentUnit, dispatch, evalCondition, findPath, interactTile, isTileRevealed, terrainAt,
  objectFootprint, objectInteractions, pathCost, autoPlayStep,
  type Action, type AutoPlayOptions, type BoardDef, type ContentDB, type GameEvent, type GameState, type Id, type RollResult,
  type UnitState, type Vec2, type ZoneState,
} from '../engine';
import { CONTENT, HERO_IDS } from '../content';
import { Stage, type QualityPreset } from '../render/core/stage';
import { buildBoard, type BoardView } from '../render/boards';
import { buildTable, type TableView } from '../render/table/table';
import { createMini, type Mini } from '../render/minis';
import { createDiceTray, DiceSystem, preloadDice, type DiceStyle, type DiceTrayInfo, type DieRequest } from '../render/dice';
import { AudioEngine, type AmbiencePreset, type MusicTrack, type SfxName } from '../audio';
import type { DiceView, GameUi, UiHandlers } from '../ui/api';

export type UiFactory = (parent: HTMLElement, handlers: UiHandlers, settings: Settings) => GameUi;
import { SettingsStore, type Settings } from './settings';
import { CameraRig, type CameraModeName } from './camera';
import { TileOverlay } from './overlay';
import { attachStatus, Vfx, type StatusHandle } from './vfx';
import { WorldUi } from './worldui';
import { Presenter } from './presenter';
import { portraitOf } from './portrait';
import { clearSave, describeSave, latestSave, peekSave, readSave, writeSave, type SaveMeta } from './save';
import { buildHud, buildSummary } from './hud';
import { Input } from './input';
import { HeroCards } from './cards';

export const VERSION = '0.1.0';
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const facingToRot = (f: number) => -f * (Math.PI / 2);
const AMBIENCE: Record<string, AmbiencePreset> = { title: 'title', village_day: 'village_day', village_dusk: 'village_dusk', village_festival: 'village_festival', forest_dusk: 'forest', crypt: 'crypt', crypt_boss: 'crypt_boss' };

export interface Armed { kind: 'ability' | 'item'; id: Id }

export class Game {
  readonly content: ContentDB = CONTENT;
  state!: GameState;
  readonly stage: Stage;
  readonly rig: CameraRig;
  readonly overlay = new TileOverlay();
  readonly vfx = new Vfx();
  readonly worldui: WorldUi;
  readonly presenter: Presenter;
  readonly audio = new AudioEngine();
  readonly settings = new SettingsStore();
  readonly ui: GameUi;
  readonly h: UiHandlers;
  readonly input: Input;
  table!: TableView;
  private trayLamp!: THREE.SpotLight;
  cards!: HeroCards;
  tray!: DiceTrayInfo;
  dice!: DiceSystem;
  board: BoardView | null = null;
  readonly minis = new Map<Id, Mini>();
  private readonly unitLayer = new THREE.Group();
  private readonly statusFx = new Map<Id, Map<string, StatusHandle>>();
  private readonly fadeEl: HTMLElement;

  phase: 'loading' | 'title' | 'playing' | 'summary' = 'loading';
  busy = false; paused = false; auto = false;
  /** increments after every dispatch: cheap cache key for overlays */
  rev = 0;
  selectedId: Id | null = null;
  armed: Armed | null = null;
  inspectId: Id | null = null;
  prompt: { objectId: Id } | null = null;
  hoverTile: Vec2 | null = null; hoverUnitId: Id | null = null; hoverObjectId: Id | null = null;
  pointer = { x: 0, y: 0 };
  diceView: DiceView | null = null;
  diceAwait: { throwNow: (p?: { dir?: { x: number; z: number }; power?: number }) => void } | null = null;
  rollHistory: { label: string; natural: number; total: number; target?: number; success?: boolean; crit: boolean; fumble: boolean }[] = [];
  atmosphere = 'title';
  playSeconds = 0;
  private hudDirty = true; private hudT = 0;
  private timeScale = 1; private slowT = 0; private hitStopT = 0; private fast = false;
  private tableK = 0; private diceShot = false;
  private pulses: { light: THREE.PointLight; t: number; dur: number; peak: number }[] = [];
  private last = 0; private frames = 0; private fpsT = 0; fps = 0; frameMs = 0;
  private lastSpoken = '';
  private titleSpin = 0;
  /** automation: stop drawing so a headless browser can capture the last frame */
  renderEnabled = true;
  /** how much faster the presentation runs while fast-forwarding (Space during an action) */
  fastFactor = 4;

  constructor(readonly host: HTMLElement, canvas: HTMLCanvasElement, makeUi: UiFactory) {
    this.stage = new Stage(canvas);
    this.stage.renderer.info.autoReset = false;
    this.rig = new CameraRig(this.stage, canvas);
    // tall scenery the close camera must not sit inside (crypt walls are cut low and never hide the party)
    this.rig.heightAt = (x, z) => {
      const b = this.board; if (!b || !this.state) return 0;
      const t = b.ctx.tileAt(x, z); if (!b.ctx.inBounds(t.x, t.y)) return 0;
      const k = terrainAt(this.content, this.state, t.x, t.y).kind;
      return k === 'tree' ? 4.6 : k === 'building' ? 4 : 0;
    };
    this.worldui = new WorldUi(host, this.rig);
    this.fadeEl = document.createElement('div');
    this.fadeEl.style.cssText = 'position:absolute;inset:0;background:#070504;opacity:1;pointer-events:none;transition:opacity .6s ease;z-index:6';
    host.appendChild(this.fadeEl);
    this.h = this.handlers();
    this.ui = makeUi(host, this.h, this.settings.value);
    this.presenter = new Presenter(this);
    this.input = new Input(this, canvas);
    this.stage.scene.add(this.unitLayer, this.overlay.mesh, this.vfx.group);
    this.rig.onModeChanged = () => this.hud();
    this.settings.subscribe((s, patch) => { if (patch?.quality !== undefined && patch.autoQuality === undefined && s.autoQuality) { this.settings.set({ autoQuality: false }); return; } this.applySettings(s); });
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.audio.suspend(); else if (!this.paused) this.audio.resume(); });
  }

  // ───────────────────────── boot ─────────────────────────
  async init(): Promise<void> {
    const step = async (p: number, label: string) => { this.ui.showLoading(p, label); await nextFrame(); await nextFrame(); };
    await step(0.05, 'Unrolling the map…');
    try { await document.fonts.ready; } catch { /* ignore */ }
    this.table = buildTable(this.stage); this.stage.scene.add(this.table.group);
    await step(0.25, 'Carving the dice…');
    this.tray = createDiceTray();
    this.tray.group.position.copy(this.table.trayAnchor); this.tray.group.rotation.y = -0.12;
    // a reading lamp over the tray, so the dice and the felt read in every lighting condition (always present: no shader recompiles)
    this.trayLamp = new THREE.SpotLight('#ffe6bd', 0, 14, 0.62, 0.7, 1.2);
    this.trayLamp.position.copy(this.table.trayAnchor).add(new THREE.Vector3(-0.6, 6.2, 1.2)); this.trayLamp.target.position.copy(this.table.trayAnchor);
    this.table.group.add(this.trayLamp, this.trayLamp.target);
    this.table.group.add(this.tray.group);
    this.table.group.updateMatrixWorld(true);
    const style = this.settings.value.diceStyle as DiceStyle;
    try { await preloadDice(['d20', 'd6', 'd8', 'd10', 'd12', 'd4'], [style]); } catch (e) { console.warn('dice preload', e); }
    this.dice = new DiceSystem({ parent: this.stage.scene, tray: this.tray, seed: 1213, onImpact: (e) => {
      if (e.strength < 0.08) return;
      this.sfx(e.kind === 'die' ? 'dice_dice' : 'dice_hit', e.position, Math.min(1, 0.25 + e.strength));
    } });
    await step(0.45, 'Painting the miniatures…');
    this.state = createGame(this.content, { seed: 7 }).state;
    await step(0.6, 'Raising Lanternbrook…');
    await this.transitionToBoard(this.state.boardId, true, 'title');
    await step(0.85, 'Lighting the candles…');
    const ACCENT: Record<string, string> = { knight: '#b8862c', mage: '#4a5fb8', ranger: '#4f8a4a', cleric: '#8a7ac0' };
    this.cards = new HeroCards(this.table.cardRow); this.table.group.add(this.cards.group);
    this.cards.set(HERO_IDS.map((id) => { const d = this.content.units[id]; return { id, name: d.name, role: d.title, portrait: portraitOf(this.stage, d.model), accent: ACCENT[id] ?? '#b8862c' }; }));
    this.applySettings(this.settings.value);
    this.resize();
    await step(1, 'Ready');
    this.showTitle();
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private showTitle(): void {
    this.phase = 'title';
    this.worldui.setHidden(true);
    this.rig.setMode('tabletop', new THREE.Vector3(0.6, 0, 0.6), true);
    this.rig.goal.dist = 31; this.rig.goal.pitch = 0.5; this.rig.goal.yaw = -0.35; this.titleSpin = 1;
    const latest = latestSave();
    this.ui.showTitle({
      canContinue: !!latest, continueLabel: latest ? describeSave(latest.file).label : '', version: VERSION,
      heroes: HERO_IDS.map((id) => { const d = this.content.units[id]; return { id, name: d.name, title: d.title, role: d.role, portrait: portraitOf(this.stage, d.model), personality: d.personality ?? '' }; }),
    });
    this.music('title'); this.audio.setAmbience('title');
    void this.fade(0, 1.2);
  }

  // ───────────────────────── helpers used by the presenter ─────────────────────────
  hud(): void { this.hudDirty = true; }
  wait(sec: number): Promise<void> { return this.vfx.wait(sec); }
  sfx(name: SfxName, pos?: THREE.Vector3, volume = 1): void { this.audio.sfx(name, pos ? { position: { x: pos.x, y: pos.y, z: pos.z }, volume } : { volume }); }
  music(track: MusicTrack): void { this.audio.setMusic(track); }
  boardDef(): BoardDef { return this.content.boards[this.state.boardId]; }
  boardMusic(): MusicTrack { return this.atmosphere === 'village_festival' ? 'festival' : (this.boardDef().theme as MusicTrack); }
  tilePos(t: Vec2): THREE.Vector3 { return this.board ? this.board.ctx.tileWorld(t.x, t.y) : new THREE.Vector3(t.x - 9.5, 0, t.y - 7.5); }
  objectName(id: Id): string { for (const b of Object.values(this.content.boards)) { const o = b.objects.find((d) => d.id === id); if (o) return o.name; } return this.content.units[id]?.name ?? id; }
  slowmo(scale: number, seconds: number): void { this.timeScale = scale; this.slowT = seconds; }
  hitStop(seconds: number): void { if (!this.settings.value.reducedMotion) this.hitStopT = seconds; }
  pulseLight(pos: THREE.Vector3, color: THREE.ColorRepresentation, peak: number, dist: number, dur: number): void {
    const light = new THREE.PointLight(color, 0, dist, 1.6); light.position.copy(pos); this.stage.scene.add(light);
    this.pulses.push({ light, t: 0, dur, peak });
  }
  setAtmosphere(preset: string, seconds = 2.5): void {
    this.atmosphere = preset; this.stage.setAtmosphere(preset, seconds);
    const amb = AMBIENCE[preset]; if (amb) this.audio.setAmbience(amb);
    if (preset === 'village_festival') this.music('festival');
  }
  regionCentre(id: Id): THREE.Vector3 | null {
    const r = this.boardDef().regions.find((d) => d.id === id); if (!r || !r.rects.length) return null;
    let x0 = 99, y0 = 99, x1 = -99, y1 = -99;
    for (const q of r.rects) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x + q.w - 1); y1 = Math.max(y1, q.y + q.h - 1); }
    return this.tilePos({ x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2) });
  }

  spawnMini(u: UnitState, hidden = false): Mini {
    const old = this.minis.get(u.id); if (old) return old;
    const def = this.content.units[u.defId];
    const m = createMini(def.model, (u.id.length * 0.137 + u.pos.x * 0.31 + u.pos.y * 0.17) % 1);
    m.setPosition(this.tilePos(u.pos)); m.face(facingToRot(u.facing), true);
    m.setMode(this.settings.value.minis); m.speed = this.settings.value.animSpeed;
    this.unitLayer.add(m.group); this.minis.set(u.id, m);
    this.worldui.plate(u.id, () => m.anchor('over'), { team: u.team, boss: def.tags.includes('boss') });
    if (u.downed) { m.setBase('downed', 0.001); if (u.team !== 'heroes') void m.fadeTo(0, 0.001); }
    else if (u.statuses.some((s) => s.id === 'guarding')) m.setBase('guardIdle', 0.001);
    if (hidden || !isTileRevealed(this.content, this.state, u.pos.x, u.pos.y)) m.group.visible = isTileRevealed(this.content, this.state, u.pos.x, u.pos.y);
    return m;
  }
  /** the Sentinel at rest: after the peaceful resolution its figure stays in the hall as a kneeling statue */
  statue: Mini | null = null;
  /** turn a unit's miniature into the statue (it stops being a unit: no plate, no ring, not selectable) */
  keepAsStatue(id: Id): void {
    const m = this.minis.get(id); if (!m) return;
    for (const h of this.statusFx.get(id)?.values() ?? []) h.dispose();
    this.statusFx.delete(id); this.worldui.removePlate(id); this.minis.delete(id);
    if (this.inspectId === id) this.inspectId = null;
    this.statue?.dispose(); this.statue = m; m.setRing(null);
    const dais = this.board?.objects.get('c_pedestal')?.anchor; if (dais) m.face(dais);
    m.setBase('dormant', 1.6);
  }
  private placeStatue(): void {
    const at = this.content.scenario.encounters.find((e) => e.id === 'sentinel')?.enemies[0]?.pos; if (!at) return;
    const m = createMini('sentinel', 0.5);
    m.setPosition(this.tilePos(at)); m.setMode(this.settings.value.minis);
    const dais = this.board?.objects.get('c_pedestal')?.anchor; if (dais) m.face(dais, true); else m.face(facingToRot(0), true);
    m.setBase('dormant', 0.001);
    this.unitLayer.add(m.group); this.statue = m;
  }
  removeMini(id: Id): void {
    const m = this.minis.get(id); if (!m) return;
    for (const h of this.statusFx.get(id)?.values() ?? []) h.dispose();
    this.statusFx.delete(id); this.worldui.removePlate(id);
    m.dispose(); this.minis.delete(id);
    if (this.inspectId === id) this.inspectId = null;
  }
  showUnitsInRevealed(): void { for (const [id, m] of this.minis) { const u = this.state.units[id]; if (u) m.group.visible = isTileRevealed(this.content, this.state, u.pos.x, u.pos.y); } this.syncPlates(); }
  hideIfUnrevealed(id: Id): void { const u = this.state.units[id], m = this.minis.get(id); if (u && m && u.team !== 'heroes') m.group.visible = isTileRevealed(this.content, this.state, u.pos.x, u.pos.y); }

  syncStatusFx(id: Id): void {
    const m = this.minis.get(id); if (!m) return;
    const want = this.presenter.shownStatus.get(id) ?? new Set<string>();
    let have = this.statusFx.get(id); if (!have) { have = new Map(); this.statusFx.set(id, have); }
    for (const [s, h] of have) if (!want.has(s as never)) { h.dispose(); have.delete(s); if (s === 'guarding' && !this.state.units[id]?.downed) m.setBase('idle'); }
    for (const s of want) if (!have.has(s)) have.set(s, attachStatus(this.vfx, m, s));
  }
  syncPlates(): void {
    const combat = !!this.state.combat;
    for (const [id, m] of this.minis) {
      const u = this.state.units[id]; if (!u) continue;
      const hp = this.presenter.shownHp.get(id) ?? u.hp, frac = hp / Math.max(1, u.stats.maxHp);
      const st = [...(this.presenter.shownStatus.get(id) ?? [])].map((s) => ({ good: this.content.statuses[s]?.kind === 'buff' }));
      const hovered = this.hoverUnitId === id || this.inspectId === id;
      const show = m.group.visible && this.phase === 'playing' && !(u.downed && u.team !== 'heroes') && (combat || (hovered && u.team !== 'neutral') || (frac < 1 && u.team === 'heroes'));
      this.worldui.setPlate(id, frac, st, show);
    }
  }
  setZone(id: Id, zone: ZoneState | null): void {
    if (!zone) { this.overlay.set(`zone:${id}`, null); return; }
    this.overlay.set(`zone:${id}`, zone.kind === 'frost' ? { tiles: zone.tiles, color: '#a8e4ff', alpha: 0.42, style: 'fill', pulse: 0.15 } : { tiles: zone.tiles, color: '#ff6a3a', alpha: 0.75, style: 'hazard', pulse: 0.6 });
  }
  clearZones(): void { this.overlay.clear('zone:'); }
  onDialogue(on: boolean): void { if (!on) { this.audio.stopVoice(); this.lastSpoken = ''; } this.prompt = null; this.armed = null; }

  /** who is speaking this line: display name, portrait model, miniature */
  speaker(id: Id): { name: string; title: string; model: string; team: 'heroes' | 'enemies' | 'neutral' | 'narrator'; mini: Mini | null } {
    if (id === 'narrator') return { name: '', title: '', model: '', team: 'narrator', mini: null };
    const u = this.state.units[id], def = this.content.units[u?.defId ?? id];
    if (def) return { name: def.name, title: def.title, model: def.model, team: def.team, mini: this.minis.get(id) ?? null };
    for (const b of Object.values(this.content.boards)) {
      const o = b.objects.find((d) => d.id === id);
      if (o) return { name: o.name, title: '', model: String(o.props?.model ?? (o.kind === 'spirit' ? 'forest_spirit' : '')), team: 'neutral', mini: this.board?.objects.get(id)?.mini ?? null };
    }
    return { name: id, title: '', model: '', team: 'neutral', mini: null };
  }
  speakLine(): void {
    const d = this.state.dialogue; if (!d) return;
    const key = `${d.id}:${d.line}`; if (key === this.lastSpoken) return; this.lastSpoken = key;
    const line = this.content.scenario.dialogues.find((x) => x.id === d.id)?.lines[d.line]; if (!line) return;
    const sp = this.speaker(line.speaker);
    this.audio.stopVoice();
    if (sp.team === 'narrator') { this.sfx('page_turn', undefined, 0.6); return; }
    this.audio.voice(line.speaker, line.text);
    if (sp.mini) { void sp.mini.play('talk'); this.rig.focus(sp.mini.position); for (const id of this.state.party) { const m = this.minis.get(id); if (m && m !== sp.mini) m.lookAt(sp.mini.anchor('head')); } }
  }

  fade(to: number, seconds = 0.6): Promise<void> {
    this.fadeEl.style.transitionDuration = `${seconds}s`; this.fadeEl.style.opacity = String(to);
    return new Promise((r) => setTimeout(r, seconds * 1000 + 30));
  }

  /** tear the current diorama down and raise another one from the authoritative state */
  async transitionToBoard(boardId: Id, instant = false, atmosphere?: string): Promise<void> {
    if (!instant) { this.sfx('page_turn'); await this.fade(1, 0.55); }
    for (const id of [...this.minis.keys()]) this.removeMini(id);
    if (this.statue) { this.statue.dispose(); this.statue = null; }
    this.worldui.clearPlates(); this.worldui.clearNarration(); this.overlay.setBoard(null); this.prompt = null; this.armed = null; this.inspectId = null;
    if (this.board) { this.board.group.removeFromParent(); this.board.dispose(); this.board = null; }
    const inScene = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if (o === this.stage.scene) return true; return false; };
    this.stage.practicals = this.stage.practicals.filter((p) => inScene(p.light));
    const def = this.content.boards[boardId];
    const t0 = performance.now();
    const board = buildBoard(def, this.stage); this.board = board;
    this.buildMs[def.id] = Math.round(performance.now() - t0);   // CPU time to generate this board's geometry and textures (shown by ?perf)
    this.stage.scene.add(board.group);
    const rt = this.state.boards[boardId];
    this.shownObj.clear();
    for (const [id, o] of board.objects) { const s = rt?.objects[id]?.state; if (s !== undefined) { const v = this.visualState(id, s); this.shownObj.set(id, v); o.setState(v, false); } }
    for (const [id, r] of board.regions) if (rt?.revealed.includes(id) && !r.revealed) r.reveal(false);
    this.refreshObjectVisibility();
    this.overlay.setBoard(board);
    for (const u of Object.values(this.state.units)) this.spawnMini(u);
    if (def.id === 'crypt' && this.state.flags.sentinel === 'calmed') this.placeStatue();
    this.presenter.sync();
    for (const z of this.state.combat?.zones ?? []) this.setZone(z.id, z);
    const atmo = atmosphere ?? def.atmosphere;
    this.atmosphere = atmo; this.stage.setAtmosphere(atmo, 0);
    if (!instant || atmosphere !== 'title') { const amb = AMBIENCE[atmo]; if (amb) this.audio.setAmbience(amb); this.music(this.state.combat ? 'combat' : this.boardMusic()); }
    const lead = this.minis.get(this.leaderId());
    this.rig.setMode(this.rig.mode, lead ? lead.position : new THREE.Vector3(), true);
    this.board.update(0.016, this.stage.time);
    if (!instant) { await nextFrame(); await this.fade(0, 0.8); }
  }
  refreshObjectVisibility(): void {
    if (!this.board) return;
    for (const d of this.boardDef().objects) { const o = this.board.objects.get(d.id); if (o && d.visibleWhen) o.group.visible = evalCondition(this.content, this.state, d.visibleWhen); }
  }

  // ───────────────────────── dice ─────────────────────────
  async rollDice(roll: RollResult, label: string, byPlayer: boolean, targetLabel: string): Promise<void> {
    const s = this.settings.value, style = s.diceStyle as DiceStyle;
    const req: DieRequest[] = [{ die: 'd20', value: roll.natural, style }, ...roll.extra.slice(0, 5).map((e) => ({ die: e.die, value: e.value, style }))];
    const view: DiceView = { phase: 'rolling', label, byPlayer, modifier: roll.modifier, modifiers: roll.modifiers, target: roll.target, targetLabel, extra: [] };
    this.dice.speed = s.diceSpeed * (this.fast ? 3 : 1);
    this.dice.setViewer(this.stage.camera.position);
    const interactive = byPlayer && !s.quickDice && !this.fast;
    try {
      if (interactive) {
        this.diceShot = true; this.ui.setCinematic(false);
        const tp = this.table.trayAnchor;
        void this.rig.cinematic({ target: new THREE.Vector3(tp.x, tp.y + 0.2, tp.z - 0.2), yaw: -0.12, pitch: 1.02, dist: 10.5, seconds: 0.75, hold: 600 });
        this.dice.prepare(req); this.sfx('dice_shake', tp, 0.7);
        view.phase = 'awaiting'; this.diceView = view; this.hud();
        const params = await new Promise<{ dir?: { x: number; z: number }; power?: number } | undefined>((resolve) => {
          this.diceAwait = { throwNow: (p) => { this.diceAwait = null; resolve(p); } };
          if (this.auto) setTimeout(() => this.diceAwait?.throwNow(), 250);
        });
        view.phase = 'rolling'; this.hud();
        await this.dice.release(params);
      } else {
        this.diceView = view; this.hud();
        await this.dice.quick(req);
      }
    } catch (e) { console.warn('dice', e); }
    this.diceAwait = null;
    this.dice.highlight(roll.crit ? 'crit' : roll.fumble ? 'fumble' : roll.success === false ? 'fail' : 'success');
    this.sfx('dice_settle', this.table.trayAnchor, 0.6);
    this.sfx(roll.crit ? 'crit' : roll.fumble ? 'fumble' : roll.success === false ? 'roll_fail' : 'roll_success');
    Object.assign(view, { phase: 'result', natural: roll.natural, total: roll.total, success: roll.success, crit: roll.crit, fumble: roll.fumble, extra: roll.extra.map((e) => ({ die: e.die, value: e.value })) });
    this.rollHistory.unshift({ label, natural: roll.natural, total: roll.total, target: roll.target, success: roll.success, crit: roll.crit, fumble: roll.fumble });
    if (this.rollHistory.length > 30) this.rollHistory.pop();
    this.hud();
    await this.wait(interactive ? (roll.crit || roll.fumble ? 1.5 : 1.05) : byPlayer ? 0.7 : 0.55);
    if (this.diceShot) { this.rig.endShot(); this.diceShot = false; }
    this.diceView = null; this.hud();
  }

  // ───────────────────────── acting ─────────────────────────
  leaderId(): Id {
    const s = this.state, ok = (id: Id | null | undefined) => !!id && !!s.units[id] && s.units[id].team === 'heroes' && !s.units[id].downed && (s.controlMode === 'full' || id === s.playerHeroId);
    if (s.combat) { const u = currentUnit(s); if (u && u.team === 'heroes' && u.controller === 'player') return u.id; }
    if (ok(this.selectedId)) return this.selectedId!;
    if (ok(s.playerHeroId)) return s.playerHeroId;
    return s.party.find((id) => ok(id)) ?? s.party.find((id) => s.units[id] && !s.units[id].downed) ?? s.party[0];
  }
  /** true when the player may issue a board command right now */
  get playerTurn(): boolean {
    const s = this.state; if (this.phase !== 'playing' || this.busy || this.paused) return false;
    if (s.mode === 'explore') return true;
    if (s.mode !== 'combat') return false;
    const u = currentUnit(s); return !!u && u.team === 'heroes' && u.controller === 'player';
  }

  private noteDispatch(events: GameEvent[]): void {
    this.rev++;
    if (events.some((e) => e.type === 'combatStarted')) writeSave('encounter', this.state, this.meta());
  }
  private shouldAutosave(events: GameEvent[]): boolean { return events.some((e) => e.type === 'boardEntered' || e.type === 'combatEnded' || e.type === 'dialogueEnded' || e.type === 'objective' || e.type === 'itemGained' || e.type === 'regionRevealed'); }
  meta(): SaveMeta {
    const ch = this.content.scenario.chapters.find((c) => c.id === this.state.chapter);
    return { atmosphere: this.atmosphere, playSeconds: Math.round(this.playSeconds), cameraMode: this.rig.mode, boardName: this.boardDef().name, chapterTitle: ch ? `Chapter ${ch.id}: ${ch.title}` : '' };
  }

  /** the one path every player intent takes: validate → dispatch → present → let the AI answer */
  async act(action: Action): Promise<boolean> {
    if (this.busy || this.phase !== 'playing') return false;
    const r = dispatch(this.content, this.state, action);
    if (!r.ok) { this.ui.toast(r.error, 'warn'); this.sfx('ui_deny'); return false; }
    this.busy = true; this.armed = null; this.prompt = null; this.input.clearOverlays(); this.hud();
    let save = this.shouldAutosave(r.events);
    try {
      this.noteDispatch(r.events);
      await this.presenter.play(r.events);
      save = (await this.pump()) || save;
    } finally {
      this.busy = false; this.fast = false; this.refreshObjectVisibility(); this.syncObjectLooks();
      const u = this.state.combat ? currentUnit(this.state) : undefined;
      if (u && u.team === 'heroes' && u.controller === 'player') this.selectedId = u.id;
      if (save && this.state.mode !== 'ended') writeSave('auto', this.state, this.meta());
      if (this.state.mode === 'ended' && this.state.outcome === 'defeat') this.onDefeat();
      this.syncPlates(); this.input.refresh(); this.hud();
    }
    return true;
  }
  /** chronicle lines written after this event sequence number are not shown yet (see Presenter.play) */
  shownSeq = Infinity;
  /** true while a conversation or choice exists in the state but its turn in the presentation has not come yet */
  holdDialogue = false;
  private shownObj = new Map<string, string>();
  /** what an object should look like: usually its state; the Lantern burns a cold, restless blue until its warden is at peace */
  visualState(objectId: string, state: string): string {
    const def = this.boardDef().objects.find((o) => o.id === objectId);
    if (def?.kind === 'pedestal' && state === 'lantern' && !this.state.flags.sentinelResolved) return 'restless';
    return state;
  }
  showObjectState(objectId: string, state: string, animate: boolean): void {
    const v = this.visualState(objectId, state); if (this.shownObj.get(objectId) === v) return;
    this.shownObj.set(objectId, v); this.board?.objects.get(objectId)?.setState(v, animate);
  }
  private syncObjectLooks(): void { const rt = this.state.boards[this.state.boardId]; if (!rt || !this.board) return; for (const id of this.board.objects.keys()) { const st = rt.objects[id]?.state; if (st !== undefined) this.showObjectState(id, st, true); } }
  /** run enemy and companion turns until a player-controlled hero is up */
  private async pump(): Promise<boolean> {
    let guard = 0, save = false;
    while (this.state.mode === 'combat' && guard++ < 500) {
      const u = currentUnit(this.state); if (!u) break;
      if (u.team === 'heroes' && u.controller === 'player') break;
      let r = dispatch(this.content, this.state, chooseAIAction(this.content, this.state, u.id) ?? { type: 'endTurn', unitId: u.id });
      if (!r.ok) { console.warn('AI action rejected:', r.error); r = dispatch(this.content, this.state, { type: 'endTurn', unitId: u.id }); if (!r.ok) break; }
      this.noteDispatch(r.events); save = this.shouldAutosave(r.events) || save;
      await this.presenter.play(r.events);
    }
    return save;
  }
  private onDefeat(): void {
    this.paused = true;
    this.ui.setPaused(true, { canRestartEncounter: !!peekSave('encounter'), save: this.saveSlot(), defeat: true });
  }
  private saveSlot() { const l = latestSave(); return l ? { exists: true, ...describeSave(l.file) } : { exists: false, label: '', when: '' }; }

  /** walk to an object if needed, then open its prompt (or just do the only thing it offers) */
  async approachObject(objectId: Id): Promise<void> {
    if (!this.playerTurn) return;
    const actor = this.leaderId(), u = this.state.units[actor];
    const list = objectInteractions(this.content, this.state, objectId, actor);
    if (!list.length) { this.ui.toast(`${this.objectName(objectId)} — nothing to do here right now.`, 'info'); return; }
    if (!canInteract(this.content, this.state, actor, objectId)) {
      const t = interactTile(this.content, this.state, actor, objectId);
      if (!t) { this.ui.toast('There is no way to reach that.', 'warn'); return; }
      if (t.x !== u.pos.x || t.y !== u.pos.y) {
        if (this.state.combat) {
          const path = findPath(this.content, this.state, actor, t), cost = path ? pathCost(this.content, this.state, actor, path) : -1;
          if (!path || cost < 0 || cost > u.movesLeft) { this.ui.toast('Too far to reach this turn.', 'warn'); return; }
          if (!(await this.act({ type: 'move', unitId: actor, to: t }))) return;
        } else if (!(await this.act({ type: 'explore', unitId: actor, to: t }))) return;
      }
      if (this.state.mode !== 'explore' && this.state.mode !== 'combat') return;
      if (!this.playerTurn || !canInteract(this.content, this.state, this.leaderId(), objectId)) return;
    }
    const now = objectInteractions(this.content, this.state, objectId, this.leaderId());
    if (!now.length) return;
    const o = this.board?.objects.get(objectId); if (o) this.minis.get(this.leaderId())?.face(o.anchor);
    if (now.length === 1 && !now[0].check) { await this.act({ type: 'interact', unitId: this.leaderId(), objectId, interactionId: now[0].id }); return; }
    this.prompt = { objectId }; this.sfx('ui_open'); this.hud();
  }

  // ───────────────────────── sessions ─────────────────────────
  private async startNew(opts: { controlMode: 'full' | 'companions'; heroId: string }): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    await this.fade(1, 0.6);
    this.titleSpin = 0; this.paused = false; this.ui.setPaused(false);
    const made = createGame(this.content, { seed: (Date.now() % 2147483647) | 0, controlMode: opts.controlMode, playerHeroId: opts.heroId });
    this.state = made.state; this.playSeconds = 0; this.rollHistory = []; this.selectedId = this.state.playerHeroId; this.rev++;
    clearSave('encounter');
    this.phase = 'playing'; this.ui.showHud(); this.worldui.setHidden(false);
    this.rig.setMode('tabletop', undefined, true);
    this.noteDispatch(made.events);
    await this.presenter.play(made.events);
    await this.pump();
    this.busy = false; writeSave('auto', this.state, this.meta()); this.input.refresh(); this.hud();
  }
  private async loadFrom(slot: 'manual' | 'auto' | 'encounter'): Promise<void> {
    const got = readSave(slot); if (!got) { this.ui.toast('No save found.', 'warn'); return; }
    this.busy = true;
    await this.fade(1, 0.5);
    this.titleSpin = 0; this.paused = false; this.ui.setPaused(false);
    this.state = got.state; this.playSeconds = got.file.meta.playSeconds ?? 0; this.rev++;
    this.phase = 'playing'; this.ui.showHud(); this.worldui.setHidden(false);
    this.selectedId = this.state.playerHeroId; this.armed = null; this.prompt = null; this.diceView = null;
    this.dice.clear(false);
    await this.transitionToBoard(this.state.boardId, true, got.file.meta.atmosphere);
    const mode = got.file.meta.cameraMode as CameraModeName;
    this.rig.setMode(mode === 'tactical' || mode === 'immersive' ? mode : 'tabletop', this.minis.get(this.leaderId())?.position, true);
    const u = this.state.combat ? currentUnit(this.state) : undefined;
    if (u) { this.minis.get(u.id)?.setRing(u.team === 'heroes' ? '#ffd98a' : '#ff6a4a', 0.5); if (u.team === 'heroes' && u.controller === 'player') this.selectedId = u.id; }
    await nextFrame(); await this.fade(0, 0.7);
    this.busy = false;
    if (this.state.mode === 'dialogue') this.speakLine();
    this.busy = true; await this.pump(); this.busy = false;
    this.input.refresh(); this.hud();
    this.ui.toast(slot === 'encounter' ? 'Encounter restarted.' : 'Adventure loaded.', 'info');
  }
  async complete(outcome: string): Promise<void> {
    await this.wait(0.8);
    this.phase = 'summary'; this.worldui.setHidden(true); clearSave('encounter');
    this.music(outcome === 'defeat' ? 'none' : 'festival');
    this.rig.setMode('tabletop'); this.rig.goal.dist = 30; this.rig.goal.pitch = 0.52; this.titleSpin = 1;
    for (const id of this.state.party) { const m = this.minis.get(id); if (m && !this.state.units[id].downed) void m.play('cheer'); }
    this.ui.showSummary(buildSummary(this, outcome));
  }
  private async toTitle(): Promise<void> {
    this.busy = true; this.paused = false; this.ui.setPaused(false);
    await this.fade(1, 0.5);
    this.state = createGame(this.content, { seed: 7 }).state; this.rev++;
    this.dice.clear(false);
    await this.transitionToBoard(this.state.boardId, true, 'title');
    this.busy = false; this.showTitle();
  }

  // ───────────────────────── UI intents ─────────────────────────
  private handlers(): UiHandlers {
    const g = this;
    return {
      newGame: (o) => void g.startNew(o),
      continueGame: () => { const l = latestSave(); if (l) void g.loadFrom(l.slot as 'manual' | 'auto'); },
      selectHero(id) {
        const u = g.state.units[id]; if (!u) return;
        // a readied item or ally spell: clicking a hero's card chooses that hero, exactly like clicking the figure
        if (g.armed && g.playerTurn && !g.busy) {
          const actor = g.leaderId();
          if (g.armed.kind === 'item') { const it = g.content.items[g.armed.id]; if (it?.use && it.use.target !== 'enemyTile') { void g.act({ type: 'useItem', unitId: actor, itemId: it.id, targetId: it.use.target === 'self' ? actor : id }); return; } }
          else { const ab = g.content.abilities[g.armed.id]; if (ab?.targeting === 'ally') { void g.act({ type: 'ability', unitId: actor, abilityId: ab.id, targetId: id }); return; } }
        }
        g.inspectId = null; g.rig.focus(g.minis.get(id)?.position ?? new THREE.Vector3(), true);
        if (g.state.mode === 'explore' && !u.downed && (g.state.controlMode === 'full' || id === g.state.playerHeroId)) { g.selectedId = id; g.sfx('select'); void g.minis.get(id)?.play('select'); g.presenter.say(id, 'select', 0.3); }
        g.input.refresh(); g.hud();
      },
      armAbility(id) { g.arm(id ? { kind: 'ability', id } : null); },
      armItem(id) { g.arm(id ? { kind: 'item', id } : null); },
      endTurn() { const u = g.state.combat ? currentUnit(g.state) : undefined; if (u && g.playerTurn) void g.act({ type: 'endTurn', unitId: u.id }); },
      interact(objectId, interactionId) { void g.act({ type: 'interact', unitId: g.leaderId(), objectId, interactionId }); },
      dismissInteraction() { g.prompt = null; g.hud(); },
      advanceDialogue() { if (g.state.mode === 'dialogue') void g.act({ type: 'dialogueAdvance' }); },
      choose(index) { if (g.state.mode === 'choice') void g.act({ type: 'choose', index, unitId: g.state.units[g.leaderId()] ? g.leaderId() : undefined }); },
      setOrder(unitId, order) { const tgt = order === 'focus' && g.inspectId && g.state.units[g.inspectId]?.team === 'enemies' ? g.inspectId : undefined; const r = dispatch(g.content, g.state, { type: 'setOrder', unitId, order, focusTargetId: tgt }); if (r.ok) { g.rev++; g.sfx('ui_click'); } g.hud(); },
      setControl(mode, heroId) { const r = dispatch(g.content, g.state, { type: 'setControl', mode, heroId }); if (r.ok) { g.rev++; g.selectedId = g.state.playerHeroId; if (!g.busy) { g.busy = true; void g.pump().then(() => { g.busy = false; g.input.refresh(); g.hud(); }); } } else g.ui.toast(r.error, 'warn'); g.hud(); },
      setCameraMode(mode) { g.setCameraMode(mode); },
      focusUnit(id) { const m = g.minis.get(id); if (m) g.rig.focus(m.position, true); if (g.state.units[id] && g.state.units[id].team !== 'heroes') { g.inspectId = id; g.hud(); } },
      hoverUnit(id) { g.hoverUnitId = id; for (const [mid, m] of g.minis) if (!g.state.combat || currentUnit(g.state)?.id !== mid) m.setRing(mid === id ? '#fff2c8' : null); g.syncPlates(); },
      throwDice() { g.diceAwait?.throwNow(); },
      skip() { g.skip(); },
      pause(on) { if (g.phase !== 'playing') return; if (!on && g.state.mode === 'ended' && g.state.outcome === 'defeat') return;   // nothing to resume: the menu offers the ways back
        g.paused = on; g.ui.setPaused(on, { canRestartEncounter: !!g.state.combat && !!peekSave('encounter'), save: g.saveSlot() }); g.sfx(on ? 'ui_open' : 'ui_close'); },
      saveGame() {
        if (g.busy || g.state.mode === 'ended') { g.ui.toast('Cannot save right now.', 'warn'); return; }
        g.ui.toast(writeSave('manual', g.state, g.meta()) ? 'Adventure saved.' : 'Saving failed (storage unavailable).', 'info');
      },
      loadGame() { const l = latestSave(); if (l) void g.loadFrom(l.slot as 'manual' | 'auto'); else g.ui.toast('No save found.', 'warn'); },
      restartEncounter() { void g.loadFrom('encounter'); },
      restartAdventure() { void g.startNew({ controlMode: g.state.controlMode, heroId: g.state.playerHeroId }); },
      quitToTitle() { void g.toTitle(); },
      changeSettings(patch) { g.settings.set(patch); },
      resetSettings() { g.settings.reset(); },
      userGesture() { void g.audio.unlock(); },
    };
  }
  arm(a: Armed | null): void {
    if (!this.playerTurn) { this.armed = null; return; }
    this.armed = a && this.armed?.kind === a.kind && this.armed.id === a.id ? null : a;
    this.prompt = null; this.sfx(this.armed ? 'ui_click' : 'ui_close');
    // self-targeted abilities fire at once
    if (this.armed?.kind === 'ability' && this.content.abilities[this.armed.id]?.targeting === 'self') { const id = this.armed.id; this.armed = null; void this.act({ type: 'ability', unitId: this.leaderId(), abilityId: id }); return; }
    this.input.refresh(); this.hud();
  }
  setCameraMode(mode: CameraModeName): void {
    const m = this.minis.get(this.selectedId ?? this.leaderId());
    this.rig.setMode(mode, mode === 'tabletop' ? undefined : m?.position);
    this.sfx('card_slide'); this.hud();
  }
  fastForward(): void { if (this.busy) this.fast = true; }
  skip(): void {
    if (this.diceAwait) { this.diceAwait.throwNow(); return; }
    if (this.rig.inShot && !this.diceShot) this.rig.endShot();
    if (this.busy) this.fast = true;
    if (this.state.mode === 'dialogue' && !this.busy) void this.act({ type: 'dialogueAdvance' });
  }

  // ───────────────────────── settings ─────────────────────────
  private applySettings(s: Settings): void {
    if (this.stage.qualityName !== s.quality) this.stage.setQuality(s.quality as QualityPreset);
    this.stage.post.applySettings({ dof: s.dof && this.stage.quality.dof });
    this.audio.setVolumes(s.volumes);
    this.vfx.speed = s.animSpeed;
    for (const m of this.minis.values()) { m.speed = s.animSpeed; m.setMode(s.minis); }
    for (const o of this.board?.objects.values() ?? []) o.mini?.setMode(s.minis);
    this.rig.shakeEnabled = s.cameraShake; this.rig.reducedMotion = s.reducedMotion;
    this.overlay.highContrast = s.highContrast;
    this.worldui.showBarks = s.barks; this.worldui.showNumbers = s.damageNumbers;
    this.ui.applySettings(s);
    this.input?.refresh(); this.resize();
  }
  private resize(): void { this.stage.resize(); this.vfx.setViewport(this.stage.canvas.clientHeight || window.innerHeight, this.stage.camera.fov); }

  // ───────────────────────── automation (tests / attract mode) ─────────────────────────
  /** plays the adventure with the scripted autoplayer through the real presentation; returns when it ends */
  async autoplay(opts: AutoPlayOptions & { maxSteps?: number; fast?: boolean } = {}): Promise<{ steps: number; outcome?: string }> {
    this.auto = true; let steps = 0;
    try {
      while (this.phase === 'playing' && this.state.mode !== 'ended' && steps < (opts.maxSteps ?? 4000)) {
        const a = autoPlayStep(this.content, this.state, opts); if (!a) break;
        if (opts.fast) this.fast = true;
        if (!(await this.act(a))) break;
        steps++;
      }
    } finally { this.auto = false; }
    return { steps, outcome: this.state.outcome };
  }

  // ───────────────────────── frame ─────────────────────────
  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    if (!this.renderEnabled) { this.last = now; return; }
    // `real` is the true frame interval (used for the statistics); `raw` is what the simulation advances by —
    // capped so that a hitch or a background tab cannot teleport things, yet large enough to keep pace at low frame rates
    const real = Math.max(0.0005, (now - this.last) / 1000), raw = Math.min(0.1, real); this.last = now;
    this.frames++; this.fpsT += real; this.frameMs = this.frameMs > 0 ? this.frameMs + (Math.min(real, 5) * 1000 - this.frameMs) * 0.12 : real * 1000;
    if (this.fpsT >= 1) { this.fps = this.frames / this.fpsT; this.frames = 0; this.fpsT = 0; }
    // unknown hardware: while the player has not chosen a preset, step it down when frames stay slow
    if (this.settings.value.autoQuality && this.phase !== 'loading' && document.visibilityState === 'visible') {
      this.slowFrames = real > 0.045 && real < 3 ? this.slowFrames + real : Math.max(0, this.slowFrames - real * 2);
      const cur = this.settings.value.quality;
      if (this.slowFrames > 4 && cur !== 'performance') {
        const next = cur === 'ultra' ? 'high' : cur === 'high' ? 'balanced' : 'performance';
        this.slowFrames = 0; this.settings.set({ quality: next, autoQuality: true });
        this.ui.toast(`Graphics set to ${next[0].toUpperCase()}${next.slice(1)} for smoother play — change it any time in Settings`, 'info');
      }
    }
    if (this.slowT > 0) { this.slowT -= raw; if (this.slowT <= 0) this.timeScale = 1; }
    let dt = this.paused ? 0 : raw * this.timeScale * (this.fast ? this.fastFactor : 1);
    if (this.hitStopT > 0) { this.hitStopT -= raw; dt = 0; }
    if (this.phase === 'playing' && !this.paused) this.playSeconds += raw;
    const t = this.stage.time;

    if (this.titleSpin) this.rig.goal.yaw += raw * 0.022;
    this.input.update(raw);
    this.rig.update(Math.min(0.25, real));
    // the table sinks away in immersive mode, and comes back while the dice are being thrown
    const wantHide = (this.rig.mode === 'immersive' || this.settings.value.hideTable) && !this.diceShot && this.phase === 'playing' ? 1 : 0;
    this.tableK += (wantHide - this.tableK) * (1 - Math.exp(-Math.min(0.25, real) * 4));
    this.stage.immersive = this.tableK; this.table.setImmersive(this.tableK);
    this.stage.update(this.paused ? 0 : raw);
    this.board?.update(dt, t);
    this.table.update(dt, t);
    if (this.phase === 'playing') { const cu = this.state.combat ? currentUnit(this.state) : undefined; this.cards.state(cu?.team === 'heroes' ? cu.id : this.state.combat ? null : this.leaderId(), this.state.party.filter((id) => this.state.units[id]?.downed)); } else this.cards.state(null, []);
    this.cards.update(raw, t);
    { const want = this.diceShot || this.dice.busy || this.diceAwait ? 24 : 14; this.trayLamp.intensity += (want - this.trayLamp.intensity) * (1 - Math.exp(-raw * 3)); }
    for (const m of this.minis.values()) m.update(dt, t);
    this.statue?.update(dt, t);
    this.dice.update(this.paused ? 0 : raw * (this.fast ? Math.min(this.fastFactor, 6) : 1));
    this.vfx.update(dt, t);
    this.overlay.update(raw, t);
    for (let i = this.pulses.length - 1; i >= 0; i--) { const p = this.pulses[i]; p.t += dt; const k = p.t / p.dur; p.light.intensity = p.peak * Math.max(0, 1 - k) * (k < 0.1 ? k * 10 : 1); if (k >= 1) { p.light.removeFromParent(); p.light.dispose(); this.pulses.splice(i, 1); } }
    this.worldui.update(Math.min(0.5, real));   // bubbles, numbers and narration expire in real time, even when frames are slow
    const c = this.stage.camera, f = new THREE.Vector3(); c.getWorldDirection(f);
    this.audio.setListener(c.position, f);
    this.hudT += raw;
    if (this.phase === 'playing' && (this.hudDirty || ((this.prompt || this.armed) && this.hudT > 0.1))) { this.hudDirty = false; this.hudT = 0; this.ui.update(buildHud(this)); }
    const info = this.stage.renderer.info; info.reset();
    this.stage.render();
    this.drawCalls = info.render.calls; this.triangles = info.render.triangles;
  };
  drawCalls = 0; triangles = 0; private slowFrames = 0;
  /** live renderer statistics for the optional performance overlay (`?perf`) and the test report */
/** milliseconds spent generating each board, by board id */
  buildMs: Record<string, number> = {};
    stats(): { fps: number; frameMs: number; drawCalls: number; triangles: number; geometries: number; textures: number; quality: string; pixels: string } {
    const r = this.stage.renderer, sz = r.getDrawingBufferSize(new THREE.Vector2());
    return { fps: Math.round(this.fps * 10) / 10, frameMs: Math.round(this.frameMs * 10) / 10, drawCalls: this.drawCalls, triangles: this.triangles, geometries: r.info.memory.geometries, textures: r.info.memory.textures, quality: this.stage.qualityName, pixels: `${sz.x}×${sz.y}` };
  }
}
