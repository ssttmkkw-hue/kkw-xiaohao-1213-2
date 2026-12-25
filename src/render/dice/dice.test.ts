import { describe, expect, it } from 'vitest';
import {
  DIE_SIDES, type DieType, featureForValue, getDieShape, qRotate, symmetriesMapping, topFeature, v3, valueOfFeature,
} from './polyhedra';
import { SIM_DT, type SimTray, bakeSymmetry, mulberry32, simulateThrow } from './sim';

const TYPES: DieType[] = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const TRAY: SimTray = { halfW: 2.5, halfD: 1.7, cut: 0.55, ceiling: 2.6, wallHeight: 0.555 };
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const ROLLS = Number(ENV.DICE_ROLLS ?? 240);

describe('polyhedra', () => {
  const expected: Record<DieType, { faces: number; sym: number; opp?: number }> = {
    d4: { faces: 4, sym: 12 },
    d6: { faces: 6, sym: 24, opp: 7 },
    d8: { faces: 8, sym: 24, opp: 9 },
    d10: { faces: 10, sym: 10, opp: 9 },
    d12: { faces: 12, sym: 60, opp: 13 },
    d20: { faces: 20, sym: 60, opp: 21 },
  };
  for (const t of TYPES) {
    it(`${t}: faces, numbering and symmetry group`, () => {
      const s = getDieShape(t);
      const e = expected[t];
      expect(s.faces.length).toBe(e.faces);
      expect(s.symmetries.length).toBe(e.sym);
      // every value present exactly once
      const vals = s.values.slice().sort((a, b) => a - b);
      const want = t === 'd10' ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : Array.from({ length: DIE_SIDES[t] }, (_, i) => i + 1);
      expect(vals).toEqual(want);
      // isohedral: all faces at the same distance
      for (let f = 0; f < s.faces.length; f++) expect(v3.dot(s.faceNormals[f], s.faceCenters[f])).toBeCloseTo(s.inradius, 6);
      // opposite faces sum
      if (e.opp !== undefined) {
        for (let f = 0; f < s.faces.length; f++) {
          const o = s.faceNormals.findIndex((n) => v3.dot(n, s.faceNormals[f]) < -0.9999);
          expect(o).toBeGreaterThanOrEqual(0);
          expect(s.values[f] + s.values[o]).toBe(e.opp);
        }
      }
      // every symmetry maps the hull onto itself, and the group acts transitively on the value features
      for (const g of s.symmetries) {
        for (const v of s.vertices) {
          const r = qRotate(g, v);
          expect(s.vertices.some((w) => v3.len(v3.sub(w, r)) < 1e-4)).toBe(true);
        }
      }
      for (let a = 0; a < s.values.length; a++)
        for (let b = 0; b < s.values.length; b++) expect(symmetriesMapping(s, a, b).length).toBeGreaterThan(0);
    });
  }
  it('d20 uses the standard numbering (20 touches 2, 8, 14)', () => {
    const s = getDieShape('d20');
    const f20 = s.values.indexOf(20);
    const touching = s.faces
      .map((f, i) => ({ i, shared: f.filter((v) => s.faces[f20].includes(v)).length }))
      .filter((x) => x.shared === 2)
      .map((x) => s.values[x.i])
      .sort((a, b) => a - b);
    expect(touching).toEqual([2, 8, 14]);
  });
});

describe('honest results', () => {
  for (const t of TYPES) {
    it(`${t}: ${ROLLS} throws show exactly the requested value`, () => {
      const shape = getDieShape(t);
      const rnd = mulberry32(0xc0ffee + t.length * 7919 + DIE_SIDES[t]);
      let pass = 0, attempts = 0, totalDur = 0, minDur = Infinity, maxDur = 0, impacts = 0;
      for (let r = 0; r < ROLLS; r++) {
        const count = 1 + (r % 4);
        const dice: DieType[] = Array.from({ length: count }, () => t);
        const wanted = dice.map(() => 1 + Math.floor(rnd() * DIE_SIDES[t]));
        const ang = rnd() * Math.PI * 2;
        const res = simulateThrow(dice, TRAY, {
          dirX: Math.cos(ang), dirZ: Math.sin(ang), power: rnd(), seed: (rnd() * 2 ** 32) >>> 0,
          originX: (rnd() - 0.5) * 2, originZ: (rnd() - 0.5) * 1.2,
        });
        expect(res.ok).toBe(true);
        attempts += res.attempts;
        totalDur += res.duration;
        minDur = Math.min(minDur, res.duration);
        maxDur = Math.max(maxDur, res.duration);
        impacts += res.impactCount;
        let ok = true;
        for (let i = 0; i < count; i++) {
          const want = featureForValue(shape, wanted[i]);
          const options = symmetriesMapping(shape, want, res.landed[i]);
          const g = options[Math.floor(rnd() * options.length)];
          bakeSymmetry(res, i, g);
        }
        // "playback": read the top face of the visual orientation at the last frame, and make sure
        // the dice stayed inside the tray for the whole throw
        const last = res.frames - 1;
        for (let i = 0; i < count; i++) {
          const q = (last * count + i) * 4, p = (last * count + i) * 3;
          const [feat, cos] = topFeature(shape, res.quat[q], res.quat[q + 1], res.quat[q + 2], res.quat[q + 3]);
          if (valueOfFeature(shape, feat) !== wanted[i] || cos < 0.99999) ok = false;
          if (Math.abs(res.pos[p + 1] - shape.inradius) > 1e-4) ok = false;
        }
        for (let f = 0; f < res.frames; f++)
          for (let i = 0; i < count; i++) {
            const p = (f * count + i) * 3;
            if (Math.abs(res.pos[p]) > TRAY.halfW || Math.abs(res.pos[p + 2]) > TRAY.halfD || res.pos[p + 1] < 0 || res.pos[p + 1] > TRAY.ceiling) ok = false;
          }
        if (ok) pass++;
      }
      console.log(
        `${t}: ${pass}/${ROLLS} ok · avg attempts ${(attempts / ROLLS).toFixed(2)} · duration avg ${(totalDur / ROLLS).toFixed(2)}s ` +
          `[${minDur.toFixed(2)}–${maxDur.toFixed(2)}] · impacts/roll ${(impacts / ROLLS).toFixed(1)} · dt ${SIM_DT.toFixed(4)}`,
      );
      expect(pass).toBe(ROLLS);
    });
  }
});

describe('performance', () => {
  it('pre-simulating 4 dice stays within budget', () => {
    const sets: DieType[][] = [['d20', 'd20', 'd20', 'd20'], ['d20', 'd8', 'd6', 'd10'], ['d12', 'd12', 'd4', 'd6'], ['d20']];
    for (const dice of sets) {
      // warm-up
      for (let i = 0; i < 5; i++) simulateThrow(dice, TRAY, { dirX: 0.2, dirZ: -1, power: 0.6, seed: i, originX: 0, originZ: 0.3 });
      const times: number[] = [];
      for (let i = 0; i < 40; i++) {
        const t0 = performance.now();
        simulateThrow(dice, TRAY, { dirX: Math.sin(i), dirZ: -1, power: 0.3 + (i % 7) * 0.1, seed: 1000 + i, originX: 0, originZ: 0.3 });
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      console.log(`presim ${dice.join('+')}: avg ${avg.toFixed(1)} ms · median ${times[20].toFixed(1)} · p95 ${times[37].toFixed(1)} · max ${times[39].toFixed(1)}`);
      expect(times[20]).toBeLessThan(60);
    }
  });
});
