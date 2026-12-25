import type { BoardDef, Effect } from '../../engine/types';
import { LEGEND } from './legend';

/** the optional errand is done once all three neighbours have been visited (it only exists after Maren has asked) */
const PREPARED: Effect = {
  type: 'if', when: { all: [{ flag: 'bramMet' }, { flag: 'odileMet' }, { flag: 'hildaMet' }] },
  then: [{ type: 'objective', id: 'prepare', done: true }],
};

/** Board A — Lanternbrook Village. The adventure hub: no combat, lots to look at. */
export const VILLAGE: BoardDef = {
  id: 'village', name: 'Lanternbrook', subtitle: 'A village that sleeps beneath an old light', theme: 'village',
  width: 20, height: 16,
  tiles: [
    'TT.T....,,...TTT.TTT',
    'T.......,,.......T.T',
    '.BBBBo..,,...oBBB..T',
    '.BBBB..::::...BBB...',
    '.BBBB.::::::,,,,,...',
    '..,,,:::FF:::...BBB.',
    '.T...:::FF:::,,,BBB.',
    '.SS...::::::....BBB.',
    'o.....g.,,.g....ff..',
    '.SS.....,,.........T',
    'T.......,,...g...T..',
    'WW......,,..........',
    'WWWWWWWW==WWWW~~~WWW',
    '..WWWWWW==WWWW~~WWWW',
    'T.......,,.....T....',
    '.T......,,..T......T',
  ],
  elevation: Array.from({ length: 16 }, () => '0'.repeat(20)),
  legend: LEGEND,
  regions: [],
  spawns: {
    start: [{ x: 8, y: 14 }, { x: 9, y: 14 }, { x: 8, y: 15 }, { x: 9, y: 15 }],
    return: [{ x: 8, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 11 }, { x: 9, y: 11 }],
  },
  atmosphere: 'village_day',
  objects: [
    {
      id: 'shrine', kind: 'shrine', name: 'The Lantern Shrine', pos: { x: 7, y: 3 }, state: 'empty', facing: 0,
      interactions: [
        {
          id: 'examine', label: 'Examine the empty shrine', hint: 'Something lingers on the stone',
          when: { all: [{ flag: 'questAccepted' }, { notFlag: 'shrineExamined' }, { notFlag: 'lanternRecovered' }, { object: 'shrine', state: 'empty' }] },
          check: { stat: 'arcana', dc: 10, label: 'Read the magical residue' },
          effects: [{ type: 'setFlag', flag: 'shrineExamined', value: true }, { type: 'setFlag', flag: 'clueFrost', value: true }, { type: 'dialogue', id: 'shrine_success' }],
          failEffects: [{ type: 'setFlag', flag: 'shrineExamined', value: true }, { type: 'narrate', text: 'Cold stone, a ring of soot, a smell like rain on iron. Whatever happened here keeps its secret.' }],
        },
        {
          id: 'place', label: 'Return the Lantern to its shrine',
          when: { all: [{ hasItem: 'forgotten_lantern' }, { object: 'shrine', state: 'empty' }] },
          effects: [
            { type: 'takeItem', item: 'forgotten_lantern' },
            { type: 'setObject', object: 'shrine', state: 'lit' },
            { type: 'atmosphere', preset: 'village_festival' },
            { type: 'objective', id: 'return', done: true },
            { type: 'dialogue', id: 'finale' },
          ],
        },
      ],
    },
    {
      id: 'maren', kind: 'npc', name: 'Caretaker Maren', pos: { x: 8, y: 4 }, state: 'idle', facing: 0, props: { model: 'elder' },
      interactions: [
        { id: 'talk', label: 'Speak with Caretaker Maren', when: { notFlag: 'questAccepted' }, effects: [{ type: 'dialogue', id: 'maren_quest' }] },
        { id: 'advice', label: 'Ask Maren for advice', when: { all: [{ flag: 'questAccepted' }, { notFlag: 'lanternRecovered' }] }, effects: [{ type: 'dialogue', id: 'maren_advice' }] },
        { id: 'home', label: 'Speak with Caretaker Maren', when: { flag: 'lanternRecovered' }, effects: [{ type: 'dialogue', id: 'maren_return' }] },
      ],
    },
    {
      id: 'bram', kind: 'npc', name: 'Bram the Innkeeper', pos: { x: 3, y: 5 }, state: 'idle', facing: 0, props: { model: 'innkeeper' },
      interactions: [
        { id: 'talk', label: 'Talk to Bram', when: { notFlag: 'bramMet' }, effects: [{ type: 'setFlag', flag: 'bramMet', value: true }, PREPARED, { type: 'dialogue', id: 'bram_meet' }] },
        { id: 'again', label: 'Talk to Bram', when: { flag: 'bramMet' }, effects: [{ type: 'bark', speaker: 'bram', text: 'First round\'s on the house when that lamp is lit again. Second round too, if you tell the story well.' }] },
      ],
    },
    {
      id: 'odile', kind: 'npc', name: 'Odile the Herbwife', pos: { x: 3, y: 8 }, state: 'idle', facing: 3, props: { model: 'merchant' },
      interactions: [
        { id: 'talk', label: 'Browse Odile\'s stall', when: { notFlag: 'odileMet' }, effects: [{ type: 'setFlag', flag: 'odileMet', value: true }, PREPARED, { type: 'dialogue', id: 'odile_meet' }] },
        { id: 'again', label: 'Talk to Odile', when: { flag: 'odileMet' }, effects: [{ type: 'bark', speaker: 'odile', text: 'Drink it *before* you fall over, loves. It works better that way.' }] },
      ],
    },
    {
      id: 'hilda', kind: 'npc', name: 'Hilda Emberhand', pos: { x: 15, y: 6 }, state: 'idle', facing: 0, props: { model: 'smith', offsetY: 0.3 },
      interactions: [
        { id: 'talk', label: 'Talk to Hilda', when: { notFlag: 'hildaMet' }, effects: [{ type: 'setFlag', flag: 'hildaMet', value: true }, PREPARED, { type: 'dialogue', id: 'hilda_meet' }] },
        { id: 'again', label: 'Talk to Hilda', when: { flag: 'hildaMet' }, effects: [{ type: 'bark', speaker: 'hilda', text: 'Steel remembers who looked after it. Bring it back in one piece.' }] },
      ],
    },
    {
      id: 'anvil', kind: 'anvil', name: 'The Jammed Bellows', pos: { x: 15, y: 7 }, state: 'jammed',
      interactions: [
        {
          id: 'heave', label: 'Free the jammed bellows', hint: 'Hilda could use a strong back',
          when: { all: [{ flag: 'hildaMet' }, { object: 'anvil', state: 'jammed' }] },
          check: { stat: 'might', dc: 11, label: 'Heave the bellows-arm free' },
          effects: [{ type: 'setObject', object: 'anvil', state: 'working' }, { type: 'giveItem', item: 'whetstone' }, { type: 'dialogue', id: 'hilda_thanks' }],
          failEffects: [{ type: 'setObject', object: 'anvil', state: 'stuck' }, { type: 'bark', speaker: 'hilda', text: 'Leave it, leave it — you\'ll put your back out. I\'ll take a mallet to it tonight.' }],
        },
      ],
    },
    {
      id: 'pip', kind: 'npc', name: 'Pip', pos: { x: 16, y: 11 }, state: 'idle', facing: 3, props: { model: 'child' },
      interactions: [
        { id: 'talk', label: 'Talk to Pip', when: { object: 'kite', state: 'stuck' }, effects: [{ type: 'dialogue', id: 'pip_meet' }] },
        { id: 'again', label: 'Talk to Pip', when: { objectNot: 'kite', state: 'stuck' }, effects: [{ type: 'bark', speaker: 'pip', text: 'When I\'m big I\'m going to have a sword AND a kite.' }] },
      ],
    },
    {
      id: 'kite', kind: 'kite', name: 'A Kite in the Elm', pos: { x: 17, y: 10 }, state: 'stuck',
      interactions: [
        {
          id: 'free', label: 'Coax the kite out of the branches', when: { object: 'kite', state: 'stuck' },
          check: { stat: 'finesse', dc: 10, label: 'Climb and untangle the kite' },
          effects: [{ type: 'setObject', object: 'kite', state: 'freed' }, { type: 'giveItem', item: 'kite_charm' }, { type: 'dialogue', id: 'pip_thanks' }],
          failEffects: [{ type: 'setObject', object: 'kite', state: 'torn' }, { type: 'bark', speaker: 'pip', text: 'It ripped! …S\'okay. It was mostly patches anyway. Thanks for trying, tall person.' }],
        },
      ],
    },
    {
      id: 'fountain', kind: 'fountain', name: 'Brookmother\'s Fountain', pos: { x: 8, y: 5 }, size: { w: 2, h: 2 }, state: 'flowing',
      interactions: [
        { id: 'wish', label: 'Toss a coin and make a wish', when: { notFlag: 'wished' },
          effects: [{ type: 'setFlag', flag: 'wished', value: true }, { type: 'narrate', text: 'The coin turns once in the light and is gone. Somewhere under the water, something very old is pleased.' }, { type: 'secret', id: 'wish', text: 'Made a wish at Brookmother\'s Fountain.' }] },
      ],
    },
    {
      id: 'notice', kind: 'sign', name: 'Village Notice Board', pos: { x: 10, y: 8 }, state: 'idle',
      interactions: [
        { id: 'read', label: 'Read the notices', effects: [{ type: 'narrate', text: '"LOST: one kite, red, answers to nothing."  "The north road is CLOSED after dusk — by order of the Caretaker."  "Whoever is leaving honey cakes at the wood\'s edge: the spirits say thank you. — B."' }] },
      ],
    },
    { id: 'crate_a', kind: 'crate', name: 'Market Crates', pos: { x: 4, y: 9 }, state: 'closed' },
    { id: 'barrel_a', kind: 'barrel', name: 'Rain Barrel', pos: { x: 5, y: 3 }, state: 'closed' },
    { id: 'barrel_b', kind: 'barrel', name: 'Quench Barrel', pos: { x: 15, y: 8 }, state: 'closed' },
  ],
};
