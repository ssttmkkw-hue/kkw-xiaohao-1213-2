import * as THREE from 'three';
import {
  abilityTargets, cheb, currentUnit, findPath, isTileRevealed, objectFootprint, objectInteractions, previewAbility, reachableTiles, terrainAt, unitAt, validateAction,
  type Id, type ObjectDef, type ReachableTile, type Vec2,
} from '../engine';
import type { TargetPreview } from '../ui/api';
import type { Game } from './game';

/**
 * Pointer & keyboard → intents. Also owns the tactical overlays that follow the pointer
 * (movement range, path, ability range, area of effect) and the target preview card.
 */
const key = (t: Vec2) => t.x + t.y * 64;
const COLORS = { move: '#8cc4ff', path: '#fff2c8', enemy: '#ff8a5a', ally: '#8fe6a8', tile: '#c9a8ff', threat: '#ff5a4a', grid: '#f4e6c4' };

export class Input {
  preview: TargetPreview | null = null;
  private down: { x: number; y: number; button: number; moved: boolean; id: number } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0; private pinchAngle = 0;
  private dirty = true; private lastCam = new THREE.Vector3(); private camT = 0;
  private reach: { rev: number; unit: Id; list: ReachableTile[]; set: Set<number> } | null = null;
  private grid: { rev: number; tiles: Vec2[] } | null = null;
  private diceDrag: { samples: { p: THREE.Vector3; t: number }[] } | null = null;
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hl: Id | null = null;

