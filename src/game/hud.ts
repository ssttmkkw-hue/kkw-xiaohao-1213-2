import {
  checkChance, checkModifier, currentUnit, effectiveStats, evalCondition, objectInteractions,
  type AbilityDef, type Id, type StatusInstance, type UnitState,
} from '../engine';
import type { AbilityButton, ChoiceView, DialogueView, HeroCard, HudModel, InspectCard, InteractionPrompt, ItemCard, StatusChip, SummaryView, TurnToken } from '../ui/api';
import { portraitOf } from './portrait';
import type { Game } from './game';

/** the objective list stays short: everything still to do, plus the two most recent things done */
function shortObjectives<T extends { done: boolean }>(all: T[]): T[] {
  const recent = new Set(all.filter((o) => o.done).slice(-2));
  return all.filter((o) => !o.done || recent.has(o)).map((o) => ({ ...o }));
}
const STAT_NAME: Record<string, string> = { might: 'Might', magic: 'Magic', finesse: 'Finesse', spirit: 'Spirit', arcana: 'Arcana', none: '' };
const PASSIVE_NOTES: Record<string, string> = {
  keenEyes: 'Keen Eyes — sees through light cover',
  skitter: 'Skitter — slips away after striking',
  reassemble: 'Reassemble — rises once unless felled by radiant light',
  runicWard: 'Runic Ward — each burning pylon reduces damage taken',
  phases: 'Changes tactics as it weakens',
};

function chips(g: Game, list: StatusInstance[]): StatusChip[] {
  return list.map((s) => { const d = g.content.statuses[s.id]; return { id: s.id, name: d?.name ?? s.id, icon: d?.icon ?? s.id, description: d?.description ?? '', duration: s.duration, good: d?.kind === 'buff' }; });
}
export function abilityDetails(g: Game, ab: AbilityDef): string[] {
  const out: string[] = [];
  if (ab.damage) out.push(`${ab.damage.dice}${ab.damage.stat !== 'none' ? ` + ${STAT_NAME[ab.damage.stat]}` : ''}${ab.damage.bonus ? ` + ${ab.damage.bonus}` : ''} ${ab.damage.type} damage`);
  if (ab.heal) out.push(`Restores ${ab.heal.dice}${ab.heal.stat !== 'none' ? ` + ${STAT_NAME[ab.heal.stat]}` : ''}${ab.heal.bonus ? ` + ${ab.heal.bonus}` : ''} health`);
  out.push(ab.targeting === 'self' ? 'Self' : ab.range <= 1 ? 'Melee' : `Range ${ab.range}`);
  if (ab.area) out.push(ab.area.shape === 'burst' ? `Burst radius ${ab.area.radius}` : ab.area.shape === 'line' ? 'Pierces in a line' : `Around self, radius ${ab.area.radius}`);
  if (ab.extraTargets) out.push(`Strikes up to ${ab.extraTargets + 1} targets`);
  for (const e of ab.effects) {
    if (e.type === 'status') out.push(`${e.to === 'self' ? 'Grants' : 'Applies'} ${g.content.statuses[e.status]?.name ?? e.status} (${e.duration})${e.on === 'hit' ? ' on hit' : ''}`);
    else if (e.type === 'knockback') out.push(`Knocks back ${e.distance}`);
    else if (e.type === 'zone') out.push(e.zone === 'frost' ? `Leaves frozen ground (${e.duration})` : 'Marks the ground — erupts next round');
    else if (e.type === 'dash') out.push('Charges to the target');
    else if (e.type === 'shift') out.push('Moves without provoking');
    else if (e.type === 'cleanse') out.push('Cleanses harmful effects');
  }
  if (ab.roll === 'attack') out.push('Attack roll: d20 + Accuracy vs Defence'); 
  if (ab.cooldown) out.push(`Recharge ${ab.cooldown}`);
  return out;
}

