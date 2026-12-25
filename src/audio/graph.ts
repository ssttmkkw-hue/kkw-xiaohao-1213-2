/**
 * The mixer. Builds buses, reverbs and the master chain on ANY BaseAudioContext and exposes the whole
 * engine surface with explicit times — the live `AudioEngine` drives it from a timer, the verification
 * page drives it inside OfflineAudioContexts.
 *
 *   voices ─► [category bus: dry + open-air send + crypt send] ─► master ─► compressor ─► soft-clip ─► out
 *                                   │                 │
 *                           open-air convolver   crypt convolver          (both impulse responses generated)
 */
import { Kit, clamp, cutVoice, type Dest, type Rng, type Spawned } from './kit';
import { SFX, SFX_ROLES, sfxTrim, type SfxName } from './sfx';
import { AmbienceGroup, type AmbiencePreset, type Space } from './ambience';
import { MusicPlayer, type MusicTrack } from './music';
import { speak } from './voice';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SfxOptions {
  position?: Vec3;
  volume?: number;
  pitch?: number;
  delay?: number;
  strength?: number;
}

export interface Volumes {
  master: number;
  sfx: number;
  music: number;
  ambience: number;
  voice: number;
}

export const DEFAULT_VOLUMES: Volumes = { master: 0.85, sfx: 0.9, music: 0.6, ambience: 0.7, voice: 0.8 };

type Cat = 'sfx' | 'music' | 'ambience' | 'voice';
const CATS: Cat[] = ['sfx', 'music', 'ambience', 'voice'];

/** Simultaneous SFX voices before low-priority sounds are dropped or stolen. */
export const MAX_SFX_VOICES = 24;
/**
 * Trigger budget (token bucket): a burst of TRIGGER_BURST sounds is always fine, sustained triggering
 * is limited to TRIGGER_RATE per second. Story beats and big impacts (priority ≥ 3) may overdraw a little.
 */
const TRIGGER_BURST = 16;
const TRIGGER_RATE = 40;
const TRIGGER_OVERDRAFT = 6;
/** Net gain of the compressor's built-in make-up at low level is undone by this (measured; see dev page). */
const COMP_COMPENSATION = 0.59;
/** How far the music dips for a full-strength duck (1 → about -4.5 dB). */
const DUCK_DEPTH = 0.4;

interface Bus {
  dry: GainNode;
  open: GainNode;
  crypt: GainNode;
}

interface ActiveVoice extends Spawned {
  prio: number;
}

export interface GraphStats {
  sfxVoices: number;
  pendingReaps: number;
  dying: number;
  ambience: AmbiencePreset;
  music: MusicTrack;
  pluckCache: number;
  dropped: number;
  stolen: number;
}

export class AudioGraph {
  readonly ctx: BaseAudioContext;
  readonly kit: Kit;

  private vols: Volumes;
  private trims: Partial<Record<string, number>> | null = null;
  private master: GainNode;
  private chain: AudioNode[] = [];
  private bus: Record<Cat, Bus>;
  private revOpen: ConvolverNode;
  private revCrypt: ConvolverNode | null = null;
  private revCryptOut: GainNode;

  private sfxDest: Dest;
  private voiceDest: Dest;
  private spaceGains: { open: GainNode[]; crypt: GainNode[] } = { open: [], crypt: [] };
  private bleed: GainNode;
  private ducks: GainNode[] = [];
  private musicIn: { dry: GainNode; open: GainNode; crypt: GainNode };
  private duckUntil = 0;
  private duckAmt = 0;

  private amb: AmbienceGroup | null = null;
  private ambName: AmbiencePreset = 'none';
  private mus: MusicPlayer | null = null;
  private musName: MusicTrack = 'none';
  private dying: Array<{ at: number; g: { dispose(): void } }> = [];
  private space: Space = 'open';

