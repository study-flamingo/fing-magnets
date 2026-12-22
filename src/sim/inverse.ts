import { C_DIPOLE } from './constants';
import { addDipoleField } from './field';
import { mulberry32, randomSeed } from './rng';
import type { Rng } from './rng';
import type { Vec3 } from './vec';

/**
 * Inverse ("Design") solver: given target field samples, place up to `budget` point dipoles in the workspace
 * to reproduce them as well as possible.
 *
 * Pipeline (ADR-0003): greedy matching-pursuit initialisation (damped least-squares moment at candidate
 * positions) → refinement of the magnet positions with the moments re-solved exactly at every step (variable
 * projection: for fixed positions the moments are a linear least-squares problem) → multi-start with a seeded
 * RNG. The optimiser works on a Plummer-softened dipole kernel; exact metrics are evaluated with the unsoftened
 * dipole field.
 */

export interface TargetSample {
  id?: string;
  position: Vec3;
  vector: Vec3;
  weight?: number;
}

export interface MagnetSolution {
  position: Vec3;
  moment: Vec3;
}

export interface FitMetrics {
  /** Σ w |B − b|² / Σ w |b|² (exact dipole field). */
  dataLoss: number;
  /** 100 · (1 − √dataLoss), clamped to ≥ 0. */
  fit: number;
  /** Weighted RMS field error (T). */
  rmsErrorT: number;
  /** Weighted RMS target magnitude (T). */
  rmsTargetT: number;
  /** dataLoss + regularisation term. */
  loss: number;
}

export interface SolveOptions {
  halfExtent: number;
  budget: number;
  /** Maximum refinement iterations per restart (default 500). */
  iterations?: number;
  /** Number of seeded restarts (default 2). */
  restarts?: number;
  /** 32-bit seed; omitted → random seed (returned in the result). */
  seed?: number;
  /** Plummer softening of the optimiser kernel (m), default 0.002. */
  softening?: number;
  /** L2 moment regularisation weight, default 0.003. */
  regularization?: number;
  /** Candidate positions tried per greedy step, default 72. */
  candidates?: number;
}

export interface SolveProgress {
  restart: number;
  restarts: number;
  /** Iterations completed in the current restart. */
  iteration: number;
  iterations: number;
  /** Iterations completed across all restarts. */
  totalIteration: number;
  loss: number;
  dataLoss: number;
  fit: number;
  rmsErrorT: number;
  rmsTargetT: number;
  magnets: MagnetSolution[];
}

export interface SolveResult extends FitMetrics {
  magnets: MagnetSolution[];
  iterations: number;
  restarts: number;
  seed: number;
  ms: number;
  cancelled?: boolean;
}

export interface InverseSolver {
  readonly done: boolean;
  /** Advance up to `n` iterations (restart boundaries are handled internally). */
  step(n: number): void;
  /** Best configuration so far, with exact metrics. */
  progress(): SolveProgress;
  /** Final result once `done`; null before. */
  result(): SolveResult | null;
}

/** Relative damping of the 3×3 greedy moment solve (see greedyInit). */
const GREEDY_RELATIVE_DAMPING = 1e-3;
/** Initial fraction of the workspace half-extent moved per accepted position step. */
const ALPHA_INIT = 0.045;
const ALPHA_MAX = 0.2;
const ALPHA_GROW = 1.25;
const ALPHA_SHRINK = 0.4;
const MAX_BACKTRACKS = 10;
/** Smallest objective decrease (relative) worth accepting a step for. */
const MIN_IMPROVEMENT = 1e-12;

export function fitFromDataLoss(dataLoss: number): number {
  return Math.max(0, 1 - Math.sqrt(Math.max(0, dataLoss))) * 100;
}

interface Prepared {
  n: number;
  /** target positions, 3n */
  p: Float64Array;
  /** target vectors, 3n */
  b: Float64Array;
  /** weights, n */
  w: Float64Array;
  wSum: number;
  /** Σ w |b|² */
  energy: number;
  rmsTargetT: number;
  /** RMS distance of targets from their centroid (m), floored at 1 mm. */
  rRef: number;
}

