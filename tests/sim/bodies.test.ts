import { describe, expect, it } from 'vitest';
import { C_DIPOLE, MU0 } from '../../src/sim/constants';
import { addCuboidField, addCylinderField, addSourceField, cuboidFieldLocal, cylinderFieldLocal, fieldAt } from '../../src/sim/field';
import { dipoleDipoleForce, interactionOn } from '../../src/sim/forces';
import { isActiveSource, isInsideBody, sourceBodyRadius } from '../../src/sim/sources';
import type { CuboidSource, CylinderSource, DipoleSource } from '../../src/sim/sources';
import { cross, dot, frameFromAxis, frameToLocal, frameToWorld, len, sub } from '../../src/sim/vec';
import type { Frame, Vec3 } from '../../src/sim/vec';

/**
 * Closed-form bodies: the cuboid and axial-cylinder fields are checked against brute-force references
 * (surface-charge quadrature and a stack of Biot–Savart current rings), against the analytic on-axis
 * expression, and against the far-field dipole limit (docs/physics.md §2.3–2.4).
 */

// ---------------------------------------------------------------------------------------- reference: current rings

function ringFieldAt(p: Vec3, R: number, I: number, nSeg: number): Vec3 {
  // positively oriented about +Y: (R cos φ, 0, −R sin φ)
  const out: Vec3 = [0, 0, 0];
  const pt = (j: number): Vec3 => {
    const th = (2 * Math.PI * j) / nSeg;
    return [R * Math.cos(th), 0, -R * Math.sin(th)];
  };
  let prev = pt(0);
  for (let j = 1; j <= nSeg; j++) {
    const cur = pt(j);
    const a = sub(p, prev);
    const b = sub(p, cur);
    const la = len(a);
    const lb = len(b);
    const ab = la * lb;
    const den = ab * (ab + dot(a, b));
    if (Math.abs(den) > 1e-30) {
      const k = (C_DIPOLE * I * (la + lb)) / den;
      const c = cross(a, b);
      out[0] += k * c[0];
      out[1] += k * c[1];
      out[2] += k * c[2];
    }
    prev = cur;
  }
  return out;
}

/** Ideal cylinder (radius R, height L, polarisation J along +Y) as `nRings` current rings carrying M·L/nRings. */
function cylinderReference(p: Vec3, R: number, L: number, J: number, nRings = 220, nSeg = 160): Vec3 {
  const M = J / MU0;
  const dI = (M * L) / nRings;
  const out: Vec3 = [0, 0, 0];
  for (let i = 0; i < nRings; i++) {
    const y = -L / 2 + ((i + 0.5) / nRings) * L;
    const b = ringFieldAt([p[0], p[1] - y, p[2]], R, dI, nSeg);
    out[0] += b[0];
    out[1] += b[1];
    out[2] += b[2];
  }
  return out;
}

// ---------------------------------------------------------------------------------------- reference: surface charges

/** Homogeneously magnetised cuboid with polarisation J via magnetic surface charges on its six faces. */
function cuboidReference(p: Vec3, size: Vec3, J: Vec3, n = 56): Vec3 {
  const M: Vec3 = [J[0] / MU0, J[1] / MU0, J[2] / MU0];
  const half: Vec3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  const H: Vec3 = [0, 0, 0];
  const axes: (0 | 1 | 2)[] = [0, 1, 2];
  for (const ax of axes) {
    const u = ((ax + 1) % 3) as 0 | 1 | 2;
    const v = ((ax + 2) % 3) as 0 | 1 | 2;
    const du = size[u] / n;
    const dv = size[v] / n;
    const dA = du * dv;
    for (let side = -1; side <= 1; side += 2) {
      const sigma = side * M[ax];
      if (sigma === 0) continue;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const q: Vec3 = [0, 0, 0];
          q[ax] = side * half[ax];
          q[u] = -half[u] + (i + 0.5) * du;
          q[v] = -half[v] + (j + 0.5) * dv;
          const r = sub(p, q);
          const rl = len(r);
          const k = (sigma * dA) / (4 * Math.PI * rl * rl * rl);
          H[0] += k * r[0];
          H[1] += k * r[1];
          H[2] += k * r[2];
        }
      }
    }
  }
  const inside = Math.abs(p[0]) < half[0] && Math.abs(p[1]) < half[1] && Math.abs(p[2]) < half[2];
  // B = μ0 H outside, μ0 (H + M) inside
  return [MU0 * H[0] + (inside ? J[0] : 0), MU0 * H[1] + (inside ? J[1] : 0), MU0 * H[2] + (inside ? J[2] : 0)];
}

function relErr(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / Math.hypot(b[0], b[1], b[2]);
}

