/**
 * TABLETOP REALMS — engine contract.
 *
 * Everything in src/engine is pure TypeScript with NO rendering / DOM / audio imports.
 * The engine owns the authoritative, JSON-serialisable GameState. The only way to change it is
 * `dispatch(state, action)`, which validates the action, mutates the state and returns the list of
 * GameEvents that the presentation layer plays back (animation, VFX, audio, UI).
 *
 * This same interface is what a future AI Game Master (V0.2) and an authoritative room server (V0.3)
 * will drive: they propose Actions / GMActions, the engine validates and executes.
 */

export type Id = string;
export interface Vec2 { x: number; y: number }

// ───────────────────────────── Dice ─────────────────────────────
export type DieType = 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20';
/** e.g. "1d8", "2d6" */
export type DiceSpec = `${number}d${4 | 6 | 8 | 10 | 12 | 20}`;
export interface DieResult { die: DieType; value: number }
export type CheckStat = 'might' | 'arcana' | 'finesse' | 'spirit';

export interface RollResult {
  /** unique within a game (monotonic) */
  id: number;
  kind: 'attack' | 'check' | 'initiative' | 'save';
  label: string;
  rollerId?: Id;
  /** the natural d20 */
  natural: number;
  modifier: number;
  /** human readable modifier breakdown, e.g. [{label:'Accuracy', value:5},{label:'High ground', value:2}] */
  modifiers: { label: string; value: number }[];
  total: number;
  /** defence / DC being rolled against (undefined for initiative) */
  target?: number;
  success?: boolean;
  crit: boolean;
  fumble: boolean;
  /** extra dice thrown with the d20 (damage / healing dice). Always rolled, only applied on success. */
  extra: DieResult[];
}

// ───────────────────────────── Board ─────────────────────────────
export type TerrainKind =
  | 'ground' | 'path' | 'cobble' | 'floor' | 'bridge' | 'garden' | 'stairs'
  | 'shallows' | 'rough' | 'water' | 'wall' | 'pillar' | 'tree' | 'rock' | 'building'
  | 'fence' | 'stall' | 'fountain' | 'void';

export interface TerrainDef {
  kind: TerrainKind;
  walkable: boolean;
  /** movement cost to ENTER the tile (1 normal, 2 difficult) */
  cost: number;
  blocksSight: boolean;
}

export interface Rect { x: number; y: number; w: number; h: number }

export interface RegionDef {
  id: Id;
  name: string;
  rects: Rect[];
  /** hidden regions are concealed by fog until revealed */
  hidden: boolean;
}

export type ObjectKind =
  | 'npc' | 'door' | 'gate' | 'secretWall' | 'chest' | 'lever' | 'crystal' | 'pylon' | 'statue'
  | 'campfire' | 'tent' | 'barrel' | 'crate' | 'trap' | 'exit' | 'brazier' | 'sign' | 'book'
  | 'shrine' | 'pedestal' | 'spirit' | 'trace' | 'anvil' | 'kite' | 'sarcophagus' | 'fountain';

export type Condition =
  | { flag: string; equals?: string | number | boolean }
  | { notFlag: string }
  | { object: Id; state: string }
  | { objectNot: Id; state: string }
  | { hasItem: Id }
  | { inCombat: boolean }
  | { all: Condition[] }
  | { any: Condition[] };

export interface InteractionDef {
  id: Id;
  label: string;
  /** shown under the label in the prompt */
  hint?: string;
  when?: Condition;
  /** if set a d20 check is rolled by the acting hero */
  check?: { stat: CheckStat; dc: number; label: string };
  /** AP cost when used during combat (default 1). Interactions are free while exploring. */
  apCost?: number;
  effects: Effect[];
  failEffects?: Effect[];
}

export interface ObjectDef {
  id: Id;
  kind: ObjectKind;
  name: string;
  pos: Vec2;
  /** footprint in tiles (default 1×1) */
  size?: { w: number; h: number };
  /** facing in quarter turns: 0 = south(+y), 1 = west, 2 = north, 3 = east */
  facing?: number;
  /** initial state key, e.g. 'closed' | 'open' | 'locked' | 'hidden' | 'active' | 'idle' */
  state: string;
  /** states in which the object blocks movement (default: all states) */
  blocksWhen?: string[] | 'always' | 'never';
  /** states in which the object blocks line of sight (default: never) */
  blocksSightWhen?: string[] | 'always' | 'never';
  /** object is not shown / not interactable while this is false */
  visibleWhen?: Condition;
  interactions?: InteractionDef[];
  /** free-form presentation / gameplay properties (variant, colours, loot…) */
  props?: Record<string, string | number | boolean>;
}

