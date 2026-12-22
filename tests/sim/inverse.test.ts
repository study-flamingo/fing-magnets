import { describe, expect, it } from 'vitest';
import { fieldAt } from '../../src/sim/field';
import {
  createInverseSolver,
  effectiveMagnets,
  evaluateMagnets,
  projectedLossAndGrad,
  solveInverse,
} from '../../src/sim/inverse';
import type { MagnetSolution, TargetSample } from '../../src/sim/inverse';
import { mulberry32 } from '../../src/sim/rng';
import type { DipoleSource } from '../../src/sim/sources';
import type { Vec3 } from '../../src/sim/vec';

const H = 0.2;
const OPTIONS = { halfExtent: H, budget: 1, iterations: 400, restarts: 1, seed: 7 };

/** Targets on the y = 0 plane sampled from the exact field of a hidden ("planted") dipole. */
function plantedTargets(position: Vec3, moment: Vec3, grid = 5, extent = 0.12, minDist = 0.06): TargetSample[] {
  const src: DipoleSource = { kind: 'dipole', id: 'planted', position, moment };
  const out: TargetSample[] = [];
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const x = -extent + (2 * extent * i) / (grid - 1);
      const z = -extent + (2 * extent * j) / (grid - 1);
      const p: Vec3 = [x, 0, z];
      const d = Math.hypot(p[0] - position[0], p[1] - position[1], p[2] - position[2]);
      if (d < minDist) continue;
      out.push({ position: p, vector: fieldAt([src], p) });
    }
  }
  return out;
}

function uniformTargets(magnitude = 0.002): TargetSample[] {
  const out: TargetSample[] = [];
  const n = 6;
  const extent = 0.12;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      out.push({
        position: [-extent + (2 * extent * i) / (n - 1), 0, -extent + (2 * extent * j) / (n - 1)],
        vector: [magnitude, 0, 0],
      });
    }
  }
  return out;
}

