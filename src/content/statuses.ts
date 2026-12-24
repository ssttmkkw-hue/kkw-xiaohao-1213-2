import type { StatusDef, StatusId } from '../engine/types';

export const STATUSES: Record<StatusId, StatusDef> = {
  burning: { id: 'burning', name: 'Burning', icon: 'fire', kind: 'debuff', cancels: ['chilled'],
    description: 'Takes fire damage at the start of each turn. Doused by frost.' },
  chilled: { id: 'chilled', name: 'Chilled', icon: 'frost', kind: 'debuff', cancels: ['burning'],
    description: 'Half movement. A Shield Bash or collision shatters the ice: Stunned.' },
  slowed: { id: 'slowed', name: 'Slowed', icon: 'root', kind: 'debuff',
    description: 'Movement reduced by 2.' },
  stunned: { id: 'stunned', name: 'Stunned', icon: 'stun', kind: 'debuff',
    description: 'Loses its next turn.' },
  shielded: { id: 'shielded', name: 'Shielded', icon: 'barrier', kind: 'buff',
    description: 'A barrier absorbs incoming damage.' },
  blessed: { id: 'blessed', name: 'Blessed', icon: 'bless', kind: 'buff',
    description: '+2 to attack rolls and checks, +1 Armor.' },
  marked: { id: 'marked', name: 'Marked', icon: 'mark', kind: 'debuff',
    description: 'Attackers gain +3 to hit and +2 damage. Arcane Bolt cannot miss.' },
  guarding: { id: 'guarding', name: 'Guarding', icon: 'guard', kind: 'buff',
    description: '+3 Armor. Intercepts attacks aimed at adjacent allies.' },
  evasive: { id: 'evasive', name: 'Evasive', icon: 'step', kind: 'buff',
    description: 'Attackers suffer −4 to hit.' },
  exposed: { id: 'exposed', name: 'Core Exposed', icon: 'core', kind: 'debuff',
    description: 'The rune-core is open: +3 to hit, critical hits on 17+, wards ignored.' },
};
