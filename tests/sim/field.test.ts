import { describe, expect, it } from 'vitest';
import { C_DIPOLE, MU0, LOOP_SEGMENTS } from '../../src/sim/constants';
import { addDipoleField, addSegmentField, fieldAt, fieldInto } from '../../src/sim/field';
import type { DipoleSource, LoopSource } from '../../src/sim/sources';
import { loopMoment, sourceMoment } from '../../src/sim/sources';
import type { Vec3 } from '../../src/sim/vec';

const dipole = (position: Vec3, moment: Vec3): DipoleSource => ({ kind: 'dipole', id: 'd', position, moment });
const loop = (position: Vec3, axis: Vec3, radius: number, current: number, turns = 1): LoopSource => ({
  kind: 'loop',
  id: 'l',
  position,
  axis,
  radius,
  current,
  turns,
});

describe('constants', () => {
  it('μ0/4π is 1e-7', () => {
    expect(C_DIPOLE).toBeCloseTo(1e-7, 18);
    expect(MU0).toBeCloseTo(4 * Math.PI * 1e-7, 18);
  });
});

describe('point dipole field', () => {
  it('on-axis: B = 2C m / r³ along +m', () => {
    const m: Vec3 = [0, 0, 2.5];
    const r = 0.12;
    const b = fieldAt([dipole([0, 0, 0], m)], [0, 0, r]);
    expect(b[0]).toBeCloseTo(0, 15);
    expect(b[1]).toBeCloseTo(0, 15);
    expect(b[2]).toBeCloseTo((2 * C_DIPOLE * 2.5) / r ** 3, 12);
  });

  it('equatorial: B = −C m / r³ (anti-parallel to m)', () => {
    const m: Vec3 = [1.5, 0, 0];
    const r = 0.08;
    // Perpendicular to m (m is along +x, observation point is offset along +y)
    const b = fieldAt([dipole([0.01, 0.02, 0.03], m)], [0.01, 0.02 + r, 0.03]);
    expect(b[0]).toBeCloseTo((-C_DIPOLE * 1.5) / r ** 3, 12);
    expect(b[1]).toBeCloseTo(0, 15);
    expect(b[2]).toBeCloseTo(0, 15);
  });

  it('general point matches the vector formula directly', () => {
    const m: Vec3 = [0.3, -0.7, 1.1];
    const pos: Vec3 = [-0.04, 0.02, 0.07];
    const p: Vec3 = [0.05, 0.09, -0.02];
    const r: Vec3 = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
    const rn = Math.hypot(...r);
    const mdr = m[0] * r[0] + m[1] * r[1] + m[2] * r[2];
    const expected: Vec3 = [0, 1, 2].map((i) => (C_DIPOLE * (3 * mdr * r[i] - m[i] * rn * rn)) / rn ** 5) as Vec3;
    const b = fieldAt([dipole(pos, m)], p);
    expect(b[0]).toBeCloseTo(expected[0], 12);
    expect(b[1]).toBeCloseTo(expected[1], 12);
    expect(b[2]).toBeCloseTo(expected[2], 12);
  });

  it('falls off as r⁻³ along a ray', () => {
    const src = dipole([0, 0, 0], [0.8, 0.2, -0.4]);
    const b1 = fieldAt([src], [0.1, 0.05, 0.02]);
    const b2 = fieldAt([src], [0.2, 0.1, 0.04]);
    for (let i = 0; i < 3; i++) expect(b2[i] / b1[i]).toBeCloseTo(1 / 8, 9);
    expect(addDipoleField([0, 0, 0], [0, 0, 0], [1, 2, 3])).toBeUndefined();
  });

  it('is zero for a zero moment and skips the singular centre', () => {
    expect(fieldAt([dipole([0, 0, 0], [0, 0, 0])], [0.05, 0, 0])).toEqual([0, 0, 0]);
    expect(fieldAt([dipole([0, 0, 0], [1, 0, 0])], [0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe('current loop field (segmented Biot–Savart)', () => {
  const R = 0.03;
  const I = 5;
  const N = 3;

  it('on-axis agrees with B = μ0 N I R² / (2 (R² + z²)^{3/2}), pointing along +axis', () => {
    for (const z of [0.5 * R, R, 2 * R, 5 * R]) {
      const s = loop([0, 0, 0], [0, 1, 0], R, I, N);
      const b = fieldAt([s], [0, z, 0]);
      const expected = (MU0 * N * I * R * R) / (2 * (R * R + z * z) ** 1.5);
      expect(b[1]).toBeGreaterThan(0);
      expect(Math.abs(b[1] - expected) / expected).toBeLessThan(0.01);
      expect(Math.abs(b[0])).toBeLessThan(1e-3 * expected);
      expect(Math.abs(b[2])).toBeLessThan(1e-3 * expected);
    }
  });

  it('discretisation error shrinks with more segments (on-axis at z = R)', () => {
    const s = loop([0, 0, 0], [0, 0, 1], R, I, 1);
    const b = fieldAt([s], [0, 0, R]);
    const exact = (MU0 * I * R * R) / (2 * (2 * R * R) ** 1.5);
    const err = Math.abs(b[2] - exact) / exact;
    // 48 segments: error is around a few 1e-4 on axis (measured in docs/physics.md)
    expect(err).toBeLessThan(2e-3);
    expect(LOOP_SEGMENTS).toBe(48);
  });

  it('off-axis in-plane point matches a finely discretised reference (960 segments)', () => {
    // Reference: same physical loop but summed with 20× more segments via addSegmentField directly.
    const p: Vec3 = [2 * R, 0.7 * R, 0.4 * R];
    const s = loop([0.01, -0.02, 0.03], normalize([0.3, 1, -0.2]), R, 4, 2);
    const b = fieldAt([s], p);
    // fine reference
    const ref: Vec3 = [0, 0, 0];
    const ax = normalize(s.axis);
    const helper: Vec3 = Math.abs(ax[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize(cross(helper, ax));
    const v = cross(ax, u);
    const M = 20 * LOOP_SEGMENTS;
    const pt = (j: number): Vec3 => {
      const th = (2 * Math.PI * j) / M;
      return [
        s.position[0] + R * (Math.cos(th) * u[0] + Math.sin(th) * v[0]),
        s.position[1] + R * (Math.cos(th) * u[1] + Math.sin(th) * v[1]),
        s.position[2] + R * (Math.cos(th) * u[2] + Math.sin(th) * v[2]),
      ];
    };
    for (let j = 0; j < M; j++) addSegmentField(ref, p, pt(j), pt(j + 1), s.current * s.turns);
    const mag = Math.hypot(...ref);
    const diff = Math.hypot(b[0] - ref[0], b[1] - ref[1], b[2] - ref[2]);
    expect(diff / mag).toBeLessThan(0.01);
  });

  it('loop dipole moment is N I π R² along the axis', () => {
    const s = loop([0, 0, 0], [0, 3, 0], 0.02, 4, 10);
    expect(sourceMoment(s)[1]).toBeCloseTo(10 * 4 * Math.PI * 0.02 ** 2, 14);
    expect(loopMoment(s)[0]).toBeCloseTo(0, 15);
  });

  it('a reversed current reverses the field', () => {
    const a = fieldAt([loop([0, 0, 0], [0, 1, 0], R, I, 1)], [0.02, 0.01, 0.04]);
    const b = fieldAt([loop([0, 0, 0], [0, 1, 0], R, -I, 1)], [0.02, 0.01, 0.04]);
    for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(-b[i], 18);
  });

  it('zero current or zero radius contributes nothing', () => {
    expect(fieldAt([loop([0, 0, 0], [0, 1, 0], R, 0, 5)], [0.01, 0, 0])).toEqual([0, 0, 0]);
    expect(fieldAt([loop([0, 0, 0], [0, 1, 0], 0, 5, 5)], [0.01, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe('superposition', () => {
  it('field of two sources is the sum of their fields', () => {
    const a = dipole([-0.05, 0, 0], [1, 0, 0]);
    const b = loop([0.05, 0.02, 0], [0, 1, 0], 0.025, 6, 4);
    const p: Vec3 = [0.01, 0.03, -0.04];
    const ba = fieldAt([a], p);
    const bb = fieldAt([b], p);
    const bab = fieldAt([a, b], p);
    for (let i = 0; i < 3; i++) expect(bab[i]).toBeCloseTo(ba[i] + bb[i], 15);
  });

  it('fieldInto overwrites a dirty output buffer and returns it', () => {
    const out: Vec3 = [99, 99, 99];
    const ret = fieldInto([dipole([0, 0, 0], [1, 0, 0])], [0.1, 0, 0], out);
    expect(ret).toBe(out);
    expect(out[0]).toBeCloseTo((2 * C_DIPOLE) / 0.1 ** 3, 12);
    expect(out[1]).toBe(0);
    expect(out[2]).toBe(0);
    expect(fieldInto([], [0.1, 0, 0], out)).toEqual([0, 0, 0]);
  });
});

// tiny local vector helpers so the test file does not depend on sim internals beyond field code
function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
