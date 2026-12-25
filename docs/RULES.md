# The Lantern Rules

A quick reference for players of *Tabletop Realms — The Forgotten Lantern*.
Everything here is enforced by the rules engine (`src/engine`); the numbers on unit, ability and item cards come from `src/content`.

## 1. The table

* The board is a grid of tiles. Distances are counted in tiles and **diagonals count as 1**.
* **Terrain**: most tiles cost 1 movement to enter; *rough ground* and *shallows* cost 2. Walls, pillars, trees, rocks, water and buildings cannot be entered. Walls, pillars, trees and buildings also block sight.
* **Height**: tiles have a level. Stepping **up one level costs +1 movement**; stepping down is free. A difference of two or more levels is a cliff — find the stairs.
* **No corner cutting**: you cannot slip diagonally between two blocked tiles, or around the corner of one.
* **Fog**: hidden rooms stay hidden (no walking, no sight, no targeting) until something reveals them.
* **Doors & objects** block movement (and sometimes sight) until opened. You interact with an object from any of the 8 tiles next to it.

## 2. Exploring

* Click a tile and the party walks there together; whoever leads is the "actor" for anything the walk sets off.
* Interactions, conversations and items are **free** while exploring. Hero abilities are **for battle only** — between fights you patch up with potions and places of rest.
* Some interactions call for a **check** (see §4). Whoever you send makes the roll, so pick the right hero.
* Stepping on certain tiles triggers events (an ambush, a trap, a discovery). The walk stops there.
* Traps and mishaps outside battle hurt, but never take a hero below 1 hp.
* Choices matter: they change who shows up in later fights, what you find and how the story ends.

## 3. Battle

### Starting
Everyone rolls **initiative: d20 + Initiative**. Highest goes first (heroes win ties). A side that springs a surprise gets **+10** on that roll. The order is kept for the whole fight.

### Your turn
* You get **2 action points (AP)** and movement equal to your **Move**.
* **Moving** costs movement, never AP, and may be split up around your actions. You can pass through allies but not stop on them; enemies block.
* **Abilities** cost 1 or 2 AP. An ability with *cooldown N* is next ready on your N-th turn after using it (cooldown 1 = once per turn, cooldown 2 = skip one turn, …).
* **Using an item** or **an object** (levers, pylons…) costs 1 AP.
* End your turn whenever you like; unspent AP and movement are lost.

### Attack rolls
```
d20 + Accuracy + modifiers   ≥   10 + target's Armor      → hit
```
| Modifier | |
|---|---|
| High ground (you stand higher than the target) | +2 |
| You are Blessed | +2 |
| Target is Marked | +3 |
| Target is Stunned | +2 |
| Target's core is Exposed | +3 |
| Target is Evasive | −4 |

* A **natural 20** always hits and is a **critical hit**: the damage dice are doubled. A **natural 1** always misses.
* The damage dice are thrown together with the d20, and only count on a hit.
* Abilities marked *no roll* (heals, wards, Frost Field…) simply work.
* Area attacks use **one roll** against everyone in the area; each target compares it with its own defence.

### Damage
```
dice (+ doubled on a crit) + the ability's stat + bonuses (+2 against a Marked target)
× resistance (½, round to nearest, min 1)  or  × vulnerability (1½)
− wards         (the Sentinel: −1 per burning pylon, min 1)
− shield points (Shielded absorbs what is left, point for point)
```
Damage types: slash, pierce, crush, arcane, fire, frost, radiant, nature. Skeletons shrug off arrows and frost but crumble to radiant light and crushing blows; thornlings fear fire; the Sentinel's granite turns blades and arrows poorly but cracks under crushing force.

### Line of sight and range
Ranged abilities need a clear line between the two tile centres. Range is counted in tiles (diagonals = 1). Lines (Piercing Arrow) stop at the first wall.

### Knockback
A hit that knocks back pushes the target straight away from the attacker.
* Slamming into a **wall, a ledge or another creature** stops it and deals **1d6 crush**; a creature that gets hit by the flying body takes half of that.
* **Shatter**: a *Chilled* target that collides — or is struck by **Shield Bash** at all — has its ice shattered and is **Stunned**.
* Bosses cannot be pushed.

### Guardian Stance
A *Guarding* knight has +3 Armor and **steps in front of any single-target attack aimed at an ally next to him** — the attacker rolls against the knight instead. Area attacks and volleys cannot be intercepted. The stance ends when the knight's next turn begins.

### Statuses
Durations count the affected creature's own turns and tick down when its turn ends. Re-applying a status refreshes it (longest duration wins).

