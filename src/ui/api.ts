/**
 * UI ⇄ game contract.
 * The game (src/game) owns all state and pushes immutable view-models to the UI; the UI (src/ui) renders DOM and
 * reports player intents through `UiHandlers`. The UI never touches the engine, three.js or audio directly.
 */
import type { Settings } from '../game/settings';

export type TeamSide = 'heroes' | 'enemies' | 'neutral';
export type CameraModeName = 'tabletop' | 'tactical' | 'immersive';
export type OrderName = 'follow' | 'defend' | 'focus' | 'stayBack' | 'healFirst';

export interface StatusChip { id: string; name: string; icon: string; description: string; duration: number; good: boolean }

export interface HeroCard {
  id: string; name: string; title: string; role: string;
  /** data URL of a rendered miniature portrait (may be empty while loading) */
  portrait: string;
  hp: number; maxHp: number; ap: number; maxAp: number; movesLeft: number; move: number;
  armor: number; stats: { might: number; magic: number; finesse: number; spirit: number; accuracy: number };
  statuses: StatusChip[];
  downed: boolean;
  /** it is this hero's turn (combat) */
  active: boolean;
  /** the hero the player is currently commanding */
  selected: boolean;
  controller: 'player' | 'ai';
  order: OrderName;
  personality: string; lore: string;
  abilities: AbilityButton[];
}

export interface AbilityButton {
  id: string; name: string; icon: string; description: string;
  apCost: number; cooldown: number; cooldownLeft: number;
  range: number; targeting: 'enemy' | 'ally' | 'self' | 'tile';
  /** rules text lines for the tooltip, e.g. "2d6 + 4 fire · burst 1 · applies Burning (2)" */
  details: string[];
  usable: boolean; reason?: string;
  /** currently armed (waiting for a target) */
  armed: boolean;
  hotkey: string;
}

export interface TurnToken { id: string; name: string; portrait: string; team: TeamSide; active: boolean; downed: boolean; hpFrac: number }

export interface InspectCard {
  id: string; name: string; title: string; role: string; team: TeamSide; portrait: string;
  hp: number; maxHp: number; armor: number; move: number;
  statuses: StatusChip[]; lore: string; notes: string[];
  abilities: { name: string; icon: string; description: string }[];
}

export interface ItemCard {
  id: string; name: string; description: string; icon: string; qty: number;
  kind: 'consumable' | 'quest' | 'equipment' | 'charm'; rarity: 'common' | 'uncommon' | 'rare' | 'relic';
  usable: boolean; reason?: string; armed: boolean;
}

export interface TargetPreview {
  title: string;                        // "Fireburst → Goblin Raider"
  hitChance?: number; critChance?: number;
  damage?: string;                      // "7–14 fire"
  heal?: string;
  modifiers: { label: string; value: number }[];
  notes: string[];
  valid: boolean; reason?: string;
  /** client pixel position to anchor the card near the target */
  x: number; y: number;
}

export interface InteractionPrompt {
  objectId: string; name: string;
  options: { id: string; label: string; check?: { stat: string; dc: number; chance: number } }[];
  /** client pixel anchor (above the object) */
  x: number; y: number;
}

export interface DialogueView {
  speaker: string; title?: string; portrait?: string; team: TeamSide | 'narrator';
  text: string; mood?: string;
  index: number; count: number;
}
export interface ChoiceView {
  prompt: string; speaker?: string; portrait?: string;
  options: { label: string; hint?: string; check?: { stat: string; dc: number; modifier: number; chance: number }; enabled: boolean }[];
}

export interface DiceView {
  phase: 'awaiting' | 'rolling' | 'result';
  label: string;                        // "Ser Garrick — Sword Strike"
  /** who is rolling: enemies roll automatically */
  byPlayer: boolean;
  natural?: number; modifier: number; modifiers: { label: string; value: number }[];
  total?: number; target?: number; targetLabel?: string;   // "Defence" | "Difficulty"
  success?: boolean; crit?: boolean; fumble?: boolean;
  extra: { die: string; value: number; label?: string }[];
}

export interface LogLine { seq: number; kind: 'action' | 'roll' | 'story' | 'system' | 'loot' | 'combat'; text: string }

