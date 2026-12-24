import type { ContentDB } from '../engine/types';
import { ABILITIES } from './abilities';
import { STATUSES } from './statuses';
import { ITEMS } from './items';
import { UNITS } from './units';
import { VILLAGE } from './boards/village';
import { FOREST } from './boards/forest';
import { CRYPT } from './boards/crypt';
import { SCENARIO } from './scenario';

/** All authored content for V0.1. Everything here is plain data — a future scenario editor produces the same shape. */
export const CONTENT: ContentDB = {
  units: UNITS,
  abilities: ABILITIES,
  statuses: STATUSES,
  items: ITEMS,
  boards: { village: VILLAGE, forest: FOREST, crypt: CRYPT },
  scenario: SCENARIO,
};
export { HERO_IDS } from './units';
