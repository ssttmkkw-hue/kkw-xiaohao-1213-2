import type { BoardDef } from '../../engine/types';
import { LEGEND } from './legend';

/** Board B — Whisperwood Forest. Exploration, one real decision, and the goblin ambush. */
export const FOREST: BoardDef = {
  id: 'forest', name: 'Whisperwood', subtitle: 'Where the old road forgets itself', theme: 'forest',
  width: 20, height: 16,
  tiles: [
    'TTTT####__####TTTTTT',
    'TTT.#r______r#..TTTT',
    'TT..o.______...o.TTT',
    'T.....r,^^,.....T..T',
    'T.g.T..,,..o..TT.g.T',
    '..g....,,.......T.TT',
    'T..T.r.,,..r........',
    '..T.....,,....o..T.T',
    'WWWWWWW~~~..........',
    '.......~~~WWW=WWWWWW',
    '..T.....,,...,...o.T',
    '.T.......,,..,,.....',
    'T........,,....,...T',
    'TT.r.T...,,..T....TT',
    'TTT......,,.....TTTT',
    'TTTT.T..,,..T.TTTTTT',
  ],
  elevation: [
    '00002222222222000000',
    '00002222222222000000',
    '00002222222220000000',
    '00000000110000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000111100',
    '00000000000000111110',
    '00000000000000011110',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
  ],
  legend: LEGEND,
  regions: [
    { id: 'glade', name: 'The Hushed Glade', rects: [{ x: 0, y: 3, w: 4, h: 4 }], hidden: true },
    { id: 'hollow', name: 'The Mossy Hollow', rects: [{ x: 16, y: 2, w: 4, h: 4 }], hidden: true },
  ],
  spawns: { start: [{ x: 9, y: 14 }, { x: 10, y: 14 }, { x: 9, y: 13 }, { x: 10, y: 13 }] },
  atmosphere: 'forest_dusk',
  objects: [
    { id: 'f_tent', kind: 'tent', name: 'Collapsed Tent', pos: { x: 3, y: 10 }, state: 'idle' },
    {
      id: 'f_campfire', kind: 'campfire', name: 'Abandoned Campfire', pos: { x: 4, y: 11 }, state: 'cold',
      interactions: [
        {
          id: 'search', label: 'Search the abandoned camp', when: { notFlag: 'campSearched' },
          check: { stat: 'finesse', dc: 10, label: 'Read the tracks around the camp' },
          effects: [{ type: 'setFlag', flag: 'campSearched', value: true }, { type: 'giveItem', item: 'scout_journal' }, { type: 'giveItem', item: 'healing_potion' }, { type: 'dialogue', id: 'camp_found' }],
          failEffects: [{ type: 'setFlag', flag: 'campSearched', value: true }, { type: 'giveItem', item: 'scout_journal' }, { type: 'narrate', text: 'A journal, half-burnt, left in the ashes. If there was more to find, the rain found it first.' }],
        },
        {
          id: 'rest', label: 'Rekindle the fire and rest', hint: 'Restores the whole party', when: { all: [{ object: 'f_campfire', state: 'cold' }, { inCombat: false }] },
          effects: [{ type: 'setObject', object: 'f_campfire', state: 'lit' }, { type: 'heal', who: 'party', amount: 'full', revive: true }, { type: 'narrate', text: 'The fire takes. For a little while the Whisperwood is only a wood, and the party is only tired.' }],
        },
      ],
    },
    {
      id: 'f_statue', kind: 'statue', name: 'Broken Warden Statue', pos: { x: 16, y: 11 }, state: 'broken', facing: 1,
      interactions: [
        {
          id: 'study', label: 'Study the inscription', when: { notFlag: 'statueStudied' },
          check: { stat: 'arcana', dc: 11, label: 'Decipher the Warden-script' },
          effects: [{ type: 'setFlag', flag: 'statueStudied', value: true }, { type: 'setFlag', flag: 'knowsPylons', value: true }, { type: 'dialogue', id: 'statue_lore' }],
          failEffects: [{ type: 'setFlag', flag: 'statueStudied', value: true }, { type: 'narrate', text: 'The script is worn to a suggestion. "…three… keep the keeper…" and nothing more.' }],
        },
        {
          id: 'restore', label: 'Lift the fallen lantern-arm back into place', when: { object: 'f_statue', state: 'broken' },
          check: { stat: 'might', dc: 12, label: 'Raise the stone arm' },
          effects: [{ type: 'setObject', object: 'f_statue', state: 'restored' }, { type: 'reveal', region: 'hollow' }, { type: 'secret', id: 'statue', text: 'Restored the Warden statue in the Whisperwood.' }, { type: 'narrate', text: 'Stone meets stone. The Warden\'s lantern kindles a soft gold — and to the north, the mist draws aside like a curtain.' }],
          failEffects: [{ type: 'damage', who: 'actor', amount: 2, damageType: 'crush' }, { type: 'narrate', text: 'The arm slips and bites. It is heavier than it looks — but it did move.' }],
        },
      ],
    },
    { id: 'f_trace', kind: 'trace', name: 'Rime-Frosted Footprints', pos: { x: 7, y: 6 }, state: 'idle', blocksWhen: 'never',
      interactions: [{ id: 'examine', label: 'Examine the frozen tracks', effects: [{ type: 'narrate', text: 'Small, clawed, and in a hurry — each print rimmed in frost that refuses to melt. Whatever they carried was leaking cold light.' }] }] },
    {
      id: 'f_spirit', kind: 'spirit', name: 'A Frightened Spirit', pos: { x: 1, y: 4 }, state: 'afraid', facing: 3,
      interactions: [
        { id: 'approach', label: 'Approach the spirit', when: { all: [{ object: 'f_spirit', state: 'afraid' }, { inCombat: false }] }, effects: [{ type: 'dialogue', id: 'spirit_meet' }] },
        { id: 'greet', label: 'Greet the spirit', when: { object: 'f_spirit', state: 'calm' }, effects: [{ type: 'narrate', text: 'It chimes like wet glass and leans, very slightly, against your boot.' }] },
      ],
    },
    {
      id: 'f_chest', kind: 'chest', name: 'Moss-Grown Coffer', pos: { x: 18, y: 4 }, state: 'closed', facing: 1,
      interactions: [
        { id: 'open', label: 'Open the coffer', when: { object: 'f_chest', state: 'closed' },
          effects: [{ type: 'setObject', object: 'f_chest', state: 'open' }, { type: 'giveItem', item: 'fire_scroll' }, { type: 'giveItem', item: 'healing_potion' }, { type: 'secret', id: 'hollow', text: 'Found the Warden\'s coffer in the Mossy Hollow.' }] },
      ],
    },
    {
      id: 'f_gate', kind: 'gate', name: 'The Door Under the Hill', pos: { x: 8, y: 0 }, size: { w: 2, h: 1 }, state: 'locked', blocksWhen: ['locked'], blocksSightWhen: ['locked'],
      interactions: [
        { id: 'inspect', label: 'Inspect the sealed door', when: { all: [{ object: 'f_gate', state: 'locked' }, { notFlag: 'hasSigil' }] },
          effects: [{ type: 'narrate', text: 'Grey stone, older than the trees. At its centre is a socket the size of a palm: a flame within a ring.' }] },
        { id: 'unlock', label: 'Set the Lantern Sigil into the door', when: { all: [{ object: 'f_gate', state: 'locked' }, { hasItem: 'lantern_sigil' }, { inCombat: false }] },
          effects: [{ type: 'setObject', object: 'f_gate', state: 'open' }, { type: 'objective', id: 'find_door', done: true }, { type: 'objective', id: 'descend', text: 'Descend into the Forgotten Lantern Crypt' }, { type: 'narrate', text: 'The sigil turns by itself. Dust that has not moved in three hundred years begins to move.' }] },
      ],
    },
  ],
};