export interface HudModel {
  mode: 'explore' | 'combat' | 'dialogue' | 'choice' | 'ended';
  boardName: string; chapter: number; chapterTitle: string;
  round: number;
  /** presentation is playing: commands are locked */
  busy: boolean;
  /** true while it is a player-controlled hero's turn (or exploring) */
  playerTurn: boolean;
  controlMode: 'full' | 'companions'; playerHeroId: string;
  party: HeroCard[];
  turnOrder: TurnToken[];
  selectedId: string | null;
  inspect: InspectCard | null;
  objectives: { id: string; text: string; done: boolean }[];
  inventory: ItemCard[];
  log: LogLine[];
  /** one-line contextual hint, e.g. "Choose a target for Fireburst — right-click to cancel" */
  hint: string;
  canEndTurn: boolean;
  preview: TargetPreview | null;
  interaction: InteractionPrompt | null;
  dialogue: DialogueView | null;
  choice: ChoiceView | null;
  dice: DiceView | null;
  cameraMode: CameraModeName;
  /** dice roll history, newest first */
  rollHistory: { label: string; natural: number; total: number; target?: number; success?: boolean; crit: boolean; fumble: boolean }[];
}

export interface SummaryView {
  outcome: string; title: string; epilogue: string[];
  stats: { label: string; value: string }[];
  heroes: { name: string; portrait: string; lines: string[] }[];
  decisions: string[]; secrets: { found: string[]; total: number };
  playTime: string;
}

export interface SaveSlotView { exists: boolean; label: string; when: string }

export type BannerKind = 'chapter' | 'combat' | 'boss' | 'victory' | 'defeat' | 'discovery' | 'turn';

export interface UiHandlers {
  newGame(opts: { controlMode: 'full' | 'companions'; heroId: string }): void;
  continueGame(): void;
  selectHero(id: string): void;
  /** arm an ability for targeting (null = cancel) */
  armAbility(id: string | null): void;
  armItem(id: string | null): void;
  endTurn(): void;
  interact(objectId: string, interactionId: string): void;
  dismissInteraction(): void;
  advanceDialogue(): void;
  choose(index: number): void;
  setOrder(unitId: string, order: OrderName): void;
  setControl(mode: 'full' | 'companions', heroId?: string): void;
  setCameraMode(mode: CameraModeName): void;
  focusUnit(id: string): void;
  hoverUnit(id: string | null): void;
  /** the player grabbed "roll" on the dice prompt (or pressed space) */
  throwDice(): void;
  /** skip the current presentation / cinematic */
  skip(): void;
  pause(on: boolean): void;
  saveGame(): void;
  loadGame(): void;
  restartEncounter(): void;
  restartAdventure(): void;
  quitToTitle(): void;
  changeSettings(patch: Partial<Settings>): void;
  resetSettings(): void;
  /** called on the first user gesture so audio can start */
  userGesture(): void;
}

/** Implemented by src/ui (createUi). */
export interface GameUi {
  /** root element of the overlay (pointer-events: none except on panels) */
  readonly root: HTMLElement;
  /** true while the pointer is over a UI panel (the game ignores board clicks then) */
  readonly pointerOverUi: boolean;
  showLoading(progress: number, label: string): void;
  showTitle(opts: { canContinue: boolean; continueLabel: string; version: string; heroes: { id: string; name: string; title: string; role: string; portrait: string; personality: string }[] }): void;
  /** enter the in-game HUD (hides title / summary) */
  showHud(): void;
  update(model: HudModel): void;
  banner(kind: BannerKind, title: string, subtitle?: string, holdSeconds?: number): Promise<void>;
  toast(text: string, kind?: 'info' | 'loot' | 'warn' | 'secret' | 'objective'): void;
  showSummary(view: SummaryView): void;
  /** `defeat`: the party has fallen — the menu offers the ways back instead of Resume / Save */
  setPaused(on: boolean, opts?: { canRestartEncounter: boolean; save: SaveSlotView; defeat?: boolean }): void;
  applySettings(s: Settings): void;
  /** letterbox bars + hidden HUD during cinematics; shows a "skip" affordance */
  setCinematic(on: boolean): void;
  dispose(): void;
}