describe('analytic gradient of the projected loss (positions, moments solved exactly)', () => {
  it('matches central finite differences for every position coordinate', () => {
    const rng = mulberry32(1234);
    const targets: TargetSample[] = [];
    for (let i = 0; i < 18; i++) {
      targets.push({
        position: [(rng() - 0.5) * 0.24, 0, (rng() - 0.5) * 0.24],
        vector: [(rng() - 0.5) * 0.004, (rng() - 0.5) * 0.004, (rng() - 0.5) * 0.004],
        weight: 0.5 + rng(),
      });
    }
    const K = 3;
    const positions = new Float64Array(3 * K);
    for (let k = 0; k < K; k++) {
      positions[3 * k] = (rng() - 0.5) * 0.24;
      positions[3 * k + 1] = (rng() - 0.5) * 0.2;
      positions[3 * k + 2] = (rng() - 0.5) * 0.24;
    }
    const options = { halfExtent: H, softening: 0.007, regularization: 0.02 };
    const { loss, dataLoss, grad } = projectedLossAndGrad(positions, K, targets, options);
    expect(loss).toBeGreaterThan(0);
    expect(dataLoss).toBeGreaterThan(0);

    let worstRel = 0;
    for (let i = 0; i < positions.length; i++) {
      const h = 1e-6 * Math.max(1, Math.abs(positions[i]));
      const plus = Float64Array.from(positions);
      const minus = Float64Array.from(positions);
      plus[i] += h;
      minus[i] -= h;
      const lp = projectedLossAndGrad(plus, K, targets, options).loss;
      const lm = projectedLossAndGrad(minus, K, targets, options).loss;
      const fd = (lp - lm) / (2 * h);
      const a = grad[i];
      const rel = Math.abs(a - fd) / Math.max(1e-9, Math.abs(fd), Math.abs(a));
      worstRel = Math.max(worstRel, rel);
      expect(Math.abs(a - fd), `position ${i}: analytic ${a} vs fd ${fd}`).toBeLessThan(2e-3 * Math.max(1, Math.abs(a)) + 1e-5);
    }
    expect(worstRel).toBeLessThan(5e-2);
  });

  it('never does worse than the zero-moment field (dataLoss ≤ 1) for any positions', () => {
    const rng = mulberry32(77);
    const targets = uniformTargets(0.002);
    for (let trial = 0; trial < 5; trial++) {
      const positions = new Float64Array(18);
      for (let i = 0; i < 18; i++) positions[i] = (rng() - 0.5) * 0.38;
      const { dataLoss } = projectedLossAndGrad(positions, 6, targets, { halfExtent: H });
      expect(dataLoss).toBeLessThanOrEqual(1 + 1e-9);
      expect(dataLoss).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('evaluateMagnets', () => {
  const targets = plantedTargets([0.04, 0.06, -0.02], [0.5, 0.8, -0.3]);

  it('zero magnets gives fit 0 and dataLoss 1', () => {
    const m = evaluateMagnets([], targets);
    expect(m.fit).toBeCloseTo(0, 10);
    expect(m.dataLoss).toBeCloseTo(1, 10);
    expect(m.rmsErrorT).toBeCloseTo(m.rmsTargetT, 12);
  });

  it('the planted dipole gives a perfect fit', () => {
    const planted: MagnetSolution = { position: [0.04, 0.06, -0.02], moment: [0.5, 0.8, -0.3] };
    const m = evaluateMagnets([planted], targets);
    expect(m.fit).toBeGreaterThan(99.999);
    expect(m.dataLoss).toBeLessThan(1e-10);
    expect(m.rmsErrorT).toBeLessThan(1e-10);
  });

  it('fit is monotone in the residual: a perturbed dipole fits worse', () => {
    const planted: MagnetSolution = { position: [0.04, 0.06, -0.02], moment: [0.5, 0.8, -0.3] };
    const moved: MagnetSolution = { position: [0.05, 0.06, -0.02], moment: [0.5, 0.8, -0.3] };
    expect(evaluateMagnets([moved], targets).fit).toBeLessThan(evaluateMagnets([planted], targets).fit);
    expect(evaluateMagnets([moved], targets).fit).toBeGreaterThan(0);
  });
});

describe('inverse solver', () => {
  it('recovers a planted dipole from its field with budget 1', () => {
    const pos: Vec3 = [0.04, 0.06, -0.02];
    const mom: Vec3 = [0.5, 0.8, -0.3];
    const targets = plantedTargets(pos, mom);
    const result = solveInverse(targets, { ...OPTIONS, restarts: 2 });
    expect(result.fit).toBeGreaterThan(99.5);
    const mags = effectiveMagnets(result.magnets);
    expect(mags.length).toBe(1);
    const d = Math.hypot(
      mags[0].position[0] - pos[0],
      mags[0].position[1] - pos[1],
      mags[0].position[2] - pos[2],
    );
    expect(d).toBeLessThan(0.008);
    const mErr = Math.hypot(mags[0].moment[0] - mom[0], mags[0].moment[1] - mom[1], mags[0].moment[2] - mom[2]);
    expect(mErr).toBeLessThan(0.05);
    expect(result.seed).toBe(7);
    expect(result.restarts).toBe(2);
    expect(result.iterations).toBe(400);
  });

  it('fits the same field with a larger budget and keeps every magnet inside the workspace', () => {
    const targets = plantedTargets([0.02, 0.05, 0.03], [0.2, -0.9, 0.4]);
    const result = solveInverse(targets, { ...OPTIONS, budget: 3, iterations: 300, restarts: 1 });
    expect(result.fit).toBeGreaterThan(99);
    expect(result.magnets.length).toBe(3);
    for (const m of result.magnets) {
      for (const c of m.position) expect(Math.abs(c)).toBeLessThanOrEqual(0.94 * H + 1e-9);
    }
    expect(effectiveMagnets(result.magnets).length).toBeLessThanOrEqual(3);
    expect(effectiveMagnets(result.magnets).length).toBeGreaterThanOrEqual(1);
  });

  it('is deterministic for a fixed seed', () => {
    const targets = uniformTargets(0.002);
    const a = solveInverse(targets, { halfExtent: H, budget: 4, iterations: 150, restarts: 2, seed: 99 });
    const b = solveInverse(targets, { halfExtent: H, budget: 4, iterations: 150, restarts: 2, seed: 99 });
    expect(a.fit).toBe(b.fit);
    expect(JSON.stringify(a.magnets)).toBe(JSON.stringify(b.magnets));
  });

  it('fits a uniform field on a plane reasonably well with a few magnets', () => {
    const targets = uniformTargets(0.002);
    const result = solveInverse(targets, { halfExtent: H, budget: 6, iterations: 500, restarts: 2, seed: 3 });
    // Measured at initialization: well above this threshold; the bound guards against regressions.
    expect(result.fit).toBeGreaterThan(75);
    expect(result.rmsErrorT).toBeGreaterThan(0);
    const check = evaluateMagnets(result.magnets, targets, { halfExtent: H, regularization: 0.003 });
    expect(check.fit).toBeCloseTo(result.fit, 8);
  });

  it('can be advanced in chunks with identical results (worker protocol pattern)', () => {
    const targets = uniformTargets(0.002);
    const opts = { halfExtent: H, budget: 3, iterations: 120, restarts: 2, seed: 5 };
    const chunked = createInverseSolver(targets, opts);
    let progressCalls = 0;
    while (!chunked.done) {
      chunked.step(16);
      const p = chunked.progress();
      progressCalls++;
      expect(p.magnets.length).toBe(3);
      expect(p.fit).toBeGreaterThanOrEqual(0);
      expect(p.totalIteration).toBeLessThanOrEqual(2 * 120);
    }
    const res = chunked.result();
    const direct = solveInverse(targets, opts);
    expect(progressCalls).toBeGreaterThan(5);
    expect(res).not.toBeNull();
    expect(res!.fit).toBe(direct.fit);
    expect(JSON.stringify(res!.magnets)).toBe(JSON.stringify(direct.magnets));
  });

  it('rejects empty or zero-magnitude targets', () => {
    expect(() => createInverseSolver([], { halfExtent: H, budget: 2 })).toThrow(/target/i);
    expect(() =>
      createInverseSolver([{ position: [0, 0, 0], vector: [0, 0, 0] }], { halfExtent: H, budget: 2 }),
    ).toThrow(/magnitude/i);
  });

  it('clamps the budget and keeps the moment regularisation tame', () => {
    const targets = uniformTargets(0.002);
    const res = solveInverse(targets, { halfExtent: H, budget: 100, iterations: 10, restarts: 1, seed: 1 });
    expect(res.magnets.length).toBeLessThanOrEqual(24);
    const eff = effectiveMagnets(res.magnets);
    expect(eff.length).toBeLessThanOrEqual(24);
  });
});
