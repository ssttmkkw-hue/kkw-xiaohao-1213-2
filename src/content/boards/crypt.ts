import type { BoardDef, Effect, InteractionDef, ObjectDef } from '../../engine/types';
import { LEGEND } from './legend';

/** Both seals must be released before the great door opens. */
const checkSeals: Effect = {
  type: 'if', when: { all: [{ flag: 'seal1' }, { flag: 'seal2' }] },
  then: [
    { type: 'setObject', object: 'c_great', state: 'open' },
    { type: 'reveal', region: 'boss' },
    { type: 'objective', id: 'seals', done: true },
    { type: 'objective', id: 'lantern', text: 'Recover the Forgotten Lantern' },
    { type: 'dialogue', id: 'boss_reveal' },
  ],
  else: [{ type: 'narrate', text: 'Deep in the walls a counterweight drops. One seal still holds the great door.' }],
};

const pylonInteractions = (id: string): InteractionDef[] => {
  const success: Effect[] = [
    { type: 'setObject', object: id, state: 'dark' },
    { type: 'damage', who: { def: 'sentinel' }, amount: 6, damageType: 'arcane' },
    { type: 'status', who: { def: 'sentinel' }, status: 'exposed', duration: 1 },
    { type: 'narrate', text: 'The pylon gutters and goes dark. The Sentinel staggers as a thread of its ward unravels.' },
  ];
  const fail: Effect[] = [
    { type: 'damage', who: 'actor', amount: 3, damageType: 'arcane' },
    { type: 'narrate', text: 'The runes lash back with a crack of cold light.' },
  ];
  const mk = (suffix: string, label: string, stat: 'arcana' | 'might' | 'finesse', dc: number, checkLabel: string): InteractionDef[] => [
    { id: `${suffix}`, label, hint: 'Weakens the Sentinel\'s ward', when: { all: [{ object: id, state: 'active' }, { notFlag: 'knowsPylons' }] }, check: { stat, dc, label: checkLabel }, apCost: 1, effects: success, failEffects: fail },
    { id: `${suffix}_k`, label, hint: 'You know the Warden-script: easier', when: { all: [{ object: id, state: 'active' }, { flag: 'knowsPylons' }] }, check: { stat, dc: dc - 3, label: checkLabel }, apCost: 1, effects: success, failEffects: fail },
  ];
  return [
    ...mk('unweave', 'Unweave the runes', 'arcana', 12, 'Unweave the pylon\'s runes'),
    ...mk('topple', 'Shoulder the pylon over', 'might', 13, 'Topple the rune-pylon'),
    ...mk('pry', 'Pry out the keystone', 'finesse', 12, 'Pry the keystone loose'),
  ];
};

const pylon = (id: string, x: number, y: number): ObjectDef => ({
  id, kind: 'pylon', name: 'Rune Pylon', pos: { x, y }, state: 'active', interactions: pylonInteractions(id),
});

