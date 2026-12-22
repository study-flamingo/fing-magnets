import { LOOP_SEGMENTS } from './constants';
import { len, normalize, scale } from './vec';
import type { Vec3 } from './vec';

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

export type Source = DipoleSource | LoopSource;

/** Ideal dipole moment equivalent of a current loop: m = N I π R² n̂. */
export function loopMoment(s: Pick<LoopSource, 'axis' | 'radius' | 'current' | 'turns'>): Vec3 {
  const area = Math.PI * s.radius * s.radius;
  return scale(normalize(s.axis), s.turns * s.current * area);
}

/** Dipole moment used for forces / far-field reasoning: exact for dipoles, equivalent for loops. */
export function sourceMoment(s: Source): Vec3 {
  return s.kind === 'dipole' ? s.moment : loopMoment(s);
}

export function sourceCenter(s: Source): Vec3 {
  return s.position;
}

export function sourceStrength(s: Source): number {
  return len(sourceMoment(s));
}

/** True if the source contributes a field at all. */
export function isActiveSource(s: Source): boolean {
  if (s.kind === 'dipole') return len(s.moment) > 1e-12;
  return Math.abs(s.current * s.turns) > 1e-9 && s.radius > 0;
}

/** Number of segments used for a loop's Biot–Savart sum (exported for tests/docs). */
export const LOOP_SEGMENT_COUNT = LOOP_SEGMENTS;