export interface BoardDef {
  id: Id;
  name: string;
  subtitle: string;
  theme: 'village' | 'forest' | 'crypt';
  width: number;
  height: number;
  /** rows[y][x] → legend key */
  tiles: string[];
  /** rows[y][x] → elevation digit 0-9 (each level = 0.3 world units) */
  elevation: string[];
  legend: Record<string, TerrainDef>;
  regions: RegionDef[];
  objects: ObjectDef[];
  /** named spawn groups (party arrival points) */
  spawns: Record<string, Vec2[]>;
  /** lighting / atmosphere preset keys understood by the renderer */
  atmosphere: string;
}

// ───────────────────────────── Units ─────────────────────────────
export type Team = 'heroes' | 'enemies' | 'neutral';
export type DamageType = 'slash' | 'pierce' | 'crush' | 'arcane' | 'fire' | 'frost' | 'radiant' | 'nature';
export type StatusId =
  | 'burning' | 'chilled' | 'slowed' | 'stunned' | 'shielded' | 'blessed'
  | 'marked' | 'guarding' | 'evasive' | 'exposed';

export interface StatusDef {
  id: StatusId;
  name: string;
  description: string;
  icon: string;
  kind: 'buff' | 'debuff';
  /** statuses removed when this one is applied */
  cancels?: StatusId[];
}

export interface StatusInstance {
  id: StatusId;
  /** remaining rounds; decremented at the END of the affected unit's turn */
  duration: number;
  /** e.g. remaining shield points, burn damage */
  potency: number;
  sourceId?: Id;
}

export interface UnitStats {
  maxHp: number;
  armor: number;
  move: number;
  might: number;
  magic: number;
  finesse: number;
  spirit: number;
  accuracy: number;
  initiative: number;
}

export interface UnitDef {
  id: Id;
  name: string;
  title: string;
  team: Team;
  /** key used by the renderer to pick the miniature sculpt */
  model: string;
  role: string;
  stats: UnitStats;
  abilities: Id[];
  /** creature tags: 'undead' | 'construct' | 'spirit' | 'goblin' | 'boss' | 'humanoid' */
  tags: string[];
  /** damage multipliers by type (default 1). 0.5 = resistant, 1.5 = vulnerable */
  resist?: Partial<Record<DamageType, number>>;
  /** AI archetype key (see engine/ai.ts) */
  ai: 'knight' | 'mage' | 'ranger' | 'cleric' | 'skirmisher' | 'brute' | 'caster' | 'boss' | 'chief';
  personality?: string;
  lore?: string;
  /** authored bark lines by context */
  barks?: Partial<Record<BarkContext, string[]>>;
  /** passive rule hooks implemented by the engine, e.g. 'reassemble' | 'skitter' | 'runicWard' | 'keenEyes' */
  passives?: Id[];
}

export type BarkContext =
  | 'select' | 'move' | 'attack' | 'crit' | 'hurt' | 'downed' | 'kill' | 'heal' | 'healed'
  | 'victory' | 'treasure' | 'discover' | 'fumble' | 'turn' | 'idle';

export type CompanionOrder = 'follow' | 'defend' | 'focus' | 'stayBack' | 'healFirst';

export interface UnitState {
  id: Id;
  defId: Id;
  team: Team;
  pos: Vec2;
  /** facing in 8 directions, 0 = +y (south), clockwise when viewed from above */
  facing: number;
  hp: number;
  /** stats copy (base + equipment). Statuses are applied on top by the rules at query time. */
  stats: UnitStats;
  ap: number;
  movesLeft: number;
  cooldowns: Record<Id, number>;
  statuses: StatusInstance[];
  /** heroes at 0 hp are downed (can be revived); enemies at 0 hp are removed */
  downed: boolean;
  controller: 'player' | 'ai';
  order: CompanionOrder;
  focusTargetId?: Id;
  /** per-unit scratch flags used by passives (e.g. reassembled, phase) */
  flags: Record<string, number | boolean | string>;
}