/** Board C — The Forgotten Lantern Crypt. Rooms are revealed one by one, like tiles laid by a Game Master. */
export const CRYPT: BoardDef = {
  id: 'crypt', name: 'The Forgotten Lantern Crypt', subtitle: 'Three hundred years of patient dark', theme: 'crypt',
  width: 20, height: 16,
  tiles: [
    '####################',
    '#####__________#####',
    '###___P______P___###',
    '###______________###',
    '###______________###',
    '###___P______P___###',
    '#####__________#####',
    '#########__#########',
    '#____#_P____P_#____#',
    '#__________________#',
    '#____#_P____P_#____#',
    '##_######__####____#',
    '#____##______##____#',
    '#____##______##____#',
    '#____##______#######',
    '#########^^#########',
  ],
  elevation: [
    '00000000000000000000',
    '00000000111100000000',
    '00000000111100000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
    '00000000000000000000',
  ],
  legend: LEGEND,
  regions: [
    { id: 'entry', name: 'The Descent', rects: [{ x: 7, y: 12, w: 6, h: 3 }, { x: 9, y: 15, w: 2, h: 1 }, { x: 9, y: 11, w: 2, h: 1 }], hidden: false },
    { id: 'gallery', name: 'Gallery of the Vigil', rects: [{ x: 6, y: 8, w: 8, h: 3 }, { x: 5, y: 9, w: 1, h: 1 }, { x: 14, y: 9, w: 1, h: 1 }, { x: 9, y: 7, w: 2, h: 1 }], hidden: true },
    { id: 'west', name: 'Hall of Whispers', rects: [{ x: 1, y: 8, w: 4, h: 3 }, { x: 2, y: 11, w: 1, h: 1 }], hidden: true },
    { id: 'east', name: 'The Wardens\' Rest', rects: [{ x: 15, y: 8, w: 4, h: 6 }], hidden: true },
    { id: 'secret', name: 'The Reliquary', rects: [{ x: 1, y: 12, w: 4, h: 3 }], hidden: true },
    { id: 'boss', name: 'The Lantern Chamber', rects: [{ x: 3, y: 1, w: 14, h: 6 }], hidden: true },
  ],
  spawns: { start: [{ x: 9, y: 14 }, { x: 10, y: 14 }, { x: 9, y: 13 }, { x: 10, y: 13 }] },
  atmosphere: 'crypt',
  objects: [
    {
      id: 'c_door_entry', kind: 'door', name: 'Bronze Doors', pos: { x: 9, y: 11 }, size: { w: 2, h: 1 }, state: 'closed', blocksWhen: ['closed'], blocksSightWhen: ['closed'],
      interactions: [{ id: 'open', label: 'Push open the bronze doors', when: { object: 'c_door_entry', state: 'closed' },
        effects: [{ type: 'setObject', object: 'c_door_entry', state: 'open' }, { type: 'reveal', region: 'gallery' }, { type: 'dialogue', id: 'gallery_enter' }] }],
    },
    {
      id: 'c_brazier_w', kind: 'brazier', name: 'Cold Brazier', pos: { x: 6, y: 10 }, state: 'cold',
      interactions: [{ id: 'light', label: 'Light the brazier', when: { object: 'c_brazier_w', state: 'cold' },
        effects: [{ type: 'setObject', object: 'c_brazier_w', state: 'lit' }, { type: 'narrate', text: 'Firelight climbs the wall and finds a mural: robed Wardens raising a figure of stone around a single point of light.' }] }],
    },
    {
      id: 'c_brazier_e', kind: 'brazier', name: 'Cold Brazier', pos: { x: 13, y: 10 }, state: 'cold',
      interactions: [{ id: 'light', label: 'Light the brazier', when: { object: 'c_brazier_e', state: 'cold' },
        effects: [{ type: 'setObject', object: 'c_brazier_e', state: 'lit' }, { type: 'narrate', text: 'A second mural: three pillars of script, each joined by a painted thread to the stone keeper\'s heart.' }, { type: 'secret', id: 'mural', text: 'Uncovered the Wardens\' murals in the Gallery of the Vigil.' }] }],
    },
    {
      id: 'c_great', kind: 'gate', name: 'The Great Door', pos: { x: 9, y: 7 }, size: { w: 2, h: 1 }, state: 'sealed', blocksWhen: ['sealed'], blocksSightWhen: ['sealed'],
      interactions: [{ id: 'inspect', label: 'Inspect the great door', when: { object: 'c_great', state: 'sealed' },
        effects: [{ type: 'narrate', text: 'Two seals are set into the lintel, one veined with crystal, one with iron. Both are dark. The door will answer to nothing else.' }] }],
    },
    {
      id: 'c_door_west', kind: 'door', name: 'Stone Door', pos: { x: 5, y: 9 }, state: 'closed', facing: 1, blocksWhen: ['closed'], blocksSightWhen: ['closed'],
      interactions: [{ id: 'open', label: 'Open the west door', when: { object: 'c_door_west', state: 'closed' },
        effects: [{ type: 'setObject', object: 'c_door_west', state: 'open' }, { type: 'reveal', region: 'west' },
          { type: 'check', stat: 'finesse', dc: 11, label: 'Notice anything amiss', who: 'best',
            success: [{ type: 'setObject', object: 'c_trap', state: 'revealed' }, { type: 'bark', speaker: 'ranger', text: 'Stop. Third flagstone — see the seam? Dart trap.' }],
            fail: [{ type: 'narrate', text: 'The hall beyond is silent. Perhaps too tidy.' }] }] }],
    },
    {
      id: 'c_trap', kind: 'trap', name: 'Dart Trap', pos: { x: 3, y: 9 }, size: { w: 1, h: 1 }, state: 'hidden', blocksWhen: 'never',
      interactions: [{ id: 'disarm', label: 'Disarm the pressure plate', when: { object: 'c_trap', state: 'revealed' },
        check: { stat: 'finesse', dc: 10, label: 'Jam the dart mechanism' },
        effects: [{ type: 'setObject', object: 'c_trap', state: 'disarmed' }, { type: 'narrate', text: 'A wedge, a held breath, a click. The plate settles and stays settled.' }],
        failEffects: [{ type: 'setObject', object: 'c_trap', state: 'sprung' }, { type: 'damage', who: 'actor', amount: 4, damageType: 'pierce' }, { type: 'narrate', text: 'Thwip-thwip-thwip. The wall empties itself of darts.' }] }],
    },
    {
      id: 'c_crystal', kind: 'crystal', name: 'Seal of Crystal', pos: { x: 1, y: 9 }, state: 'dormant',
      interactions: [{ id: 'attune', label: 'Attune the crystal seal', when: { object: 'c_crystal', state: 'dormant' },
        check: { stat: 'arcana', dc: 11, label: 'Attune to the crystal\'s resonance' },
        effects: [{ type: 'setObject', object: 'c_crystal', state: 'active' }, { type: 'setFlag', flag: 'seal1', value: true }, checkSeals],
        failEffects: [{ type: 'damage', who: 'actor', amount: 2, damageType: 'arcane' }, { type: 'narrate', text: 'The crystal shrieks a wrong note and bites. Try again — more gently.' }] }],
    },
    {
      id: 'c_saint', kind: 'statue', name: 'Statue of a Kneeling Warden', pos: { x: 4, y: 10 }, state: 'idle', facing: 2, props: { variant: 'saint' },
      interactions: [
        { id: 'examine', label: 'Examine the kneeling statue', when: { all: [{ object: 'c_saint', state: 'idle' }, { notFlag: 'saintExamined' }] },
          effects: [{ type: 'setFlag', flag: 'saintExamined', value: true }, { type: 'narrate', text: 'Curved scratches score the floor beneath its plinth. This statue has been turned before — many times.' }] },
        { id: 'turn', label: 'Turn the statue on its plinth', when: { object: 'c_saint', state: 'idle' },
          check: { stat: 'might', dc: 10, label: 'Turn the stone Warden' },
          effects: [{ type: 'setObject', object: 'c_saint', state: 'turned' }, { type: 'setObject', object: 'c_secret', state: 'open' }, { type: 'reveal', region: 'secret' }, { type: 'secret', id: 'reliquary', text: 'Discovered the hidden Reliquary of the Lantern Wardens.' }, { type: 'bark', speaker: 'mage', text: 'A hidden reliquary! Nobody touch anything until I\'ve touched everything.' }],
          failEffects: [{ type: 'narrate', text: 'It grinds a finger-width and stops. Again, with a better grip.' }] },
      ],
    },
    { id: 'c_secret', kind: 'secretWall', name: 'Hidden Passage', pos: { x: 2, y: 11 }, state: 'closed', blocksWhen: ['closed'], blocksSightWhen: ['closed'] },
    {
      id: 'c_chest', kind: 'chest', name: 'Reliquary Chest', pos: { x: 2, y: 13 }, state: 'closed', facing: 2, props: { variant: 'ornate' },
      interactions: [{ id: 'open', label: 'Open the reliquary chest', when: { object: 'c_chest', state: 'closed' },
        effects: [{ type: 'setObject', object: 'c_chest', state: 'open' }, { type: 'giveItem', item: 'moonwater' }, { type: 'giveItem', item: 'warden_bracer' }] }],
    },
    {
      id: 'c_tablet', kind: 'book', name: 'The Wardens\' Tablet', pos: { x: 4, y: 13 }, state: 'idle',
      interactions: [{ id: 'read', label: 'Read the stone tablet', when: { notFlag: 'tabletRead' },
        effects: [{ type: 'setFlag', flag: 'tabletRead', value: true }, { type: 'setFlag', flag: 'knowsPylons', value: true }, { type: 'dialogue', id: 'tablet' }] }],
    },
    {
      id: 'c_door_east', kind: 'door', name: 'Iron-Bound Door', pos: { x: 14, y: 9 }, state: 'closed', facing: 3, blocksWhen: ['closed'], blocksSightWhen: ['closed'],
      interactions: [{ id: 'open', label: 'Open the east door', when: { object: 'c_door_east', state: 'closed' },
        effects: [{ type: 'setObject', object: 'c_door_east', state: 'open' }, { type: 'reveal', region: 'east' }, { type: 'bark', speaker: 'knight', text: 'Tombs. Stay behind me — the dead here took oaths.' }] }],
    },
    { id: 'c_sarc_a', kind: 'sarcophagus', name: 'Warden\'s Sarcophagus', pos: { x: 18, y: 9 }, state: 'sealed', facing: 1 },
    { id: 'c_sarc_b', kind: 'sarcophagus', name: 'Warden\'s Sarcophagus', pos: { x: 15, y: 11 }, state: 'sealed', facing: 3 },
    { id: 'c_sarc_c', kind: 'sarcophagus', name: 'Warden\'s Sarcophagus', pos: { x: 18, y: 12 }, state: 'sealed', facing: 1 },
    {
      id: 'c_lever', kind: 'lever', name: 'Seal of Iron', pos: { x: 15, y: 13 }, state: 'up',
      interactions: [{ id: 'pull', label: 'Throw the iron lever', when: { all: [{ object: 'c_lever', state: 'up' }, { inCombat: false }] },
        effects: [{ type: 'setObject', object: 'c_lever', state: 'down' }, { type: 'setFlag', flag: 'seal2', value: true }, checkSeals] }],
    },
    pylon('c_pylon_w', 3, 3),
    pylon('c_pylon_e', 16, 3),
    pylon('c_pylon_s', 9, 5),
    {
      id: 'c_pedestal', kind: 'pedestal', name: 'The Lantern Dais', pos: { x: 9, y: 1 }, size: { w: 2, h: 1 }, state: 'lantern',
      interactions: [{ id: 'take', label: 'Lift the Forgotten Lantern from its dais', when: { all: [{ flag: 'sentinelResolved' }, { object: 'c_pedestal', state: 'lantern' }] },
        effects: [{ type: 'setObject', object: 'c_pedestal', state: 'empty' }, { type: 'giveItem', item: 'forgotten_lantern' }, { type: 'setFlag', flag: 'lanternRecovered', value: true }, { type: 'objective', id: 'lantern', done: true }, { type: 'dialogue', id: 'lantern_taken' }] }],
    },
  ],
};
