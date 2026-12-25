import { CONTENT } from '../src/content';
import {
  autoPlayStep, createGame, deserialize, dispatch, serialize,
  type Action, type AutoPlayOptions, type ContentDB, type GameEvent, type GameState, type Id,
} from '../src/engine';

export { CONTENT };

/** dispatch that throws on an illegal action (tests should only ever send legal ones unless they say otherwise) */
export function must(content: ContentDB, state: GameState, action: Action): GameEvent[] {
  const r = dispatch(content, state, action);
  if (!r.ok) throw new Error(`Illegal action ${JSON.stringify(action)}: ${r.error}`);
  return r.events;
}

/** advance through any open dialogue */
export function skipDialogue(content: ContentDB, state: GameState): GameEvent[] {
  const out: GameEvent[] = [];
  for (let i = 0; i < 200 && state.mode === 'dialogue'; i++) out.push(...must(content, state, { type: 'dialogueAdvance' }));
  return out;
}

export function newGame(seed = 1, opts: { controlMode?: 'full' | 'companions'; playerHeroId?: Id } = {}): GameState {
  const { state } = createGame(CONTENT, { seed, ...opts });
  skipDialogue(CONTENT, state);
  return state;
}

export interface EncounterRecord { id: Id; outcome: string; rounds: number; firstTry: boolean; attempts: number; downed: number; hpStart: number }
export interface RunResult {
  state: GameState;
  completed: boolean;
  outcome?: string;
  actions: number;
  illegal: string[];
  encounters: EncounterRecord[];
  stuck: boolean;
}

/**
 * Plays the whole adventure with the scripted bot. A lost battle is retried from an autosave taken when the battle
 * began (as the UI does), with a nudged RNG; only the FIRST attempt counts for win-rate statistics.
 */
export function playAdventure(seed: number, opts: AutoPlayOptions = {}, limits: { maxActions?: number; maxRetries?: number; stopAfter?: Id; content?: ContentDB; controlMode?: 'full' | 'companions'; playerHeroId?: Id } = {}): RunResult {
  const content = limits.content ?? CONTENT;
  let { state } = createGame(content, { seed, controlMode: limits.controlMode ?? 'full', ...(limits.playerHeroId ? { playerHeroId: limits.playerHeroId } : {}) });
  const res: RunResult = { state, completed: false, actions: 0, illegal: [], encounters: [], stuck: false };
  const maxActions = limits.maxActions ?? 6000;
  const maxRetries = limits.maxRetries ?? 12;
  let save: string | undefined;
  let attempts = 0;
  let downedAtStart = 0;
  let retrying = false;
  let hpStart = 1;
  while (res.actions < maxActions) {
    if (state.mode === 'ended') {
      if (state.outcome === 'defeat' && save && attempts <= maxRetries) {
        state = deserialize(save);
        state.rng = (state.rng ^ Math.imul(attempts, 0x9e3779b1)) >>> 0;
        attempts++;
        retrying = true;
        continue;
      }
      break;
    }
    const before = state.combat?.encounterId;
    const action = autoPlayStep(content, state, opts);
    if (!action) { res.stuck = true; break; }
    const snapshot = before ? undefined : serialize(state);
    const round = state.combat?.round ?? 0;
    const r = dispatch(content, state, action);
    res.actions++;
    if (!r.ok) { res.illegal.push(`${JSON.stringify(action)} → ${r.error}`); break; }
    for (const ev of r.events) {
      if (ev.type === 'combatStarted') {
        // autosave = the state just before the action that started the fight
        if (snapshot && !retrying) { save = snapshot; attempts = 1; }
        retrying = false;
        downedAtStart = state.stats.timesDowned;
        hpStart = state.party.reduce((a, id) => a + state.units[id].hp, 0) / state.party.reduce((a, id) => a + state.units[id].stats.maxHp, 0);
      }
      if (ev.type === 'combatEnded') {
        res.encounters.push({ id: ev.encounterId, outcome: ev.outcome, rounds: Math.max(round, state.combat?.round ?? 0), firstTry: attempts <= 1, attempts, downed: state.stats.timesDowned - downedAtStart, hpStart });
        if (limits.stopAfter === ev.encounterId) { res.state = state; return res; }
      }
      if (ev.type === 'adventureComplete') { res.completed = true; res.outcome = ev.outcome; }
    }
  }
  res.state = state;
  return res;
}