function heroCard(g: Game, u: UnitState, activeId: Id | undefined, leader: Id): HeroCard {
  const def = g.content.units[u.defId], eff = effectiveStats(g.content, g.state, u.id), combat = !!g.state.combat;
  const mine = combat && activeId === u.id && u.controller === 'player' && g.playerTurn;
  const abilities: AbilityButton[] = def.abilities.map((id, i) => {
    const ab = g.content.abilities[id], cd = u.cooldowns[id] ?? 0;
    let reason: string | undefined;
    if (!combat) reason = 'Abilities are used in battle'; else if (u.downed) reason = 'Down'; else if (!mine) reason = activeId === u.id ? 'Waiting…' : 'Not this hero\'s turn';
    else if (cd > 0) reason = `Recharging (${cd})`; else if (u.ap < ab.apCost) reason = 'Not enough action points';
    return { id, name: ab.name, icon: ab.icon, description: ab.description, apCost: ab.apCost, cooldown: ab.cooldown, cooldownLeft: cd, range: ab.range, targeting: ab.targeting, details: abilityDetails(g, ab), usable: !reason, reason, armed: mine && g.armed?.kind === 'ability' && g.armed.id === id, hotkey: String(i + 1) };
  });
  return {
    id: u.id, name: def.name, title: def.title, role: def.role, portrait: portraitOf(g.stage, def.model),
    hp: g.presenter.shownHp.get(u.id) ?? u.hp, maxHp: u.stats.maxHp, ap: u.ap, maxAp: 2, movesLeft: u.movesLeft, move: eff.move, armor: eff.armor,
    stats: { might: eff.might, magic: eff.magic, finesse: eff.finesse, spirit: eff.spirit, accuracy: eff.accuracy },
    statuses: chips(g, u.statuses), downed: u.downed, active: combat && activeId === u.id, selected: leader === u.id,
    controller: u.controller, order: u.order, personality: def.personality ?? '', lore: def.lore ?? '', abilities,
  };
}

function inspectCard(g: Game, id: Id): InspectCard | null {
  const u = g.state.units[id]; if (!u) return null;
  const def = g.content.units[u.defId], eff = effectiveStats(g.content, g.state, id), notes: string[] = [];
  for (const [t, m] of Object.entries(def.resist ?? {})) if (m !== undefined && m !== 1) notes.push(m < 1 ? `Resists ${t}` : `Vulnerable to ${t}`);
  for (const p of def.passives ?? []) if (PASSIVE_NOTES[p]) notes.push(PASSIVE_NOTES[p]);
  return {
    id, name: def.name, title: def.title, role: def.role, team: u.team, portrait: portraitOf(g.stage, def.model),
    hp: g.presenter.shownHp.get(id) ?? u.hp, maxHp: u.stats.maxHp, armor: eff.armor, move: eff.move, statuses: chips(g, u.statuses), lore: def.lore ?? '', notes,
    abilities: def.abilities.map((a) => g.content.abilities[a]).filter(Boolean).map((a) => ({ name: a.name, icon: a.icon, description: a.description })),
  };
}

