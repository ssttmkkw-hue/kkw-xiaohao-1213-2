import type { BoardDef } from '../../engine/types';
import type { Stage } from '../core/stage';
import type { BoardView } from './context';
import { buildVillage } from './village';
import { buildForest } from './forest';
import { buildCrypt } from './crypt';

export type BoardBuilder = (def: BoardDef, stage: Stage) => BoardView;

/** theme → builder. Forest and crypt register themselves here once built. */
export const BOARD_BUILDERS: Record<string, BoardBuilder> = { village: buildVillage, forest: buildForest, crypt: buildCrypt };

export function buildBoard(def: BoardDef, stage: Stage): BoardView {
  const b = BOARD_BUILDERS[def.theme] ?? buildVillage;
  return b(def, stage);
}
export type { BoardView } from './context';
