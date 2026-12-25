import type { AbilityDef, Id } from '../engine/types';

const list: AbilityDef[] = [
  // ───────── Dawnshield Knight ─────────
  {
    id: 'sword_strike', name: 'Sword Strike', icon: 'sword',
    description: 'A measured blow with the dawn-forged blade.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 1, needsLos: true, roll: 'attack',
    damage: { dice: '1d8', stat: 'might', type: 'slash' }, effects: [], anim: 'slash', tags: ['melee'],
  },
  {
    id: 'shield_bash', name: 'Shield Bash', icon: 'shield-bash',
    description: 'Hurl the foe back 2 tiles. Colliding foes take extra damage. Chilled foes shatter — Stunned.',
    apCost: 1, cooldown: 2, targeting: 'enemy', range: 1, needsLos: true, roll: 'attack',
    damage: { dice: '1d4', stat: 'might', type: 'crush' },
    effects: [{ type: 'knockback', distance: 2, collideDice: '1d6' }], anim: 'bash', tags: ['melee', 'shatter'],
  },
  {
    id: 'guardian_stance', name: 'Guardian Stance', icon: 'guard',
    description: '+3 Armor until your next turn, and you intercept attacks aimed at adjacent allies.',
    apCost: 1, cooldown: 3, targeting: 'self', range: 0, needsLos: false, roll: 'none',
    effects: [{ type: 'status', status: 'guarding', duration: 1, on: 'always', to: 'self' }], anim: 'guard', tags: ['defense'],
  },
  {
    id: 'heroic_charge', name: 'Heroic Charge', icon: 'charge',
    description: 'Rush up to 5 tiles in a straight line and strike. The foe is driven back 1 tile and Marked.',
    apCost: 2, cooldown: 3, targeting: 'enemy', range: 5, needsLos: true, roll: 'attack',
    damage: { dice: '1d10', stat: 'might', bonus: 1, type: 'slash' },
    effects: [{ type: 'dash' }, { type: 'knockback', distance: 1, collideDice: '1d6' },
      { type: 'status', status: 'marked', duration: 2, on: 'hit', to: 'target' }], anim: 'charge', tags: ['melee', 'movement'],
  },
  // ───────── Astral Mage ─────────
  {
    id: 'arcane_bolt', name: 'Arcane Bolt', icon: 'bolt',
    description: 'A lance of starlight. Never misses a Marked target.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 6, needsLos: true, roll: 'attack',
    damage: { dice: '1d8', stat: 'magic', type: 'arcane' }, effects: [], anim: 'bolt', tags: ['ranged', 'spell', 'sureMarked'],
  },
  {
    id: 'fireburst', name: 'Fireburst', icon: 'fire',
    description: 'A blossom of flame in a 3×3 area. Sets foes Burning. Half damage on a miss. Melts frost.',
    apCost: 2, cooldown: 2, targeting: 'tile', range: 5, needsLos: true, area: { shape: 'burst', radius: 1 }, roll: 'attack',
    damage: { dice: '1d6', stat: 'magic', type: 'fire' },
    effects: [{ type: 'status', status: 'burning', duration: 2, potency: 2, on: 'hit', to: 'target' }], anim: 'fireburst', tags: ['ranged', 'spell', 'area', 'halfOnMiss'],
  },
  {
    id: 'frost_field', name: 'Frost Field', icon: 'frost',
    description: 'Rime spreads over a 3×3 area for 2 rounds. Foes inside are Chilled (half movement).',
    apCost: 1, cooldown: 3, targeting: 'tile', range: 5, needsLos: true, area: { shape: 'burst', radius: 1 }, roll: 'none',
    damage: { dice: '1d4', stat: 'none', type: 'frost' },
    effects: [{ type: 'zone', zone: 'frost', duration: 2 }, { type: 'status', status: 'chilled', duration: 2, on: 'always', to: 'target' }],
    anim: 'frost', tags: ['ranged', 'spell', 'area', 'control'],
  },
  {
    id: 'arcane_barrier', name: 'Arcane Barrier', icon: 'barrier',
    description: 'Wrap an ally in a lattice of light that absorbs 8 damage.',
    apCost: 1, cooldown: 3, targeting: 'ally', range: 5, needsLos: true, roll: 'none',
    effects: [{ type: 'status', status: 'shielded', duration: 3, potency: 8, on: 'always', to: 'target' }], anim: 'barrier', tags: ['spell', 'support'],
  },
  // ───────── Windtrail Ranger ─────────
  {
    id: 'precision_shot', name: 'Precision Shot', icon: 'arrow',
    description: 'A careful shot that Marks the target: allies gain +3 to hit and +2 damage against it.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 7, needsLos: true, roll: 'attack',
    damage: { dice: '1d8', stat: 'finesse', type: 'pierce' },
    effects: [{ type: 'status', status: 'marked', duration: 2, on: 'hit', to: 'target' }], anim: 'shot', tags: ['ranged'],
  },
  {
    id: 'piercing_arrow', name: 'Piercing Arrow', icon: 'pierce',
    description: 'A heavy shaft that flies through every foe in a line of 7 tiles.',
    apCost: 2, cooldown: 2, targeting: 'tile', range: 7, needsLos: false, area: { shape: 'line', radius: 7 }, roll: 'attack',
    damage: { dice: '1d10', stat: 'finesse', type: 'pierce' }, effects: [], anim: 'pierce', tags: ['ranged', 'area'],
  },
  {
    id: 'evasive_step', name: 'Evasive Step', icon: 'step',
    description: 'Slip up to 3 tiles for free and become Evasive (−4 to be hit) until your next turn.',
    apCost: 1, cooldown: 2, targeting: 'tile', range: 3, needsLos: false, roll: 'none',
    effects: [{ type: 'shift' }, { type: 'status', status: 'evasive', duration: 1, on: 'always', to: 'self' }], anim: 'step', tags: ['movement', 'defense'],
  },
  {
    id: 'multi_shot', name: 'Multi-shot', icon: 'multishot',
    description: 'Loose three arrows at up to three foes within range.',
    apCost: 2, cooldown: 3, targeting: 'enemy', range: 6, needsLos: true, roll: 'attack', extraTargets: 2,
    damage: { dice: '1d6', stat: 'finesse', type: 'pierce' }, effects: [], anim: 'multishot', tags: ['ranged'],
  },
  // ───────── Moonlight Cleric ─────────
  {
    id: 'healing_light', name: 'Healing Light', icon: 'heal',
    description: 'Moonlight knits wounds. Raises a downed ally.',
    apCost: 1, cooldown: 0, targeting: 'ally', range: 5, needsLos: true, roll: 'none',
    heal: { dice: '1d8', stat: 'spirit' }, effects: [], anim: 'heal', tags: ['support', 'heal', 'revive'],
  },
  {
    id: 'protective_blessing', name: 'Protective Blessing', icon: 'bless',
    description: 'An ally is Blessed for 3 rounds: +2 to all rolls and +1 Armor.',
    apCost: 1, cooldown: 2, targeting: 'ally', range: 5, needsLos: true, roll: 'none',
    effects: [{ type: 'status', status: 'blessed', duration: 3, on: 'always', to: 'target' }], anim: 'bless', tags: ['support'],
  },
  {
    id: 'radiant_strike', name: 'Radiant Strike', icon: 'radiant',
    description: 'A falling ray of moonfire. Sears the undead, and mends the most wounded ally for 2.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 5, needsLos: true, roll: 'attack',
    damage: { dice: '1d6', stat: 'magic', type: 'radiant' },
    effects: [{ type: 'healLowestAlly', amount: 2 }], anim: 'radiant', tags: ['ranged', 'spell'],
  },
  {
    id: 'restorative_field', name: 'Restorative Field', icon: 'restore',
    description: 'A ring of calm 2 tiles wide: allies heal and are cleansed of Burning, Chilled and Slowed.',
    apCost: 2, cooldown: 4, targeting: 'self', range: 0, needsLos: false, area: { shape: 'self', radius: 2 }, roll: 'none',
    heal: { dice: '1d6', stat: 'spirit' },
    effects: [{ type: 'cleanse', statuses: ['burning', 'chilled', 'slowed'] }], anim: 'restore', tags: ['support', 'heal', 'area'],
  },
  // ───────── Enemies ─────────
  {
    id: 'gob_stab', name: 'Rusty Shiv', icon: 'dagger', description: 'A darting stab, then a scamper away.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 1, needsLos: true, roll: 'attack',
    damage: { dice: '1d6', stat: 'might', type: 'pierce' }, effects: [{ type: 'retreat', distance: 2 }], anim: 'stab', tags: ['melee'],
  },
  {
    id: 'gob_javelin', name: 'Bone Javelin', icon: 'javelin', description: 'A crude thrown spear.',
    apCost: 1, cooldown: 1, targeting: 'enemy', range: 4, needsLos: true, roll: 'attack',
    damage: { dice: '1d6', stat: 'none', bonus: 1, type: 'pierce' }, effects: [], anim: 'throw', tags: ['ranged'],
  },
  {
    id: 'chief_cleave', name: 'Notched Cleaver', icon: 'axe', description: 'A heavy, greedy chop.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 1, needsLos: true, roll: 'attack',
    damage: { dice: '1d8', stat: 'might', type: 'slash' }, effects: [], anim: 'cleave', tags: ['melee'],
  },
  {
    id: 'chief_warcry', name: 'Sigil-Snatcher\'s Howl', icon: 'howl', description: 'Goblins within 3 tiles are Blessed.',
    apCost: 1, cooldown: 4, targeting: 'self', range: 0, needsLos: false, area: { shape: 'self', radius: 3 }, roll: 'none',
    effects: [{ type: 'status', status: 'blessed', duration: 2, on: 'always', to: 'target' }], anim: 'howl', tags: ['support', 'buffAllies'],
  },
  {
    id: 'skel_cleave', name: 'Grave Blade', icon: 'sword', description: 'An ancient blade, swung without mercy.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 1, needsLos: true, roll: 'attack',
    damage: { dice: '1d8', stat: 'might', type: 'slash' }, effects: [], anim: 'slash', tags: ['melee'],
  },
  {
    id: 'skel_ward', name: 'Shield of the Vigil', icon: 'guard', description: 'Raises its shield: +3 Armor until its next turn.',
    apCost: 1, cooldown: 3, targeting: 'self', range: 0, needsLos: false, roll: 'none',
    effects: [{ type: 'status', status: 'guarding', duration: 1, on: 'always', to: 'self' }], anim: 'guard', tags: ['defense'],
  },
  {
    id: 'spirit_thorns', name: 'Thorn Volley', icon: 'thorn', description: 'Splinters of living wood. The target is Slowed by grasping roots.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 5, needsLos: true, roll: 'attack',
    damage: { dice: '1d6', stat: 'magic', type: 'nature' },
    effects: [{ type: 'status', status: 'slowed', duration: 1, on: 'hit', to: 'target' }], anim: 'thorns', tags: ['ranged', 'spell'],
  },
  {
    id: 'spirit_rootstep', name: 'Rootstep', icon: 'step', description: 'Sinks into the soil and rises elsewhere.',
    apCost: 1, cooldown: 2, targeting: 'tile', range: 5, needsLos: false, roll: 'none',
    effects: [{ type: 'shift' }], anim: 'rootstep', tags: ['movement', 'teleport'],
  },
  {
    id: 'sent_slam', name: 'Granite Slam', icon: 'fist', description: 'A crushing blow that hurls the target back.',
    apCost: 1, cooldown: 0, targeting: 'enemy', range: 1, needsLos: true, roll: 'attack',
    damage: { dice: '2d10', stat: 'might', type: 'crush' }, effects: [{ type: 'knockback', distance: 1, collideDice: '1d6' }], anim: 'slam', tags: ['melee'],
  },
  {
    id: 'sent_lance', name: 'Rune Lance', icon: 'beam', description: 'A beam of lantern-light from the core.',
    apCost: 1, cooldown: 1, targeting: 'enemy', range: 6, needsLos: true, roll: 'attack',
    damage: { dice: '2d8', stat: 'magic', type: 'arcane' }, effects: [], anim: 'lance', tags: ['ranged', 'spell'],
  },
  {
    id: 'sent_tremor', name: 'Tremor Runes', icon: 'quake',
    description: 'Runes flare beneath the heroes. At the start of the Sentinel\'s next turn they erupt — move away! Afterwards its core is Exposed.',
    apCost: 1, cooldown: 2, targeting: 'self', range: 0, needsLos: false, roll: 'none',
    effects: [{ type: 'telegraph', pattern: 'cross', radius: 1, count: 2, dice: '2d10', bonus: 2, status: 'slowed' }], anim: 'tremor', tags: ['area', 'telegraph'],
  },
  {
    id: 'sent_stoneward', name: 'Stoneward', icon: 'guard', description: 'Plates of stone lock together: gains a 10 point shield.',
    apCost: 1, cooldown: 5, targeting: 'self', range: 0, needsLos: false, roll: 'none',
    effects: [{ type: 'status', status: 'shielded', duration: 3, potency: 10, on: 'always', to: 'self' }], anim: 'stoneward', tags: ['defense'],
  },
];

export const ABILITIES: Record<Id, AbilityDef> = Object.fromEntries(list.map((a) => [a.id, a]));
