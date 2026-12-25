import * as THREE from 'three';
import type { AbilityDef, BarkContext, GameEvent, Id, RollResult, StatusId, TargetResult, UnitState, Vec2 } from '../engine';
import type { SfxName } from '../audio';
import type { Mini } from '../render/minis';
import type { CircleKind, ProjectileKind } from './vfx';
import type { Game } from './game';

/**
 * The presenter turns the engine's event log into theatre: miniature acting, dice, effects, sound, camera.
 * The rules are already resolved when it runs — it never changes an outcome, it only shows it.
 */
interface Recipe { kind: 'melee' | 'projectile' | 'beam' | 'burst' | 'self' | 'ground' | 'ally'; color: string; proj?: ProjectileKind; circle?: CircleKind; cast?: SfxName; charge?: SfxName; hit?: SfxName; shake?: number }
const R: Record<string, Recipe> = {
  slash: { kind: 'melee', color: '#fff1c8', cast: 'sword_swing', hit: 'sword_hit' },
  bash: { kind: 'melee', color: '#cfe0ff', cast: 'sword_swing', hit: 'shield_bash', shake: 0.35 },
  guard: { kind: 'self', color: '#6fa8ff', cast: 'shield_block' },
  charge: { kind: 'melee', color: '#ffe2a0', cast: 'sword_swing', hit: 'sword_hit', shake: 0.4 },
  cleave: { kind: 'melee', color: '#ffd0b0', cast: 'sword_swing', hit: 'sword_hit', shake: 0.25 },
  stab: { kind: 'melee', color: '#ffe0c0', cast: 'goblin_grunt', hit: 'hit_flesh' },
  throw: { kind: 'projectile', proj: 'javelin', color: '#e8d9b0', cast: 'javelin_throw', hit: 'arrow_hit' },
  howl: { kind: 'self', color: '#ff7a5a', cast: 'goblin_howl' },
  bolt: { kind: 'projectile', proj: 'bolt', color: '#8fd0ff', circle: 'arcane', charge: 'magic_charge', cast: 'arcane_bolt', hit: 'arcane_hit' },
  fireburst: { kind: 'burst', proj: 'fire', color: '#ff8a3c', circle: 'fire', charge: 'magic_charge', cast: 'fire_cast', hit: 'fire_burst', shake: 0.55 },
  frost: { kind: 'ground', color: '#a8e4ff', circle: 'frost', charge: 'magic_charge', cast: 'frost_cast', hit: 'frost_crackle' },
  barrier: { kind: 'ally', color: '#8fd4ff', circle: 'arcane', charge: 'magic_charge', cast: 'barrier' },
  shot: { kind: 'projectile', proj: 'arrow', color: '#fff2cc', charge: 'bow_draw', cast: 'arrow_release', hit: 'arrow_hit' },
  pierce: { kind: 'projectile', proj: 'arrow', color: '#fff2cc', charge: 'bow_draw', cast: 'arrow_release', hit: 'arrow_hit' },
  multishot: { kind: 'projectile', proj: 'arrow', color: '#fff2cc', charge: 'bow_draw', cast: 'arrow_release', hit: 'arrow_hit' },
  step: { kind: 'self', color: '#9ff0d0', cast: 'miss_whoosh' },
  heal: { kind: 'ally', color: '#ffe9b0', circle: 'holy', cast: 'heal' },
  bless: { kind: 'ally', color: '#ffe7a8', circle: 'holy', cast: 'bless' },
  radiant: { kind: 'melee', color: '#fff3c0', cast: 'sword_swing', hit: 'radiant', shake: 0.3 },
  restore: { kind: 'ground', color: '#c8f0b0', circle: 'holy', cast: 'restore' },
  thorns: { kind: 'projectile', proj: 'thorn', color: '#8fd890', circle: 'nature', cast: 'spirit_thorn', hit: 'hit_flesh' },
  rootstep: { kind: 'self', color: '#8fe0c0', circle: 'nature', cast: 'spirit_chime' },
  slam: { kind: 'melee', color: '#d8c8ff', cast: 'stone_grind', hit: 'stone_slam', shake: 0.9 },
  lance: { kind: 'beam', color: '#c09cff', circle: 'stone', charge: 'rune_hum', cast: 'rune_lance', hit: 'arcane_hit', shake: 0.4 },
  tremor: { kind: 'ground', color: '#ff9a6a', circle: 'stone', cast: 'tremor_warn', shake: 0.3 },
  stoneward: { kind: 'self', color: '#b48cff', circle: 'stone', cast: 'rune_hum' },
};
const DEFAULT: Recipe = { kind: 'melee', color: '#ffffff', cast: 'sword_swing', hit: 'hit_flesh' };
const KIND_SFX: Record<string, SfxName> = { door: 'door_open', gate: 'gate_open', secretWall: 'secret_open', chest: 'chest_open', lever: 'lever', crystal: 'crystal_activate', pylon: 'pylon_down', trap: 'trap_darts', campfire: 'campfire_light', brazier: 'brazier_light', shrine: 'lantern_restore', pedestal: 'lantern_restore', sarcophagus: 'stone_grind', statue: 'rune_hum', barrel: 'knockback_thud', crate: 'knockback_thud' };

