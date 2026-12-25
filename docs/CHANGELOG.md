# Changelog

## After V0.1.0 — fixes from two complete plays

Found by playing the published build from the title screen to the summary in both control modes
([`TEST_REPORT.md`](TEST_REPORT.md) §3.3). **Verified** in the running build with real clicks unless noted.

* **Fixed a progress blocker:** the opened Door Under the Hill could not be walked through with the mouse.
* A trap the party has spotted is no longer walked into; the party stops short and is told to disarm it
  (also covered by two new rules tests).
* Immersive view avoids tree canopies and buildings between camera and party (**rendered** in the glade).
* Objectives list shows open objectives and the two most recent completed ones.
* The optional "prepare in the village" objective completes when the inn, market and forge have been visited.
* Chronicle wording: no "— down!."; item use states its effect; guaranteed hits read "(cannot miss)"
  (the last one by rules test only).
* "Examine the empty shrine" is not offered once the Lantern has been recovered (by rules test only).

## V0.1.0 — "The Mystery of the Forgotten Lantern"

First version. Everything below is new. Status words used here:

* **Verified** — exercised by automated tests and/or a headless run of the real build, result inspected.
* **Rendered** — seen in runtime screenshots; behaviour over time not systematically tested.
* **Implemented** — code is in place and type-checks; not exercised beyond a smoke test.

What exactly was run, and with what result, is in [`TEST_REPORT.md`](TEST_REPORT.md).

### World and presentation

* Physical tabletop scene: oak table, leather mat, dice tray, books, candles with flicker, a hand-drawn map, a brass
  magnifier, and four hero cards that lift when it is that hero's turn. **Rendered.**
* Three diorama boards on thick bases with visible strata:
  * **Lanternbrook Village** — timber houses with lit windows and chimney smoke, market stalls, fountain, shrine,
    smithy, river with bridge, 5 villagers who idle, work and talk. **Rendered, played through.**
  * **Whisperwood Forest** — layered canopy, ruins, stream, misty glades that clear when discovered, campfire,
    goblin camp, standing stones, the crypt stair. **Rendered, played through.**
  * **Forgotten Lantern Crypt** — individually set flagstones, rooms hidden under slate covers that assemble
    themselves when discovered, braziers, gates, levers, traps, a secret reliquary, the Sentinel's hall.
    **Rendered, played through.**
* Three camera modes — Tabletop, Tactical, Immersive Miniature — with eased transitions; orbit, pan, zoom, focus;
  optional cinematic framing for discoveries, the boss and dice. **Verified** (mode switching), **rendered** (framing).
* Lighting conditions per place (title, village noon, forest dusk, camp night, crypt, boss) with shadows, bloom,
  colour grading and optional depth of field. **Rendered.**

### Miniatures

* 4 heroes, 5 villagers, 6 foes (Goblin Raider, Goblin Chief Grikk, Skeleton Guardian, Thornling, the frightened
  forest spirit, the Stonebound Sentinel), each a sculpted figure of 130–320 parts on a round display base.
  **Rendered.**
* One skeleton rig and 39 procedural animation clips: idles per character, walk / run, attacks, spells, bow shots,
  blocks, dodges, hits, staggers, defeat, revive, victory, interaction, talking, cheering, cowering, the Sentinel's
  awakening. Head tracking, hit flinch, capes. **Rendered.**
* Optional **Physical Piece** mode (figures hop and tilt like hand-moved pieces). **Rendered** (one screenshot);
  not watched in motion.

### Rules — "The Lantern Rules"

* Deterministic engine with seeded dice, serialisable state, a single validated `dispatch`, and an event log.
  **Verified** (158 unit tests).
* Exploration (party movement, interaction, skill checks with advantage sources, secrets, loot) and combat
  (initiative, 2 action points, movement with terrain cost and elevation, line of sight, cover, areas, zones,
  knock-back, interception, criticals and fumbles, downed and revive). **Verified.**
* 16 hero abilities, 12 enemy abilities, 10 status effects, synergies (frost + fire, marked targets, guarded allies,
  burning vs. chilled…). **Verified.**
* Enemy AI per archetype, a boss with phases and pylons, companion AI with five standing orders. **Verified.**

### Dice

* Physically simulated D4, D6, D8, D10, D12, D20 in five finishes, thrown into the tray by button, key or
  drag-and-fling; quick-roll option; modifiers, target and outcome shown; roll history. **Verified** (the face that
  lands equals the engine's roll in 240/240 sampled throws per die type; button, key and drag throws all exercised
  in the browser).
* The engine rolls first with its seeded generator; the visible throw is a real simulation whose die is labelled so
  that the pre-determined face comes up. No re-rolls, no weighting. **Verified.**

### Adventure

* Four chapters, 59 authored interactions on 40 board objects, a non-combat resolution for the forest spirit, three fights and
  a boss with two endings (destroy or calm), an epilogue that reflects your choices and a statistics page.
  **Verified**: both endings reached in automated playthroughs of the real build (calmed in the text-interface
  harness, destroyed twice with the full interface on screen), the peaceful resolution also played with mouse and
  keyboard from the hall's threshold, and both in a scripted engine playthrough.
* After the peaceful resolution the Sentinel remains in its hall as a kneeling statue and the lantern burns warm
  instead of cold blue. **Rendered.**

### Interface

* Title screen, party setup (control mode, lead hero), HUD (party frames, ability bar with costs and reasons, turn
  order, objectives, chronicle), dialogue with portraits and choices, dice panel, tooltips, inspect panel, satchel,
  pause menu, settings, *How to Play*, defeat and summary screens. **Rendered**, flows **verified** headlessly
  with real mouse and keyboard input (see the test report for the exact list).
* Hero cards and figures are both valid click targets for ally spells and items; companion orders from a chip on
  each companion's card. **Verified.**
* Save / load (manual, autosave, restart encounter after a defeat). **Verified.**
* Settings: graphics preset, five volume sliders, animation speed, dice speed and style, quick dice, cinematics,
  camera shake, reduced motion, text scale, high contrast, always-show grid, barks, damage numbers, hide table,
  miniature style. **Implemented**; graphics preset, miniature style, high contrast, grid and text scale
  **rendered**, the rest untested one by one.
* Four graphics presets; the game steps down one preset by itself when frames stay above 45 ms for several
  seconds, until you choose a preset yourself. **Implemented** (the step-down was seen to trigger under the
  software renderer; never tried on a real GPU).

### Audio

* Run-time synthesised sound: 93 effects, 7 ambience beds, 8 generative music tracks on one motif, 13 babble voices,
  positional panning, ducking. **Implemented**; loudness measured, never auditioned by a person.

### Tooling

* `tools/drive.mjs` headless driver, `dev/play.html` self-playing director, workbench pages for boards,
  miniatures, dice, audio and UI. Manual-trigger GitHub Pages workflow.
