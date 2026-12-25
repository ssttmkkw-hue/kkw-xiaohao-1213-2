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

`npm test` (vitest): **9 files, 158 tests, all passing** (≈30 s).

| Suite | What it covers |
| --- | --- |
| `geometry`, `world` | grid, path-finding with terrain cost and elevation, line of sight, areas, regions / fog, interactions, checks |
| `combat`, `statuses` | initiative, action points, every hero and enemy ability, criticals / fumbles, the ten statuses and their combinations, zones, knock-back, interception, downed / revive |
| `boss` | Sentinel phases, pylons, both resolutions |
| `content` | every id referenced by content exists; every scripted effect and condition passes the engine validator; flags that are read are written somewhere; object states that are tested can occur; triggers and encounters point at legal tiles; boards are linked |
| `save` | round-trip of the state; rejects other versions and garbage; same seed + same actions ⇒ identical events; ids and sequence numbers only grow |
| `dice` (in `src/render/dice`) | polyhedra, numbering, symmetry groups, honest results (§2) |
| `adventure` | a scripted player completes the whole adventure on 24 seeds without one rejected action; both endings; companion mode with each hero as the player character; the spirit decision changes the ambush; win-rate bands for the three fights |

Type-check (`tsc --noEmit`, strict): **clean**. Production build (`npm run build`): **succeeds** — 1.59 MB of
JavaScript (482 kB gzip), 108 kB CSS, fonts; `dist/` is 2.9 MB in total.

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
| Dice thrown by hand | press on the held dice, drag, release | **pass** — the throw is accepted and the dice fly |
| Defeat | party reduced to 1 HP (test shortcut), turns ended until all four fall | **pass** — menu titled *The Party Has Fallen* with Load / Restart Encounter / Restart Adventure / Settings / How to Play / Quit; `Esc` cannot "resume" |
| Restart Encounter | button on that menu | **pass** — state returns to the opening of the same fight |
| Settings variants | written to the same settings store the panel uses | Physical Piece mode, high contrast + always-on grid + 130 % text: **rendered** (screenshots inspected); reduced motion: toggled without error |
| Whole adventure with the real interface on screen | scripted director issuing the actions; real HUD, dialogue, dice and summary screens; fast-forward ×14 | **pass** — 263 actions, ending reached by destroying the Sentinel, summary page shows 93 dice, 4 criticals, 1 fumble, 42 turns, 11 / 12 checks, 268 damage, 77 healing, 3 heroes downed, 7 / 9 secrets; 0 errors |

Both endings have therefore been reached in the real build: *calmed* in the harness run (§3.1) and *destroyed* in the
real-interface run above (different seeds).

Not exercised with real input (implemented; covered only by the engine tests or by a smoke test):

* touch gestures (pan, pinch, twist, tap);
* most individual settings — dice finishes, the five volume sliders, animation and dice speed, camera-shake and
  cinematics toggles, hide-table — were not checked one by one;
* *Restart Adventure* and *Quit to Title* from inside a game;
* the audio output (the audio graph runs and reports no errors — nobody listened).

## 5. Measured frame times (software rendering only)

Median interval between animation frames over 7 frames, camera in the default Tabletop view, party standing on the
board, measured with `requestAnimationFrame` timestamps; draw calls and triangles from `renderer.info` (they include
the shadow pass).

| Board | Preset | Render size | Median frame | Draw calls | Triangles / frame |
| --- | --- | --- | --- | --- | --- |
| Village | Performance | 1088 × 612 | 1083 ms | 217 | 1.51 M |
| Village | Balanced | 1280 × 720 | 2350 ms | 220 | 1.51 M |
| Village | High | 1920 × 1080 | 3850 ms | 220 | 1.51 M |
| Village | Ultra | 2560 × 1440 | 5417 ms | 220 | 1.51 M |
| Forest | Performance | 1088 × 612 | 1183 ms | 298 | 1.41 M |
| Forest | Balanced | 1280 × 720 | 2117 ms | 301 | 1.41 M |
| Forest | High | 1920 × 1080 | 4100 ms | 301 | 1.41 M |
| Forest | Ultra | 2560 × 1440 | 6033 ms | 301 | 1.41 M |
| Crypt (entry hall only) | Performance | 1088 × 612 | 767 ms | 198 | 0.44 M |
| Crypt (entry hall only) | Balanced | 1280 × 720 | 1067 ms | 201 | 0.44 M |
| Crypt (entry hall only) | High | 1920 × 1080 | 2500 ms | 201 | 0.44 M |
| Crypt (entry hall only) | Ultra | 2560 × 1440 | 4250 ms | 201 | 0.44 M |

How to read this:

* A CPU rasteriser takes **one to six seconds per frame**. That is expected for a scene with shadows, ambient
  occlusion, bloom and MSAA, and is not evidence about any GPU.
* The renderer-independent numbers are the useful ones: **200–300 draw calls and about 1.4–1.5 million triangles per
  frame** on the two outdoor boards (roughly half of that is the shadow pass; the nine detailed miniatures on the
  village board are about 45 % of it). That is comfortable for a discrete desktop GPU, plausible but unproven for
  recent integrated graphics, and probably too heavy for phones at the Balanced preset.
* The triangle count did not change between presets in this run: scenery density is applied when a board is built,
  and the measurement switched presets on a board that was already built.
* These rows were measured before two later changes: the Performance preset now renders at 0.8× resolution and
  redraws the shadow map every second frame, and while the player has not picked a preset the game steps the preset
  down by itself after four seconds of slow frames. Neither change has been timed on hardware.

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
| Review | `E` both ended the turn and rotated the camera | two layers listened to the same key | camera rotation moved to `Z` / `X`; keys documented in *How to Play* |
| Review | Portraits were washed out to white | portrait renderer read an 8-bit target before tone mapping | portraits rendered to a float target and tone-mapped |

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
* **One turn in the hand-played battle** did not accept a click-move for the ranger (three tiles from a goblin); it
  was not reproduced or diagnosed. The turn could be ended normally.
* **Long first load.** All geometry and textures are generated when a board is first opened; on the software
  renderer that takes 10–25 s per board. It was not timed on hardware.
* **Speech bubbles** of two figures standing far apart can still cover scenery or each other's name plates.

Wider limitations of the design and content are listed in [`LIMITATIONS.md`](LIMITATIONS.md).