| Status | Effect |
|---|---|
| **Burning** | Takes fire damage (2) at the start of each of its turns. Removes Chilled. |
| **Chilled** | Half movement (rounded up). Removes Burning. Can be *shattered* (see Knockback). |
| **Slowed** | −2 movement (never below 1). |
| **Stunned** | Loses its next turn; attackers get +2. |
| **Shielded** | Absorbs the listed amount of damage, then breaks. |
| **Blessed** | +2 to attack rolls and checks, +1 Armor. |
| **Marked** | Attackers get +3 to hit and +2 damage. Arcane Bolt cannot miss it. |
| **Guarding** | +3 Armor, intercepts for adjacent allies. Until its next turn. |
| **Evasive** | Attackers get −4. Until its next turn. |
| **Core Exposed** | +3 to hit it, critical hits on 17+, its ward is ignored. |

**Frost Field** leaves rime on the ground for 2 rounds. Enemies of the caster who are in it when it lands, start their turn in it, or walk into it become Chilled; walking in also halves what is left of that turn's movement.

### Falling and rising
* A hero at 0 hp is **downed**: no turns, but not out. Healing Light, a Tonic, Moonwater or the Whisperwood Seed puts them back on their feet. After a victory the fallen stand up with a quarter of their health.
* Enemies at 0 hp are removed — except **skeletons**, which collapse and **reassemble once** at the start of their next turn (6 hp, 1 AP) unless the killing blow was radiant, crushing or fire.
* The battle is **won** when no enemies remain, and **lost** when every hero is down. A lost battle ends the adventure — reload the autosave from just before the fight.

## 4. Checks
```
d20 + stat (+2 if Blessed)   ≥   DC
```
Might, Arcana (uses Magic), Finesse and Spirit. Natural 20 always succeeds, natural 1 always fails. The ranger's Keen Eyes add +2 to Finesse checks.

## 5. Items
* **Consumables** (tonics, moonwater, scrolls, charms) are shared by the party. In battle: 1 AP, and the target must be within the item's reach (a Tonic must be handed over — 1 tile). Scrolls that harm only work in battle.
* **Equipment** (whetstone, bracer) works the moment it is found; no slots, no fiddling.
* **Quest items** open doors and conversations.

## 6. Companions
In companion mode you play one hero and the others act on their own. Give each an order at any time (free):

| Order | Behaviour |
|---|---|
| **Follow** | Fights by its own judgement. |
| **Defend** | Stays within two tiles of your hero and protects them. |
| **Focus** | Concentrates on the enemy you name. |
| **Stay back** | Keeps its distance; never closes to melee. |
| **Heal first** | Mends and revives before anything else — and is allowed to use the party's potions. |

Companions never spend the shared potions unless told to *Heal first*. Those who have learned a foe's secret (see below) will act on it.

## 7. The Stonebound Sentinel
The Last Keeper is a boss: it cannot be pushed, and anything that would Stun it instead **exposes its core for a turn**.

* **Runic Ward** — every rune-pylon still burning takes 1 off each blow that lands on it.
* **Rune-pylons** — a hero standing next to a pylon may spend 1 AP on a check to put it out (unweave it with Arcana, pry it with Finesse, topple it with Might). Success: the pylon goes dark, the Sentinel takes arcane damage and its core is Exposed until the end of its next turn. Failure: the runes bite back. Heroes who studied the Wardens' lore find these checks much easier.
* **Tremor Runes** — glowing crosses appear under two heroes (three in phase 2). **Move off them**: when the Sentinel's next turn begins they erupt for heavy crushing damage and Slow whoever is still there. The effort leaves its **core Exposed for two turns** — the moment to strike.
* **Phase 2** — at half health the stone plates grind apart: +1 Move, a 10 point shield, and wider tremors.
* **Two ways to end it** — break it… or put out **all three pylons**, and the vigil simply ends. The story remembers which.

---

## Notes for implementers

* All randomness flows through `state.rng` (mulberry32); the same seed and the same actions replay the same game.
* `dispatch` validates first and leaves the state untouched when it refuses an action; on success it returns the events in playback order (an ability event comes before the events it caused).
* `TargetResult.damage` is the hp removed by the blow itself; knockback collision damage is reported separately in `knockback.collideDamage` / `otherDamage`.
* Scripted `damage` effects are non-lethal for heroes outside combat and fully lethal inside it.
* An alternative victory (`altWin`) is checked after every action and ends the fight at once.
* Enemy AI turns are produced by `chooseAIAction` one action at a time (at most 8 per turn); the engine never acts on its own.
* Authored `barks` on unit definitions are for the presentation layer; the engine only emits `bark` events that scripts ask for.
