import { C_DIPOLE, LOOP_SEGMENTS } from './constants';
import { normalize } from './vec';
import type { Vec3 } from './vec';
import type { LoopSource, Source } from './sources';

/**
 * Adds the field of an ideal point dipole with moment `m` (A·m²), observed at offset `r = p − x` (m),
 * into `out` (T):
 *
 *     B = C [ 3 (m·r̂) r̂ − m ] / r³,     C = μ0/4π.
 *
 * Exact for a point dipole everywhere except its centre (singular, skipped).
 */
export function addDipoleField(out: Vec3, m: Vec3, r: Vec3): void {
  const r2 = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
  if (!(r2 > 0)) return;
  const rn = Math.sqrt(r2);
  const r3 = r2 * rn;
  const r5 = r3 * r2;
  const mdr = m[0] * r[0] + m[1] * r[1] + m[2] * r[2];
  const k = (3 * C_DIPOLE * mdr) / r5;
  const inv = C_DIPOLE / r3;
  out[0] += k * r[0] - inv * m[0];
  out[1] += k * r[1] - inv * m[1];
  out[2] += k * r[2] - inv * m[2];
}

/**
 * Adds the field of a straight current segment from `a` to `b` at observation point `p`, current `current` (A),
 * into `out` (T). Finite-wire Biot–Savart in the compact Hanson–Hirshman form:
 *
 *     B = (μ0 I / 4π) · (r1 × r2) · (|r1| + |r2|) / ( |r1| |r2| (|r1| |r2| + r1·r2) ),   r1 = p − a, r2 = p − b.
 *
 * Singular for points on the segment's line; such degenerate cases are skipped.
 */
export function addSegmentField(out: Vec3, p: Vec3, a: Vec3, b: Vec3, current: number): void {
  if (current === 0) return;
  const ax = p[0] - a[0];
  const ay = p[1] - a[1];
  const az = p[2] - a[2];
  const bx = p[0] - b[0];
  const by = p[1] - b[1];
  const bz = p[2] - b[2];
  const la = Math.sqrt(ax * ax + ay * ay + az * az);
  const lb = Math.sqrt(bx * bx + by * by + bz * bz);
  const ab = la * lb;
  const denom = ab * (ab + ax * bx + ay * by + az * bz);
  if (!(Math.abs(denom) > 1e-30)) return;
  const k = (C_DIPOLE * current * (la + lb)) / denom;
  out[0] += k * (ay * bz - az * by);
  out[1] += k * (az * bx - ax * bz);
  out[2] += k * (ax * by - ay * bx);
}

// Scratch basis vectors for the loop path (module-local, callers are single-threaded per worker).
const _u: Vec3 = [0, 0, 0];
const _v: Vec3 = [0, 0, 0];

/** Fills `_u`, `_v` with an orthonormal basis of the plane perpendicular to unit axis `ax` (u × v = ax). */
function loopBasis(ax: Vec3): void {
  // Pick a helper that is never parallel to ax.
  const hx = Math.abs(ax[1]) < 0.9 ? 0 : 1;
  const hy = Math.abs(ax[1]) < 0.9 ? 1 : 0;
  const hz = 0;
  // u = normalize(helper × ax)
  let ux = hy * ax[2] - hz * ax[1];
  let uy = hz * ax[0] - hx * ax[2];
  let uz = hx * ax[1] - hy * ax[0];
  const ul = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  _u[0] = ux;
  _u[1] = uy;
  _u[2] = uz;
  // v = ax × u
  _v[0] = ax[1] * uz - ax[2] * uy;
  _v[1] = ax[2] * ux - ax[0] * uz;
  _v[2] = ax[0] * uy - ax[1] * ux;
}

/**
 * Adds the field of a thin circular current loop (× turns) into `out`, using LOOP_SEGMENTS straight
 * Biot–Savart segments around the circle. Discretisation error is documented in docs/physics.md.
 */
export function addLoopField(out: Vec3, s: LoopSource, p: Vec3): void {
  const current = s.current * s.turns;
  if (current === 0 || !(s.radius > 0)) return;
  const ax = normalize(s.axis);
  if (ax[0] === 0 && ax[1] === 0 && ax[2] === 0) return;
  loopBasis(ax);
  const cx = s.position[0];
  const cy = s.position[1];
  const cz = s.position[2];
  const R = s.radius;
  const dTheta = (2 * Math.PI) / LOOP_SEGMENTS;
  let prevX = cx + R * _u[0];
  let prevY = cy + R * _u[1];
  let prevZ = cz + R * _u[2];
  const prev: Vec3 = [0, 0, 0];
  const cur: Vec3 = [0, 0, 0];
  for (let j = 1; j <= LOOP_SEGMENTS; j++) {
    const th = j === LOOP_SEGMENTS ? 0 : j * dTheta;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    cur[0] = cx + R * (c * _u[0] + sn * _v[0]);
    cur[1] = cy + R * (c * _u[1] + sn * _v[1]);
    cur[2] = cz + R * (c * _u[2] + sn * _v[2]);
    prev[0] = prevX;
    prev[1] = prevY;
    prev[2] = prevZ;
    addSegmentField(out, p, prev, cur, current);
    prevX = cur[0];
    prevY = cur[1];
    prevZ = cur[2];
  }
}

/** Adds the field of one source at point `p` into `out` (T). */
export function addSourceField(out: Vec3, s: Source, p: Vec3): void {
  if (s.kind === 'dipole') {
    addDipoleField(out, s.moment, [p[0] - s.position[0], p[1] - s.position[1], p[2] - s.position[2]]);
  } else {
    addLoopField(out, s, p);
  }
}

/** Total field at `p` from all sources into `out` (T). Returns `out`. */
export function fieldInto(sources: readonly Source[], p: Vec3, out: Vec3): Vec3 {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  for (let i = 0; i < sources.length; i++) addSourceField(out, sources[i], p);
  return out;
}

/** Total field at `p` from all sources (T). */
export function fieldAt(sources: readonly Source[], p: Vec3): Vec3 {
  return fieldInto(sources, p, [0, 0, 0]);
}

/** Magnitude of the total field at `p` (T). */
export function fieldMagnitudeAt(sources: readonly Source[], p: Vec3): number {
  const b = fieldAt(sources, p);
  return Math.sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2]);
}