function cyl(p: Vec3, R: number, L: number, J: number): Vec3 {
  const out: Vec3 = [0, 0, 0];
  cylinderFieldLocal(out, p[0], p[1], p[2], R, L, J);
  return out;
}

function box(p: Vec3, size: Vec3, J: Vec3): Vec3 {
  const out: Vec3 = [0, 0, 0];
  cuboidFieldLocal(out, p[0], p[1], p[2], size[0], size[1], size[2], J[0], J[1], J[2]);
  return out;
}

// ---------------------------------------------------------------------------------------- frames

describe('frameFromAxis', () => {
  it('is a right-handed orthonormal frame with Y along the axis', () => {
    for (const [axis, roll] of [
      [[1, 0, 0], 0],
      [[0, 1, 0], 0],
      [[0, -1, 0], 0.3],
      [[0.3, 0.8, -0.5], 1.2],
      [[-0.7, 0.1, 0.7], -2.1],
    ] as [Vec3, number][]) {
      const f = frameFromAxis(axis, roll);
      for (const col of f) expect(len(col)).toBeCloseTo(1, 12);
      const [X, Y, Z] = f;
      expect(dot(X, Y)).toBeCloseTo(0, 12);
      expect(dot(Y, Z)).toBeCloseTo(0, 12);
      expect(dot(X, Z)).toBeCloseTo(0, 12);
      const xyz = cross(X, Y);
      expect(xyz[0]).toBeCloseTo(Z[0], 12);
      expect(xyz[1]).toBeCloseTo(Z[1], 12);
      expect(xyz[2]).toBeCloseTo(Z[2], 12);
      const n = normalizeRef(axis);
      expect(Y[0]).toBeCloseTo(n[0], 12);
      expect(Y[1]).toBeCloseTo(n[1], 12);
      expect(Y[2]).toBeCloseTo(n[2], 12);
    }
    const f0 = frameFromAxis([0, 1, 0], 0);
    expect(f0[0]).toEqual([1, 0, 0]);
    expect(f0[2]).toEqual([0, 0, 1]);
  });

  it('twists X and Z by roll about Y', () => {
    const a = frameFromAxis([0, 1, 0], 0);
    const b = frameFromAxis([0, 1, 0], Math.PI / 2);
    expect(dot(a[0], b[0])).toBeCloseTo(0, 12);
    expect(b[0][0]).toBeCloseTo(0, 12);
    expect(b[0][2]).toBeCloseTo(1, 12);
    expect(b[1]).toEqual(a[1]);
  });

  it('frameToWorld and frameToLocal are inverses', () => {
    const f = frameFromAxis([0.4, -0.2, 0.9], 0.8);
    const v: Vec3 = [0.01, -0.02, 0.03];
    const w = frameToWorld(f, v);
    const back = frameToLocal(f, w);
    for (let i = 0; i < 3; i++) expect(back[i]).toBeCloseTo(v[i], 12);
  });
});

function normalizeRef(v: Vec3): Vec3 {
  const l = len(v);
  return [v[0] / l, v[1] / l, v[2] / l];
}

// ---------------------------------------------------------------------------------------- cylinder

