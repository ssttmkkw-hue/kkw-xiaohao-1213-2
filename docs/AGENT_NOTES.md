# Working notes for contributors (human or AI)

* Repo root: this folder. Stack: Vite + TypeScript (strict) + three.js r188. `npx tsc --noEmit` must stay clean.
* `src/engine/**` is pure logic (no three.js / DOM). `src/content/**` is plain data. `src/render/**` is three.js. `src/ui/**` is DOM.
* Headless screenshots: start a dev server (`npx vite --port <yourPort> --strictPort`) and run
  `node tools/shot.mjs http://127.0.0.1:<port>/<page> <out.png> --wait 2000`. Rendering is software (SwiftShader): slow but faithful.
  Pages should set `window.__ready = true` once the first frames are rendered.
* Do not commit; do not edit files outside the ones assigned to you. If you need a shared helper changed, put the helper in your own file and report it.
* World units: 1 unit = one board tile. Hero miniatures are ~0.95 units tall. +Y is up. Board tile (x, y) maps to world
  (x - W/2 + 0.5, elevation*0.3, y - H/2 + 0.5); boards are 20×16 tiles.
