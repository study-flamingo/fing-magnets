import { describe, expect, it } from 'vitest';
import { fieldAt } from '../../src/sim/field';
import { traceFieldLines } from '../../src/sim/fieldlines';
import { solveInverse } from '../../src/sim/inverse';
import type { TargetSample } from '../../src/sim/inverse';
import type { Source } from '../../src/sim/sources';

/**
 * Budget guards from PLAN.md §7. Thresholds are loose (shared/CI machines vary); the printed numbers are the
 * measurements recorded in docs/physics.md.
 */
const H = 0.2;

function uniformTargets(count = 96): TargetSample[] {
  const out: TargetSample[] = [];
  const cols = 12;
  const rows = count / cols;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      out.push({
        position: [-0.14 + (0.28 * i) / (cols - 1), 0, -0.12 + (0.24 * j) / (rows - 1)],
        vector: [0.002, 0, 0],
      });
    }
  }
  return out;
}

describe('performance budgets', () => {
  it('field-line trace, default two-magnet scene (14 seeds per magnet)', () => {
    const sources: Source[] = [
      { kind: 'dipole', id: 'm1', position: [-0.06, 0, 0], moment: [0.8, 0, 0] },
      { kind: 'dipole', id: 'm2', position: [0.06, 0, 0], moment: [0.8, 0, 0] },
    ];
    traceFieldLines(sources, { halfExtent: H, seedsPerSource: 14 }); // warm-up
    let best = Infinity;
    let info = { vertexCount: 0, lines: 0 };
    for (let i = 0; i < 5; i++) {
      const set = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 14 });
      best = Math.min(best, set.ms);
      info = { vertexCount: set.vertexCount, lines: set.lines.length };
    }
    console.log(
      `[perf] field lines: ${best.toFixed(1)} ms (${info.lines} polylines, ${info.vertexCount} vertices)`,
    );
    expect(best).toBeLessThan(400);
    expect(info.vertexCount).toBeGreaterThan(400);
  });

  it('field-line trace with a coil (48-segment loops are the expensive source)', () => {
    const sources: Source[] = [
      { kind: 'loop', id: 'c1', position: [0, 0, 0], axis: [0, 1, 0], radius: 0.03, current: 8, turns: 10 },
    ];
    traceFieldLines(sources, { halfExtent: H, seedsPerSource: 12 });
    const set = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 12 });
    console.log(`[perf] field lines (coil): ${set.ms.toFixed(1)} ms (${set.vertexCount} vertices)`);
    expect(set.ms).toBeLessThan(600);
  });

  it('solver: 6 magnets, 96 targets, 2 restarts, 500 iterations', () => {
    const targets = uniformTargets(96);
    const res = solveInverse(targets, { halfExtent: H, budget: 6, iterations: 500, restarts: 2, seed: 11 });
    console.log(
      `[perf] solver: ${res.ms.toFixed(0)} ms, fit ${res.fit.toFixed(1)} %, rms ${(res.rmsErrorT * 1e3).toFixed(3)} mT`,
    );
    expect(res.ms).toBeLessThan(4000);
    expect(res.fit).toBeGreaterThan(75);
  });

  it('single-point probe with 3 sources stays interactive', () => {
    const sources: Source[] = [
      { kind: 'dipole', id: 'm1', position: [-0.06, 0, 0], moment: [0.8, 0, 0] },
      { kind: 'dipole', id: 'm2', position: [0.06, 0, 0], moment: [0.8, 0, 0] },
      { kind: 'loop', id: 'c1', position: [0, 0.05, 0], axis: [0, 0, 1], radius: 0.03, current: 5, turns: 10 },
    ];
    const t0 = performance.now();
    let acc = 0;
    for (let i = 0; i < 5000; i++) {
      const b = fieldAt(sources, [0.01 + (i % 100) * 1e-4, 0.02, -0.01]);
      acc += b[0] + b[1] + b[2];
    }
    const perCall = (performance.now() - t0) / 5000;
    expect(Number.isFinite(acc)).toBe(true);
    console.log(`[perf] probe fieldAt (2 dipoles + 1 loop): ${(perCall * 1000).toFixed(2)} µs per point`);
    expect(perCall).toBeLessThan(0.5);
  });
});