// ───────────────────────────── Abilities ─────────────────────────────
export type AbilityEffect =
  | { type: 'status'; status: StatusId; duration: number; potency?: number; on: 'hit' | 'always'; to: 'target' | 'self' }
  | { type: 'knockback'; distance: number; collideDice: DiceSpec }
  | { type: 'zone'; zone: ZoneKind; duration: number }
  | { type: 'dash' }
  | { type: 'shift' }
  | { type: 'retreat'; distance: number }
  | { type: 'cleanse'; statuses: StatusId[] }
  | { type: 'healLowestAlly'; amount: number }
  | { type: 'telegraph'; pattern: 'cross' | 'burst'; radius: number; count: number; dice: DiceSpec; bonus: number; status?: StatusId }
  | { type: 'summon'; defId: Id; count: number };

export interface AbilityDef {
  id: Id;
  name: string;
  description: string;
  /** icon key (ui/icons.ts) */
  icon: string;
  apCost: number;
  cooldown: number;
  targeting: 'enemy' | 'ally' | 'self' | 'tile';
  /** 0 = self, 1 = adjacent (8-neighbourhood), n = Chebyshev distance */
  range: number;
  needsLos: boolean;
  /** area applied around the target tile / along the line from the caster */
  area?: { shape: 'burst' | 'line' | 'self'; radius: number };
  /** 'attack' = d20 + accuracy vs 10 + armor. 'none' = always succeeds */
  roll: 'attack' | 'none';
  damage?: { dice: DiceSpec; stat: 'might' | 'magic' | 'finesse' | 'none'; bonus?: number; type: DamageType };
  heal?: { dice: DiceSpec; stat: 'magic' | 'spirit' | 'none'; bonus?: number };
  /** extra targets beyond the first (multi-shot) */
  extraTargets?: number;
  effects: AbilityEffect[];
  /** presentation key picked up by the presenter (animation + VFX recipe) */
  anim: string;
  tags: string[];
}

export type ZoneKind = 'frost' | 'tremor';
export interface ZoneState {
  id: Id;
  kind: ZoneKind;
  tiles: Vec2[];
  /** rounds remaining (decremented at the end of each round) */
  duration: number;
  ownerId: Id;
  /** for delayed zones (tremor): payload resolved when the owner's next turn starts */
  payload?: { dice: DiceSpec; bonus: number; status?: StatusId };
}

// ───────────────────────────── Items ─────────────────────────────
export interface ItemDef {
  id: Id;
  name: string;
  description: string;
  icon: string;
  kind: 'consumable' | 'quest' | 'equipment' | 'charm';
  /** consumables: who can be targeted */
  use?: { target: 'ally' | 'self' | 'enemyTile'; range: number; apCost: number; effects: ItemEffect[] };
  /** equipment: passive stat bonus applied to listed heroes (or 'party') when obtained */
  equip?: { who: Id[] | 'party'; stats: Partial<UnitStats> };
  rarity: 'common' | 'uncommon' | 'rare' | 'relic';
}
export type ItemEffect =
  | { type: 'heal'; dice: DiceSpec; bonus: number; revive?: boolean }
  | { type: 'status'; status: StatusId; duration: number; potency?: number }
  | { type: 'damageArea'; radius: number; dice: DiceSpec; bonus: number; damageType: DamageType; status?: StatusId };

// ───────────────────────────── Scenario / GM effects ─────────────────────────────
/**
 * Effects are the vocabulary used by authored scenario scripts AND (in V0.2) by the AI Game Master.
 * Every effect is validated by the engine (ids must exist, positions must be legal, …).
 */
