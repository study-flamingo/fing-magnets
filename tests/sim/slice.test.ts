import { describe, expect, it } from 'vitest';
import { fieldColorAt, sliceToRgba } from '../../src/model/colormap';
import { fieldAt } from '../../src/sim/field';
import { SLICE_AXES, computeSlice, logPercentileRange, sliceBasis, slicePoint } from '../../src/sim/slice';
import type { SliceAxis } from '../../src/sim/slice';
import type { Source } from '../../src/sim/sources';
import { cross, dot, len } from '../../src/sim/vec';
import type { Vec3 } from '../../src/sim/vec';

const H = 0.2;

const scene: Source[] = [
  { kind: 'dipole', id: 'm1', position: [-0.05, 0, 0], moment: [0, 0.8, 0] },
  { kind: 'dipole', id: 'm2', position: [0.05, 0, 0], moment: [0.6, 0.3, 0] },
  { kind: 'loop', id: 'c1', position: [0, 0.04, 0.02], axis: [0, 1, 0], radius: 0.02, current: 6, turns: 8 },
];

describe('slice basis', () => {
  it('has orthonormal in-plane axes with e1 × e2 = normal for every axis', () => {
    for (const a of SLICE_AXES) {
      const { e1, e2, normal } = sliceBasis(a.id);
      expect(len(e1)).toBeCloseTo(1, 12);
      expect(len(e2)).toBeCloseTo(1, 12);
      expect(dot(e1, e2)).toBeCloseTo(0, 12);
      expect(dot(e1, normal)).toBeCloseTo(0, 12);
      expect(dot(e2, normal)).toBeCloseTo(0, 12);
      const c = cross(e1, e2);
      for (let i = 0; i < 3; i++) expect(c[i]).toBeCloseTo(normal[i], 12);
    }
  });
});