export function buildHud(g: Game): HudModel {
  const s = g.state, cu = s.combat ? currentUnit(s) : undefined, leader = g.leaderId(), playerTurn = g.playerTurn;
  const board = g.boardDef(), ch = g.content.scenario.chapters.find((c) => c.id === s.chapter);
  const party = s.party.map((id) => s.units[id]).filter(Boolean).map((u) => heroCard(g, u, cu?.id, leader));
  const turnOrder: TurnToken[] = s.combat ? [...s.combat.order.slice(s.combat.turnIndex), ...s.combat.order.slice(0, s.combat.turnIndex)].map((id) => s.units[id]).filter(Boolean).map((u) => {
    const d = g.content.units[u.defId];
    return { id: u.id, name: d.name, portrait: portraitOf(g.stage, d.model), team: u.team, active: u.id === cu?.id, downed: u.downed, hpFrac: (g.presenter.shownHp.get(u.id) ?? u.hp) / Math.max(1, u.stats.maxHp) };
  }) : [];
  const me = s.units[leader];
  const inventory: ItemCard[] = s.inventory.map(({ item, qty }) => {
    const it = g.content.items[item]; let reason: string | undefined;
    if (!it?.use) reason = it?.kind === 'quest' ? 'A story item' : it?.kind === 'equipment' || it?.kind === 'charm' ? 'Always in effect' : undefined;
    else if (!playerTurn) reason = 'Not now'; else if (s.combat && me && me.ap < it.use.apCost) reason = 'Not enough action points';
    return { id: item, name: it?.name ?? item, description: it?.description ?? '', icon: it?.icon ?? 'potion', qty, kind: it?.kind ?? 'quest', rarity: it?.rarity ?? 'common', usable: !!it?.use && !reason, reason, armed: g.armed?.kind === 'item' && g.armed.id === item };
  });

  let interaction: InteractionPrompt | null = null;
  if (g.prompt && g.board && !g.busy) {
    const o = g.board.objects.get(g.prompt.objectId), list = objectInteractions(g.content, s, g.prompt.objectId, leader);
    if (o && list.length) {
      const p = g.rig.project(o.anchor.clone().setY(o.anchor.y + 0.5));
      interaction = { objectId: g.prompt.objectId, name: g.objectName(g.prompt.objectId), x: p.x, y: p.y, options: list.map((i) => ({ id: i.id, label: i.label, check: i.check ? { stat: STAT_NAME[i.check.stat] ?? i.check.stat, dc: i.check.dc, chance: Math.round(checkChance(checkModifier(g.content, s, leader, i.check.stat), i.check.dc) * 100) } : undefined })) };
    }
  }
  let dialogue: DialogueView | null = null;
  if (s.mode === 'dialogue' && s.dialogue && !g.holdDialogue) {
    const d = g.content.scenario.dialogues.find((x) => x.id === s.dialogue!.id), line = d?.lines[s.dialogue.line];
    if (d && line) { const sp = g.speaker(line.speaker); dialogue = { speaker: sp.name, title: sp.title, portrait: sp.model ? portraitOf(g.stage, sp.model) : '', team: sp.team, text: line.text, mood: line.mood, index: s.dialogue.line, count: d.lines.length }; }
  }
  let choice: ChoiceView | null = null;
  if (s.mode === 'choice' && s.choice && !g.busy && !g.holdDialogue) {
    const sp = s.choice.speaker ? g.speaker(s.choice.speaker) : null, standing = s.party.filter((id) => s.units[id] && !s.units[id].downed);
    choice = { prompt: s.choice.prompt, speaker: sp?.name, portrait: sp?.model ? portraitOf(g.stage, sp.model) : undefined, options: s.choice.options.map((o) => {
      let check: ChoiceView['options'][number]['check'];
      if (o.check) { const mod = Math.max(...standing.map((id) => checkModifier(g.content, s, id, o.check!.stat)), 0); check = { stat: STAT_NAME[o.check.stat] ?? o.check.stat, dc: o.check.dc, modifier: mod, chance: Math.round(checkChance(mod, o.check.dc) * 100) }; }
      return { label: o.label, hint: o.hint, check, enabled: evalCondition(g.content, s, o.when) };
    }) };
  }

  let hint = '';
  if (g.diceAwait) hint = 'Drag the dice and let go — or press Space to roll';
  else if (g.busy) hint = '';
  else if (s.mode === 'dialogue' && !g.holdDialogue) hint = 'Click or press Space to continue';
  else if (s.mode === 'choice') hint = 'Choose how the party responds';
  else if (g.armed?.kind === 'ability') hint = `Choose a target for ${g.content.abilities[g.armed.id]?.name} — right-click or Esc to cancel`;
  else if (g.armed?.kind === 'item') hint = `Choose who receives ${g.content.items[g.armed.id]?.name} — right-click or Esc to cancel`;
  else if (s.mode === 'combat' && playerTurn && me) hint = me.ap === 0 && me.movesLeft === 0 ? `${g.content.units[me.defId].name} has nothing left — press Enter to end the turn` : `${g.content.units[me.defId].name}'s turn — click a blue tile to move, pick an ability, Enter to end the turn`;
  else if (s.mode === 'explore') hint = 'Click the board to lead the party · click people and objects to interact';

  return {
    mode: s.mode, boardName: board.name, chapter: s.chapter, chapterTitle: ch?.title ?? '', round: s.combat?.round ?? 0,
    busy: g.busy, playerTurn, controlMode: s.controlMode, playerHeroId: s.playerHeroId, party, turnOrder,
    selectedId: leader, inspect: g.inspectId ? inspectCard(g, g.inspectId) : null,
    objectives: shortObjectives(s.objectives), inventory, log: s.log.slice(-80).filter((l) => (l.ev ?? 0) < g.shownSeq).map((l) => ({ seq: l.seq, kind: l.kind, text: l.text })),
    hint, canEndTurn: s.mode === 'combat' && playerTurn, preview: g.busy ? null : g.input.preview, interaction, dialogue, choice, dice: g.diceView,
    cameraMode: g.rig.mode, rollHistory: g.rollHistory,
  };
}

