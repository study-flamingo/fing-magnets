import { describe, expect, it } from 'vitest';
import { C_DIPOLE } from '../../src/sim/constants';
import { dipoleDipoleForce, interactionOn } from '../../src/sim/forces';
import type { DipoleSource, LoopSource } from '../../src/sim/sources';
import type { Vec3 } from '../../src/sim/vec';

describe('dipole–dipole force', () => {
  it('head-to-tail aligned dipoles attract with F = 6 C m² / r⁴', () => {
    const m: Vec3 = [1, 0, 0];
    const r = 0.1;
    // Dipole 2 sits at +x, so dipole 1 is pulled toward +x.
    const f = dipoleDipoleForce(m, m, [r, 0, 0]);
    expect(f[0]).toBeCloseTo((6 * C_DIPOLE) / r ** 4, 15);
    expect(f[1]).toBeCloseTo(0, 18);
    expect(f[2]).toBeCloseTo(0, 18);
  });

  it('parallel side-by-side dipoles repel with F = 3 C m² / r⁴', () => {
    const m: Vec3 = [1.2, 0, 0];
    const r = 0.08;
    const f = dipoleDipoleForce(m, m, [0, r, 0]);
    // Dipole 2 sits at +y, so a repelled dipole 1 is pushed toward −y.
    expect(f[1]).toBeCloseTo((-3 * C_DIPOLE * 1.44) / r ** 4, 15);
    expect(f[0]).toBeCloseTo(0, 18);
    expect(f[2]).toBeCloseTo(0, 18);
  });

  it('anti-parallel head-to-tail dipoles repel, anti-parallel side-by-side attract', () => {
    const m1: Vec3 = [1, 0, 0];
    const m2: Vec3 = [-1, 0, 0];
    // Head-to-tail with anti-parallel moments: F = 6 C m² / r⁴ away from dipole 2 → −x.
    expect(dipoleDipoleForce(m1, m2, [0.1, 0, 0])[0]).toBeCloseTo((-6 * C_DIPOLE) / 0.1 ** 4, 15);
    // Side-by-side with anti-parallel moments: F = 3 C m² / r⁴ toward dipole 2 → +y.
    expect(dipoleDipoleForce(m1, m2, [0, 0.1, 0])[1]).toBeCloseTo((3 * C_DIPOLE) / 0.1 ** 4, 15);
  });

  it('is antisymmetric: F₁₂ = −F₂₁', () => {
    const m1: Vec3 = [0.4, -1.1, 0.3];
    const m2: Vec3 = [-0.2, 0.5, 0.9];
    const r: Vec3 = [0.07, -0.03, 0.05];
    const f12 = dipoleDipoleForce(m1, m2, r);
    const f21 = dipoleDipoleForce(m2, m1, [-r[0], -r[1], -r[2]]);
    for (let i = 0; i < 3; i++) expect(f12[i]).toBeCloseTo(-f21[i], 15);
  });

  it('scales as r⁻⁴', () => {
    const f1 = dipoleDipoleForce([1, 0, 0], [1, 0, 0], [0.1, 0, 0]);
    const f2 = dipoleDipoleForce([1, 0, 0], [1, 0, 0], [0.2, 0, 0]);
    expect(f2[0] / f1[0]).toBeCloseTo(1 / 16, 12);
  });
});

describe('interactionOn', () => {
  const a: DipoleSource = { kind: 'dipole', id: 'a', position: [-0.05, 0, 0], moment: [1, 0, 0] };
  const b: DipoleSource = { kind: 'dipole', id: 'b', position: [0.05, 0, 0], moment: [1, 0, 0] };

  it('two head-to-tail magnets pull toward each other with opposite forces', () => {
    const ia = interactionOn([a, b], 0);
    const ib = interactionOn([a, b], 1);
    const expected = (6 * C_DIPOLE * 1) / 0.1 ** 4;
    expect(ia.force[0]).toBeCloseTo(expected, 15);
    expect(ib.force[0]).toBeCloseTo(-expected, 15);
    expect(ia.torque).toEqual([0, 0, 0]); // aligned with the other's field → no torque
    expect(ia.energy).toBeLessThan(0);
    expect(ia.energy).toBeCloseTo(ib.energy, 15);
  });

  it('a misaligned dipole feels a torque m × B_ext that tries to align it', () => {
    const c: DipoleSource = { kind: 'dipole', id: 'c', position: [0.05, 0, 0], moment: [0, 1, 0] };
    const ic = interactionOn([a, c], 1);
    // Field of a (m along +x) at c's position (+x from a) is along +x; m × B = y × x = −z
    expect(ic.bExt[0]).toBeGreaterThan(0);
    expect(ic.torque[2]).toBeCloseTo(-Math.abs(ic.bExt[0]) * 1, 15);
    expect(ic.torque[0]).toBeCloseTo(0, 15);
  });

  it('a current loop is treated as its equivalent dipole for forces', () => {
    const coil: LoopSource = { kind: 'loop', id: 'coil', position: [-0.05, 0, 0], axis: [1, 0, 0], radius: 0.03, current: 5, turns: 10 };
    const mCoil = 10 * 5 * Math.PI * 0.03 ** 2; // ≈ 0.1414 A·m²
    const iCoil = interactionOn([coil, b], 0);
    const iDip = interactionOn([{ kind: 'dipole', id: 'd', position: [-0.05, 0, 0], moment: [mCoil, 0, 0] }, b], 0);
    expect(iCoil.force[0]).toBeCloseTo(iDip.force[0], 18);
    expect(iCoil.torque[0]).toBeCloseTo(iDip.torque[0], 12);
  });

  it('a lone source feels nothing', () => {
    const i = interactionOn([a], 0);
    expect(i.force).toEqual([0, 0, 0]);
    expect(i.torque).toEqual([0, 0, 0]);
    expect(i.energy).toBe(0);
  });
});