describe('computeSlice', () => {
  it('samples |B| on the grid and agrees with fieldAt cell by cell', () => {
    const res = 41;
    for (const axis of ['x', 'y', 'z'] as SliceAxis[]) {
      const offset = axis === 'y' ? 0.02 : 0.01;
      const out = computeSlice(scene, { halfExtent: H, plane: { axis, offset }, resolution: res, streamlines: false });
      expect(out.resolution).toBe(res);
      expect(out.magnitudes.length).toBe(res * res);
      expect(out.streamlines.length).toBe(0);
      expect(out.lineRanges.length).toBe(0);
      expect(out.hi).toBeGreaterThan(out.lo);
      for (const [i, j] of [
        [0, 0],
        [res - 1, 0],
        [20, 20],
        [7, 33],
        [res - 1, res - 1],
      ]) {
        const u = -H + (2 * H * i) / (res - 1);
        const v = H - (2 * H * j) / (res - 1);
        const p = slicePoint({ axis, offset }, u, v);
        const b = fieldAt(scene, p);
        const expectMag = Math.hypot(b[0], b[1], b[2]);
        expect(out.magnitudes[j * res + i]).toBeCloseTo(expectMag, 9);
      }
      for (const m of out.magnitudes) expect(Number.isFinite(m)).toBe(true);
      // row 0 is v = +h, last row is v = −h: compare values at the top centre vs bottom centre
      const top = out.magnitudes[20];
      const topRef = fieldAt(scene, slicePoint({ axis, offset }, 0, H));
      expect(top).toBeCloseTo(Math.hypot(topRef[0], topRef[1], topRef[2]), 9);
    }
  });

  it('traces in-plane streamlines that stay on the plane and inside the window', () => {
    const out = computeSlice(scene, { halfExtent: H, plane: { axis: 'y', offset: 0 }, resolution: 48, streamlines: true });
    expect(out.lineRanges.length).toBeGreaterThan(5);
    let total = 0;
    for (const l of out.lineRanges) {
      expect(l.count).toBeGreaterThanOrEqual(3);
      total += l.count;
    }
    expect(out.streamlines.length).toBe(3 * total);
    for (let k = 0; k < total; k++) {
      const x = out.streamlines[3 * k];
      const y = out.streamlines[3 * k + 1];
      const z = out.streamlines[3 * k + 2];
      expect(Math.abs(y)).toBeLessThan(1e-7); // y = 0 plane (Float32 storage)
      expect(Math.abs(x)).toBeLessThanOrEqual(H + 1e-9);
      expect(Math.abs(z)).toBeLessThanOrEqual(H + 1e-9);
    }
    // a vertical plane with an offset
    const outX = computeSlice(scene, { halfExtent: H, plane: { axis: 'x', offset: 0.03 }, resolution: 40, streamlines: true });
    expect(outX.lineRanges.length).toBeGreaterThan(3);
    for (let k = 0; k < outX.streamlines.length / 3; k++) {
      expect(Math.abs(outX.streamlines[3 * k] - 0.03)).toBeLessThan(1e-7); // Float32 storage
    }
  });

  it('streamlines follow the in-plane field direction', () => {
    const out = computeSlice(scene, { halfExtent: H, plane: { axis: 'y', offset: 0 }, resolution: 48, streamlines: true });
    const { e1, e2 } = sliceBasis('y');
    let checked = 0;
    let aligned = 0;
    for (const l of out.lineRanges) {
      for (let j = l.start; j < l.start + l.count - 1; j++) {
        const dx = out.streamlines[3 * j + 3] - out.streamlines[3 * j];
        const dy = out.streamlines[3 * j + 4] - out.streamlines[3 * j + 1];
        const dz = out.streamlines[3 * j + 5] - out.streamlines[3 * j + 2];
        const dl = Math.hypot(dx, dy, dz);
        if (!(dl > 1e-9)) continue;
        const mid: Vec3 = [
          (out.streamlines[3 * j] + out.streamlines[3 * j + 3]) / 2,
          (out.streamlines[3 * j + 1] + out.streamlines[3 * j + 4]) / 2,
          (out.streamlines[3 * j + 2] + out.streamlines[3 * j + 5]) / 2,
        ];
        const b = fieldAt(scene, mid);
        const fu = b[0] * e1[0] + b[1] * e1[1] + b[2] * e1[2];
        const fv = b[0] * e2[0] + b[1] * e2[1] + b[2] * e2[2];
        const fl = Math.hypot(fu, fv);
        if (fl < 1e-10) continue;
        const du = dx * e1[0] + dy * e1[1] + dz * e1[2];
        const dv = dx * e2[0] + dy * e2[1] + dz * e2[2];
        const cos = (du * fu + dv * fv) / (dl * fl);
        checked++;
        if (cos > 0.85) aligned++;
      }
    }
    expect(checked).toBeGreaterThan(100);
    console.log(`[slice] streamline tangent agreement: ${(100 * aligned / checked).toFixed(1)} % of ${checked} segments`);
    expect(aligned / checked).toBeGreaterThan(0.9);
  });

  it('is deterministic', () => {
    const opts = { halfExtent: H, plane: { axis: 'z' as SliceAxis, offset: 0.01 }, resolution: 32, streamlines: true };
    const a = computeSlice(scene, opts);
    const b = computeSlice(scene, opts);
    expect(Array.from(a.magnitudes)).toEqual(Array.from(b.magnitudes));
    expect(Array.from(a.streamlines)).toEqual(Array.from(b.streamlines));
    expect(a.lo).toBe(b.lo);
    expect(a.hi).toBe(b.hi);
  });

  it('handles a plane through a dipole centre and an empty scene', () => {
    const through = computeSlice([{ kind: 'dipole', id: 'd', position: [0, 0, 0], moment: [0, 1, 0] }], {
      halfExtent: H,
      plane: { axis: 'y', offset: 0 },
      resolution: 24,
      streamlines: true,
    });
    for (const m of through.magnitudes) expect(Number.isFinite(m)).toBe(true);
    expect(through.magnitudes.some((m) => m > 1e-4)).toBe(true);

    const empty = computeSlice([], { halfExtent: H, plane: { axis: 'y', offset: 0 }, resolution: 24, streamlines: true });
    expect(empty.magnitudes.every((m) => m === 0)).toBe(true);
    expect(empty.streamlines.length).toBe(0);
    expect(empty.hi).toBeGreaterThan(empty.lo);
  });

  it('handles bodies as sources', () => {
    const bodyScene: Source[] = [
      {
        kind: 'cuboid',
        id: 'b',
        position: [0, 0, 0],
        frame: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        size: [0.01, 0.02, 0.005],
        moment: [0, 1.03, 0],
        polarization: 1.3,
      },
    ];
    const out = computeSlice(bodyScene, { halfExtent: H, plane: { axis: 'z', offset: 0 }, resolution: 32, streamlines: true });
    for (const m of out.magnitudes) expect(Number.isFinite(m)).toBe(true);
    // field is strongest right above the pole at the centre of the magnet, weak far away
    const res = out.resolution;
    const centreTop = out.magnitudes[Math.floor(res * 0.2) * res + Math.floor(res / 2)];
    const corner = out.magnitudes[0];
    expect(centreTop).toBeGreaterThan(corner * 10);
    expect(out.lineRanges.length).toBeGreaterThan(2);
  });
});

describe('slice colouring', () => {
  it('logPercentileRange is robust to zeros and constant grids', () => {
    const [lo, hi] = logPercentileRange(new Float32Array([0, 0, 1e-4, 1e-3, 1e-2, 0]));
    expect(lo).toBeLessThanOrEqual(hi - 0.15);
    const [lo2, hi2] = logPercentileRange(new Float32Array([1e-3, 1e-3, 1e-3]));
    expect(hi2 - lo2).toBeCloseTo(1, 6);
  });

  it('sliceToRgba maps low values to translucent navy and high values to bright opaque pixels', () => {
    const mags = new Float32Array([1e-6, 1e-4, 1e-3, 1e-2]);
    const rgba = sliceToRgba(mags, -6, -2);
    expect(rgba.length).toBe(16);
    const alpha = (i: number): number => rgba[4 * i + 3];
    expect(alpha(0)).toBeLessThan(alpha(1));
    expect(alpha(1)).toBeLessThan(alpha(2));
    expect(alpha(2)).toBeLessThan(alpha(3));
    expect(alpha(0)).toBeGreaterThanOrEqual(76);
    expect(alpha(3)).toBe(255);
    const top = fieldColorAt(1);
    expect(rgba[12]).toBe(Math.round(top[0] * 255));
    expect(rgba[13]).toBe(Math.round(top[1] * 255));
    expect(rgba[14]).toBe(Math.round(top[2] * 255));
    const bottom = fieldColorAt(0);
    expect(rgba[0]).toBe(Math.round(bottom[0] * 255));
  });
});