function prepare(targets: readonly TargetSample[]): Prepared {
  const n = targets.length;
  const p = new Float64Array(3 * n);
  const b = new Float64Array(3 * n);
  const w = new Float64Array(n);
  let wSum = 0;
  let energy = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const t = targets[i];
    const wi = t.weight !== undefined && Number.isFinite(t.weight) && t.weight > 0 ? t.weight : 1;
    w[i] = wi;
    p[3 * i] = t.position[0];
    p[3 * i + 1] = t.position[1];
    p[3 * i + 2] = t.position[2];
    b[3 * i] = t.vector[0];
    b[3 * i + 1] = t.vector[1];
    b[3 * i + 2] = t.vector[2];
    wSum += wi;
    energy += wi * (t.vector[0] * t.vector[0] + t.vector[1] * t.vector[1] + t.vector[2] * t.vector[2]);
    cx += wi * t.position[0];
    cy += wi * t.position[1];
    cz += wi * t.position[2];
  }
  cx = wSum > 0 ? cx / wSum : 0;
  cy = wSum > 0 ? cy / wSum : 0;
  cz = wSum > 0 ? cz / wSum : 0;
  let r2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = p[3 * i] - cx;
    const dy = p[3 * i + 1] - cy;
    const dz = p[3 * i + 2] - cz;
    r2 += w[i] * (dx * dx + dy * dy + dz * dz);
  }
  const rRef = Math.max(Math.sqrt(wSum > 0 ? r2 / wSum : 0), 1e-3);
  const rmsTargetT = wSum > 0 ? Math.sqrt(energy / wSum) : 0;
  return { n, p, b, w, wSum, energy, rmsTargetT, rRef };
}

/** Moment scale of a dipole that would produce the target RMS field across the target region (A·m²). */
function momentRef(t: Prepared): number {
  return (t.rmsTargetT * t.rRef * t.rRef * t.rRef) / (2 * C_DIPOLE);
}

interface WorkingOpts {
  K: number;
  eps: number;
  mRef: number;
  lambda: number;
}

interface MomentSolve {
  /** moments, 3K */
  m: Float64Array;
  loss: number;
  dataLoss: number;
  regLoss: number;
  rmsErrorT: number;
}

/** Solves a dense linear system (n×n, row-major) with partial pivoting; returns null if singular. */
function solveLinear(A: Float64Array, b: Float64Array, n: number): Float64Array | null {
  const M = Float64Array.from(A);
  const x = Float64Array.from(b);
  for (let col = 0; col < n; col++) {
    let piv = col;
    let best = Math.abs(M[col * n + col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r * n + col]);
      if (v > best) {
        best = v;
        piv = r;
      }
    }
    if (!(best > 1e-300)) return null;
    if (piv !== col) {
      for (let c = col; c < n; c++) {
        const t = M[col * n + c];
        M[col * n + c] = M[piv * n + c];
        M[piv * n + c] = t;
      }
      const t = x[col];
      x[col] = x[piv];
      x[piv] = t;
    }
    const diag = M[col * n + col];
    for (let r = col + 1; r < n; r++) {
      const f = M[r * n + col] / diag;
      if (f === 0) continue;
      M[r * n + col] = 0;
      for (let c = col + 1; c < n; c++) M[r * n + c] -= f * M[col * n + c];
      x[r] -= f * x[col];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let c = r + 1; c < n; c++) s -= M[r * n + c] * x[c];
    x[r] = s / M[r * n + r];
  }
  for (let i = 0; i < n; i++) if (!Number.isFinite(x[i])) return null;
  return x;
}

/**
 * For fixed magnet positions `x` (3K), solve the linear least-squares problem for all moments jointly under the
 * softened kernel, with the L2 regulariser folded into the 3K×3K normal equations. Returns the moments and the
 * working loss at that point.
 */