describe('axial cylinder field (Derby 2010 / Bulirsch cel)', () => {
  const R = 0.008;
  const L = 0.01;
  const J = 1.3;

  it('matches the analytic on-axis expression', () => {
    const z0 = L / 2 / R;
    for (const y of [0, 0.002, 0.005, 0.012, 0.03, 0.09, -0.04]) {
      const z = y / R;
      const exact = (J / 2) * ((z + z0) / Math.sqrt((z + z0) ** 2 + 1) - (z - z0) / Math.sqrt((z - z0) ** 2 + 1));
      const b = cyl([0, y, 0], R, L, J);
      expect(b[0]).toBe(0);
      expect(b[2]).toBe(0);
      expect(Math.abs(b[1] - exact) / Math.abs(exact)).toBeLessThan(1e-6);
    }
  });

  it('agrees with the stacked-current-ring reference off-axis and inside', () => {
    const points: Vec3[] = [
      [0, 0.02, 0],
      [0.006, 0.015, 0],
      [0.012, 0.02, 0.004],
      [0.02, 0, 0],
      [0.001, 0.002, 0.003],
      [0.004, -0.003, 0],
      [0.009, 0.001, 0.002],
      [0.05, 0.03, -0.02],
    ];
    for (const p of points) {
      const err = relErr(cyl(p, R, L, J), cylinderReference(p, R, L, J));
      expect(err, `point ${p.join(',')}`).toBeLessThan(0.006);
    }
  });

  it('has the far-field dipole limit with m = J·V/μ0', () => {
    const V = Math.PI * R * R * L;
    const m = (J * V) / MU0;
    const p: Vec3 = [0.3, 0.2, -0.1];
    const dipole: Vec3 = [0, 0, 0];
    const r = len(p);
    const mdr = m * p[1];
    for (let i = 0; i < 3; i++) {
      dipole[i] = C_DIPOLE * ((3 * mdr * p[i]) / r ** 5 - (i === 1 ? m : 0) / r ** 3);
    }
    expect(relErr(cyl(p, R, L, J), dipole)).toBeLessThan(0.003);
  });

  it('is finite on the surface and skips the singular rim', () => {
    const onFace = cyl([0, L / 2, 0], R, L, J);
    expect(onFace.every(Number.isFinite)).toBe(true);
    expect(onFace[1]).toBeGreaterThan(0);
    const onHull = cyl([R, 0, 0], R, L, J);
    expect(onHull.every(Number.isFinite)).toBe(true);
    // the rim (r = R, y = ±L/2) is singular: the routine returns nothing rather than NaN/Infinity
    const rim = cyl([R, L / 2, 0], R, L, J);
    expect(rim.every(Number.isFinite)).toBe(true);
  });

  it('is rotation-equivariant', () => {
    const rot = frameFromAxis([0.3, 0.7, -0.5], 0.4);
    const rotate = (v: Vec3): Vec3 => frameToWorld(rot, v);
    const base: CylinderSource = {
      kind: 'cylinder',
      id: 'c1',
      position: [0, 0, 0],
      frame: frameFromAxis([0, 1, 0], 0),
      radius: R,
      height: L,
      moment: [0, 1, 0],
      polarization: J,
    };
    const p: Vec3 = [0.011, 0.006, -0.004];
    const b0: Vec3 = [0, 0, 0];
    addCylinderField(b0, base, p);
    const moved: CylinderSource = {
      ...base,
      position: [0.02, -0.01, 0.03],
      frame: [rotate(base.frame[0]), rotate(base.frame[1]), rotate(base.frame[2])] as Frame,
    };
    const pMoved: Vec3 = [moved.position[0] + rotate(p)[0], moved.position[1] + rotate(p)[1], moved.position[2] + rotate(p)[2]];
    const b1: Vec3 = [0, 0, 0];
    addCylinderField(b1, moved, pMoved);
    const expected = rotate(b0);
    for (let i = 0; i < 3; i++) expect(b1[i]).toBeCloseTo(expected[i], 12);
  });
});

// ---------------------------------------------------------------------------------------- cuboid