export type Effect =
  | { type: 'dialogue'; id: Id }
  | { type: 'bark'; speaker: Id | 'actor'; text: string }
  | { type: 'narrate'; text: string }
  | { type: 'setFlag'; flag: string; value: string | number | boolean }
  | { type: 'setObject'; object: Id; state: string }
  | { type: 'reveal'; region: Id }
  | { type: 'giveItem'; item: Id; qty?: number }
  | { type: 'takeItem'; item: Id; qty?: number }
  | { type: 'objective'; id: Id; text?: string; done?: boolean }
  | { type: 'startEncounter'; id: Id }
  | { type: 'travel'; board: Id; spawn: string; chapter?: number }
  | { type: 'heal'; who: UnitSelector; amount: number | 'full'; revive?: boolean }
  | { type: 'damage'; who: UnitSelector; amount: number; damageType: DamageType }
  | { type: 'status'; who: UnitSelector; status: StatusId; duration: number; potency?: number }
  | { type: 'check'; stat: CheckStat; dc: number; label: string; who: 'actor' | 'best'; success: Effect[]; fail: Effect[] }
  | { type: 'choice'; prompt: string; speaker?: Id; options: ChoiceOption[] }
  | { type: 'spawn'; defId: Id; pos: Vec2; id?: Id }
  | { type: 'atmosphere'; preset: string }
  | { type: 'decision'; id: Id; text: string }
  | { type: 'secret'; id: Id; text: string }
  | { type: 'if'; when: Condition; then: Effect[]; else?: Effect[] }
  | { type: 'complete'; outcome: string };

/** 'actor' = the unit that caused the effect (interacting / moving hero). */
export type UnitSelector = 'party' | 'actor' | 'enemies' | { def: Id };

export interface ChoiceOption {
  label: string;
  hint?: string;
  when?: Condition;
  /** shows a d20 badge on the option */
  check?: { stat: CheckStat; dc: number };
  effects: Effect[];
}

export interface DialogueLine {
  /** unit def id, object id (npc) or 'narrator' */
  speaker: Id;
  text: string;
  /** optional mood for the portrait: 'warm' | 'worried' | 'stern' | 'joy' | 'awe' */
  mood?: string;
}
export interface DialogueDef {
  id: Id;
  lines: DialogueLine[];
  /** effects applied when the last line is dismissed (may contain a choice) */
  then?: Effect[];
}

export type TriggerWhen =
  | { type: 'enterTiles'; board: Id; rects: Rect[] }
  | { type: 'boardEntered'; board: Id }
  | { type: 'encounterWon'; id: Id }
  | { type: 'flagSet'; flag: string; equals?: string | number | boolean }
  | { type: 'regionRevealed'; region: Id };

export interface TriggerDef {
  id: Id;
  when: TriggerWhen;
  condition?: Condition;
  once: boolean;
  effects: Effect[];
  /**
   * For 'enterTiles' triggers: while this holds, a party that is exploring stops short of the tiles instead of
   * walking onto them (a trap the party has already spotted), and `text` is narrated.
   */
  halt?: { when: Condition; text: string };
}

export interface EncounterEnemy {
  defId: Id;
  pos: Vec2;
  id?: Id;
  when?: Condition;
  statuses?: { status: StatusId; duration: number; potency?: number }[];
}
export interface EncounterDef {
  id: Id;
  name: string;
  board: Id;
  enemies: EncounterEnemy[];
  /** heroes (or enemies) get +10 initiative on round 1 */
  surprise?: { side: Team; when?: Condition };
  music: 'combat' | 'boss';
  onStart?: Effect[];
  onWin: Effect[];
  /** optional alternative victory checked after every action */
  altWin?: { when: Condition; outcome: string; effects: Effect[] };
}

export interface ScenarioDef {
  id: Id;
  title: string;
  startBoard: Id;
  startSpawn: string;
  chapters: { id: number; title: string; subtitle: string }[];
  triggers: TriggerDef[];
  encounters: EncounterDef[];
  dialogues: DialogueDef[];
  startEffects: Effect[];
}

export interface ContentDB {
  units: Record<Id, UnitDef>;
  abilities: Record<Id, AbilityDef>;
  statuses: Record<StatusId, StatusDef>;
  items: Record<Id, ItemDef>;
  boards: Record<Id, BoardDef>;
  scenario: ScenarioDef;
}

// ───────────────────────────── Game state ─────────────────────────────
export type GameMode = 'explore' | 'combat' | 'dialogue' | 'choice' | 'ended';

export interface BoardRuntime {
  revealed: Id[];
  objects: Record<Id, { state: string }>;
  visited: boolean;
}

