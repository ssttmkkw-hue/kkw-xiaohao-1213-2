# Test report — V0.1.0

Everything in this file was actually run in the development container on 2026-12-25. Where something was **not**
run, it says so. The environment matters for reading the numbers:

| | |
| --- | --- |
| Machine | cloud container, 4 CPU cores, **no GPU** |
| Browser | headless Chromium (Playwright) |
| Renderer | **SwiftShader — a CPU software rasteriser** |
| Viewport | 1280 × 720 CSS px, device-pixel-ratio 1 (unless stated) |

> Nothing here was measured on a graphics card, a phone, Firefox or Safari, and no person has played or listened to
> the game. Treat the frame times below as "how slow is a CPU pretending to be a GPU", not as game performance.

## 1. Automated rules tests — pass

`npm test` (vitest): **10 files, 161 tests, all passing** (≈30 s).

| Suite | What it covers |
| --- | --- |
| `geometry`, `world` | grid, path-finding with terrain cost and elevation, line of sight, areas, regions / fog, interactions, checks |
| `combat`, `statuses` | initiative, action points, every hero and enemy ability, criticals / fumbles, the ten statuses and their combinations, zones, knock-back, interception, downed / revive |
| `boss` | Sentinel phases, pylons, both resolutions |
| `content` | every id referenced by content exists; every scripted effect and condition passes the engine validator; flags that are read are written somewhere; object states that are tested can occur; triggers and encounters point at legal tiles; boards are linked |
| `save` | round-trip of the state; rejects other versions and garbage; same seed + same actions ⇒ identical events; ids and sequence numbers only grow |
| `dice` (in `src/render/dice`) | polyhedra, numbering, symmetry groups, honest results (§2) |
| `trap` | the dart trap springs on a party that never noticed it; a party that has spotted it stops short, is told why, and can pass once it is disarmed; the shrine's *examine* option is withdrawn once the Lantern is recovered |
| `adventure` | a scripted player completes the whole adventure on 24 seeds without one rejected action; both endings; companion mode with each hero as the player character; the spirit decision changes the ambush; win-rate bands for the three fights |

Type-check (`tsc --noEmit`, strict): **clean**. Production build (`npm run build`): **succeeds** — 1.60 MB of
JavaScript (486 kB gzip), 108 kB CSS, fonts; `dist/` is 2.9 MB in total. The built
bundle, served by `vite preview`, was started headlessly: title → *New Adventure* → *Begin* reaches the opening
conversation with no page errors.

## 2. Dice honesty — pass

Part of the same `npm test` run (`src/render/dice/dice.test.ts`): for each of D4, D6, D8, D10, D12 and D20, 240
throws are simulated with a pre-decided result (random throw direction and spin each time), and the test asserts that
the face that comes to rest uppermost is the pre-decided one **in every throw**. The same file checks the face
numbering (opposite faces, the standard D20 layout) and that pre-simulating four dice stays within its time budget.
The result always comes from the rules engine's seeded generator; the visual throw never feeds back into the rules.

## 3. Whole adventure in the real build

### 3.1 Director harness (`dev/play.html`, real renderer / presenter / audio graph, text-only stub interface) — pass

The scripted player drove the actual game loop — every action dispatched to the engine, every event acted out by
the presenter (movement, dice in the tray, effects, camera, board transitions, reveals).

* Result: **completed**, 242 player actions, ending *The Lantern Returns* (Sentinel calmed), 0 page errors, 0
  presentation errors, no stall.
* Statistics shown on the summary: 82 dice rolled, 5 critical hits, 3 fumbles, 37 turns, 10 / 13 checks passed,
  199 damage dealt, 73 healed, 2 heroes downed (and revived).
* Run with fast-forward ×14 and quick dice at the Performance preset, 960 × 540; wall time 12 min 44 s.

Two real defects were found and fixed by this run before it passed (see §6).

### 3.2 Real interface (`index.html`) — see §4 and §5

### 3.3 Two complete plays of the real interface, start to ending (after V0.1.0)

Both were driven through the page with real mouse and keyboard events (a script decides where to click; nothing is
read by a person, nothing was heard), under the software renderer at roughly one frame per second.

