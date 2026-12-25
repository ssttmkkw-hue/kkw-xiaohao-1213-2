import * as THREE from 'three';
import type { BoardDef, ObjectDef, TerrainKind } from '../../engine/types';
import type { Stage } from '../core/stage';
import { fbm, mulberry32, smooth, type Rng } from '../kit/noise';

export const LEVEL_H = 0.3;
/** bottom of the terrain slab (top of the wooden plinth) */
export const SLAB_BOTTOM = -0.5;
/** table surface */
export const TABLE_Y = -1.0;

/** A single interactive object on the board (door, chest, lever, NPC…). */
export interface ObjectView {
  id: string;
  group: THREE.Group;
  /** world-space point used for prompts, camera focus and VFX */
  anchor: THREE.Vector3;
  setState(state: string, animate: boolean): void;
  update?(dt: number, time: number): void;
  /** subtle rim highlight when the pointer hovers it / it is interactable */
  setHighlight?(on: boolean): void;
  dispose?(): void;
  /** standing figures (villagers, the forest spirit) expose their miniature so the presenter can direct them */
  mini?: import('../minis/mini').Mini;
}
export type ObjectFactory = (def: ObjectDef, ctx: BoardContext) => ObjectView | null;

/** A fog-of-war region (hidden room / misty glade). */
export interface RegionView {
  id: string;
  revealed: boolean;
  /** play (or skip) the reveal presentation */
  reveal(animate: boolean): void;
  update?(dt: number, time: number): void;
}

/** What every board builder returns. */
export interface BoardView {
  ctx: BoardContext;
  group: THREE.Group;
  objects: Map<string, ObjectView>;
  regions: Map<string, RegionView>;
  /** meshes the pointer ray is tested against to find tiles */
  pickMeshes: THREE.Object3D[];
  update(dt: number, time: number): void;
  dispose(): void;
}

const OUTDOOR_OFFSETS: Partial<Record<TerrainKind, number>> = {
  water: -0.42, shallows: -0.2, bridge: -0.42, path: -0.03, tree: 0.05, rock: 0.04, rough: 0.03, cobble: -0.01, fountain: -0.01, garden: 0.02,
};

/** Shared helpers for board builders: coordinate mapping, terrain height, registration of lights and animations. */
export class BoardContext {
  readonly W: number; readonly H: number;
  readonly group = new THREE.Group();
  readonly rng: Rng;
  readonly updaters: ((dt: number, time: number) => void)[] = [];
  readonly disposables: { dispose(): void }[] = [];
  readonly objects = new Map<string, ObjectView>();
  readonly regions = new Map<string, RegionView>();
  readonly pickMeshes: THREE.Object3D[] = [];
  /** amount of micro-relief noise in outdoor terrain */
  relief = 0.045;

  constructor(readonly def: BoardDef, readonly stage: Stage, seed = 7) {
    this.W = def.width; this.H = def.height;
    this.rng = mulberry32(seed);
    this.group.name = `board:${def.id}`;
  }

  inBounds(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < this.W && y < this.H; }
  kind(x: number, y: number): TerrainKind {
    if (!this.inBounds(x, y)) return 'void';
    return this.def.legend[this.def.tiles[y][x]]?.kind ?? 'void';
  }
  elev(x: number, y: number): number {
    const cx = Math.min(this.W - 1, Math.max(0, x)), cy = Math.min(this.H - 1, Math.max(0, y));
    return +this.def.elevation[cy][cx] || 0;
  }
  wx(x: number): number { return x - this.W / 2 + 0.5; }
  wz(y: number): number { return y - this.H / 2 + 0.5; }
  /** world → tile (may be out of bounds) */
  tileAt(wx: number, wz: number): { x: number; y: number } { return { x: Math.floor(wx + this.W / 2), y: Math.floor(wz + this.H / 2) }; }

  /** height a miniature stands at on this tile */
  tileTop(x: number, y: number): number {
    const k = this.kind(x, y);
    if (this.def.theme === 'crypt') return this.elev(x, y) * LEVEL_H + 0.06;
    if (k === 'bridge') return this.bridgeHeight(x, y);
    return this.heightAt(this.wx(x), this.wz(y));
  }
  /** overridden by boards with bridges */
  bridgeHeight: (x: number, y: number) => number = () => 0.14;

  tileWorld(x: number, y: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.wx(x), this.tileTop(x, y), this.wz(y));
  }

  private target(ix: number, iy: number): number {
    const cx = Math.min(this.W - 1, Math.max(0, ix)), cy = Math.min(this.H - 1, Math.max(0, iy));
    const k = this.kind(cx, cy);
    return this.elev(cx, cy) * LEVEL_H + (OUTDOOR_OFFSETS[k] ?? 0);
  }

  /** continuous outdoor terrain height at a world position */
  heightAt(wx: number, wz: number): number {
    // gentle domain warp so banks, paths and terraces meander instead of following the grid
    const wxw = wx + (fbm(wx * 0.45 + 7, wz * 0.45 + 3, 2, 2) - 0.5) * 0.4, wzw = wz + (fbm(wx * 0.45 + 19, wz * 0.45 + 11, 5, 2) - 0.5) * 0.4;
    const tx = wxw + this.W / 2 - 0.5, tz = wzw + this.H / 2 - 0.5;
    const ix = Math.floor(tx), iz = Math.floor(tz);
    const ux = smooth(0.28, 0.72, tx - ix), uz = smooth(0.28, 0.72, tz - iz);
    const a = this.target(ix, iz), b = this.target(ix + 1, iz), c = this.target(ix, iz + 1), d = this.target(ix + 1, iz + 1);
    let h = (a * (1 - ux) + b * ux) * (1 - uz) + (c * (1 - ux) + d * ux) * uz;
    const k = this.kind(Math.round(tx), Math.round(tz));
    const flat = k === 'path' || k === 'cobble' || k === 'building' || k === 'floor' || k === 'stairs' || k === 'fountain' ? 0.25 : k === 'water' || k === 'shallows' || k === 'bridge' ? 0.5 : 1;
    h += (fbm(wx * 0.9 + 31, wz * 0.9 + 17, 0, 3) - 0.5) * 2 * this.relief * flat;
    return h;
  }

  onUpdate(fn: (dt: number, time: number) => void): void { this.updaters.push(fn); }

  /** add a warm practical light whose intensity follows the atmosphere (lanterns, windows, torches) */
  addLight(color: THREE.ColorRepresentation, intensity: number, distance: number, pos: THREE.Vector3, flicker = 0.12, parent: THREE.Object3D = this.group): THREE.PointLight {
    const l = new THREE.PointLight(color, intensity, distance, 1.6);
    l.position.copy(pos);
    parent.add(l);
    this.stage.addPractical(l, flicker);
    return l;
  }

  view(): BoardView {
    return {
      ctx: this, group: this.group, objects: this.objects, regions: this.regions, pickMeshes: this.pickMeshes,
      update: (dt, time) => {
        for (const u of this.updaters) u(dt, time);
        for (const o of this.objects.values()) o.update?.(dt, time);
        for (const r of this.regions.values()) r.update?.(dt, time);
      },
      dispose: () => {
        this.group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
        });
        for (const d of this.disposables) d.dispose();
        this.group.removeFromParent();
      },
    };
  }
}

/** rotate a facing (quarter turns, 0 = south/+z) into a Y rotation */
export const facingToRot = (f = 0) => -f * Math.PI / 2;