const EPILOGUE: Record<string, { title: string; lines: string[] }> = {
  calmed: { title: 'The Lantern Returns', lines: [
    'The Last Keeper knelt, its long watch ended by a word instead of a blade.',
    'With the binding undone in peace, the Forgotten Lantern woke gently — and its light followed the party home through the Whisperwood.',
    'In Lanternbrook the festival lamps were lit one by one, and no one could remember a night so bright.',
  ] },
  destroyed: { title: 'The Lantern Returns', lines: [
    'The Stonebound Sentinel fell at last, its runes guttering out across the crypt floor.',
    'The party carried the Forgotten Lantern up into the evening, its old flame steady in their hands.',
    'In Lanternbrook the festival lamps were lit one by one — though some wondered what the Keeper had been guarding against.',
  ] },
  defeat: { title: 'The Light Falters', lines: ['The crypt keeps its secret a little longer. But lanterns can be relit.'] },
};
const fmtTime = (sec: number) => { const m = Math.floor(sec / 60), s = Math.floor(sec % 60); return `${m}:${String(s).padStart(2, '0')}`; };

export function buildSummary(g: Game, outcome: string): SummaryView {
  const s = g.state, st = s.stats, e = EPILOGUE[outcome] ?? EPILOGUE.destroyed;
  const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
  const heroDmg = s.party.reduce((a, id) => a + (st.damageDealt[id] ?? 0), 0);
  const totalSecrets = new Set((JSON.stringify(g.content).match(/"type":"secret","id":"[^"]+"/g) ?? [])).size;
  return {
    outcome: outcome === 'calmed' ? 'The Warden at Rest' : outcome === 'defeat' ? 'Defeat' : 'A Hard-Won Victory', title: e.title, epilogue: e.lines,
    stats: [
      { label: 'Dice rolled', value: String(st.rolls) }, { label: 'Critical hits', value: String(st.crits) }, { label: 'Fumbles', value: String(st.fumbles) },
      { label: 'Turns taken', value: String(st.turns) }, { label: 'Checks passed', value: `${st.checksPassed} / ${st.checksPassed + st.checksFailed}` },
      { label: 'Damage dealt', value: String(heroDmg) }, { label: 'Healing done', value: String(sum(st.healingDone)) }, { label: 'Heroes downed', value: String(st.timesDowned) },
    ],
    heroes: s.party.map((id) => { const d = g.content.units[s.units[id]?.defId ?? id]; return { name: d.name, portrait: portraitOf(g.stage, d.model), lines: [`${st.damageDealt[id] ?? 0} damage dealt`, `${st.kills[id] ?? 0} ${(st.kills[id] ?? 0) === 1 ? 'foe' : 'foes'} felled`, `${st.healingDone[id] ?? 0} healing`, `${st.damageTaken[id] ?? 0} damage taken`] }; }),
    decisions: s.decisions.map((d) => d.text), secrets: { found: s.secrets.map((x) => x.text), total: Math.max(totalSecrets, s.secrets.length) },
    playTime: fmtTime(g.playSeconds),
  };
}