| | Play 1 | Play 2 |
| --- | --- | --- |
| Build | the published V0.1.0 build (`6b4ff87`) | local build of this revision |
| Control mode | Full Party Control | Hero + AI Companions (lead: Ilyra; took over Ser Garrick for the last fight with *Play as…*) |
| Route | every village visit, shrine check passed, honey cake for the spirit, statue secret, reliquary, tablet | straight north, **ambushed**, searched the glade, no reliquary |
| Sentinel | three pylons darkened in rounds 1–3 → **calmed** | one pylon darkened, then fought down in **8 rounds** → **destroyed** |
| Summary | 67 dice, 31 turns, checks 11/12, 1 hero downed, secrets 8/9 | 94 dice, 50 turns, checks 4/7, 8 heroes downed (all revived by the companion cleric), secrets 1/9 |

One step of play 1 was **not** a click: the opened Door Under the Hill could not be entered with the mouse (first row
of §6 below), so the party was moved onto the exit tile through the debug handle. In play 2, on the fixed build, the
same door was entered with an ordinary click. The trap fix was checked separately with real clicks after jumping to
the crypt through the debug handle.

## 4. Interface flows exercised with real input events

Driven with Playwright mouse and keyboard events against `index.html` (no internal shortcuts unless noted).

| Flow | How it was driven | Result |
| --- | --- | --- |
| Title → *New Adventure* → party setup → *Begin* | mouse clicks on the buttons | **pass** — opening narration and conversation play, objectives appear |
| Conversation: continue, portraits, a choice | `Space`, number key | **pass** |
| Exploration: walk the party | mouse click on a board tile | **pass** |
| Talk to a villager | mouse click on the 3D figure of Caretaker Maren | **pass** — party walks over, conversation starts, objective completes, two new objectives appear |
| Camera modes | the three HUD buttons | **pass** — Tabletop / Tactical / Immersive reached; table sinks away in Immersive |
| Battle: ready an ability | key `1` | **pass** — range tiles drawn; hovering an enemy shows hit chance, damage range, modifiers and "resists pierce" |
| Battle: attack | click the enemy (readies the basic attack), click again to confirm | **pass** ×4 |
| Battle: physical dice | prompt appears, `Space` throws, result panel shows roll + modifier vs. target | **pass** ×4; the chronicle line appears only after the dice settle |
| Battle: move | click a highlighted tile | **pass** |
| Battle: end turn, enemy turns, fast-forward | `E`; `Space` while others act | **pass** — two full rounds |
| Pause menu | `Esc` | **pass** — shows Resume / Save / Load / Restart Encounter / Restart Adventure / Settings / Quit, and the save slot |
| Settings panel | button in the pause menu | **pass** (opened and closed; individual options — see below) |
| Quick save → play on → quick load | `F5`, a further turn, `F9` | **pass** — unit positions, hit points, round and event counter identical to the saved moment |
| Party setup: *Hero + AI Companions*, choose the ranger | mouse clicks in the setup screen | **pass** — game starts in companion mode with Fenn as the player's hero; the other three act on their own in battle |
| Companion orders | order chip on a companion's card → *Defend* | **pass** — order stored on that hero |
| Satchel item | `I`, *Use* on the tonic (satchel closes), click the wounded mage's card | **pass** — mage healed 5 → 16, tonic consumed |
| Pause → *How to Play* | button in the pause menu | **pass** |
| Skill check on an object | click the kite in the elm, pick *Coax the kite out…* (Finesse 10, 85 % shown), `Space` | **pass** — the conversation that follows stays hidden while the dice wait, `Space` throws them (11 + 6 = 17 vs 10), then the kite comes free and the conversation opens |
| Peaceful boss resolution | shortcuts: jump to the crypt, doors opened and two pylons quenched by the test; then the party **walks** into the hall (the fight starts by itself), the last pylon is clicked in the Tactical view, *Unweave the runes* chosen (Arcana 9), `Space` throws | **pass** — fight ends as *Peace Restored*, decision recorded as "Cut the three threads and released the Sentinel from its vigil", the Sentinel stays as a kneeling statue, the lantern turns from cold blue to warm gold; quick save + quick load in that state restores the statue; 0 errors |
| Dice thrown by hand | press on the held dice, drag, release | **pass** — the throw is accepted and the dice fly |
| Defeat | party reduced to 1 HP (test shortcut), turns ended until all four fall | **pass** — menu titled *The Party Has Fallen* with Load / Restart Encounter / Restart Adventure / Settings / How to Play / Quit; `Esc` cannot "resume" |
| Restart Encounter | button on that menu | **pass** — state returns to the opening of the same fight |
| Settings variants | written to the same settings store the panel uses | Physical Piece mode, high contrast + always-on grid + 130 % text: **rendered** (screenshots inspected); reduced motion: toggled without error |
| Whole adventure with the real interface on screen | scripted director issuing the actions; real HUD, dialogue, dice and summary screens; fast-forward ×14 | **pass, twice** — run A: 263 actions, 93 dice, 4 criticals, 1 fumble, 42 turns, 11 / 12 checks, 268 damage, 77 healing, 3 heroes downed, 7 / 9 secrets; run B (after the fixes in §6): 254 actions, 93 dice, 4 criticals, 3 fumbles, 41 turns, 10 / 12 checks, 262 damage, 58 healing, 0 heroes downed, 6 / 9 secrets. Both ended by destroying the Sentinel; 0 page errors in each |