  private voices: ActiveVoice[] = [];
  private lastTrig: Partial<Record<SfxName, number>> = {};
  private speaking: Spawned | null = null;
  private tokens = TRIGGER_BURST;
  private tokenT = -1;
  private lastListener = [NaN, NaN, NaN, NaN, NaN, NaN];
  private dropped = 0;
  private stolen = 0;
  private disposed = false;

  /**
   * `trims` overrides the calibrated per-sound gains and `reverb: false` mutes both rooms — both exist
   * for the verification page (calibration and dry cut-off checks).
   */
  constructor(ctx: BaseAudioContext, opts: { rand?: Rng; volumes?: Partial<Volumes>; trims?: Partial<Record<string, number>>; reverb?: boolean } = {}) {
    this.ctx = ctx;
    this.kit = new Kit(ctx, opts.rand);
    this.vols = { ...DEFAULT_VOLUMES, ...opts.volumes };
    this.trims = opts.trims ?? null;
    const revLevel = opts.reverb === false ? 0 : 0.9;
    const g = (v = 1): GainNode => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };

    // ── master chain ──
    this.master = g(this.vols.master);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    const post = g(COMP_COMPENSATION * 0.5); // ×0.5: head-room into the clipper, whose curve spans ±2
    const clip = ctx.createWaveShaper();
    clip.curve = softClipCurve();
    this.master.connect(comp);
    comp.connect(post);
    post.connect(clip);
    clip.connect(ctx.destination);
    this.chain = [this.master, comp, post, clip];

    // ── reverbs ──
    this.revOpen = ctx.createConvolver();
    this.revOpen.buffer = this.kit.reverbIR('open');
    const revOpenOut = g(revLevel);
    this.revOpen.connect(revOpenOut);
    revOpenOut.connect(this.master);
    this.revCryptOut = g(revLevel);
    this.revCryptOut.connect(this.master);
    this.chain.push(this.revOpen, revOpenOut, this.revCryptOut);

    // ── category buses ──
    const mkBus = (v: number): Bus => {
      const b: Bus = { dry: g(v), open: g(v), crypt: g(v) };
      b.dry.connect(this.master);
      b.open.connect(this.revOpen);
      this.chain.push(b.dry, b.open, b.crypt);
      return b;
    };
    this.bus = { sfx: mkBus(this.vols.sfx), music: mkBus(this.vols.music), ambience: mkBus(this.vols.ambience), voice: mkBus(this.vols.voice) };

    // sfx + voice follow the current "space": their reverb send cross-fades between the two rooms
    const spaced = (b: Bus): Dest => {
      const dry = g(), wet = g(), toOpen = g(1), toCrypt = g(0);
      dry.connect(b.dry);
      wet.connect(toOpen);
      wet.connect(toCrypt);
      toOpen.connect(b.open);
      toCrypt.connect(b.crypt);
      this.spaceGains.open.push(toOpen);
      this.spaceGains.crypt.push(toCrypt);
      this.chain.push(dry, wet, toOpen, toCrypt);
      return { dry, wet };
    };
    this.sfxDest = spaced(this.bus.sfx);
    this.voiceDest = spaced(this.bus.voice);
    this.bleed = g(0.25);
    this.bleed.connect(this.sfxDest.dry);
    this.chain.push(this.bleed);

