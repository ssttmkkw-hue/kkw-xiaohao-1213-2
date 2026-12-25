/** Player settings: persisted locally, observed by the renderer, audio, presenter and UI. */
export type QualityName = 'performance' | 'balanced' | 'high' | 'ultra';
export interface Settings {
  quality: QualityName;
  /** true until the player picks a preset: the game may then step the preset down by itself if frames are slow */
  autoQuality: boolean;
  /** tilt-shift depth of field (also depends on the quality preset) */
  dof: boolean;
  volumes: { master: number; sfx: number; music: number; ambience: number; voice: number };
  /** multiplies miniature / presentation speed: 0.75 … 2.5 */
  animSpeed: number;
  /** multiplies dice tumbling speed */
  diceSpeed: number;
  /** skip the throw: dice pop into the tray already resolved */
  quickDice: boolean;
  diceStyle: 'ivory' | 'sapphire' | 'obsidian' | 'ember' | 'moonstone';
  /** cinematic camera framing for reveals, criticals and the boss */
  cinematics: boolean;
  cameraShake: boolean;
  /** tones down camera moves, flashes and screen shake */
  reducedMotion: boolean;
  /** 'living' = animated miniatures, 'piece' = static sculpts moved like physical game pieces */
  minis: 'living' | 'piece';
  /** UI text scale 0.9 … 1.4 */
  textScale: number;
  /** stronger tile overlays and outlines */
  highContrast: boolean;
  /** always show a faint tile grid */
  showGrid: boolean;
  /** hero / enemy speech bubbles */
  barks: boolean;
  damageNumbers: boolean;
  /** hide the table and room: only the board in a void */
  hideTable: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'balanced', autoQuality: true, dof: true,
  volumes: { master: 0.85, sfx: 0.9, music: 0.6, ambience: 0.7, voice: 0.8 },
  animSpeed: 1, diceSpeed: 1, quickDice: false, diceStyle: 'ivory',
  cinematics: true, cameraShake: true, reducedMotion: false, minis: 'living',
  textScale: 1, highContrast: false, showGrid: false, barks: true, damageNumbers: true, hideTable: false,
};

const KEY = 'tabletop-realms/settings/v1';
type Listener = (s: Settings, changed: Partial<Settings>) => void;

export class SettingsStore {
  private s: Settings;
  private listeners = new Set<Listener>();
  constructor() {
    let saved: Partial<Settings> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>; } catch { /* first run / private mode */ }
    this.s = { ...DEFAULT_SETTINGS, ...saved, volumes: { ...DEFAULT_SETTINGS.volumes, ...(saved.volumes ?? {}) } };
    if (typeof matchMedia === 'function' && saved.reducedMotion === undefined && matchMedia('(prefers-reduced-motion: reduce)').matches) this.s.reducedMotion = true;
  }
  get value(): Settings { return this.s; }
  set(patch: Partial<Settings>): void {
    this.s = { ...this.s, ...patch, volumes: { ...this.s.volumes, ...(patch.volumes ?? {}) } };
    try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch { /* storage unavailable */ }
    for (const l of this.listeners) l(this.s, patch);
  }
  reset(): void { this.set({ ...DEFAULT_SETTINGS }); }
  subscribe(l: Listener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }
}