function solveMomentsAt(x: Float64Array, t: Prepared, wo: WorkingOpts): MomentSolve {
  const { K, eps, mRef, lambda } = wo;
  const D = 3 * K;
  const eps2 = eps * eps;
  const A = new Float64Array(D * D);
  const d = new Float64Array(D);
  // J for every (target, magnet) pair, 9 entries each
  const J = new Float64Array(t.n * K * 9);

  for (let i = 0; i < t.n; i++) {
    const px = t.p[3 * i];
    const py = t.p[3 * i + 1];
    const pz = t.p[3 * i + 2];
    const bx = t.b[3 * i];
    const by = t.b[3 * i + 1];
    const bz = t.b[3 * i + 2];
    const w = t.w[i];
    for (let k = 0; k < K; k++) {
      const rx = px - x[3 * k];
      const ry = py - x[3 * k + 1];
      const rz = pz - x[3 * k + 2];
      const s = rx * rx + ry * ry + rz * rz + eps2;
      const invS = 1 / s;
      const invS32 = invS * Math.sqrt(invS);
      const invS52 = invS32 * invS;
      const c1 = C_DIPOLE * invS32;
      const c3 = 3 * C_DIPOLE * invS52;
      const o = (i * K + k) * 9;
      J[o] = c3 * rx * rx - c1;
      J[o + 1] = c3 * rx * ry;
      J[o + 2] = c3 * rx * rz;
      J[o + 3] = J[o + 1];
      J[o + 4] = c3 * ry * ry - c1;
      J[o + 5] = c3 * ry * rz;
      J[o + 6] = J[o + 2];
      J[o + 7] = J[o + 5];
      J[o + 8] = c3 * rz * rz - c1;
      // d[k] += w Jᵀ b
      const kb = 3 * k;
      d[kb] += w * (J[o] * bx + J[o + 1] * by + J[o + 2] * bz);
      d[kb + 1] += w * (J[o + 3] * bx + J[o + 4] * by + J[o + 5] * bz);
      d[kb + 2] += w * (J[o + 6] * bx + J[o + 7] * by + J[o + 8] * bz);
    }
    // A += w JᵀJ over all magnet pairs (symmetric)
    for (let k = 0; k < K; k++) {
      const ok = (i * K + k) * 9;
      for (let l = k; l < K; l++) {
        const ol = (i * K + l) * 9;
        const rk = 3 * k;
        const rl = 3 * l;
        // block (k,l) = w * Jk · Jlᵀ  (3×3)
        for (let a = 0; a < 3; a++) {
          const ka = ok + 3 * a;
          for (let bIdx = 0; bIdx < 3; bIdx++) {
            const lb = ol + 3 * bIdx;
            const v =
              w *
              (J[ka] * J[lb] + J[ka + 1] * J[lb + 1] + J[ka + 2] * J[lb + 2]);
            A[(rk + a) * D + (rl + bIdx)] += v;
            if (l !== k) A[(rl + bIdx) * D + (rk + a)] += v;
          }
        }
      }
    }
  }

  // Regulariser: λ · (1/K) Σ |m_k|² / m_ref²  →  ridge added to every diagonal entry of each 3×3 block.
  const ridge = (t.energy * lambda) / (K * mRef * mRef) + 1e-18;
  for (let i = 0; i < D; i++) A[i * D + i] += ridge;

  const m = solveLinear(A, d, D);
  if (!m) {
    return { m: new Float64Array(D), loss: 1, dataLoss: 1, regLoss: 0, rmsErrorT: t.rmsTargetT };
  }

  // Loss at (x, m)
  let dataAcc = 0;
  for (let i = 0; i < t.n; i++) {
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let k = 0; k < K; k++) {
      const o = (i * K + k) * 9;
      const mx = m[3 * k];
      const my = m[3 * k + 1];
      const mz = m[3 * k + 2];
      bx += J[o] * mx + J[o + 1] * my + J[o + 2] * mz;
      by += J[o + 3] * mx + J[o + 4] * my + J[o + 5] * mz;
      bz += J[o + 6] * mx + J[o + 7] * my + J[o + 8] * mz;
    }
    const ex = bx - t.b[3 * i];
    const ey = by - t.b[3 * i + 1];
    const ez = bz - t.b[3 * i + 2];
    dataAcc += t.w[i] * (ex * ex + ey * ey + ez * ez);
  }
  let m2Sum = 0;
  for (let i = 0; i < D; i++) m2Sum += m[i] * m[i];
  const dataLoss = dataAcc / t.energy;
  const regLoss = (lambda * m2Sum) / (K * mRef * mRef);
  return {
    m,
    loss: dataLoss + regLoss,
    dataLoss,
    regLoss,
    rmsErrorT: Math.sqrt(dataAcc / t.wSum),
  };
}

/**
 * Gradient of the working objective with respect to the positions `x` at the point `(x, m)` where `m` solves the
 * moment problem (envelope theorem: ∂L/∂m = 0 there, so only the explicit position derivative contributes).
 */
