import type { TerrainDef } from '../../engine/types';

const t = (kind: TerrainDef['kind'], walkable: boolean, cost = 1, blocksSight = false): TerrainDef => ({ kind, walkable, cost, blocksSight });

/** Shared map legend for every board. */
export const LEGEND: Record<string, TerrainDef> = {
  '.': t('ground', true),
  ',': t('path', true),
  ':': t('cobble', true),
  '_': t('floor', true),
  '=': t('bridge', true),
  'g': t('garden', true),
  '^': t('stairs', true),
  '~': t('shallows', true, 2),
  'r': t('rough', true, 2),
  'W': t('water', false),
  '#': t('wall', false, 1, true),
  'P': t('pillar', false, 1, true),
  'T': t('tree', false, 1, true),
  'o': t('rock', false),
  'B': t('building', false, 1, true),
  'f': t('fence', false),
  'S': t('stall', false),
  'F': t('fountain', false),
  ' ': t('void', false, 1, true),
};
