import { C_DIPOLE, LOOP_SEGMENTS } from './constants';
import { frameToLocal, frameToWorld, normalize } from './vec';
import type { Vec3 } from './vec';
import type { CuboidSource, CylinderSource, LoopSource, Source } from './sources';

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

// ---------------------------------------------------------------------------------------------- closed-form bodies
//
// The cuboid and axially magnetised cylinder fields below are ports of the Magpylib core routines
// (https://github.com/magpylib/magpylib, BSD-3-Clause, © Silicon Austria Labs / Magpylib developers):
//   cuboid   — magnetic surface-charge expression (Yang 1990; Engel-Herbert & Hesjedal 2005; Camacho 2013) with the
//              bottom-quadrant symmetry mapping of Cichon (IEEE Sensors J. 19, 2509, 2019).
//   cylinder — Derby, Am. J. Phys. 78, 229 (2010), evaluated with Bulirsch's cel() elliptic integral
//              (Numer. Math. 13, 305, 1969).
// Both work in a local frame with the magnetisation along local +Y and return B (not H) everywhere, including
// inside the body. Verified against brute-force references in tests/sim/bodies.test.ts.

/** Bulirsch's complete elliptic integral cel(kc, p, c, s). Scalar, converges in a handful of iterations. */
export function bulirschCel(kc: number, p: number, c: number, s: number): number {
  if (kc === 0) return NaN;
  if (p > 0) {
    p = Math.sqrt(p);
    s /= p;
  } else {
    const f0 = kc * kc;
    let q = 1 - f0;
    const g = 1 - p;
    const f = f0 - p;
    q *= s - c * p;
    p = Math.sqrt(f / g);
    c = (c - s) / g;
    s = -q / (g * g * p) + c * p;
  }
  let em = 1;
  let qc = Math.abs(kc);
  let kk = qc;
  for (let iter = 0; iter < 64; iter++) {
    const g = kk / p;
    const cNew = c + s / p;
    const sNew = 2 * (s + c * g);
    c = cNew;
    s = sNew;
    p += g;
    const gPrev = em;
    em += qc;
    if (!(Math.abs(gPrev - qc) > gPrev * 1e-8)) break;
    qc = 2 * Math.sqrt(kk);
    kk = em * qc;
  }
  return ((Math.PI / 2) * (s + c * em)) / (em * (em + p));
}

/**
 * Adds the local-frame B field (T) of an axially magnetised cylinder (axis = local Y, centred on the origin,
 * polarisation `j` tesla along +Y) at local point (x, y, z) into `out`. Non-finite edge points are skipped.
 */
export function cylinderFieldLocal(out: Vec3, x: number, y: number, z: number, radius: number, height: number, j: number): void {
  const z0 = height / 2 / radius;
  const rho = Math.hypot(x, z);
  const r = rho / radius;
  const zz = y / radius;
  const zph = zz + z0;
  const zmh = zz - z0;
  const dpr = 1 + r;
  const dmr = 1 - r;
  const sq1 = Math.sqrt(zph * zph + dpr * dpr);
  const sq0 = Math.sqrt(zmh * zmh + dpr * dpr);
  const k1 = Math.sqrt((zph * zph + dmr * dmr) / (zph * zph + dpr * dpr));
  const k0 = Math.sqrt((zmh * zmh + dmr * dmr) / (zmh * zmh + dpr * dpr));
  const gamma = dmr / dpr;
  let br = (bulirschCel(k1, 1, 1, -1) / sq1 - bulirschCel(k0, 1, 1, -1) / sq0) / Math.PI;
  const bz = (1 / dpr) * ((zph * bulirschCel(k1, gamma * gamma, 1, gamma)) / sq1 - (zmh * bulirschCel(k0, gamma * gamma, 1, gamma)) / sq0) / Math.PI;
  br *= j;
  const by = bz * j;
  if (!(Number.isFinite(br) && Number.isFinite(by))) return;
  if (rho < 1e-14) {
    out[1] += by;
    return;
  }
  out[0] += (br * x) / rho;
  out[1] += by;
  out[2] += (br * z) / rho;
}

function sqrtPlusSigned(q: number, rad: number, transverseSquared: number): number {
  return q < 0 ? transverseSquared / (rad - q) : rad + q;
}