function gradX(x: Float64Array, m: Float64Array, t: Prepared, wo: WorkingOpts, out: Float64Array): void {
  const { K, eps } = wo;
  const eps2 = eps * eps;
  out.fill(0);
  const rx = new Float64Array(K);
  const ry = new Float64Array(K);
  const rz = new Float64Array(K);
  const mdrArr = new Float64Array(K);
  const invS52Arr = new Float64Array(K);
  const invS72Arr = new Float64Array(K);

  for (let i = 0; i < t.n; i++) {
    const px = t.p[3 * i];
    const py = t.p[3 * i + 1];
    const pz = t.p[3 * i + 2];
    // Total softened field at this target, and per-magnet kernels for the gradient below.
    let btx = 0;
    let bty = 0;
    let btz = 0;
    for (let k = 0; k < K; k++) {
      const rxk = px - x[3 * k];
      const ryk = py - x[3 * k + 1];
      const rzk = pz - x[3 * k + 2];
      const s = rxk * rxk + ryk * ryk + rzk * rzk + eps2;
      const invS = 1 / s;
      const invS32 = invS * Math.sqrt(invS);
      const invS52 = invS32 * invS;
      const mdr = m[3 * k] * rxk + m[3 * k + 1] * ryk + m[3 * k + 2] * rzk;
      const c3 = 3 * C_DIPOLE * mdr * invS52;
      const c1 = C_DIPOLE * invS32;
      btx += c3 * rxk - c1 * m[3 * k];
      bty += c3 * ryk - c1 * m[3 * k + 1];
      btz += c3 * rzk - c1 * m[3 * k + 2];
      rx[k] = rxk;
      ry[k] = ryk;
      rz[k] = rzk;
      mdrArr[k] = mdr;
      invS52Arr[k] = invS52;
      invS72Arr[k] = invS52 * invS;
    }
    const gx = 2 * t.w[i] * (btx - t.b[3 * i]);
    const gy = 2 * t.w[i] * (bty - t.b[3 * i + 1]);
    const gz = 2 * t.w[i] * (btz - t.b[3 * i + 2]);

    for (let k = 0; k < K; k++) {
      const mx = m[3 * k];
      const my = m[3 * k + 1];
      const mz = m[3 * k + 2];
      const rDotG = rx[k] * gx + ry[k] * gy + rz[k] * gz;
      const mDotG = mx * gx + my * gy + mz * gz;
      // ∂L/∂x = −C [ 3 (r·g) m s^(−5/2) + 3 (m·g) r s^(−5/2) + 3 (m·r) g s^(−5/2)
      //             − 15 (m·r)(r·g) r s^(−7/2) ]
      const a1 = 3 * C_DIPOLE * rDotG * invS52Arr[k];
      const a2 = 3 * C_DIPOLE * mDotG * invS52Arr[k];
      const bb = 3 * C_DIPOLE * mdrArr[k] * invS52Arr[k];
      const cc = 15 * C_DIPOLE * mdrArr[k] * rDotG * invS72Arr[k];
      out[3 * k] -= a1 * mx + a2 * rx[k] + bb * gx - cc * rx[k];
      out[3 * k + 1] -= a1 * my + a2 * ry[k] + bb * gy - cc * ry[k];
      out[3 * k + 2] -= a1 * mz + a2 * rz[k] + bb * gz - cc * rz[k];
    }
  }
  for (let i = 0; i < 3 * K; i++) out[i] /= t.energy;
}

function decodeMagnets(x: Float64Array, m: Float64Array, K: number): MagnetSolution[] {
  const out: MagnetSolution[] = [];
  for (let k = 0; k < K; k++) {
    out.push({
      position: [x[3 * k], x[3 * k + 1], x[3 * k + 2]],
      moment: [m[3 * k], m[3 * k + 1], m[3 * k + 2]],
    });
  }
  return out;
}

/** Exact (unsoftened) metrics of positions + moments. */
function evaluateExactParams(x: Float64Array, m: Float64Array, t: Prepared, o: WorkingOpts): FitMetrics {
  const K = o.K;
  let dataAcc = 0;
  const B: Vec3 = [0, 0, 0];
  for (let i = 0; i < t.n; i++) {
    B[0] = 0;
    B[1] = 0;
    B[2] = 0;
    const pi: Vec3 = [t.p[3 * i], t.p[3 * i + 1], t.p[3 * i + 2]];
    for (let k = 0; k < K; k++) {
      const mk: Vec3 = [m[3 * k], m[3 * k + 1], m[3 * k + 2]];
      addDipoleField(B, mk, [pi[0] - x[3 * k], pi[1] - x[3 * k + 1], pi[2] - x[3 * k + 2]]);
    }
    const ex = B[0] - t.b[3 * i];
    const ey = B[1] - t.b[3 * i + 1];
    const ez = B[2] - t.b[3 * i + 2];
    dataAcc += t.w[i] * (ex * ex + ey * ey + ez * ez);
  }
  let m2Sum = 0;
  for (let i = 0; i < 3 * K; i++) m2Sum += m[i] * m[i];
  const dataLoss = dataAcc / t.energy;
  const regLoss = (o.lambda * m2Sum) / (K * o.mRef * o.mRef);
  return {
    dataLoss,
    fit: fitFromDataLoss(dataLoss),
    rmsErrorT: Math.sqrt(dataAcc / t.wSum),
    rmsTargetT: t.rmsTargetT,
    loss: dataLoss + regLoss,
  };
}

