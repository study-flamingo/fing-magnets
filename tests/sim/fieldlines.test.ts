import { describe, expect, it } from 'vitest';
import { fieldAt } from '../../src/sim/field';
import { traceFieldLines } from '../../src/sim/fieldlines';
import type { Source } from '../../src/sim/sources';

const H = 0.2;
const magnet = (position: [number, number, number], moment: [number, number, number]): Source => ({
  kind: 'dipole',
  id: 'm',
  position,
  moment,
});

describe('traceFieldLines', () => {
  it('produces finite, in-bounds polylines around a single dipole', () => {
    const sources = [magnet([0, 0, 0], [0, 0.8, 0])];
    const set = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 12 });
    expect(set.lines.length).toBeGreaterThanOrEqual(10);
    expect(set.vertexCount).toBe(set.magnitudes.length);
    expect(set.positions.length).toBe(3 * set.vertexCount);
    let total = 0;
    for (const line of set.lines) {
      expect(line.count).toBeGreaterThanOrEqual(2);
      total += line.count;
    }
    expect(total).toBe(set.vertexCount);
    for (let i = 0; i < set.vertexCount; i++) {
      const x = set.positions[3 * i];
      const y = set.positions[3 * i + 1];
      const z = set.positions[3 * i + 2];
      expect(Math.abs(x)).toBeLessThanOrEqual(1.31 * H);
      expect(Math.abs(y)).toBeLessThanOrEqual(1.31 * H);
      expect(Math.abs(z)).toBeLessThanOrEqual(1.31 * H);
      expect(set.magnitudes[i]).toBeGreaterThan(1e-12);
      expect(Number.isFinite(set.magnitudes[i])).toBe(true);
    }
  });

  it('every forward segment follows +B (tangent to the field)', () => {
    const sources = [magnet([-0.04, 0, 0], [1, 0, 0]), magnet([0.05, 0.01, 0], [0.6, 0.6, 0])];
    const set = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 10 });
    let checked = 0;
    let good = 0;
    let worst = 1;
    for (const line of set.lines) {
      for (let j = line.start; j < line.start + line.count - 1; j++) {
        const p0 = [set.positions[3 * j], set.positions[3 * j + 1], set.positions[3 * j + 2]] as [number, number, number];
        const p1 = [set.positions[3 * j + 3], set.positions[3 * j + 4], set.positions[3 * j + 5]] as [number, number, number];
        const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        const dl = Math.hypot(d[0], d[1], d[2]);
        const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2] as [number, number, number];
        const b = fieldAt(sources, mid);
        const bl = Math.hypot(b[0], b[1], b[2]);
        if (bl < 1e-15) continue;
        const cos = (d[0] * b[0] + d[1] * b[1] + d[2] * b[2]) / (dl * bl);
        checked++;
        if (cos > 0.9) good++;
        worst = Math.min(worst, cos);
      }
    }
    expect(checked).toBeGreaterThan(200);
    expect(good / checked).toBeGreaterThan(0.97);
    expect(worst).toBeGreaterThan(0); // never runs against the field
  });

  it('is deterministic', () => {
    const sources = [magnet([0, 0, 0], [0.5, 0.2, 0]), magnet([0.08, 0, 0.02], [-0.3, 1, 0.1])];
    const a = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 8 });
    const b = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 8 });
    expect(a.vertexCount).toBe(b.vertexCount);
    expect(Array.from(a.positions)).toEqual(Array.from(b.positions));
    expect(Array.from(a.magnitudes)).toEqual(Array.from(b.magnitudes));
  });

  it('an empty or inactive scene yields an empty set', () => {
    expect(traceFieldLines([], { halfExtent: H }).vertexCount).toBe(0);
    expect(traceFieldLines([magnet([0, 0, 0], [0, 0, 0])], { halfExtent: H }).lines.length).toBe(0);
  });

  it('lines from two magnets connect the pair: some vertices lie between them', () => {
    const sources = [magnet([-0.06, 0, 0], [1, 0, 0]), magnet([0.06, 0, 0], [1, 0, 0])];
    const set = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 14 });
    let between = 0;
    for (let i = 0; i < set.vertexCount; i++) {
      const x = set.positions[3 * i];
      const y = set.positions[3 * i + 1];
      const z = set.positions[3 * i + 2];
      if (x > -0.03 && x < 0.03 && Math.hypot(y, z) < 0.03) between++;
    }
    expect(between).toBeGreaterThan(0);
  });

  it('threads around extended bodies without starting or ending inside them', () => {
    const frame: [[number, number, number], [number, number, number], [number, number, number]] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const bar: Source = {
      kind: 'cuboid',
      id: 'b',
      position: [-0.05, 0, 0],
      frame,
      size: [0.02, 0.04, 0.01],
      moment: [0, 4, 0],
      polarization: 1.3,
    };
    const disc: Source = {
      kind: 'cylinder',
      id: 'k',
      position: [0.06, 0, 0],
      frame,
      radius: 0.01,
      height: 0.006,
      moment: [0, 0.9, 0],
      polarization: 1.3,
    };
    const set = traceFieldLines([bar, disc], { halfExtent: H, seedsPerSource: 12 });
    expect(set.vertexCount).toBeGreaterThan(200);
    expect(set.lines.length).toBeGreaterThanOrEqual(14);
    const inBar = (x: number, y: number, z: number): boolean =>
      Math.abs(x + 0.05) < 0.01 && Math.abs(y) < 0.02 && Math.abs(z) < 0.005;
    const inDisc = (x: number, y: number, z: number): boolean =>
      Math.abs(y) < 0.003 && (x - 0.06) * (x - 0.06) + z * z < 0.01 * 0.01;
    let inside = 0;
    let nearPole = 0;
    for (let i = 0; i < set.vertexCount; i++) {
      const x = set.positions[3 * i];
      const y = set.positions[3 * i + 1];
      const z = set.positions[3 * i + 2];
      if (inBar(x, y, z) || inDisc(x, y, z)) inside++;
      // a few vertices sit right above the bar's north pole (lines start at the surface there)
      if (Math.abs(x + 0.05) < 0.015 && y > 0.02 && y < 0.045 && Math.abs(z) < 0.01) nearPole++;
      expect(Number.isFinite(x + y + z)).toBe(true);
    }
    expect(inside).toBe(0);
    expect(nearPole).toBeGreaterThan(0);
  });

  it('works with coils as well as dipoles', () => {
    const sources: Source[] = [
      { kind: 'loop', id: 'c', position: [0, 0, 0], axis: [0, 1, 0], radius: 0.03, current: 5, turns: 10 },
    ];
    const set = traceFieldLines(sources, { halfExtent: H, seedsPerSource: 8 });
    expect(set.lines.length).toBeGreaterThanOrEqual(6);
    expect(set.vertexCount).toBeGreaterThan(100);
  });
});
