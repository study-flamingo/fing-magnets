import { fieldInto } from './field';
import { isActiveSource } from './sources';
import type { Source } from './sources';
import { clamp } from './vec';
import type { Vec3 } from './vec';

/**
 * Slice view math (Design-agnostic, pure): samples |B| on a plane through the workspace and (optionally) traces
 * streamlines of the in-plane component of B. Rendering colours live in src/model/colormap.ts.
 *
 * Plane conventions: `axis` is the plane normal; `offset` shifts the plane along the normal from the origin.
 * In-plane basis (e1, e2) is right-handed with e1 × e2 = normal; in the 2D view e1 points right and e2 points up.
 */

export type SliceAxis = 'x' | 'y' | 'z';

export const SLICE_AXES: readonly { id: SliceAxis; label: string; hint: string }[] = [
  { id: 'x', label: 'X', hint: 'plane x = offset (side view, looking along −X)' },
  { id: 'y', label: 'Y', hint: 'plane y = offset (top view, looking down)' },
  { id: 'z', label: 'Z', hint: 'plane z = offset (front view, looking along −Z)' },
];

export interface SlicePlane {
  axis: SliceAxis;
  /** Plane position along the normal (m). */
  offset: number;
}

export interface SliceOptions {
  halfExtent: number;
  plane: SlicePlane;
  /** Samples per side (default 144). */
  resolution?: number;
  /** Trace in-plane streamlines (default true). */
  streamlines?: boolean;
}

export interface SliceRange {
  start: number;
  count: number;
}

export interface SliceResult {
  axis: SliceAxis;
  offset: number;
  halfExtent: number;
  resolution: number;
  /** |B| per grid cell (T), row-major, row 0 = top of the 2D view (v = +h). */
  magnitudes: Float32Array;
  /** log10 |B| range used for colouring (percentiles of the magnitudes). */
  lo: number;
  hi: number;
  /** Streamline vertices xyz (world, m), 3 floats per vertex. */
  streamlines: Float32Array;
  lineRanges: SliceRange[];
  ms: number;
}

/** In-plane basis and normal for an axis-aligned slice plane. e1 × e2 = normal. */
export function sliceBasis(axis: SliceAxis): { e1: Vec3; e2: Vec3; normal: Vec3 } {
  switch (axis) {
    case 'x':
      return { e1: [0, 0, -1], e2: [0, 1, 0], normal: [1, 0, 0] };
    case 'y':
      return { e1: [1, 0, 0], e2: [0, 0, -1], normal: [0, 1, 0] };
    case 'z':
      return { e1: [1, 0, 0], e2: [0, 1, 0], normal: [0, 0, 1] };
  }
}

/** World point on the slice plane at in-plane coordinates (u, v). */
export function slicePoint(plane: SlicePlane, u: number, v: number): Vec3 {
  const { e1, e2, normal } = sliceBasis(plane.axis);
  return [
    normal[0] * plane.offset + e1[0] * u + e2[0] * v,
    normal[1] * plane.offset + e1[1] * u + e2[1] * v,
    normal[2] * plane.offset + e1[2] * u + e2[2] * v,
  ];
}

/** log10 percentile range of positive magnitudes (3rd – 99.5th), padded so hi > lo. */
export function logPercentileRange(magnitudes: Float32Array): [number, number] {
  const logs = new Float64Array(magnitudes.length);
  let count = 0;
  for (let i = 0; i < magnitudes.length; i++) {
    const m = magnitudes[i];
    if (m > 0 && Number.isFinite(m)) logs[count++] = Math.log10(Math.max(m, 1e-30));
  }
  if (count === 0) return [-6, -3];
  const sorted = logs.subarray(0, count).sort();
  let lo = sorted[Math.floor(0.03 * (count - 1))];
  let hi = sorted[Math.floor(0.995 * (count - 1))];
  if (!(hi > lo + 0.15)) {
    const mid = 0.5 * (lo + hi);
    lo = mid - 0.5;
    hi = mid + 0.5;
  }
  return [lo, hi];
}

/**
 * Computes |B| on the slice plane and, if requested, streamlines of the in-plane field component (B·e1, B·e2),
 * traced by RK4 along the unit in-plane direction, both ways from a jittered grid of seeds. Deterministic.
 */