/** Exact metrics of a magnet configuration against targets (used for reporting and tests). */
export function evaluateMagnets(
  magnets: readonly MagnetSolution[],
  targets: readonly TargetSample[],
  options: { halfExtent?: number; regularization?: number } = {},
): FitMetrics {
  const t = prepare(targets);
  if (!(t.energy > 0)) {
    return { dataLoss: 0, fit: 100, rmsErrorT: 0, rmsTargetT: 0, loss: 0 };
  }
  const K = Math.max(1, magnets.length);
  const x = new Float64Array(3 * K);
  const m = new Float64Array(3 * K);
  for (let k = 0; k < magnets.length; k++) {
    x[3 * k] = magnets[k].position[0];
    x[3 * k + 1] = magnets[k].position[1];
    x[3 * k + 2] = magnets[k].position[2];
    m[3 * k] = magnets[k].moment[0];
    m[3 * k + 1] = magnets[k].moment[1];
    m[3 * k + 2] = magnets[k].moment[2];
  }
  const o: WorkingOpts = { K, eps: 0, mRef: Math.max(momentRef(t), 1e-12), lambda: options.regularization ?? 0 };
  return evaluateExactParams(x, m, t, o);
}

/**
 * Working objective (softened kernel + regularisation) and its gradient with respect to the magnet positions,
 * with the moments solved exactly for those positions. Exported so tests can check the analytic gradient
 * against finite differences end-to-end (including the moment solve).
 */
export function projectedLossAndGrad(
  positions: Float64Array,
  budget: number,
  targets: readonly TargetSample[],
  options: { halfExtent: number; softening?: number; regularization?: number },
): { loss: number; dataLoss: number; fit: number; grad: Float64Array; moments: Float64Array } {
  const t = prepare(targets);
  const wo: WorkingOpts = {
    K: budget,
    eps: options.softening ?? 0.002,
    mRef: Math.max(momentRef(t), 1e-12),
    lambda: options.regularization ?? 0.003,
  };
  const ms = solveMomentsAt(positions, t, wo);
  const grad = new Float64Array(3 * budget);
  gradX(positions, ms.m, t, wo, grad);
  return { loss: ms.loss, dataLoss: ms.dataLoss, fit: fitFromDataLoss(ms.dataLoss), grad, moments: ms.m };
}

/**
 * Working objective evaluated at fixed positions and moments (softened kernel + regularisation). Exported for
 * tests that verify the moment solve satisfies ∂L/∂m = 0.
 */
export function workingObjectiveAt(
  positions: Float64Array,
  moments: Float64Array,
  budget: number,
  targets: readonly TargetSample[],
  options: { halfExtent: number; softening?: number; regularization?: number },
): { loss: number; dataLoss: number; regLoss: number } {
  const t = prepare(targets);
  const eps2 = (options.softening ?? 0.002) ** 2;
  const mRef = Math.max(momentRef(t), 1e-12);
  const lambda = options.regularization ?? 0.003;
  let dataAcc = 0;
  for (let i = 0; i < t.n; i++) {
    let bx = 0;
    let by = 0;
    let bz = 0;
    for (let k = 0; k < budget; k++) {
      const rx = t.p[3 * i] - positions[3 * k];
      const ry = t.p[3 * i + 1] - positions[3 * k + 1];
      const rz = t.p[3 * i + 2] - positions[3 * k + 2];
      const s = rx * rx + ry * ry + rz * rz + eps2;
      const invS = 1 / s;
      const invS32 = invS * Math.sqrt(invS);
      const invS52 = invS32 * invS;
      const mx = moments[3 * k];
      const my = moments[3 * k + 1];
      const mz = moments[3 * k + 2];
      const mdr = mx * rx + my * ry + mz * rz;
      const c3 = 3 * C_DIPOLE * mdr * invS52;
      const c1 = C_DIPOLE * invS32;
      bx += c3 * rx - c1 * mx;
      by += c3 * ry - c1 * my;
      bz += c3 * rz - c1 * mz;
    }
    const ex = bx - t.b[3 * i];
    const ey = by - t.b[3 * i + 1];
    const ez = bz - t.b[3 * i + 2];
    dataAcc += t.w[i] * (ex * ex + ey * ey + ez * ez);
  }
  let m2 = 0;
  for (let i = 0; i < 3 * budget; i++) m2 += moments[i] * moments[i];
  const dataLoss = dataAcc / t.energy;
  const regLoss = (lambda * m2) / (budget * mRef * mRef);
  return { loss: dataLoss + regLoss, dataLoss, regLoss };
}