Both endings have therefore been reached in the real build: *calmed* in the harness run (§3.1) and in the
boss-hall run above, *destroyed* in the two full real-interface runs.

Not exercised with real input (implemented; covered only by the engine tests or by a smoke test):

* touch gestures (pan, pinch, twist, tap);
* most individual settings — dice finishes, the five volume sliders, animation and dice speed, camera-shake and
  cinematics toggles, hide-table — were not checked one by one;
* *Restart Adventure* and *Quit to Title* from inside a game;
* the audio output (the audio graph runs and reports no errors — nobody listened).

## 5. Measured frame times (software rendering only)

Median interval between animation frames over 7 frames, camera in the default Tabletop view, party standing on the
board, measured with `requestAnimationFrame` timestamps in the final build; draw calls and triangles from
`renderer.info` (they include the shadow pass when one was drawn in the sampled frame).

| Board | Preset | Render size | Median frame (min – max) | Draw calls | Triangles / frame |
| --- | --- | --- | --- | --- | --- |
| Village | Performance | 1024 × 576 | 1050 ms (767 – 1183) | 147 – 220 ¹ | 0.77 – 1.48 M ¹ |
| Village | Balanced | 1280 × 720 | 1633 ms (1433 – 1900) | 220 | 1.48 M |
| Village | High | 1920 × 1080 | 3533 ms (2967 – 4000) | 220 | 1.48 M |
| Village | Ultra | 2560 × 1440 | 5867 ms (4533 – 6733) | 220 | 1.48 M |
| Forest | Performance | 1024 × 576 | 1117 ms (783 – 1317) | 233 – 301 ¹ | 0.79 – 1.41 M ¹ |
| Forest | Balanced | 1280 × 720 | 2150 ms (1650 – 2517) | 301 | 1.41 M |
| Forest | High | 1920 × 1080 | 4333 ms (3067 – 4750) | 301 | 1.41 M |
| Forest | Ultra | 2560 × 1440 | 6233 ms (5650 – 6917) | 301 | 1.41 M |
| Crypt (all rooms revealed) | Performance | 1024 × 576 | 867 ms (583 – 967) | 226 – 335 ¹ | 0.36 – 0.71 M ¹ |
| Crypt (all rooms revealed) | Balanced | 1280 × 720 | 1417 ms (1383 – 2400) | 335 | 0.71 M |
| Crypt (all rooms revealed) | High | 1920 × 1080 | 3183 ms (2700 – 4400) | 335 | 0.71 M |
| Crypt (all rooms revealed) | Ultra | 2560 × 1440 | 5800 ms (5583 – 6733) | 335 | 0.71 M |

¹ The Performance preset redraws the shadow map every second frame, so frames alternate between the two figures.

Time to generate a board's geometry and textures (CPU, same machine): village 1029 ms, forest 1232 ms, crypt 696 ms.

How to read this:

* A CPU rasteriser takes **one to six seconds per frame**. That is expected for a scene with shadows, ambient
  occlusion, bloom and MSAA, and is not evidence about any GPU. The machine was a 4-core cloud container.
