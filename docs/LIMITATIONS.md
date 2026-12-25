# Known limitations of V0.1

This list is deliberately blunt. V0.1 aimed at commercial quality; it is a strong foundation and vertical slice, **not** a
finished commercial product. Nothing here has been seen by a play-tester or a human eye on a real GPU — every check was
made by the development agent through a headless browser with software rendering.

## Not verified at all

* **Real GPUs, real frame rates.** All rendering was run on Chromium + SwiftShader (CPU rasteriser). Numbers in
  [`TEST_REPORT.md`](TEST_REPORT.md) are software-rendering numbers and say nothing reliable about a laptop, phone or
  console. The Balanced / High / Ultra presets were rendered for screenshots but never timed on hardware.
* **Browsers other than Chromium.** Firefox and Safari (including iOS Safari) were not run. The code uses standard
  WebGL 2, Web Audio and Pointer Events only, but that is an expectation, not a test result.
* **Touch devices.** Pan / pinch / twist / tap handling is implemented and was never exercised. Layout on
  phone-sized screens was not tuned.
* **Audio by ear.** All 93 sound effects, the ambience beds and the music are synthesised at run time. Their loudness
  was measured numerically; no person has listened to them. Expect balance problems.
* **A human playthrough.** The whole adventure was completed by the scripted director (and the rules by unit tests);
  individual flows — walking, talking, one battle, dice, items, orders, saving, defeat — were driven with real mouse
  and keyboard events by a script. No person has played it. Difficulty, pacing (target 20–40 minutes) and clarity
  for a first-time player are estimates.

## Implemented but shallow or experimental

* **Tutorial.** There is a contextual hint line, tooltips with rules reasons, and a *How to Play* panel — no guided
  first fight.
* **Immersive Miniature camera** works and hides the table, but has had the least tuning of the three modes; tall
  scenery can occlude the party at low angles.
* **Physical Piece mode** (figures moved like real pieces instead of animated) covers movement, hits and defeat with
  nudges and tilts; ability-specific acting is intentionally absent in that mode.
* **Cinematic framing** (discoveries, boss awakening, critical-hit slow motion, dice close-ups) is rule-based camera
  work, skippable and optional, not hand-directed cut-scenes.
* **Companion AI** follows orders and plays sensibly (it wins the adventure on its own in automated runs) but does not
  plan combos across turns.
* **Voices** are stylised babble, one timbre per speaker; there is no recorded or synthesised speech.
* **Depth of field / bloom / grading** exist at High and Ultra; they were judged from still frames only.
* **Save files** are versioned (`format: 1`) and validated on load, stored in `localStorage` (three slots: manual,
  autosave, restart-encounter checkpoint). There is no export / import and no migration path yet because there is only
  one version.

## Missing

* AI Game Master (planned V0.2) and multiplayer (planned V0.3) — only the architectural seams exist.
* Gamepad support; full keyboard-only targeting on the board (abilities, turn flow and menus are keyboard-operable,
  choosing a tile or target needs a pointer).
* Localisation; screen-reader labelling beyond basic ARIA roles on menus and buttons; colour-blind specific palettes
  (there is a high-contrast overlay mode and no information is conveyed by colour alone in the HUD, but the 3D tile
  highlights were not checked against colour-vision deficiencies).
* More than one adventure, character creation, levelling, an equipment screen (items are consumables and three
  passive trinkets).
* Character art beyond procedural sculpts: miniatures are built from code (roughly 130–320 parts each). They read well at
  board distance; extreme close-ups show their construction.

## Known defects and rough edges

See the "Known issues" section at the end of [`TEST_REPORT.md`](TEST_REPORT.md) — it is generated from the last
verification pass and is the authoritative list.