/** Solves the 3×3 symmetric positive-definite system (with damping already on the diagonal) by cofactors. */
function solveSymmetric3(
  a11: number,
  a12: number,
  a13: number,
  a22: number,
  a23: number,
  a33: number,
  b1: number,
  b2: number,
  b3: number,
): Vec3 | null {
  const c11 = a22 * a33 - a23 * a23;
  const c12 = a13 * a23 - a12 * a33;
  const c13 = a12 * a23 - a13 * a22;
  const det = a11 * c11 + a12 * c12 + a13 * c13;
  if (!(Math.abs(det) > 1e-300) || !Number.isFinite(det)) return null;
  const c22 = a11 * a33 - a13 * a13;
  const c23 = a12 * a13 - a11 * a23;
  const c33 = a11 * a22 - a12 * a12;
  const inv = 1 / det;
  const x = inv * (c11 * b1 + c12 * b2 + c13 * b3);
  const y = inv * (c12 * b1 + c22 * b2 + c23 * b3);
  const z = inv * (c13 * b1 + c23 * b2 + c33 * b3);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, y, z];
}

/**
 * Greedy matching-pursuit initialisation: add dipoles one at a time. Each step samples `candidates` positions,
 * solves the 3×3 least-squares problem for the moment that best cancels the remaining residual (softened
 * kernel, regulariser + relative damping on the diagonal) and keeps the best position.
 */
