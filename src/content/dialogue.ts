import type { DialogueDef, Effect } from '../engine/types';

const befriend: Effect[] = [
  { type: 'setFlag', flag: 'spirit', value: 'friend' },
  { type: 'setObject', object: 'f_spirit', state: 'calm' },
  { type: 'decision', id: 'spirit', text: 'Befriended the frightened spirit of the Whisperwood.' },
  { type: 'giveItem', item: 'spirit_seed' },
  { type: 'reveal', region: 'hollow' },
  { type: 'dialogue', id: 'spirit_friend' },
];
const sour: Effect[] = [
  { type: 'setFlag', flag: 'spirit', value: 'soured' },
  { type: 'setObject', object: 'f_spirit', state: 'gone' },
  { type: 'decision', id: 'spirit', text: 'Frightened the forest spirit — it fled, and soured.' },
  { type: 'dialogue', id: 'spirit_flee' },
];

export const DIALOGUES: DialogueDef[] = [
  // ───────────── Chapter 1 — Lanternbrook ─────────────
  {
    id: 'intro',
    lines: [
      { speaker: 'narrator', text: 'Lanternbrook. For three hundred years a single lantern has burned in its square, and for three hundred years nothing worse than rain has come down the north road.' },
      { speaker: 'narrator', text: 'Last night the lantern went out. This morning, it was gone.' },
      { speaker: 'knight', text: 'Quiet village. Too quiet for a market day. Stay together.', mood: 'stern' },
      { speaker: 'ranger', text: 'It\'s a village, Garrick, not an ambush. …Although somebody did leave in a hurry. North. Small feet.', mood: 'warm' },
      { speaker: 'mage', text: 'There\'s a residue in the air. Like the moment after lightning. Oh, I like this place already.', mood: 'awe' },
      { speaker: 'cleric', text: 'Someone is waiting for us by the shrine. Let\'s not keep her — she looks as though she hasn\'t slept.', mood: 'warm' },
    ],
    then: [{ type: 'objective', id: 'speak_maren', text: 'Speak with Caretaker Maren at the lantern shrine' }],
  },
  {
    id: 'maren_quest',
    lines: [
      { speaker: 'maren', text: 'You came. Thank the Brookmother. I am Maren — I keep the Lantern. Kept. I kept the Lantern.', mood: 'worried' },
      { speaker: 'maren', text: 'It has never once gone dark. Not in storm, not in war. Last night it guttered blue, and I heard something laughing on the roofs.' },
      { speaker: 'cleric', text: 'And this morning the shrine was empty.', mood: 'warm' },
      { speaker: 'maren', text: 'Empty and cold as a well. And the wood has gone strange — frost on the leaves in high summer. The spirits won\'t take their honey.' },
      { speaker: 'maren', text: 'The old stories say the Lantern was not *made* here. It was brought up out of a place under the hill, and that something was left behind to mind the door.', mood: 'worried' },
      { speaker: 'mage', text: 'A sealed Warden vault. Under a hill. With a guardian. Maren, you had me at "residue".', mood: 'joy' },
      { speaker: 'knight', text: 'We\'ll bring your light home, Caretaker. You have my word and my shield.', mood: 'stern' },
      { speaker: 'maren', text: 'Then take the north road into the Whisperwood. And — speak to my neighbours before you go. Lanternbrook does not send friends away empty-handed.', mood: 'warm' },
    ],
    then: [
      { type: 'setFlag', flag: 'questAccepted', value: true },
      { type: 'objective', id: 'speak_maren', done: true },
      { type: 'objective', id: 'prepare', text: 'Optional — prepare in the village: visit the inn, the market and the forge' },
      { type: 'if', when: { all: [{ flag: 'bramMet' }, { flag: 'odileMet' }, { flag: 'hildaMet' }] }, then: [{ type: 'objective', id: 'prepare', done: true }] },
      { type: 'objective', id: 'to_forest', text: 'Take the north road into the Whisperwood' },
    ],
  },
  {
    id: 'maren_advice',
    lines: [
      { speaker: 'maren', text: 'The shrine might still hold a trace, for eyes that know how to look. And be kind to the wood. It was kind to us for a very long time.', mood: 'warm' },
    ],
  },
  {
    id: 'shrine_success',
    lines: [
      { speaker: 'narrator', text: 'Under the soot, the stone is laced with hairline frost in the shape of small, clawed hands.' },
      { speaker: 'mage', text: 'Goblins. Several. And the Lantern was *leaking* when they lifted it — cold light, pooling. It will have left a trail any fool could follow.', mood: 'awe' },
      { speaker: 'ranger', text: 'Any fool, or me. They\'ll be expecting to be followed, then. Good to know.', mood: 'warm' },
    ],
    then: [{ type: 'secret', id: 'shrine', text: 'Read the frost-traces at the shrine: the party will not be surprised in the Whisperwood.' }],
  },
  {
    id: 'bram_meet',
    lines: [
      { speaker: 'bram', text: 'Heroes! Actual heroes, at my door, before noon. Bram — I keep the Gilded Wick. Best stew south of anywhere.', mood: 'joy' },
      { speaker: 'bram', text: 'You\'re for the wood? Then take these. Honey cakes. I leave a plate at the treeline every week — the little spirits are mad for them.' },
      { speaker: 'bram', text: 'Haven\'t touched them since the light went out, poor things. Maybe they\'ll take one from you.', mood: 'worried' },
    ],
    then: [{ type: 'giveItem', item: 'honey_cakes' }],
  },
  {
    id: 'odile_meet',
    lines: [
      { speaker: 'odile', text: 'Mind the feverfew, it bites. You\'ll be Maren\'s rescuers. You look it — all elbows and good intentions.', mood: 'warm' },
      { speaker: 'odile', text: 'Two tonics. On the Caretaker\'s slate, not yours. They taste of regret and work like a charm.' },
      { speaker: 'cleric', text: 'Bless you, Odile. I\'ll see the bottles come back.', mood: 'warm' },
    ],
    then: [{ type: 'giveItem', item: 'healing_potion', qty: 2 }],
  },
  {
    id: 'hilda_meet',
    lines: [
      { speaker: 'hilda', text: 'Hilda. Smith. I\'d shake your hand but the bellows-arm has seized and I\'ve been swearing at it since dawn.', mood: 'stern' },
      { speaker: 'hilda', text: 'Free it for me and I\'ll put an edge on everything you own that\'s meant to have one.' },
    ],
  },
  {
    id: 'hilda_thanks',
    lines: [
      { speaker: 'hilda', text: 'Ha! Listen to that draw. Like a dragon with a head cold. Here — my own whetstone. River-cut. Don\'t lose it.', mood: 'joy' },
    ],
  },
  {
    id: 'pip_meet',
    lines: [
      { speaker: 'pip', text: 'My kite\'s in the elm. It\'s been there since the lamp went funny. I\'m not allowed to climb since the Incident.', mood: 'worried' },
      { speaker: 'ranger', text: 'What incident?', mood: 'warm' },
      { speaker: 'pip', text: 'I\'m not allowed to say that either.' },
    ],
  },
  {
    id: 'pip_thanks',
    lines: [
      { speaker: 'pip', text: 'You GOT it! Here — have the lucky ribbon off the tail. It\'s the luckiest bit. That\'s why it flew so high it got stuck.', mood: 'joy' },
    ],
  },
  // ───────────── Chapter 2 — Whisperwood ─────────────
  {
    id: 'forest_enter',
    lines: [
      { speaker: 'narrator', text: 'The north road gives up after a mile and becomes a path. The path gives up and becomes a suggestion. Frost glitters on leaves that should be green.' },
      { speaker: 'ranger', text: 'This is my wood. It doesn\'t usually hold its breath like this.', mood: 'worried' },
      { speaker: 'knight', text: 'Then we walk softly. Fenn, eyes ahead. Everyone else — where I can see you.', mood: 'stern' },
    ],
    then: [
      { type: 'objective', id: 'to_forest', done: true },
      { type: 'objective', id: 'prepare', done: true },
      { type: 'objective', id: 'follow_trail', text: 'Follow the frost-trail north through the Whisperwood' },
    ],
  },
  {
    id: 'camp_found',
    lines: [
      { speaker: 'ranger', text: 'One sleeper. Packed in the dark and ran south — didn\'t even take the kettle. And look: a tonic, still corked.', mood: 'warm' },
      { speaker: 'mage', text: 'And a journal. "The little thieves carry a brass sigil. They say it opens the old door under the hill." Well. That\'s refreshingly direct.', mood: 'awe' },
    ],
  },
  {
    id: 'statue_lore',
    lines: [
      { speaker: 'mage', text: '"Three threads keep the Keeper. Cut the threads and the Keeper sleeps; break the Keeper and the threads burn." It\'s Warden-script — instructions!', mood: 'awe' },
      { speaker: 'mage', text: 'Whatever guards the vault is bound to three rune-pylons. If we find them, I know the unbinding now. Remember that, everyone, in case I\'m on fire at the time.', mood: 'joy' },
    ],
    then: [{ type: 'secret', id: 'script', text: 'Deciphered the Warden-script: the rune-pylons are easier to disrupt.' }],
  },
  {
    id: 'spirit_meet',
    lines: [
      { speaker: 'narrator', text: 'In the hush of the glade something the size of a cat is pressed against a stump: a knot of root and leaf around a small, flickering light. It is shaking.' },
      { speaker: 'cleric', text: 'Oh, little one. Look at it — it\'s terrified.', mood: 'warm' },
      { speaker: 'ranger', text: 'Forest spirit. They\'re the wood\'s good manners. If this one sours, it won\'t be the only one.', mood: 'worried' },
    ],
    then: [{
      type: 'choice', prompt: 'The spirit watches you with a light like a held breath.', speaker: 'f_spirit',
      options: [
        { label: 'Speak gently and wait for it to come to you', hint: 'Whoever is selected makes the check', check: { stat: 'spirit', dc: 12 },
          effects: [{ type: 'check', stat: 'spirit', dc: 12, label: 'Calm the frightened spirit', who: 'actor', success: befriend, fail: sour }] },
        { label: 'Offer it one of Bram\'s honey cakes', hint: 'Uses the Honey Cakes', when: { hasItem: 'honey_cakes' },
          effects: [{ type: 'takeItem', item: 'honey_cakes' }, ...befriend] },
        { label: 'Search the glade for whatever frightened it', check: { stat: 'finesse', dc: 11 },
          effects: [{ type: 'check', stat: 'finesse', dc: 11, label: 'Search the glade', who: 'actor',
            success: [{ type: 'narrate', text: 'Half-buried in the moss: a goblin snare of wire and bent nails, cinched tight around a root that glows the same colour as the spirit. You cut it free.' }, { type: 'secret', id: 'snare', text: 'Found and cut the goblin snare in the Hushed Glade.' }, ...befriend],
            fail: sour }] },
        { label: 'Leave it be and back away quietly',
          effects: [{ type: 'setFlag', flag: 'spirit', value: 'left' }, { type: 'decision', id: 'spirit', text: 'Left the frightened spirit alone.' }, { type: 'narrate', text: 'You withdraw. The light dims behind you, neither grateful nor angry. The wood goes on holding its breath.' }] },
      ],
    }],
  },
  {
    id: 'spirit_friend',
    lines: [
      { speaker: 'narrator', text: 'The trembling stops. The little light steadies, brightens — and the spirit unfolds like a fern, chiming.' },
      { speaker: 'narrator', text: 'It presses a warm seed into your palm, and to the east the mist rolls back from a hollow you would have sworn was not there.' },
      { speaker: 'cleric', text: 'Thank you, small friend. We\'ll put your wood right.', mood: 'joy' },
    ],
  },
  {
    id: 'spirit_flee',
    lines: [
      { speaker: 'narrator', text: 'The light flares thorn-green. With a sound like green wood splitting the spirit is gone into the roots — and the roots do not sound friendly.' },
      { speaker: 'ranger', text: '…That\'ll come back to bite us. Possibly literally.', mood: 'worried' },
    ],
  },
  {
    id: 'ambush_start',
    lines: [
      { speaker: 'goblin_chief', text: 'TALL ONES! Followed the cold, did you? Grikk *said* they\'d follow the cold!', mood: 'stern' },
      { speaker: 'knight', text: 'Shields up! Behind me!', mood: 'stern' },
    ],
  },
  {
    id: 'ambush_won',
    lines: [
      { speaker: 'narrator', text: 'The last goblin drops its shiv and reconsiders its career. Among Grikk\'s trophies, on a greasy cord: a brass seal, a flame within a ring.' },
      { speaker: 'mage', text: 'The sigil! But no Lantern. They carried it *in* — and came out again without it. Something down there took it back.', mood: 'awe' },
      { speaker: 'knight', text: 'Then we knock. Politely.', mood: 'stern' },
    ],
    then: [
      { type: 'giveItem', item: 'lantern_sigil' },
      { type: 'setFlag', flag: 'hasSigil', value: true },
      { type: 'objective', id: 'follow_trail', done: true },
      { type: 'objective', id: 'find_door', text: 'Open the Door Under the Hill with the Lantern Sigil' },
    ],
  },
  // ───────────── Chapter 3 — The Crypt ─────────────
  {
    id: 'crypt_enter',
    lines: [
      { speaker: 'narrator', text: 'The stair goes down a long way. The air tastes of dust and cold brass, and somewhere below a light is pulsing, slow as a sleeping heart.' },
      { speaker: 'cleric', text: 'This was a holy place once. Step softly; we are guests of the dead.', mood: 'warm' },
      { speaker: 'mage', text: 'Guests with *questions*.', mood: 'joy' },
    ],
    then: [
      { type: 'objective', id: 'descend', done: true },
      { type: 'objective', id: 'seals', text: 'Release the two seals that bar the great door' },
    ],
  },
  {
    id: 'gallery_enter',
    lines: [
      { speaker: 'narrator', text: 'The doors swing wide onto a pillared gallery. Ahead: a great door bound with two dark seals. Left and right: smaller doors, and a silence that is listening.' },
    ],
  },
  {
    id: 'tablet',
    lines: [
      { speaker: 'narrator', text: '"We go to the war in the north. We leave the Light, and we leave a Keeper to mind it until we return."' },
      { speaker: 'narrator', text: '"If we do not return: three threads bind the Keeper to its vigil. Cut all three, and tell it gently that the watch is ended. It has earned its rest."' },
      { speaker: 'cleric', text: 'They never came back. It has been waiting all this time… We needn\'t break it. We can let it *stop*.', mood: 'worried' },
    ],
    then: [{ type: 'secret', id: 'tablet', text: 'Read the Wardens\' Tablet: the Sentinel can be released, not only destroyed.' }],
  },
  {
    id: 'guards_start',
    lines: [
      { speaker: 'narrator', text: 'Stone lids grate aside. The Wardens\' honour-guard rises, still at attention after three centuries.' },
      { speaker: 'cleric', text: 'Their oath ended long ago. Help me tell them so.', mood: 'stern' },
    ],
  },
  {
    id: 'guards_won',
    lines: [
      { speaker: 'narrator', text: 'Bone settles into dust, and the dust — it may be a trick of the light — into something like relief.' },
      { speaker: 'ranger', text: 'There\'s a lever back there. Big, iron, obviously important. I love it when they make it obvious.', mood: 'joy' },
    ],
  },
  {
    id: 'boss_reveal',
    lines: [
      { speaker: 'narrator', text: 'The great door parts. Beyond, on a dais of pale stone, the Forgotten Lantern burns a cold and restless blue.' },
      { speaker: 'narrator', text: 'Before it kneels a giant of granite and brass, head bowed, three threads of light running from its heart to three rune-carved pylons.' },
      { speaker: 'mage', text: 'The Keeper. Oh, it\'s *magnificent*. Those pylons are feeding its ward — every one that burns will turn our blows.', mood: 'awe' },
      { speaker: 'knight', text: 'It hasn\'t moved. Perhaps if we simply — no. No, I\'ve said that before. Shields up when we cross that threshold.', mood: 'stern' },
    ],
  },
  {
    id: 'sentinel_start',
    lines: [
      { speaker: 'narrator', text: 'The granite head lifts. Dust falls from its shoulders in sheets. In its chest a core of lantern-light wakes, furious and blue.' },
      { speaker: 'sentinel', text: 'YOU. ARE. NOT. THE. WARDENS.', mood: 'stern' },
      { speaker: 'sentinel', text: 'THE. LIGHT. WAS. TAKEN. THE. LIGHT. IS. RETURNED. NONE. SHALL. TAKE. THE. LIGHT.', mood: 'stern' },
    ],
  },
  {
    id: 'sentinel_destroyed',
    lines: [
      { speaker: 'narrator', text: 'The core cracks. Light pours out of the Sentinel like water from a broken jar, and the great shape comes apart — slowly, almost carefully — into rubble.' },
      { speaker: 'sentinel', text: 'THE. WATCH… IS… ENDED.', mood: 'worried' },
      { speaker: 'knight', text: 'It held its post to the last. I\'ve known knights who did less. …Rest, Keeper.', mood: 'stern' },
    ],
    then: [
      { type: 'setFlag', flag: 'sentinelResolved', value: true }, { type: 'setFlag', flag: 'sentinel', value: 'destroyed' },
      { type: 'decision', id: 'sentinel', text: 'Destroyed the Stonebound Sentinel in battle.' },
    ],
  },
  {
    id: 'sentinel_calmed',
    lines: [
      { speaker: 'narrator', text: 'The third thread parts. The furious blue in the Sentinel\'s chest falters, softens, and warms to gold.' },
      { speaker: 'cleric', text: 'Keeper. The Wardens are not coming back. You kept the Light for three hundred years. The watch is ended — and it was well kept.', mood: 'warm' },
      { speaker: 'sentinel', text: '…ENDED. …WELL. KEPT.', mood: 'warm' },
      { speaker: 'narrator', text: 'Stone by stone, the giant lowers itself to one knee before the dais, bows its head, and is still. It looks, at last, like a statue of someone at peace.' },
    ],
    then: [
      { type: 'setFlag', flag: 'sentinelResolved', value: true }, { type: 'setFlag', flag: 'sentinel', value: 'calmed' },
      { type: 'decision', id: 'sentinel', text: 'Cut the three threads and released the Sentinel from its vigil.' },
    ],
  },
  {
    id: 'lantern_taken',
    lines: [
      { speaker: 'narrator', text: 'The Lantern is lighter than it should be, and warm. In your hands the restless blue settles into a steady, honey-coloured glow.' },
      { speaker: 'mage', text: 'It *was* frightened. A lantern. I am going to write such a paper.', mood: 'joy' },
      { speaker: 'ranger', text: 'Write it on the road. I want to see Maren\'s face.', mood: 'joy' },
    ],
    then: [{ type: 'objective', id: 'return', text: 'Return the Lantern to its shrine in Lanternbrook' }, { type: 'travel', board: 'village', spawn: 'return', chapter: 4 }],
  },
  // ───────────── Chapter 4 — Return ─────────────
  {
    id: 'return_intro',
    lines: [
      { speaker: 'narrator', text: 'Dusk in Lanternbrook. Every door is open and every window dark — the whole village is standing in the square, not daring to hope out loud.' },
      { speaker: 'maren', text: 'Is that —? Oh. Oh, it *is*. Quickly, child, the shrine. It has been cold long enough.', mood: 'joy' },
    ],
  },
  {
    id: 'maren_return',
    lines: [{ speaker: 'maren', text: 'The shrine, my dears. Put it home.', mood: 'joy' }],
  },
  {
    id: 'finale',
    lines: [
      { speaker: 'narrator', text: 'The Lantern settles onto its hook as if it had only stepped out for the evening. Gold light rolls across the square, up the walls, out along the north road.' },
      { speaker: 'narrator', text: 'One by one, every lamp in Lanternbrook answers it.' },
      { speaker: 'maren', text: 'Three hundred years and one night. I shall round it down. Thank you — all of you.', mood: 'joy' },
      { speaker: 'bram', text: 'STEW! Stew for the heroes! And the good cider — not that one, the GOOD one!', mood: 'joy' },
      { speaker: 'knight', text: 'Everyone accounted for. Village lit. …I believe I\'ll sit down.', mood: 'warm' },
      { speaker: 'cleric', text: 'You\'ll sit, and you\'ll let me see that shoulder.', mood: 'warm' },
      { speaker: 'ranger', text: 'For the record: I spotted the tracks first. That\'s what goes in the story.', mood: 'joy' },
      { speaker: 'mage', text: 'It goes in the *footnotes*, Fenn.', mood: 'joy' },
    ],
    then: [
      { type: 'if', when: { flag: 'sentinel', equals: 'calmed' }, then: [{ type: 'complete', outcome: 'calmed' }], else: [{ type: 'complete', outcome: 'destroyed' }] },
    ],
  },
];