describe('cuboid field (surface-charge closed form)', () => {
  const size: Vec3 = [0.02, 0.01, 0.005];

  it('matches the six-face surface-charge reference for y-magnetisation', () => {
    const points: Vec3[] = [
      [0, 0.02, 0],
      [0, 0.004, 0], // inside
      [0.004, 0.002, 0.001], // inside
      [0.015, 0.012, 0.006],
      [0.05, 0.03, 0.02],
      [0.012, 0.008, 0],
      [0, 0.0055, 0], // 0.5 mm above the north pole face
    ];
    for (const p of points) {
      const err = relErr(box(p, size, [0, 1.3, 0]), cuboidReference(p, size, [0, 1.3, 0]));
      expect(err, `point ${p.join(',')}`).toBeLessThan(0.004);
    }
  });

  it('is finite on faces and edges (value at the surface is a principal value)', () => {
    const onFace = box([0, 0.005, 0], size, [0, 1.3, 0]);
    expect(onFace.every(Number.isFinite)).toBe(true);
    expect(onFace[1]).toBeGreaterThan(0);
    const onEdge = box([0.01, 0.005, 0], size, [0, 1.3, 0]);
    expect(onEdge.every(Number.isFinite)).toBe(true);
  });

  it('matches the reference for general polarisation directions', () => {
    const points: Vec3[] = [
      [0.013, 0.011, -0.006],
      [-0.02, 0.004, 0.012],
      [0.03, -0.02, 0.01],
    ];
    for (const J of [
      [1.1, 0, 0],
      [0, 0, -0.9],
      [0.5, -0.7, 0.3],
    ] as Vec3[]) {
      for (const p of points) {
        expect(relErr(box(p, size, J), cuboidReference(p, size, J)), `J ${J.join(',')} p ${p.join(',')}`).toBeLessThan(0.004);
      }
    }
  });

  it('has the far-field dipole limit with m = J·V/μ0 along local +Y', () => {
    const V = size[0] * size[1] * size[2];
    const m = (1.3 * V) / MU0;
    const p: Vec3 = [0.25, 0.18, -0.12];
    const r = len(p);
    const dipole: Vec3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) dipole[i] = C_DIPOLE * ((3 * m * p[1] * p[i]) / r ** 5 - (i === 1 ? m : 0) / r ** 3);
    expect(relErr(box(p, size, [0, 1.3, 0]), dipole)).toBeLessThan(0.004);
  });

  it('addCuboidField applies position and orientation', () => {
    const frame = frameFromAxis([0.2, 0.9, 0.3], 0.5);
    const src: CuboidSource = {
      kind: 'cuboid',
      id: 'b1',
      position: [0.03, -0.02, 0.01],
      frame,
      size,
      moment: [0, 0.5, 0],
      polarization: 1.3,
    };
    const p: Vec3 = [0.05, 0.03, 0.02];
    const got: Vec3 = [0, 0, 0];
    addCuboidField(got, src, p);
    const local = frameToLocal(frame, sub(p, src.position));
    const expected = frameToWorld(frame, box(local, size, [0, 1.3, 0]));
    for (let i = 0; i < 3; i++) expect(got[i]).toBeCloseTo(expected[i], 12);
  });

  it('never produces NaN/Infinity on edges or corners', () => {
    const probe: Vec3 = [0, 0, 0];
    box([0.01, 0.005, 0.0025], size, [0, 1.3, 0]); // corner: core returns nothing
    cuboidFieldLocal(probe, 0.01, 0.005, 0.0025, size[0], size[1], size[2], 0, 1.3, 0);
    expect(probe.every(Number.isFinite)).toBe(true);
    const src: CuboidSource = {
      kind: 'cuboid',
      id: 'b',
      position: [0, 0, 0],
      frame: frameFromAxis([0, 1, 0], 0),
      size,
      moment: [0, 1, 0],
      polarization: 1.3,
    };
    const out: Vec3 = [1, 2, 3];
    addCuboidField(out, src, [0.01, 0.005, 0.0025]);
    expect(out.every(Number.isFinite)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------- sources, dispatch, forces

describe('bodies as sources', () => {
  const frame = frameFromAxis([0, 1, 0], 0);
  const cuboid: CuboidSource = {
    kind: 'cuboid',
    id: 'b1',
    position: [0, 0, 0],
    frame,
    size: [0.02, 0.01, 0.005],
    moment: [0, 1, 0],
    polarization: 1.3,
  };
  const cylSrc: CylinderSource = {
    kind: 'cylinder',
    id: 'k1',
    position: [0.05, 0.02, 0],
    frame: frameFromAxis([0.3, 1, 0], 0.2),
    radius: 0.008,
    height: 0.01,
    moment: [0.3, 1, 0],
    polarization: 1.2,
  };
  const dip: DipoleSource = { kind: 'dipole', id: 'm1', position: [0, 0, 0], moment: [0, 1, 0] };

  it('superposes body fields through addSourceField / fieldAt', () => {
    const p: Vec3 = [0.02, 0.03, 0.01];
    const total = fieldAt([cuboid, cylSrc], p);
    const a: Vec3 = [0, 0, 0];
    const b: Vec3 = [0, 0, 0];
    addSourceField(a, cuboid, p);
    addSourceField(b, cylSrc, p);
    for (let i = 0; i < 3; i++) expect(total[i]).toBeCloseTo(a[i] + b[i], 12);
  });

  it('reports activity, body radius and inside tests', () => {
    expect(isActiveSource(cuboid)).toBe(true);
    expect(isActiveSource({ ...cuboid, moment: [0, 0, 0] })).toBe(false);
    expect(isActiveSource(cylSrc)).toBe(true);
    expect(isActiveSource({ ...cylSrc, height: 0 })).toBe(false);
    expect(sourceBodyRadius(cuboid)).toBeCloseTo(0.5 * Math.hypot(0.02, 0.01, 0.005), 12);
    expect(sourceBodyRadius(cylSrc)).toBeCloseTo(Math.hypot(0.008, 0.005), 12);
    expect(sourceBodyRadius(dip)).toBe(0);
    expect(isInsideBody(cuboid, [0.009, 0.004, 0.002])).toBe(true);
    expect(isInsideBody(cuboid, [0.011, 0, 0])).toBe(false);
    expect(isInsideBody(cylSrc, [0.05, 0.02, 0])).toBe(true);
    expect(isInsideBody(cylSrc, [0.05 + 0.02, 0.02, 0])).toBe(false);
    expect(isInsideBody(dip, [0, 0, 0])).toBe(false);
  });

  it('uses equivalent dipole moments for forces (Newton’s third law holds)', () => {
    const i0 = interactionOn([cuboid, cylSrc], 0);
    const i1 = interactionOn([cuboid, cylSrc], 1);
    const f = dipoleDipoleForce(cuboid.moment, cylSrc.moment, sub(cylSrc.position, cuboid.position));
    for (let k = 0; k < 3; k++) {
      expect(i0.force[k]).toBeCloseTo(f[k], 14);
      expect(i0.force[k] + i1.force[k]).toBeCloseTo(0, 12);
    }
  });
});
