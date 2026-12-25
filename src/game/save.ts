import { deserialize, serialize, SAVE_VERSION, type GameState } from '../engine';

/** Local, versioned saves. One manual slot, one autosave, plus an encounter checkpoint for "restart encounter". */
export const SAVE_FORMAT = 1;
export interface SaveMeta { atmosphere: string; playSeconds: number; cameraMode: string; boardName: string; chapterTitle: string }
export interface SaveFile { format: number; engineVersion: number; savedAt: number; meta: SaveMeta; state: string }
export type SlotName = 'manual' | 'auto' | 'encounter';
const key = (slot: SlotName) => `tabletop-realms/save/${slot}`;

export function writeSave(slot: SlotName, state: GameState, meta: SaveMeta): boolean {
  const file: SaveFile = { format: SAVE_FORMAT, engineVersion: SAVE_VERSION, savedAt: Date.now(), meta, state: serialize(state) };
  try { localStorage.setItem(key(slot), JSON.stringify(file)); return true; } catch { return false; }
}
export function readSave(slot: SlotName): { state: GameState; file: SaveFile } | null {
  try {
    const raw = localStorage.getItem(key(slot)); if (!raw) return null;
    const file = JSON.parse(raw) as SaveFile;
    if (file.format !== SAVE_FORMAT || file.engineVersion !== SAVE_VERSION) return null;
    return { state: deserialize(file.state), file };
  } catch { return null; }
}
export function peekSave(slot: SlotName): SaveFile | null {
  try { const raw = localStorage.getItem(key(slot)); if (!raw) return null; const f = JSON.parse(raw) as SaveFile; return f.format === SAVE_FORMAT && f.engineVersion === SAVE_VERSION ? f : null; } catch { return null; }
}
export function clearSave(slot: SlotName): void { try { localStorage.removeItem(key(slot)); } catch { /* ignore */ } }
/** newest of manual / auto */
export function latestSave(): { slot: SlotName; file: SaveFile } | null {
  const a = peekSave('manual'), b = peekSave('auto');
  if (!a && !b) return null;
  if (a && (!b || a.savedAt >= b.savedAt)) return { slot: 'manual', file: a };
  return { slot: 'auto', file: b! };
}
export function describeSave(f: SaveFile): { label: string; when: string } {
  const d = new Date(f.savedAt);
  return { label: `${f.meta.chapterTitle} — ${f.meta.boardName}`, when: d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) };
}