/**
 * Adds the local-frame B field (T) of a homogeneously magnetised cuboid (centred on the origin, full sides
 * sx × sy × sz along local X, Y, Z, polarisation j = (jx, jy, jz) tesla) at local point (x, y, z) into `out`.
 * Non-finite points on edges/corners are skipped.
 */
export function cuboidFieldLocal(
  out: Vec3,
  px: number,
  py: number,
  pz: number,
  sx: number,
  sy: number,
  sz: number,
  jx: number,
  jy: number,
  jz: number,
): void {
  const a = sx / 2;
  const b = sy / 2;
  const c = sz / 2;
  // Map the observer into the "bottom quadrant" (x ≤ 0, y ≤ 0, z ≤ 0) where the logs and atan2 stay well conditioned.
  let x = px;
  let y = py;
  let z = pz;
  let fx = 1;
  let fy = 1;
  let fz = 1;
  if (x < 0) {
    x = -x;
    fx = -1;
  }
  if (y > 0) {
    y = -y;
    fy = -1;
  }
  if (z > 0) {
    z = -z;
    fz = -1;
  }
  const ax0 = 1, ax1 = fx, ax2 = fx;
  const ay0 = 1, ay1 = fy, ay2 = 1;
  const az0 = 1, az1 = 1, az2 = fz;
  const qs = (i: number, j: number): number => {
    const ax = i === 0 ? ax0 : i === 1 ? ax1 : ax2;
    const ay = i === 0 ? ay0 : i === 1 ? ay1 : ay2;
    const az = i === 0 ? az0 : i === 1 ? az1 : az2;
    const bx = j === 0 ? ax0 : j === 1 ? ax1 : ax2;
    const by = j === 0 ? ay0 : j === 1 ? ay1 : ay2;
    const bz = j === 0 ? az0 : j === 1 ? az1 : az2;
    return ax * bx * ay * by * az * bz;
  };

  const xma = x - a;
  const xpa = x + a;
  const ymb = y - b;
  const ypb = y + b;
  const zmc = z - c;
  const zpc = z + c;
  const xma2 = xma * xma;
  const xpa2 = xpa * xpa;
  const ymb2 = ymb * ymb;
  const ypb2 = ypb * ypb;
  const zmc2 = zmc * zmc;
  const zpc2 = zpc * zpc;

  const mmm = Math.sqrt(xma2 + ymb2 + zmc2);
  const pmp = Math.sqrt(xpa2 + ymb2 + zpc2);
  const pmm = Math.sqrt(xpa2 + ymb2 + zmc2);
  const mmp = Math.sqrt(xma2 + ymb2 + zpc2);
  const mpm = Math.sqrt(xma2 + ypb2 + zmc2);
  const ppp = Math.sqrt(xpa2 + ypb2 + zpc2);
  const ppm = Math.sqrt(xpa2 + ypb2 + zmc2);
  const mpp = Math.sqrt(xma2 + ypb2 + zpc2);

  const ff2x =
    Math.log(sqrtPlusSigned(xma, mmm, ymb2 + zmc2) * (xpa + ppm) * (xpa + pmp) * sqrtPlusSigned(xma, mpp, ypb2 + zpc2)) -
    Math.log((xpa + pmm) * sqrtPlusSigned(xma, mpm, ypb2 + zmc2) * sqrtPlusSigned(xma, mmp, ymb2 + zpc2) * (xpa + ppp));
  const ff2y =
    Math.log((-ymb + mmm) * sqrtPlusSigned(-ypb, ppm, xpa2 + zmc2) * (-ymb + pmp) * sqrtPlusSigned(-ypb, mpp, xma2 + zpc2)) -
    Math.log((-ymb + pmm) * sqrtPlusSigned(-ypb, mpm, xma2 + zmc2) * (-ymb + mmp) * sqrtPlusSigned(-ypb, ppp, xpa2 + zpc2));
  const ff2z =
    Math.log((-zmc + mmm) * (-zmc + ppm) * sqrtPlusSigned(-zpc, pmp, xpa2 + ymb2) * sqrtPlusSigned(-zpc, mpp, xma2 + ypb2)) -
    Math.log((-zmc + pmm) * (-zmc + mpm) * sqrtPlusSigned(-zpc, mmp, xma2 + ymb2) * sqrtPlusSigned(-zpc, ppp, xpa2 + ypb2));

  const ff1x =
    Math.atan2(ymb * zmc, xma * mmm) - Math.atan2(ymb * zmc, xpa * pmm) - Math.atan2(ypb * zmc, xma * mpm) + Math.atan2(ypb * zmc, xpa * ppm) -
    Math.atan2(ymb * zpc, xma * mmp) + Math.atan2(ymb * zpc, xpa * pmp) + Math.atan2(ypb * zpc, xma * mpp) - Math.atan2(ypb * zpc, xpa * ppp);
  const ff1y =
    Math.atan2(xma * zmc, ymb * mmm) - Math.atan2(xpa * zmc, ymb * pmm) - Math.atan2(xma * zmc, ypb * mpm) + Math.atan2(xpa * zmc, ypb * ppm) -
    Math.atan2(xma * zpc, ymb * mmp) + Math.atan2(xpa * zpc, ymb * pmp) + Math.atan2(xma * zpc, ypb * mpp) - Math.atan2(xpa * zpc, ypb * ppp);
  const ff1z =
    Math.atan2(xma * ymb, zmc * mmm) - Math.atan2(xpa * ymb, zmc * pmm) - Math.atan2(xma * ypb, zmc * mpm) + Math.atan2(xpa * ypb, zmc * ppm) -
    Math.atan2(xma * ymb, zpc * mmp) + Math.atan2(xpa * ymb, zpc * pmp) + Math.atan2(xma * ypb, zpc * mpp) - Math.atan2(xpa * ypb, zpc * ppp);

  const bx = jx * ff1x * qs(0, 0) + jy * ff2z * qs(1, 0) + jz * ff2y * qs(2, 0);
  const by = jx * ff2z * qs(0, 1) + jy * ff1y * qs(1, 1) - jz * ff2x * qs(2, 1);
  const bz = jx * ff2y * qs(0, 2) - jy * ff2x * qs(1, 2) + jz * ff1z * qs(2, 2);
  const inv = 1 / (4 * Math.PI);
  if (!(Number.isFinite(bx) && Number.isFinite(by) && Number.isFinite(bz))) return;
  out[0] += bx * inv;
  out[1] += by * inv;
  out[2] += bz * inv;
}

