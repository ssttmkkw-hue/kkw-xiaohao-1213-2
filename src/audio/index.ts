/**
 * Tabletop Realms audio — public surface.
 *
 * Everything is synthesised at runtime with the Web Audio API (no audio files). The engine is safe to
 * construct and call at any time: before `unlock()` every method is a no-op (the wanted ambience and
 * music are remembered and start on unlock), and if Web Audio is missing nothing ever throws.
 *
 *   const audio = new AudioEngine();
 *   window.addEventListener('pointerdown', () => audio.unlock(), { once: true });
 *   audio.setAmbience('village_day'); audio.setMusic('village');
 *   audio.sfx('dice_hit', { position: die.position, strength: impact });
 */
import { AudioGraph, DEFAULT_VOLUMES, type GraphStats, type SfxOptions, type Vec3, type Volumes } from './graph';
import type { SfxName } from './sfx';
import type { AmbiencePreset } from './ambience';
import type { MusicTrack } from './music';

export type { SfxName } from './sfx';
export { SFX_NAMES } from './sfx';
export type { SfxOptions, Volumes } from './graph';
export type { AmbiencePreset } from './ambience';
export type { MusicTrack } from './music';
export { SPEAKER_NAMES } from './voice';

/** How far ahead ambience/music are scheduled, and how often the scheduler runs. */
const LOOKAHEAD_SEC = 1.5;
const TICK_MS = 110;

export interface AudioEngineStats extends GraphStats {
  state: string;
  time: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private graph: AudioGraph | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private vols: Volumes = { ...DEFAULT_VOLUMES };
  private wantAmbience: AmbiencePreset = 'none';
  private wantMusic: MusicTrack = 'none';
  private listener: { pos: Vec3; fwd: Vec3 } | null = null;
  private paused = false;
  private disposed = false;

  /** True once the AudioContext exists and is running. */
  get ready(): boolean {
    return !!this.graph && !!this.ctx && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture; creates / resumes the AudioContext. Safe to call repeatedly. */
  async unlock(): Promise<void> {
    if (this.disposed) return;
    try {
      if (!this.ctx) {
        const w = globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
        const AC = w.AudioContext ?? w.webkitAudioContext;
        if (!AC) return;
        const ctx = new AC({ latencyHint: 'interactive' });
        const graph = new AudioGraph(ctx, { volumes: this.vols });
        this.ctx = ctx;
        this.graph = graph;
        if (this.listener) graph.setListener(this.listener.pos, this.listener.fwd);
        // queued before unlock: bring them in gently
        graph.setAmbience(this.wantAmbience, 1.5);
        graph.setMusic(this.wantMusic, 1.5);
      }
      if (!this.paused && this.ctx.state !== 'running') await this.ctx.resume();
      if (!this.paused) this.startTimer();
    } catch {
      /* audio unavailable — stay silent */
    }
  }

  setVolumes(v: Partial<Volumes>): void {
    for (const key of Object.keys(v) as Array<keyof Volumes>) {
      const val = v[key];
      if (typeof val === 'number' && isFinite(val)) this.vols[key] = Math.min(1, Math.max(0, val));
    }
    this.safe((g) => g.setVolumes(this.vols));
  }

  /** Camera position + forward vector; cheap enough to call every frame. */
  setListener(pos: Vec3, forward: Vec3): void {
    this.listener = { pos: { x: pos.x, y: pos.y, z: pos.z }, fwd: { x: forward.x, y: forward.y, z: forward.z } };
    this.safe((g) => g.setListener(pos, forward));
  }

  /** Play a sound. Positional (PannerNode) when `opts.position` is given. */
  sfx(name: SfxName, opts?: SfxOptions): void {
    if (!this.ready) return;
    this.safe((g) => g.sfx(name, opts));
  }

  setAmbience(preset: AmbiencePreset, fadeSec?: number): void {
    this.wantAmbience = preset;
    this.safe((g) => {
      g.setAmbience(preset, fadeSec);
      g.pump(LOOKAHEAD_SEC);
    });
  }

  setMusic(track: MusicTrack, fadeSec?: number): void {
    this.wantMusic = track;
    this.safe((g) => {
      g.setMusic(track, fadeSec);
      g.pump(LOOKAHEAD_SEC);
    });
  }

  /** Stylised speech: soft syllable blips in the speaker's voice, paced to the text. */
  voice(speaker: string, text: string): void {
    if (!this.ready) return;
    this.safe((g) => g.voice(speaker, text));
  }

  stopVoice(): void {
    this.safe((g) => g.stopVoice());
  }

  /** Pause all audio (pause menu / tab hidden). */
  suspend(): void {
    this.paused = true;
    this.stopTimer();
    try {
      void this.ctx?.suspend().catch(() => undefined);
    } catch { /* */ }
  }

  resume(): void {
    this.paused = false;
    if (!this.ctx || this.disposed) return;
    try {
      void this.ctx.resume().then(() => this.startTimer()).catch(() => undefined);
    } catch { /* */ }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTimer();
    try { this.graph?.dispose(); } catch { /* */ }
    try { void this.ctx?.close().catch(() => undefined); } catch { /* */ }
    this.graph = null;
    this.ctx = null;
  }

  /** Diagnostics for dev tools / tests (voice counts, scheduler state). Not part of the game-facing API. */
  stats(): AudioEngineStats | null {
    if (!this.graph || !this.ctx) return null;
    return { ...this.graph.stats(), state: this.ctx.state, time: this.ctx.currentTime };
  }

  private safe(fn: (g: AudioGraph) => void): void {
    const g = this.graph;
    if (!g || this.disposed) return;
    try { fn(g); } catch { /* audio must never break the game */ }
  }

  private startTimer(): void {
    if (this.timer !== null || this.disposed || !this.graph) return;
    const tick = (): void => {
      if (this.ctx && this.ctx.state === 'running') this.safe((g) => g.pump(LOOKAHEAD_SEC));
    };
    tick();
    this.timer = setInterval(tick, TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