* The renderer-independent numbers are the useful ones: **150–340 draw calls; about 1.4–1.5 million triangles per
  frame** on the two outdoor boards and 0.7 million in the crypt (roughly half of that is the shadow pass). That is comfortable for a discrete
  desktop GPU, plausible but unproven for recent integrated graphics, and probably too heavy for phones at the
  Balanced preset.
* The triangle count does not change between presets here: scenery density is applied when a board is built, and
  the measurement switched presets on a board that was already built.
* While the player has not picked a preset, the game steps the preset down by itself after four seconds of frames
  slower than 45 ms. That was seen to trigger on the software renderer; it has not been tried on hardware.

To take your own measurement on a real machine: open the game with `?perf` appended to the address
(for example `http://127.0.0.1:5173/?perf`) — a line at the top shows true frames per second, frame time, draw
calls, triangles, preset and render size. `?quality=performance|balanced|high|ultra` forces a preset.

## 6. Defects found by running the game, and fixed

| Found by | Symptom | Cause | Fix |
| --- | --- | --- | --- |
| Harness playthrough | Battle froze when the first goblin died | fading a figure that was already invisible returned a promise that never resolved | `Mini.fadeTo` resolves immediately when already at the target |
| Harness playthrough | Battle froze on a spell after the caster had been hit, only when fast-forwarding | the hit-flinch spring was integrated with one large step, diverged to NaN, poisoned the caster's hand position, and the projectile's flight time became NaN | spring integrated in fixed 1/120 s sub-steps with a NaN guard; tweens reject non-finite durations |
| Real-interface battle | The chronicle printed "…misses Thornling" before the dice had been thrown | log lines were shown as soon as the rules resolved | each line is held back until the event it belongs to has been presented |
| Real-interface battle | Dice tray felt rendered black in the forest's dusk lighting | the tray relied on the scene's key light | a reading lamp over the tray, brighter while dice are in play |
| Real-interface run | Camera mode changes looked sluggish; the `?perf` line claimed 20 fps | simulation step was clamped to 50 ms and the statistics used the clamped value | statistics use the true frame interval; the camera follows real time; the simulation clamp is 100 ms |
| Real-interface retest | A readied tonic could not be given to anyone | the satchel panel stayed open over the party, and hero cards were not accepted as targets | the satchel closes when an item is readied; clicking a hero's card targets that hero (items and ally spells) |
| Real-interface retest | After a defeat the game showed the ordinary "Paused" menu with *Resume* | defeat reused the pause menu unchanged | dedicated *The Party Has Fallen* state without Resume / Save; `Esc` no longer dismisses it |
| Real-interface run | Dice blew out to white in the tray close-up | first version of the tray lamp was too strong | lamp reduced to a third |
| Real-interface run | Two speech bubbles of adjacent heroes overlapped | bubbles were independent | a new line takes over from a nearby older one |
| Real-interface run | Summary page headed with the raw outcome id ("DESTROYED") | id shown as label | readable ending labels |
| Peaceful-ending run | When a skill check led straight into a conversation, the conversation panel appeared before the dice were thrown and took the `Space` key | the interface showed the conversation as soon as the rules had opened it | conversations and choices stay hidden until the events before them have been presented; waiting dice always receive `Space` |
| Peaceful-ending run | A rune pylon standing in front of the Sentinel could not be clicked | figures always won the click over objects | the nearer of figure and object wins |
| Peaceful-ending run | The calmed Sentinel faded away although the story says it kneels and stays | every enemy figure was removed when a fight ended | after the peaceful resolution the figure kneels before the dais and remains as a statue (rebuilt when a save is loaded) |
| Review | `E` both ended the turn and rotated the camera | two layers listened to the same key | camera rotation moved to `Z` / `X`; keys documented in *How to Play* |
| Review | Portraits were washed out to white | portrait renderer read an 8-bit target before tone mapping | portraits rendered to a float target and tone-mapped |
| Full play (3.3) | **Progress blocker:** after the Door Under the Hill opened, clicking it said "nothing to do here right now" and its two tiles could not be clicked as floor, so a mouse player could not leave the forest | an object with nothing left to offer still claimed every click on its footprint | such an object is ignored by picking when the party can step onto its tiles |
| Full play (3.3) | Immersive view inside the forest showed only leaves | the close camera sat inside tree canopies | in the Immersive view the camera now picks a nearby angle with a clear line to the party (and moves closer if none is clear) |
| Full play (3.3) | A party that had just been warned of the dart trap walked onto it on the next click | exploring only stopped *on* trigger tiles | a trap the party has spotted stops the walk one tile short and says why; it can be disarmed or, once sprung, passed |
| Full play (3.3) | Nine finished objectives covered the top-left corner by chapter three | every objective was listed for ever | open objectives plus the two most recently completed |
| Full play (3.3) | "Prepare in the village" was only ticked on leaving the village | completion was tied to the departure | ticked as soon as inn, market and forge have all been visited |
| Full play (3.3) | Chronicle: "— down!." ; a tonic's healing was not stated; "11 vs 16 — hits" for a spell that cannot miss a Marked foe | log wording | punctuation fixed; item lines state the amount; such hits read "(cannot miss)" |
| Full play (3.3) | "Examine the empty shrine" was still offered while carrying the Lantern home | missing condition | not offered once the Lantern is recovered |