function greedyInit(t: Prepared, h: number, o: WorkingOpts, rng: Rng, candidates: number): { x: Float64Array; m: Float64Array } {
  const { K, eps, mRef, lambda } = o;
  const eps2 = eps * eps;
  const X = new Float64Array(3 * K);
  const M = new Float64Array(3 * K);
  const res = Float64Array.from(t.b);
  const limit = 0.92 * h;
  const hRange = 2 * limit;
  const ridge = (t.energy * lambda) / (K * mRef * mRef) + 1e-18;

  for (let k = 0; k < K; k++) {
    let bestGain = 1e-18;
    let bx = 0;
    let by = 0;
    let bz = 0;
    let bm: Vec3 | null = null;

    for (let c = 0; c < candidates; c++) {
      let cx: number;
      let cy: number;
      let cz: number;
      if (c % 4 === 3) {
        // Near a random target (inside the target region)
        const ti = Math.min(t.n - 1, Math.floor(rng() * t.n));
        cx = t.p[3 * ti] + (rng() - 0.5) * 0.5 * h;
        cy = t.p[3 * ti + 1] + (rng() - 0.5) * 0.5 * h;
        cz = t.p[3 * ti + 2] + (rng() - 0.5) * 0.5 * h;
        cx = cx < -limit ? -limit : cx > limit ? limit : cx;
        cy = cy < -limit ? -limit : cy > limit ? limit : cy;
        cz = cz < -limit ? -limit : cz > limit ? limit : cz;
      } else {
        cx = (rng() - 0.5) * hRange;
        cy = (rng() - 0.5) * hRange;
        cz = (rng() - 0.5) * hRange;
      }

      let a11 = 0;
      let a12 = 0;
      let a13 = 0;
      let a22 = 0;
      let a23 = 0;
      let a33 = 0;
      let d1 = 0;
      let d2 = 0;
      let d3 = 0;

      for (let i = 0; i < t.n; i++) {
        const rx = t.p[3 * i] - cx;
        const ry = t.p[3 * i + 1] - cy;
        const rz = t.p[3 * i + 2] - cz;
        const s = rx * rx + ry * ry + rz * rz + eps2;
        const invS = 1 / s;
        const invS32 = invS * Math.sqrt(invS);
        const invS52 = invS32 * invS;
        const c1 = C_DIPOLE * invS32;
        const c3 = 3 * C_DIPOLE * invS52;
        // Columns of J = ∂B/∂m (3×3 symmetric): column a = C(3 r_a r / s^(5/2) − e_a / s^(3/2))
        const f1x = c3 * rx * rx - c1;
        const f1y = c3 * rx * ry;
        const f1z = c3 * rx * rz;
        const f2x = f1y;
        const f2y = c3 * ry * ry - c1;
        const f2z = c3 * ry * rz;
        const f3x = f1z;
        const f3y = f2z;
        const f3z = c3 * rz * rz - c1;
        const w = t.w[i];
        const resx = res[3 * i];
        const resy = res[3 * i + 1];
        const resz = res[3 * i + 2];
        a11 += w * (f1x * f1x + f1y * f1y + f1z * f1z);
        a12 += w * (f1x * f2x + f1y * f2y + f1z * f2z);
        a13 += w * (f1x * f3x + f1y * f3y + f1z * f3z);
        a22 += w * (f2x * f2x + f2y * f2y + f2z * f2z);
        a23 += w * (f2x * f3x + f2y * f3y + f2z * f3z);
        a33 += w * (f3x * f3x + f3y * f3y + f3z * f3z);
        d1 += w * (f1x * resx + f1y * resy + f1z * resz);
        d2 += w * (f2x * resx + f2y * resy + f2z * resz);
        d3 += w * (f3x * resx + f3y * resy + f3z * resz);
      }

      // Relative Levenberg-style damping: for candidates where the targets see a nearly uniform field the moment
      // size is only weakly constrained; damping keeps greedy from picking far-away magnets with absurd moments.
      const relDamp = GREEDY_RELATIVE_DAMPING * ((a11 + a22 + a33) / 3) + ridge;
      const m = solveSymmetric3(a11 + relDamp, a12, a13, a22 + relDamp, a23, a33 + relDamp, d1, d2, d3);
      if (!m) continue;
      const gain = m[0] * d1 + m[1] * d2 + m[2] * d3;
      if (gain > bestGain) {
        bestGain = gain;
        bx = cx;
        by = cy;
        bz = cz;
        bm = m;
      }
    }

    if (!bm) break; // no useful placement; remaining slots stay zero-moment at the origin

    X[3 * k] = bx;
    X[3 * k + 1] = by;
    X[3 * k + 2] = bz;
    M[3 * k] = bm[0];
    M[3 * k + 1] = bm[1];
    M[3 * k + 2] = bm[2];

    // res -= J(x) m
    for (let i = 0; i < t.n; i++) {
      const rx = t.p[3 * i] - bx;
      const ry = t.p[3 * i + 1] - by;
      const rz = t.p[3 * i + 2] - bz;
      const s = rx * rx + ry * ry + rz * rz + eps2;
      const invS = 1 / s;
      const invS32 = invS * Math.sqrt(invS);
      const invS52 = invS32 * invS;
      const mdr = bm[0] * rx + bm[1] * ry + bm[2] * rz;
      const c3 = 3 * C_DIPOLE * mdr * invS52;
      const c1 = C_DIPOLE * invS32;
      res[3 * i] -= c3 * rx - c1 * bm[0];
      res[3 * i + 1] -= c3 * ry - c1 * bm[1];
      res[3 * i + 2] -= c3 * rz - c1 * bm[2];
    }
  }
  return { x: X, m: M };
}

/**
 * Create a solver that can be advanced in chunks (`step(n)`), so a worker can stream progress and honour
 * cancellation between chunks. Deterministic for a given seed.
 */