function localPoint(s: CuboidSource | CylinderSource, p: Vec3): Vec3 {
  return frameToLocal(s.frame, [p[0] - s.position[0], p[1] - s.position[1], p[2] - s.position[2]]);
}

/** Adds the field of a uniformly magnetised cuboid into `out` (T). */
export function addCuboidField(out: Vec3, s: CuboidSource, p: Vec3): void {
  const [lx, ly, lz] = localPoint(s, p);
  const b: Vec3 = [0, 0, 0];
  // Local polarisation is (0, J, 0): the moment points along local +Y.
  cuboidFieldLocal(b, lx, ly, lz, s.size[0], s.size[1], s.size[2], 0, s.polarization, 0);
  if (b[0] === 0 && b[1] === 0 && b[2] === 0) return;
  const w = frameToWorld(s.frame, b);
  out[0] += w[0];
  out[1] += w[1];
  out[2] += w[2];
}

/** Adds the field of an axially magnetised cylinder into `out` (T). */
export function addCylinderField(out: Vec3, s: CylinderSource, p: Vec3): void {
  const [lx, ly, lz] = localPoint(s, p);
  const b: Vec3 = [0, 0, 0];
  cylinderFieldLocal(b, lx, ly, lz, s.radius, s.height, s.polarization);
  if (b[0] === 0 && b[1] === 0 && b[2] === 0) return;
  const w = frameToWorld(s.frame, b);
  out[0] += w[0];
  out[1] += w[1];
  out[2] += w[2];
}

/** Adds the field of one source at point `p` into `out` (T). */
export function addSourceField(out: Vec3, s: Source, p: Vec3): void {
  switch (s.kind) {
    case 'dipole':
      addDipoleField(out, s.moment, [p[0] - s.position[0], p[1] - s.position[1], p[2] - s.position[2]]);
      break;
    case 'loop':
      addLoopField(out, s, p);
      break;
    case 'cuboid':
      addCuboidField(out, s, p);
      break;
    case 'cylinder':
      addCylinderField(out, s, p);
      break;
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
