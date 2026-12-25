import type { BoardDef } from '../../engine/types';
import type { Stage } from '../core/stage';
import type { BoardView } from './context';
import { buildVillage } from './village';

/** placeholder until the forest board is sculpted */
export function buildForest(def: BoardDef, stage: Stage): BoardView { return buildVillage(def, stage); }
