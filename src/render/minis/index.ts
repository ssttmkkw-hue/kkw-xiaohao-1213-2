import { HERO_MINIS } from './heroes';
import { HERO_MINIS_2 } from './heroes2';
import { ENEMY_MINIS } from './enemies';
import { NPC_MINIS } from './npcs';
import { Mini, type MiniSpec } from './mini';

export { Mini, type MiniSpec, type MiniMode } from './mini';
export { CLIPS, ANIM_ALIAS } from './anim';

/** Every miniature in the box, keyed by model id (UnitDef.model / NPC object model). */
export const MINI_SPECS: Record<string, MiniSpec> = {};
export function registerMinis(list: MiniSpec[]): void { for (const s of list) MINI_SPECS[s.id] = s; }
registerMinis(HERO_MINIS); registerMinis(HERO_MINIS_2); registerMinis(ENEMY_MINIS); registerMinis(NPC_MINIS);

export function createMini(model: string, seed?: number): Mini {
  const spec = MINI_SPECS[model] ?? MINI_SPECS.knight;
  return new Mini(spec, seed);
}
