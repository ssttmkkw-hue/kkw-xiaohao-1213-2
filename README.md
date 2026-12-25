# Tabletop Realms — The Mystery of the Forgotten Lantern

**V0.1 · a living 3D tabletop adventure that runs in the browser.**

A hand-built diorama sits on a wooden gaming table. Four hero miniatures walk, fight, speak and roll real
(physically simulated) dice through a complete four-chapter adventure: a village, a twilight forest and a crypt,
ending in a boss that can be beaten two different ways.

Everything you see and hear is original and generated from code — there are no downloaded models, textures,
sounds or music (see [`docs/ASSETS_AND_LICENSES.md`](docs/ASSETS_AND_LICENSES.md)).

![Title](docs/screenshots/01_title.jpg)

| | |
| --- | --- |
| ![Village, immersive camera](docs/screenshots/05_village_immersive.jpg) | ![Forest board](docs/screenshots/08_forest_tabletop.jpg) |
| ![Targeting preview](docs/screenshots/11_targeting_preview.jpg) | ![Boss fight in the crypt](docs/screenshots/18_boss_fight.jpg) |

All pictures are unretouched frames of the running game, captured headlessly with a software renderer; more in
[`docs/screenshots/`](docs/screenshots/).

## Play

```bash
npm install
```

```bash
npm run dev
```

Open the address Vite prints (default `http://127.0.0.1:5173/`). A desktop browser with WebGL 2 and a real GPU is
strongly recommended (Chrome / Edge / Firefox / Safari, current versions).

### Controls

| Input | Action |
| --- | --- |
| Left-click a tile | Explore: the party walks there. Battle: the active hero moves (blue tiles) |
| Left-click a person / object | Walk over and interact (talk, open, search, pull, read…) |
| Left-click an enemy | Inspect it; in battle this also readies a basic attack — click again to confirm |
| Ability buttons or `1`–`4` | Ready an ability, then click a target. Right-click / `Esc` cancels |
| `E` / `Enter` | End turn (continue in conversations) |
| `Space` | Throw the dice · continue · fast-forward the current action |
| Drag the dice | Pick them up over the tray and fling them |
| Left-drag / `W A S D` / arrows | Pan the camera |
| Right-drag (or Shift-drag) / `Z` `X` / `R` `F` | Orbit and tilt |
| Mouse wheel / pinch / `-` `=` | Zoom |
| `C` | Cycle camera: Tabletop → Tactical → Immersive Miniature |
| `G` | Toggle the tile grid · `H` centre on the active hero |
| `Tab` | Next hero (while exploring) · `I` satchel |
| `F5` / `F9` | Quick save / load · `Esc` pause menu |

Touch: one finger pans, two fingers pinch-zoom and twist to orbit, tap to select.

### Modes

* **Full Party Control** — you command all four heroes.
* **Hero + AI Companions** — you play one hero; the other three act on their own and follow standing orders
  (Follow, Defend, Focus target, Stay back, Prioritise healing) that you can change at any time.

## What is in V0.1

* Three diorama boards: **Lanternbrook Village**, **Whisperwood Forest**, **Forgotten Lantern Crypt**, on a
  physical table with a dice tray, books, candles and a map. Three camera modes with smooth transitions.
* Four animated hero miniatures (Dawnshield Knight, Astral Mage, Windtrail Ranger, Moonlight Cleric), four
  abilities each; villagers; Goblin Raiders and their chief, Skeleton Guardians, Forest Spirits and the
  Stonebound Sentinel boss. An optional *Physical Piece* mode moves the figures like real game pieces.
* The **Lantern Rules**: d20 + modifier against a target number, action points, movement with terrain cost and
  elevation, line of sight, areas of effect, ten status effects and their interactions, knock-back, zones,
  guarding / interception, criticals and fumbles. Reference: [`docs/RULES.md`](docs/RULES.md).
* Physical D4–D20 dice in five finishes. The rules engine rolls first; the throw you watch is a real rigid-body
  simulation that lands on that result. Nothing is re-rolled or nudged in the player's favour (or against).
* Enemy AI and companion AI with orders; fog-of-war rooms and misty glades that reveal; interactive doors,
  gates, levers, chests, braziers, crystals, traps, pylons, a campfire, a frightened spirit to befriend.
* A complete adventure with skill checks, a meaningful non-combat decision, secrets, and two boss resolutions,
  followed by a summary of your statistics and choices.
* Procedural audio: 93 synthesised sound effects, layered ambience, generative music built on one "Lantern"
  motif, positional panning, babble "voices" for dialogue.
* Save / load (manual slot, autosave, restart-encounter checkpoint), graphics presets
  (Performance / Balanced / High / Ultra), accessibility options (text scale, high contrast, reduced motion,
  camera-shake toggle, always-on grid, dice quick-roll, animation speed).

## Project layout

```
src/engine    pure rules: state, actions, events, AI, save format      (no DOM / WebGL)
src/content   data: units, abilities, statuses, items, boards, scenario
src/render    three.js: art kit, renderer core, boards, table, miniatures, dice
src/audio     Web Audio synthesis
src/ui        DOM interface (implements src/ui/api.ts)
src/game      director: input, presenter, camera, overlays, VFX, saves, settings
tests/        vitest suites for the rules and the whole adventure
tools/        headless screenshot / playthrough drivers
docs/         architecture, rules, art bible, licences, test report, changelog
```

Architecture and data-flow: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
Visual style guide: [`docs/ART_BIBLE.md`](docs/ART_BIBLE.md).

## Build & deploy

```bash
npm run build
```

`dist/` is a fully static site (relative asset paths), so it can be served from any static host or sub-path:

```bash
npm run preview
```

* **GitHub Pages** — the workflow in `.github/workflows/pages.yml` builds and publishes `dist/`. It only runs
  when started by hand (*Actions → Deploy to GitHub Pages → Run workflow*) and needs *Settings → Pages → Source:
  GitHub Actions* enabled once.
* **Any other host** (Netlify, Cloudflare Pages, S3, nginx…) — upload the contents of `dist/`. No server code,
  environment variables or rewrites are required.

## Tests & verification

```bash
npm test
```

```bash
npm run typecheck
```

Append `?perf` to the address for a live statistics line (frames per second, frame time, draw calls, triangles,
preset, render size, board generation time); `?quality=performance|balanced|high|ultra` forces a preset.

What was actually run and measured for this version — test counts, the automated full playthrough, the
performance numbers and their limits — is recorded in [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

Workbench pages (dev server): `preview.html` (boards and miniatures), `dev/dice.html`, `dev/audio.html`,
`dev/ui.html`, `dev/play.html?auto=1` (the director playing the whole adventure by itself).

## Status

V0.1 is a foundation, not a finished commercial game. What is done, what is experimental and what is missing
is listed plainly in [`docs/CHANGELOG.md`](docs/CHANGELOG.md) and [`docs/LIMITATIONS.md`](docs/LIMITATIONS.md);
the proposal for the next version (AI Game Master) is in [`docs/V0.2_PLAN.md`](docs/V0.2_PLAN.md).