    // music passes through duck gains (dry and both sends move together)
    this.musicIn = { dry: g(), open: g(), crypt: g() };
    this.musicIn.dry.connect(this.bus.music.dry);
    this.musicIn.open.connect(this.bus.music.open);
    this.musicIn.crypt.connect(this.bus.music.crypt);
    this.ducks = [this.musicIn.dry, this.musicIn.open, this.musicIn.crypt];
    this.chain.push(...this.ducks);
  }

  // ─────────────────────────────────────────── settings ───────────────────────────────────────────

  setVolumes(v: Partial<Volumes>): void {
    const t = this.ctx.currentTime;
    for (const key of Object.keys(v) as Array<keyof Volumes>) {
      const val = v[key];
      if (typeof val !== 'number' || !isFinite(val)) continue;
      this.vols[key] = clamp(val, 0, 1);
    }
    this.master.gain.setTargetAtTime(this.vols.master, t, 0.03);
    for (const c of CATS) {
      const b = this.bus[c];
      for (const n of [b.dry, b.open, b.crypt]) n.gain.setTargetAtTime(this.vols[c], t, 0.03);
    }
  }

  getVolumes(): Volumes {
    return { ...this.vols };
  }

  setListener(pos: Vec3, fwd: Vec3): void {
    const L = this.lastListener;
    const vals = [pos.x, pos.y, pos.z, fwd.x, fwd.y, fwd.z];
    let changed = false;
    for (let i = 0; i < 6; i++) {
      if (!isFinite(vals[i])) return;
      if (!(Math.abs(vals[i] - L[i]) < 1e-3)) changed = true;
    }
    if (!changed) return;
    this.lastListener = vals;
    const len = Math.hypot(fwd.x, fwd.y, fwd.z);
    if (len < 1e-6) return;
    const l = this.ctx.listener;
    // an "up" that is never parallel to forward (the camera often looks steeply down at the table)
    const steep = Math.abs(fwd.y / len) > 0.98;
    const ux = 0, uy = steep ? 0 : 1, uz = steep ? -1 : 0;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x / len; l.forwardY.value = fwd.y / len; l.forwardZ.value = fwd.z / len;
      l.upX.value = ux; l.upY.value = uy; l.upZ.value = uz;
    } else {
      // older Safari / Firefox
      const legacy = l as unknown as { setPosition?(x: number, y: number, z: number): void; setOrientation?(a: number, b: number, c: number, d: number, e: number, f: number): void };
      legacy.setPosition?.(pos.x, pos.y, pos.z);
      legacy.setOrientation?.(fwd.x / len, fwd.y / len, fwd.z / len, ux, uy, uz);
    }
  }

  private ensureCrypt(): void {
    if (this.revCrypt) return;
    const c = this.ctx.createConvolver();
    c.buffer = this.kit.reverbIR('crypt');
    for (const cat of CATS) this.bus[cat].crypt.connect(c);
    c.connect(this.revCryptOut);
    this.revCrypt = c;
    this.chain.push(c);
  }

  private setSpace(space: Space, t: number, fade: number): void {
    if (space === 'crypt') this.ensureCrypt();
    this.space = space;
    const tau = Math.max(0.01, fade / 3.5);
    for (const n of this.spaceGains.open) n.gain.setTargetAtTime(space === 'open' ? 1 : 0, t, tau);
    for (const n of this.spaceGains.crypt) n.gain.setTargetAtTime(space === 'crypt' ? 1 : 0, t, tau);
  }

  // ───────────────────────────────────────────── SFX ─────────────────────────────────────────────

  sfx(name: SfxName, opts: SfxOptions = {}, at?: number): void {
    if (this.disposed) return;
    const def = SFX[name];
    if (!def) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const delay = typeof opts.delay === 'number' && isFinite(opts.delay) ? Math.max(0, opts.delay) : 0;
    const t = (at ?? now + 0.004) + delay;

    // merge machine-gun repeats of the same sound
    const last = this.lastTrig[name];
    if (last !== undefined && Math.abs(t - last) < (def.gap ?? 0.02)) return;
    this.lastTrig[name] = t;

    const role = SFX_ROLES[def.role];
    // trigger budget
    if (t > this.tokenT) {
      if (this.tokenT >= 0) this.tokens = Math.min(TRIGGER_BURST, this.tokens + (t - this.tokenT) * TRIGGER_RATE);
      this.tokenT = t;
    }
    if (this.tokens < 1 && (role.prio < 3 || this.tokens < 1 - TRIGGER_OVERDRAFT)) {
      this.dropped++;
      return;
    }
    this.tokens -= 1;

    this.pruneVoices(now);
    if (this.voices.length >= MAX_SFX_VOICES) {
      let vi = 0;
      for (let i = 1; i < this.voices.length; i++) {
        const a = this.voices[i], b = this.voices[vi];
        if (a.prio < b.prio || (a.prio === b.prio && a.end < b.end)) vi = i;
      }
      const victim = this.voices[vi];
      if (victim.prio > role.prio) {
        this.dropped++;
        return;
      }
      cutVoice(victim, now);
      this.voices.splice(vi, 1);
      this.stolen++;
    }

    const s = clamp(typeof opts.strength === 'number' && isFinite(opts.strength) ? opts.strength : 0.8, 0, 1);
    const vol = clamp(typeof opts.volume === 'number' && isFinite(opts.volume) ? opts.volume : 1, 0, 2);
    const pitch = clamp(typeof opts.pitch === 'number' && isFinite(opts.pitch) ? opts.pitch : 1, 0.25, 4);
    let gain = (this.trims?.[name] ?? sfxTrim(name)) * vol * (0.3 + 0.7 * s);

    let via: PannerNode | undefined;
    const p = opts.position;
    if (p && isFinite(p.x) && isFinite(p.y) && isFinite(p.z)) {
      via = ctx.createPanner();
      via.panningModel = 'equalpower';
      via.distanceModel = 'inverse';
      // gentle: full level out to 14 units, about -3 dB at 30, -5.5 dB at 50 (the table is ~30 wide)
      via.refDistance = 14;
      via.rolloffFactor = 0.35;
      via.maxDistance = 400;
      if (via.positionX) {
        via.positionX.value = p.x; via.positionY.value = p.y; via.positionZ.value = p.z;
      } else {
        (via as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(p.x, p.y, p.z);
      }
      gain *= 1.05; // with the centre bleed this matches the level of a non-positional sound
    }

    let res: Spawned;
    try {
      res = this.kit.spawn(this.sfxDest, t, { gain, wet: def.rev, s, pitch, via }, def.fn);
    } catch {
      return; // never let a synthesis hiccup surface in the game loop
    }
    if (via) res.out.connect(this.bleed);
    this.voices.push({ out: res.out, end: res.end, srcs: res.srcs, prio: role.prio });
    if (def.duck) this.duck(def.duck * clamp(vol * (0.3 + 0.7 * s), 0, 1), t, Math.min(1.6, (res.end - t) * 0.6));
  }

  private pruneVoices(now: number): void {
    const v = this.voices;
    let w = 0;
    for (let i = 0; i < v.length; i++) if (v[i].end >= now) v[w++] = v[i];
    v.length = w;
  }

  /** Dip the music by `amount` (0..1) from `t`, holding for `hold` seconds before easing back. */
  duck(amount: number, t: number, hold: number): void {
    if (amount <= 0.01) return;
    const until = t + hold;
    const overlapping = t < this.duckUntil;
    if (overlapping && amount <= this.duckAmt && until <= this.duckUntil) return;
    const amt = overlapping ? Math.max(amount, this.duckAmt) : amount;
    const end = overlapping ? Math.max(until, this.duckUntil) : until;
    for (const n of this.ducks) {
      // drop the pending "ease back" of an earlier duck; an in-flight approach simply continues
      if (overlapping) n.gain.cancelScheduledValues(Math.max(t, this.ctx.currentTime));
      n.gain.setTargetAtTime(1 - amt * DUCK_DEPTH, t, 0.04);
      n.gain.setTargetAtTime(1, end, 0.35);
    }
    this.duckAmt = amt;
    this.duckUntil = end;
  }

  // ───────────────────────────────────── ambience & music ─────────────────────────────────────

  setAmbience(preset: AmbiencePreset, fadeSec = 2.5, at?: number): void {
    if (this.disposed || preset === this.ambName) return;
    const t = at ?? this.ctx.currentTime + 0.01;
    const fade = Math.max(0, fadeSec);
    if (this.amb) {
      const g = this.amb;
      this.dying.push({ at: g.release(t, Math.max(0.05, fade)), g });
      this.amb = null;
    }
    this.ambName = preset;
    if (preset === 'none') return;
    const def = { space: preset === 'crypt' || preset === 'crypt_boss' ? ('crypt' as Space) : ('open' as Space) };
    this.setSpace(def.space, t, fade);
    const b = this.bus.ambience;
    this.amb = new AmbienceGroup(this.kit, preset, b.dry, def.space === 'crypt' ? b.crypt : b.open, t, fade);
  }

  setMusic(track: MusicTrack, fadeSec = 2, at?: number): void {
    if (this.disposed || track === this.musName) return;
    const t = at ?? this.ctx.currentTime + 0.01;
    const fade = Math.max(0, fadeSec);
    if (this.mus) {
      const m = this.mus;
      this.dying.push({ at: m.release(t, Math.max(0.05, fade)), g: m });
      this.mus = null;
    }
    this.musName = track;
    if (track === 'none') return;
    const crypt = track === 'crypt' || track === 'boss';
    if (crypt) this.ensureCrypt();
    this.mus = new MusicPlayer(this.kit, track, this.musicIn.dry, crypt ? this.musicIn.crypt : this.musicIn.open, t, fade);
  }

  get ambience(): AmbiencePreset {
    return this.ambName;
  }
  get music(): MusicTrack {
    return this.musName;
  }

  // ──────────────────────────────────────────── voice ────────────────────────────────────────────

  voice(speaker: string, text: string, at?: number): void {
    if (this.disposed) return;
    const t = at ?? this.ctx.currentTime + 0.01;
    this.stopVoice(t);
    try {
      this.speaking = speak(this.kit, this.voiceDest, t, String(speaker), String(text ?? ''));
    } catch {
      this.speaking = null;
      return;
    }
    const len = this.speaking.end - t;
    if (len > 0.3) this.duck(0.25, t, len * 0.9);
  }

  stopVoice(at?: number): void {
    const sp = this.speaking;
    if (!sp) return;
    const t = at ?? this.ctx.currentTime;
    // fade and stop the remaining syllables (the sub-mix itself is reaped at its natural end)
    if (sp.end > t) cutVoice(sp, t);
    this.speaking = null;
  }

  // ─────────────────────────────────────────── upkeep ───────────────────────────────────────────

  /** Schedule ambience + music up to `horizon` seconds ahead and release finished voices. */
  pump(horizon = 1.5): void {
    if (this.disposed) return;
    const now = this.ctx.currentTime;
    const to = now + horizon;
    this.amb?.schedule(now, to);
    this.mus?.schedule(now, to);
    if (this.dying.length) {
      this.dying = this.dying.filter((d) => {
        if (d.at > now) return true;
        d.g.dispose();
        return false;
      });
    }
    this.kit.sweep(now);
    this.pruneVoices(now);
  }

  stats(): GraphStats {
    return {
      sfxVoices: this.voices.length,
      pendingReaps: this.kit.pending,
      dying: this.dying.length,
      ambience: this.ambName,
      music: this.musName,
      pluckCache: this.kit.pluckCacheSize,
      dropped: this.dropped,
      stolen: this.stolen,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.amb?.dispose();
    this.mus?.dispose();
    for (const d of this.dying) d.g.dispose();
    this.dying = [];
    this.amb = null;
    this.mus = null;
    this.kit.sweep(Infinity);
    for (const n of this.chain) {
      try { n.disconnect(); } catch { /* */ }
    }
  }
}

/**
 * Final safety: transparent below ~0.7, then a tanh shoulder that can never exceed 0.96.
 * The curve covers an input range of ±2 (the node is fed at half level).
 */
function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const k = 0.7, L = 0.96;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(x);
    const y = a <= k ? a : k + (L - k) * Math.tanh((a - k) / (L - k));
    c[i] = Math.sign(x) * y;
  }
  return c;
}
