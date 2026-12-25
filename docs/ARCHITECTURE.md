# Tabletop Realms — Architecture (V0.1)

The project is a single-page WebGL 2 application. There is no backend and no binary art: every model, texture,
sound and line of music is generated at start-up from code.

```
index.html ─ src/main.ts
                │
                ▼
        src/game  (director)  ◄──────── player input (pointer, keys, touch)
        ├─ game.ts        session, world, dice flow, AI loop, save/load, settings
        ├─ presenter.ts   GameEvent[] → acting, dice, VFX, sound, camera
        ├─ input.ts       picking, tactical overlays, target previews
        ├─ hud.ts         GameState → view-models for the UI
        ├─ camera.ts      Tabletop / Tactical / Immersive rig, cinematic shots
        ├─ overlay.ts     instanced tile overlays
        ├─ vfx.ts         sparks, rings, magic circles, beams, projectiles, status dressing
        ├─ worldui.ts     world-anchored DOM (health plates, damage text, speech)
        ├─ portrait.ts    miniature busts rendered to images
        ├─ save.ts        versioned local saves
        └─ settings.ts    persisted player settings
              │                     │                        │
   actions ▼  ▲ events    scene ▼                   view-models ▼  ▲ intents
        src/engine            src/render                    src/ui
        (pure rules)          (three.js)                    (DOM)
              ▲                     ▲
        src/content            src/audio
        (plain data)           (Web Audio synthesis)
```

## Layers

### `src/engine` — the Lantern Rules (authoritative, pure)

* No imports from rendering, DOM or audio. Runs unchanged in Node (that is how the test-suite and the balance
  sweeps run it) and is ready to run on a server.
* `GameState` is one JSON-serialisable object: boards, units, inventory, flags, objectives, combat, RNG state,
  log, statistics. `serialize` / `deserialize` are versioned (`SAVE_VERSION`).
* The **only** way to change the state is `dispatch(content, state, action)`. It validates the action
  (`validateAction` is also exported for dry runs), mutates the state and returns the list of `GameEvent`s that
  happened. Presentation never decides an outcome.
* Randomness comes from a seeded generator stored in the state, so a session can be replayed from its seed and
  action list. Dice results are part of the events (`RollResult`: natural d20, modifiers, extra dice).
* Queries used by the UI: `reachableTiles`, `findPath`, `abilityTargets`, `previewAbility` (hit chance, damage
  range, modifiers, notes), `objectInteractions`, `canInteract`, `checkChance`, …
* `chooseAIAction` drives enemies **and** AI companions (orders: Follow, Defend, Focus target, Stay back,
  Prioritise healing). `autoPlayStep` is a scripted player used by the tests and the headless playthrough.
* Rules reference: [`RULES.md`](RULES.md).

### `src/content` — data

Units, abilities, statuses, items, three boards (tile rows, elevation rows, legend, regions, objects with
interactions) and the scenario (chapters, triggers, encounters, dialogues). Scripts are written in the same
`Effect` vocabulary the engine validates (`validateEffects`). Everything is addressed by stable string ids.

### `src/render` — the diorama

* `kit/` — the art pipeline: `Sculpt` builder (merged geometry with baked zenithal vertex colour and a
  per-vertex material channel), the `painted()` material (hand-painted shading, triplanar grain, wind, cloth),
  procedural textures, palette, ambient particles.
* `core/` — `Stage` (renderer, lights, atmosphere blending, quality presets) and the post pipeline
  (HDR MSAA → SSAO → bloom → tilt-shift depth of field → ACES tone-map → grade/vignette).
* `boards/` — one builder per theme returning a `BoardView` (group, object views with `setState`, fog-of-war
  region views with `reveal`, pick meshes). Interactive object kinds register factories.
* `table/` — the physical table and its props.
* `minis/` — the miniature kit: one 19-bone rig, pose-function animation clips with events, `Mini` wrapper
  (movement, facing, rings, flashes, fade, anchors, "physical piece" mode) and the sculpts.
* `dice/` — rounded polyhedra, five materials, the felt tray and `DiceSystem`.

### `src/game` — the director

The only layer that knows about all the others. `game.ts` owns the loop, the state and the `act()` entry point;
`presenter.ts` replays engine events as animation, sound, camera and dice (it cannot change an outcome);
`input.ts` turns pointer, key and touch input into validated actions; `hud.ts` builds the view-models;
`camera.ts` is the three-mode camera rig; `overlay.ts` draws ranges, paths and areas on the board; `vfx.ts`
spell and impact effects; `worldui.ts` name plates, damage numbers and speech bubbles; `cards.ts` the hero cards
lying on the table; `portrait.ts` renders the miniature portraits; `save.ts` and `settings.ts` persistence.

### `src/audio`

One `AudioEngine` over Web Audio: synthesised sound effects (role-based loudness), layered ambience per
atmosphere, generative music tracks, a "voice" babble for dialogue, positional panning from the camera.

### `src/ui`

DOM overlay implementing the `GameUi` interface in `src/ui/api.ts`. It receives immutable view-models
(`HudModel`, `SummaryView`, …) and reports intents through `UiHandlers`. It never touches the engine or three.js,
which is why the director can also be driven with the text-only stand-in used by `dev/play.html`.

## One player action, end to end

1. `input.ts` turns a click into an intent (`{ type: 'ability', unitId, abilityId, targetId }`).
2. `Game.act` calls `dispatch`. If the engine refuses, the reason is shown as a toast and nothing else happens.
3. The returned events go to `Presenter.play`, which performs them in order: face the target → show the roll
   (the dice system is told which faces must come up) → play the clip and wait for its cue event → fly the
   projectile → apply reactions, numbers, statuses, knock-back. While this runs the HUD shows *displayed* hit
   points that lag the true state.
4. `Game.pump` then asks `chooseAIAction` for every enemy / companion turn until a player hero is up.
5. Autosave, overlays and the HUD refresh.

## Honest dice

The engine rolls first. `DiceSystem.prepare/release` receives the values and pre-simulates the throw with
`cannon-es`; the trajectory the player sees is a real rigid-body simulation whose resting faces are then matched
to the required values by re-labelling the die through its symmetry group (and re-simulating if a die ends
cocked). The number that decides the action is never altered by the presentation — quick-roll, physical throw
and an AI roll all read the same `RollResult`.

## Prepared for later versions

| Future | What is already in place |
| --- | --- |
| **V0.2 AI Game Master** | `Action { type: 'gm', effects }` and `validateEffects`: a GM proposes the same validated `Effect`s the authored scenario uses; the structured `GameEvent` log and `state.log` give it a narration feed; content is plain data with stable ids. |
| **V0.3 multiplayer** | Authoritative serialisable state, validated action interface, deterministic seeded RNG, presentation driven purely by events (so a client can replay events received from a room server), per-unit `controller` field. |

## Tooling

* `npm run dev` — Vite dev server. `npm run build` — static bundle in `dist/`. `npm test` — vitest.
* `tools/shot.mjs`, `tools/drive.mjs` — headless Chromium (software WebGL) screenshot and playthrough drivers.
* Workbench pages: `preview.html` (boards, miniatures), `dev/dice.html`, `dev/audio.html`, `dev/ui.html`,
  `dev/play.html` (director with a text HUD, `?auto=1` plays the whole adventure).