  constructor(private g: Game, private dom: HTMLCanvasElement) {
    dom.addEventListener('pointerdown', this.onDown);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('pointercancel', this.onUp);
    dom.addEventListener('pointerleave', () => { if (!this.down) { this.g.hoverTile = null; this.g.hoverUnitId = null; this.g.hoverObjectId = null; this.dirty = true; } });
    dom.addEventListener('wheel', (e) => { e.preventDefault(); this.g.rig.zoom(e.deltaY * (e.deltaMode === 1 ? 30 : 1)); }, { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKey);
    dom.style.touchAction = 'none';
  }

  refresh(): void { this.dirty = true; }
  clearOverlays(): void { for (const n of ['move', 'path', 'dest', 'range', 'targets', 'area', 'threat', 'hover']) this.g.overlay.set(n, null); this.preview = null; this.setHighlight(null); }

  // ───────────────────────── picking ─────────────────────────
  pick(cx: number, cy: number): { tile: Vec2 | null; unitId: Id | null; objectId: Id | null } {
    const g = this.g, out = { tile: null as Vec2 | null, unitId: null as Id | null, objectId: null as Id | null };
    if (!g.board) return out;
    const ray = g.rig.ray(cx, cy).ray;
    // miniatures: distance from the ray to the figure's vertical axis
    let best = 0.34, bestT = Infinity; const a = new THREE.Vector3(), b = new THREE.Vector3(), c1 = new THREE.Vector3(), c2 = new THREE.Vector3();
    for (const [id, m] of g.minis) {
      const u = g.state.units[id]; if (!u || !m.group.visible || (u.downed && u.team !== 'heroes')) continue;
      a.copy(m.position); b.copy(m.position); b.y += m.height;
      const d = Math.sqrt(ray.distanceSqToSegment(a, b, c1, c2));
      const t = c1.distanceTo(ray.origin);
      if (d < Math.max(0.3, (m.spec.baseRadius ?? 0.34) * m.spec.scale) && t < bestT) { bestT = t; out.unitId = id; best = d; }
    }
    void best;
    // An object that offers nothing right now and whose tiles can simply be walked onto (a door that has been
    // opened) is scenery: the click belongs to the floor under it, or the way through could never be taken.
    const actor = g.leaderId(), inertCache = new Map<Id, boolean>();
    const inert = (d: ObjectDef): boolean => {
      let v = inertCache.get(d.id);
      if (v === undefined) { v = objectInteractions(g.content, g.state, d.id, actor).length === 0 && objectFootprint(d).some((t) => this.canStepOnto(t, actor)); inertCache.set(d.id, v); }
      return v;
    };
    // board objects: anchors and standing figures. When a figure and an object are both under the pointer,
    // the one nearer to the camera wins (a pylon in front of the boss must stay clickable).
    {
      let bo = Infinity;
      for (const d of g.boardDef().objects) {
        const o = g.board.objects.get(d.id); if (!o || !o.group.visible || !d.interactions?.length || inert(d)) continue;
        const foot = objectFootprint(d);
        if (!foot.some((t) => isTileRevealed(g.content, g.state, t.x, t.y))) continue;
        a.copy(o.anchor); a.y = Math.min(a.y, g.tilePos(d.pos).y); b.copy(o.anchor); b.y += o.mini ? 0.5 : 0.25;
        const dd = Math.sqrt(ray.distanceSqToSegment(a, b, c1, c2)), t = c1.distanceTo(ray.origin);
        if (dd < 0.42 && t < bo) { bo = t; out.objectId = d.id; }
      }
      if (out.unitId && out.objectId) { if (bo < bestT) out.unitId = null; else out.objectId = null; }
    }
    // tile under the pointer
    const hits = g.rig.ray(cx, cy).intersectObjects(g.board.pickMeshes, true);
    let p: THREE.Vector3 | null = hits.length ? hits[0].point : null;
    if (!p) { p = new THREE.Vector3(); if (!ray.intersectPlane(this.plane, p)) p = null; }
    if (p) {
      const t = g.board.ctx.tileAt(p.x, p.z);
      if (g.board.ctx.inBounds(t.x, t.y)) {
        out.tile = t;
        if (!out.unitId && !out.objectId) {
          const u = unitAt(g.state, t.x, t.y); if (u && g.minis.get(u.id)?.group.visible && !(u.downed && u.team !== 'heroes')) out.unitId = u.id;
          else { const od = g.boardDef().objects.find((d) => d.interactions?.length && g.board!.objects.get(d.id)?.group.visible && objectFootprint(d).some((f) => f.x === t.x && f.y === t.y) && !inert(d)); if (od && isTileRevealed(g.content, g.state, t.x, t.y)) out.objectId = od.id; }
        }
      }
    }
    return out;
  }

  /** could the hero walk onto this tile right now (exploring: any reachable floor; in battle: within this turn's movement) */
  private canStepOnto(t: Vec2, actor: Id): boolean {
    const g = this.g, s = g.state;
    if (!s.units[actor]) return false;
    if (s.combat) return this.reachFor(actor).set.has(key(t));
    return s.mode === 'explore' && validateAction(g.content, s, { type: 'explore', unitId: actor, to: t }) === null;
  }

  // ───────────────────────── pointer ─────────────────────────
  private onDown = (e: PointerEvent): void => {
    const g = this.g; g.h.userGesture();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { this.dom.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (this.pointers.size === 2) { const [p, q] = [...this.pointers.values()]; this.pinch = Math.hypot(p.x - q.x, p.y - q.y); this.pinchAngle = Math.atan2(q.y - p.y, q.x - p.x); if (this.down) this.down.moved = true; return; }
    this.down = { x: e.clientX, y: e.clientY, button: e.button, moved: false, id: e.pointerId };
    if (g.diceAwait && e.button === 0 && g.dice.hitTestHeld(g.rig.ray(e.clientX, e.clientY))) { this.diceDrag = { samples: [] }; this.dom.style.cursor = 'grabbing'; }
  };
  private onMove = (e: PointerEvent): void => {
    const g = this.g, prev = this.pointers.get(e.pointerId);
    g.pointer.x = e.clientX; g.pointer.y = e.clientY;
    if (prev && this.pointers.size === 2) {
      prev.x = e.clientX; prev.y = e.clientY;
      const [p, q] = [...this.pointers.values()], d = Math.hypot(p.x - q.x, p.y - q.y), ang = Math.atan2(q.y - p.y, q.x - p.x);
      if (this.pinch > 0) { g.rig.zoom((this.pinch - d) * 3.2); let da = ang - this.pinchAngle; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2; g.rig.orbit(da * 200, 0); }
      this.pinch = d; this.pinchAngle = ang; return;
    }
    if (this.diceDrag) {
      const pt = new THREE.Vector3(), ty = g.table.trayAnchor.y + 1.0;
      this.plane.constant = -ty;
      if (g.rig.ray(e.clientX, e.clientY).ray.intersectPlane(this.plane, pt)) { g.dice.moveHeld(pt); this.diceDrag.samples.push({ p: pt, t: performance.now() }); if (this.diceDrag.samples.length > 8) this.diceDrag.samples.shift(); }
      this.plane.constant = 0; if (this.down) this.down.moved = true; return;
    }
    const d = this.down;
    if (d && prev) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true;
      if (d.moved) { if (d.button === 0 && !e.shiftKey && e.pointerType !== 'touch' || (e.pointerType === 'touch')) g.rig.pan(dx, dy); else g.rig.orbit(dx, dy); }
      prev.x = e.clientX; prev.y = e.clientY;
    }
    this.dirty = true;
  };
  private onUp = (e: PointerEvent): void => {
    const g = this.g, d = this.down;
    this.pointers.delete(e.pointerId); this.pinch = 0;
    try { this.dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (!d || d.id !== e.pointerId) return;
    this.down = null;
    if (this.diceDrag) {
      const s = this.diceDrag.samples; this.diceDrag = null; this.dom.style.cursor = '';
      if (s.length >= 2) {
        const a = s[Math.max(0, s.length - 5)], b = s[s.length - 1], dt = Math.max(0.016, (b.t - a.t) / 1000);
        const vx = (b.p.x - a.p.x) / dt, vz = (b.p.z - a.p.z) / dt, sp = Math.hypot(vx, vz);
        g.diceAwait?.throwNow(sp > 0.6 ? { dir: { x: vx / sp, z: vz / sp }, power: Math.min(1, Math.max(0.3, sp / 14)) } : undefined);
      } else g.diceAwait?.throwNow();
      return;
    }
    if (!d.moved && e.type === 'pointerup') this.click(e.clientX, e.clientY, d.button);
  };

  private click(cx: number, cy: number, button: number): void {
    const g = this.g, s = g.state;
    if (g.phase !== 'playing' || g.paused) return;
    if (g.diceAwait) { if (button === 0) g.diceAwait.throwNow(); return; }
    if (button === 2) { this.cancel(); return; }
    if (button !== 0) return;
    if (s.mode === 'dialogue') { if (!g.busy) void g.act({ type: 'dialogueAdvance' }); return; }
    if (g.busy || !g.playerTurn) return;
    const p = this.pick(cx, cy), actor = g.leaderId();
    if (g.prompt) { g.prompt = null; g.hud(); }
    if (g.armed?.kind === 'ability') {
      const ab = g.content.abilities[g.armed.id]; if (!ab) return;
      if (ab.targeting === 'tile') { if (p.tile) void g.act({ type: 'ability', unitId: actor, abilityId: ab.id, tile: p.tile }); }
      else { const id = p.unitId ?? (p.tile ? unitAt(s, p.tile.x, p.tile.y)?.id : undefined); if (id) void g.act({ type: 'ability', unitId: actor, abilityId: ab.id, targetId: id }); else { g.ui.toast(`Choose ${ab.targeting === 'ally' ? 'an ally' : 'an enemy'} for ${ab.name}.`, 'warn'); } }
      return;
    }
    if (g.armed?.kind === 'item') {
      const it = g.content.items[g.armed.id]; if (!it?.use) return;
      if (it.use.target === 'enemyTile') { if (p.tile) void g.act({ type: 'useItem', unitId: actor, itemId: it.id, tile: p.tile }); }
      else { const id = it.use.target === 'self' ? actor : p.unitId ?? (p.tile ? unitAt(s, p.tile.x, p.tile.y)?.id : undefined); if (id) void g.act({ type: 'useItem', unitId: actor, itemId: it.id, targetId: id }); }
      return;
    }
    if (p.objectId) { void g.approachObject(p.objectId); return; }
    if (p.unitId) {
      const u = s.units[p.unitId];
      if (u.team === 'heroes') { g.h.selectHero(p.unitId); return; }
      g.inspectId = g.inspectId === p.unitId ? null : p.unitId; g.sfx('ui_click');
      // convenience: clicking a foe readies the basic attack when it can reach
      if (s.combat && g.inspectId) {
        const me = s.units[actor], def = g.content.units[me.defId];
        const ready = def.abilities.find((id) => { const ab = g.content.abilities[id]; return ab && ab.targeting === 'enemy' && me.ap >= ab.apCost && !(me.cooldowns[id] > 0) && abilityTargets(g.content, s, actor, id).unitIds.includes(p.unitId!); });
        if (ready) { g.armed = { kind: 'ability', id: ready }; }
      }
      this.refresh(); g.hud(); return;
    }
    if (p.tile) {
      if (g.inspectId) { g.inspectId = null; g.hud(); }
      if (s.combat) { if (this.reachFor(actor).set.has(key(p.tile))) void g.act({ type: 'move', unitId: actor, to: p.tile }); }
      else if (terrainAt(g.content, s, p.tile.x, p.tile.y).walkable && isTileRevealed(g.content, s, p.tile.x, p.tile.y)) void g.act({ type: 'explore', unitId: actor, to: p.tile });
    }
  }
  cancel(): boolean {
    const g = this.g;
    if (g.armed || g.prompt || g.inspectId) { g.armed = null; g.prompt = null; g.inspectId = null; g.sfx('ui_close'); this.refresh(); g.hud(); return true; }
    return false;
  }

  /** the interface layer owns the gameplay keys (1–4, E/Enter, Space, Tab, Esc, I, F5/F9); these are the board-side extras */
  private onKey = (e: KeyboardEvent): void => {
    const g = this.g, t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (g.phase !== 'playing' || g.paused || e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.code) {
      case 'Space': if (g.busy && !g.diceAwait && g.state.mode !== 'dialogue') g.fastForward(); break;
      case 'KeyC': g.setCameraMode(g.rig.mode === 'tabletop' ? 'tactical' : g.rig.mode === 'tactical' ? 'immersive' : 'tabletop'); break;
      case 'KeyG': g.settings.set({ showGrid: !g.settings.value.showGrid }); break;
      case 'KeyH': { const m = g.minis.get(g.leaderId()); if (m) g.rig.focus(m.position, true); break; }
    }
  };

  // ───────────────────────── overlays ─────────────────────────
  private reachFor(unit: Id): { list: ReachableTile[]; set: Set<number> } {
    const g = this.g;
    if (!this.reach || this.reach.rev !== g.rev || this.reach.unit !== unit) { const list = reachableTiles(g.content, g.state, unit); this.reach = { rev: g.rev, unit, list, set: new Set(list.map(key)) }; }
    return this.reach;
  }
  private setHighlight(id: Id | null): void {
    if (this.hl === id) return;
    if (this.hl) this.g.board?.objects.get(this.hl)?.setHighlight?.(false);
    this.hl = id; if (id) this.g.board?.objects.get(id)?.setHighlight?.(true);
  }

  update(dt: number): void {
    const g = this.g, cam = g.stage.camera.position;
    this.camT += dt;
    if (this.camT > 0.12 && cam.distanceToSquared(this.lastCam) > 1e-4) { this.lastCam.copy(cam); this.camT = 0; this.dirty = true; }
    if (!this.dirty) return; this.dirty = false;
    const ov = g.overlay, s = g.state;
    // faint board grid (accessibility / preference)
    if (g.phase === 'playing' && g.board && (g.settings.value.showGrid || (g.rig.mode === 'tactical' && !!s.combat))) {
      if (!this.grid || this.grid.rev !== g.rev) { const tiles: Vec2[] = []; const b = g.boardDef(); for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) if (terrainAt(g.content, s, x, y).walkable && isTileRevealed(g.content, s, x, y)) tiles.push({ x, y }); this.grid = { rev: g.rev, tiles }; }
      ov.set('grid', { tiles: this.grid.tiles, color: COLORS.grid, alpha: g.settings.value.showGrid ? 0.3 : 0.16, style: 'grid' });
    } else ov.set('grid', null);
    if (g.phase !== 'playing' || !g.board || g.busy || g.paused || !g.playerTurn || this.down?.moved) {
      for (const n of ['move', 'path', 'dest', 'range', 'targets', 'area', 'threat', 'hover']) ov.set(n, null);
      if (this.preview) { this.preview = null; g.hud(); }
      this.setHighlight(null); this.dom.style.cursor = this.diceDrag ? 'grabbing' : g.diceAwait ? 'grab' : '';
      return;
    }
    const p = this.pick(g.pointer.x, g.pointer.y), actor = g.leaderId(), me = s.units[actor];
    const hoverChanged = g.hoverUnitId !== p.unitId || g.hoverObjectId !== p.objectId;
    g.hoverTile = p.tile; g.hoverUnitId = p.unitId; g.hoverObjectId = p.objectId;
    if (hoverChanged) { g.syncPlates(); for (const [id, m] of g.minis) { if (s.combat && currentUnit(s)?.id === id) continue; if (!s.combat && id === actor) m.setRing('#ffd98a', 0.25); else m.setRing(id === p.unitId ? (s.units[id]?.team === 'enemies' ? '#ff8a6a' : '#fff2c8') : null); } }
    if (!s.combat) g.minis.get(actor)?.setRing('#ffd98a', 0.25);
    this.setHighlight(g.armed ? null : p.objectId);
    let cursor = p.objectId && !g.armed ? 'pointer' : '';
    let preview: TargetPreview | null = null;
    const layers: Record<string, Parameters<typeof ov.set>[1]> = { move: null, path: null, dest: null, range: null, targets: null, area: null, threat: null, hover: null };

    if (g.armed?.kind === 'ability' && s.combat && me) {
      const ab = g.content.abilities[g.armed.id], tg = abilityTargets(g.content, s, actor, ab.id);
      const col = ab.targeting === 'enemy' ? COLORS.enemy : ab.targeting === 'ally' ? COLORS.ally : COLORS.tile;
      layers.range = { tiles: tg.rangeTiles, color: col, alpha: 0.14, style: 'fill' };
      const tt = ab.targeting === 'tile' ? tg.tiles : tg.unitIds.map((id) => s.units[id].pos);
      layers.targets = ab.targeting === 'tile' ? null : { tiles: tt, color: col, alpha: 0.95, style: 'bracket', pulse: 0.5 };
      const hoverTarget = ab.targeting === 'tile' ? (p.tile && tg.tiles.some((t) => t.x === p.tile!.x && t.y === p.tile!.y) ? { tile: p.tile } : null) : (() => { const id = p.unitId ?? (p.tile ? unitAt(s, p.tile.x, p.tile.y)?.id : undefined); return id && tg.unitIds.includes(id) ? { targetId: id } : null; })();
      const anyTarget = ab.targeting === 'tile' ? (p.tile ? { tile: p.tile } : null) : (p.unitId ? { targetId: p.unitId } : null);
      if (anyTarget) {
        const pv = previewAbility(g.content, s, actor, ab.id, anyTarget);
        if (hoverTarget) { layers.area = { tiles: pv.area, color: col, alpha: 0.5, style: 'fill', pulse: 0.35 }; cursor = 'crosshair'; }
        const tu = 'targetId' in anyTarget ? s.units[anyTarget.targetId!] : undefined;
        const anchor = tu ? g.minis.get(tu.id)?.anchor('over') : p.tile ? g.tilePos(p.tile).setY(g.tilePos(p.tile).y + 0.9) : undefined;
        if (anchor && (hoverTarget || tu)) {
          const sc = g.rig.project(anchor);
          const dmg = pv.damage ? `${pv.damage.min}–${pv.damage.max} ${pv.damage.type}` : undefined;
          preview = { title: tu ? `${ab.name} → ${g.content.units[tu.defId].name}` : ab.name, hitChance: pv.hitChance, critChance: pv.critChance, damage: dmg, heal: pv.heal ? `${pv.heal.min}–${pv.heal.max}` : undefined, modifiers: pv.modifiers, notes: pv.affected.length > 1 ? [`Affects ${pv.affected.length} figures`, ...pv.notes] : pv.notes, valid: pv.valid && !!hoverTarget, reason: pv.reason ?? (hoverTarget ? undefined : 'Out of range or no line of sight'), x: sc.x, y: sc.y };
        }
      }
    } else if (g.armed?.kind === 'item' && me) {
      const it = g.content.items[g.armed.id], use = it?.use;
      if (use) {
        if (use.target === 'enemyTile') { const b = g.boardDef(), tiles: Vec2[] = []; for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) if (cheb({ x, y }, me.pos) <= use.range && isTileRevealed(g.content, s, x, y)) tiles.push({ x, y }); layers.range = { tiles, color: COLORS.enemy, alpha: 0.14, style: 'fill' }; if (p.tile && cheb(p.tile, me.pos) <= use.range) { const rad = use.effects.find((e) => e.type === 'damageArea'); const r = rad && rad.type === 'damageArea' ? rad.radius : 0; layers.area = { tiles: tiles.filter((t) => cheb(t, p.tile!) <= r), color: COLORS.enemy, alpha: 0.5, style: 'fill', pulse: 0.35 }; cursor = 'crosshair'; } }
        else layers.targets = { tiles: s.party.map((id) => s.units[id]).filter((u) => u && (use.target === 'self' ? u.id === actor : cheb(u.pos, me.pos) <= Math.max(1, use.range))).map((u) => u.pos), color: COLORS.ally, alpha: 0.95, style: 'bracket', pulse: 0.5 };
      }
    } else if (s.combat && me) {
      const r = this.reachFor(actor);
      layers.move = { tiles: r.list, color: COLORS.move, alpha: g.settings.value.highContrast ? 0.42 : 0.26, style: 'fill' };
      if (p.tile && !p.unitId && !p.objectId && r.set.has(key(p.tile))) {
        const path = findPath(g.content, s, actor, p.tile);
        if (path) { layers.path = { tiles: path.slice(0, -1), color: COLORS.path, alpha: 0.95, style: 'dot' }; layers.dest = { tiles: [p.tile], color: COLORS.path, alpha: 1, style: 'bracket', pulse: 0.3 }; cursor = 'pointer'; }
      }
      const hu = p.unitId ? s.units[p.unitId] : undefined;
      if (hu && hu.team === 'enemies' && !hu.downed) { layers.threat = { tiles: reachableTiles(g.content, s, hu.id), color: COLORS.threat, alpha: 0.2, style: 'fill' }; cursor = 'pointer'; }
      else if (hu) cursor = 'pointer';
    } else if (me) {
      if (p.unitId) cursor = 'pointer';
      else if (p.tile && !p.objectId && terrainAt(g.content, s, p.tile.x, p.tile.y).walkable && isTileRevealed(g.content, s, p.tile.x, p.tile.y)) {
        const path = findPath(g.content, s, actor, p.tile);
        if (path && path.length) { layers.path = { tiles: path.slice(0, -1), color: COLORS.path, alpha: 0.8, style: 'dot' }; layers.dest = { tiles: [p.tile], color: COLORS.path, alpha: 1, style: 'bracket', pulse: 0.3 }; cursor = 'pointer'; }
      }
    }
    if (p.objectId && !g.armed) { const od = g.boardDef().objects.find((d) => d.id === p.objectId); if (od) layers.hover = { tiles: objectFootprint(od), color: '#ffe9b0', alpha: 0.9, style: 'ring', pulse: 0.4 }; }
    for (const [n, spec] of Object.entries(layers)) ov.set(n, spec);
    this.dom.style.cursor = cursor;
    const pk = (v: TargetPreview | null) => (v ? `${v.title}|${v.hitChance}|${v.valid}|${Math.round(v.x / 4)}|${Math.round(v.y / 4)}` : '');
    if (pk(preview) !== pk(this.preview)) { this.preview = preview; g.hud(); }
  }
}