export interface CombatState {
  encounterId: Id;
  round: number;
  order: Id[];
  turnIndex: number;
  zones: ZoneState[];
  surpriseSide?: Team;
}

export interface LogEntry {
  seq: number;
  /** `eventSeq` when the line was written — lets a presenter hold the line back until that moment has been shown */
  ev?: number;
  round?: number;
  kind: 'action' | 'roll' | 'story' | 'system' | 'loot' | 'combat';
  text: string;
}

export interface AdventureStats {
  damageDealt: Record<Id, number>;
  damageTaken: Record<Id, number>;
  healingDone: Record<Id, number>;
  kills: Record<Id, number>;
  crits: number;
  fumbles: number;
  rolls: number;
  turns: number;
  checksPassed: number;
  checksFailed: number;
  timesDowned: number;
}

export interface GameState {
  version: number;
  scenarioId: Id;
  /** mulberry32 state — all randomness flows through this so games are replayable */
  rng: number;
  rollSeq: number;
  eventSeq: number;
  mode: GameMode;
  chapter: number;
  boardId: Id;
  boards: Record<Id, BoardRuntime>;
  units: Record<Id, UnitState>;
  /** hero ids in party order */
  party: Id[];
  controlMode: 'full' | 'companions';
  playerHeroId: Id;
  combat?: CombatState;
  inventory: { item: Id; qty: number }[];
  flags: Record<string, string | number | boolean>;
  objectives: { id: Id; text: string; done: boolean }[];
  firedTriggers: Id[];
  /** active dialogue (mode === 'dialogue') */
  dialogue?: { id: Id; line: number };
  /** active choice (mode === 'choice') */
  choice?: { prompt: string; speaker?: Id; options: ChoiceOption[] };
  /** effects still to run once the current dialogue / choice resolves */
  pendingEffects: Effect[];
  /** hero that caused the parked effects ('actor' for pendingEffects); set by the engine while a dialogue / choice is open */
  pendingActorId?: Id;
  /** mode to return to after dialogue / choice */
  resumeMode: GameMode;
  decisions: { id: Id; text: string }[];
  secrets: { id: Id; text: string }[];
  log: LogEntry[];
  stats: AdventureStats;
  outcome?: string;
}

// ───────────────────────────── Actions ─────────────────────────────
export type Action =
  /** combat movement along a legal path (spends movesLeft) */
  | { type: 'move'; unitId: Id; to: Vec2 }
  /** exploration: leader walks to tile, the rest of the party follows in formation */
  | { type: 'explore'; unitId: Id; to: Vec2 }
  | { type: 'ability'; unitId: Id; abilityId: Id; targetId?: Id; tile?: Vec2 }
  | { type: 'endTurn'; unitId: Id }
  | { type: 'interact'; unitId: Id; objectId: Id; interactionId: Id }
  | { type: 'useItem'; unitId: Id; itemId: Id; targetId?: Id; tile?: Vec2 }
  | { type: 'dialogueAdvance' }
  | { type: 'choose'; index: number; unitId?: Id }
  | { type: 'setOrder'; unitId: Id; order: CompanionOrder; focusTargetId?: Id }
  | { type: 'setControl'; mode: 'full' | 'companions'; heroId?: Id }
  /** structured Game-Master action (authored scripts today, AI GM in V0.2). Validated like any other. */
  | { type: 'gm'; effects: Effect[] };

// ───────────────────────────── Events ─────────────────────────────
export interface TargetResult {
  unitId: Id;
  hit: boolean;
  crit: boolean;
  /** hp removed after armour / shields / wards */
  damage: number;
  /** damage absorbed by shield */
  absorbed: number;
  /** reduced by ward / resistance (for "resisted" feedback), -1 weak, 0 normal, 1 resisted */
  affinity: -1 | 0 | 1;
  healed: number;
  revived: boolean;
  statusesApplied: StatusInstance[];
  statusesRemoved: StatusId[];
  knockback?: { path: Vec2[]; collided: 'wall' | 'unit' | null; collideDamage: number; otherId?: Id; otherDamage?: number };
  /** set when a guarding knight intercepted the blow meant for originalTargetId */
  interceptedFor?: Id;
  downed: boolean;
  /** passive reaction notes for presentation, e.g. 'reassemble', 'shatter' */
  notes: string[];
}

