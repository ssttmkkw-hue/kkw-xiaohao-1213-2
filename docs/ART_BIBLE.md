# The Lantern Realms — Art Bible & Style Guide (V0.1)

The game must read, in every frame, as **a premium hand-painted miniature diorama standing on a real table in a
candle-lit room** — and then, impossibly, alive. Everything here is original and generated in code (see
`docs/ASSETS_AND_LICENSES.md`); there are no imported models, textures or sounds.

## 1. Pillars

1. **Physical first.** Every board is an object with thickness: a soil-and-stone slab on a walnut plinth with brass
   corners and a nameplate. Things have bevels, chips, overlaps and a base. Nothing is a flat coloured tile.
2. **Painted, not rendered.** Colour comes from vertex paint with baked *zenithal* shading (lighter from above, a
   darker wash underneath), a subtle brush-grain breakup and restrained metallic paint. No photo textures.
3. **Warm practicals against cool ambience.** Lantern, candle, forge and window light (≈ 2300–2900 K) is the
   emotional colour; fill light is cool. Glow is earned: only real light sources and magic bloom.
4. **Readable from across the table.** Chunky silhouettes, oversized heads/hands/weapons (≈ 3.5 heads tall),
   one accent colour per figure, gold bases for heroes and crimson for foes.
5. **Alive in small ways.** Breathing, glancing, cloth sway, water, smoke, fireflies. Motion is slow and layered,
   never busy.

## 2. Scale & conventions

| thing | value |
|---|---|
| world unit | 1 board tile |
| board | 20 × 16 tiles, tile (x, y) → world (x − 9.5, elev × 0.3, y − 7.5); +Z is south (towards the player) |
| hero miniature | ≈ 0.95 units tall including base; base radius 0.36 |
| goblin ≈ 0.7, skeleton ≈ 0.95, Sentinel ≈ 1.9 (base radius 0.8) |
| figure space | ~1.0 tall, feet on y = 0, facing +Z, left side = +X (shield), right = −X (weapon) |
| door / wall height | walls ≈ 1.0–1.3, door ≈ 1.0, house eaves ≈ 1.7 |

## 3. Palette

Master palette lives in `src/render/kit/palette.ts` (`PAL`). Rules:

* Greens are **olive and moss**, never lime. Saturation of large areas stays under ~45 %.
* Each board owns a key and an accent: Lanternbrook = honey plaster + terracotta roofs + cornflower accents;
  Whisperwood = deep teal-green + amber firelight + pale spirit-cyan; the Crypt = blue-grey stone + brazier orange
  + lantern gold, with violet for the Sentinel's arcane seams.
* Heroes: Knight royal blue / steel / gold · Mage indigo-violet / silver / star-cyan glow · Ranger forest green /
  tan leather / russet scarf · Cleric ivory-white / moon silver / soft gold.
* Enemies: Goblins sage-olive skin, rust and rag-red · Skeletons bone ivory, verdigris bronze, tattered teal ·
  Forest spirits bark brown, leaf green, cyan glow · Sentinel granite grey, tarnished brass, violet seams.

## 4. Materials (how to get the look)

* `Sculpt` (`kit/geo.ts`) merges parts into one mesh and bakes colour: `color` → `top` vertical gradient, `zen`
  (zenithal light, default 0.32), `ao` (dark wash near the bottom of a part), `vary` (per-part value jitter).
* `painted()` (`kit/materials.ts`) is the universal material. Per-vertex `rough`, `metal`, `glow` come from Sculpt.
* **Metal is metallic *paint***: `metal` 0.65–0.8 with `rough` 0.42–0.5. Mirror-smooth metal blooms and looks CG.
* **Glow** (`glow` > 0) multiplies the vertex colour into emissive. Use 0.3–0.6 for gems/eyes, 1.5–4 for flames,
  windows and magic. Anything brighter than ~1 blooms.
* Double-sided thin foliage (grass blades, leaves) must use `painted({ doubleSide: true, noFlip: true })`, otherwise
  back faces are lit from below and turn black.
* Cloth: `rough` 0.7–0.8, strong `zen` (0.5) so folds read. Leather: `rough` 0.7. Skin: `rough` 0.62, low `zen`.
* Stone and carved wood use `flat: true` (faceted) at small sizes; large organic forms stay smooth.

## 5. Lighting & post

* One shadow-casting key (the "room lamp") + hemisphere fill + image-based light from a procedural room env.
* Practicals via `stage.addPractical` / `ctx.addLight` — keep each board under ~14 point lights.
* Post chain: HDR MSAA → SSAO → bloom (threshold ≈ 1.0) → tilt-shift depth of field → ACES tone map → grade
  (tint, saturation, contrast) → vignette → dither. Atmospheres are data in `render/core/atmosphere.ts`.
* Depth of field is what sells "miniature". It is strongest in the Tabletop and Immersive cameras and nearly off
  in the Tactical camera, where clarity wins.

## 6. Environment rules

* Break the grid: paths, banks and terraces are noise-warped; props straddle tile borders; nothing is aligned to
  tile centres except things the rules need there.
* Every structure gets: a stone or timber foundation, a trim colour, at least one glowing or moving detail, and
  props that tell who lives there.
* Interactive objects must look **touchable and different** from dressing: a brighter trim, a brass fitting, a
  glyph — and they must visibly change state (doors swing, braziers catch, chests open, barriers dissolve).
* Fog of war is physical: the Whisperwood's hidden places lie under drifting mist that rolls away; crypt rooms are
  dark covered slabs whose walls and furniture rise and light up when first entered.

## 7. Miniature rules

* One shared humanoid rig (`render/minis/rig.ts`, 19 bones) drives every figure; parts are bound rigidly to bones
  like a jointed figurine, with soft skinning only for capes, plumes, tails.
* Faces matter: big eyes with a catch-light, brows that set the mood, a small mouth. Helmets never hide the eyes
  of a hero.
* Weapons are authored along +Z in the hand so a flexed forearm carries them upright; shields are strapped to the
  forearm with their long axis along +Z.
* Animation is procedural (`render/minis/anim.ts`): anticipation → action → follow-through → settle, plus
  always-on breathing, weight shift, head tracking and cloth lag. Personality lives in the idle fidgets.
* "Physical Piece" mode freezes the sculpt and moves the figure like a hand-moved game piece (lift, hop, tap).

## 8. Interface rules

* Parchment, dark walnut, brass and a single ember accent. Serif display type (Cinzel) for titles, italic
  Cormorant Garamond for voice and lore, never a dashboard grid.
* The board owns the screen. UI hugs the edges, fades when idle, and uses the 3D world for feedback first
  (base rings, tile glows, dice) and panels second.

## 9. Things we refuse

Flat single-colour ground · visible square tiles · primitive "capsule people" · neon greens · full-screen bloom ·
random particle spam · numbers without physical feedback · UI panels with hard corners and system fonts.
