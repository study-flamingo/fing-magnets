import { LOOP_SEGMENTS } from './constants';
import { frameToLocal, len, normalize, scale } from './vec';
import type { Frame, Vec3 } from './vec';

/** A point dipole: B is the exact dipole field at every point except its singular centre. */
export interface DipoleSource {
  kind: 'dipole';
  id: string;
  position: Vec3;
  /** Magnetic moment in A·m²; points from S to N. */
  moment: Vec3;
}

/** A thin circular current loop (or a thin coil of `turns` coincident turns). */
export interface LoopSource {
  kind: 'loop';
  id: string;
  position: Vec3;
  /** Unit normal of the loop plane (right-hand rule with positive current). */
  axis: Vec3;
  radius: number;
  current: number;
  turns: number;
}

/**
 * A homogeneously magnetised rectangular block (bar / cube / block magnet). `frame` is the body's local axes in
 * world space; local +Y is the magnetisation axis and equals the direction of `moment`. `size` holds the full
 * extents along local X, Y, Z (metres). Field: closed form (see docs/physics.md §2.3).
 */
export interface CuboidSource {
  kind: 'cuboid';
  id: string;
  position: Vec3;
  frame: Frame;
  size: Vec3;
  /** Total magnetic moment J·V/μ0 (A·m²), along local +Y. */
  moment: Vec3;
  /** Polarisation J = μ0·M (tesla) along local +Y. */
  polarization: number;
}

/**
 * A homogeneously magnetised circular cylinder (disc / rod magnet) with its axis along local +Y (= direction of
 * `moment`). Field: closed form for axial magnetisation (see docs/physics.md §2.4).
 */
export interface CylinderSource {
  kind: 'cylinder';
  id: string;
  position: Vec3;
  frame: Frame;
  radius: number;
  height: number;
  /** Total magnetic moment J·V/μ0 (A·m²), along local +Y. */
  moment: Vec3;
  /** Polarisation J = μ0·M (tesla) along local +Y. */
  polarization: number;
}

export type Source = DipoleSource | LoopSource | CuboidSource | CylinderSource;

/** Ideal dipole moment equivalent of a current loop: m = N I π R² n̂. */
export function loopMoment(s: Pick<LoopSource, 'axis' | 'radius' | 'current' | 'turns'>): Vec3 {
  const area = Math.PI * s.radius * s.radius;
  return scale(normalize(s.axis), s.turns * s.current * area);
}

/** Dipole moment used for forces / far-field reasoning: exact for dipoles, equivalent for everything else. */
export function sourceMoment(s: Source): Vec3 {
  return s.kind === 'loop' ? loopMoment(s) : s.moment;
}

export function sourceCenter(s: Source): Vec3 {
  return s.position;
}

export function sourceStrength(s: Source): number {
  return len(sourceMoment(s));
}

/** True if the source contributes a field at all. */
export function isActiveSource(s: Source): boolean {
  if (s.kind === 'loop') return Math.abs(s.current * s.turns) > 1e-9 && s.radius > 0;
  if (s.kind === 'dipole') return len(s.moment) > 1e-12;
  if (s.kind === 'cuboid') return len(s.moment) > 1e-12 && s.size[0] > 0 && s.size[1] > 0 && s.size[2] > 0;
  return len(s.moment) > 1e-12 && s.radius > 0 && s.height > 0;
}

/** Radius of the sphere around the centre that encloses the source's body (0 for a point dipole). */
export function sourceBodyRadius(s: Source): number {
  if (s.kind === 'cuboid') return 0.5 * Math.hypot(s.size[0], s.size[1], s.size[2]);
  if (s.kind === 'cylinder') return Math.hypot(s.radius, s.height / 2);
  return 0;
}

/** True if `p` lies inside the body of an extended source (cuboid / cylinder). Dipoles and loops: always false. */
export function isInsideBody(s: Source, p: Vec3): boolean {
  if (s.kind === 'cuboid') {
    const l = frameToLocal(s.frame, [p[0] - s.position[0], p[1] - s.position[1], p[2] - s.position[2]]);
    return Math.abs(l[0]) <= s.size[0] / 2 && Math.abs(l[1]) <= s.size[1] / 2 && Math.abs(l[2]) <= s.size[2] / 2;
  }
  if (s.kind === 'cylinder') {
    const l = frameToLocal(s.frame, [p[0] - s.position[0], p[1] - s.position[1], p[2] - s.position[2]]);
    return Math.abs(l[1]) <= s.height / 2 && l[0] * l[0] + l[2] * l[2] <= s.radius * s.radius;
  }
  return false;
}

/** Number of segments used for a loop's Biot–Savart sum (exported for tests/docs). */
export const LOOP_SEGMENT_COUNT = LOOP_SEGMENTS;