## 7. Known issues

Seen during the runs above and not fixed in V0.1:

* **No hardware-GPU measurement.** Everything in this report ran on a CPU rasteriser. Frame rate, shader
  compilation hitches and memory use on real graphics hardware are unknown.
* **Nobody has listened to the game.** Sound and music are synthesised at run time; levels were measured, the mix
  was never heard.
* **Small windows.** Below roughly 1100 × 620 the dice result panel and the inspect panel can overlap, and the
  objectives list can run into the party frames.
* **Scenery in front of figures.** In the Tabletop view the forest canopy can hide a figure standing behind a
  tree; the camera can be turned (`Z` / `X`) or switched to Tactical, but there is no automatic cut-away.
* **The Sentinel hits very hard.** Granite Slam did 16–22 per hit in both plays (heroes have 18–30 hp); in play 2
  heroes went down eight times and only the companion cleric's revives kept the fight going. The pylon route, in
  contrast, ended the fight in three rounds. Not rebalanced.
* **Every attack goes through the dice tray.** In an eight-round fight that is a lot of throws; *Quick dice* in the
  settings shortens them, but there is no "resolve this turn instantly".
* **Small inconsistencies in the text:** the spirit's reward speaks of a hollow "you would have sworn was not there"
  even if the statue already revealed it; after the ambush "the last goblin drops its shiv" although none is left.
* **Input during animations.** Ability keys pressed while the previous action is still playing are ignored rather
  than queued (very noticeable at one frame per second; not judged on real hardware).
* **One turn in the hand-played battle** did not accept a click-move for the ranger (three tiles from a goblin); it
  was not reproduced or diagnosed. The turn could be ended normally.
* **Loading.** Each board is generated from code when it is first opened (0.7–1.2 s of CPU time measured here,
  §5); the first frames afterwards also compile shaders, which was not timed on hardware.
* **Speech bubbles** of two figures standing far apart can still cover scenery or each other's name plates.

Wider limitations of the design and content are listed in [`LIMITATIONS.md`](LIMITATIONS.md).

## 8. Runtime screenshots

`docs/screenshots/` holds unretouched frames captured from the running game by the headless driver (software
renderer, 1280 × 720 at the Balanced preset unless noted; 960 × 540 at Performance for 25–29).

| Files | What they show |
| --- | --- |
| `01`–`03` | title screen, party setup, opening narration |
| `04`–`07` | Lanternbrook in the Tabletop, Immersive Miniature and Tactical cameras; a conversation |
| `08`–`10` | the Whisperwood in Tabletop and Immersive views; the close-up when the spirit is befriended |
| `11`–`14` | targeting preview with hit chance, dice held in the tray, the result, movement range in battle |
| `15`–`18` | the crypt: entry hall, the Wardens' fight, the Sentinel's hall, the boss fight |
| `19`–`21` | the peaceful resolution: the pylon's skill-check prompt, the hall afterwards, the Sentinel at rest before the relit lantern |
| `22` | the end-of-adventure summary |
| `23`–`29` | pause menu, settings, the defeat menu, companion orders, Physical Piece mode, high contrast + grid + large text, the satchel |