export type GameEvent =
  | { type: 'boardEntered'; boardId: Id; spawn: string; chapter: number }
  | { type: 'chapter'; chapter: number; title: string; subtitle: string }
  | { type: 'unitSpawned'; unitId: Id; reason: 'encounter' | 'summon' | 'party' }
  | { type: 'unitRemoved'; unitId: Id }
  | { type: 'unitMoved'; unitId: Id; path: Vec2[]; mode: 'walk' | 'dash' | 'shift' | 'retreat' | 'teleport' }
  | { type: 'partyMoved'; moves: { unitId: Id; path: Vec2[] }[] }
  | { type: 'combatStarted'; encounterId: Id; order: Id[]; rolls: RollResult[]; music: 'combat' | 'boss' }
  | { type: 'roundStarted'; round: number }
  | { type: 'turnStarted'; unitId: Id; round: number }
  | { type: 'turnEnded'; unitId: Id }
  | { type: 'turnSkipped'; unitId: Id; reason: StatusId }
  | {
      type: 'ability';
      unitId: Id;
      abilityId: Id;
      targetId?: Id;
      tile: Vec2;
      /** tiles covered by the area (for VFX) */
      area: Vec2[];
      roll?: RollResult;
      results: TargetResult[];
      /** movement performed by the caster as part of the ability (dash / shift) */
      casterPath?: Vec2[];
      zone?: ZoneState;
    }
  | { type: 'zoneTriggered'; zone: ZoneState; results: TargetResult[] }
  | { type: 'zoneExpired'; zoneId: Id }
  | { type: 'statusTick'; unitId: Id; status: StatusId; damage: number; downed: boolean }
  | { type: 'statusExpired'; unitId: Id; status: StatusId }
  | { type: 'statusApplied'; unitId: Id; status: StatusInstance }
  | { type: 'unitDowned'; unitId: Id; killerId?: Id }
  | { type: 'unitRevived'; unitId: Id; hp: number }
  | { type: 'unitReassembled'; unitId: Id; hp: number }
  | { type: 'hpChanged'; unitId: Id; delta: number; hp: number; reason: string }
  | { type: 'phase'; unitId: Id; phase: number; text: string }
  | { type: 'combatEnded'; encounterId: Id; outcome: 'won' | 'lost' | string }
  | { type: 'check'; unitId: Id; roll: RollResult; label: string }
  | { type: 'interaction'; unitId: Id; objectId: Id; interactionId: Id }
  | { type: 'objectChanged'; objectId: Id; from: string; to: string }
  | { type: 'regionRevealed'; regionId: Id }
  | { type: 'itemGained'; item: Id; qty: number }
  | { type: 'itemLost'; item: Id; qty: number }
  | { type: 'itemUsed'; unitId: Id; item: Id; targetId?: Id; tile?: Vec2; results: TargetResult[] }
  | { type: 'objective'; id: Id; text: string; done: boolean }
  | { type: 'dialogueStarted'; id: Id }
  | { type: 'dialogueLine'; id: Id; line: number }
  | { type: 'dialogueEnded'; id: Id }
  | { type: 'choiceOffered'; prompt: string }
  | { type: 'choiceMade'; index: number; label: string }
  | { type: 'bark'; unitId: Id; text: string; context?: BarkContext }
  | { type: 'narrate'; text: string }
  | { type: 'atmosphere'; preset: string }
  | { type: 'decision'; id: Id; text: string }
  | { type: 'secret'; id: Id; text: string }
  | { type: 'orderChanged'; unitId: Id; order: CompanionOrder }
  | { type: 'adventureComplete'; outcome: string };

export type DispatchResult =
  | { ok: true; events: GameEvent[] }
  | { ok: false; error: string };

/** What the UI shows before the player confirms an ability. */
export interface AbilityPreview {
  valid: boolean;
  reason?: string;
  /** 0-100, undefined when no roll is needed */
  hitChance?: number;
  critChance?: number;
  modifiers: { label: string; value: number }[];
  damage?: { min: number; max: number; type: DamageType };
  heal?: { min: number; max: number };
  area: Vec2[];
  affected: Id[];
  notes: string[];
  apCost: number;
}

export interface ReachableTile { x: number; y: number; cost: number }
