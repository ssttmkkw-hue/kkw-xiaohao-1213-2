import type { Condition, ContentDB, GameState, Id } from './types';

/** Current state key of an object ('' when unknown). Looks on `boardId`, else the current board, else every board. */
export function objectState(state: GameState, objectId: Id, boardId?: Id): string {
  if (boardId) return state.boards[boardId]?.objects[objectId]?.state ?? '';
  const here = state.boards[state.boardId]?.objects[objectId];
  if (here) return here.state;
  for (const b of Object.keys(state.boards)) {
    const o = state.boards[b].objects[objectId];
    if (o) return o.state;
  }
  return '';
}

export function itemQty(state: GameState, item: Id): number {
  const e = state.inventory.find((i) => i.item === item);
  return e ? e.qty : 0;
}

function truthy(v: string | number | boolean | undefined): boolean {
  return v !== undefined && v !== false && v !== 0 && v !== '';
}

export function evalCondition(content: ContentDB, state: GameState, cond: Condition | undefined): boolean {
  if (!cond) return true;
  if ('flag' in cond) {
    const v = state.flags[cond.flag];
    return cond.equals === undefined ? truthy(v) : v === cond.equals;
  }
  if ('notFlag' in cond) return !truthy(state.flags[cond.notFlag]);
  if ('object' in cond) return objectState(state, cond.object) === cond.state;
  if ('objectNot' in cond) return objectState(state, cond.objectNot) !== cond.state;
  if ('hasItem' in cond) return itemQty(state, cond.hasItem) > 0;
  if ('inCombat' in cond) return (state.combat !== undefined) === cond.inCombat;
  if ('all' in cond) return cond.all.every((c) => evalCondition(content, state, c));
  if ('any' in cond) return cond.any.some((c) => evalCondition(content, state, c));
  return false;
}
