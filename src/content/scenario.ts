import type { ScenarioDef } from '../engine/types';
import { DIALOGUES } from './dialogue';

/** The Mystery of the Forgotten Lantern — the complete V0.1 adventure, as data. */
export const SCENARIO: ScenarioDef = {
  id: 'forgotten_lantern',
  title: 'The Mystery of the Forgotten Lantern',
  startBoard: 'village',
  startSpawn: 'start',
  chapters: [
    { id: 1, title: 'Lanternbrook', subtitle: 'Chapter One — A Light Gone Missing' },
    { id: 2, title: 'The Whisperwood', subtitle: 'Chapter Two — Frost in High Summer' },
    { id: 3, title: 'The Forgotten Crypt', subtitle: 'Chapter Three — The Patient Dark' },
    { id: 4, title: 'Homecoming', subtitle: 'Chapter Four — Every Lamp Answers' },
  ],
  dialogues: DIALOGUES,
  startEffects: [{ type: 'dialogue', id: 'intro' }],
  triggers: [
    // ── Village ──
    {
      id: 'village_leave_early', once: false,
      when: { type: 'enterTiles', board: 'village', rects: [{ x: 8, y: 0, w: 2, h: 1 }] },
      condition: { notFlag: 'questAccepted' },
      effects: [{ type: 'bark', speaker: 'knight', text: 'Not yet. We should hear the Caretaker out before we go charging into a wood.' }],
    },
    {
      id: 'village_leave', once: false,
      when: { type: 'enterTiles', board: 'village', rects: [{ x: 8, y: 0, w: 2, h: 1 }] },
      condition: { all: [{ flag: 'questAccepted' }, { notFlag: 'lanternRecovered' }] },
      effects: [{
        type: 'choice', prompt: 'The north road runs on into the Whisperwood. Leave Lanternbrook?',
        options: [
          { label: 'Set out for the Whisperwood', effects: [{ type: 'travel', board: 'forest', spawn: 'start', chapter: 2 }] },
          { label: 'Not yet — there is more to do here', effects: [] },
        ],
      }],
    },
    {
      id: 'village_return', once: true,
      when: { type: 'boardEntered', board: 'village' },
      condition: { flag: 'lanternRecovered' },
      effects: [{ type: 'atmosphere', preset: 'village_dusk' }, { type: 'dialogue', id: 'return_intro' }],
    },
    // ── Forest ──
    { id: 'forest_enter', once: true, when: { type: 'boardEntered', board: 'forest' }, effects: [{ type: 'dialogue', id: 'forest_enter' }] },
    {
      id: 'glade_reveal', once: true,
      when: { type: 'enterTiles', board: 'forest', rects: [{ x: 0, y: 6, w: 6, h: 2 }, { x: 4, y: 3, w: 2, h: 3 }] },
      effects: [{ type: 'reveal', region: 'glade' }, { type: 'bark', speaker: 'cleric', text: 'Wait — do you hear that? Something small is crying.' }],
    },
    {
      id: 'ambush', once: true,
      when: { type: 'enterTiles', board: 'forest', rects: [{ x: 6, y: 3, w: 6, h: 3 }] },
      effects: [{ type: 'startEncounter', id: 'ambush' }],
    },
    {
      id: 'forest_exit', once: false,
      when: { type: 'enterTiles', board: 'forest', rects: [{ x: 8, y: 0, w: 2, h: 1 }] },
      condition: { object: 'f_gate', state: 'open' },
      effects: [{ type: 'travel', board: 'crypt', spawn: 'start', chapter: 3 }],
    },
    // ── Crypt ──
    { id: 'crypt_enter', once: true, when: { type: 'boardEntered', board: 'crypt' }, effects: [{ type: 'dialogue', id: 'crypt_enter' }] },
    {
      id: 'dart_trap', once: true,
      when: { type: 'enterTiles', board: 'crypt', rects: [{ x: 3, y: 8, w: 1, h: 3 }] },
      condition: { any: [{ object: 'c_trap', state: 'hidden' }, { object: 'c_trap', state: 'revealed' }] },
      halt: { when: { object: 'c_trap', state: 'revealed' }, text: 'The pressure plate Fenn spotted spans the hall from wall to wall. Disarm it before anyone steps further.' },
      effects: [
        { type: 'setObject', object: 'c_trap', state: 'sprung' },
        { type: 'damage', who: 'actor', amount: 5, damageType: 'pierce' },
        { type: 'narrate', text: 'A flagstone sinks. The wall coughs darts.' },
      ],
    },
    {
      id: 'guards', once: true,
      when: { type: 'enterTiles', board: 'crypt', rects: [{ x: 15, y: 8, w: 4, h: 6 }] },
      effects: [{ type: 'startEncounter', id: 'guards' }],
    },
    {
      id: 'sentinel', once: true,
      when: { type: 'enterTiles', board: 'crypt', rects: [{ x: 3, y: 1, w: 14, h: 6 }] },
      effects: [{ type: 'startEncounter', id: 'sentinel' }],
    },
  ],
  encounters: [
    {
      id: 'ambush', name: 'Ambush at the Old Stair', board: 'forest', music: 'combat',
      surprise: { side: 'heroes', when: { flag: 'clueFrost' } },
      enemies: [
        { defId: 'goblin_chief', pos: { x: 9, y: 1 }, id: 'grikk' },
        { defId: 'goblin', pos: { x: 5, y: 2 }, id: 'gob_a' },
        { defId: 'goblin', pos: { x: 4, y: 5 }, id: 'gob_b', when: { notFlag: 'spirit' } },
        { defId: 'goblin', pos: { x: 4, y: 5 }, id: 'gob_b', when: { flag: 'spirit', equals: 'left' } },
        { defId: 'goblin', pos: { x: 4, y: 5 }, id: 'gob_b', when: { flag: 'spirit', equals: 'soured' } },
        // a befriended spirit tangles one raider in roots before the fight begins
        { defId: 'goblin', pos: { x: 4, y: 5 }, id: 'gob_b', when: { flag: 'spirit', equals: 'friend' }, statuses: [{ status: 'slowed', duration: 3 }, { status: 'marked', duration: 3 }] },
        { defId: 'goblin', pos: { x: 12, y: 5 }, id: 'gob_c' },
        { defId: 'thornling', pos: { x: 13, y: 7 }, id: 'thorn_a', when: { any: [{ flag: 'spirit', equals: 'soured' }, { flag: 'spirit', equals: 'left' }, { notFlag: 'spirit' }] } },
        { defId: 'thornling', pos: { x: 3, y: 7 }, id: 'thorn_b', when: { flag: 'spirit', equals: 'soured' } },
      ],
      onStart: [{ type: 'dialogue', id: 'ambush_start' }],
      onWin: [{ type: 'dialogue', id: 'ambush_won' }],
    },
    {
      id: 'guards', name: 'The Wardens\' Rest', board: 'crypt', music: 'combat',
      enemies: [
        { defId: 'skeleton', pos: { x: 17, y: 9 }, id: 'skel_a' },
        { defId: 'skeleton', pos: { x: 16, y: 11 }, id: 'skel_b' },
        { defId: 'skeleton', pos: { x: 17, y: 12 }, id: 'skel_c' },
      ],
      onStart: [{ type: 'setObject', object: 'c_sarc_a', state: 'open' }, { type: 'setObject', object: 'c_sarc_b', state: 'open' }, { type: 'setObject', object: 'c_sarc_c', state: 'open' }, { type: 'dialogue', id: 'guards_start' }],
      onWin: [{ type: 'dialogue', id: 'guards_won' }],
    },
    {
      id: 'sentinel', name: 'The Last Keeper', board: 'crypt', music: 'boss',
      enemies: [{ defId: 'sentinel', pos: { x: 9, y: 3 }, id: 'sentinel' }],
      onStart: [{ type: 'dialogue', id: 'sentinel_start' }],
      onWin: [{ type: 'dialogue', id: 'sentinel_destroyed' }],
      altWin: {
        when: { all: [{ object: 'c_pylon_w', state: 'dark' }, { object: 'c_pylon_e', state: 'dark' }, { object: 'c_pylon_s', state: 'dark' }] },
        outcome: 'calmed',
        effects: [{ type: 'dialogue', id: 'sentinel_calmed' }],
      },
    },
  ],
};
