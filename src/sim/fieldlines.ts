import { fieldInto } from './field';
import { isActiveSource, isInsideBody, sourceBodyRadius, sourceMoment } from './sources';
import type { Source } from './sources';
import { clamp, dist, normalize } from './vec';
import type { Vec3 } from './vec';

export interface FieldLineOptions {
  /** Workspace half-extent (m); all length options default to fractions of it. */
  halfExtent: number;
  /** Seeds per active source. */
  seedsPerSource?: number;
  maxSteps?: number;
  /** Sphere radius around a source centre on which seeds are placed (default 0.15 · h). */
  seedRadius?: number;
  /** Lines stop when they come this close to a dipole centre (default 0.05 · h). */
  captureRadius?: number;
  /** Arc-length step = clamp(0.22 · distance to nearest source centre, minStep, maxStep). */
  minStep?: number;
  maxStep?: number;
  maxLength?: number;
}

export interface FieldLineRange {
  /** Index of the first vertex of the polyline in `positions` / `magnitudes`. */
  start: number;
  /** Number of vertices in the polyline. */
  count: number;
}

export interface FieldLineSet {
  /** xyz per vertex (m). */
  positions: Float32Array;
  /** |B| per vertex (T). */
  magnitudes: Float32Array;
  /** Polylines (one per seed, both integration directions joined). */
  lines: FieldLineRange[];
  vertexCount: number;
  ms: number;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const B_MIN = 1e-12; // T — below this the direction is meaningless

/**
 * Traces field lines of the combined field by RK4-integrating the unit direction field and integrating both
 * ways from each seed. Seeds are placed on a sphere around each source, in a cone around its field axis and at
 * nested "loop sizes" (r_max log-spaced from just outside the seed sphere to the workspace edge), so a single
 * dipole produces the familiar family of nested loops instead of a ball of tiny curls.
 *
 * Lines stop at the workspace margin (1.3 · h), on entering the capture radius around any dipole centre, on
 * entering the body of a cuboid / cylinder magnet, at `maxSteps`, or at `maxLength`. Coil centres are not capture
 * points: field lines pass through the loop's hole. Seeds around an extended body sit on a sphere that encloses
 * it (1.3 × its bounding radius) so no line starts inside the material.
 * Pure and deterministic: same sources + options → identical output.
 */
export function traceFieldLines(sources: readonly Source[], options: FieldLineOptions): FieldLineSet {
  const t0 = performance.now();
  const h = options.halfExtent;
  const seeds = Math.max(1, Math.floor(options.seedsPerSource ?? 14));
  const maxSteps = options.maxSteps ?? 800;
  const seedRadius = options.seedRadius ?? 0.15 * h;
  const captureRadius = options.captureRadius ?? 0.05 * h;
  const minStep = options.minStep ?? 0.006 * h;
  const maxStep = options.maxStep ?? 0.07 * h;
  const maxLength = options.maxLength ?? 8 * h;
  const margin = 1.3 * h;

  const active = sources.filter(isActiveSource);
  const centers = active.map((s) => s.position);
  // Only point dipoles have a singular centre worth absorbing lines at; extended bodies absorb them geometrically.
  const captureCenters: Vec3[] = [];
  const bodies: Source[] = [];
  for (const s of active) {
    if (s.kind === 'dipole') captureCenters.push(s.position);
    else if (s.kind === 'cuboid' || s.kind === 'cylinder') bodies.push(s);
  }

  const insideCapture = (p: Vec3): boolean => {
    for (let c = 0; c < captureCenters.length; c++) {
      if (dist(p, captureCenters[c]) < captureRadius) return true;
    }
    for (let b = 0; b < bodies.length; b++) {
      if (isInsideBody(bodies[b], p)) return true;
    }
    return false;
  };

  const B: Vec3 = [0, 0, 0];
  const B2: Vec3 = [0, 0, 0];

  /** Integrates `sign` direction from `start`; returns only the points after the start. */
  const traceDirection = (start: Vec3, sign: 1 | -1): { pts: number[]; mags: number[] } => {
    const pts: number[] = [];
    const mags: number[] = [];
    let px = start[0];
    let py = start[1];
    let pz = start[2];
    let travelled = 0;

    for (let step = 0; step < maxSteps; step++) {
      fieldInto(active, [px, py, pz], B);
      const bm = Math.sqrt(B[0] * B[0] + B[1] * B[1] + B[2] * B[2]);
      if (!(bm > B_MIN)) break;

      let dmin = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = dist([px, py, pz], centers[c]);
        if (d < dmin) dmin = d;
      }
      const ds = clamp(0.22 * dmin, minStep, maxStep);

      // k1 = sign · B/|B|
      const k1x = (sign * B[0]) / bm;
      const k1y = (sign * B[1]) / bm;
      const k1z = (sign * B[2]) / bm;

      // k2 at p + ds/2 · k1
      fieldInto(active, [px + 0.5 * ds * k1x, py + 0.5 * ds * k1y, pz + 0.5 * ds * k1z], B2);
      const b2m = Math.sqrt(B2[0] * B2[0] + B2[1] * B2[1] + B2[2] * B2[2]);
      if (!(b2m > B_MIN)) break;
      const k2x = (sign * B2[0]) / b2m;
      const k2y = (sign * B2[1]) / b2m;
      const k2z = (sign * B2[2]) / b2m;

      // k3 at p + ds/2 · k2
      fieldInto(active, [px + 0.5 * ds * k2x, py + 0.5 * ds * k2y, pz + 0.5 * ds * k2z], B2);
      const b3m = Math.sqrt(B2[0] * B2[0] + B2[1] * B2[1] + B2[2] * B2[2]);
      if (!(b3m > B_MIN)) break;
      const k3x = (sign * B2[0]) / b3m;
      const k3y = (sign * B2[1]) / b3m;
      const k3z = (sign * B2[2]) / b3m;

      // k4 at p + ds · k3
      fieldInto(active, [px + ds * k3x, py + ds * k3y, pz + ds * k3z], B2);
      const b4m = Math.sqrt(B2[0] * B2[0] + B2[1] * B2[1] + B2[2] * B2[2]);
      if (!(b4m > B_MIN)) break;
      const k4x = (sign * B2[0]) / b4m;
      const k4y = (sign * B2[1]) / b4m;
      const k4z = (sign * B2[2]) / b4m;

      const nx = px + (ds / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
      const ny = py + (ds / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
      const nz = pz + (ds / 6) * (k1z + 2 * k2z + 2 * k3z + k4z);

      // Left the visible workspace?
      if (Math.abs(nx) > margin || Math.abs(ny) > margin || Math.abs(nz) > margin) break;
      const np: Vec3 = [nx, ny, nz];
      // Arrived at a dipole centre?
      if (insideCapture(np)) break;
      travelled += ds;
      if (travelled > maxLength) break;

      fieldInto(active, np, B2);
      const nm = Math.sqrt(B2[0] * B2[0] + B2[1] * B2[1] + B2[2] * B2[2]);
      if (!(nm > B_MIN)) break;

      pts.push(nx, ny, nz);
      mags.push(nm);
      px = nx;
      py = ny;
      pz = nz;
      B[0] = B2[0];
      B[1] = B2[1];
      B[2] = B2[2];
    }
    return { pts, mags };
  };

  const positions: number[] = [];
  const magnitudes: number[] = [];
  const lines: FieldLineRange[] = [];

  for (let si = 0; si < active.length; si++) {
    const src = active[si];
    const center = src.position;
    const axis = normalize(sourceMoment(src));
    if (!(axis[0] || axis[1] || axis[2])) continue;

    // Orthonormal basis (u, v, axis) with u × v = axis.
    const helper: Vec3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize([
      helper[1] * axis[2] - helper[2] * axis[1],
      helper[2] * axis[0] - helper[0] * axis[2],
      helper[0] * axis[1] - helper[1] * axis[0],
    ]);
    const v: Vec3 = [
      axis[1] * u[2] - axis[2] * u[1],
      axis[2] * u[0] - axis[0] * u[2],
      axis[0] * u[1] - axis[1] * u[0],
    ];

    // Coil seeds sit outside the wire ring; extended bodies get a sphere that encloses them; dipoles use the
    // plain seed radius.
    const r0 =
      src.kind === 'loop'
        ? Math.max(seedRadius, src.radius * 1.35)
        : src.kind === 'dipole'
          ? seedRadius
          : Math.max(seedRadius, 1.3 * sourceBodyRadius(src));
    const rLo = Math.max(0.3 * h, 2.0 * r0);
    const rHi = Math.max(1.2 * h, rLo * 1.5);
    for (let k = 0; k < seeds; k++) {
      // Outermost reach of this line in a pure dipole picture: r_max = r0 / sin²θ0 (field line r = C sin²θ).
      // Loop sizes are spaced linearly so the nested loops fill the workspace evenly.
      const frac = (k + 0.5) / seeds;
      const rMax = rLo + (rHi - rLo) * frac;
      const sin0 = Math.min(1, Math.sqrt(r0 / rMax));
      const cos0 = Math.sqrt(Math.max(0, 1 - sin0 * sin0));
      const phi = k * GOLDEN_ANGLE + si * 1.13;
      const cph = Math.cos(phi);
      const sph = Math.sin(phi);
      const dx = cos0 * axis[0] + sin0 * (cph * u[0] + sph * v[0]);
      const dy = cos0 * axis[1] + sin0 * (cph * u[1] + sph * v[1]);
      const dz = cos0 * axis[2] + sin0 * (cph * u[2] + sph * v[2]);
      const seed: Vec3 = [center[0] + r0 * dx, center[1] + r0 * dy, center[2] + r0 * dz];
      if (insideCapture(seed)) continue;

      const fwd = traceDirection(seed, 1);
      const bwd = traceDirection(seed, -1);
      const total = 1 + fwd.mags.length + bwd.mags.length;
      if (total < 2) continue;

      fieldInto(active, seed, B);
      const start = positions.length / 3;
      const seedMag = Math.sqrt(B[0] * B[0] + B[1] * B[1] + B[2] * B[2]);

      // Backward half, reversed, so the polyline runs along +B from start to finish.
      for (let j = bwd.mags.length - 1; j >= 0; j--) {
        positions.push(bwd.pts[3 * j], bwd.pts[3 * j + 1], bwd.pts[3 * j + 2]);
        magnitudes.push(bwd.mags[j]);
      }
      positions.push(seed[0], seed[1], seed[2]);
      magnitudes.push(seedMag);
      for (let j = 0; j < fwd.mags.length; j++) {
        positions.push(fwd.pts[3 * j], fwd.pts[3 * j + 1], fwd.pts[3 * j + 2]);
        magnitudes.push(fwd.mags[j]);
      }
      lines.push({ start, count: total });
    }
  }

  return {
    positions: Float32Array.from(positions),
    magnitudes: Float32Array.from(magnitudes),
    lines,
    vertexCount: magnitudes.length,
    ms: performance.now() - t0,
  };
}