export class Presenter {
  /** what the board currently shows (lags the true state while events play) */
  readonly shownHp = new Map<Id, number>();
  readonly shownStatus = new Map<Id, Set<StatusId>>();
  private lastSide = '';
  private barkT = 0;
  /** what is being performed right now (diagnostics for the headless playthrough) */
  trace = '';
  constructor(private g: Game) {}

  /** an authored, in-character one-liner (the engine only emits scripted barks; these are flavour, never rules) */
  say(unitId: Id, ctx: BarkContext, chance = 1): void {
    const g = this.g, u = g.state.units[unitId]; if (!u || Math.random() > chance) return;
    const now = performance.now(); if (chance < 1 && now - this.barkT < 4200) return;
    const lines = g.content.units[u.defId]?.barks?.[ctx], m = g.minis.get(unitId);
    if (!lines?.length || !m || !m.group.visible || (u.downed && ctx !== 'downed')) return;
    this.barkT = now;
    const text = lines[Math.floor(Math.random() * lines.length)];
    g.worldui.bark(unitId, () => m.anchor('over'), text, u.team);
    if (g.settings.value.barks) g.audio.voice(u.defId, text);
  }

  /** the fight that just ended was resolved without destroying the foe */
  private calmed = false;
  async play(events: GameEvent[]): Promise<void> {
    // chronicle lines are held back until the moment they describe has been shown (no spoilers before the dice land)
    const base = this.g.state.eventSeq - events.length;
    let talkAt = -1;   // index of the first event that opens or continues a conversation
    for (let i = events.length - 1; i >= 0; i--) { const t = events[i].type; if (t === 'dialogueStarted' || t === 'dialogueLine' || t === 'choiceOffered') talkAt = i; }
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      this.trace = ev.type; this.g.shownSeq = base + i;
      // a conversation that the rules have already opened stays off screen until the events before it (a dice
      // throw, an attack, a door) have been acted out
      this.g.holdDialogue = talkAt > i;
      try { await this.one(ev); } catch (e) { console.error('presentation error', ev.type, e); }
      this.g.hud();
    }
    this.g.shownSeq = Infinity; this.g.holdDialogue = false;
    this.sync();
  }
  /** snap every shadow value to the true state */
  sync(): void {
    const g = this.g;
    this.shownHp.clear();
    for (const u of Object.values(g.state.units)) { this.shownStatus.set(u.id, new Set(u.statuses.map((s) => s.id))); g.syncStatusFx(u.id); }
    g.syncPlates();
  }
  private hpNow(id: Id): number { return this.shownHp.get(id) ?? this.g.state.units[id]?.hp ?? 0; }
  private setStatus(id: Id, st: StatusId, on: boolean): void {
    let s = this.shownStatus.get(id); if (!s) { s = new Set(); this.shownStatus.set(id, s); }
    if (on) s.add(st); else s.delete(st);
    this.g.syncStatusFx(id); this.g.syncPlates();
  }
  private name(id: Id): string { const u = this.g.state.units[id]; return u ? this.g.content.units[u.defId].name : this.g.objectName(id); }
  private over(m: Mini): THREE.Vector3 { return m.anchor('over'); }

  private async one(ev: GameEvent): Promise<void> {
    const g = this.g, { vfx, worldui, ui } = g;
    switch (ev.type) {
      case 'boardEntered': await g.transitionToBoard(ev.boardId); break;
      case 'chapter': g.sfx('chapter'); await ui.banner('chapter', `Chapter ${ev.chapter} — ${ev.title}`, ev.subtitle, 2.6); break;
      case 'unitSpawned': await this.spawn(ev.unitId, ev.reason); break;
      case 'unitRemoved': {
        const m = g.minis.get(ev.unitId);
        // peaceful resolution: the Sentinel does not vanish — it kneels before the dais and stays as a statue
        if (m && this.calmed && m.spec.id === 'sentinel') { g.rig.focus(m.position); g.keepAsStatue(ev.unitId); g.sfx('stone_grind'); await g.wait(1.8); }
        else if (m) { await m.fadeTo(0, 0.5); g.removeMini(ev.unitId); }
        break;
      }
      case 'unitMoved': await this.move(ev.unitId, ev.path, ev.mode); break;
      case 'partyMoved': await Promise.all(ev.moves.map((mv, i) => g.wait(i * 0.09).then(() => this.move(mv.unitId, mv.path, 'walk', i > 0)))); break;
      case 'combatStarted': {
        g.music(ev.music === 'boss' ? 'boss' : 'combat'); g.sfx('combat_start'); this.lastSide = '';
        g.syncPlates();
        const boss = ev.music === 'boss';
        if (boss) await this.bossIntro();
        await ui.banner(boss ? 'boss' : 'combat', boss ? 'The Stonebound Sentinel' : 'Battle!', boss ? 'Last Keeper of the Lantern' : g.content.scenario.encounters.find((e) => e.id === ev.encounterId)?.name ?? '', boss ? 2.4 : 1.5);
        break;
      }
      case 'roundStarted': if (ev.round > 1) ui.toast(`Round ${ev.round}`, 'info'); break;
      case 'turnStarted': {
        const u = g.state.units[ev.unitId], m = g.minis.get(ev.unitId); if (!u || !m) break;
        for (const [id, mm] of g.minis) if (id !== ev.unitId) mm.setRing(null);
        const hero = u.team === 'heroes';
        m.setRing(hero ? '#ffd98a' : '#ff6a4a', 0.5);
        g.rig.focus(m.position);
        const side = hero ? (u.controller === 'player' ? 'player' : 'ally') : 'enemy';
        if (side !== this.lastSide) { this.lastSide = side; g.sfx(hero ? 'turn_player' : 'turn_enemy'); if (side !== 'ally') void ui.banner('turn', side === 'player' ? 'Your Turn' : 'Enemy Turn', undefined, 0.7); }
        if (hero && u.controller === 'player') void m.play('select');
        if (hero) this.say(ev.unitId, 'turn', 0.12);
        await g.wait(hero ? 0.15 : 0.35);
        break;
      }
      case 'turnEnded': g.minis.get(ev.unitId)?.setRing(null); break;
      case 'turnSkipped': { const m = g.minis.get(ev.unitId); if (m) { worldui.float(this.over(m), g.content.statuses[ev.reason]?.name ?? 'Skipped', 'status'); void m.play('stagger'); await g.wait(0.7); } break; }
      case 'ability': await this.ability(ev); break;
      case 'zoneTriggered': {
        g.setZone(ev.zone.id, null);
        if (ev.zone.kind === 'tremor') { g.sfx('tremor_erupt'); g.rig.shake(0.8); for (const t of ev.zone.tiles) { const p = g.tilePos(t); vfx.sparks(p, { count: 10, color: '#c8b090', color2: '#8a7458', speed: 3.2, life: 0.7, gravity: 7, size: 0.14, up: 1.6 }); vfx.ring(p, '#ffb080', 0.1, 0.7, 0.4); } }
        await Promise.all(ev.results.map((r) => this.applyResult(r, null, DEFAULT, false)));
        await g.wait(0.3);
        break;
      }
      case 'zoneExpired': g.setZone(ev.zoneId, null); break;
      case 'statusTick': {
        const m = g.minis.get(ev.unitId); if (!m) break;
        this.shownHp.set(ev.unitId, Math.max(0, this.hpNow(ev.unitId) - ev.damage)); g.syncPlates();
        if (ev.damage > 0) { worldui.float(this.over(m), `−${ev.damage}`, 'damage'); m.flash(ev.status === 'burning' ? '#ff8a3c' : '#a8e4ff'); g.sfx(ev.status === 'burning' ? 'fire_burst' : 'frost_crackle', m.position, 0.5); void m.play('hit'); await g.wait(0.45); }
        break;
      }
      case 'statusExpired': this.setStatus(ev.unitId, ev.status, false); break;
      case 'statusApplied': { this.setStatus(ev.unitId, ev.status.id, true); const m = g.minis.get(ev.unitId); if (m) worldui.float(this.over(m), g.content.statuses[ev.status.id]?.name ?? ev.status.id, 'status'); break; }
      case 'unitDowned': await this.downed(ev.unitId); if (ev.killerId && g.state.units[ev.killerId]?.team !== g.state.units[ev.unitId]?.team) this.say(ev.killerId, 'kill', 0.55); break;
      case 'unitRevived': case 'unitReassembled': {
        const m = g.minis.get(ev.unitId); if (!m) break;
        this.shownHp.set(ev.unitId, ev.hp); g.syncPlates();
        g.sfx(ev.type === 'unitRevived' ? 'revive' : 'bones_rise', m.position);
        if (ev.type === 'unitRevived') vfx.pillar(m.position, '#ffe9b0', 2, 0.45, 1.1); else { vfx.ring(m.position, '#8fe0d0', 0.2, 1, 0.6); worldui.float(this.over(m), 'Reassembles!', 'status'); }
        await m.fadeTo(1, 0.2); m.setBase('idle', 0.4); await m.play('revive');
        break;
      }
      case 'hpChanged': {
        const m = g.minis.get(ev.unitId); this.shownHp.set(ev.unitId, ev.hp); g.syncPlates();
        if (m && ev.delta !== 0) { worldui.float(this.over(m), ev.delta > 0 ? `+${ev.delta}` : `−${-ev.delta}`, ev.delta > 0 ? 'heal' : 'damage'); if (ev.delta > 0) { vfx.pillar(m.position, '#c8f0b0', 1.6, 0.4, 0.8); g.sfx('heal', m.position, 0.6); } else m.flash('#ff8a6a'); }
        break;
      }
      case 'phase': {
        const m = g.minis.get(ev.unitId); if (!m) break;
        g.sfx('sentinel_wake', m.position); g.rig.shake(0.9); vfx.ring(m.position, '#c09cff', 0.4, 4, 0.9, 0.08); vfx.flash(m.anchor('chest'), '#c09cff', 3, 0.7);
        void m.play('howl'); if (g.settings.value.cinematics) void g.rig.cinematic({ target: m.position.clone().setY(m.position.y + 0.8), dist: 9, pitch: 0.4, seconds: 0.9, hold: 1.2 });
        await ui.banner('boss', ev.text, undefined, 1.8);
        break;
      }
      case 'combatEnded': {
        this.calmed = ev.outcome === 'calmed';
        for (const m of g.minis.values()) m.setRing(null);
        g.clearZones(); g.syncPlates();
        if (ev.outcome === 'lost') { g.music('none'); g.sfx('defeat_sting'); await ui.banner('defeat', 'The Light Falters', 'Your party has fallen.', 2.2); }
        else {
          g.music('victory'); g.sfx('victory_sting');
          for (const id of g.state.party) { const u = g.state.units[id], m = g.minis.get(id); if (u && !u.downed && m) void m.play('victory'); }
          const up = g.state.party.filter((id) => g.state.units[id] && !g.state.units[id].downed); if (up.length) this.say(up[Math.floor(Math.random() * up.length)], 'victory', 1);
          await ui.banner('victory', ev.outcome === 'won' ? 'Victory' : 'Peace Restored', undefined, 1.9);
          g.music(g.boardMusic());
        }
        break;
      }
      case 'check': await g.rollDice(ev.roll, `${this.name(ev.unitId)} — ${ev.label}`, true, 'Difficulty'); break;
      case 'interaction': {
        const m = g.minis.get(ev.unitId), o = g.board?.objects.get(ev.objectId);
        if (m && o) { m.face(o.anchor); await m.play('interact'); }
        break;
      }
      case 'objectChanged': {
        const o = g.board?.objects.get(ev.objectId), def = g.boardDef().objects.find((d) => d.id === ev.objectId);
        if (o) { g.showObjectState(ev.objectId, ev.to, true); const s = def && KIND_SFX[def.kind]; if (s) g.sfx(s, o.anchor); if (def?.kind === 'spirit') g.sfx('spirit_chime', o.anchor); g.rig.focus(o.anchor); await g.wait(0.7); }
        break;
      }
      case 'regionRevealed': {
        const r = g.board?.regions.get(ev.regionId), def = g.boardDef().regions.find((d) => d.id === ev.regionId);
        if (r && !r.revealed) {
          g.sfx(g.boardDef().theme === 'crypt' ? 'reveal_room' : 'reveal_mist');
          const c = g.regionCentre(ev.regionId);
          if (g.settings.value.cinematics && c) void g.rig.cinematic({ target: c, dist: g.rig.mode === 'immersive' ? 12 : 17, pitch: 0.75, seconds: 1.2, hold: 1.6 });
          r.reveal(true);
          if (def) void ui.banner('discovery', def.name, undefined, 1.6);
          await g.wait(2.0);
          this.say(g.leaderId(), 'discover', 0.8);
        }
        g.showUnitsInRevealed();
        break;
      }
      case 'itemGained': { const it = g.content.items[ev.item]; g.sfx('item_get'); ui.toast(`${it?.name ?? ev.item}${ev.qty > 1 ? ` ×${ev.qty}` : ''}`, 'loot'); this.say(g.leaderId(), 'treasure', 0.4); await g.wait(0.25); break; }
      case 'itemLost': break;
      case 'itemUsed': {
        const m = g.minis.get(ev.unitId); const it = g.content.items[ev.item];
        if (m) { worldui.float(this.over(m), it?.name ?? ev.item, 'info'); await m.play('interact'); }
        if (ev.tile && !ev.targetId) { const p = g.tilePos(ev.tile); g.sfx('fire_burst', p); vfx.flash(p.clone().setY(p.y + 0.4), '#ff8a3c', 3, 0.5); vfx.sparks(p, { count: 40, color: '#ff8a3c', color2: '#ffe08a', speed: 4, life: 0.8, size: 0.16, up: 1.4 }); g.rig.shake(0.5); }
        await Promise.all(ev.results.map((r) => this.applyResult(r, null, R.heal, false)));
        await g.wait(0.3);
        break;
      }
      case 'objective': g.sfx(ev.done ? 'objective_done' : 'objective_new'); ui.toast(ev.done ? `Completed — ${ev.text}` : ev.text, 'objective'); break;
      case 'dialogueStarted': g.onDialogue(true); break;
      case 'dialogueLine': g.speakLine(); break;
      case 'dialogueEnded': g.onDialogue(false); break;
      case 'choiceOffered': case 'choiceMade': break;
      case 'bark': {
        const m = g.minis.get(ev.unitId) ?? g.board?.objects.get(ev.unitId)?.mini, u = g.state.units[ev.unitId];
        if (m) worldui.bark(ev.unitId, () => m.anchor('over'), ev.text, u?.team ?? 'neutral');
        if (u) g.audio.voice(u.defId, ev.text);
        break;
      }
      case 'narrate': worldui.narrate(ev.text); g.sfx('page_turn'); await g.wait(1.1); break;
      case 'atmosphere': g.setAtmosphere(ev.preset, 3.5); await g.wait(0.6); break;
      case 'decision': break;
      case 'secret': g.sfx('objective_done'); ui.toast(ev.text, 'secret'); break;
      case 'orderChanged': break;
      case 'adventureComplete': await g.complete(ev.outcome); break;
    }
  }

  private async spawn(id: Id, reason: string): Promise<void> {
    const g = this.g, u = g.state.units[id]; if (!u) return;
    if (g.minis.has(id)) return;
    const m = g.spawnMini(u, true);
    if (reason === 'party') return;
    const def = g.content.units[u.defId];
    if (def.model === 'sentinel') { m.setBase('dormant', 0.001); await m.fadeTo(1, 0.01); return; }
    g.rig.focus(m.position);
    await m.fadeTo(0, 0.001);
    void m.fadeTo(1, 0.35);
    g.vfx.sparks(m.position, { count: 14, color: '#c8b898', color2: '#8a7a60', speed: 1.6, life: 0.6, gravity: 2, size: 0.16, up: 0.8 });
    if (def.tags.includes('undead')) { g.sfx('bones_rise', m.position); await m.play('revive'); }
    else if (def.tags.includes('spirit')) { g.sfx('spirit_chime', m.position); g.vfx.ring(m.position, '#8fe0c0', 0.1, 1, 0.5); await g.wait(0.3); }
    else { g.sfx('goblin_grunt', m.position, 0.7); void m.play('step'); await g.wait(0.25); }
  }

  private async bossIntro(): Promise<void> {
    const g = this.g, m = [...g.minis.entries()].find(([id]) => g.content.units[g.state.units[id]?.defId]?.tags.includes('boss'))?.[1];
    if (!m) return;
    g.setAtmosphere('crypt_boss', 2.5);
    const cine = g.settings.value.cinematics;
    if (cine) { g.ui.setCinematic(true); void g.rig.cinematic({ target: m.position.clone().setY(m.position.y + 0.9), yaw: 0.35, pitch: 0.3, dist: 8.5, seconds: 1.6, hold: 2.6 }); await g.wait(0.9); }
    g.sfx('sentinel_wake', m.position); g.rig.shake(0.5);
    const done = m.play('awaken', { onEvent: (n) => { if (n === 'roar') { g.rig.shake(1); g.vfx.ring(m.position, '#c09cff', 0.4, 5, 1.1, 0.06); g.vfx.flash(m.anchor('chest'), '#c09cff', 3.5, 0.8); g.sfx('stone_slam', m.position); } } });
    m.setBase('idle', 0.6);
    await done;
    if (cine) { g.rig.endShot(); g.ui.setCinematic(false); }
  }

  private stepSfx(t: Vec2): SfxName {
    const b = this.g.boardDef(), k = b.legend[b.tiles[t.y]?.[t.x] ?? '']?.kind ?? 'ground';
    if (k === 'shallows' || k === 'water') return 'step_water';
    if (b.theme === 'crypt' || k === 'cobble' || k === 'stairs') return 'step_stone';
    if (k === 'bridge') return b.theme === 'forest' ? 'step_wood' : 'step_stone';
    return 'step_grass';
  }
  private async move(id: Id, path: Vec2[], mode: string, quiet = false): Promise<void> {
    const g = this.g, m = g.minis.get(id); if (!m || !path.length) return;
    const pts = path.map((t) => g.tilePos(t));
    const u = g.state.units[id], heavy = u && g.content.units[u.defId].tags.includes('construct');
    const step = () => { if (!quiet || Math.random() < 0.4) g.sfx(heavy ? 'stone_step' : this.stepSfx(path[Math.min(path.length - 1, Math.floor(Math.random() * path.length))]), m.position, quiet ? 0.5 : 0.9); if (heavy) g.rig.shake(0.12); };
    if (g.rig.mode === 'immersive' && !quiet) g.rig.follow(m.group);
    if (mode === 'teleport') { await m.fadeTo(0, 0.25); m.setPosition(pts[pts.length - 1]); g.vfx.ring(pts[pts.length - 1], '#8fe0c0', 0.1, 0.9, 0.4); await m.fadeTo(1, 0.25); }
    else if (mode === 'shift') { void m.play('step'); await g.wait(0.14); await m.dash(pts[pts.length - 1], 0.32, 0.18); g.sfx(this.stepSfx(path[path.length - 1]), m.position); }
    else await m.moveAlong(pts, { run: mode === 'dash' || mode === 'retreat' || path.length > 5, speed: mode === 'dash' ? 7.5 : undefined, onStep: step });
    g.rig.follow(null);
    g.hideIfUnrevealed(id);
  }

  private async downed(id: Id): Promise<void> {
    const g = this.g, m = g.minis.get(id), u = g.state.units[id]; if (!m) return;
    this.shownHp.set(id, 0); g.syncPlates();
    const def = u ? g.content.units[u.defId] : null, hero = u?.team === 'heroes';
    this.say(id, 'downed', 1);
    const s: SfxName = hero ? 'downed' : def?.tags.includes('goblin') ? 'goblin_die' : def?.tags.includes('undead') ? 'bones_collapse' : def?.tags.includes('spirit') ? 'spirit_die' : def?.tags.includes('boss') ? 'sentinel_die' : 'downed';
    g.sfx(s, m.position);
    if (def?.tags.includes('boss')) {
      g.rig.shake(1); if (g.settings.value.cinematics) void g.rig.cinematic({ target: m.position.clone().setY(m.position.y + 0.7), dist: 9, pitch: 0.35, seconds: 1, hold: 2.2 });
      for (let i = 0; i < 5; i++) { g.vfx.flash(m.anchor('chest').add(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, 0)), '#c09cff', 2, 0.5); g.vfx.sparks(m.anchor('chest'), { count: 16, color: '#c09cff', color2: '#ffffff', speed: 4, life: 0.9, size: 0.14 }); await g.wait(0.22); }
    }
    await m.play('defeat');
    if (!hero) {
      g.vfx.sparks(m.position, { count: 18, color: def?.tags.includes('spirit') ? '#8fe0c0' : '#c8b898', speed: 1.4, life: 0.9, gravity: -0.6, size: 0.14, radius: 0.3, up: 0.8 });
      await m.fadeTo(0, 0.7);
    }
  }

  private async ability(ev: Extract<GameEvent, { type: 'ability' }>): Promise<void> {
    const g = this.g, { vfx, worldui } = g;
    const ab: AbilityDef | undefined = g.content.abilities[ev.abilityId], caster = g.minis.get(ev.unitId), cu = g.state.units[ev.unitId];
    if (!ab || !caster) return;
    const rec = R[ab.anim] ?? DEFAULT;
    const tpos = g.tilePos(ev.tile), targetMini = ev.targetId ? g.minis.get(ev.targetId) : undefined;
    const aim = targetMini ? targetMini.position.clone() : tpos;
    const selfCast = ab.targeting === 'self' || (ev.targetId === ev.unitId);
    if (!selfCast) caster.face(aim);
    g.rig.focus(caster.position.clone().lerp(aim, 0.5));
    worldui.float(this.over(caster), ab.name, 'info');
    const player = cu?.team === 'heroes' && cu.controller === 'player';
    this.trace = `ability:${ab.id}:dice`;
    if (ev.roll) await g.rollDice(ev.roll, `${this.name(ev.unitId)} — ${ab.name}`, !!player, 'Defence');
    const crit = !!ev.roll?.crit;
    this.trace = `ability:${ab.id}:act`;
    if (crit) this.say(ev.unitId, 'crit', 1); else if (ev.roll?.fumble) this.say(ev.unitId, 'fumble', 1); else if (ab.heal) this.say(ev.unitId, 'heal', 0.35); else if (ab.damage) this.say(ev.unitId, 'attack', 0.22);
    // movement that is part of the ability
    if (ev.casterPath?.length) {
      const pts = ev.casterPath.map((t) => g.tilePos(t));
      if (ab.anim === 'step' || ab.anim === 'rootstep') {
        if (ab.anim === 'rootstep') { g.sfx('spirit_chime', caster.position); vfx.circle(caster.position, 'nature', 0.7, 0.6); await caster.fadeTo(0, 0.25); caster.setPosition(pts[pts.length - 1]); vfx.circle(pts[pts.length - 1], 'nature', 0.7, 0.6); await caster.fadeTo(1, 0.25); }
        else { g.sfx('miss_whoosh', caster.position); void caster.play('step'); await g.wait(0.14); await caster.dash(pts[pts.length - 1], 0.34, 0.2); }
      } else { g.sfx('sword_swing', caster.position, 0.6); await caster.moveAlong(pts, { run: true, speed: 8, onStep: () => g.sfx(this.stepSfx(ev.casterPath![0]), caster.position) }); if (!selfCast) caster.face(aim); }
    }
    if (rec.charge) g.sfx(rec.charge, caster.position);
    let circle: { dispose(): void } | null = null;
    if (rec.circle && rec.kind !== 'ground') circle = vfx.circle(caster.position, rec.circle, 0.75, 1, 1);
    if (crit && g.settings.value.cinematics && !g.settings.value.reducedMotion) g.slowmo(0.45, 0.9);
    // act, and wait for the cue
    const results = ev.results;
    let shots = 0;
    const applyOne = async (r: TargetResult | undefined, from: THREE.Vector3) => {
      if (!r) return; const tm = g.minis.get(r.unitId); if (!tm) return;
      if (rec.kind === 'projectile' && rec.proj) await vfx.projectile(rec.proj, from, tm.anchor('chest'));
      await this.applyResult(r, ev.roll ?? null, rec, crit);
    };
    const pending: Promise<void>[] = [];
    let cueFired = false;
    const cue = () => {
      const from = caster.anchor('muzzle');
      if (rec.cast) g.sfx(rec.cast, caster.position);
      if (ab.anim === 'multishot') { pending.push(applyOne(results[shots++], from)); return; }
      if (cueFired) return; cueFired = true;
      circle?.dispose();
      switch (rec.kind) {
        case 'melee': {
          vfx.flash(aim.clone().setY(aim.y + 0.5), rec.color, 1.1, 0.22);
          if (ab.anim === 'slam') { vfx.ring(aim, rec.color, 0.2, 2.2, 0.6); vfx.sparks(aim, { count: 26, color: '#c8b898', color2: '#8a7a60', speed: 3.5, life: 0.7, gravity: 8, size: 0.15, up: 1.5 }); }
          for (const r of results) pending.push(this.applyResult(r, ev.roll ?? null, rec, crit));
          break;
        }
        case 'projectile': {
          if (ab.anim === 'pierce' && ev.area.length) { const far = g.tilePos(ev.area[ev.area.length - 1]).setY(aim.y + 0.5); pending.push(vfx.projectile('arrow', from, far, { speed: 24, arc: 0 })); for (const r of results) pending.push(g.wait(0.08 + 0.05 * results.indexOf(r)).then(() => this.applyResult(r, ev.roll ?? null, rec, crit))); }
          else if (!results.length) pending.push(vfx.projectile(rec.proj!, from, aim.clone().setY(aim.y + 0.5 + (Math.random() - 0.3) * 0.8).add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9))));
          else for (const r of results) pending.push(applyOne(r, from));
          break;
        }
        case 'beam': {
          const end = aim.clone().setY(aim.y + 0.55); vfx.beam(from, end, rec.color, 0.22, 0.5);
          for (const r of results) pending.push(this.applyResult(r, ev.roll ?? null, rec, crit));
          break;
        }
        case 'burst': {
          pending.push((async () => {
            await vfx.projectile(rec.proj ?? 'fire', from, tpos.clone().setY(tpos.y + 0.3), { arc: 1.2, speed: 10 });
            if (rec.hit) g.sfx(rec.hit, tpos);
            vfx.flash(tpos.clone().setY(tpos.y + 0.5), '#ffb060', 4.2, 0.55); vfx.ring(tpos, '#ff9a4a', 0.2, 1.9, 0.5);
            vfx.sparks(tpos, { count: 60, color: '#ff7a2a', color2: '#ffe08a', speed: 4.5, life: 0.9, gravity: 2.5, size: 0.2, radius: 0.4, up: 1.3 });
            vfx.sparks(tpos, { count: 20, color: '#5a4a40', speed: 1.2, life: 1.4, gravity: -1.2, size: 0.3, radius: 0.6, up: 1 });
            g.pulseLight(tpos.clone().setY(tpos.y + 0.8), '#ff9a4a', 9, 7, 0.6);
            await Promise.all(results.map((r) => this.applyResult(r, ev.roll ?? null, { ...rec, hit: undefined }, crit)));
          })());
          break;
        }
        case 'ground': {
          if (rec.hit) g.sfx(rec.hit, tpos);
          vfx.circle(tpos, rec.circle ?? 'arcane', (ab.area?.radius ?? 1) + 0.9, 1.4);
          for (const t of ev.area) { const p = g.tilePos(t); vfx.sparks(p, { count: 5, color: rec.color, speed: 0.9, life: 0.9, gravity: ab.anim === 'frost' ? 1 : -0.8, size: 0.12, radius: 0.4, up: 1 }); }
          for (const r of results) pending.push(this.applyResult(r, ev.roll ?? null, rec, crit));
          break;
        }
        case 'ally': case 'self': {
          const who = targetMini ?? caster;
          if (rec.circle) vfx.circle(who.position, rec.circle, 0.8, 1.1);
          if (ab.anim === 'howl') { vfx.ring(caster.position, rec.color, 0.3, 3.5, 0.7, 0.07); g.rig.shake(0.3); }
          if (ab.anim === 'guard' || ab.anim === 'stoneward') vfx.ring(caster.position, rec.color, 0.3, 1.1, 0.5);
          for (const r of results) pending.push(this.applyResult(r, ev.roll ?? null, rec, crit));
          break;
        }
      }
      if (rec.shake) g.rig.shake(rec.shake * (crit ? 1.5 : 1));
    };
    const animDone = selfCast && ab.anim === 'step' ? Promise.resolve() : caster.play(ab.anim, { onEvent: (n) => { if (n === 'hit' || n === 'release' || n === 'cast') cue(); else if (n === 'nock' && rec.charge) { /* charge sound already playing */ } } });
    await animDone;
    this.trace = `ability:${ab.id}:resolve`;
    if (!cueFired && ab.anim !== 'multishot') cue();
    while (ab.anim === 'multishot' && shots < results.length) cue();
    await Promise.all(pending);
    this.trace = `ability:${ab.id}:after`;
    if (ev.zone) g.setZone(ev.zone.id, ev.zone);
    if (ab.anim === 'guard') caster.setBase('guardIdle');
    await g.wait(crit ? 0.5 : 0.22);
  }

  /** show one target's outcome: reaction, numbers, statuses, knockback */
  private async applyResult(r: TargetResult, roll: RollResult | null, rec: Recipe, crit: boolean): Promise<void> {
    const g = this.g, { vfx, worldui } = g, m = g.minis.get(r.unitId), u: UnitState | undefined = g.state.units[r.unitId];
    if (!m) return;
    const over = this.over(m), chest = m.anchor('chest');
    if (r.interceptedFor) { worldui.float(over.clone().setY(over.y + 0.25), 'Intercepts!', 'block'); g.sfx('shield_block', m.position); }
    if (roll && !r.hit && r.damage === 0 && r.healed === 0) {
      const shield = !!g.content.units[u?.defId ?? '']?.model && m.spec.style.shield;
      void m.play(shield ? 'block' : 'dodge'); g.sfx(shield ? 'shield_block' : 'miss_whoosh', m.position);
      worldui.float(over, shield ? 'Blocked' : 'Miss', shield ? 'block' : 'miss');
    }
    if (r.damage > 0 || r.absorbed > 0) {
      if (rec.hit) g.sfx(rec.hit, m.position);
      if (r.damage > 0) {
        this.shownHp.set(r.unitId, Math.max(0, this.hpNow(r.unitId) - r.damage)); g.syncPlates();
        g.sfx(m.spec.style.stance === 'knight' || m.spec.style.stance === 'skeleton' || m.spec.style.stance === 'sentinel' ? 'hit_armor' : 'hit_flesh', m.position, 0.8);
        m.flash(crit ? '#fff0c0' : '#ffffff', crit ? 0.35 : 0.22);
        if (!r.downed) void m.play(r.damage >= 8 || crit ? 'stagger' : 'hit');
        vfx.sparks(chest, { count: crit ? 26 : 12, color: rec.color, color2: '#ffffff', speed: crit ? 4 : 2.6, life: 0.5, size: 0.11 });
        vfx.flash(chest, rec.color, crit ? 2 : 1.1, 0.25);
        worldui.float(over, crit ? `${r.damage}!` : `${r.damage}`, crit ? 'crit' : 'damage');
        if (crit) { g.rig.shake(0.6); g.hitStop(0.07); }
        if (u && !r.downed && r.damage >= u.stats.maxHp * 0.3) this.say(r.unitId, 'hurt', 0.6);
      }
      if (r.absorbed > 0) { worldui.float(over.clone().setY(over.y + 0.2), `Shield −${r.absorbed}`, 'block'); g.sfx('barrier', m.position, 0.5); }
      if (r.affinity === 1) worldui.float(over.clone().setY(over.y + 0.42), 'Resisted', 'status');
      else if (r.affinity === -1) worldui.float(over.clone().setY(over.y + 0.42), 'Vulnerable!', 'status');
    }
    if (r.healed > 0) {
      this.shownHp.set(r.unitId, this.hpNow(r.unitId) + r.healed); g.syncPlates();
      vfx.pillar(m.position, rec.color, 1.9, 0.42, 1.0); vfx.sparks(m.position, { count: 16, color: '#ffe9b0', color2: '#c8f0b0', speed: 0.8, life: 1.1, gravity: -1.4, size: 0.12, radius: 0.35, up: 1 });
      worldui.float(over, `+${r.healed}`, 'heal'); m.flash('#fff3c0', 0.3); this.say(r.unitId, 'healed', 0.3);
    }
    for (const s of r.statusesRemoved) this.setStatus(r.unitId, s, false);
    r.statusesApplied.forEach((s, i) => { this.setStatus(r.unitId, s.id, true); worldui.float(over.clone().setY(over.y + 0.2 + i * 0.2), g.content.statuses[s.id]?.name ?? s.id, 'status'); });
    if (r.knockback?.path.length) {
      const pts = r.knockback.path.map((t) => g.tilePos(t));
      await m.dash(pts[pts.length - 1], 0.22, 0.12);
      if (r.knockback.collided) { g.sfx('knockback_thud', m.position); g.rig.shake(0.35); vfx.sparks(m.position, { count: 12, color: '#c8b898', speed: 2, life: 0.5, gravity: 5, size: 0.12, up: 1 }); if (r.knockback.collideDamage > 0) { this.shownHp.set(r.unitId, Math.max(0, this.hpNow(r.unitId) - r.knockback.collideDamage)); worldui.float(this.over(m), `${r.knockback.collideDamage}`, 'damage'); }
        const o = r.knockback.otherId ? g.minis.get(r.knockback.otherId) : null; if (o && r.knockback.otherDamage) { this.shownHp.set(r.knockback.otherId!, Math.max(0, this.hpNow(r.knockback.otherId!) - r.knockback.otherDamage)); worldui.float(this.over(o), `${r.knockback.otherDamage}`, 'damage'); o.flash(); void o.play('hit'); }
        g.syncPlates(); }
    }
    await g.wait(0.12);
  }
}