export function computeSlice(sources: readonly Source[], options: SliceOptions): SliceResult {
  const t0 = performance.now();
  const res = clamp(Math.round(options.resolution ?? 144), 24, 320);
  const h = options.halfExtent;
  const { axis, offset } = options.plane;
  const { e1, e2, normal } = sliceBasis(axis);
  const active = sources.filter(isActiveSource);
  const ox = normal[0] * offset;
  const oy = normal[1] * offset;
  const oz = normal[2] * offset;

  // --- magnitudes on the grid ---
  const magnitudes = new Float32Array(res * res);
  const B: Vec3 = [0, 0, 0];
  const step = (2 * h) / (res - 1);
  for (let j = 0; j < res; j++) {
    const v = h - j * step;
    for (let i = 0; i < res; i++) {
      const u = -h + i * step;
      fieldInto(active, [ox + e1[0] * u + e2[0] * v, oy + e1[1] * u + e2[1] * v, oz + e1[2] * u + e2[2] * v], B);
      const m = Math.sqrt(B[0] * B[0] + B[1] * B[1] + B[2] * B[2]);
      magnitudes[j * res + i] = Number.isFinite(m) ? m : 0;
    }
  }
  const [lo, hi] = logPercentileRange(magnitudes);

  // --- streamlines of the in-plane component ---
  const positions: number[] = [];
  const lineRanges: SliceRange[] = [];
  if (options.streamlines !== false) {
    const inPlane = (u: number, v: number, out: [number, number]): boolean => {
      fieldInto(active, [ox + e1[0] * u + e2[0] * v, oy + e1[1] * u + e2[1] * v, oz + e1[2] * u + e2[2] * v], B);
      const fu = B[0] * e1[0] + B[1] * e1[1] + B[2] * e1[2];
      const fv = B[0] * e2[0] + B[1] * e2[1] + B[2] * e2[2];
      out[0] = fu;
      out[1] = fv;
      return Number.isFinite(fu) && Number.isFinite(fv);
    };
    const f: [number, number] = [0, 0];
    // Streamlines stop just short of a point-dipole centre: the direction flips across the singularity, so
    // segments that cross it would zigzag.
    const dipoleCenters: Vec3[] = [];
    for (const s of active) if (s.kind === 'dipole') dipoleCenters.push(s.position);
    const capture2 = (0.04 * h) * (0.04 * h);
    const nearDipole = (u: number, v: number): boolean => {
      const x = ox + e1[0] * u + e2[0] * v;
      const y = oy + e1[1] * u + e2[1] * v;
      const z = oz + e1[2] * u + e2[2] * v;
      for (let c = 0; c < dipoleCenters.length; c++) {
        const dx = x - dipoleCenters[c][0];
        const dy = y - dipoleCenters[c][1];
        const dz = z - dipoleCenters[c][2];
        if (dx * dx + dy * dy + dz * dz < capture2) return true;
      }
      return false;
    };
    const ds = 0.55 * step;
    const maxSteps = Math.ceil((2.4 * h) / ds);
    const lim = h * 1.0001;
    const tiny = 1e-13;

    const traceDir = (u0: number, v0: number, sign: 1 | -1): { us: number[]; vs: number[] } => {
      const us: number[] = [];
      const vs: number[] = [];
      let u = u0;
      let v = v0;
      for (let s = 0; s < maxSteps; s++) {
        if (nearDipole(u, v)) break;
        if (!inPlane(u, v, f)) break;
        let m = Math.hypot(f[0], f[1]);
        if (!(m > tiny)) break;
        const k1u = (sign * f[0]) / m;
        const k1v = (sign * f[1]) / m;
        if (!inPlane(u + 0.5 * ds * k1u, v + 0.5 * ds * k1v, f)) break;
        m = Math.hypot(f[0], f[1]);
        if (!(m > tiny)) break;
        const k2u = (sign * f[0]) / m;
        const k2v = (sign * f[1]) / m;
        if (!inPlane(u + 0.5 * ds * k2u, v + 0.5 * ds * k2v, f)) break;
        m = Math.hypot(f[0], f[1]);
        if (!(m > tiny)) break;
        const k3u = (sign * f[0]) / m;
        const k3v = (sign * f[1]) / m;
        if (!inPlane(u + ds * k3u, v + ds * k3v, f)) break;
        m = Math.hypot(f[0], f[1]);
        if (!(m > tiny)) break;
        const k4u = (sign * f[0]) / m;
        const k4v = (sign * f[1]) / m;
        const nu = u + (ds / 6) * (k1u + 2 * k2u + 2 * k3u + k4u);
        const nv = v + (ds / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
        if (!(Math.abs(nu) <= lim && Math.abs(nv) <= lim)) break;
        if (nearDipole(nu, nv)) break;
        us.push(nu);
        vs.push(nv);
        u = nu;
        v = nv;
      }
      return { us, vs };
    };

    const S = 5;
    for (let sj = 0; sj < S; sj++) {
      for (let si = 0; si < S; si++) {
        // jittered seeds, de-synchronised between rows so lines do not all start on straight lanes
        const ju = (((sj * 7 + si * 3) % 5) - 2) * 0.055;
        const jv = (((sj * 3 + si * 11) % 5) - 2) * 0.055;
        const u0 = -h + ((si + 0.5 + ju) / S) * 2 * h;
        const v0 = -h + ((sj + 0.5 + jv) / S) * 2 * h;
        if (Math.abs(u0) > lim || Math.abs(v0) > lim) continue;
        if (nearDipole(u0, v0)) continue;
        if (!inPlane(u0, v0, f) || !(Math.hypot(f[0], f[1]) > 1e-9)) continue;
        const fwd = traceDir(u0, v0, 1);
        const bwd = traceDir(u0, v0, -1);
        const total = 1 + fwd.us.length + bwd.us.length;
        if (total < 3) continue;
        const start = positions.length / 3;
        for (let k = bwd.us.length - 1; k >= 0; k--) {
          positions.push(ox + e1[0] * bwd.us[k] + e2[0] * bwd.vs[k], oy + e1[1] * bwd.us[k] + e2[1] * bwd.vs[k], oz + e1[2] * bwd.us[k] + e2[2] * bwd.vs[k]);
        }
        positions.push(ox + e1[0] * u0 + e2[0] * v0, oy + e1[1] * u0 + e2[1] * v0, oz + e1[2] * u0 + e2[2] * v0);
        for (let k = 0; k < fwd.us.length; k++) {
          positions.push(ox + e1[0] * fwd.us[k] + e2[0] * fwd.vs[k], oy + e1[1] * fwd.us[k] + e2[1] * fwd.vs[k], oz + e1[2] * fwd.us[k] + e2[2] * fwd.vs[k]);
        }
        lineRanges.push({ start, count: total });
      }
    }
  }

  return {
    axis,
    offset,
    halfExtent: h,
    resolution: res,
    magnitudes,
    lo,
    hi,
    streamlines: Float32Array.from(positions),
    lineRanges,
    ms: performance.now() - t0,
  };
}