export function createInverseSolver(targets: readonly TargetSample[], options: SolveOptions): InverseSolver {
  const t0 = performance.now();
  const t = prepare(targets);
  if (t.n === 0) throw new Error('Design needs at least one target vector.');
  if (!(t.energy > 1e-30)) throw new Error('Target vectors have zero magnitude.');

  const h = options.halfExtent;
  const K = Math.max(1, Math.min(24, Math.floor(options.budget || 1)));
  const iters = Math.max(1, Math.floor(options.iterations ?? 500));
  const restarts = Math.max(1, Math.floor(options.restarts ?? 2));
  const eps = Math.max(1e-4, options.softening ?? 0.002);
  const lambda = Math.max(0, options.regularization ?? 0.003);
  const candidates = Math.max(8, Math.floor(options.candidates ?? 72));
  const seed = (options.seed ?? randomSeed()) >>> 0;
  const wo: WorkingOpts = { K, eps, mRef: Math.max(momentRef(t), 1e-12), lambda };
  const limit = 0.94 * h;
  const grad = new Float64Array(3 * K);

  let restart = 0;
  let iter = 0;
  let done = false;
  let stalled = false;
  let alpha = ALPHA_INIT;
  let x: Float64Array = new Float64Array(3 * K);
  let mCur: Float64Array = new Float64Array(3 * K);
  let curLoss = Infinity;
  let bestX: Float64Array | null = null;
  let bestM: Float64Array | null = null;
  let bestMetrics: FitMetrics | null = null;
  let bestLoss = Infinity;

  const considerExact = (): void => {
    const ex = evaluateExactParams(x, mCur, t, wo);
    if (ex.loss < bestLoss) {
      bestLoss = ex.loss;
      bestMetrics = ex;
      bestX = x.slice();
      bestM = mCur.slice();
    }
  };

  const startRestart = (r: number): void => {
    const rng = mulberry32((seed + Math.imul(r, 0x9e3779b9)) >>> 0);
    const init = greedyInit(t, h, wo, rng, candidates);
    x = init.x;
    // Re-solve all moments jointly for the greedy positions; this is the starting point of the refinement.
    const ms = solveMomentsAt(x, t, wo);
    mCur = ms.m;
    curLoss = ms.loss;
    alpha = ALPHA_INIT;
    iter = 0;
    stalled = false;
    considerExact();
  };

  const stepOne = (): void => {
    gradX(x, mCur, t, wo, grad);
    let gnorm = 0;
    for (let i = 0; i < grad.length; i++) gnorm += grad[i] * grad[i];
    gnorm = Math.sqrt(gnorm);
    if (!(gnorm > 1e-14)) {
      stalled = true;
      iter++;
      return;
    }
    // Backtracking line search along the normalised negative gradient (move in workspace-scaled units).
    let accepted = false;
    const xTry = new Float64Array(3 * K);
    for (let bt = 0; bt < MAX_BACKTRACKS; bt++) {
      for (let i = 0; i < 3 * K; i++) {
        const v = x[i] - (alpha * h * grad[i]) / gnorm;
        xTry[i] = v < -limit ? -limit : v > limit ? limit : v;
      }
      const ms = solveMomentsAt(xTry, t, wo);
      if (ms.loss < curLoss - MIN_IMPROVEMENT * Math.max(1, curLoss)) {
        x.set(xTry);
        mCur = ms.m;
        curLoss = ms.loss;
        alpha = Math.min(ALPHA_MAX, alpha * ALPHA_GROW);
        accepted = true;
        break;
      }
      alpha *= ALPHA_SHRINK;
    }
    if (!accepted) stalled = true;
    iter++;
    considerExact();
  };

  startRestart(0);

  return {
    get done() {
      return done;
    },
    step(n: number): void {
      let left = n;
      while (left > 0 && !done) {
        if (stalled || iter >= iters) {
          restart++;
          if (restart >= restarts) {
            done = true;
          } else {
            startRestart(restart);
          }
          continue;
        }
        stepOne();
        left--;
      }
    },
    progress(): SolveProgress {
      const useX = bestX ?? x;
      const useM = bestM ?? mCur;
      const ex = bestMetrics ?? evaluateExactParams(x, mCur, t, wo);
      return {
        restart: done ? restarts - 1 : Math.min(restart, restarts - 1),
        restarts,
        iteration: done ? iters : iter,
        iterations: iters,
        totalIteration: Math.min(restart * iters + iter, restarts * iters),
        loss: ex.loss,
        dataLoss: ex.dataLoss,
        fit: ex.fit,
        rmsErrorT: ex.rmsErrorT,
        rmsTargetT: ex.rmsTargetT,
        magnets: decodeMagnets(useX, useM, K),
      };
    },
    result(): SolveResult | null {
      if (!done || !bestMetrics || !bestX || !bestM) return null;
      return {
        ...bestMetrics,
        magnets: decodeMagnets(bestX, bestM, K),
        iterations: iters,
        restarts,
        seed,
        ms: performance.now() - t0,
      };
    },
  };
}

/** Run a full solve synchronously (tests, scripts). For the app use the worker + `createInverseSolver`. */
export function solveInverse(targets: readonly TargetSample[], options: SolveOptions): SolveResult {
  const solver = createInverseSolver(targets, options);
  while (!solver.done) solver.step(1e9);
  const res = solver.result();
  if (!res) throw new Error('solver finished without a result');
  return res;
}

/** Drop magnets that carry a negligible share of the largest moment (unused budget slots). */
export function effectiveMagnets(magnets: readonly MagnetSolution[], relativeThreshold = 0.02): MagnetSolution[] {
  let maxM = 0;
  for (const m of magnets) maxM = Math.max(maxM, Math.hypot(m.moment[0], m.moment[1], m.moment[2]));
  if (maxM <= 0) return [];
  return magnets.filter((m) => Math.hypot(m.moment[0], m.moment[1], m.moment[2]) >= relativeThreshold * maxM);
}
