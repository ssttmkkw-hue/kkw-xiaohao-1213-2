# Assets & Licences (V0.1)

## Summary

Tabletop Realms V0.1 ships **no third-party art, model, texture, sound or music files**. Every asset is original
and is generated in the browser, from the code in this repository, when the game starts. The setting ("The
Lantern Realms"), the scenario ("The Mystery of the Forgotten Lantern"), all characters, names, dialogue, rules
("Lantern Rules") and visual designs are original to this project. No characters, maps, models, rules text or
other protected material from existing games were copied.

## Original, procedurally generated assets

| Asset | Where it is made | Technique |
| --- | --- | --- |
| Boards: Lanternbrook Village, Whisperwood Forest, Forgotten Lantern Crypt | `src/render/boards/*` | Code-sculpted geometry (`Sculpt` builder), baked vertex colour, procedural canvas textures |
| The gaming table, books, candles, map, tankard, tray | `src/render/table/table.ts`, `src/render/dice/tray.ts` | Same pipeline |
| Hero, enemy and villager miniatures | `src/render/minis/*` | Code-sculpted parts rigidly bound to a shared 19-bone rig |
| Animation | `src/render/minis/anim.ts` | Procedural pose functions (no motion-capture or imported clips) |
| Dice (D4–D20, five finishes) | `src/render/dice/*` | Generated rounded polyhedra, canvas-drawn numeral atlases |
| Textures (wood, stone, cloth grain, parchment, runes, magic circles, icons) | `src/render/kit/textures.ts`, `src/game/vfx.ts`, `src/ui/icons.ts` | Canvas 2D / inline SVG drawn by code |
| Visual effects | `src/game/vfx.ts`, `src/render/kit/ambient.ts` | Shader and particle code |
| Sound effects, ambience, music, dialogue "voices" | `src/audio/*` | Web Audio synthesis (oscillators, noise, filters); no samples |
| Portraits | `src/game/portrait.ts` | Rendered from the miniatures at run time |
| Screenshots in `docs/screenshots/` | captured from the running game | — |

## Third-party software (run-time)

| Package | Use | Licence |
| --- | --- | --- |
| [three.js](https://threejs.org) `0.188` | WebGL rendering | MIT |
| [cannon-es](https://github.com/pmndrs/cannon-es) `0.20` | Rigid-body simulation for the dice | MIT |
| [Cinzel](https://fontsource.org/fonts/cinzel) (via `@fontsource/cinzel`) | Display typeface | SIL Open Font License 1.1 |
| [Cormorant Garamond](https://fontsource.org/fonts/cormorant-garamond) (via `@fontsource/cormorant-garamond`) | Text typeface | SIL Open Font License 1.1 |

The font files are bundled into the build by Vite; their licence texts are in
`node_modules/@fontsource/*/LICENSE` and must be kept with redistributed copies of the fonts.

## Third-party software (development only)

Vite (MIT), TypeScript (Apache-2.0), Vitest (MIT), `@types/three` (MIT), Playwright / Chromium (Apache-2.0 /
BSD-style; used only by the headless screenshot and playthrough tools, not shipped).

## Inspirations

The brief named several games as *quality references* for the feeling of a living tabletop (miniatures on a
board, physical dice, a diorama on a table). They informed goals only. No assets, characters, names, maps,
rules text, interface layouts or code from those games are used.
